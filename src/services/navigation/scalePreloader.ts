import { SOL_REFERENCE_TARGET } from '../../config/referenceTargets';
import type { SpatialScale } from '../../utils/referenceFrameOrientation';

export type SpatialCanvasScope = SpatialScale;
export type SpatialViewPreloader = (scope: SpatialCanvasScope) => Promise<unknown>;
export type SceneEntryPreloader = (scope: SpatialCanvasScope) => Promise<unknown>;

let registeredViewPreloader: SpatialViewPreloader | null = null;
let registeredSceneEntryPreloader: SceneEntryPreloader | null = null;

/**
 * Registers the router-layer spatial view chunk preloader without introducing a service-to-router dependency.
 */
export function registerSpatialViewPreloader(preloader: SpatialViewPreloader | null): void {
  registeredViewPreloader = preloader;
}

/**
 * Invokes the registered spatial view chunk preloader for `scope` if present.
 */
export function preloadSpatialView(scope: SpatialCanvasScope): Promise<unknown> {
  return registeredViewPreloader ? registeredViewPreloader(scope) : Promise.resolve();
}

/**
 * Registers the canvas-layer scene-entry chunk preloader without introducing a service-to-component dependency.
 */
export function registerSceneEntryPreloader(preloader: SceneEntryPreloader | null): void {
  registeredSceneEntryPreloader = preloader;
}

/**
 * Invokes the registered scene-entry chunk preloader for `scope` if present.
 */
export function preloadSceneEntry(scope: SpatialCanvasScope): Promise<unknown> {
  return registeredSceneEntryPreloader ? registeredSceneEntryPreloader(scope) : Promise.resolve();
}

/**
 * Preloads system manifest and summary records when transitioning into a stellar system
 * so entities are warm in cache prior to the atomic scene swap.
 */
export async function preloadSystemData(
  targetId?: string,
  forceInTest = false,
): Promise<void> {
  if (!targetId) return;
  if (!forceInTest && import.meta.env.MODE === 'test') {
    return;
  }
  const [detailsRepo, searchRepo, corpusHelpers] = await Promise.all([
    import('../../data/detailsRepository'),
    import('../../data/searchRepository'),
    import('../search/searchCorpusHelpers'),
  ]);
  const resolvedId = (() => {
    if (detailsRepo.getCachedDetailRecord(targetId)) {
      return targetId;
    }
    const corpus =
      searchRepo.getCachedCorpusForFilter('startup') ??
      searchRepo.getCachedCorpusForFilter('all') ??
      searchRepo.getCachedCorpusForFilter('stars');
    return corpus ? corpusHelpers.resolveSystemIdFromCorpus(targetId, corpus) : targetId;
  })();
  const needDetail = !detailsRepo.getCachedDetailRecord(resolvedId);
  const needSummary = !detailsRepo.getCachedSummaryNode(resolvedId);
  const needSolPrimary =
    resolvedId === SOL_REFERENCE_TARGET.id && !detailsRepo.isSolPrimaryShardCached();
  if (!needDetail && !needSummary && !needSolPrimary) {
    return;
  }
  await Promise.all([
    needDetail
      ? detailsRepo.fetchDetailRecord({ id: resolvedId, kind: 'system' }).catch(() => undefined)
      : Promise.resolve(undefined),
    needSummary
      ? detailsRepo.fetchSummaryNode(resolvedId).catch(() => undefined)
      : Promise.resolve(undefined),
    needSolPrimary
      ? detailsRepo.fetchSolPrimaryShard().catch(() => false)
      : Promise.resolve(false),
  ]);
}

/**
 * Preloads the macro Galactic volumetric field and spatial shards index when transitioning into `/galaxy`
 * so volumetric stippling and tile hulls are warm in cache prior to the atomic scene swap.
 */
export function preloadGalaxyData(forceInTest = false): Promise<void> {
  if (!forceInTest && import.meta.env.MODE === 'test') {
    return Promise.resolve();
  }
  return Promise.all([
    import('../../data/galaxyRepository').then((mod) =>
      mod.getCachedMacroGalaxyField()
        ? undefined
        : mod.fetchMacroGalaxyField().catch(() => undefined),
    ),
    import('../../data/galaxyTileRepository').then((mod) =>
      mod.getCachedGalaxyShardsIndex()
        ? undefined
        : mod.fetchGalaxyShardsIndex().catch(() => undefined),
    ),
  ]).then(() => undefined);
}

/**
 * Preloads the target scene chunk, route view chunk, and (for galaxy/system transitions) backing data in parallel.
 */
export function preloadTargetScaleEntry(
  scope: SpatialScale,
  targetId?: string,
  forceInTest = false,
): Promise<unknown> {
  const scenePromise = preloadSceneEntry(scope);
  if (!forceInTest && import.meta.env.MODE === 'test') {
    return scenePromise;
  }
  const viewPromise = preloadSpatialView(scope).catch(() => undefined);
  if (scope === 'galaxy') {
    return Promise.all([scenePromise, viewPromise, preloadGalaxyData(forceInTest)]);
  }
  if (scope === 'system' && targetId) {
    return Promise.all([scenePromise, viewPromise, preloadSystemData(targetId, forceInTest)]);
  }
  return Promise.all([scenePromise, viewPromise]);
}
