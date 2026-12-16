import React from 'react';
import { useFrame } from '@react-three/fiber';
import { useLazyRef } from '../../../hooks/useLazyRef';
import { evaluateApertureEntities } from '../../../utils/spatialMath';
import {
  type SpatialEntityState,
} from './SpatialEntityStore';
import { useSpatialFrameSafe } from '../instrument/spatialFrameContext';
import { FRAME_PRIORITY } from '../engineConfig';
import { getApertureActiveCutoffForViewportWidth } from '../../../services/deviceTierService';
import { useActiveStarsStore } from '../../../stores/useActiveStarsStore';
import { useSpatialEntityStoreApi } from './SpatialEntityContext';

const APERTURE_EPSILON = 0.05;

function commitApertureState(
  state: SpatialEntityState,
  idsChanged: boolean,
  scratch: Set<string>,
  frameChanged: boolean,
  fx: number,
  fy: number,
  fz: number,
  radius: number,
): void {
  if (idsChanged) {
    state.setApertureIds(new Set(scratch));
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
  const scratchApertureRef = useLazyRef(() => new Set<string>());
  const scratchStellarRef = useLazyRef(() => new Set<string>());

  useFrame(() => {
    if (!frameCtx?.frameRef?.current) return;
    const { focusPoint, apertureRadius } = frameCtx.frameRef.current;
    const state = store.getState();
    const currentAperture = state.apertureIds;
    let idsChanged = false;
    const scratch = scratchApertureRef.current;
    const scratchStellar = scratchStellarRef.current;

    const activeCutoff = getApertureActiveCutoffForViewportWidth();
    const isNeighbourhoodFrame = frameCtx.frame.id === 'galactic';
    const starsState = useActiveStarsStore.getState();
    const allowStellarEvaluation =
      !isNeighbourhoodFrame ||
      (starsState.isHydrated && starsState.summaries.length <= activeCutoff);

    evaluateApertureEntities(
      state.entities,
      focusPoint.x,
      focusPoint.y,
      focusPoint.z,
      apertureRadius,
      allowStellarEvaluation,
      activeCutoff,
      scratch,
      scratchStellar,
    );

    if (scratch.size !== currentAperture.size) {
      idsChanged = true;
    } else {
      for (const id of scratch) {
        if (!currentAperture.has(id)) {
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
        scratch,
        frameChanged,
        focusPoint.x,
        focusPoint.y,
        focusPoint.z,
        apertureRadius,
      );
    }
  }, FRAME_PRIORITY.entityAperture);

  return null;
};
