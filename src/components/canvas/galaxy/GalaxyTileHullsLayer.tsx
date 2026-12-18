import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { getDeviceTierBudget } from '../../../services/deviceTierService';
import { useThreeTokenStore } from '../../../stores/useThreeTokenStore';
import type { GalaxyShardsIndexManifest } from '../../../types/galaxyShards';
import type { GalaxyTileEntityMetadata } from '../../../utils/galaxyTileCodec';
import { useSpatialFrame } from '../instrument/spatialFrameContext';
import { GalaxyTileHullsController } from './galaxyTileHullsController';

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

    const controller = useMemo(
      () =>
        new GalaxyTileHullsController({
          getMaxUploadsPerFrame: () => getDeviceTierBudget().maxGpuUploadsPerFrame,
        }),
      [],
    );

    useLayoutEffect(() => {
      controller.setFetchImpl(fetchImpl);
      controller.setGetMaxUploadsPerFrame(getMaxUploadsPerFrame);
    }, [controller, fetchImpl, getMaxUploadsPerFrame]);

    useEffect(() => {
      controller.setOnActiveEntitiesChange(onActiveEntitiesChange);
    }, [controller, onActiveEntitiesChange]);

    useEffect(() => {
      if (manifest) {
        controller.setManifest(manifest);
        invalidate();
      }
    }, [controller, manifest, invalidate]);

    useEffect(() => {
      controller.updateColors(categoryPlanet, stateFocus, categoryOrbit, gridSecondaryColor);
      invalidate();
    }, [controller, categoryPlanet, stateFocus, categoryOrbit, gridSecondaryColor, invalidate]);

    useEffect(() => {
      controller.updateOpacity(opacity);
      invalidate();
    }, [controller, opacity, invalidate]);

    useLayoutEffect(() => {
      controller.attachGroup(groupRef.current);
      return () => {
        controller.dispose();
      };
    }, [controller]);

    useFrame(({ gl }) => {
      const frameState = frameRef.current;
      const pixelRatio = typeof gl?.getPixelRatio === 'function' ? gl.getPixelRatio() : 1;
      controller.tickFrame(
        groupRef.current,
        frameState.focusPoint,
        frameState.apertureRadius,
        frameState.cameraDistance,
        pixelRatio,
        invalidate,
      );
    });

    return <group ref={groupRef} name="galaxy-tile-hulls-layer" />;
  },
);

GalaxyTileHullsLayer.displayName = 'GalaxyTileHullsLayer';
