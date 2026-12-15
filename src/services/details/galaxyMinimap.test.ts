import { describe, it, expect } from 'vitest';
import { MACRO_GALAXY_FRAME } from '../../config/referenceFrames';
import type { GalaxyRegionsCatalog } from '../../types/galaxyField';
import { buildGalaxyMinimapOrientation } from './galaxyMinimap';

const MOCK_CATALOG: GalaxyRegionsCatalog = {
  v: 1,
  frameMeta: {
    originId: 'origin-node',
    galacticCenterKpc: [8.178, 0, 0],
    discOuterCutoffKpc: 16.5,
  },
  presets: {
    landing: {
      id: 'landing',
      label: 'Landing View',
      targetKpc: [8.178, 0.1, 0],
      distanceKpc: 54,
      azimuthDeg: 21,
      elevationDeg: 39,
    },
    solarQuadrant: {
      id: 'solarQuadrant',
      label: 'Quadrant View',
      targetKpc: [0.4, 0.2, 0],
      distanceKpc: 10.5,
      azimuthDeg: 24,
      elevationDeg: 34,
    },
  },
  regions: [
    {
      id: 'origin-node',
      slug: 'origin-node',
      name: 'Origin Node',
      kind: 'origin',
      positionKpc: [0, 0, 0],
      galactocentricRadiusKpc: 8.178,
      heliocentricDistanceKpc: 0,
      confidence: 'confirmed',
      regime: 'empirical',
      provenance: 'Catalog fixture',
      summary: 'Origin reference fixture.',
      diveTargetRoute: '/neighbourhood?center=origin-node',
    },
    {
      id: 'landmark-core',
      slug: 'landmark core',
      name: 'Landmark Core',
      kind: 'landmark',
      positionKpc: [8.178, 0, 0],
      galactocentricRadiusKpc: 0,
      heliocentricDistanceKpc: 8.178,
      confidence: 'confirmed',
      regime: 'empirical',
      provenance: 'Catalog fixture',
      summary: 'Core landmark fixture.',
    },
    {
      id: 'arm-sector',
      slug: 'arm-sector',
      name: 'Arm Sector',
      kind: 'arm',
      positionKpc: [2.0, 1.5, 0],
      galactocentricRadiusKpc: 6.3,
      heliocentricDistanceKpc: 2.5,
      confidence: 'candidate',
      regime: 'parametric',
      provenance: 'Catalog fixture',
      summary: 'Spiral arm fixture.',
    },
  ],
};

describe('buildGalaxyMinimapOrientation', () => {
  it('returns fallback orientation derived from MACRO_GALAXY_FRAME when catalog is null', () => {
    const orientation = buildGalaxyMinimapOrientation(null);

    expect(orientation).toEqual({
      scope: 'galaxy',
      anchorId: MACRO_GALAXY_FRAME.id,
      anchorName: MACRO_GALAXY_FRAME.name,
      systemId: MACRO_GALAXY_FRAME.id,
      systemName: MACRO_GALAXY_FRAME.name,
      coordinatesPc: MACRO_GALAXY_FRAME.camera.defaultTarget,
      cameraDistance: 52,
      cameraAzimuthDeg: 22,
      cameraElevationDeg: 38,
      focusedMarker: null,
      selectedMarkers: [],
      markers: [],
    });
  });

  it('uses presets.landing and maps only origin and landmark regions into markers', () => {
    const orientation = buildGalaxyMinimapOrientation(MOCK_CATALOG);

    expect(orientation.scope).toBe('galaxy');
    expect(orientation.anchorId).toBe(MACRO_GALAXY_FRAME.id);
    expect(orientation.anchorName).toBe(MACRO_GALAXY_FRAME.name);
    expect(orientation.systemId).toBe('origin-node');
    expect(orientation.systemName).toBe('Origin Node');
    expect(orientation.coordinatesPc).toEqual([8.178, 0.1, 0]);
    expect(orientation.cameraDistance).toBe(54);
    expect(orientation.cameraAzimuthDeg).toBe(21);
    expect(orientation.cameraElevationDeg).toBe(39);
    expect(orientation.focusedMarker).toBeNull();
    expect(orientation.selectedMarkers).toEqual([]);
    expect(orientation.markers).toEqual([
      {
        id: 'origin-node',
        name: 'Origin Node',
        kind: 'origin',
        role: 'origin',
        href: '/galaxy?focus=origin-node',
        coordinatesPc: [0, 0, 0],
        distanceFromOriginPc: 0,
      },
      {
        id: 'landmark-core',
        name: 'Landmark Core',
        kind: 'landmark',
        role: 'anchor',
        href: '/galaxy?focus=landmark%20core',
        coordinatesPc: [8.178, 0, 0],
        distanceFromOriginPc: 8.178,
      },
    ]);
  });
});
