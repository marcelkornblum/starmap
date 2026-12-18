import { describe, expect, it } from 'vitest';
import { buildFocusedBaseDetails } from './focusedBaseDetails';
import type { ResolvedFocusedTarget } from './focusedTargetResolverTypes';

describe('focusedBaseDetails', () => {
  it('assembles base details and computes hazards correctly', () => {
    const resolved: ResolvedFocusedTarget = {
      systemId: 'sol',
      systemName: 'Sol',
      stars: [],
      planets: [],
      disks: [],
      focusedKind: 'system',
      resolvedName: 'Sol',
      planetComposition: 'terrestrial',
      planetIsHabitable: false,
      orbitingBodies: [],
      reticleType: 'stellar-system',
    };

    const result = buildFocusedBaseDetails(
      resolved,
      {
        focusedEntity: { id: 'sol', name: 'Sol', position: [0, 0, 0] },
      },
      1,
      8,
      true,
      [],
      '8 planets',
      [],
      'Sol system',
    );

    expect(result.baseDetails.id).toBe('sol');
    expect(result.baseDetails.name).toBe('Sol');
    expect(result.baseDetails.starCount).toBe(1);
    expect(result.baseDetails.planetCount).toBe(8);
    expect(result.baseDetails.hasHabitableCandidate).toBe(true);
  });

  it('propagates planeInclinationDeg from systemDetail or summaryNode and omits when unmeasured', () => {
    const resolved: ResolvedFocusedTarget = {
      systemId: 'sol',
      systemName: 'Sol',
      stars: [],
      planets: [],
      disks: [],
      focusedKind: 'system',
      resolvedName: 'Sol',
      planetComposition: 'terrestrial',
      planetIsHabitable: false,
      orbitingBodies: [],
      reticleType: 'stellar-system',
      sysManifest: {
        id: 'sol',
        name: 'Sol',
        x: 0,
        y: 0,
        z: 0,
        dist: 0,
        sectorId: 'sector_+000_+000_+000',
        planeInclinationDeg: 60.19,
        stars: [],
        planets: [],
      },
    };

    const fromManifest = buildFocusedBaseDetails(
      resolved,
      { focusedEntity: { id: 'sol', name: 'Sol', position: [0, 0, 0] } },
      1,
      8,
      true,
      [],
      '8 planets',
      [],
      'Sol system',
    );
    expect(fromManifest.baseDetails.planeInclinationDeg).toBe(60.19);

    const fromSummary = buildFocusedBaseDetails(
      { ...resolved, sysManifest: undefined },
      {
        focusedEntity: { id: 'sol', name: 'Sol', position: [0, 0, 0] },
        summaryNode: {
          id: 'sol',
          name: 'Sol',
          x: 0,
          y: 0,
          z: 0,
          dist: 0,
          mag: -26.74,
          absmag: 4.83,
          starCount: 1,
          planetCount: 8,
          hasHabitableCandidate: true,
          sectorId: 'sector_+000_+000_+000',
          planeInclinationDeg: 60.19,
        },
      },
      1,
      8,
      true,
      [],
      '8 planets',
      [],
      'Sol system',
    );
    expect(fromSummary.baseDetails.planeInclinationDeg).toBe(60.19);

    const unmeasured = buildFocusedBaseDetails(
      { ...resolved, sysManifest: undefined, systemId: 'tau-ceti', systemName: 'Tau Ceti' },
      { focusedEntity: { id: 'tau-ceti', name: 'Tau Ceti', position: [3.1, 1.5, -1.0] } },
      1,
      4,
      true,
      [],
      '4 planets',
      [],
      'Tau Ceti system',
    );
    expect(unmeasured.baseDetails.planeInclinationDeg).toBeUndefined();
  });

  it('supports viewScope="galaxy" coordinate scaling, centerHref, and Zoom to Neighbourhood actions', () => {
    const solResolved: ResolvedFocusedTarget = {
      systemId: 'sol',
      systemName: 'Sol',
      stars: [],
      planets: [],
      disks: [],
      focusedKind: 'system',
      resolvedName: 'Sol',
      planetComposition: 'terrestrial',
      planetIsHabitable: false,
      orbitingBodies: [],
      reticleType: 'stellar-system',
    };

    const solGalaxy = buildFocusedBaseDetails(
      solResolved,
      {
        focusedEntity: { id: 'sol', name: 'Sol', position: [0, 0, 0] },
        viewScope: 'galaxy',
      },
      1,
      8,
      true,
      [],
      '8 planets',
      [],
      'Sol system',
    );
    expect(solGalaxy.baseDetails.systemDetailsHref).toBe('/neighbourhood?center=sol');
    expect(solGalaxy.baseDetails.primaryZoomActionLabel).toBe('Zoom to Neighbourhood');
    expect(solGalaxy.baseDetails.centerHref).toBe('/galaxy?center=sol&focus=sol');

    const tauCetiResolved: ResolvedFocusedTarget = {
      ...solResolved,
      systemId: 'tau-ceti',
      systemName: 'Tau Ceti',
      resolvedName: 'Tau Ceti',
    };
    const tauCetiGalaxy = buildFocusedBaseDetails(
      tauCetiResolved,
      {
        focusedEntity: { id: 'tau-ceti', name: 'Tau Ceti', position: [-0.001, 0.002, -0.003] },
        viewScope: 'galaxy',
      },
      1,
      4,
      true,
      [],
      '4 planets',
      [],
      'Tau Ceti system',
    );
    expect(tauCetiGalaxy.baseDetails.coordinatesPc).toEqual([-1, 2, -3]);
    expect(tauCetiGalaxy.baseDetails.systemDetailsHref).toBe('/neighbourhood?center=tau-ceti&focus=tau-ceti');
    expect(tauCetiGalaxy.baseDetails.primaryZoomActionLabel).toBe('Zoom to Neighbourhood');
    expect(tauCetiGalaxy.baseDetails.centerHref).toBe('/galaxy?center=tau-ceti&focus=tau-ceti');

    const nearStructureResolved: ResolvedFocusedTarget = {
      ...solResolved,
      systemId: 'hyades',
      systemName: 'Hyades',
      resolvedName: 'Hyades',
      focusedKind: 'structure',
      reticleType: 'stellar-cluster',
      structureRecord: {
        id: 'hyades',
        name: 'Hyades',
        type: 'OpenCluster',
        x: -44.3,
        y: 0.3,
        z: -17.1,
        dist: 47.5,
        radiusPc: 5.7,
        designations: [],
        description: 'Open cluster.',
      },
    };
    const nearStructureGalaxy = buildFocusedBaseDetails(
      nearStructureResolved,
      {
        focusedEntity: { id: 'hyades', name: 'Hyades', position: [-0.0443, 0.0003, -0.0171] },
        viewScope: 'galaxy',
      },
      0,
      0,
      false,
      [],
      '',
      [],
      'Open cluster.',
    );
    expect(nearStructureGalaxy.baseDetails.systemDetailsHref).toBe('/neighbourhood?center=hyades&focus=hyades');
    expect(nearStructureGalaxy.baseDetails.primaryZoomActionLabel).toBe('Zoom to Neighbourhood');

    const farStructureResolved: ResolvedFocusedTarget = {
      ...nearStructureResolved,
      systemId: 'sagittarius-a-star',
      systemName: 'Sagittarius A*',
      resolvedName: 'Sagittarius A*',
      structureRecord: {
        id: 'sagittarius-a-star',
        name: 'Sagittarius A*',
        type: 'DeepSkyLandmark',
        x: 8178,
        y: 0,
        z: 0,
        dist: 8178,
        radiusPc: 0.01,
        designations: [],
        description: 'Galactic Centre.',
      },
    };
    const farStructureGalaxy = buildFocusedBaseDetails(
      farStructureResolved,
      {
        focusedEntity: { id: 'sagittarius-a-star', name: 'Sagittarius A*', position: [8.178, 0, 0] },
        viewScope: 'galaxy',
      },
      0,
      0,
      false,
      [],
      '',
      [],
      'Galactic Centre.',
    );
    expect(farStructureGalaxy.baseDetails.systemDetailsHref).toBeUndefined();
    expect(farStructureGalaxy.baseDetails.primaryZoomActionLabel).toBeUndefined();
    expect(farStructureGalaxy.baseDetails.centerHref).toBe('/galaxy?center=sagittarius-a-star&focus=sagittarius-a-star');
  });
});
