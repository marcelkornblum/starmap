import {
  decodeGalaxyField,
  extractMidplaneSlice,
  type GalaxyFieldPayload,
  type GalaxyMidplaneSlice,
} from '../utils/galaxyFieldCodec';
import { BoundedLruCache } from '../utils/lruCache';
import { resolveManifestDataUrl } from './dataManifestRepository';

export const MACRO_GALAXY_FIELD_LOGICAL_PATH = 'galaxy/macro-disc-density.bin';
export const LOCAL_GALAXY_FIELD_LOGICAL_PATH = 'galaxy/local-tomography-density.bin';
const MIDPLANE_SLICE_CACHE_LIMIT = 8;

interface InFlightFieldRequest {
  readonly controller: AbortController;
  readonly promise: Promise<GalaxyFieldPayload>;
  subscribers: number;
}

interface GalaxyFieldSlot {
  readonly logicalPath: string;
  readonly label: string;
  cached: GalaxyFieldPayload | undefined;
  pending: InFlightFieldRequest | undefined;
  readonly onLoaded?: () => void;
}

const midplaneSliceCache = new BoundedLruCache<string, GalaxyMidplaneSlice>(
  MIDPLANE_SLICE_CACHE_LIMIT,
);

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

function attachSlotSubscriber(
  slot: GalaxyFieldSlot,
  request: InFlightFieldRequest,
  signal?: AbortSignal,
): Promise<GalaxyFieldPayload> {
  request.subscribers += 1;
  if (!signal) {
    return request.promise.finally(() => {
      request.subscribers = Math.max(0, request.subscribers - 1);
    });
  }
  return new Promise<GalaxyFieldPayload>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      request.subscribers = Math.max(0, request.subscribers - 1);
      if (request.subscribers === 0) {
        if (slot.pending === request) {
          slot.pending = undefined;
        }
        request.controller.abort();
      }
      reject(createAbortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    request.promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        request.subscribers = Math.max(0, request.subscribers - 1);
        resolve(value);
      },
      (err: unknown) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        request.subscribers = Math.max(0, request.subscribers - 1);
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

  let request = slot.pending;
  if (!request) {
    const controller = new AbortController();
    const pendingPromise = (async (): Promise<GalaxyFieldPayload> => {
      try {
        const url = await resolveManifestDataUrl(
          slot.logicalPath,
          fetchImpl,
          controller.signal,
        );
        if (controller.signal.aborted) {
          throw createAbortError();
        }
        const response = await fetchImpl(url, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(
            `Failed to load ${slot.label}: ${response.status} ${response.statusText}`.trim(),
          );
        }
        if (controller.signal.aborted) {
          throw createAbortError();
        }
        const payload = decodeGalaxyField(await response.arrayBuffer());
        if (controller.signal.aborted) {
          throw createAbortError();
        }
        slot.cached = payload;
        slot.onLoaded?.();
        return payload;
      } finally {
        if (slot.pending === request) {
          slot.pending = undefined;
        }
      }
    })();

    request = {
      controller,
      promise: pendingPromise,
      subscribers: 0,
    };
    slot.pending = request;
  }

  return attachSlotSubscriber(slot, request, signal);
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
