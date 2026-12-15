import {
  GALAXY_CAMERA_PRESET_KEYS,
  isGalaxyConfidenceTier,
  isGalaxyDataRegime,
  isGalaxyRegionKind,
  type DecodedGalaxyField,
  type GalaxyCameraPreset,
  type GalaxyCameraPresetKey,
  type GalaxyFrameMeta,
  type GalaxyRegionHull,
  type GalaxyRegionRecord,
  type GalaxyRegionsCatalog,
} from '../types/galaxyField';
import { assertSchemaVersion } from '../utils/compactDataCodec';
import { decodeGalaxyField } from '../utils/galaxyFieldCodec';
import { resolveManifestDataUrl } from './dataManifestRepository';

const GALAXY_DISC_FIELD_PATH = 'galaxy/disc-density.bin';
const GALAXY_LOCAL_CAVITY_FIELD_PATH = 'galaxy/local-cavity-density.bin';
const GALAXY_REGIONS_CATALOG_PATH = 'galaxy/regions.json';
const GALAXY_CATALOG_SCHEMA_VERSION = 1;

interface InFlightEntry<T> {
  readonly controller: AbortController;
  activeCallers: number;
  readonly promise: Promise<T>;
}

interface ResourceSlot<T> {
  readonly logicalPath: string;
  value: T | null;
  inFlight: InFlightEntry<T> | null;
  readonly parseResponse: (response: Response, signal: AbortSignal) => Promise<T>;
}

const createAbortError = (signal?: AbortSignal): unknown =>
  signal?.reason !== undefined
    ? signal.reason
    : new DOMException('The operation was aborted.', 'AbortError');

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const catalogError = (detail: string): Error =>
  new Error(`Invalid galaxy regions catalogue: ${detail}`);

const expectRecord = (value: unknown, label: string): Record<string, unknown> => {
  if (!isRecord(value)) throw catalogError(`expected object for "${label}"`);
  return value;
};

const expectString = (value: unknown, label: string, nonEmpty = false): string => {
  if (typeof value !== 'string' || (nonEmpty && value.length === 0)) {
    throw catalogError(`expected ${nonEmpty ? 'non-empty ' : ''}string for "${label}"`);
  }
  return value;
};

const expectNumber = (
  value: unknown,
  label: string,
  constraint: 'finite' | 'nonNegative' | 'positive' = 'finite',
): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw catalogError(`expected finite number for "${label}"`);
  }
  if (constraint === 'positive' && value <= 0) {
    throw catalogError(`expected positive number for "${label}"`);
  }
  if (constraint === 'nonNegative' && value < 0) {
    throw catalogError(`expected non-negative number for "${label}"`);
  }
  return value;
};

const expectTuple3 = (
  value: unknown,
  label: string,
  constraint: 'finite' | 'positive' = 'finite',
): readonly [number, number, number] => {
  if (!Array.isArray(value) || value.length !== 3) {
    throw catalogError(`expected 3-tuple for "${label}"`);
  }
  return [
    expectNumber(value[0], `${label}[0]`, constraint),
    expectNumber(value[1], `${label}[1]`, constraint),
    expectNumber(value[2], `${label}[2]`, constraint),
  ];
};

function validateFrameMeta(raw: unknown): GalaxyFrameMeta {
  const rec = expectRecord(raw, 'frameMeta');
  return {
    originId: expectString(rec.originId, 'frameMeta.originId', true),
    galacticCenterKpc: expectTuple3(rec.galacticCenterKpc, 'frameMeta.galacticCenterKpc'),
    discOuterCutoffKpc: expectNumber(rec.discOuterCutoffKpc, 'frameMeta.discOuterCutoffKpc', 'positive'),
  };
}

function validateCameraPreset(raw: unknown, key: GalaxyCameraPresetKey): GalaxyCameraPreset {
  const rec = expectRecord(raw, `presets.${key}`);
  if (rec.id !== key) {
    throw catalogError(`expected presets.${key}.id to equal "${key}"`);
  }
  return {
    id: key,
    label: expectString(rec.label, `presets.${key}.label`),
    targetKpc: expectTuple3(rec.targetKpc, `presets.${key}.targetKpc`),
    distanceKpc: expectNumber(rec.distanceKpc, `presets.${key}.distanceKpc`, 'positive'),
    azimuthDeg: expectNumber(rec.azimuthDeg, `presets.${key}.azimuthDeg`),
    elevationDeg: expectNumber(rec.elevationDeg, `presets.${key}.elevationDeg`),
  };
}

function validateRegionHull(raw: unknown, label: string): GalaxyRegionHull {
  const rec = expectRecord(raw, label);
  if (typeof rec.renderHull !== 'boolean') {
    throw catalogError(`expected boolean for "${label}.renderHull"`);
  }
  return {
    id: expectString(rec.id, `${label}.id`),
    positionKpc: expectTuple3(rec.positionKpc, `${label}.positionKpc`),
    semiAxesKpc: expectTuple3(rec.semiAxesKpc, `${label}.semiAxesKpc`, 'positive'),
    yawDeg: expectNumber(rec.yawDeg, `${label}.yawDeg`),
    renderHull: rec.renderHull,
  };
}

function validateRegionRecord(raw: unknown, index: number): GalaxyRegionRecord {
  const p = `regions[${index}]`;
  const rec = expectRecord(raw, p);
  const { kind, confidence, regime } = rec;
  if (!isGalaxyRegionKind(kind)) throw catalogError(`invalid "${p}.kind"`);
  if (!isGalaxyConfidenceTier(confidence)) throw catalogError(`invalid "${p}.confidence"`);
  if (!isGalaxyDataRegime(regime)) throw catalogError(`invalid "${p}.regime"`);

  let hulls: readonly GalaxyRegionHull[] | undefined;
  if (rec.hulls !== undefined) {
    if (!Array.isArray(rec.hulls)) throw catalogError(`expected array for "${p}.hulls"`);
    hulls = rec.hulls.map((hull, i) => validateRegionHull(hull, `${p}.hulls[${i}]`));
  }
  const diveTargetRoute =
    rec.diveTargetRoute !== undefined ? expectString(rec.diveTargetRoute, `${p}.diveTargetRoute`) : undefined;

  return {
    id: expectString(rec.id, `${p}.id`),
    slug: expectString(rec.slug, `${p}.slug`),
    name: expectString(rec.name, `${p}.name`),
    kind,
    positionKpc: expectTuple3(rec.positionKpc, `${p}.positionKpc`),
    galactocentricRadiusKpc: expectNumber(rec.galactocentricRadiusKpc, `${p}.galactocentricRadiusKpc`, 'nonNegative'),
    heliocentricDistanceKpc: expectNumber(rec.heliocentricDistanceKpc, `${p}.heliocentricDistanceKpc`, 'nonNegative'),
    ...(hulls !== undefined ? { hulls } : {}),
    confidence,
    regime,
    provenance: expectString(rec.provenance, `${p}.provenance`),
    summary: expectString(rec.summary, `${p}.summary`),
    ...(diveTargetRoute !== undefined ? { diveTargetRoute } : {}),
  };
}

function validateGalaxyRegionsCatalog(payload: unknown): GalaxyRegionsCatalog {
  const rec = expectRecord(payload, 'payload');
  assertSchemaVersion(rec, GALAXY_CATALOG_SCHEMA_VERSION, 'galaxy regions catalogue');
  const frameMeta = validateFrameMeta(rec.frameMeta);
  const rawPresets = expectRecord(rec.presets, 'presets');
  for (const key of GALAXY_CAMERA_PRESET_KEYS) {
    if (!isRecord(rawPresets[key])) throw catalogError(`missing "${key}" camera preset`);
  }
  const presets: Readonly<Record<GalaxyCameraPresetKey, GalaxyCameraPreset>> = {
    landing: validateCameraPreset(rawPresets.landing, 'landing'),
    solarQuadrant: validateCameraPreset(rawPresets.solarQuadrant, 'solarQuadrant'),
  };
  if (!Array.isArray(rec.regions)) throw catalogError('missing "regions" array');
  return {
    v: GALAXY_CATALOG_SCHEMA_VERSION,
    frameMeta,
    presets,
    regions: rec.regions.map((region, index) => validateRegionRecord(region, index)),
  };
}

const parseBinaryFieldResponse = async (
  response: Response,
  signal: AbortSignal,
): Promise<DecodedGalaxyField> => {
  const buffer = await response.arrayBuffer();
  if (signal.aborted) throw createAbortError(signal);
  return decodeGalaxyField(buffer);
};

const parseRegionsCatalogResponse = async (
  response: Response,
  signal: AbortSignal,
): Promise<GalaxyRegionsCatalog> => {
  const payload: unknown = await response.json();
  if (signal.aborted) throw createAbortError(signal);
  return validateGalaxyRegionsCatalog(payload);
};

const discFieldSlot: ResourceSlot<DecodedGalaxyField> = {
  logicalPath: GALAXY_DISC_FIELD_PATH,
  value: null,
  inFlight: null,
  parseResponse: parseBinaryFieldResponse,
};

const localCavityFieldSlot: ResourceSlot<DecodedGalaxyField> = {
  logicalPath: GALAXY_LOCAL_CAVITY_FIELD_PATH,
  value: null,
  inFlight: null,
  parseResponse: parseBinaryFieldResponse,
};

const regionsCatalogSlot: ResourceSlot<GalaxyRegionsCatalog> = {
  logicalPath: GALAXY_REGIONS_CATALOG_PATH,
  value: null,
  inFlight: null,
  parseResponse: parseRegionsCatalogResponse,
};

function startSlotRequest<T>(slot: ResourceSlot<T>, fetchImpl: typeof fetch): InFlightEntry<T> {
  const controller = new AbortController();
  const promise = (async (): Promise<T> => {
    try {
      const url = await resolveManifestDataUrl(slot.logicalPath, fetchImpl, controller.signal);
      if (controller.signal.aborted) throw createAbortError(controller.signal);
      const response = await fetchImpl(url, { signal: controller.signal });
      if (controller.signal.aborted) throw createAbortError(controller.signal);
      if (!response.ok) {
        throw new Error(`Failed to load "${slot.logicalPath}": ${response.status} ${response.statusText}`);
      }
      const decoded = await slot.parseResponse(response, controller.signal);
      if (slot.inFlight?.controller === controller) slot.value = decoded;
      return decoded;
    } finally {
      if (slot.inFlight?.controller === controller) slot.inFlight = null;
    }
  })();
  // Prevent unhandled rejection warnings if all callers abort before the fetch settles.
  void promise.catch(() => undefined);
  const entry: InFlightEntry<T> = { controller, activeCallers: 0, promise };
  slot.inFlight = entry;
  return entry;
}

function awaitEntryWithAbort<T>(
  slot: ResourceSlot<T>,
  entry: InFlightEntry<T>,
  signal?: AbortSignal,
): Promise<T> {
  entry.activeCallers += 1;
  if (!signal) {
    return entry.promise.finally(() => {
      entry.activeCallers -= 1;
    });
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const finish = (): boolean => {
      if (settled) return false;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      entry.activeCallers -= 1;
      return true;
    };
    const onAbort = () => {
      if (!finish()) return;
      if (entry.activeCallers === 0) {
        if (slot.inFlight === entry) slot.inFlight = null;
        entry.controller.abort();
      }
      reject(createAbortError(signal));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    entry.promise.then(
      (value) => { if (finish()) resolve(value); },
      (err: unknown) => { if (finish()) reject(err); },
    );
  });
}

function loadSlot<T>(
  slot: ResourceSlot<T>,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  if (signal?.aborted) return Promise.reject(createAbortError(signal));
  if (slot.value !== null) return Promise.resolve(slot.value);
  const entry = slot.inFlight ?? startSlotRequest(slot, fetchImpl);
  return awaitEntryWithAbort(slot, entry, signal);
}

/** Fetches, decodes, and caches the Milky Way galactic disc volumetric field. */
export const loadGalaxyDiscField = (
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<DecodedGalaxyField> => loadSlot(discFieldSlot, signal, fetchImpl);

/** Fetches, decodes, and caches the local cavity volumetric field. */
export const loadGalaxyLocalCavityField = (
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<DecodedGalaxyField> => loadSlot(localCavityFieldSlot, signal, fetchImpl);

/** Fetches, validates, and caches the galaxy regions catalogue. */
export const loadGalaxyRegionsCatalog = (
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<GalaxyRegionsCatalog> => loadSlot(regionsCatalogSlot, signal, fetchImpl);

/** Synchronously retrieves the cached galactic disc field, or `null` if not yet loaded. */
export const getCachedGalaxyDiscField = (): DecodedGalaxyField | null => discFieldSlot.value;

/** Synchronously retrieves the cached local cavity field, or `null` if not yet loaded. */
export const getCachedGalaxyLocalCavityField = (): DecodedGalaxyField | null => localCavityFieldSlot.value;

/** Synchronously retrieves the cached galaxy regions catalogue, or `null` if not yet loaded. */
export const getCachedGalaxyRegionsCatalog = (): GalaxyRegionsCatalog | null => regionsCatalogSlot.value;

const clearSlot = <T>(slot: ResourceSlot<T>): void => {
  slot.inFlight?.controller.abort();
  slot.inFlight = null;
  slot.value = null;
};

/** Resets all cached galaxy fields, catalogues, and aborts active in-flight requests. */
export const clearGalaxyRepositoryCache = (): void => {
  clearSlot(discFieldSlot);
  clearSlot(localCavityFieldSlot);
  clearSlot(regionsCatalogSlot);
};
