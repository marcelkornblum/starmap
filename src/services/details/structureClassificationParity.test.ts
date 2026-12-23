import { describe, expect, it } from 'vitest';
import { GALAXY_CONFIDENCE_CONFIRMED } from '../../config/galacticConstants';
import type { GalacticStructureRecord } from '../../types/astroStructures';
import { resolveStructureReticleType } from '../../utils/astroPrecalculation';
import { GalaxyHullKindCode } from '../../utils/galaxyTileCodec';
import { toApertureSceneEntity } from '../aperture/apertureCommitOutputs';
import type { ApertureCandidate, RankedApertureItem } from '../aperture/apertureTypes';
import { toSearchResultItem } from '../search/searchSelection';
import type { FocusedEntityDetailsBase } from './detailsEntityTypes';
import { buildFocusedStructureDetails } from './focusedStructureDetails';
import { resolveFocusedTarget } from './focusedTargetResolver';
import { extractGalaxyBodies } from './galaxyBodiesExtractor';
import { extractNeighbourhoodBodies } from './neighbourhoodBodiesExtractor';

const BASE_DETAILS: FocusedEntityDetailsBase = {
  id: 'stub',
  name: 'Stub',
  systemId: 'stub',
  systemName: 'Stub',
  reticleType: 'stellar-cluster',
  starCount: 0,
  planetCount: 0,
  planetCompositionBreakdown: [],
  planetCompositionSummary: '',
  hasHabitableCandidate: false,
  hazardCount: 0,
  hazards: [],
  hazardSummaryLabel: '0 hazards',
  systemSummary: '',
  systemSummarySegments: [],
  coordinatesPc: [0, 0, 0],
  sectorId: '',
  tags: [],
  directionsHref: '',
  stars: [],
  planets: [],
  canonAnnotations: [],
};

describe('structureClassificationParity (F2)', () => {
  const cases: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly type: GalacticStructureRecord['type'];
    readonly kindCode: number;
    readonly expectedReticle: GalacticStructureRecord['reticleType'];
  }> = [
    {
      id: 'taurus-molecular-cloud',
      name: 'Taurus Molecular Cloud',
      type: 'InterstellarMedium',
      kindCode: GalaxyHullKindCode.MolecularCloud,
      expectedReticle: 'ism',
    },
    {
      id: 'orion-nebula',
      name: 'Orion Nebula',
      type: 'EmissionNebula',
      kindCode: GalaxyHullKindCode.HiiRegion,
      expectedReticle: 'nebula',
    },
    {
      id: 'vela-snr',
      name: 'Vela SNR',
      type: 'SupernovaRemnant',
      kindCode: GalaxyHullKindCode.SupernovaRemnant,
      expectedReticle: 'supernova-remnant',
    },
    {
      id: 'crab-pulsar',
      name: 'Crab Pulsar',
      type: 'Pulsar',
      kindCode: GalaxyHullKindCode.StellarCluster,
      expectedReticle: 'pulsar',
    },
  ];

  it.each(cases)(
    'assigns identical reticleType "$expectedReticle" to $id across reticle, bodies panels, details panel, and search',
    ({ id, name, type, kindCode, expectedReticle }) => {
      const reticleType = resolveStructureReticleType(type);
      expect(reticleType).toBe(expectedReticle);

      const candidate: ApertureCandidate = {
        id,
        name,
        sourceKind: 'ism',
        position: [120, 10, 5],
        characteristicRadius: 16,
        aabb: [104, -6, -11, 136, 26, 21],
        geometry: { kind: 'sphere', radius: 16 },
        isLandmark: false,
        confidenceCode: GALAXY_CONFIDENCE_CONFIRMED,
        kindCode,
        classification: reticleType,
      };
      const ranked: RankedApertureItem = {
        item: candidate,
        distanceSq: 0,
        centerDistanceSq: 0,
        distanceToFocus: 0,
        anchorPosition: candidate.position,
        isAnchorClamped: false,
        score: 1,
      };
      const record: GalacticStructureRecord = {
        id,
        name,
        type,
        reticleType,
        x: 120,
        y: 10,
        z: 5,
        dist: 120.5,
        radiusPc: 16,
        designations: [],
        description: `${name} description.`,
      };

      const reticleEntity = toApertureSceneEntity(candidate);
      const nbBodies = extractNeighbourhoodBodies({ corpus: [], rankedItems: [ranked] });
      const gxBodies = extractGalaxyBodies({
        rankedItems: [ranked],
        focusPointPc: [0, 0, 0],
        apertureRadiusPc: 500,
        centerId: 'sol',
        centerName: 'Sol',
      });
      const resolvedTarget = resolveFocusedTarget({
        focusedEntity: reticleEntity,
        entityDetail: { kind: 'structure', record },
        urlFocusSlug: id,
        viewScope: 'neighbourhood',
      });
      const structureDetails = buildFocusedStructureDetails(
        { ...BASE_DETAILS, id, name, systemId: id, systemName: name, reticleType: resolvedTarget.reticleType },
        record,
      );
      const searchItem = toSearchResultItem({
        i: id,
        k: 5,
        n: name,
        p: [120, 10, 5],
        u: reticleType,
      }, 1);

      expect(reticleEntity.classification).toBe(expectedReticle);
      expect(nbBodies.ismRegions?.[0]?.reticleType).toBe(expectedReticle);
      expect(gxBodies.regions[0]?.reticleType).toBe(expectedReticle);
      expect(resolvedTarget.reticleType).toBe(expectedReticle);
      expect(structureDetails.structureTelemetry.symbolType).toBe(expectedReticle);
      expect(searchItem.reticleType).toBe(expectedReticle);
    },
  );
});
