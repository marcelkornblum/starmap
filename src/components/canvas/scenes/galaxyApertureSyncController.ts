import type { GalaxyApertureBodyCandidate } from '../../../services/details/galaxyBodiesExtractor';
import { getApertureActiveCutoff } from '../../../services/deviceTierService';
import {
  GalaxyApertureThrottleController,
  THROTTLE_INTERVAL_MS,
  areOrderedIdsEqual,
  rankGalaxyApertureCandidates,
  type GalaxyApertureEvaluationResult,
} from '../../../services/galaxy/galaxyApertureRanking';
import type { GalaxySpatialHashGrid, GalaxySpatialIndexItem } from '../../../services/galaxy/galaxySpatialHash';
import { resolveHullKindClassification } from '../../../services/galaxy/hullKindClassification';
import { useGalaxyApertureStore } from '../../../stores/useGalaxyApertureStore';
import type { CelestialSymbolType } from '../../../types/astro';
import type { CelestialClassification, SpatialEntityDefinition } from '../../../types/spatial';
import { GalaxyHullKindCode } from '../../../utils/galaxyTileCodec';
import { areSetsEqual, type SpatialEntityStore } from '../entity';

const APERTURE_EVAL_EPSILON_KPC = 1e-4;
const APERTURE_FRAME_EPSILON_KPC = 0.05;

interface GalaxyApertureCommitSnapshot {
  readonly orderedIds: readonly string[];
  readonly evaluation: GalaxyApertureEvaluationResult;
  readonly focusPointKpc: readonly [number, number, number];
  readonly apertureRadiusKpc: number;
}

const SYMBOL_TYPES: ReadonlySet<string> = new Set<CelestialSymbolType>([
  'star', 'stellar-system', 'multiple-system', 'brown-dwarf', 'white-dwarf', 'neutron-star',
  'pulsar', 'hazard', 'black-hole', 'barycentre', 'stellar-cluster', 'construct', 'spacecraft',
  'terrestrial', 'super-earth', 'gas-giant', 'ice-giant', 'dwarf-planet', 'moon', 'asteroid',
  'comet', 'belt', 'asteroid-belt', 'kuiper-belt', 'kuiper-belt-object', 'oort-cloud',
  'debris-disk', 'nebula', 'ism', 'supernova-remnant', 'habitable-zone',
]);

function isCelestialSymbolType(value: unknown): value is CelestialSymbolType {
  return typeof value === 'string' && SYMBOL_TYPES.has(value);
}

function resolveCandidateSymbol(base: SpatialEntityDefinition | undefined): CelestialSymbolType | undefined {
  const raw = base?.data?.reticleType;
  return isCelestialSymbolType(raw) ? raw : base?.classification;
}

interface PinnedEntityIds {
  readonly focusedId: string | null;
  readonly selectedIds: ReadonlySet<string>;
  readonly hoveredId: string | null;
}

function toSceneEntity(item: GalaxySpatialIndexItem, base: SpatialEntityDefinition | undefined): SpatialEntityDefinition {
  const fromKind = resolveHullKindClassification(item.kindCode);
  const classification: CelestialClassification =
    base?.classification ??
    (item.isLandmark && (!fromKind || item.kindCode === GalaxyHullKindCode.StellarCluster)
      ? 'barycentre'
      : (fromKind?.reticleType ?? 'stellar-cluster'));
  return {
    id: item.entityId,
    name: base?.name ?? item.name,
    position: [item.centerKpc[0], item.centerKpc[1], item.centerKpc[2]],
    classification,
    ...(base?.spectralType ? { spectralType: base.spectralType } : {}),
    ...(base?.multiplicity !== undefined ? { multiplicity: base.multiplicity } : {}),
    ...(base?.planets ? { planets: base.planets } : {}),
  };
}

function resolveSceneEntityById(
  id: string,
  grid: GalaxySpatialHashGrid,
  landmarkById: ReadonlyMap<string, SpatialEntityDefinition>,
): SpatialEntityDefinition | null {
  const base = landmarkById.get(id);
  const idx = grid.getItemIndexById(id);
  const item = idx !== undefined ? grid.items[idx] : undefined;
  if (item) return toSceneEntity(item, base);
  return base ?? null;
}

function buildCommitOutputs(
  evaluation: GalaxyApertureEvaluationResult,
  grid: GalaxySpatialHashGrid,
  landmarkById: ReadonlyMap<string, SpatialEntityDefinition>,
  pinned: PinnedEntityIds,
  includeCandidates: boolean,
): { readonly rankedCandidates: readonly GalaxyApertureBodyCandidate[]; readonly activeSpatialEntities: SpatialEntityDefinition[] } {
  const rankedCandidates: GalaxyApertureBodyCandidate[] = [];
  const activeSpatialEntities: SpatialEntityDefinition[] = [];
  const mountedIds = new Set<string>();
  for (let i = 0; i < evaluation.rankedItems.length; i++) {
    const ranked = evaluation.rankedItems[i];
    if (!ranked) continue;
    const { item } = ranked;
    const base = landmarkById.get(item.entityId);
    if (includeCandidates) {
      const candidateSymbol = resolveCandidateSymbol(base);
      rankedCandidates.push({
        id: item.entityId, name: base?.name ?? item.name, positionKpc: item.centerKpc,
        ...(item.characteristicRadiusKpc > 0 ? { characteristicRadiusKpc: item.characteristicRadiusKpc } : {}),
        ...(item.kindCode >= 0 ? { kindCode: item.kindCode } : {}),
        ...(candidateSymbol ? { classification: candidateSymbol } : {}),
        ...(item.confidenceCode > 0 ? { confidenceCode: item.confidenceCode } : {}),
        isLandmark: item.isLandmark,
      });
    }
    mountedIds.add(item.entityId);
    activeSpatialEntities.push(toSceneEntity(item, base));
  }
  const pushPinned = (pinnedId: string | null) => {
    if (!pinnedId || mountedIds.has(pinnedId)) return;
    const resolved = resolveSceneEntityById(pinnedId, grid, landmarkById);
    if (resolved) {
      mountedIds.add(resolved.id);
      activeSpatialEntities.push(resolved);
    }
  };
  pushPinned(pinned.focusedId);
  for (const selectedId of pinned.selectedIds) pushPinned(selectedId);
  pushPinned(pinned.hoveredId);
  return { rankedCandidates, activeSpatialEntities };
}

/** Throttled spatial-hash aperture controller synchronising `/galaxy` scene reticles and `useGalaxyApertureStore`. */
export class GalaxyApertureSyncController {
  private grid: GalaxySpatialHashGrid;
  private landmarkById: ReadonlyMap<string, SpatialEntityDefinition>;
  private storeApi: SpatialEntityStore;
  private onCommittedActiveEntities: ((entities: SpatialEntityDefinition[]) => void) | undefined;
  private onInvalidate: (() => void) | undefined;
  private readonly throttle: GalaxyApertureThrottleController<GalaxyApertureCommitSnapshot>;
  private lastCommittedFocusKpc: readonly [number, number, number] | null = null;
  private lastCommittedRadiusKpc: number | null = null;
  private lastCommittedSnapshot: GalaxyApertureCommitSnapshot | null = null;
  private readonly lastEvaluatedFocusKpc: [number, number, number] = [0, 0, 0];
  private hasEvaluatedFocus = false;
  private lastEvaluatedRadiusKpc: number | null = null;
  private lastEvaluatedCutoff: number | null = null;
  private lastEvaluatedFocusedId: string | null = null;
  private lastEvaluatedSelectedIds = new Set<string>();
  private currentHoveredId: string | null = null;
  private lastCommittedActiveIds: readonly string[] = [];
  private indexDirty = true;
  private disposed = false;

  constructor(grid: GalaxySpatialHashGrid, landmarkById: ReadonlyMap<string, SpatialEntityDefinition>, storeApi: SpatialEntityStore) {
    this.grid = grid; this.landmarkById = landmarkById; this.storeApi = storeApi;
    this.throttle = new GalaxyApertureThrottleController<GalaxyApertureCommitSnapshot>((snapshot) => { this.applyCommit(snapshot); }, THROTTLE_INTERVAL_MS);
  }

  syncRefs(storeApi: SpatialEntityStore, onCommittedActiveEntities: ((entities: SpatialEntityDefinition[]) => void) | undefined, onInvalidate: (() => void) | undefined): void {
    this.storeApi = storeApi; this.onCommittedActiveEntities = onCommittedActiveEntities; this.onInvalidate = onInvalidate;
  }

  updateIndex(grid: GalaxySpatialHashGrid, landmarkById: ReadonlyMap<string, SpatialEntityDefinition>): void {
    this.grid = grid; this.landmarkById = landmarkById; this.indexDirty = true; this.hasEvaluatedFocus = false;
  }

  tickAperture(focusTuple: readonly [number, number, number], apertureRadiusKpc: number, viewportWidthPx: number | undefined, pinnedFocusedId: string | null, pinnedSelectedIds: ReadonlySet<string>, pinnedHoveredId: string | null): void {
    if (this.disposed) return;
    this.currentHoveredId = pinnedHoveredId;
    const cutoff = getApertureActiveCutoff(viewportWidthPx);
    const prev = this.lastEvaluatedFocusKpc;
    const pinnedUnchanged =
      pinnedFocusedId === this.lastEvaluatedFocusedId &&
      areSetsEqual(pinnedSelectedIds, this.lastEvaluatedSelectedIds);
    if (
      !this.indexDirty && this.hasEvaluatedFocus && this.lastEvaluatedRadiusKpc !== null &&
      cutoff === this.lastEvaluatedCutoff && pinnedUnchanged &&
      Math.abs(focusTuple[0] - prev[0]) <= APERTURE_EVAL_EPSILON_KPC && Math.abs(focusTuple[1] - prev[1]) <= APERTURE_EVAL_EPSILON_KPC &&
      Math.abs(focusTuple[2] - prev[2]) <= APERTURE_EVAL_EPSILON_KPC && Math.abs(apertureRadiusKpc - this.lastEvaluatedRadiusKpc) <= APERTURE_EVAL_EPSILON_KPC
    ) return;
    this.indexDirty = false;
    prev[0] = focusTuple[0]; prev[1] = focusTuple[1]; prev[2] = focusTuple[2];
    this.hasEvaluatedFocus = true; this.lastEvaluatedRadiusKpc = apertureRadiusKpc; this.lastEvaluatedCutoff = cutoff;
    this.lastEvaluatedFocusedId = pinnedFocusedId;
    if (!areSetsEqual(pinnedSelectedIds, this.lastEvaluatedSelectedIds)) {
      this.lastEvaluatedSelectedIds.clear();
      for (const id of pinnedSelectedIds) this.lastEvaluatedSelectedIds.add(id);
    }
    const evaluation = rankGalaxyApertureCandidates({
      grid: this.grid, focusKpc: focusTuple, apertureRadiusKpc, maxActiveEntities: cutoff,
    });
    const lastIds = this.throttle.getLastCommittedIds();
    const idsChanged = lastIds === null || !areOrderedIdsEqual(lastIds, evaluation.orderedIds);
    if (!idsChanged) {
      if (!pinnedUnchanged) {
        this.rebuildActiveEntities(this.currentHoveredId);
        return;
      }
      const pf = this.lastCommittedFocusKpc, pr = this.lastCommittedRadiusKpc;
      const frameMoved = pf === null || pr === null ||
        Math.abs(focusTuple[0] - pf[0]) > APERTURE_FRAME_EPSILON_KPC || Math.abs(focusTuple[1] - pf[1]) > APERTURE_FRAME_EPSILON_KPC ||
        Math.abs(focusTuple[2] - pf[2]) > APERTURE_FRAME_EPSILON_KPC || Math.abs(apertureRadiusKpc - pr) > APERTURE_FRAME_EPSILON_KPC;
      if (!frameMoved) return;
    }
    this.throttle.submit({ orderedIds: evaluation.orderedIds, evaluation, focusPointKpc: [focusTuple[0], focusTuple[1], focusTuple[2]], apertureRadiusKpc }, !idsChanged);
  }

  private getPinnedIds(hoveredId: string | null): PinnedEntityIds {
    const storeState = this.storeApi.getState();
    const overrideEntity = useGalaxyApertureStore.getState().focusedOverrideEntity;
    return {
      focusedId: overrideEntity ? overrideEntity.id : storeState.focusedId,
      selectedIds: storeState.selectedIds,
      hoveredId,
    };
  }

  onHoveredIdChanged(hoveredId: string | null): void {
    if (this.disposed) return;
    this.currentHoveredId = hoveredId;
    this.rebuildActiveEntities(hoveredId);
  }

  rebuildActiveEntities(hoveredId: string | null = this.currentHoveredId): void {
    if (this.disposed) return;
    const snapshot = this.lastCommittedSnapshot;
    if (!snapshot) return;
    const { activeSpatialEntities } = buildCommitOutputs(snapshot.evaluation, this.grid, this.landmarkById, this.getPinnedIds(hoveredId), false);
    const unchanged =
      activeSpatialEntities.length === this.lastCommittedActiveIds.length &&
      activeSpatialEntities.every((e, i) => e.id === this.lastCommittedActiveIds[i]);
    if (unchanged) return;
    this.lastCommittedActiveIds = activeSpatialEntities.map((e) => e.id);
    this.onCommittedActiveEntities?.(activeSpatialEntities);
    this.onInvalidate?.();
  }

  private applyCommit(snapshot: GalaxyApertureCommitSnapshot): void {
    if (this.disposed) return;
    this.lastCommittedSnapshot = snapshot;
    this.lastCommittedFocusKpc = snapshot.focusPointKpc;
    this.lastCommittedRadiusKpc = snapshot.apertureRadiusKpc;
    const store = this.storeApi.getState();
    const { rankedCandidates, activeSpatialEntities } = buildCommitOutputs(snapshot.evaluation, this.grid, this.landmarkById, this.getPinnedIds(this.currentHoveredId), true);
    this.lastCommittedActiveIds = activeSpatialEntities.map((e) => e.id);
    store.setApertureIds(new Set(snapshot.orderedIds));
    store.setApertureFrame(snapshot.focusPointKpc, snapshot.apertureRadiusKpc);
    this.onCommittedActiveEntities?.(activeSpatialEntities);
    useGalaxyApertureStore.getState().commitApertureSnapshot({
      rankedCandidates, activeOrderedIds: snapshot.orderedIds,
      focusPointKpc: snapshot.focusPointKpc, apertureRadiusKpc: snapshot.apertureRadiusKpc,
    });
    this.onInvalidate?.();
  }

  dispose(): void {
    this.disposed = true;
    this.throttle.dispose();
  }
}
