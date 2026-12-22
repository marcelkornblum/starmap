import { memo, useCallback, useSyncExternalStore } from 'react';
import {
  GALACTIC_FRAME,
  MACRO_GALAXY_FRAME,
  PLANETARY_FRAME,
  SYSTEM_FRAME,
} from '../../../config/referenceFrames';
import { useCameraStore } from '../../../stores/useCameraStore';
import { useCanvasStageStore } from '../../../stores/useCanvasStageStore';
import type { ReferenceFrame, SpatialEntityDefinition } from '../../../types/spatial';
import { toUrlSlug } from '../../../utils/datasetLayerSlugs';
import { scaleScalarDataToWorld, scaleTupleDataToWorld } from '../../../utils/frameScale';
import { parseSpatialRouteTarget } from '../../../utils/spatialRoute';
import { useOptionalSpatialEntityStoreApi } from '../../canvas/entity/SpatialEntityContext';
import { Button, Cluster } from '../../interface';

const CENTER_TOLERANCE = 1e-2;
const NOOP_UNSUBSCRIBE = () => {};
const EMPTY_ENTITY_SNAPSHOT = () => undefined;

function resolveFrameForScope(scope: string): ReferenceFrame | undefined {
  switch (scope) {
    case 'galaxy':
      return MACRO_GALAXY_FRAME;
    case 'neighbourhood':
      return GALACTIC_FRAME;
    case 'system':
      return SYSTEM_FRAME;
    case 'planet':
      return PLANETARY_FRAME;
    default:
      return undefined;
  }
}

export interface DetailsActionControlsProps {
  readonly id: string;
  readonly directionsHref: string;
  readonly centerHref?: string;
  readonly systemDetailsHref?: string;
  readonly primaryZoomActionLabel?: string;
  readonly coordinatesPc?: readonly [number, number, number];
}

function extractTuple(
  pos:
    | readonly [number, number, number]
    | { readonly x: number; readonly y: number; readonly z: number }
    | undefined,
): readonly [number, number, number] | undefined {
  if (!pos) return undefined;
  if ('x' in pos) {
    return [pos.x, pos.y, pos.z];
  }
  return [pos[0], pos[1], pos[2]];
}

function extractTrueTupleFromEntity(
  entity: SpatialEntityDefinition | undefined,
): readonly [number, number, number] | undefined {
  if (!entity) return undefined;
  const tp = entity.data?.truePosition;
  if (
    Array.isArray(tp) &&
    tp.length >= 3 &&
    typeof tp[0] === 'number' &&
    typeof tp[1] === 'number' &&
    typeof tp[2] === 'number'
  ) {
    return [tp[0], tp[1], tp[2]];
  }
  return extractTuple(entity.position);
}

function resolveFallbackEntityCoordinates(
  id: string,
  centerHref: string | undefined,
  coordinatesPc: readonly [number, number, number] | undefined,
): readonly [number, number, number] | undefined {
  if (!centerHref) return undefined;
  const parsed = parseSpatialRouteTarget(centerHref);
  if (!parsed) return undefined;
  if (
    (parsed.scope === 'system' || parsed.scope === 'planet') &&
    parsed.targetId &&
    toUrlSlug(id) === toUrlSlug(parsed.targetId)
  ) {
    return [0, 0, 0];
  }
  if (parsed.scope === 'neighbourhood' || parsed.scope === 'galaxy') {
    return coordinatesPc
      ? scaleTupleDataToWorld(coordinatesPc, resolveFrameForScope(parsed.scope))
      : undefined;
  }
  return undefined;
}

export const DetailsActionControls = memo(function DetailsActionControls({
  id,
  directionsHref,
  centerHref,
  systemDetailsHref,
  primaryZoomActionLabel,
  coordinatesPc,
}: DetailsActionControlsProps) {
  const activeSceneStore = useCanvasStageStore((s) => s.activeSceneStore);
  const outerStore = useOptionalSpatialEntityStoreApi();
  const effectiveEntityStore = activeSceneStore ?? outerStore;

  const subscribeStore = useCallback(
    (onStoreChange: () => void) => {
      if (!effectiveEntityStore) return NOOP_UNSUBSCRIBE;
      let prevEntities = effectiveEntityStore.getState().entities;
      return effectiveEntityStore.subscribe(() => {
        const nextEntities = effectiveEntityStore.getState().entities;
        if (nextEntities !== prevEntities) {
          prevEntities = nextEntities;
          onStoreChange();
        }
      });
    },
    [effectiveEntityStore],
  );
  const getStoreEntitySnapshot = useCallback((): SpatialEntityDefinition | undefined => {
    if (!effectiveEntityStore) return undefined;
    const state = effectiveEntityStore.getState();
    const slug = toUrlSlug(id);
    const resolvedId =
      state.resolveEntityId(id) ??
      (slug ? state.resolveEntityId(slug) : null) ??
      id;
    const direct = state.entities[resolvedId];
    if (direct) return direct;
    if (slug) {
      for (const entity of Object.values(state.entities)) {
        if (toUrlSlug(entity.id) === slug || toUrlSlug(entity.name) === slug) {
          return entity;
        }
      }
    }
    return undefined;
  }, [effectiveEntityStore, id]);

  const storeEntity = useSyncExternalStore(
    subscribeStore,
    getStoreEntitySnapshot,
    EMPTY_ENTITY_SNAPSHOT,
  );

  const rawStorePosition = extractTrueTupleFromEntity(storeEntity);
  const parsedTarget = centerHref ? parseSpatialRouteTarget(centerHref) : undefined;
  const scopeFrame = parsedTarget ? resolveFrameForScope(parsedTarget.scope) : undefined;
  const entityPosition =
    (rawStorePosition
      ? (!activeSceneStore && scopeFrame
          ? scaleTupleDataToWorld(rawStorePosition, scopeFrame)
          : rawStorePosition)
      : undefined) ?? resolveFallbackEntityCoordinates(id, centerHref, coordinatesPc);
  const centerTolerance = scaleScalarDataToWorld(CENTER_TOLERANCE, scopeFrame);

  const isOffCenter = useCameraStore((s) => {
    if (!entityPosition) return true;
    const distance = Math.hypot(
      s.target[0] - entityPosition[0],
      s.target[1] - entityPosition[1],
      s.target[2] - entityPosition[2],
    );
    return !Number.isFinite(distance) || distance > centerTolerance;
  });

  return (
    <Cluster gap="fib-2" data-cta-row="true" data-testid="details-cta-group">
      {systemDetailsHref ? (
        <Button
          href={systemDetailsHref}
          size="sm"
          variant="primary"
          data-testid="details-button-system-details"
        >
          {primaryZoomActionLabel ?? 'Zoom to'}
        </Button>
      ) : null}
      {centerHref ? (
        <Button
          href={centerHref}
          size="sm"
          variant={isOffCenter ? 'default' : 'subtle'}
          disabled={!isOffCenter}
          data-testid="details-button-center"
        >
          {isOffCenter ? 'Centre on map' : 'Centred on map'}
        </Button>
      ) : null}
      <Button
        href={directionsHref}
        size="sm"
        variant="default"
        disabled
        data-testid="details-button-directions"
      >
        Directions
      </Button>
    </Cluster>
  );
});

DetailsActionControls.displayName = 'DetailsActionControls';
