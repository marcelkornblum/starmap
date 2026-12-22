import { PC_PER_KPC } from '../config/galacticConstants';
import { MACRO_GALAXY_FRAME } from '../config/referenceFrames';
import { SOL_REFERENCE_TARGET } from '../config/referenceTargets';
import { getCachedDetailRecord, getCachedSummaryNode } from '../data/detailsRepository';
import type { useOptionalRouter, StarmapSearchParams } from '../hooks/useSpaLocation';
import { buildFocusedPreviewSummary } from '../services/details/detailsPreview';
import type { FocusedEntityDetails } from '../services/details/detailsEntityTypes';
import type { GalaxyBodiesSummary } from '../services/details/detailsHierarchyTypes';
import type { FocusedPreviewSummary } from '../services/details/detailsNavigationTypes';
import { buildFocusedEntityDetails } from '../services/details/focusedEntityDetails';
import type { RankedApertureItem } from '../services/aperture/apertureTypes';
import { extractGalaxyBodies } from '../services/details/galaxyBodiesExtractor';
import { buildOrbitalSchematic } from '../services/details/orbitalSchematicBuilder';
import { resolveCelestialClassification } from '../services/galaxy/hullKindClassification';
import { findFocusedEntryInCorpus, resolveResultDisplayTitle, resolveReticleType } from '../services/search/searchCorpusHelpers';
import { useCameraStore } from '../stores/useCameraStore';
import type { ActiveSceneEntityStoreReader } from '../stores/useCanvasStageStore';
import { isBulkGalacticStructureId } from '../types/galaxyShards';
import type { SpatialEntityDefinition } from '../types/spatial';
import type { CompactSearchEntry } from '../utils/compactDataTypes';
import { toUrlSlug } from '../utils/datasetLayerSlugs';
import { BoundedLruCache } from '../utils/lruCache';
import { formatSlugFallbackTitle } from '../utils/starNaming';
import { parseGalaxyPoseModeFromSearch, setPendingSpatialNavigationHref, type GalaxyPoseMode } from '../utils/spatialRoute';

const COORD_TUPLE_CACHE = new BoundedLruCache<string, readonly [number, number, number]>(64);

interface StoreHoverMutator { readonly setHovered: (id: string | null) => void; }
interface StoreFocusMutator {
  readonly entities: Record<string, SpatialEntityDefinition>;
  readonly focusedId?: string | null;
  readonly registerEntity: (entity: SpatialEntityDefinition) => void;
  readonly setFocused: (id: string | null) => void;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const hasHoverMutator = (s: unknown): s is StoreHoverMutator => isRecord(s) && typeof s.setHovered === 'function';
const hasFocusMutator = (s: unknown): s is StoreFocusMutator =>
  isRecord(s) && isRecord(s.entities) && typeof s.registerEntity === 'function' && typeof s.setFocused === 'function';
const isThenable = (v: unknown): v is PromiseLike<unknown> =>
  v !== null && (typeof v === 'object' || typeof v === 'function') && 'then' in v && typeof v.then === 'function';

/** Interns a 3D coordinate tuple to avoid reference churn across renders. */
export function internGalaxyCoords(coords: readonly [number, number, number] | undefined): readonly [number, number, number] | undefined {
  if (!coords) return undefined;
  const key = `${coords[0]},${coords[1]},${coords[2]}`;
  const existing = COORD_TUPLE_CACHE.get(key);
  if (existing) return existing;
  COORD_TUPLE_CACHE.set(key, coords);
  return coords;
}

/** Reads a non-empty string parameter from an untyped TanStack Router search object. */
export function readRouterSearchStringParam(rawSearch: unknown, key: string): string | undefined {
  if (!isRecord(rawSearch)) return undefined;
  const value = rawSearch[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** Scales parsec coordinates into a mutable kiloparsec tuple. */
export function scalePcToKpc(coords: readonly [number, number, number]): [number, number, number] {
  return [coords[0] / PC_PER_KPC, coords[1] / PC_PER_KPC, coords[2] / PC_PER_KPC];
}

/** Clears `pendingSpatialNavigationHref` once router navigation settles. */
export function clearPendingNavWhenSettled(navResult: unknown): void {
  if (isThenable(navResult)) {
    void Promise.resolve(navResult).finally(() => { setPendingSpatialNavigationHref(null); }).catch(() => {});
    return;
  }
  queueMicrotask(() => { setPendingSpatialNavigationHref(null); });
}

/** Resolves the `/galaxy` camera pose mode (`'landing' | 'solar-quadrant'`) from route or query state. */
export function resolveGalaxyPoseMode(isExplicitLocation: boolean, search: string, routeSearch: unknown): GalaxyPoseMode {
  const rawPose = isExplicitLocation
    ? parseGalaxyPoseModeFromSearch(search)
    : (parseGalaxyPoseModeFromSearch(`?pose=${encodeURIComponent(readRouterSearchStringParam(routeSearch, 'pose') ?? '')}`) ??
        parseGalaxyPoseModeFromSearch(search));
  return rawPose === 'solar-quadrant' ? 'solar-quadrant' : 'landing';
}

/** Safely updates `hoveredId` on a scene or outer `SpatialEntityStore` if supported. */
export function syncSpatialStoreHover(storeReader: ActiveSceneEntityStoreReader | null | undefined, id: string | null): void {
  if (!storeReader) return;
  const state: unknown = storeReader.getState();
  if (hasHoverMutator(state)) state.setHovered(id);
}

/** Safely registers `entity` and focuses `targetId` on a `SpatialEntityStore` if supported. */
export function syncSpatialStoreFocus(
  storeReader: ActiveSceneEntityStoreReader | null | undefined, entity: SpatialEntityDefinition | null, targetId: string | null,
): void {
  if (!storeReader) return;
  const state: unknown = storeReader.getState();
  if (!hasFocusMutator(state)) return;
  if (targetId && entity) {
    const existing = state.entities[entity.id];
    const existingIsClamped = existing?.data?.isAnchorClamped === true;
    const shouldUpdate = !existing || existing.data?.isPlaceholder === true || existing.classification !== entity.classification ||
      (!existingIsClamped && Array.isArray(existing.position) && Array.isArray(entity.position) &&
        (existing.position[0] !== entity.position[0] || existing.position[1] !== entity.position[1] || existing.position[2] !== entity.position[2]));
    if (shouldUpdate) {
      const preserveClamped = existingIsClamped && existing.classification !== entity.classification;
      const truePos = existing?.data?.truePosition;
      state.registerEntity(
        preserveClamped
          ? { ...entity, position: existing.position, data: { ...entity.data, ...(truePos !== undefined ? { truePosition: truePos } : {}), isAnchorClamped: true } }
          : entity,
      );
    }
  }
  if (state.focusedId !== targetId) state.setFocused(targetId);
}

function findEntityInStoreReader(storeReader: ActiveSceneEntityStoreReader | null | undefined, slug: string): SpatialEntityDefinition | null {
  if (!storeReader) return null;
  const state = storeReader.getState();
  const resolvedId = state.resolveEntityId(slug) ?? slug;
  const direct = state.entities[resolvedId];
  if (direct && direct.data?.isPlaceholder !== true) return direct;
  const targetSlug = toUrlSlug(slug);
  if (!targetSlug) return null;
  for (const entity of Object.values(state.entities)) {
    if (entity.data?.isPlaceholder === true) continue;
    if (toUrlSlug(entity.id) === targetSlug || toUrlSlug(entity.name) === targetSlug) return entity;
  }
  return null;
}

/** Resolves the focused `/galaxy` entity in kiloparsecs from aperture, repository, corpus, or scene store. */
export function resolveGalaxyFocusedEntity(params: {
  readonly lookupSlug: string | null;
  readonly activeSceneStore: ActiveSceneEntityStoreReader | null;
  readonly outerStore: ActiveSceneEntityStoreReader;
  readonly rankedItems: readonly RankedApertureItem[];
  readonly activeCorpus: readonly CompactSearchEntry[];
}): SpatialEntityDefinition | null {
  const { lookupSlug, activeSceneStore, outerStore, rankedItems, activeCorpus } = params;
  if (!lookupSlug) return null;
  const targetSlug = toUrlSlug(lookupSlug) || lookupSlug;

  const rankedMatch = rankedItems.find((r) => r.item.id === lookupSlug || toUrlSlug(r.item.id) === targetSlug || toUrlSlug(r.item.name) === targetSlug);
  const candidate = rankedMatch?.item;
  const matchedEntry = findFocusedEntryInCorpus(lookupSlug, activeCorpus);
  const canonicalId = candidate?.id ?? matchedEntry?.i ?? targetSlug;
  const detail = getCachedDetailRecord(canonicalId) ?? getCachedDetailRecord(targetSlug);
  if (detail?.kind === 'structure') {
    const rec = detail.record;
    return {
      id: rec.id, name: rec.name, position: scalePcToKpc([rec.x, rec.y, rec.z]),
      classification: resolveCelestialClassification(rec.reticleType, 'stellar-cluster'),
      data: {
        ...(rec.reticleType ? { reticleType: rec.reticleType } : {}),
        ...(rec.radiusPc !== undefined ? { radiusPc: rec.radiusPc } : {}),
      },
    };
  }
  if (candidate) {
    return {
      id: candidate.id, name: candidate.name,
      position: [candidate.position[0], candidate.position[1], candidate.position[2]],
      classification: resolveCelestialClassification(candidate.classification, candidate.isLandmark ? 'barycentre' : 'stellar-cluster'),
      ...(candidate.classification ? { data: { reticleType: candidate.classification } } : {}),
    };
  }
  if (detail?.kind === 'system') {
    const rec = detail.record;
    const star = rec.stars[0];
    return {
      id: rec.id, name: rec.name, position: scalePcToKpc([rec.x, rec.y, rec.z]),
      classification: resolveCelestialClassification(star?.reticleType, 'stellar-system'),
      ...(star?.spectralType ? { spectralType: star.spectralType } : {}),
      ...(rec.stars.length > 0 ? { multiplicity: rec.stars.length } : {}),
    };
  }
  const summary = getCachedSummaryNode(canonicalId) ?? getCachedSummaryNode(targetSlug);
  if (summary) {
    return {
      id: summary.id, name: summary.name, position: scalePcToKpc([summary.x, summary.y, summary.z]),
      classification: resolveCelestialClassification(summary.reticleType ?? summary.classification, 'stellar-system'),
      ...(summary.spect ? { spectralType: summary.spect } : {}),
      ...(summary.starCount > 0 ? { multiplicity: summary.starCount } : {}),
    };
  }
  if (matchedEntry) {
    const hostId = matchedEntry.s;
    const hostEntry = hostId ? findFocusedEntryInCorpus(hostId, activeCorpus) : undefined;
    const hostDetail = hostId ? getCachedDetailRecord(hostId) : undefined;
    const rawCoords =
      matchedEntry.p ?? hostEntry?.p ??
      (hostDetail?.kind === 'system' || hostDetail?.kind === 'structure'
        ? ([hostDetail.record.x, hostDetail.record.y, hostDetail.record.z] as const) : undefined) ??
      (matchedEntry.i === SOL_REFERENCE_TARGET.id ? SOL_REFERENCE_TARGET.coordinatesPc : undefined);
    if (rawCoords) {
      return {
        id: matchedEntry.i, name: resolveResultDisplayTitle(matchedEntry), position: scalePcToKpc(rawCoords),
        classification: resolveCelestialClassification(resolveReticleType(matchedEntry), matchedEntry.k === 5 ? 'stellar-cluster' : 'stellar-system'),
        ...(matchedEntry.m?.[1] ? { spectralType: matchedEntry.m[1] } : {}),
      };
    }
  }
  return findEntityInStoreReader(activeSceneStore, targetSlug) ?? findEntityInStoreReader(outerStore, targetSlug);
}

/** Builds `<DetailsPanel />` domain details and preview summary for `/galaxy`. */
export function buildGalaxyFocusedPanelData(params: {
  readonly focusedEntity: SpatialEntityDefinition | null;
  readonly effectiveLookupSlug: string | null;
  readonly urlFocusSlug: string | null;
  readonly activeCorpus: readonly CompactSearchEntry[];
  readonly pathname: string;
  readonly search: string;
}): { readonly focusedDetails: FocusedEntityDetails | null; readonly focusedPreview: FocusedPreviewSummary | null } {
  const { focusedEntity, effectiveLookupSlug, urlFocusSlug, activeCorpus, pathname, search } = params;
  const lookupId = focusedEntity?.id ?? effectiveLookupSlug;
  if (!lookupId) return { focusedDetails: null, focusedPreview: null };
  const matchedEntry = findFocusedEntryInCorpus(lookupId, activeCorpus);
  const canonicalId = matchedEntry?.i ?? lookupId;
  const entityDetail = getCachedDetailRecord(canonicalId) ?? getCachedDetailRecord(lookupId);
  const summaryNode = getCachedSummaryNode(canonicalId) ?? getCachedSummaryNode(lookupId);
  if (!focusedEntity && !entityDetail && !summaryNode && !matchedEntry) return { focusedDetails: null, focusedPreview: null };
  const systemDetail = entityDetail?.kind === 'system' ? entityDetail : undefined;
  const focusedDetails = buildFocusedEntityDetails({
    focusedEntity, corpus: activeCorpus, summaryNode, systemDetail, entityDetail,
    urlFocusSlug: effectiveLookupSlug, hasExplicitFocus: Boolean(urlFocusSlug),
    viewScope: 'galaxy', currentPathname: pathname, currentSearch: search,
  });
  const schematic = focusedDetails
    ? buildOrbitalSchematic({ focusedDetails, systemDetail, focusedDetail: entityDetail, corpus: activeCorpus }) : null;
  return { focusedDetails, focusedPreview: buildFocusedPreviewSummary(focusedDetails, entityDetail, schematic) };
}

/** Builds `<BodiesPanel scope="galaxy" />` summary from active aperture candidates and focus metadata. */
export function buildGalaxyBodiesPanelSummary(params: {
  readonly rankedItems: readonly RankedApertureItem[];
  readonly apertureFocusPointKpc: readonly [number, number, number];
  readonly apertureRadiusKpc: number;
  readonly effectiveCenterId: string | undefined;
  readonly poseMode: GalaxyPoseMode;
  readonly resolvedCenterCoordinates: readonly [number, number, number] | undefined;
  readonly focusedEntity: SpatialEntityDefinition | null;
  readonly urlFocusSlug: string | null;
  readonly focusedDetailsName: string | undefined;
  readonly storeSelected: readonly SpatialEntityDefinition[];
  readonly storeHoveredId: string | null;
}): GalaxyBodiesSummary {
  const {
    rankedItems, apertureFocusPointKpc, apertureRadiusKpc, effectiveCenterId, poseMode,
    resolvedCenterCoordinates, focusedEntity, urlFocusSlug, focusedDetailsName, storeSelected, storeHoveredId,
  } = params;
  return extractGalaxyBodies({
    rankedItems, focusPointKpc: apertureFocusPointKpc, apertureRadiusKpc,
    centerId: effectiveCenterId ?? (poseMode === 'solar-quadrant' ? poseMode : MACRO_GALAXY_FRAME.id),
    centerName: effectiveCenterId
      ? formatSlugFallbackTitle(effectiveCenterId)
      : poseMode === 'solar-quadrant' ? formatSlugFallbackTitle(poseMode) : MACRO_GALAXY_FRAME.name,
    centerCoordinatesKpc: resolvedCenterCoordinates ?? apertureFocusPointKpc,
    focusedEntityId: focusedEntity?.id ?? urlFocusSlug,
    focusedEntityName: focusedEntity?.name ?? focusedDetailsName,
    selectedEntityIds: storeSelected.map((e) => e.id),
    hoveredEntityId: storeHoveredId,
  });
}

/** Returns `true` when inspecting `id` on `/galaxy` should dive into `/neighbourhood`. */
export function isStarSystemInspectionTarget(
  id: string, slug: string, focusedDetails: FocusedEntityDetails | null, activeCorpus: readonly CompactSearchEntry[],
): boolean {
  if (slug === SOL_REFERENCE_TARGET.id) return true;
  if (isBulkGalacticStructureId(slug) || isBulkGalacticStructureId(id)) return false;
  const detail = getCachedDetailRecord(id) ?? getCachedDetailRecord(slug);
  if (detail?.kind === 'structure') return false;
  if (detail?.kind === 'system' || getCachedSummaryNode(id) || getCachedSummaryNode(slug)) return true;
  if (focusedDetails && (toUrlSlug(focusedDetails.id) === slug || toUrlSlug(focusedDetails.systemId) === slug) &&
      (focusedDetails.focusedKind === 'system' || focusedDetails.focusedKind === 'star')) {
    return true;
  }
  const entry = findFocusedEntryInCorpus(slug, activeCorpus) ?? findFocusedEntryInCorpus(id, activeCorpus);
  return entry ? entry.k === undefined || entry.k === 0 || entry.k === 1 : false;
}

/** Clears stale neighbourhood camera state and transitions via 3-beat choreography to `/neighbourhood`. */
export function navigateToNeighbourhoodTarget(router: ReturnType<typeof useOptionalRouter>, slug: string): void {
  const cam = useCameraStore.getState();
  cam.setSavedNeighbourhoodCamera(null); cam.clearCanvasFocus(); cam.setPendingCenterSlug(null); cam.setInFlightFocusSlug(undefined);
  const isSol = slug === SOL_REFERENCE_TARGET.id;
  const targetHref = isSol ? `/neighbourhood?center=${SOL_REFERENCE_TARGET.id}` : `/neighbourhood?center=${encodeURIComponent(slug)}&focus=${encodeURIComponent(slug)}`;
  const search: StarmapSearchParams = isSol ? { center: SOL_REFERENCE_TARGET.id } : { center: slug, focus: slug };
  if (router && typeof router.navigate === 'function') {
    setPendingSpatialNavigationHref(targetHref);
    let navResult: unknown;
    try { navResult = router.navigate({ to: '/neighbourhood', search }); }
    catch (error) { setPendingSpatialNavigationHref(null); throw error; }
    clearPendingNavWhenSettled(navResult);
  } else if (router?.history?.push) {
    setPendingSpatialNavigationHref(targetHref);
    try { router.history.push(targetHref); }
    finally { queueMicrotask(() => setPendingSpatialNavigationHref(null)); }
  }
}
