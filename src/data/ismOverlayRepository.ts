import { isIsmStructuresOverlay, type IsmStructuresOverlay } from '../types/ismOverlay';
import { resolveManifestDataUrl } from './dataManifestRepository';

const ISM_STRUCTURES_OVERLAY_PATH = 'overlays/ism-structures.json';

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

const parseIsmOverlayResponse = async (
  response: Response,
  signal: AbortSignal,
): Promise<IsmStructuresOverlay> => {
  const payload: unknown = await response.json();
  if (signal.aborted) throw createAbortError(signal);
  if (!isIsmStructuresOverlay(payload)) {
    throw new Error('Invalid ISM structures overlay payload');
  }
  return payload;
};

const ismOverlaySlot: ResourceSlot<IsmStructuresOverlay> = {
  logicalPath: ISM_STRUCTURES_OVERLAY_PATH,
  value: null,
  inFlight: null,
  parseResponse: parseIsmOverlayResponse,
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

/** Fetches, validates, and caches the neighbourhood-scale ISM structures overlay. */
export const loadIsmStructuresOverlay = (
  options?: { readonly signal?: AbortSignal; readonly fetchImpl?: typeof fetch },
): Promise<IsmStructuresOverlay> =>
  loadSlot(ismOverlaySlot, options?.signal, options?.fetchImpl);

/** Synchronously retrieves the cached ISM structures overlay, or `null` if not yet loaded. */
export const getCachedIsmStructuresOverlay = (): IsmStructuresOverlay | null => ismOverlaySlot.value;

let cacheRevision = 0;
const cacheResetListeners = new Set<() => void>();

/** Returns the monotonic cache revision, incremented whenever the cache is cleared. */
export const getIsmOverlayCacheRevision = (): number => cacheRevision;

/** Subscribes to cache-clear resets so mounted consumers can reload cleanly. */
export const subscribeIsmOverlayCacheReset = (listener: () => void): (() => void) => {
  cacheResetListeners.add(listener);
  return () => {
    cacheResetListeners.delete(listener);
  };
};

/** Resets the cached ISM structures overlay and aborts any active in-flight request. */
export const clearIsmOverlayRepositoryCache = (): void => {
  ismOverlaySlot.inFlight?.controller.abort();
  ismOverlaySlot.inFlight = null;
  ismOverlaySlot.value = null;
  cacheRevision += 1;
  for (const listener of cacheResetListeners) {
    listener();
  }
};
