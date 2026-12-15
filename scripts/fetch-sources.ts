import fs from 'node:fs';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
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

export interface DownloadFileOptions {
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  fetchImpl?: typeof fetch;
}

export interface FetchSummary {
  sourceId: string;
  name: string;
  status: 'cached' | 'downloaded' | 'initialized' | 'skipped' | 'error';
  localPath: string;
  bytes: number;
  message?: string;
}

export interface FetchAllOptions extends DownloadFileOptions {
  refreshEpoch?: boolean;
  epochFilePath?: string;
  includeLargeVolumetric?: boolean;
  sourceIds?: string[];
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

const HEADER_PEEK_BYTES = 512;

function assertValidPayload(buffer: Buffer, url: string, destPath: string): void {
  const prefix = buffer.subarray(0, HEADER_PEEK_BYTES).toString('utf8').trimStart().slice(0, 64);
  if (prefix.startsWith('version https://git-lfs.github.com/spec/')) {
    throw new Error(`Git LFS pointer returned instead of binary payload for ${url}`);
  }
  if (!/\.html?$/i.test(destPath)) {
    const lowerPrefix = prefix.toLowerCase();
    if (lowerPrefix.startsWith('<!doctype html') || lowerPrefix.startsWith('<html')) {
      throw new Error(`Unexpected HTML response returned for ${url}`);
    }
  }
}

function flushHeaderBuffer(
  chunks: Buffer[],
  url: string,
  destPath: string,
  callback: (error?: Error | null, data?: Buffer) => void,
): void {
  const combined = Buffer.concat(chunks);
  chunks.length = 0;
  try {
    assertValidPayload(combined.subarray(0, HEADER_PEEK_BYTES), url, destPath);
    callback(null, combined);
  } catch (err: unknown) {
    callback(err instanceof Error ? err : new Error(String(err)));
  }
}

function createHeaderPeekTransform(url: string, destPath: string): Transform {
  const chunks: Buffer[] = [];
  let bufferedBytes = 0;
  let headerChecked = false;

  return new Transform({
    transform(chunk: Buffer | Uint8Array | string, _encoding, callback) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (headerChecked) {
        callback(null, buf);
        return;
      }

      chunks.push(buf);
      bufferedBytes += buf.length;
      if (bufferedBytes < HEADER_PEEK_BYTES) {
        callback();
        return;
      }

      headerChecked = true;
      flushHeaderBuffer(chunks, url, destPath, callback);
    },
    flush(callback) {
      if (headerChecked || chunks.length === 0) {
        callback();
        return;
      }
      headerChecked = true;
      flushHeaderBuffer(chunks, url, destPath, callback);
    },
  });
}

function readFileHeader(filePath: string, maxBytes = HEADER_PEEK_BYTES): Buffer {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(maxBytes);
    const bytesRead = fs.readSync(fd, buf, 0, maxBytes, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    fs.closeSync(fd);
  }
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
    causeDetail = String((cause as { code?: unknown }).code);
  } else {
    causeDetail = String(cause);
  }
  return `${err.message} (${causeDetail})`;
}

/**
 * Downloads a remote file to a local destination with timeout, payload validation,
 * transparent gzip decompression, and exponential backoff retry.
 */
export async function downloadFile(
  url: string,
  destPath: string,
  options?: DownloadFileOptions,
): Promise<number> {
  const timeoutMs = options?.timeoutMs ?? 60_000;
  const maxRetries = options?.maxRetries ?? 3;
  const retryDelayMs = options?.retryDelayMs ?? 500;
  const fetchFn = options?.fetchImpl ?? fetch;

  let lastError: Error | null = null;
  const partPath = `${destPath}.part`;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const signal = AbortSignal.timeout(timeoutMs);
      const response = await fetchFn(url, {
        signal,
        headers: {
          'User-Agent': 'StarmapDataPipeline/2.0 (https://github.com/marcel/starmap)',
        },
      });

      if (!response.ok) {
        throw new Error(
          `HTTP fetch failed [${response.status} ${response.statusText}] for ${url}`,
        );
      }

      const dir = path.dirname(destPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      const sourceStream = response.body
        ? Readable.fromWeb(response.body as unknown as NodeReadableStream<Uint8Array>)
        : Readable.from(Buffer.from(await response.arrayBuffer()));

      const remotePathname = new URL(url).pathname.toLowerCase();
      const needsGunzip =
        remotePathname.endsWith('.gz') && !destPath.toLowerCase().endsWith('.gz');

      const headerPeek = createHeaderPeekTransform(url, destPath);
      const writeStream = fs.createWriteStream(partPath);

      if (needsGunzip) {
        await pipeline(sourceStream, headerPeek, zlib.createGunzip(), writeStream, { signal });
      } else {
        await pipeline(sourceStream, headerPeek, writeStream, { signal });
      }

      if (needsGunzip) {
        assertValidPayload(readFileHeader(partPath), url, destPath);
      }

      const { size } = fs.statSync(partPath);
      fs.renameSync(partPath, destPath);
      return size;
    } catch (err: unknown) {
      if (fs.existsSync(partPath)) {
        fs.unlinkSync(partPath);
      }
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < maxRetries) {
        const delay = retryDelayMs * (2 ** attempt);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  throw lastError ?? new Error(`Failed to download ${url}`);
}

/**
 * Downloads a source's remoteUrl, falling back to fallbackUrl if the primary download fails.
 */
export async function downloadSourceWithFallback(
  source: Pick<DataSourceDefinition, 'remoteUrl' | 'fallbackUrl' | 'timeoutMs'>,
  destPath: string,
  options?: DownloadFileOptions,
): Promise<number> {
  if (!source.remoteUrl) {
    throw new Error('Source has no remoteUrl configured');
  }
  const mergedOptions: DownloadFileOptions = {
    ...options,
    timeoutMs: source.timeoutMs ?? options?.timeoutMs,
  };
  try {
    return await downloadFile(source.remoteUrl, destPath, mergedOptions);
  } catch (primaryErr: unknown) {
    if (!source.fallbackUrl) {
      throw primaryErr;
    }
    try {
      return await downloadFile(source.fallbackUrl, destPath, mergedOptions);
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

  for (const source of DATA_SOURCES_REGISTRY.sources) {
    if (!source.enabled) {
      continue;
    }

    const hasSourceFilter = Boolean(options?.sourceIds && options.sourceIds.length > 0);
    const explicitlyRequested = Boolean(options?.sourceIds?.includes(source.id));
    if (hasSourceFilter && !explicitlyRequested) {
      continue;
    }

    if (
      source.optionalLargeVolumetric &&
      !options?.includeLargeVolumetric &&
      !explicitlyRequested
    ) {
      const skipMessage =
        `Skipping optional large volumetric source ${source.name} (${source.id}, ` +
        `${source.sizeEstimate ?? 'large'}); pass --include-large-volumetric or --source=${source.id} to fetch.`;
      console.log(skipMessage);
      summaries.push({
        sourceId: source.id,
        name: source.name,
        status: 'skipped',
        localPath: path.resolve(source.localCachePath),
        bytes: 0,
        message: skipMessage,
      });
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
      const stats = fs.statSync(resolvedLocal);
      if (stats.size > 0) {
        summaries.push({
          sourceId: source.id,
          name: source.name,
          status: 'cached',
          localPath: resolvedLocal,
          bytes: stats.size,
          message: 'Local cache valid, skipping download.',
        });
        continue;
      }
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
    }
  }

  return summaries;
}

const isDirectExecution =
  process.argv[1]?.endsWith('fetch-sources.ts') ||
  process.argv[1]?.endsWith('fetch-sources');

function parseCliSourceIds(argv: readonly string[]): string[] {
  const ids: string[] = [];
  for (const arg of argv) {
    if (arg.startsWith('--source=')) {
      const raw = arg.slice('--source='.length);
      for (const part of raw.split(',')) {
        const trimmed = part.trim();
        if (trimmed.length > 0) {
          ids.push(trimmed);
        }
      }
    }
  }
  return ids;
}

if (isDirectExecution) {
  const force = process.argv.includes('--force');
  const refreshEpoch = process.argv.includes('--refresh-epoch');
  const includeLargeVolumetric = process.argv.includes('--include-large-volumetric');
  const sourceIds = parseCliSourceIds(process.argv);
  console.log(
    `Starting Data Source Acquisition (force=${force}, refreshEpoch=${refreshEpoch}, ` +
      `includeLargeVolumetric=${includeLargeVolumetric}, sourceIds=${sourceIds.join(',') || 'all'})...`,
  );
  const startTime = Date.now();

  fetchAllDataSources(force, {
    refreshEpoch,
    includeLargeVolumetric,
    sourceIds: sourceIds.length > 0 ? sourceIds : undefined,
  })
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
