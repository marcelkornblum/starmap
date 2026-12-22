import React from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useLazyRef } from '../../../hooks/useLazyRef';
import {
  type SpatialEntityState,
} from './SpatialEntityStore';
import { useSpatialFrameSafe } from '../instrument/spatialFrameContext';
import { FRAME_PRIORITY } from '../engineConfig';
import { getApertureActiveCutoff } from '../../../services/deviceTierService';
import { useActiveStarsStore } from '../../../stores/useActiveStarsStore';
import { useNeighbourhoodIsmStore } from '../../../stores/useNeighbourhoodIsmStore';
import { useSpatialEntityStoreApi } from './SpatialEntityContext';

const APERTURE_EPSILON = 0.05;
const APERTURE_FRAME_EVAL_EPSILON = 1e-4;

interface LastApertureEvalSnapshot {
  hasEvaluated: boolean;
  fx: number;
  fy: number;
  fz: number;
  radius: number;
  cutoff: number;
  isHydrated: boolean;
  streamedCount: number;
  ismCount: number;
  entities: SpatialEntityState['entities'] | null;
  apertureIds: SpatialEntityState['apertureIds'] | null;
}

function commitApertureState(
  state: SpatialEntityState,
  idsChanged: boolean,
  scratchIds: readonly string[],
  scratchCount: number,
  frameChanged: boolean,
  fx: number,
  fy: number,
  fz: number,
  radius: number,
): void {
  if (idsChanged) {
    const nextIds = new Set<string>();
    for (let i = 0; i < scratchCount; i++) {
      const id = scratchIds[i];
      if (id !== undefined) nextIds.add(id);
    }
    state.setApertureIds(nextIds);
  }
  if (frameChanged) {
    state.setApertureFrame([fx, fy, fz], radius);
  }
}

/**
 * ApertureEvaluator (§2.1 / §2.2):
 * Runs at FRAME_PRIORITY.entityAperture, right after SpatialFrameProvider computes
 * focusPoint and apertureRadius.
 * Evaluates spatial proximity across all registered entities in the store in a single
 * centralised pass and updates store.apertureIds atomically.
 */
export const ApertureEvaluator: React.FC = () => {
  const frameCtx = useSpatialFrameSafe();
  const store = useSpatialEntityStoreApi();
  const scratchIdsRef = useLazyRef<string[]>(() => []);
  const lastEvalRef = useLazyRef<LastApertureEvalSnapshot>(() => ({
    hasEvaluated: false,
    fx: 0,
    fy: 0,
    fz: 0,
    radius: 0,
    cutoff: -1,
    isHydrated: false,
    streamedCount: -1,
    ismCount: -1,
    entities: null,
    apertureIds: null,
  }));

  useFrame((r3fState) => {
    if (!frameCtx?.frameRef?.current || frameCtx.frameRef.current.frame.id === 'galaxy') return;
    const { focusPoint, apertureRadius } = frameCtx.frameRef.current;
    const state = store.getState();
    const activeCutoff = getApertureActiveCutoff(r3fState?.size?.width ?? 0);
    const isGalactic = frameCtx.frameRef.current.frame.id === 'galactic';
    const starsState = useActiveStarsStore.getState();
    const isHydrated = isGalactic ? starsState.isHydrated : true;
    const streamedInApertureCount = isGalactic ? starsState.summaries.length : 0;
    const ismInApertureCount = isGalactic
      ? useNeighbourhoodIsmStore.getState().totalInApertureIsmCount
      : 0;
    const prevEval = lastEvalRef.current;
    if (
      prevEval.hasEvaluated &&
      state.apertureCenter !== null &&
      state.apertureRadius !== null &&
      prevEval.entities === state.entities &&
      prevEval.apertureIds === state.apertureIds &&
      prevEval.cutoff === activeCutoff &&
      prevEval.isHydrated === isHydrated &&
      prevEval.streamedCount === streamedInApertureCount &&
      prevEval.ismCount === ismInApertureCount &&
      Math.abs(focusPoint.x - prevEval.fx) <= APERTURE_FRAME_EVAL_EPSILON &&
      Math.abs(focusPoint.y - prevEval.fy) <= APERTURE_FRAME_EVAL_EPSILON &&
      Math.abs(focusPoint.z - prevEval.fz) <= APERTURE_FRAME_EVAL_EPSILON &&
      Math.abs(apertureRadius - prevEval.radius) <= APERTURE_FRAME_EVAL_EPSILON
    ) {
      return;
    }

    const rSq = apertureRadius * apertureRadius;
    const currentAperture = state.apertureIds;
    let idsChanged = false;
    const scratchIds = scratchIdsRef.current;
    let scratchCount = 0;

    if (isHydrated) {
      const entities = state.entities;
      let ismInStoreCount = 0;
      let nonIsmInStoreCount = 0;
      for (const id in entities) {
        if (!Object.prototype.hasOwnProperty.call(entities, id)) continue;
        const entity = entities[id];
        if (!entity) continue;
        const pos = entity.position;
        let x = 0;
        let y = 0;
        let z = 0;
        if (pos instanceof THREE.Vector3) {
          x = pos.x;
          y = pos.y;
          z = pos.z;
        } else if (Array.isArray(pos)) {
          x = pos[0];
          y = pos[1];
          z = pos[2];
        }
        const dx = x - focusPoint.x;
        const dy = y - focusPoint.y;
        const dz = z - focusPoint.z;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq <= rSq) {
          scratchIds[scratchCount] = id;
          scratchCount += 1;
          if (entity.data?.isIsmStructure === true) {
            ismInStoreCount += 1;
          } else {
            nonIsmInStoreCount += 1;
          }
        }
      }

      const combinedInApertureCount =
        Math.max(streamedInApertureCount, nonIsmInStoreCount) +
        Math.max(ismInApertureCount, ismInStoreCount);
      if (combinedInApertureCount > activeCutoff) {
        scratchCount = 0;
      }
    }

    if (scratchCount !== currentAperture.size) {
      idsChanged = true;
    } else {
      for (let i = 0; i < scratchCount; i++) {
        const id = scratchIds[i];
        if (id === undefined || !currentAperture.has(id)) {
          idsChanged = true;
          break;
        }
      }
    }

    const prevCenter = state.apertureCenter;
    const prevRadius = state.apertureRadius;
    const frameChanged =
      prevCenter === null ||
      prevRadius === null ||
      Math.abs(prevCenter[0] - focusPoint.x) > APERTURE_EPSILON ||
      Math.abs(prevCenter[1] - focusPoint.y) > APERTURE_EPSILON ||
      Math.abs(prevCenter[2] - focusPoint.z) > APERTURE_EPSILON ||
      Math.abs(prevRadius - apertureRadius) > APERTURE_EPSILON;

    if (idsChanged || frameChanged) {
      commitApertureState(
        state,
        idsChanged,
        scratchIds,
        scratchCount,
        frameChanged,
        focusPoint.x,
        focusPoint.y,
        focusPoint.z,
        apertureRadius,
      );
    }

    const nextState = idsChanged || frameChanged ? store.getState() : state;
    prevEval.hasEvaluated = true;
    prevEval.fx = focusPoint.x;
    prevEval.fy = focusPoint.y;
    prevEval.fz = focusPoint.z;
    prevEval.radius = apertureRadius;
    prevEval.cutoff = activeCutoff;
    prevEval.isHydrated = isHydrated;
    prevEval.streamedCount = streamedInApertureCount;
    prevEval.ismCount = ismInApertureCount;
    prevEval.entities = nextState.entities;
    prevEval.apertureIds = nextState.apertureIds;
  }, FRAME_PRIORITY.entityAperture);

  return null;
};
