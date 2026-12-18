import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';
import type { DataSourceDefinition } from '../src/types/dataSources';
import { DATA_SOURCES_REGISTRY } from './sources.config';
import { writeBuildEpochIso } from './pipeline/seedCatalogs';

export {
  OFFICIAL_IAU_STAR_NAMES,
  RECONS_10PC_SUPPLEMENT,
  IAU_NAME_EXOWORLDS,
  AAVSO_VARIABLE_CATALOG,
  FULL_GALACTIC_STRUCTURES,
  FULL_SOLAR_SYSTEM_BODIES,
  CIRCUMSTELLAR_DISKS_CATALOG,
} from './pipeline/seedCatalogs';

const DEFAULT_TIMEOUT_MS = 60_000;
const LARGE_PAYLOAD_TIMEOUT_MS = 1_800_000;
const LARGE_PAYLOAD_THRESHOLD_BYTES = 100 * 1024 * 1024;
const CACHE_HASH_CHUNK_BYTES = 64 * 1024;
const PAYLOAD_INSPECT_BYTES = 1024;

export interface DownloadFileOptions {
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  fetchImpl?: typeof fetch;
  expectedMd5?: string;
  expectedSha256?: string;
  minBytes?: number;
}

export interface FetchSummary {
  sourceId: string;
  name: string;
  status: 'cached' | 'downloaded' | 'initialized' | 'error';
  localPath: string;
  bytes: number;
  message?: string;
}

export interface FetchAllOptions extends DownloadFileOptions {
  refreshEpoch?: boolean;
  epochFilePath?: string;
  sources?: readonly DataSourceDefinition[];
}

export interface CachedFileVerification {
  valid: boolean;
  bytes: number;
  reason?: string;
}

function resolveSeedPathForSource(sourceId: string): string {
  if (sourceId.includes('galactic')) {
    return path.resolve('data/seed/galactic-structures.json');
  }
  if (sourceId.includes('solar-system')) {
    return path.resolve('data/seed/solar-system-bodies.json');
  }
  if (sourceId === 'stellar-iau-wgsn') {
    return path.resolve('data/seed/iau-star-names.json');
  }
  if (sourceId === 'stellar-recons-10pc') {
    return path.resolve('data/seed/recons-10pc.json');
  }
  if (sourceId === 'stellar-simbad-identifiers') {
    return path.resolve('data/seed/system-aliases.json');
  }
  if (sourceId === 'exoplanet-iau-name-exoworlds') {
    return path.resolve('data/seed/name-exoworlds.json');
  }
  if (sourceId === 'stellar-aavso-vsx') {
    return path.resolve('data/seed/aavso-variables.json');
  }
  return path.resolve(`data/seed/${sourceId}.json`);
}

class NonRetryableFetchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NonRetryableFetchError';
  }
}

function assertValidPayload(buffer: Buffer, url: string, destPath: string): void {
  const fullPrefix = buffer.subarray(0, PAYLOAD_INSPECT_BYTES).toString('utf8');
  const trimmedPrefix = fullPrefix.trimStart();
  if (trimmedPrefix.startsWith('version https://git-lfs.github.com/spec/')) {
    throw new NonRetryableFetchError(`Git LFS pointer returned instead of binary payload for ${url}`);
  }
  if (!/\.html?$/i.test(destPath)) {
    const lowerPrefix = trimmedPrefix.slice(0, 64).toLowerCase();
    if (lowerPrefix.startsWith('<!doctype html') || lowerPrefix.startsWith('<html')) {
      throw new NonRetryableFetchError(`Unexpected HTML response returned for ${url}`);
    }
  }
  if (/#INFO[\t ]+Error=/i.test(fullPrefix)) {
    throw new NonRetryableFetchError(`VizieR error response returned for ${url}`);
  }
  if (
    /<INFO\b[^>]*name=["']QUERY_STATUS["'][^>]*value=["']ERROR["']/i.test(fullPrefix) ||
    /<INFO\b[^>]*value=["']ERROR["'][^>]*name=["']QUERY_STATUS["']/i.test(fullPrefix)
  ) {
    throw new NonRetryableFetchError(`TAP/VOTable error response returned for ${url}`);
  }
}

function createChunkRecorder(onChunk: (chunk: Buffer) => void): Transform {
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      onChunk(chunk);
      callback(null, chunk);
    },
  });
}

function webStreamToNodeReadable(body: ReadableStream<Uint8Array>): Readable {
  const reader = body.getReader();
  return new Readable({
    async read() {
      try {
        const { done, value } = await reader.read();
        if (done) {
          this.push(null);
        } else {
          this.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
        }
      } catch (err: unknown) {
        this.destroy(err instanceof Error ? err : new Error(String(err)));
      }
    },
    destroy(err, callback) {
      void reader.cancel(err).then(
        () => callback(err),
        () => callback(err),
      );
    },
  });
}

function createStreamInspector(
  url: string,
  destPath: string,
  onChunk?: (chunk: Buffer) => void,
): Transform {
  const chunks: Buffer[] = [];
  let captured = 0;
  let validatedFullWindow = false;

  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      try {
        if (captured < PAYLOAD_INSPECT_BYTES) {
          const remaining = PAYLOAD_INSPECT_BYTES - captured;
          const slice = chunk.subarray(0, remaining);
          chunks.push(slice);
          captured += slice.length;
          assertValidPayload(Buffer.concat(chunks, captured), url, destPath);
          if (captured >= PAYLOAD_INSPECT_BYTES) {
            validatedFullWindow = true;
          }
        }
        if (onChunk) {
          onChunk(chunk);
        }
        callback(null, chunk);
      } catch (err: unknown) {
        callback(err instanceof Error ? err : new Error(String(err)));
      }
    },
    flush(callback) {
      try {
        if (!validatedFullWindow && captured > 0) {
          assertValidPayload(Buffer.concat(chunks, captured), url, destPath);
        }
        callback();
      } catch (err: unknown) {
        callback(err instanceof Error ? err : new Error(String(err)));
      }
    },
  });
}

function removeFileIfExists(filePath: string): void {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    return;
  }
}

/**
 * Resolves the effective HTTP timeout for a source based on caller overrides,
 * explicit per-source timeouts, and payload sizes exceeding 100 MiB.
 */
export function resolveSourceTimeoutMs(
  source: Pick<DataSourceDefinition, 'timeoutMs' | 'minBytes'>,
  overrideTimeoutMs?: number,
): number {
  if (overrideTimeoutMs !== undefined) {
    return overrideTimeoutMs;
  }
  if (source.timeoutMs !== undefined) {
    return source.timeoutMs;
  }
  if ((source.minBytes ?? 0) > LARGE_PAYLOAD_THRESHOLD_BYTES) {
    return LARGE_PAYLOAD_TIMEOUT_MS;
  }
  return DEFAULT_TIMEOUT_MS;
}

/**
 * Verifies a cached raw file's byte floor and optional MD5/SHA-256 digests
 * via bounded 64 KiB streaming reads safe for multi-gigabyte FITS cubes.
 */
export async function verifyCachedFile(
  filePath: string,
  source: Pick<DataSourceDefinition, 'minBytes' | 'expectedMd5' | 'expectedSha256'>,
): Promise<CachedFileVerification> {
  const stats = fs.statSync(filePath);
  const minBytes = source.minBytes ?? 1;
  if (stats.size < minBytes) {
    return {
      valid: false,
      bytes: stats.size,
      reason: `Cached file size ${stats.size} bytes is below minimum ${minBytes} bytes`,
    };
  }

  const fd = fs.openSync(filePath, 'r');
  let prefixBuf: Buffer;
  try {
    const sampleSize = Math.min(PAYLOAD_INSPECT_BYTES, stats.size);
    const sampleBuf = Buffer.allocUnsafe(sampleSize);
    const bytesRead = sampleSize > 0 ? fs.readSync(fd, sampleBuf, 0, sampleSize, 0) : 0;
    prefixBuf = sampleBuf.subarray(0, bytesRead);
  } finally {
    fs.closeSync(fd);
  }

  try {
    const lowerPath = filePath.toLowerCase();
    const isGzipFile =
      lowerPath.endsWith('.gz') &&
      !lowerPath.endsWith('.tar.gz') &&
      prefixBuf.length >= 2 &&
      prefixBuf[0] === 0x1f &&
      prefixBuf[1] === 0x8b;
    const inspectBuf = isGzipFile
      ? zlib.unzipSync(prefixBuf, { finishFlush: zlib.constants.Z_SYNC_FLUSH })
      : prefixBuf;
    assertValidPayload(inspectBuf, filePath, filePath);
  } catch (err: unknown) {
    return {
      valid: false,
      bytes: stats.size,
      reason: err instanceof Error ? err.message : String(err),
    };
  }

  if (!source.expectedMd5 && !source.expectedSha256) {
    return { valid: true, bytes: stats.size };
  }

  const md5Hash = source.expectedMd5 ? crypto.createHash('md5') : null;
  const sha256Hash = source.expectedSha256 ? crypto.createHash('sha256') : null;

  const stream = fs.createReadStream(filePath, { highWaterMark: CACHE_HASH_CHUNK_BYTES });
  for await (const chunk of stream) {
    if (md5Hash) {
      md5Hash.update(chunk);
    }
    if (sha256Hash) {
      sha256Hash.update(chunk);
    }
  }

  if (md5Hash && source.expectedMd5) {
    const actualMd5 = md5Hash.digest('hex');
    if (actualMd5.toLowerCase() !== source.expectedMd5.toLowerCase()) {
      return {
        valid: false,
        bytes: stats.size,
        reason: `Cached MD5 mismatch (expected ${source.expectedMd5}, got ${actualMd5})`,
      };
    }
  }

  if (sha256Hash && source.expectedSha256) {
    const actualSha256 = sha256Hash.digest('hex');
    if (actualSha256.toLowerCase() !== source.expectedSha256.toLowerCase()) {
      return {
        valid: false,
        bytes: stats.size,
        reason: `Cached SHA-256 mismatch (expected ${source.expectedSha256}, got ${actualSha256})`,
      };
    }
  }

  return { valid: true, bytes: stats.size };
}

/**
 * Formats a fetch failure, appending nested Error cause code or message when present.
 */
export function formatFetchError(err: unknown): string {
  if (!(err instanceof Error)) {
    return String(err);
  }
  if (err.cause === undefined) {
    return err.message;
  }
  const cause = err.cause;
  let causeDetail: string;
  if (cause instanceof Error) {
    const causeCode =
      'code' in cause && typeof cause.code === 'string' && cause.code.length > 0
        ? cause.code
        : undefined;
    if (causeCode && cause.message) {
      causeDetail = cause.message.includes(causeCode)
        ? cause.message
        : `${causeCode}: ${cause.message}`;
    } else {
      causeDetail = cause.message || causeCode || String(cause);
    }
  } else if (typeof cause === 'object' && cause !== null && 'code' in cause) {
    causeDetail = String(Reflect.get(cause, 'code'));
  } else {
    causeDetail = String(cause);
  }
  return `${err.message} (${causeDetail})`;
}

/**
 * Streams a remote file into a `.part` temporary file with payload inspection,
 * transparent gzip decompression when appropriate, incremental digest verification,
 * atomic rename on success, and exponential backoff retry.
 */
export async function downloadFile(
  url: string,
  destPath: string,
  options?: DownloadFileOptions,
): Promise<number> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = options?.maxRetries ?? 3;
  const retryDelayMs = options?.retryDelayMs ?? 500;
  const fetchFn = options?.fetchImpl ?? fetch;

  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const partPath = `${destPath}.part`;
    try {
      const response = await fetchFn(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          'User-Agent': 'StarmapDataPipeline/2.0 (https://github.com/marcel/starmap)',
        },
      });

      if (!response.ok) {
        const isNonRetryableStatus =
          response.status >= 400 &&
          response.status < 500 &&
          response.status !== 408 &&
          response.status !== 429;
        const message = `HTTP fetch failed [${response.status} ${response.statusText}] for ${url}`;
        throw isNonRetryableStatus ? new NonRetryableFetchError(message) : new Error(message);
      }

      const dir = path.dirname(destPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      const remotePathname = new URL(url).pathname.toLowerCase();
      const lowerDestPath = destPath.toLowerCase();
      const shouldGunzip =
        remotePathname.endsWith('.gz') && !lowerDestPath.endsWith('.gz');
      const shouldGzip =
        !remotePathname.endsWith('.gz') && lowerDestPath.endsWith('.gz');

      const md5Hash = options?.expectedMd5 ? crypto.createHash('md5') : null;
      const sha256Hash = options?.expectedSha256 ? crypto.createHash('sha256') : null;
      let rawByteCount = 0;
      let byteCount = 0;

      const recordWrittenChunk = (chunk: Buffer) => {
        byteCount += chunk.length;
        if (md5Hash) {
          md5Hash.update(chunk);
        }
        if (sha256Hash) {
          sha256Hash.update(chunk);
        }
      };

      const sourceStream = response.body
        ? webStreamToNodeReadable(response.body)
        : Readable.from([]);
      const writeStream = fs.createWriteStream(partPath);

      if (shouldGunzip) {
        await pipeline(
          sourceStream,
          createStreamInspector(url, destPath),
          zlib.createGunzip(),
          createStreamInspector(url, destPath, recordWrittenChunk),
          writeStream,
        );
      } else if (shouldGzip) {
        await pipeline(
          sourceStream,
          createStreamInspector(url, destPath, (chunk) => {
            rawByteCount += chunk.length;
          }),
          zlib.createGzip(),
          createChunkRecorder(recordWrittenChunk),
          writeStream,
        );
      } else {
        await pipeline(
          sourceStream,
          createStreamInspector(url, destPath, recordWrittenChunk),
          writeStream,
        );
      }

      const effectiveMinBytes = options?.minBytes ?? 1;
      if ((shouldGzip && rawByteCount === 0) || byteCount < effectiveMinBytes) {
        const reportedBytes = shouldGzip && rawByteCount === 0 ? 0 : byteCount;
        throw new NonRetryableFetchError(
          `Downloaded payload too small for ${url}: ${reportedBytes} bytes < minBytes ${effectiveMinBytes}`,
        );
      }

      if (md5Hash && options?.expectedMd5) {
        const actualMd5 = md5Hash.digest('hex');
        if (actualMd5.toLowerCase() !== options.expectedMd5.toLowerCase()) {
          throw new NonRetryableFetchError(
            `MD5 checksum mismatch for ${url}: expected ${options.expectedMd5}, got ${actualMd5}`,
          );
        }
      }

      if (sha256Hash && options?.expectedSha256) {
        const actualSha256 = sha256Hash.digest('hex');
        if (actualSha256.toLowerCase() !== options.expectedSha256.toLowerCase()) {
          throw new NonRetryableFetchError(
            `SHA-256 checksum mismatch for ${url}: expected ${options.expectedSha256}, got ${actualSha256}`,
          );
        }
      }

      fs.renameSync(partPath, destPath);
      return byteCount;
    } catch (err: unknown) {
      if (err instanceof NonRetryableFetchError) {
        throw err;
      }
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < maxRetries) {
        const delay = retryDelayMs * (2 ** attempt);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    } finally {
      removeFileIfExists(partPath);
    }
  }

  throw lastError ?? new Error(`Failed to download ${url}`);
}

/**
 * Downloads a source's remoteUrl, falling back to fallbackUrl if the primary download fails.
 */
export async function downloadSourceWithFallback(
  source: Pick<
    DataSourceDefinition,
    'remoteUrl' | 'fallbackUrl' | 'expectedMd5' | 'expectedSha256' | 'minBytes' | 'timeoutMs'
  >,
  destPath: string,
  options?: DownloadFileOptions,
): Promise<number> {
  if (!source.remoteUrl) {
    throw new Error('Source has no remoteUrl configured');
  }
  const effectiveOptions: DownloadFileOptions = {
    ...options,
    expectedMd5: options?.expectedMd5 ?? source.expectedMd5,
    expectedSha256: options?.expectedSha256 ?? source.expectedSha256,
    minBytes: options?.minBytes ?? source.minBytes,
    timeoutMs: resolveSourceTimeoutMs(source, options?.timeoutMs),
  };

  try {
    return await downloadFile(source.remoteUrl, destPath, effectiveOptions);
  } catch (primaryErr: unknown) {
    if (!source.fallbackUrl) {
      throw primaryErr;
    }
    try {
      return await downloadFile(source.fallbackUrl, destPath, effectiveOptions);
    } catch (fallbackErr: unknown) {
      throw new Error(
        `Primary (${formatFetchError(primaryErr)}); Fallback (${formatFetchError(fallbackErr)})`,
      );
    }
  }
}

/**
 * Checks whether any fetch summary encountered an error.
 */
export function hasFetchFailures(summaries: readonly FetchSummary[]): boolean {
  return summaries.some((s) => s.status === 'error');
}

/**
 * Executes automated acquisition across all declarative sources.
 */
export async function fetchAllDataSources(
  force = false,
  options?: FetchAllOptions,
): Promise<FetchSummary[]> {
  if (options?.refreshEpoch) {
    writeBuildEpochIso(new Date().toISOString(), options.epochFilePath);
  }

  const summaries: FetchSummary[] = [];
  const registrySources = options?.sources ?? DATA_SOURCES_REGISTRY.sources;

  for (const source of registrySources) {
    if (!source.enabled) {
      continue;
    }

    if (source.format === 'declarative-seed') {
      const seedPath = resolveSeedPathForSource(source.id);
      if (fs.existsSync(seedPath)) {
        const stats = fs.statSync(seedPath);
        if (stats.size > 0) {
          summaries.push({
            sourceId: source.id,
            name: source.name,
            status: force ? 'initialized' : 'cached',
            localPath: seedPath,
            bytes: stats.size,
            message: 'Verified declarative seed dataset.',
          });
          continue;
        }
      }

      summaries.push({
        sourceId: source.id,
        name: source.name,
        status: 'error',
        localPath: seedPath,
        bytes: 0,
        message: `Declarative seed missing or empty: ${seedPath}`,
      });
      continue;
    }

    const resolvedLocal = path.resolve(source.localCachePath);
    const exists = fs.existsSync(resolvedLocal);

    if (exists && !force) {
      const cacheCheck = await verifyCachedFile(resolvedLocal, source);
      if (cacheCheck.valid) {
        summaries.push({
          sourceId: source.id,
          name: source.name,
          status: 'cached',
          localPath: resolvedLocal,
          bytes: cacheCheck.bytes,
          message: 'Local cache valid, skipping download.',
        });
        continue;
      }
      console.warn(
        `Cache invalid for ${source.id} (${cacheCheck.reason ?? 'verification failed'}); re-downloading...`,
      );
    }

    if (source.remoteUrl) {
      try {
        console.log(`Fetching ${source.name} from ${source.remoteUrl}...`);
        const bytes = await downloadSourceWithFallback(source, resolvedLocal, options);

        summaries.push({
          sourceId: source.id,
          name: source.name,
          status: 'downloaded',
          localPath: resolvedLocal,
          bytes,
          message: `Successfully downloaded ${(bytes / 1024 / 1024).toFixed(2)} MB.`,
        });
      } catch (err: unknown) {
        summaries.push({
          sourceId: source.id,
          name: source.name,
          status: 'error',
          localPath: resolvedLocal,
          bytes: 0,
          message: formatFetchError(err),
        });
      }
    } else {
      summaries.push({
        sourceId: source.id,
        name: source.name,
        status: 'error',
        localPath: resolvedLocal,
        bytes: 0,
        message: 'Source has no remoteUrl configured',
      });
    }
  }

  return summaries;
}

const isDirectExecution =
  process.argv[1]?.endsWith('fetch-sources.ts') ||
  process.argv[1]?.endsWith('fetch-sources');

if (isDirectExecution) {
  const force = process.argv.includes('--force');
  const refreshEpoch = process.argv.includes('--refresh-epoch');
  console.log(`Starting Data Source Acquisition (force=${force}, refreshEpoch=${refreshEpoch})...`);
  const startTime = Date.now();

  fetchAllDataSources(force, { refreshEpoch })
    .then((results) => {
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
      console.log(`\nAcquisition completed in ${elapsed}s:`);
      for (const res of results) {
        const mb = (res.bytes / 1024 / 1024).toFixed(2);
        console.log(`  [${res.status.toUpperCase()}] ${res.name} (${mb} MB) -> ${res.localPath}`);
      }
      if (hasFetchFailures(results)) {
        const failures = results.filter((s) => s.status === 'error');
        console.error(`\nFailed to acquire ${failures.length} data source(s):`);
        for (const f of failures) {
          console.error(`  - ${f.name} (${f.sourceId}): ${f.message}`);
        }
        process.exit(1);
      }
    })
    .catch((err) => {
      console.error('Acquisition failed:', err);
      process.exit(1);
    });
}
