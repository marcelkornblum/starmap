import React, { useEffect, useRef } from 'react';
import type * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useIsomorphicLayoutEffect } from '../../../hooks/useIsomorphicLayoutEffect';
import { getDeviceTierBudget } from '../../../services/deviceTierService';
import { useThreeTokenStore } from '../../../stores/useThreeTokenStore';
import type { GalaxyShardsIndexManifest } from '../../../types/galaxyShards';
import type { GalaxyTileEntityMetadata } from '../../../utils/galaxyTileCodec';
import { useSpatialFrame } from '../instrument/spatialFrameContext';
import { GalaxyTileHullsController } from './galaxyTileHullsController';

const TILES_PER_GPU_BUCKET_UPLOAD = 64;

export interface GalaxyTileHullsLayerProps {
  readonly opacity?: number;
  readonly manifest?: GalaxyShardsIndexManifest;
  readonly fetchImpl?: typeof fetch;
  readonly getMaxUploadsPerFrame?: () => number;
  readonly onActiveEntitiesChange?: (entities: readonly GalaxyTileEntityMetadata[]) => void;
}

export const GalaxyTileHullsLayer: React.FC<GalaxyTileHullsLayerProps> = React.memo(
  ({
    opacity = 1,
    manifest,
    fetchImpl,
    getMaxUploadsPerFrame,
    onActiveEntitiesChange,
  }) => {
    const { frameRef } = useSpatialFrame();
    const invalidate = useThree((s) => s.invalidate);

    const categoryPlanet = useThreeTokenStore((s) => s.tokens.categoryPlanet);
    const stateFocus = useThreeTokenStore((s) => s.tokens.stateFocus);
    const categoryOrbit = useThreeTokenStore((s) => s.tokens.categoryOrbit);
    const gridSecondaryColor = useThreeTokenStore((s) => s.tokens.gridSecondaryColor);

    const groupRef = useRef<THREE.Group>(null);
    const controllerRef = useRef<GalaxyTileHullsController | null>(null);
    const invalidateRef = useRef(invalidate);
    const opacityRef = useRef(opacity);
    const manifestRef = useRef(manifest);
    const fetchImplRef = useRef(fetchImpl);
    const getMaxUploadsRef = useRef(getMaxUploadsPerFrame);
    const onActiveEntitiesRef = useRef(onActiveEntitiesChange);
    const tokensRef = useRef({
      categoryPlanet,
      stateFocus,
      categoryOrbit,
      gridSecondaryColor,
    });

    useIsomorphicLayoutEffect(() => {
      invalidateRef.current = invalidate;
      opacityRef.current = opacity;
      manifestRef.current = manifest;
      fetchImplRef.current = fetchImpl;
      getMaxUploadsRef.current = getMaxUploadsPerFrame;
      onActiveEntitiesRef.current = onActiveEntitiesChange;
      tokensRef.current = {
        categoryPlanet,
        stateFocus,
        categoryOrbit,
        gridSecondaryColor,
      };
    });

    useIsomorphicLayoutEffect(() => {
      const controller = new GalaxyTileHullsController({
        getMaxUploadsPerFrame: () =>
          getDeviceTierBudget().maxGpuUploadsPerFrame * TILES_PER_GPU_BUCKET_UPLOAD,
        onQueueReady: () => invalidateRef.current(),
      });
      controllerRef.current = controller;
      controller.setFetchImpl(fetchImplRef.current);
      controller.setGetMaxUploadsPerFrame(getMaxUploadsRef.current);
      controller.setOnActiveEntitiesChange(onActiveEntitiesRef.current);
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
      controllerRef.current?.setOnActiveEntitiesChange(onActiveEntitiesChange);
    }, [onActiveEntitiesChange]);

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
      controller.tickFrame(
        groupRef.current,
        frameState.focusPoint,
        frameState.apertureRadius,
        frameState.cameraDistance,
        pixelRatio,
        invalidateRef.current,
      );
    });

    return <group ref={groupRef} name="galaxy-tile-hulls-layer" />;
  },
);

GalaxyTileHullsLayer.displayName = 'GalaxyTileHullsLayer';
