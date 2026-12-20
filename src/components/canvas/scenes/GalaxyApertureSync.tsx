import React, { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { GalaxySpatialHashGrid } from '../../../services/galaxy/galaxySpatialHash';
import { useGalaxyApertureStore } from '../../../stores/useGalaxyApertureStore';
import { useIsomorphicLayoutEffect } from '../../../hooks/useIsomorphicLayoutEffect';
import { useLazyRef } from '../../../hooks/useLazyRef';
import type { SpatialEntityDefinition } from '../../../types/spatial';
import { useSpatialEntityStoreApi } from '../entity';
import { FRAME_PRIORITY } from '../engineConfig';
import { useSpatialFrameSafe } from '../instrument/spatialFrameContext';
import { GalaxyApertureSyncController } from './galaxyApertureSyncController';

export interface GalaxyApertureSyncProps {
  readonly grid: GalaxySpatialHashGrid;
  readonly landmarkById: ReadonlyMap<string, SpatialEntityDefinition>;
  readonly onCommittedActiveEntities?: (entities: SpatialEntityDefinition[]) => void;
}

/**
 * Evaluates `/galaxy` `GalaxySpatialHashGrid` membership inside `useFrame` with zero hot-path
 * heap allocations and synchronises scene reticles and `<BodiesPanel scope="galaxy" />` at `<= 10 Hz`.
 */
export const GalaxyApertureSync: React.FC<GalaxyApertureSyncProps> = React.memo(
  ({ grid, landmarkById, onCommittedActiveEntities }) => {
    const frameCtx = useSpatialFrameSafe();
    const storeApi = useSpatialEntityStoreApi();
    const invalidate = useThree((s) => s.invalidate);
    const scratchFocusTupleRef = useLazyRef<[number, number, number]>(() => [0, 0, 0]);
    const controllerRef = useRef<GalaxyApertureSyncController | null>(null);
    const latestRefs = useRef({ grid, landmarkById, storeApi, onCommittedActiveEntities, invalidate });

    useIsomorphicLayoutEffect(() => {
      latestRefs.current.grid = grid;
      latestRefs.current.landmarkById = landmarkById;
      latestRefs.current.storeApi = storeApi;
      latestRefs.current.onCommittedActiveEntities = onCommittedActiveEntities;
      latestRefs.current.invalidate = invalidate;
      controllerRef.current?.syncRefs(storeApi, onCommittedActiveEntities, invalidate);
    });

    useIsomorphicLayoutEffect(() => {
      const refs = latestRefs.current;
      const controller = new GalaxyApertureSyncController(refs.grid, refs.landmarkById, refs.storeApi);
      controller.syncRefs(refs.storeApi, refs.onCommittedActiveEntities, refs.invalidate);
      controllerRef.current = controller;
      return () => {
        controller.dispose();
        if (controllerRef.current === controller) controllerRef.current = null;
      };
    }, []);

    useEffect(() => {
      controllerRef.current?.updateIndex(grid, landmarkById);
      invalidate?.();
    }, [grid, landmarkById, invalidate]);

    useEffect(() => {
      return storeApi.subscribe((state, prev) => {
        if (state.hoveredId !== prev.hoveredId) {
          controllerRef.current?.onHoveredIdChanged(state.hoveredId);
        } else if (state.focusedId !== prev.focusedId || state.selectedIds !== prev.selectedIds) {
          controllerRef.current?.rebuildActiveEntities();
        }
      });
    }, [storeApi]);

    useFrame((r3fState) => {
      const frameState = frameCtx?.frameRef?.current;
      const controller = controllerRef.current;
      if (!frameState || !controller) return;
      const fp = frameState.focusPoint;
      const focusTuple = scratchFocusTupleRef.current;
      focusTuple[0] = fp.x; focusTuple[1] = fp.y; focusTuple[2] = fp.z;
      const storeState = storeApi.getState();
      const overrideEntity = useGalaxyApertureStore.getState().focusedOverrideEntity;
      const pinnedFocusedId = overrideEntity ? overrideEntity.id : storeState.focusedId;
      controller.tickAperture(
        focusTuple, frameState.apertureRadius, r3fState?.size?.width,
        pinnedFocusedId, storeState.selectedIds, storeState.hoveredId,
      );
    }, FRAME_PRIORITY.entityAperture);

    return null;
  },
);

GalaxyApertureSync.displayName = 'GalaxyApertureSync';
