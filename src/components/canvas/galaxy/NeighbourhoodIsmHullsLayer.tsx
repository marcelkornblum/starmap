import React, { useEffect, useRef } from 'react';
import type * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useIsomorphicLayoutEffect } from '../../../hooks/useIsomorphicLayoutEffect';
import { getDeviceTierBudget } from '../../../services/deviceTierService';
import type {
  NeighbourhoodIsmBatchSnapshot,
  NeighbourhoodIsmEntityMetadata,
} from '../../../services/galaxy/neighbourhoodIsmPacker';
import { useThreeTokenStore } from '../../../stores/useThreeTokenStore';
import { useUIStore } from '../../../stores/useUIStore';
import type { GalaxyShardsIndexManifest } from '../../../types/galaxyShards';
import { useOptionalSpatialEntityStoreApi } from '../entity/SpatialEntityContext';
import { useSpatialFrame } from '../instrument/spatialFrameContext';
import { NeighbourhoodIsmController } from './neighbourhoodIsmController';

const TILES_PER_GPU_BUCKET_UPLOAD = 64;

/** Props for `NeighbourhoodIsmHullsLayer`. */
export interface NeighbourhoodIsmHullsLayerProps {
  readonly opacity?: number;
  readonly manifest?: GalaxyShardsIndexManifest;
  readonly fetchImpl?: typeof fetch;
  readonly getMaxUploadsPerFrame?: () => number;
  readonly onActiveEntitiesChange?: (entities: readonly NeighbourhoodIsmEntityMetadata[]) => void;
  readonly onBatchSnapshotChange?: (batch: NeighbourhoodIsmBatchSnapshot) => void;
}

/**
 * Renders streamed `LOD 2` volumetric ISM and Local Bubble cavity hulls in parsec coordinates
 * and notifies parent scenes when the streamed ISM batch changes.
 */
export const NeighbourhoodIsmHullsLayer: React.FC<NeighbourhoodIsmHullsLayerProps> = React.memo(
  ({
    opacity = 1,
    manifest,
    fetchImpl,
    getMaxUploadsPerFrame,
    onActiveEntitiesChange,
    onBatchSnapshotChange,
  }) => {
    const { frameRef } = useSpatialFrame();
    const spatialEntityStore = useOptionalSpatialEntityStoreApi();
    const invalidate = useThree((s) => s.invalidate);

    const categoryPlanet = useThreeTokenStore((s) => s.tokens.categoryPlanet);
    const stateFocus = useThreeTokenStore((s) => s.tokens.stateFocus);
    const categoryOrbit = useThreeTokenStore((s) => s.tokens.categoryOrbit);
    const gridSecondaryColor = useThreeTokenStore((s) => s.tokens.gridSecondaryColor);

    const groupRef = useRef<THREE.Group>(null);
    const controllerRef = useRef<NeighbourhoodIsmController | null>(null);
    const invalidateRef = useRef(invalidate);
    const spatialEntityStoreRef = useRef(spatialEntityStore);
    const opacityRef = useRef(opacity);
    const manifestRef = useRef(manifest);
    const fetchImplRef = useRef(fetchImpl);
    const getMaxUploadsRef = useRef(getMaxUploadsPerFrame);
    const onActiveEntitiesRef = useRef(onActiveEntitiesChange);
    const onBatchSnapshotRef = useRef(onBatchSnapshotChange);
    const tokensRef = useRef({
      categoryPlanet,
      stateFocus,
      categoryOrbit,
      gridSecondaryColor,
    });

    useIsomorphicLayoutEffect(() => {
      invalidateRef.current = invalidate;
      spatialEntityStoreRef.current = spatialEntityStore;
      opacityRef.current = opacity;
      manifestRef.current = manifest;
      fetchImplRef.current = fetchImpl;
      getMaxUploadsRef.current = getMaxUploadsPerFrame;
      onActiveEntitiesRef.current = onActiveEntitiesChange;
      onBatchSnapshotRef.current = onBatchSnapshotChange;
      tokensRef.current = {
        categoryPlanet,
        stateFocus,
        categoryOrbit,
        gridSecondaryColor,
      };
    });

    useIsomorphicLayoutEffect(() => {
      const controller = new NeighbourhoodIsmController({
        getMaxUploadsPerFrame: () =>
          getDeviceTierBudget().maxGpuUploadsPerFrame * TILES_PER_GPU_BUCKET_UPLOAD,
        onQueueReady: () => {
          if (!useUIStore.getState().isCameraTransitioning) invalidateRef.current();
        },
      });
      controllerRef.current = controller;
      controller.setFetchImpl(fetchImplRef.current);
      controller.setGetMaxUploadsPerFrame(getMaxUploadsRef.current);
      controller.setOnActiveEntitiesChange(onActiveEntitiesRef.current);
      controller.setOnBatchSnapshotChange(onBatchSnapshotRef.current);
      controller.updateColors(
        tokensRef.current.categoryPlanet,
        tokensRef.current.stateFocus,
        tokensRef.current.categoryOrbit,
        tokensRef.current.gridSecondaryColor,
      );
      controller.updateOpacity(opacityRef.current);
      if (manifestRef.current) {
        controller.setManifest(manifestRef.current);
        invalidateRef.current();
      }
      controller.attachGroup(groupRef.current);

      return () => {
        controller.dispose();
        controllerRef.current = null;
      };
    }, []);

    useIsomorphicLayoutEffect(() => {
      const controller = controllerRef.current;
      if (!controller) return;
      controller.setFetchImpl(fetchImpl);
      controller.setGetMaxUploadsPerFrame(getMaxUploadsPerFrame);
    }, [fetchImpl, getMaxUploadsPerFrame]);

    useEffect(() => {
      if (!spatialEntityStore) return;
      let prevHoveredId = spatialEntityStore.getState().hoveredId;
      let prevFocusedId = spatialEntityStore.getState().focusedId;
      let prevSelectedIds = spatialEntityStore.getState().selectedIds;
      return spatialEntityStore.subscribe((state) => {
        if (
          state.hoveredId !== prevHoveredId ||
          state.focusedId !== prevFocusedId ||
          state.selectedIds !== prevSelectedIds
        ) {
          prevHoveredId = state.hoveredId;
          prevFocusedId = state.focusedId;
          prevSelectedIds = state.selectedIds;
          if (!useUIStore.getState().isCameraTransitioning) invalidateRef.current();
        }
      });
    }, [spatialEntityStore]);

    useEffect(() => {
      let prevTransitioning = useUIStore.getState().isCameraTransitioning;
      return useUIStore.subscribe((state) => {
        if (prevTransitioning && !state.isCameraTransitioning) {
          invalidateRef.current();
        }
        prevTransitioning = state.isCameraTransitioning;
      });
    }, []);

    useEffect(() => {
      controllerRef.current?.setOnActiveEntitiesChange(onActiveEntitiesChange);
    }, [onActiveEntitiesChange]);

    useEffect(() => {
      controllerRef.current?.setOnBatchSnapshotChange(onBatchSnapshotChange);
    }, [onBatchSnapshotChange]);

    useEffect(() => {
      const controller = controllerRef.current;
      if (!controller || !manifest) return;
      controller.setManifest(manifest);
      invalidateRef.current();
    }, [manifest]);

    useEffect(() => {
      const controller = controllerRef.current;
      if (!controller) return;
      controller.updateColors(categoryPlanet, stateFocus, categoryOrbit, gridSecondaryColor);
      invalidateRef.current();
    }, [categoryPlanet, stateFocus, categoryOrbit, gridSecondaryColor]);

    useEffect(() => {
      const controller = controllerRef.current;
      if (!controller) return;
      controller.updateOpacity(opacity);
      invalidateRef.current();
    }, [opacity]);

    useFrame(({ gl }) => {
      const controller = controllerRef.current;
      if (!controller) return;
      const frameState = frameRef.current;
      const pixelRatio = typeof gl?.getPixelRatio === 'function' ? gl.getPixelRatio() : 1;
      const entityState = spatialEntityStoreRef.current
        ? spatialEntityStoreRef.current.getState()
        : null;
      controller.tickFrame(
        groupRef.current,
        frameState.focusPoint,
        frameState.apertureRadius,
        frameState.cameraDistance,
        pixelRatio,
        entityState ? entityState.focusedId : null,
        entityState ? entityState.selectedId : null,
        entityState ? entityState.hoveredId : null,
        invalidateRef.current,
        entityState ? entityState.selectedIds : undefined,
      );
    });

    return <group ref={groupRef} name="neighbourhood-ism-hulls-layer" />;
  },
);

NeighbourhoodIsmHullsLayer.displayName = 'NeighbourhoodIsmHullsLayer';
