import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as detailsRepository from '../../data/detailsRepository';
import * as galaxyRepository from '../../data/galaxyRepository';
import * as galaxyTileRepository from '../../data/galaxyTileRepository';
import * as searchRepository from '../../data/searchRepository';
import {
  preloadGalaxyData,
  preloadSceneEntry,
  preloadSpatialView,
  preloadSystemData,
  preloadTargetScaleEntry,
  registerSceneEntryPreloader,
  registerSpatialViewPreloader,
} from './scalePreloader';

describe('scalePreloader', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    registerSpatialViewPreloader(null);
    registerSceneEntryPreloader(null);
  });

  afterEach(() => {
    registerSpatialViewPreloader(null);
    registerSceneEntryPreloader(null);
  });

  it('delegates preloadSpatialView to the registered view preloader or resolves when unregistered', async () => {
    await expect(preloadSpatialView('neighbourhood')).resolves.toBeUndefined();

    const viewPreloader = vi.fn().mockResolvedValue({ loaded: true });
    registerSpatialViewPreloader(viewPreloader);

    await expect(preloadSpatialView('system')).resolves.toEqual({ loaded: true });
    expect(viewPreloader).toHaveBeenCalledWith('system');
  });

  it('delegates preloadSceneEntry to the registered scene-entry preloader or resolves when unregistered', async () => {
    await expect(preloadSceneEntry('planet')).resolves.toBeUndefined();

    const scenePreloader = vi.fn().mockResolvedValue('scene-module');
    registerSceneEntryPreloader(scenePreloader);

    await expect(preloadSceneEntry('planet')).resolves.toBe('scene-module');
    expect(scenePreloader).toHaveBeenCalledWith('planet');
  });

  it('skips network fetches in test mode unless forceInTest is true', async () => {
    const fetchDetailSpy = vi.spyOn(detailsRepository, 'fetchDetailRecord');
    const fetchSummarySpy = vi.spyOn(detailsRepository, 'fetchSummaryNode');

    await preloadSystemData('target-system-id');
    expect(fetchDetailSpy).not.toHaveBeenCalled();
    expect(fetchSummarySpy).not.toHaveBeenCalled();

    await preloadSystemData(undefined, true);
    expect(fetchDetailSpy).not.toHaveBeenCalled();
  });

  it('fetches uncached detail and summary records when forceInTest is enabled and swallows fetch failures', async () => {
    vi.spyOn(detailsRepository, 'getCachedDetailRecord').mockReturnValue(undefined);
    vi.spyOn(detailsRepository, 'getCachedSummaryNode').mockReturnValue(undefined);
    const fetchDetailSpy = vi
      .spyOn(detailsRepository, 'fetchDetailRecord')
      .mockRejectedValue(new Error('network error'));
    const fetchSummarySpy = vi
      .spyOn(detailsRepository, 'fetchSummaryNode')
      .mockResolvedValue(undefined);

    await expect(preloadSystemData('target-system-id', true)).resolves.toBeUndefined();
    expect(fetchDetailSpy).toHaveBeenCalledWith({ id: 'target-system-id', kind: 'system' });
    expect(fetchSummarySpy).toHaveBeenCalledWith('target-system-id');
  });

  it('skips already cached detail or summary records in preloadSystemData', async () => {
    vi.spyOn(detailsRepository, 'getCachedDetailRecord').mockReturnValue({ id: 'cached' } as never);
    vi.spyOn(detailsRepository, 'getCachedSummaryNode').mockReturnValue({ id: 'cached' } as never);
    const fetchDetailSpy = vi.spyOn(detailsRepository, 'fetchDetailRecord');
    const fetchSummarySpy = vi.spyOn(detailsRepository, 'fetchSummaryNode');

    await preloadSystemData('target-system-id', true);
    expect(fetchDetailSpy).not.toHaveBeenCalled();
    expect(fetchSummarySpy).not.toHaveBeenCalled();
  });

  it('preloads scene entry, spatial view, and system data in parallel via preloadTargetScaleEntry', async () => {
    const scenePreloader = vi.fn().mockResolvedValue('scene');
    const viewPreloader = vi.fn().mockRejectedValue(new Error('view failed'));
    registerSceneEntryPreloader(scenePreloader);
    registerSpatialViewPreloader(viewPreloader);

    vi.spyOn(detailsRepository, 'getCachedDetailRecord').mockReturnValue(undefined);
    vi.spyOn(detailsRepository, 'getCachedSummaryNode').mockReturnValue(undefined);
    const fetchDetailSpy = vi
      .spyOn(detailsRepository, 'fetchDetailRecord')
      .mockResolvedValue(undefined);
    const fetchSummarySpy = vi
      .spyOn(detailsRepository, 'fetchSummaryNode')
      .mockResolvedValue(undefined);

    await expect(preloadTargetScaleEntry('system', 'target-system-id', true)).resolves.toBeDefined();
    expect(scenePreloader).toHaveBeenCalledWith('system');
    expect(viewPreloader).toHaveBeenCalledWith('system');
    expect(fetchDetailSpy).toHaveBeenCalledWith({ id: 'target-system-id', kind: 'system' });
    expect(fetchSummarySpy).toHaveBeenCalledWith('target-system-id');
  });

  it('resolves URL slugs against the cached startup corpus so system manifests preload before scene swap', async () => {
    vi.spyOn(searchRepository, 'getCachedCorpusForFilter').mockImplementation((scope) =>
      scope === 'startup'
        ? [{ i: 'hip-16537', k: 1, n: 'Epsilon Eridani (Ran)', s: 'hip-16537' }]
        : undefined,
    );
    vi.spyOn(detailsRepository, 'getCachedDetailRecord').mockReturnValue(undefined);
    vi.spyOn(detailsRepository, 'getCachedSummaryNode').mockReturnValue(undefined);
    const fetchDetailSpy = vi
      .spyOn(detailsRepository, 'fetchDetailRecord')
      .mockResolvedValue(undefined);
    const fetchSummarySpy = vi
      .spyOn(detailsRepository, 'fetchSummaryNode')
      .mockResolvedValue(undefined);

    await preloadTargetScaleEntry('system', 'epsilon-eridani', true);
    expect(fetchDetailSpy).toHaveBeenCalledWith({ id: 'hip-16537', kind: 'system' });
    expect(fetchSummarySpy).toHaveBeenCalledWith('hip-16537');
  });

  it('preloads sol-primary shard when entering Sol even if Sol manifest and summary are already cached', async () => {
    vi.spyOn(detailsRepository, 'getCachedDetailRecord').mockReturnValue({ id: 'sol' } as never);
    vi.spyOn(detailsRepository, 'getCachedSummaryNode').mockReturnValue({ id: 'sol' } as never);
    vi.spyOn(detailsRepository, 'isSolPrimaryShardCached').mockReturnValue(false);
    const fetchSolPrimarySpy = vi
      .spyOn(detailsRepository, 'fetchSolPrimaryShard')
      .mockResolvedValue(true);

    await preloadTargetScaleEntry('system', 'sol', true);
    expect(fetchSolPrimarySpy).toHaveBeenCalledTimes(1);
  });

  it('skips galaxy data fetches in test mode unless forceInTest is true', async () => {
    const fetchMacroSpy = vi.spyOn(galaxyRepository, 'fetchMacroGalaxyField');
    const fetchShardsSpy = vi.spyOn(galaxyTileRepository, 'fetchGalaxyShardsIndex');

    await preloadGalaxyData();
    await preloadTargetScaleEntry('galaxy');
    expect(fetchMacroSpy).not.toHaveBeenCalled();
    expect(fetchShardsSpy).not.toHaveBeenCalled();
  });

  it('preloads galaxy scene entry, view, macro field, and shards index when forceInTest is true and skips cached assets', async () => {
    const scenePreloader = vi.fn().mockResolvedValue('galaxy-scene');
    const viewPreloader = vi.fn().mockResolvedValue('galaxy-view');
    registerSceneEntryPreloader(scenePreloader);
    registerSpatialViewPreloader(viewPreloader);

    vi.spyOn(galaxyRepository, 'getCachedMacroGalaxyField').mockReturnValue(undefined);
    vi.spyOn(galaxyTileRepository, 'getCachedGalaxyShardsIndex').mockReturnValue(undefined);
    const fetchMacroSpy = vi
      .spyOn(galaxyRepository, 'fetchMacroGalaxyField')
      .mockRejectedValue(new Error('macro fetch error'));
    const fetchShardsSpy = vi
      .spyOn(galaxyTileRepository, 'fetchGalaxyShardsIndex')
      .mockResolvedValue({ v: 1, generatedAt: '', sourceDigestBitmask: 0, totalEntities: 0, totalMeshes: 0, totalEllipsoids: 0, tiles: [] });

    await expect(preloadTargetScaleEntry('galaxy', undefined, true)).resolves.toBeDefined();
    expect(scenePreloader).toHaveBeenCalledWith('galaxy');
    expect(viewPreloader).toHaveBeenCalledWith('galaxy');
    expect(fetchMacroSpy).toHaveBeenCalledTimes(1);
    expect(fetchShardsSpy).toHaveBeenCalledTimes(1);

    fetchMacroSpy.mockClear();
    fetchShardsSpy.mockClear();
    vi.spyOn(galaxyRepository, 'getCachedMacroGalaxyField').mockReturnValue({} as never);
    vi.spyOn(galaxyTileRepository, 'getCachedGalaxyShardsIndex').mockReturnValue({} as never);

    await preloadGalaxyData(true);
    expect(fetchMacroSpy).not.toHaveBeenCalled();
    expect(fetchShardsSpy).not.toHaveBeenCalled();
  });
});
