import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MACRO_GALAXY_FRAME } from '../../config/referenceFrames';
import { SOL_REFERENCE_TARGET } from '../../config/referenceTargets';
import { clearReferenceBaselinesCache, seedReferenceBaselines } from '../../data/referenceBaselinesRepository';
import type { ReferenceBaselinesDataset } from '../../types/guideData';
import { buildGalaxyMinimapOrientation } from './galaxyMinimap';

const MOCK_BASELINES: ReferenceBaselinesDataset = {
  version: 1,
  generatedAt: '2026-01-01T00:00:00.000Z',
  targets: {
    sol: {
      id: 'sol',
      name: 'Sol',
      properName: 'Sun',
      systemId: 'sol',
      href: '/system/sol',
      spectralType: 'G2V',
      coordinatesPc: [0, 0, 0],
      massMsun: { value: 1.0, unit: 'M☉' },
      radiusRsun: { value: 1.0, unit: 'R☉' },
      luminosityLsun: { value: 1.0, unit: 'L☉' },
      effectiveTempK: { value: 5778, unit: 'K' },
      visualMagnitude: { value: -26.74, unit: 'V' },
      absoluteMagnitude: { value: 4.83, unit: 'M_V' },
      reticleType: 'stellar-system',
    },
    earth: {
      id: 'earth',
      name: 'Earth',
      systemId: 'sol',
      systemName: 'Sol',
      href: '/planet/earth',
      coordinatesPc: [0, 0, 0],
      massMearth: { value: 1.0, unit: 'M⊕' },
      radiusRearth: { value: 1.0, unit: 'R⊕' },
      semiMajorAxisAu: { value: 1.0, unit: 'AU' },
      periodDays: { value: 365.26, unit: 'd' },
      inclinationDeg: { value: 0, unit: '°' },
      equilibriumTempK: { value: 248.5, unit: 'K' },
      surfaceGravityG: { value: 1.0, unit: 'g' },
      reticleType: 'terrestrial',
    },
    stellarBenchmark: {
      id: 'tau-ceti',
      systemId: 'gaia-2452378776434477184',
      name: 'Tau Ceti',
      href: '/system/tau-ceti',
      spectralType: 'G8V',
      coordinatesPc: [3.156, 1.54, -1.003],
      reticleType: 'stellar-system',
    },
    orbitalBenchmark: {
      id: 'tau-ceti-e',
      systemId: 'gaia-2452378776434477184',
      systemName: 'Tau Ceti',
      name: 'Tau Ceti e',
      href: '/system/tau-ceti?focus=tau-ceti-e',
      reticleType: 'super-earth',
    },
  },
  metrics: {},
};

describe('buildGalaxyMinimapOrientation', () => {
  beforeEach(() => {
    clearReferenceBaselinesCache();
  });

  afterEach(() => {
    clearReferenceBaselinesCache();
  });

  it('builds macro galaxy minimap orientation in landing mode with MACRO_GALAXY_FRAME defaults', () => {
    const orientation = buildGalaxyMinimapOrientation({ poseMode: 'landing' });

    expect(orientation.scope).toBe('galaxy');
    expect(orientation.anchorId).toBe(MACRO_GALAXY_FRAME.id);
    expect(orientation.anchorName).toBe(MACRO_GALAXY_FRAME.name);
    expect(orientation.systemId).toBe(SOL_REFERENCE_TARGET.systemId);
    expect(orientation.coordinatesPc).toEqual([
      MACRO_GALAXY_FRAME.camera.defaultTarget[0] * 1_000,
      MACRO_GALAXY_FRAME.camera.defaultTarget[1] * 1_000,
      MACRO_GALAXY_FRAME.camera.defaultTarget[2] * 1_000,
    ]);
    expect(orientation.cameraDistance).toBeUndefined();
    expect(orientation.markers).toHaveLength(1);
    expect(orientation.markers[0]?.id).toBe(SOL_REFERENCE_TARGET.id);
    expect(orientation.markers[0]?.href).toBe(`/neighbourhood?center=${SOL_REFERENCE_TARGET.id}`);
  });

  it('builds solar-quadrant orientation with 10.5 kpc distance and preserves explicit center and URL camera overrides', () => {
    seedReferenceBaselines(MOCK_BASELINES);

    const solarQuad = buildGalaxyMinimapOrientation({ poseMode: 'solar-quadrant' });
    expect(solarQuad.coordinatesPc).toEqual([400, 200, 0]);
    expect(solarQuad.cameraDistance).toBe(10.5);

    const focused = buildGalaxyMinimapOrientation({
      poseMode: 'landing',
      effectiveCenterId: 'sagittarius-a-star',
      resolvedCenterCoordinatesPc: [8_178, 0, 0],
      cameraState: { az: 24, el: 34, dist: 14.5 },
    });
    expect(focused.anchorId).toBe('sagittarius-a-star');
    expect(focused.anchorName).toBe('Sagittarius A Star');
    expect(focused.coordinatesPc).toEqual([8_178, 0, 0]);
    expect(focused.distanceFromOriginPc).toBe(8_178);
    expect(focused.cameraAzimuthDeg).toBe(24);
    expect(focused.cameraElevationDeg).toBe(34);
    expect(focused.cameraDistance).toBe(14.5);
  });
});
