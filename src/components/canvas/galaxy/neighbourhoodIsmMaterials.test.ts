import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GALAXY_CONFIDENCE_FLOAT_CONFIRMED } from '../../../services/galaxy/galaxyTileMeshPacker';
import {
  NEIGHBOURHOOD_HULL_NEAR_FADE_PC,
  createNeighbourhoodHullMaterial,
} from './neighbourhoodIsmMaterials';

describe('createNeighbourhoodHullMaterial', () => {
  it('configures parsec-calibrated cavity-hatch instanced material with FrontSide', () => {
    const material = createNeighbourhoodHullMaterial('cavity-hatch', true, true, THREE.DoubleSide);

    expect(material.side).toBe(THREE.FrontSide);
    expect(material.uniforms.uNearFadeRange.value.x).toBe(NEIGHBOURHOOD_HULL_NEAR_FADE_PC[0]);
    expect(material.uniforms.uNearFadeRange.value.y).toBe(NEIGHBOURHOOD_HULL_NEAR_FADE_PC[1]);
    expect(material.uniforms.uZoomFadeRange.value.x).toBe(10);
    expect(material.uniforms.uZoomFadeRange.value.y).toBe(120);
    expect(material.uniforms.uCloseOpacityScale.value).toBeCloseTo(0.62);
    expect(material.uniforms.uOpacityScale.value).toBeCloseTo(0.72);
    expect(material.uniforms.uConfidence.value).toBe(GALAXY_CONFIDENCE_FLOAT_CONFIRMED);

    material.dispose();
  });

  it('configures cloud-hachure non-instanced material respecting explicit meshSide', () => {
    const material = createNeighbourhoodHullMaterial('cloud-hachure', false, false, THREE.BackSide);

    expect(material.side).toBe(THREE.BackSide);
    expect(material.uniforms.uNearFadeRange.value.x).toBe(NEIGHBOURHOOD_HULL_NEAR_FADE_PC[0]);
    expect(material.uniforms.uNearFadeRange.value.y).toBe(NEIGHBOURHOOD_HULL_NEAR_FADE_PC[1]);
    expect(material.uniforms.uCloseOpacityScale.value).toBeCloseTo(0.56);
    expect(material.uniforms.uOpacityScale.value).toBeCloseTo(0.72);

    material.dispose();
  });
});
