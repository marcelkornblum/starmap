import type { CelestialClassification, SpatialEntityDefinition } from '../../types/spatial';
import { GalaxyHullKindCode } from '../../utils/galaxyTileCodec';
import {
  DEFAULT_ISM_HULL_CLASSIFICATION,
  resolveHullKindClassification,
} from '../galaxy/hullKindClassification';
import {
  computeCandidateClosestPoint,
  computeInApertureAnchorPosition,
} from './apertureGeometry';
import { resolveCandidateFromSource } from './apertureSpatialIndex';
import type {
  ApertureCandidate,
  ApertureCandidateSource,
  ApertureEvaluationResult,
  PinnedEntityIds,
} from './apertureTypes';

const ANCHOR_DRIFT_RATIO = 0.06;
const scratchClosest: [number, number, number] = [0, 0, 0];
const scratchAnchor: [number, number, number] = [0, 0, 0];

function resolveEntityClassification(item: ApertureCandidate): CelestialClassification {
  if (item.entity?.classification) return item.entity.classification;
  if (item.classification) return item.classification;
  const fromKind = resolveHullKindClassification(item.kindCode);
  if (item.sourceKind === 'structure' && item.isLandmark && (!fromKind || item.kindCode === GalaxyHullKindCode.StellarCluster)) {
    return 'barycentre';
  }
  if (fromKind) return fromKind.reticleType;
  if (item.sourceKind === 'ism') return DEFAULT_ISM_HULL_CLASSIFICATION.reticleType;
  return item.sourceKind === 'star' ? 'star' : 'stellar-cluster';
}

/** Projects a candidate into a scene `SpatialEntityDefinition` using a clamped anchor when supplied. */
export function toApertureSceneEntity(
  item: ApertureCandidate,
  positionOverride?: readonly [number, number, number],
  isAnchorClamped?: boolean,
): SpatialEntityDefinition {
  const base = item.entity;
  const pos = positionOverride ?? item.position;
  const classification = resolveEntityClassification(item);
  const baseData = base?.data;
  const ismData =
    item.sourceKind === 'ism'
      ? {
          isIsmStructure: true,
          reticleType: classification,
          radiusPc: item.characteristicRadius,
        }
      : undefined;
  const clampedData = isAnchorClamped
    ? {
        truePosition: [item.position[0], item.position[1], item.position[2]],
        isAnchorClamped: true,
      }
    : undefined;
  const mergedData =
    baseData || ismData || clampedData
      ? { ...baseData, ...ismData, ...clampedData }
      : undefined;

  return {
    id: item.id,
    name: base?.name ?? item.name,
    position: [pos[0], pos[1], pos[2]],
    classification,
    ...(base?.spectralType ? { spectralType: base.spectralType } : {}),
    ...(base?.multiplicity !== undefined ? { multiplicity: base.multiplicity } : {}),
    ...(base?.planets ? { planets: base.planets } : {}),
    ...(base?.velocity ? { velocity: base.velocity } : {}),
    ...(base?.orbit ? { orbit: base.orbit } : {}),
    ...(base?.bodyRadius !== undefined ? { bodyRadius: base.bodyRadius } : {}),
    ...(base?.bodyMinPixelSize !== undefined ? { bodyMinPixelSize: base.bodyMinPixelSize } : {}),
    ...(base?.bodyFadeRange !== undefined ? { bodyFadeRange: base.bodyFadeRange } : {}),
    ...(mergedData ? { data: mergedData } : {}),
  };
}

/** Resolves an overlapping candidate's in-aperture anchor position when it intersects the sphere. */
export function resolveAnchoredPositionForCandidate(
  item: ApertureCandidate,
  focus: readonly [number, number, number],
  apertureRadius: number,
): { readonly position: readonly [number, number, number]; readonly isAnchorClamped: boolean } | null {
  if (item.geometry.kind === 'point' || apertureRadius <= 0) return null;
  const dNearSq = computeCandidateClosestPoint(item, focus, scratchClosest);
  if (dNearSq > apertureRadius * apertureRadius) return null;
  const isAnchorClamped = computeInApertureAnchorPosition(
    item.position,
    scratchClosest,
    focus,
    apertureRadius,
    scratchAnchor,
  );
  return { position: [scratchAnchor[0], scratchAnchor[1], scratchAnchor[2]], isAnchorClamped };
}

/** Builds active, pinned, and merged scene entities from a ranked aperture evaluation. */
export function buildApertureCommitOutputs(
  evaluation: ApertureEvaluationResult,
  source: ApertureCandidateSource,
  pinned: PinnedEntityIds,
  focus: readonly [number, number, number],
  apertureRadius: number,
): {
  readonly activeSpatialEntities: SpatialEntityDefinition[];
  readonly pinnedSpatialEntities: SpatialEntityDefinition[];
  readonly sceneSpatialEntities: SpatialEntityDefinition[];
} {
  const activeSpatialEntities: SpatialEntityDefinition[] = [];
  const activeIds = new Set<string>();
  for (let i = 0; i < evaluation.rankedItems.length; i++) {
    const ranked = evaluation.rankedItems[i];
    if (!ranked) continue;
    activeIds.add(ranked.item.id);
    activeSpatialEntities.push(
      toApertureSceneEntity(ranked.item, ranked.anchorPosition, ranked.isAnchorClamped),
    );
  }

  const pinnedSpatialEntities: SpatialEntityDefinition[] = [];
  const sceneSpatialEntities: SpatialEntityDefinition[] = [...activeSpatialEntities];
  const seenPinned = new Set<string>();
  const pushPinned = (rawId: string | null) => {
    if (!rawId) return;
    const item = resolveCandidateFromSource(source, rawId);
    if (!item || seenPinned.has(item.id)) return;
    seenPinned.add(item.id);
    const anchored = resolveAnchoredPositionForCandidate(item, focus, apertureRadius);
    const entity = anchored
      ? toApertureSceneEntity(item, anchored.position, anchored.isAnchorClamped)
      : toApertureSceneEntity(item);
    pinnedSpatialEntities.push(entity);
    if (!activeIds.has(item.id)) {
      sceneSpatialEntities.push(entity);
    }
  };

  pushPinned(pinned.focusedId);
  for (const selectedId of pinned.selectedIds) pushPinned(selectedId);
  pushPinned(pinned.hoveredId);

  return { activeSpatialEntities, pinnedSpatialEntities, sceneSpatialEntities };
}

/** Returns `true` when any clamped active or overlapping pinned anchor drifted beyond `0.06 * apertureRadius`. */
export function hasClampedAnchorDrifted(
  evaluation: ApertureEvaluationResult,
  source: ApertureCandidateSource,
  pinned: PinnedEntityIds,
  focus: readonly [number, number, number],
  apertureRadius: number,
  lastPositionById: ReadonlyMap<string, readonly [number, number, number]>,
): boolean {
  const thresholdSq = (ANCHOR_DRIFT_RATIO * apertureRadius) ** 2;
  for (let i = 0; i < evaluation.rankedItems.length; i++) {
    const ranked = evaluation.rankedItems[i];
    if (!ranked?.isAnchorClamped) continue;
    const prev = lastPositionById.get(ranked.item.id);
    if (!prev) return true;
    const dx = ranked.anchorPosition[0] - prev[0];
    const dy = ranked.anchorPosition[1] - prev[1];
    const dz = ranked.anchorPosition[2] - prev[2];
    if (dx * dx + dy * dy + dz * dz > thresholdSq) return true;
  }
  const radiusSq = apertureRadius > 0 ? apertureRadius * apertureRadius : -1;
  const checkPinned = (rawId: string | null): boolean => {
    if (!rawId || radiusSq <= 0) return false;
    const item = resolveCandidateFromSource(source, rawId);
    if (!item || item.geometry.kind === 'point') return false;
    const dNearSq = computeCandidateClosestPoint(item, focus, scratchClosest);
    if (dNearSq > radiusSq) return false;
    const isClamped = computeInApertureAnchorPosition(
      item.position,
      scratchClosest,
      focus,
      apertureRadius,
      scratchAnchor,
    );
    if (!isClamped) return false;
    const prev = lastPositionById.get(item.id);
    if (!prev) return true;
    const dx = scratchAnchor[0] - prev[0];
    const dy = scratchAnchor[1] - prev[1];
    const dz = scratchAnchor[2] - prev[2];
    return dx * dx + dy * dy + dz * dz > thresholdSq;
  };
  if (checkPinned(pinned.focusedId) || checkPinned(pinned.hoveredId)) return true;
  for (const sid of pinned.selectedIds) {
    if (checkPinned(sid)) return true;
  }
  return false;
}
