import { describe, expect, it } from 'vitest';
import {
  GALAXY_CAMERA_PRESET_KEYS,
  GALAXY_CONFIDENCE_TIERS,
  GALAXY_DATA_REGIMES,
  GALAXY_REGION_KINDS,
  isGalaxyCameraPresetKey,
  isGalaxyConfidenceTier,
  isGalaxyDataRegime,
  isGalaxyRegionKind,
  type DecodedGalaxyField,
  type GalaxyCameraPreset,
  type GalaxyFieldHeader,
  type GalaxyFieldSample,
  type GalaxyFrameMeta,
  type GalaxyMidplaneSlice,
  type GalaxyRegionHull,
  type GalaxyRegionRecord,
  type GalaxyRegionsCatalog,
} from './galaxyField';

describe('galaxyField runtime enums and guards', () => {
  it('exposes the canonical region kinds and validates them', () => {
    expect(GALAXY_REGION_KINDS).toEqual([
      'origin',
      'arm',
      'bar',
      'cloud',
      'bubble',
      'landmark',
    ]);
    for (const kind of GALAXY_REGION_KINDS) {
      expect(isGalaxyRegionKind(kind)).toBe(true);
    }
    expect(isGalaxyRegionKind('sector')).toBe(false);
    expect(isGalaxyRegionKind(42)).toBe(false);
  });

  it('exposes the canonical confidence tiers and validates them', () => {
    expect(GALAXY_CONFIDENCE_TIERS).toEqual([
      'confirmed',
      'candidate',
      'projected',
    ]);
    for (const tier of GALAXY_CONFIDENCE_TIERS) {
      expect(isGalaxyConfidenceTier(tier)).toBe(true);
    }
    expect(isGalaxyConfidenceTier('unverified')).toBe(false);
    expect(isGalaxyConfidenceTier(null)).toBe(false);
  });

  it('exposes the canonical data regimes and validates them', () => {
    expect(GALAXY_DATA_REGIMES).toEqual([
      'empirical',
      'radio-kinematic',
      'parametric',
    ]);
    for (const regime of GALAXY_DATA_REGIMES) {
      expect(isGalaxyDataRegime(regime)).toBe(true);
    }
    expect(isGalaxyDataRegime('synthetic')).toBe(false);
    expect(isGalaxyDataRegime(undefined)).toBe(false);
  });

  it('exposes the canonical camera preset keys and validates them', () => {
    expect(GALAXY_CAMERA_PRESET_KEYS).toEqual(['landing', 'solarQuadrant']);
    for (const key of GALAXY_CAMERA_PRESET_KEYS) {
      expect(isGalaxyCameraPresetKey(key)).toBe(true);
    }
    expect(isGalaxyCameraPresetKey('overview')).toBe(false);
    expect(isGalaxyCameraPresetKey({})).toBe(false);
  });
});

describe('galaxyField type contracts', () => {
  it('models binary field headers, decoded payloads, samples, and slices', () => {
    const header: GalaxyFieldHeader = {
      magic: 0x47414c58,
      version: 1,
      channels: 4,
      nx: 2,
      ny: 2,
      nz: 2,
      flags: 0,
      boundsMin: [-20, -20, -3],
      boundsMax: [20, 20, 3],
      channelScales: [1, 1, 1, 1],
    };
    const decoded: DecodedGalaxyField = {
      header,
      data: new Uint8Array(2 * 2 * 2 * 4),
    };
    const sample: GalaxyFieldSample = {
      armDisc: 0.25,
      barDensity: 0.5,
      gasDensity: 0.75,
      bubbleVoid: 0.1,
    };
    const slice: GalaxyMidplaneSlice = {
      nx: 2,
      ny: 2,
      zKpc: 0,
      boundsMin: [-20, -20],
      boundsMax: [20, 20],
      data: new Float32Array(2 * 2 * 4),
    };

    expect(decoded.data.byteLength).toBe(32);
    expect(sample.armDisc).toBe(0.25);
    expect(slice.data.length).toBe(16);
  });

  it('models region hulls, region records, presets, and catalog envelopes', () => {
    const hull: GalaxyRegionHull = {
      id: 'hull-01',
      positionKpc: [0, 8.2, 0],
      semiAxesKpc: [0.3, 0.3, 0.15],
      yawDeg: 15,
      renderHull: true,
    };
    const region: GalaxyRegionRecord = {
      id: 'reg-01',
      slug: 'region-alpha',
      name: 'Region Alpha',
      kind: 'origin',
      positionKpc: [0, 8.2, 0],
      galactocentricRadiusKpc: 8.2,
      heliocentricDistanceKpc: 0,
      hulls: [hull],
      confidence: 'confirmed',
      regime: 'empirical',
      provenance: 'Catalog fixture',
      summary: 'Synthetic region fixture for type validation.',
      diveTargetRoute: '/sky',
    };
    const landing: GalaxyCameraPreset = {
      id: 'landing',
      label: 'Landing View',
      targetKpc: [0, 0, 0],
      distanceKpc: 30,
      azimuthDeg: 35,
      elevationDeg: 45,
    };
    const solarQuadrant: GalaxyCameraPreset = {
      id: 'solarQuadrant',
      label: 'Quadrant View',
      targetKpc: [0, 8.2, 0],
      distanceKpc: 10,
      azimuthDeg: 10,
      elevationDeg: 30,
    };
    const frameMeta: GalaxyFrameMeta = {
      originId: 'reg-01',
      galacticCenterKpc: [0, 0, 0],
      discOuterCutoffKpc: 16,
    };
    const catalog: GalaxyRegionsCatalog = {
      v: 1,
      frameMeta,
      presets: { landing, solarQuadrant },
      regions: [region],
    };

    expect(catalog.v).toBe(1);
    expect(catalog.regions[0]?.hulls?.[0]?.renderHull).toBe(true);
  });
});
