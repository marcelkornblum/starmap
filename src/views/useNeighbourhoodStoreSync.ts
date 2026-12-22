import { useEffect, useRef } from 'react';
import type { SpatialEntityStore } from '../components/canvas/entity/SpatialEntityStore';
import { SOL_REFERENCE_TARGET } from '../config/referenceTargets';
import type { SpatialEntityDefinition } from '../types/spatial';
import { useCameraStore } from '../stores/useCameraStore';
import { useNeighbourhoodIsmStore } from '../stores/useNeighbourhoodIsmStore';
import { useUIStore } from '../stores/useUIStore';
import { getApertureActiveCutoff } from '../services/deviceTierService';

function isZeroPosition(pos: SpatialEntityDefinition['position']): boolean {
  return Array.isArray(pos)
    ? pos[0] === 0 && pos[1] === 0 && pos[2] === 0
    : pos.x === 0 && pos.y === 0 && pos.z === 0;
}

export interface UseNeighbourhoodStoreSyncParams {
  readonly storeApi: SpatialEntityStore;
  readonly urlFocusSlug: string | null;
  readonly actualUrlFocusSlug?: string | null;
  readonly hasExplicitFocus: boolean;
  readonly focusedEntity: SpatialEntityDefinition | null;
  readonly urlSelectedEntities: readonly SpatialEntityDefinition[];
  readonly hasExplicitSelection: boolean;
  readonly apertureIds: Set<string>;
  readonly inApertureStarCount?: number;
  readonly isHydrated?: boolean;
  readonly liveApertureRadius: number | null;
  readonly pathname: string;
  readonly search: string;
  readonly isExplicitLocation: boolean;
}

export function useNeighbourhoodStoreSync({
  storeApi,
  urlFocusSlug,
  actualUrlFocusSlug,
  hasExplicitFocus,
  focusedEntity,
  urlSelectedEntities,
  hasExplicitSelection,
  apertureIds,
  inApertureStarCount,
  isHydrated = true,
  liveApertureRadius,
  pathname,
  search,
  isExplicitLocation,
}: UseNeighbourhoodStoreSyncParams): void {
  const activeOrderedIsmIds = useNeighbourhoodIsmStore((s) => s.activeOrderedIsmIds);
  const totalInApertureIsmCount = useNeighbourhoodIsmStore((s) => s.totalInApertureIsmCount);
  const prevUrlFocusSlugRef = useRef<string | null>(urlFocusSlug);
  const prevActualUrlFocusSlugRef = useRef<string | null | undefined>(actualUrlFocusSlug);

  useEffect(() => {
    const prevActual = prevActualUrlFocusSlugRef.current;
    prevActualUrlFocusSlugRef.current = actualUrlFocusSlug;
    const pending = useCameraStore.getState().pendingCenterSlug;
    if (pending && prevActual !== null && prevActual !== undefined && !actualUrlFocusSlug) {
      useCameraStore.getState().setPendingCenterSlug(null);
    }
  }, [actualUrlFocusSlug]);

  useEffect(() => {
    const store = storeApi.getState();
    const currentFocusedId = store.focusedId;

    if (urlFocusSlug) {
      if (focusedEntity) {
        const existing = store.entities[focusedEntity.id];
        if (
          !existing ||
          (existing.data?.isPlaceholder === true && focusedEntity.data?.isPlaceholder !== true) ||
          (existing.id !== SOL_REFERENCE_TARGET.id &&
            isZeroPosition(existing.position) &&
            !isZeroPosition(focusedEntity.position))
        ) {
          store.registerEntity(focusedEntity);
        }
        if (store.focusedId !== focusedEntity.id) {
          store.setFocused(focusedEntity.id);
        }
      } else if (currentFocusedId !== urlFocusSlug) {
        store.setFocused(urlFocusSlug);
      }
      if (useUIStore.getState().detailsDetent === 'collapsed') {
        useUIStore.getState().setDetailsDetent('peek');
      }
    } else if (isExplicitLocation && !hasExplicitFocus) {
      if (currentFocusedId !== null) {
        store.setFocused(null);
      }
    } else if (prevUrlFocusSlugRef.current !== null && !urlFocusSlug) {
      if (currentFocusedId !== null) {
        store.setFocused(null);
      }
    }
    prevUrlFocusSlugRef.current = urlFocusSlug;
  }, [urlFocusSlug, focusedEntity, storeApi, isExplicitLocation, hasExplicitFocus]);

  useEffect(() => {
    if (pathname === '/neighbourhood') {
      useCameraStore.getState().setLastNeighbourhoodSearch(search);
    }
  }, [pathname, search]);

  useEffect(() => {
    if (urlSelectedEntities.length > 0 || hasExplicitSelection) {
      const store = storeApi.getState();
      for (const entity of urlSelectedEntities) {
        const existing = storeApi.getState().entities[entity.id];
        if (
          !existing ||
          (existing.id !== SOL_REFERENCE_TARGET.id &&
            isZeroPosition(existing.position) &&
            !isZeroPosition(entity.position))
        ) {
          store.registerEntity(entity);
        }
      }
      const nextIds = urlSelectedEntities.map((e) => e.id);
      const current = store.selectedIds;
      if (
        current.size !== nextIds.length ||
        !nextIds.every((id) => current.has(id))
      ) {
        store.setSelectedIds(nextIds);
      }
    }
  }, [urlSelectedEntities, hasExplicitSelection, storeApi, search]);

  useEffect(() => {
    if (liveApertureRadius === null) {
      const activeCutoff = getApertureActiveCutoff(0);
      const combinedCount = (inApertureStarCount ?? apertureIds.size) + totalInApertureIsmCount;
      if (!isHydrated || combinedCount > activeCutoff) {
        storeApi.getState().setApertureIds(new Set());
      } else if (activeOrderedIsmIds.length > 0) {
        const combined = new Set(apertureIds);
        for (let i = 0; i < activeOrderedIsmIds.length; i++) {
          const ismId = activeOrderedIsmIds[i];
          if (ismId) combined.add(ismId);
        }
        storeApi.getState().setApertureIds(combined);
      } else {
        storeApi.getState().setApertureIds(apertureIds);
      }
    }
  }, [
    storeApi,
    apertureIds,
    inApertureStarCount,
    isHydrated,
    activeOrderedIsmIds,
    totalInApertureIsmCount,
    liveApertureRadius,
  ]);
}
