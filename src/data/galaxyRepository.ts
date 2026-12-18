import {
  decodeGalaxyField,
  extractMidplaneSlice,
  type GalaxyFieldPayload,
  type GalaxyMidplaneSlice,
} from '../utils/galaxyFieldCodec';
import { resolveManifestDataUrl } from './dataManifestRepository';

export const MACRO_GALAXY_FIELD_LOGICAL_PATH = 'galaxy/macro-disc-density.bin';
export const LOCAL_GALAXY_FIELD_LOGICAL_PATH = 'galaxy/local-tomography-density.bin';

interface GalaxyFieldSlot {
  readonly logicalPath: string;
  readonly label: string;
  cached: GalaxyFieldPayload | undefined;
  pending: Promise<GalaxyFieldPayload> | undefined;
  readonly onLoaded?: () => void;
}

const midplaneSliceCache = new Map<string, GalaxyMidplaneSlice>();

const macroFieldSlot: GalaxyFieldSlot = {
  logicalPath: MACRO_GALAXY_FIELD_LOGICAL_PATH,
  label: 'macro galaxy field',
  cached: undefined,
  pending: undefined,
  onLoaded: () => {
    midplaneSliceCache.clear();
  },
};

const localFieldSlot: GalaxyFieldSlot = {
  logicalPath: LOCAL_GALAXY_FIELD_LOGICAL_PATH,
  label: 'local galaxy field',
  cached: undefined,
  pending: undefined,
};

function createAbortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function withAbortSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) {
    return promise;
  }
  if (signal.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(createAbortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

async function fetchGalaxyFieldSlot(
  slot: GalaxyFieldSlot,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<GalaxyFieldPayload> {
  if (slot.cached) {
    return slot.cached;
  }
  if (signal?.aborted) {
    throw createAbortError();
  }

  let currentPending = slot.pending;
  if (!currentPending) {
    let onAbort: (() => void) | undefined;
    if (signal) {
      const handleAbort = () => {
        signal.removeEventListener('abort', handleAbort);
        if (slot.pending === currentPending) {
          slot.pending = undefined;
        }
      };
      onAbort = handleAbort;
      signal.addEventListener('abort', handleAbort);
    }

    currentPending = (async () => {
      try {
        const url = await resolveManifestDataUrl(slot.logicalPath, fetchImpl, signal);
        const response = signal
          ? await fetchImpl(url, { signal })
          : await fetchImpl(url);
        if (!response.ok) {
          throw new Error(
            `Failed to load ${slot.label}: ${response.status} ${response.statusText}`.trim(),
          );
        }
        if (signal?.aborted) {
          throw createAbortError();
        }
        const payload = decodeGalaxyField(await response.arrayBuffer());
        slot.cached = payload;
        slot.onLoaded?.();
        return payload;
      } finally {
        if (slot.pending === currentPending) {
          slot.pending = undefined;
        }
        if (signal && onAbort) {
          signal.removeEventListener('abort', onAbort);
        }
      }
    })();

    slot.pending = currentPending;
  }

  const guarded = currentPending.catch((err: unknown) => {
    if (err instanceof Error && err.name === 'AbortError' && !signal?.aborted) {
      return fetchGalaxyFieldSlot(slot, fetchImpl, signal);
    }
    throw err;
  });

  return withAbortSignal(guarded, signal);
}

/**
 * Fetches, verifies (GALX v2 header and payload CRC32), and caches the macro
 * Galactic disc volumetric density field.
 */
export const fetchMacroGalaxyField = (
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<GalaxyFieldPayload> =>
  fetchGalaxyFieldSlot(macroFieldSlot, fetchImpl, signal);

/**
 * Fetches, verifies (GALX v2 header and payload CRC32), and caches the local
 * solar-neighbourhood 3D ISM tomography field.
 */
export const fetchLocalGalaxyField = (
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<GalaxyFieldPayload> =>
  fetchGalaxyFieldSlot(localFieldSlot, fetchImpl, signal);

/**
 * Synchronously retrieves the cached macro Galactic disc field if loaded.
 */
export const getCachedMacroGalaxyField = (): GalaxyFieldPayload | undefined =>
  macroFieldSlot.cached;

/**
 * Synchronously retrieves the cached local solar-neighbourhood tomography field if loaded.
 */
export const getCachedLocalGalaxyField = (): GalaxyFieldPayload | undefined =>
  localFieldSlot.cached;

/**
 * Lazily extracts and caches a Z = 0 kpc midplane RGBA8 slice from the cached macro
 * field, keyed by resolved `(width, height)` dimensions.
 */
export const getMacroGalaxyMidplaneSlice = (
  width?: number,
  height?: number,
): GalaxyMidplaneSlice | undefined => {
  const macro = macroFieldSlot.cached;
  if (!macro) {
    return undefined;
  }
  const resolvedWidth = width ?? macro.dims.nx;
  const resolvedHeight = height ?? macro.dims.ny;
  const cacheKey = `${resolvedWidth}x${resolvedHeight}`;
  const existing = midplaneSliceCache.get(cacheKey);
  if (existing) {
    return existing;
  }
  const slice = extractMidplaneSlice(macro, resolvedWidth, resolvedHeight);
  midplaneSliceCache.set(cacheKey, slice);
  return slice;
};

/**
 * Seeds decoded macro and/or local Galactic fields into the repository cache for tests.
 */
export const seedGalaxyFields = (fields: {
  readonly macro?: GalaxyFieldPayload;
  readonly local?: GalaxyFieldPayload;
}): void => {
  if (fields.macro !== undefined) {
    macroFieldSlot.cached = fields.macro;
    macroFieldSlot.pending = undefined;
    midplaneSliceCache.clear();
  }
  if (fields.local !== undefined) {
    localFieldSlot.cached = fields.local;
    localFieldSlot.pending = undefined;
  }
};

/**
 * Clears all cached macro/local volumetric fields, pending promises, and midplane slices.
 */
export const clearGalaxyRepositoryCache = (): void => {
  macroFieldSlot.cached = undefined;
  macroFieldSlot.pending = undefined;
  localFieldSlot.cached = undefined;
  localFieldSlot.pending = undefined;
  midplaneSliceCache.clear();
};
