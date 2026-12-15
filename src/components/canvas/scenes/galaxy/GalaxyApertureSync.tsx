import React from 'react';
import { useFrame } from '@react-three/fiber';
import { useLazyRef } from '../../../../hooks/useLazyRef';
import {
  collectGalaxyApertureRegionIds,
  quantiseGalaxyKpc,
} from '../../../../services/details/galaxyBodiesExtractor';
import type { GalaxyRegionRecord } from '../../../../types/galaxyField';
import {
  areSetsEqual,
  useSpatialEntityStoreApi,
  type SpatialEntityState,
} from '../../entity';
import { FRAME_PRIORITY } from '../../engineConfig';
import { useSpatialFrameSafe } from '../../instrument/spatialFrameContext';

export interface GalaxyApertureSyncProps {
  readonly regions: readonly GalaxyRegionRecord[];
}

interface LastEvaluatedKey {
  qx: number;
  qy: number;
  qz: number;
  qr: number;
  regions: readonly GalaxyRegionRecord[] | null;
}

function commitGalaxyApertureState(
  state: SpatialEntityState,
  idsChanged: boolean,
  scratch: Set<string>,
  frameChanged: boolean,
  qx: number,
  qy: number,
  qz: number,
  qr: number,
): void {
  if (idsChanged) {
    state.setApertureIds(new Set(scratch));
  }
  if (frameChanged) {
    state.setApertureFrame([qx, qy, qz], qr);
  }
}

/**
 * Evaluates 1:N sphere–ellipsoid aperture overlap for galactic macro regions at
 * `FRAME_PRIORITY.entityAperture` with zero per-frame allocations.
 */
export const GalaxyApertureSync: React.FC<GalaxyApertureSyncProps> = React.memo(({ regions }) => {
  const frameCtx = useSpatialFrameSafe();
  const store = useSpatialEntityStoreApi();
  const scratchApertureRef = useLazyRef(() => new Set<string>());
  const lastEvaluatedRef = useLazyRef<LastEvaluatedKey>(() => ({
    qx: Number.NaN,
    qy: Number.NaN,
    qz: Number.NaN,
    qr: Number.NaN,
    regions: null,
  }));

  useFrame(() => {
    const liveFrame = frameCtx?.frameRef?.current;
    if (!liveFrame) return;

    const { focusPoint, apertureRadius } = liveFrame;
    const qx = quantiseGalaxyKpc(focusPoint.x);
    const qy = quantiseGalaxyKpc(focusPoint.y);
    const qz = quantiseGalaxyKpc(focusPoint.z);
    const qr = Math.max(0, quantiseGalaxyKpc(apertureRadius));

    const last = lastEvaluatedRef.current;
    if (
      last.qx === qx &&
      last.qy === qy &&
      last.qz === qz &&
      last.qr === qr &&
      last.regions === regions
    ) {
      return;
    }

    last.qx = qx;
    last.qy = qy;
    last.qz = qz;
    last.qr = qr;
    last.regions = regions;

    const scratch = scratchApertureRef.current;
    collectGalaxyApertureRegionIds(regions, qx, qy, qz, qr, scratch);

    const state = store.getState();
    const idsChanged = !areSetsEqual(state.apertureIds, scratch);
    const prevCenter = state.apertureCenter;
    const prevRadius = state.apertureRadius;
    const frameChanged =
      prevCenter === null ||
      prevRadius === null ||
      prevCenter[0] !== qx ||
      prevCenter[1] !== qy ||
      prevCenter[2] !== qz ||
      prevRadius !== qr;

    if (idsChanged || frameChanged) {
      commitGalaxyApertureState(state, idsChanged, scratch, frameChanged, qx, qy, qz, qr);
    }
  }, FRAME_PRIORITY.entityAperture);

  return null;
});

GalaxyApertureSync.displayName = 'GalaxyApertureSync';
