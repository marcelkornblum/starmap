import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DataSourceDefinition } from '../src/types/dataSources';
import { DATA_SOURCES_REGISTRY } from './sources.config';

export const CORE_ARCHIVE_ASSET_NAME = 'raw-catalogues-core.tar.gz';
export const CHECKSUMS_ASSET_NAME = 'raw-catalogues.sha256';
export const DEFAULT_SPLIT_CHUNK_BYTES = 1700 * 1024 * 1024;
const STREAM_CHUNK_BYTES = 4 * 1024 * 1024;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/i;
const MD5_HEX_PATTERN = /^[0-9a-f]{32}$/i;
const MAX_SPLIT_PARTS = 26 * 26;

export interface SplitRawSourceSpec {
  readonly sourceId: string;
  readonly assetPrefix: string;
}

export const SPLIT_RAW_SOURCE_SPECS: readonly SplitRawSourceSpec[] = [
  {
    sourceId: 'ism-edenhofer-2024-1kpc',
    assetPrefix: 'edenhofer-1kpc.fits.part-',
  },
  {
    sourceId: 'ism-edenhofer-2024-2kpc',
    assetPrefix: 'edenhofer-2kpc.fits.part-',
  },
];

export interface RawCatalogueAssetDigest {
  readonly asset: string;
  readonly sha256: string;
}

export interface RawCatalogueSplitFileManifest {
  readonly destPath: string;
  readonly expectedMd5: string;
  readonly expectedBytes: number;
  readonly parts: readonly RawCatalogueAssetDigest[];
}

export interface RawCataloguesManifest {
  readonly releaseTag: string;
  readonly coreArchive: RawCatalogueAssetDigest;
  readonly splitFiles: readonly RawCatalogueSplitFileManifest[];
}

export type ReleaseAssetDownloader = (
  releaseTag: string,
  assetName: string,
  destDir: string,
) => void | Promise<void>;

export interface PackageRawCataloguesOptions {
  readonly outDir: string;
  readonly releaseTag: string;
  readonly writeManifestPath?: string;
  readonly cwd?: string;
  readonly chunkSizeBytes?: number;
  readonly sources?: readonly DataSourceDefinition[];
  readonly splitSpecs?: readonly SplitRawSourceSpec[];
}

export interface RestoreRawCataloguesOptions {
  readonly manifestPath: string;
  readonly coreCacheDir: string;
  readonly cwd?: string;
  readonly tmpBaseDir?: string;
  readonly downloadAsset?: ReleaseAssetDownloader;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSafeAssetName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    !value.includes('/') &&
    !value.includes('\\') &&
    value !== '.' &&
    value !== '..'
  );
}

function isSafeRelativeDestPath(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0) {
    return false;
  }
  if (path.isAbsolute(value) || value.includes('\\')) {
    return false;
  }
  const segments = value.split('/');
  return segments.every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

function formatPartSuffix(partIndex: number): string {
  if (!Number.isInteger(partIndex) || partIndex < 0 || partIndex >= MAX_SPLIT_PARTS) {
    throw new RangeError(`Split part index out of bounds: ${partIndex}`);
  }
  const firstChar = String.fromCharCode(97 + Math.floor(partIndex / 26));
  const secondChar = String.fromCharCode(97 + (partIndex % 26));
  return `${firstChar}${secondChar}`;
}

async function computeFileDigests(filePath: string): Promise<{
  readonly size: number;
  readonly sha256: string;
  readonly md5: string;
}> {
  const sha256Hash = crypto.createHash('sha256');
  const md5Hash = crypto.createHash('md5');
  let size = 0;
  const stream = fs.createReadStream(filePath, { highWaterMark: STREAM_CHUNK_BYTES });
  for await (const chunk of stream) {
    const bufferChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bufferChunk.length;
    sha256Hash.update(bufferChunk);
    md5Hash.update(bufferChunk);
  }
  return {
    size,
    sha256: sha256Hash.digest('hex'),
    md5: md5Hash.digest('hex'),
  };
}

async function writeFullBuffer(
  handle: fs.promises.FileHandle,
  buffer: Buffer,
  length: number,
): Promise<void> {
  let offset = 0;
  while (offset < length) {
    const { bytesWritten } = await handle.write(buffer, offset, length - offset);
    if (bytesWritten <= 0) {
      throw new Error('Failed to write full buffer to output file');
    }
    offset += bytesWritten;
  }
}

function removeFileIfExists(filePath: string): void {
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
}

function downloadReleaseAssetWithGh(releaseTag: string, assetName: string, destDir: string): void {
  execFileSync(
    'gh',
    ['release', 'download', releaseTag, '--pattern', assetName, '--dir', destDir, '--clobber'],
    { stdio: 'inherit' },
  );
}

function validateAssetDigest(value: unknown, label: string): RawCatalogueAssetDigest {
  if (!isRecord(value)) {
    throw new Error(`Invalid raw catalogues manifest: ${label} must be an object`);
  }
  if (!isSafeAssetName(value.asset)) {
    throw new Error(`Invalid raw catalogues manifest: ${label}.asset must be a safe filename`);
  }
  if (typeof value.sha256 !== 'string' || !SHA256_HEX_PATTERN.test(value.sha256)) {
    throw new Error(`Invalid raw catalogues manifest: ${label}.sha256 must be a 64-character hex string`);
  }
  return {
    asset: value.asset,
    sha256: value.sha256.toLowerCase(),
  };
}

/**
 * Validates parsed JSON against the split raw-catalogue release manifest schema.
 */
export function parseRawCataloguesManifest(raw: unknown): RawCataloguesManifest {
  if (!isRecord(raw)) {
    throw new Error('Invalid raw catalogues manifest: root must be an object');
  }
  if (typeof raw.releaseTag !== 'string' || raw.releaseTag.trim().length === 0) {
    throw new Error('Invalid raw catalogues manifest: releaseTag must be a non-empty string');
  }
  const coreArchive = validateAssetDigest(raw.coreArchive, 'coreArchive');
  if (!Array.isArray(raw.splitFiles)) {
    throw new Error('Invalid raw catalogues manifest: splitFiles must be an array');
  }

  const splitFiles: RawCatalogueSplitFileManifest[] = raw.splitFiles.map((entry, fileIndex) => {
    const fileLabel = `splitFiles[${fileIndex}]`;
    if (!isRecord(entry)) {
      throw new Error(`Invalid raw catalogues manifest: ${fileLabel} must be an object`);
    }
    if (!isSafeRelativeDestPath(entry.destPath)) {
      throw new Error(`Invalid raw catalogues manifest: ${fileLabel}.destPath must be a safe relative path`);
    }
    if (typeof entry.expectedMd5 !== 'string' || !MD5_HEX_PATTERN.test(entry.expectedMd5)) {
      throw new Error(`Invalid raw catalogues manifest: ${fileLabel}.expectedMd5 must be a 32-character hex string`);
    }
    if (
      typeof entry.expectedBytes !== 'number' ||
      !Number.isInteger(entry.expectedBytes) ||
      entry.expectedBytes <= 0
    ) {
      throw new Error(`Invalid raw catalogues manifest: ${fileLabel}.expectedBytes must be a positive integer`);
    }
    if (!Array.isArray(entry.parts) || entry.parts.length === 0) {
      throw new Error(`Invalid raw catalogues manifest: ${fileLabel}.parts must be a non-empty array`);
    }
    const parts = entry.parts.map((part, partIndex) =>
      validateAssetDigest(part, `${fileLabel}.parts[${partIndex}]`),
    );
    return {
      destPath: entry.destPath,
      expectedMd5: entry.expectedMd5.toLowerCase(),
      expectedBytes: entry.expectedBytes,
      parts,
    };
  });

  return {
    releaseTag: raw.releaseTag.trim(),
    coreArchive,
    splitFiles,
  };
}

async function splitSourceFile(
  sourcePath: string,
  expectedMd5: string,
  assetPrefix: string,
  outDir: string,
  chunkSizeBytes: number,
): Promise<{
  readonly expectedBytes: number;
  readonly parts: readonly RawCatalogueAssetDigest[];
}> {
  const sourceHandle = await fs.promises.open(sourcePath, 'r');
  const md5Hash = crypto.createHash('md5');
  const readBuffer = Buffer.allocUnsafe(Math.min(STREAM_CHUNK_BYTES, chunkSizeBytes));
  const parts: RawCatalogueAssetDigest[] = [];
  let totalBytes = 0;
  let partIndex = 0;
  let partBytesWritten = 0;
  let partHandle: fs.promises.FileHandle | null = null;
  let partSha256Hash: crypto.Hash | null = null;
  let currentAssetName = '';

  const finishCurrentPart = async (): Promise<void> => {
    if (partHandle === null || partSha256Hash === null) {
      return;
    }
    await partHandle.close();
    partHandle = null;
    parts.push({
      asset: currentAssetName,
      sha256: partSha256Hash.digest('hex'),
    });
    partSha256Hash = null;
    partBytesWritten = 0;
  };

  try {
    while (true) {
      const remainingInPart = partHandle === null ? chunkSizeBytes : chunkSizeBytes - partBytesWritten;
      const toRead = Math.min(readBuffer.length, remainingInPart);
      const { bytesRead } = await sourceHandle.read(readBuffer, 0, toRead, null);
      if (bytesRead === 0) {
        break;
      }

      if (partHandle === null) {
        currentAssetName = `${assetPrefix}${formatPartSuffix(partIndex)}`;
        partIndex += 1;
        partHandle = await fs.promises.open(path.join(outDir, currentAssetName), 'w');
        partSha256Hash = crypto.createHash('sha256');
      }

      const slice = readBuffer.subarray(0, bytesRead);
      await writeFullBuffer(partHandle, readBuffer, bytesRead);
      partSha256Hash?.update(slice);
      md5Hash.update(slice);
      partBytesWritten += bytesRead;
      totalBytes += bytesRead;

      if (partBytesWritten >= chunkSizeBytes) {
        await finishCurrentPart();
      }
    }

    await finishCurrentPart();
  } catch (err: unknown) {
    if (partHandle !== null) {
      await partHandle.close();
    }
    throw err;
  } finally {
    await sourceHandle.close();
  }

  if (totalBytes === 0 || parts.length === 0) {
    throw new Error(`Split source file is empty: ${sourcePath}`);
  }

  const actualMd5 = md5Hash.digest('hex');
  if (actualMd5.toLowerCase() !== expectedMd5.toLowerCase()) {
    throw new Error(
      `Source MD5 mismatch for ${sourcePath}: expected ${expectedMd5}, got ${actualMd5}`,
    );
  }

  return { expectedBytes: totalBytes, parts };
}

/**
 * Packages the core raw-catalogue tarball and splits multi-gigabyte verbatim source files
 * into GitHub-Release-sized chunks with SHA-256 checksums and an optional manifest file.
 */
export async function packageRawCatalogues(
  options: PackageRawCataloguesOptions,
): Promise<RawCataloguesManifest> {
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const outDir = path.resolve(options.outDir);
  const chunkSizeBytes = options.chunkSizeBytes ?? DEFAULT_SPLIT_CHUNK_BYTES;
  const sources = options.sources ?? DATA_SOURCES_REGISTRY.sources;
  const splitSpecs = options.splitSpecs ?? SPLIT_RAW_SOURCE_SPECS;

  if (!Number.isInteger(chunkSizeBytes) || chunkSizeBytes <= 0) {
    throw new RangeError(`chunkSizeBytes must be a positive integer, got ${chunkSizeBytes}`);
  }
  if (options.releaseTag.trim().length === 0) {
    throw new Error('releaseTag must be a non-empty string');
  }

  fs.mkdirSync(outDir, { recursive: true });

  const splitSourceIds = new Set(splitSpecs.map((spec) => spec.sourceId));
  const corePathsSet = new Set<string>();
  const splitPathsSet = new Set<string>();

  for (const spec of splitSpecs) {
    const matched = sources.find((source) => source.id === spec.sourceId && source.enabled);
    if (!matched) {
      throw new Error(`Enabled split source not found in registry: ${spec.sourceId}`);
    }
    splitPathsSet.add(matched.localCachePath);
  }

  for (const source of sources) {
    if (!source.enabled || source.format === 'declarative-seed') {
      continue;
    }
    if (splitSourceIds.has(source.id) || splitPathsSet.has(source.localCachePath)) {
      continue;
    }
    if (!isSafeRelativeDestPath(source.localCachePath)) {
      throw new Error(`Registry localCachePath is not a safe relative path: ${source.localCachePath}`);
    }
    const absolutePath = path.resolve(cwd, source.localCachePath);
    if (!fs.existsSync(absolutePath) || fs.statSync(absolutePath).size === 0) {
      throw new Error(`Missing or empty core source file: ${source.localCachePath}`);
    }
    corePathsSet.add(source.localCachePath);
  }

  const corePaths = [...corePathsSet].sort((a, b) => a.localeCompare(b));
  if (corePaths.length === 0) {
    throw new Error('No core raw catalogue files selected for packaging');
  }

  const coreOutPath = path.join(outDir, CORE_ARCHIVE_ASSET_NAME);
  execFileSync('tar', ['-czf', coreOutPath, '--', ...corePaths], { cwd, stdio: 'inherit' });
  const coreDigest = await computeFileDigests(coreOutPath);
  const coreArchive: RawCatalogueAssetDigest = {
    asset: CORE_ARCHIVE_ASSET_NAME,
    sha256: coreDigest.sha256,
  };

  const splitFiles: RawCatalogueSplitFileManifest[] = [];
  for (const spec of splitSpecs) {
    const matched = sources.find((source) => source.id === spec.sourceId && source.enabled);
    if (!matched) {
      throw new Error(`Enabled split source not found in registry: ${spec.sourceId}`);
    }
    if (!matched.expectedMd5 || !MD5_HEX_PATTERN.test(matched.expectedMd5)) {
      throw new Error(`Split source lacks a valid expectedMd5 in registry: ${spec.sourceId}`);
    }
    if (!isSafeRelativeDestPath(matched.localCachePath)) {
      throw new Error(`Split source localCachePath is not a safe relative path: ${matched.localCachePath}`);
    }
    const sourcePath = path.resolve(cwd, matched.localCachePath);
    if (!fs.existsSync(sourcePath) || fs.statSync(sourcePath).size === 0) {
      throw new Error(`Missing or empty split source file: ${matched.localCachePath}`);
    }
    const splitResult = await splitSourceFile(
      sourcePath,
      matched.expectedMd5,
      spec.assetPrefix,
      outDir,
      chunkSizeBytes,
    );
    splitFiles.push({
      destPath: matched.localCachePath,
      expectedMd5: matched.expectedMd5.toLowerCase(),
      expectedBytes: splitResult.expectedBytes,
      parts: splitResult.parts,
    });
  }

  const manifest: RawCataloguesManifest = {
    releaseTag: options.releaseTag.trim(),
    coreArchive,
    splitFiles,
  };

  const allDigests: RawCatalogueAssetDigest[] = [
    coreArchive,
    ...splitFiles.flatMap((file) => file.parts),
  ].sort((a, b) => a.asset.localeCompare(b.asset));

  const checksumsContent = `${allDigests.map((entry) => `${entry.sha256}  ${entry.asset}`).join('\n')}\n`;
  fs.writeFileSync(path.join(outDir, CHECKSUMS_ASSET_NAME), checksumsContent, 'utf8');

  if (options.writeManifestPath) {
    const resolvedManifestPath = path.resolve(options.writeManifestPath);
    fs.mkdirSync(path.dirname(resolvedManifestPath), { recursive: true });
    fs.writeFileSync(resolvedManifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  }

  return manifest;
}

async function restoreCoreArchive(
  manifest: RawCataloguesManifest,
  coreCacheDir: string,
  cwd: string,
  downloadAsset: ReleaseAssetDownloader,
): Promise<void> {
  fs.mkdirSync(coreCacheDir, { recursive: true });
  const cachedCorePath = path.join(coreCacheDir, manifest.coreArchive.asset);

  let isValidCache = false;
  if (fs.existsSync(cachedCorePath)) {
    const existing = await computeFileDigests(cachedCorePath);
    isValidCache = existing.sha256.toLowerCase() === manifest.coreArchive.sha256.toLowerCase();
  }

  if (!isValidCache) {
    await downloadAsset(manifest.releaseTag, manifest.coreArchive.asset, coreCacheDir);
    if (!fs.existsSync(cachedCorePath)) {
      throw new Error(`Downloaded core archive missing at ${cachedCorePath}`);
    }
    const downloaded = await computeFileDigests(cachedCorePath);
    if (downloaded.sha256.toLowerCase() !== manifest.coreArchive.sha256.toLowerCase()) {
      removeFileIfExists(cachedCorePath);
      throw new Error(
        `SHA-256 mismatch for ${manifest.coreArchive.asset}: expected ${manifest.coreArchive.sha256}, got ${downloaded.sha256}`,
      );
    }
  }

  execFileSync('tar', ['-xzf', path.resolve(cachedCorePath)], { cwd, stdio: 'inherit' });
}

async function restoreSplitFile(
  releaseTag: string,
  file: RawCatalogueSplitFileManifest,
  cwd: string,
  partsTempDir: string,
  downloadAsset: ReleaseAssetDownloader,
): Promise<void> {
  const destPath = path.resolve(cwd, file.destPath);
  const relativeFromCwd = path.relative(cwd, destPath);
  if (relativeFromCwd.startsWith('..') || path.isAbsolute(relativeFromCwd)) {
    throw new Error(`Split file destination escapes workspace root: ${file.destPath}`);
  }

  if (fs.existsSync(destPath) && fs.statSync(destPath).size === file.expectedBytes) {
    const existing = await computeFileDigests(destPath);
    if (existing.md5.toLowerCase() === file.expectedMd5.toLowerCase()) {
      return;
    }
  }

  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const stagingPath = `${destPath}.part`;
  removeFileIfExists(stagingPath);

  const stagingHandle = await fs.promises.open(stagingPath, 'w');
  const wholeMd5Hash = crypto.createHash('md5');
  let totalBytes = 0;
  let succeeded = false;

  try {
    for (const part of file.parts) {
      await downloadAsset(releaseTag, part.asset, partsTempDir);
      const partPath = path.join(partsTempDir, part.asset);
      try {
        if (!fs.existsSync(partPath)) {
          throw new Error(`Downloaded split part missing at ${partPath}`);
        }
        const partSha256Hash = crypto.createHash('sha256');
        const stream = fs.createReadStream(partPath, { highWaterMark: STREAM_CHUNK_BYTES });
        for await (const chunk of stream) {
          const bufferChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          await writeFullBuffer(stagingHandle, bufferChunk, bufferChunk.length);
          partSha256Hash.update(bufferChunk);
          wholeMd5Hash.update(bufferChunk);
          totalBytes += bufferChunk.length;
        }
        const actualPartSha256 = partSha256Hash.digest('hex');
        if (actualPartSha256.toLowerCase() !== part.sha256.toLowerCase()) {
          throw new Error(
            `SHA-256 mismatch for ${part.asset}: expected ${part.sha256}, got ${actualPartSha256}`,
          );
        }
      } finally {
        removeFileIfExists(partPath);
      }
    }

    if (totalBytes !== file.expectedBytes) {
      throw new Error(
        `Byte-count mismatch for ${file.destPath}: expected ${file.expectedBytes}, got ${totalBytes}`,
      );
    }
    const actualMd5 = wholeMd5Hash.digest('hex');
    if (actualMd5.toLowerCase() !== file.expectedMd5.toLowerCase()) {
      throw new Error(
        `MD5 mismatch for ${file.destPath}: expected ${file.expectedMd5}, got ${actualMd5}`,
      );
    }
    succeeded = true;
  } finally {
    await stagingHandle.close();
    if (!succeeded) {
      removeFileIfExists(stagingPath);
    }
  }

  fs.renameSync(stagingPath, destPath);
}

/**
 * Restores and verifies the cached core raw-catalogue tarball and streams each split
 * source file into place one part at a time to bound peak temporary disk usage.
 */
export async function restoreRawCatalogues(
  options: RestoreRawCataloguesOptions,
): Promise<RawCataloguesManifest> {
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const coreCacheDir = path.resolve(options.coreCacheDir);
  const tmpBaseDir = path.resolve(options.tmpBaseDir ?? os.tmpdir());
  const downloadAsset = options.downloadAsset ?? downloadReleaseAssetWithGh;
  const manifestRaw: unknown = JSON.parse(fs.readFileSync(path.resolve(options.manifestPath), 'utf8'));
  const manifest = parseRawCataloguesManifest(manifestRaw);

  await restoreCoreArchive(manifest, coreCacheDir, cwd, downloadAsset);

  fs.mkdirSync(tmpBaseDir, { recursive: true });
  const partsTempDir = fs.mkdtempSync(path.join(tmpBaseDir, 'starmap-raw-parts-'));
  try {
    for (const file of manifest.splitFiles) {
      await restoreSplitFile(manifest.releaseTag, file, cwd, partsTempDir, downloadAsset);
    }
  } finally {
    fs.rmSync(partsTempDir, { recursive: true, force: true });
  }

  return manifest;
}

function getFlagValue(args: readonly string[], flagName: string): string | undefined {
  const prefix = `${flagName}=`;
  const match = args.find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length) : undefined;
}

/**
 * CLI entry point supporting `package` and `restore` subcommands for raw-catalogue releases.
 */
export async function runRawCataloguesReleaseCli(argv = process.argv.slice(2)): Promise<void> {
  const subcommand = argv[0];
  const rest = argv.slice(1);

  if (subcommand === 'package') {
    const outDir = getFlagValue(rest, '--out-dir');
    const releaseTag = getFlagValue(rest, '--release-tag');
    const writeManifestPath = getFlagValue(rest, '--write-manifest');
    if (!outDir || !releaseTag) {
      throw new Error(
        'Usage: raw-catalogues-release.ts package --out-dir=<dir> --release-tag=<tag> [--write-manifest=<path>]',
      );
    }
    const manifest = await packageRawCatalogues({
      outDir,
      releaseTag,
      ...(writeManifestPath ? { writeManifestPath } : {}),
    });
    console.log(
      `Packaged ${manifest.releaseTag}: core=${manifest.coreArchive.asset}, splitFiles=${manifest.splitFiles.length}`,
    );
    return;
  }

  if (subcommand === 'restore') {
    const manifestPath = getFlagValue(rest, '--manifest');
    const coreCacheDir = getFlagValue(rest, '--core-cache-dir');
    if (!manifestPath || !coreCacheDir) {
      throw new Error(
        'Usage: raw-catalogues-release.ts restore --manifest=<path> --core-cache-dir=<dir>',
      );
    }
    const manifest = await restoreRawCatalogues({ manifestPath, coreCacheDir });
    console.log(
      `Restored ${manifest.releaseTag}: core=${manifest.coreArchive.asset}, splitFiles=${manifest.splitFiles.length}`,
    );
    return;
  }

  throw new Error('Usage: raw-catalogues-release.ts <package|restore> [flags]');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  runRawCataloguesReleaseCli().catch((err: unknown) => {
    console.error('Raw catalogues release command failed:', err);
    process.exit(1);
  });
}
