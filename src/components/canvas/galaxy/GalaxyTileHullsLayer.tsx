import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useIsomorphicLayoutEffect } from '../../../hooks/useIsomorphicLayoutEffect';
import { useLazyRef } from '../../../hooks/useLazyRef';
import { getDeviceTierBudget } from '../../../services/deviceTierService';
import type { GalaxyHullBatchSnapshot } from '../../../services/galaxy/galaxyTileBatching';
import { useThreeTokenStore } from '../../../stores/useThreeTokenStore';
import { useUIStore } from '../../../stores/useUIStore';
import type { GalaxyShardsIndexManifest } from '../../../types/galaxyShards';
import { copyVector3WorldToData, scaleScalarWorldToData } from '../../../utils/frameScale';
import type { GalaxyTileEntityMetadata } from '../../../utils/galaxyTileCodec';
import { useOptionalSpatialEntityStoreApi } from '../entity/SpatialEntityContext';
import { useSpatialFrame } from '../instrument/spatialFrameContext';
import { GalaxyTileHullsController } from './galaxyTileHullsController';
import { GALAXY_TILE_HULLS_CONFIG, type TileHullsSceneConfig } from './tileHullsConfig';

export interface GalaxyTileHullsLayerProps {
  readonly config?: TileHullsSceneConfig;
  readonly opacity?: number;
  readonly manifest?: GalaxyShardsIndexManifest;
  readonly fetchImpl?: typeof fetch;
  readonly getMaxBucketRebuildsPerFrame?: () => number;
  readonly onActiveEntitiesChange?: (entities: readonly GalaxyTileEntityMetadata[]) => void;
  readonly onBatchSnapshotChange?: (batch: GalaxyHullBatchSnapshot) => void;
}

export const GalaxyTileHullsLayer: React.FC<GalaxyTileHullsLayerProps> = React.memo(
  ({
    config = GALAXY_TILE_HULLS_CONFIG,
    opacity = 1,
    manifest,
    fetchImpl,
    getMaxBucketRebuildsPerFrame,
    onActiveEntitiesChange,
    onBatchSnapshotChange,
  }) => {
    const { frame, frameRef } = useSpatialFrame();
    const spatialEntityStore = useOptionalSpatialEntityStoreApi();
    const invalidate = useThree((s) => s.invalidate);

    const categoryPlanet = useThreeTokenStore((s) => s.tokens.categoryPlanet);
    const stateFocus = useThreeTokenStore((s) => s.tokens.stateFocus);
    const categoryOrbit = useThreeTokenStore((s) => s.tokens.categoryOrbit);
    const gridSecondaryColor = useThreeTokenStore((s) => s.tokens.gridSecondaryColor);

    const groupRef = useRef<THREE.Group>(null);
    const controllerRef = useRef<GalaxyTileHullsController | null>(null);
    const scratchFocusPcRef = useLazyRef(() => new THREE.Vector3());
    const invalidateRef = useRef(invalidate);
    const spatialEntityStoreRef = useRef(spatialEntityStore);
    const opacityRef = useRef(opacity);
    const manifestRef = useRef(manifest);
    const fetchImplRef = useRef(fetchImpl);
    const getMaxRebuildsRef = useRef(getMaxBucketRebuildsPerFrame);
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
      getMaxRebuildsRef.current = getMaxBucketRebuildsPerFrame;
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
      const defer = config.deferInvalidateDuringTransition;
      const controller = new GalaxyTileHullsController({
        config,
        getMaxBucketRebuildsPerFrame: () => getDeviceTierBudget().maxGpuUploadsPerFrame,
        shouldDeferInvalidate: defer ? () => useUIStore.getState().isCameraTransitioning : undefined,
        onQueueReady: () => {
          if (!defer || !useUIStore.getState().isCameraTransitioning) invalidateRef.current();
        },
      });
      controllerRef.current = controller;
      controller.setFetchImpl(fetchImplRef.current);
      controller.setGetMaxBucketRebuildsPerFrame(getMaxRebuildsRef.current);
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
    }, [config]);

    useIsomorphicLayoutEffect(() => {
      const controller = controllerRef.current;
      if (!controller) return;
      controller.setFetchImpl(fetchImpl);
      controller.setGetMaxBucketRebuildsPerFrame(getMaxBucketRebuildsPerFrame);
    }, [fetchImpl, getMaxBucketRebuildsPerFrame]);

    useEffect(() => {
      if (!config.deferInvalidateDuringTransition || !spatialEntityStore) return;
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
    }, [config.deferInvalidateDuringTransition, spatialEntityStore]);

    useEffect(() => {
      if (!config.deferInvalidateDuringTransition) return;
      let prevTransitioning = useUIStore.getState().isCameraTransitioning;
      return useUIStore.subscribe((state) => {
        if (prevTransitioning && !state.isCameraTransitioning) {
          invalidateRef.current();
        }
        prevTransitioning = state.isCameraTransitioning;
      });
    }, [config.deferInvalidateDuringTransition]);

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
      const focusPointPc = copyVector3WorldToData(scratchFocusPcRef.current, frameState.focusPoint, frame);
      const apertureRadiusPc = scaleScalarWorldToData(frameState.apertureRadius, frame);
      const cameraDistancePc = scaleScalarWorldToData(frameState.cameraDistance, frame);
      const entityState = spatialEntityStoreRef.current
        ? spatialEntityStoreRef.current.getState()
        : null;
      controller.tickFrame(
        groupRef.current,
        focusPointPc,
        apertureRadiusPc,
        cameraDistancePc,
        pixelRatio,
        invalidateRef.current,
        entityState ?? undefined,
      );
    });

    return <group ref={groupRef} name={config.groupName} />;
  },
);

GalaxyTileHullsLayer.displayName = 'GalaxyTileHullsLayer';
