import { assertSchemaVersion } from '../utils/compactDataCodec';
import { COMPACT_SCHEMA_VERSION } from '../utils/compactDataConstants';
import { resolveDataUrl } from '../utils/url';
import {
  abortAndClearPendingStore,
  fetchDeduplicatedWithLoader,
  type InFlightFetchEntry,
  type SharedResolvedStore,
} from './deduplicatedFetchCore';

export interface DataManifest {
  readonly v: number;
  readonly generatedAt: string;
  readonly files: Readonly<Record<string, string>>;
}

const MANIFEST_CACHE_KEY = 'manifest';

let cachedManifest: DataManifest | undefined;
const pendingManifestStore = new Map<string, InFlightFetchEntry<DataManifest | null>>();
const resolvedManifestStore: SharedResolvedStore<DataManifest | null> = {
  get: () => cachedManifest,
  set: (_key, value) => {
    if (value !== null) {
      cachedManifest = value;
    }
  },
};
const validationErrors = new WeakSet<Error>();

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const normalizeLogicalPath = (logicalPath: string): string =>
  logicalPath
    .replace(/^\/+/, '')
    .replace(/^data\//, '');

export const getCachedDataManifest = (): DataManifest | undefined => cachedManifest;

/**
 * Returns whether `logicalPath` exists in the loaded `manifest.json`, or `undefined`
 * if the manifest has not been loaded (e.g. isolated unit tests with mock fetchers).
 */
export const hasManifestDataPath = (logicalPath: string): boolean | undefined => {
  if (!cachedManifest) {
    return undefined;
  }
  const cleanLogical = normalizeLogicalPath(logicalPath);
  return Object.prototype.hasOwnProperty.call(cachedManifest.files, cleanLogical);
};

export const seedDataManifest = (manifest: DataManifest): void => {
  cachedManifest = manifest;
  abortAndClearPendingStore(pendingManifestStore);
};

export const clearDataManifestCache = (): void => {
  cachedManifest = undefined;
  abortAndClearPendingStore(pendingManifestStore);
};

/**
 * Fetches and validates `/data/manifest.json` once per session.
 * Returns `null` if the manifest returns HTTP non-OK (e.g. isolated test environments).
 * Throws an explicit error if the manifest is returned with an invalid schema version.
 */
export const fetchDataManifest = (
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<DataManifest | null> =>
  fetchDeduplicatedWithLoader({
    cacheKey: MANIFEST_CACHE_KEY,
    pendingStore: pendingManifestStore,
    resolvedStore: resolvedManifestStore,
    signal,
    shouldCache: (manifest) => manifest !== null,
    load: async (sharedSignal) => {
      const url = resolveDataUrl('/data/manifest.json');
      const response = await fetchImpl(url, { signal: sharedSignal });
      if (!response.ok) {
        return null;
      }
      const payload: unknown = await response.json();
      try {
        assertSchemaVersion(payload, COMPACT_SCHEMA_VERSION, 'data manifest');
        if (!isRecord(payload) || !isRecord(payload.files)) {
          throw new Error('Invalid data manifest envelope: missing "files" map');
        }
      } catch (validationErr: unknown) {
        if (validationErr instanceof Error) {
          validationErrors.add(validationErr);
        }
        throw validationErr;
      }
      return {
        v: COMPACT_SCHEMA_VERSION,
        generatedAt: typeof payload.generatedAt === 'string' ? payload.generatedAt : '',
        files: payload.files as Record<string, string>,
      };
    },
  });

/**
 * Resolves a logical `/data/<logicalPath>` path to its content-hashed filename via
 * `manifest.json` when available, falling back cleanly to the unhashed path when
 * custom mock fetchers or manifest-free unit tests are running.
 * Schema/envelope validation errors on `/data/manifest.json` always throw loudly.
 */
export const resolveManifestDataUrl = async (
  logicalPath: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<string> => {
  const cleanLogical = normalizeLogicalPath(logicalPath);
  if (cachedManifest) {
    const mapped = cachedManifest.files[cleanLogical];
    return resolveDataUrl(`/data/${mapped ?? cleanLogical}`);
  }

  if (fetchImpl !== fetch) {
    return resolveDataUrl(`/data/${cleanLogical}`);
  }

  let manifest: DataManifest | null = null;
  try {
    manifest = await fetchDataManifest(fetchImpl, signal);
  } catch (err: unknown) {
    if (err instanceof Error && (err.name === 'AbortError' || validationErrors.has(err))) {
      throw err;
    }
    manifest = null;
  }

  const mapped = manifest?.files[cleanLogical];
  return resolveDataUrl(`/data/${mapped ?? cleanLogical}`);
};
