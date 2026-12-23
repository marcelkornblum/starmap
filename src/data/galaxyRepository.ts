import {
  decodeGalaxyField,
  extractMidplaneSlice,
  type GalaxyFieldPayload,
  type GalaxyMidplaneSlice,
} from '../utils/galaxyFieldCodec';
import { BoundedLruCache } from '../utils/lruCache';
import {
  fetchResourceResponse,
  type InFlightFetchEntry,
  type SharedPendingStore,
  type SharedResolvedStore,
} from './deduplicatedFetchCore';
import { fetchDeduplicatedResource } from './sharedFetchCore';

export const MACRO_GALAXY_FIELD_LOGICAL_PATH = 'galaxy/macro-disc-density.bin';
export const LOCAL_GALAXY_FIELD_LOGICAL_PATH = 'galaxy/local-tomography-density.bin';
const MIDPLANE_SLICE_CACHE_LIMIT = 8;

interface GalaxyFieldSlot {
  readonly logicalPath: string;
  readonly label: string;
  cached: GalaxyFieldPayload | undefined;
  pending: InFlightFetchEntry<GalaxyFieldPayload> | undefined;
  readonly pendingStore: SharedPendingStore<GalaxyFieldPayload>;
  readonly resolvedStore: SharedResolvedStore<GalaxyFieldPayload>;
  readonly onLoaded?: () => void;
}

const midplaneSliceCache = new BoundedLruCache<string, GalaxyMidplaneSlice>(
  MIDPLANE_SLICE_CACHE_LIMIT,
);

function createFieldSlot(
  logicalPath: string,
  label: string,
  onLoaded?: () => void,
): GalaxyFieldSlot {
  const slot: GalaxyFieldSlot = {
    logicalPath,
    label,
    cached: undefined,
    pending: undefined,
    pendingStore: {
      get: () => slot.pending,
      set: (_key, entry) => {
        slot.pending = entry;
      },
      delete: () => {
        slot.pending = undefined;
      },
    },
    resolvedStore: {
      get: () => slot.cached,
      set: (_key, value) => {
        slot.cached = value;
      },
    },
    onLoaded,
  };
  return slot;
}

const macroFieldSlot = createFieldSlot(
  MACRO_GALAXY_FIELD_LOGICAL_PATH,
  'macro galaxy field',
  () => {
    midplaneSliceCache.clear();
  },
);

const localFieldSlot = createFieldSlot(
  LOCAL_GALAXY_FIELD_LOGICAL_PATH,
  'local galaxy field',
);

const fetchGalaxyFieldSlot = (
  slot: GalaxyFieldSlot,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<GalaxyFieldPayload> =>
  fetchDeduplicatedResource({
    cacheKey: slot.logicalPath,
    logicalPath: slot.logicalPath,
    label: slot.label,
    pendingStore: slot.pendingStore,
    resolvedStore: slot.resolvedStore,
    fetchImpl,
    signal,
    onLoaded: slot.onLoaded,
    parse: async (url, activeSignal) => {
      const response = await fetchResourceResponse(url, slot.label, fetchImpl, activeSignal);
      return decodeGalaxyField(await response.arrayBuffer());
    },
  });

/**
 * Fetches, verifies (GALX v3 header and payload CRC32), and caches the macro
 * Galactic disc volumetric density field.
 */
export const fetchMacroGalaxyField = (
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<GalaxyFieldPayload> =>
  fetchGalaxyFieldSlot(macroFieldSlot, fetchImpl, signal);

/**
 * Fetches, verifies (GALX v3 header and payload CRC32), and caches the local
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
 * Lazily extracts and caches a Z = 0 pc midplane RGBA8 slice from the cached macro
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
