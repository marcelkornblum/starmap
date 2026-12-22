import * as THREE from 'three';
import { GALAXY_CONFIDENCE_FLOAT_CONFIRMED } from '../../../config/galacticConstants';
import type { GalaxyHullPatternMode } from '../../../services/galaxy/galaxyTileMeshPacker';
import { CartographicHullMaterial } from '../materials/CartographicHullMaterial';
import { CARTOGRAPHIC_HULL_DEFAULT_OUTSIDE_ALPHA_SCALE } from '../materials/cartographicHullShaders';

/** Parsec-calibrated near-camera fade range `[startPc, endPc]` for Neighbourhood ISM hulls. */
export const NEIGHBOURHOOD_HULL_NEAR_FADE_PC: readonly [number, number] = [1.5, 8.0];

const CAVITY_ZOOM_FADE_PC: readonly [number, number] = [10.0, 120.0];
const CLOUD_ZOOM_FADE_PC: readonly [number, number] = [10.0, 120.0];
const CAVITY_CLOSE_OPACITY_SCALE = 0.62;
const CAVITY_OPACITY_SCALE = 0.72;
const CAVITY_OUTSIDE_ALPHA_SCALE = CARTOGRAPHIC_HULL_DEFAULT_OUTSIDE_ALPHA_SCALE;
const CLOUD_CLOSE_OPACITY_SCALE = 0.56;
const CLOUD_OPACITY_SCALE = 0.72;
const CLOUD_OUTSIDE_ALPHA_SCALE = CARTOGRAPHIC_HULL_DEFAULT_OUTSIDE_ALPHA_SCALE;

/** Creates a parsec-calibrated `CartographicHullMaterial` for `/neighbourhood` ISM hulls. */
export function createNeighbourhoodHullMaterial(
  patternMode: GalaxyHullPatternMode,
  instanced: boolean,
  useVertexConfidence: boolean,
  meshSide: THREE.Side = THREE.DoubleSide,
): CartographicHullMaterial {
  const isCavity = patternMode === 'cavity-hatch';
  return new CartographicHullMaterial({
    patternMode,
    instanced,
    useVertexConfidence,
    confidence: GALAXY_CONFIDENCE_FLOAT_CONFIRMED,
    nearFadeRange: NEIGHBOURHOOD_HULL_NEAR_FADE_PC,
    zoomFadeRange: isCavity ? CAVITY_ZOOM_FADE_PC : CLOUD_ZOOM_FADE_PC,
    closeOpacityScale: isCavity ? CAVITY_CLOSE_OPACITY_SCALE : CLOUD_CLOSE_OPACITY_SCALE,
    opacityScale: isCavity ? CAVITY_OPACITY_SCALE : CLOUD_OPACITY_SCALE,
    outsideAlphaScale: isCavity ? CAVITY_OUTSIDE_ALPHA_SCALE : CLOUD_OUTSIDE_ALPHA_SCALE,
    side: instanced ? THREE.FrontSide : meshSide,
  });
}
