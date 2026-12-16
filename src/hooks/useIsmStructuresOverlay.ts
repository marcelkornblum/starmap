import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  getCachedIsmStructuresOverlay,
  getIsmOverlayCacheRevision,
  loadIsmStructuresOverlay,
  subscribeIsmOverlayCacheReset,
} from '../data/ismOverlayRepository';
import type { IsmStructureRecord } from '../types/ismOverlay';

function isAbortError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && Reflect.get(err, 'name') === 'AbortError';
}

/**
 * Lazily loads `overlays/ism-structures.json` via the single-flight repository,
 * re-fetching automatically if the cache is cleared and logging non-abort failures.
 */
export const useIsmStructuresOverlay = (
  explicitStructures?: readonly IsmStructureRecord[],
): readonly IsmStructureRecord[] | null => {
  const cacheRevision = useSyncExternalStore(
    subscribeIsmOverlayCacheReset,
    getIsmOverlayCacheRevision,
    getIsmOverlayCacheRevision,
  );
  const cachedStructures = getCachedIsmStructuresOverlay()?.structures ?? null;
  const [loadedState, setLoadedState] = useState<{
    readonly revision: number;
    readonly structures: readonly IsmStructureRecord[] | null;
  }>(() => ({ revision: cacheRevision, structures: cachedStructures }));

  useEffect(() => {
    if (explicitStructures !== undefined || cachedStructures !== null) return;

    const controller = new AbortController();
    let active = true;
    loadIsmStructuresOverlay({ signal: controller.signal })
      .then((overlay) => {
        if (active) {
          setLoadedState({ revision: cacheRevision, structures: overlay.structures });
        }
      })
      .catch((err: unknown) => {
        if (!active || isAbortError(err)) return;
        console.warn('[useIsmStructuresOverlay] Failed to load ISM structures overlay:', err);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [explicitStructures, cachedStructures, cacheRevision]);

  if (explicitStructures !== undefined) return explicitStructures;
  if (cachedStructures !== null) return cachedStructures;
  return loadedState.revision === cacheRevision ? loadedState.structures : null;
};
