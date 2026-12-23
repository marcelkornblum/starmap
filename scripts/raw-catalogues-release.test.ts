import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DataSourceDefinition } from '../src/types/dataSources';
import {
  CHECKSUMS_ASSET_NAME,
  CORE_ARCHIVE_ASSET_NAME,
  packageRawCatalogues,
  parseRawCataloguesManifest,
  restoreRawCatalogues,
  type RawCataloguesManifest,
} from './raw-catalogues-release';

function createTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function md5Hex(content: Buffer): string {
  return crypto.createHash('md5').update(content).digest('hex');
}

function sha256Hex(content: Buffer): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function makeSource(overrides: Partial<DataSourceDefinition> & Pick<DataSourceDefinition, 'id' | 'localCachePath'>): DataSourceDefinition {
  return {
    name: overrides.id,
    layer: 'galactic-structures',
    authority: 'Test Authority',
    description: 'Test source',
    citation: 'Test citation',
    license: 'MIT',
    format: 'tsv',
    status: 'integrated',
    enabled: true,
    sizeEstimate: '1 KB',
    updateFrequency: 'Static',
    contributions: [],
    targetArtifacts: [],
    ...overrides,
  };
}

describe('raw-catalogues-release', () => {
  const tempDirs: string[] = [];

  const registerTempDir = (prefix: string): string => {
    const dir = createTempDir(prefix);
    tempDirs.push(dir);
    return dir;
  };

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    vi.restoreAllMocks();
  });

  function createFixtureWorkspace() {
    const workspaceDir = registerTempDir('starmap-raw-ws-');
    const outDir = registerTempDir('starmap-raw-out-');
    const manifestPath = path.join(outDir, 'manifest.json');
    const coreContent = Buffer.from('star-id,ra,dec\n1,0,0\n', 'utf8');
    const bigContent = Buffer.from('0123456789abcdefghijklmnopqrstuvwxyz!', 'utf8');

    fs.mkdirSync(path.join(workspaceDir, 'data/raw'), { recursive: true });
    fs.writeFileSync(path.join(workspaceDir, 'data/hygdata_v3.csv'), coreContent);
    fs.writeFileSync(path.join(workspaceDir, 'data/raw/huge.fits'), bigContent);

    const sources: DataSourceDefinition[] = [
      makeSource({ id: 'core-csv', localCachePath: 'data/hygdata_v3.csv', format: 'csv' }),
      makeSource({ id: 'seed-ignored', localCachePath: 'data/seed/ignored.json', format: 'declarative-seed' }),
      makeSource({ id: 'disabled-ignored', localCachePath: 'data/raw/disabled.txt', enabled: false }),
      makeSource({
        id: 'split-huge',
        localCachePath: 'data/raw/huge.fits',
        format: 'fits',
        expectedMd5: md5Hex(bigContent),
      }),
    ];

    const splitSpecs = [{ sourceId: 'split-huge', assetPrefix: 'huge.fits.part-' }];

    return { workspaceDir, outDir, manifestPath, coreContent, bigContent, sources, splitSpecs };
  }

  it('packages core tarball, splits multi-part files, writes checksums and manifest, and restores cleanly', async () => {
    const fixture = createFixtureWorkspace();
    const manifest = await packageRawCatalogues({
      cwd: fixture.workspaceDir,
      outDir: fixture.outDir,
      releaseTag: 'data-sources-v2',
      writeManifestPath: fixture.manifestPath,
      chunkSizeBytes: 12,
      sources: fixture.sources,
      splitSpecs: fixture.splitSpecs,
    });

    expect(manifest.releaseTag).toBe('data-sources-v2');
    expect(manifest.coreArchive.asset).toBe(CORE_ARCHIVE_ASSET_NAME);
    expect(manifest.splitFiles).toHaveLength(1);
    expect(manifest.splitFiles[0]?.parts.map((part) => part.asset)).toEqual([
      'huge.fits.part-aa',
      'huge.fits.part-ab',
      'huge.fits.part-ac',
      'huge.fits.part-ad',
    ]);
    expect(manifest.splitFiles[0]?.expectedBytes).toBe(fixture.bigContent.length);
    expect(manifest.splitFiles[0]?.expectedMd5).toBe(md5Hex(fixture.bigContent));

    const checksumsText = fs.readFileSync(path.join(fixture.outDir, CHECKSUMS_ASSET_NAME), 'utf8');
    expect(checksumsText).toContain(`${manifest.coreArchive.sha256}  ${CORE_ARCHIVE_ASSET_NAME}`);
    expect(checksumsText).toContain(`${sha256Hex(fixture.bigContent.subarray(0, 12))}  huge.fits.part-aa`);

    const restoreWorkspace = registerTempDir('starmap-raw-restore-');
    const coreCacheDir = registerTempDir('starmap-raw-cache-');
    const tmpBaseDir = registerTempDir('starmap-raw-tmp-');
    const downloadAsset = vi.fn((_tag: string, assetName: string, destDir: string) => {
      fs.copyFileSync(path.join(fixture.outDir, assetName), path.join(destDir, assetName));
    });

    await restoreRawCatalogues({
      manifestPath: fixture.manifestPath,
      coreCacheDir,
      cwd: restoreWorkspace,
      tmpBaseDir,
      downloadAsset,
    });

    expect(fs.readFileSync(path.join(restoreWorkspace, 'data/hygdata_v3.csv'))).toEqual(fixture.coreContent);
    expect(fs.readFileSync(path.join(restoreWorkspace, 'data/raw/huge.fits'))).toEqual(fixture.bigContent);
    expect(downloadAsset).toHaveBeenCalledTimes(5);
    expect(fs.readdirSync(tmpBaseDir)).toEqual([]);
  });

  it('skips downloading core archive on cache hit and skips split file when already verified', async () => {
    const fixture = createFixtureWorkspace();
    const manifest = await packageRawCatalogues({
      cwd: fixture.workspaceDir,
      outDir: fixture.outDir,
      releaseTag: 'data-sources-v2',
      writeManifestPath: fixture.manifestPath,
      chunkSizeBytes: 15,
      sources: fixture.sources,
      splitSpecs: fixture.splitSpecs,
    });

    const coreCacheDir = registerTempDir('starmap-raw-cache-hit-');
    const tmpBaseDir = registerTempDir('starmap-raw-tmp-hit-');
    fs.copyFileSync(
      path.join(fixture.outDir, manifest.coreArchive.asset),
      path.join(coreCacheDir, manifest.coreArchive.asset),
    );

    const downloadAsset = vi.fn();
    await restoreRawCatalogues({
      manifestPath: fixture.manifestPath,
      coreCacheDir,
      cwd: fixture.workspaceDir,
      tmpBaseDir,
      downloadAsset,
    });

    expect(downloadAsset).not.toHaveBeenCalled();
    expect(fs.readdirSync(tmpBaseDir)).toEqual([]);
  });

  it('fails closed when packaging a split source with a mismatched MD5', async () => {
    const fixture = createFixtureWorkspace();
    const badSources = fixture.sources.map((source) =>
      source.id === 'split-huge' ? { ...source, expectedMd5: '0'.repeat(32) } : source,
    );

    await expect(
      packageRawCatalogues({
        cwd: fixture.workspaceDir,
        outDir: fixture.outDir,
        releaseTag: 'data-sources-v2',
        chunkSizeBytes: 12,
        sources: badSources,
        splitSpecs: fixture.splitSpecs,
      }),
    ).rejects.toThrow(/MD5 mismatch/);
  });

  it('rejects corrupt core archive download, removes corrupt file, and rejects bad split part SHA-256', async () => {
    const fixture = createFixtureWorkspace();
    await packageRawCatalogues({
      cwd: fixture.workspaceDir,
      outDir: fixture.outDir,
      releaseTag: 'data-sources-v2',
      writeManifestPath: fixture.manifestPath,
      chunkSizeBytes: 20,
      sources: fixture.sources,
      splitSpecs: fixture.splitSpecs,
    });

    const coreCacheDir = registerTempDir('starmap-raw-bad-core-');
    const restoreWorkspace = registerTempDir('starmap-raw-bad-ws-');
    const tmpBaseDir = registerTempDir('starmap-raw-bad-tmp-');

    await expect(
      restoreRawCatalogues({
        manifestPath: fixture.manifestPath,
        coreCacheDir,
        cwd: restoreWorkspace,
        tmpBaseDir,
        downloadAsset: (_tag, assetName, destDir) => {
          fs.writeFileSync(path.join(destDir, assetName), 'corrupted');
        },
      }),
    ).rejects.toThrow(/SHA-256 mismatch/);
    expect(fs.existsSync(path.join(coreCacheDir, CORE_ARCHIVE_ASSET_NAME))).toBe(false);

    await expect(
      restoreRawCatalogues({
        manifestPath: fixture.manifestPath,
        coreCacheDir,
        cwd: restoreWorkspace,
        tmpBaseDir,
        downloadAsset: (_tag, assetName, destDir) => {
          if (assetName === CORE_ARCHIVE_ASSET_NAME) {
            fs.copyFileSync(path.join(fixture.outDir, assetName), path.join(destDir, assetName));
            return;
          }
          fs.writeFileSync(path.join(destDir, assetName), 'bad-part-data');
        },
      }),
    ).rejects.toThrow(/SHA-256 mismatch/);
    expect(fs.existsSync(path.join(restoreWorkspace, 'data/raw/huge.fits'))).toBe(false);
    expect(fs.existsSync(path.join(restoreWorkspace, 'data/raw/huge.fits.part'))).toBe(false);
    expect(fs.readdirSync(tmpBaseDir)).toEqual([]);
  });

  it('rejects byte-count and whole-file MD5 mismatches and cleans up staging file', async () => {
    const fixture = createFixtureWorkspace();
    const manifest = await packageRawCatalogues({
      cwd: fixture.workspaceDir,
      outDir: fixture.outDir,
      releaseTag: 'data-sources-v2',
      writeManifestPath: fixture.manifestPath,
      chunkSizeBytes: 20,
      sources: fixture.sources,
      splitSpecs: fixture.splitSpecs,
    });

    const downloadAsset = (_tag: string, assetName: string, destDir: string) => {
      fs.copyFileSync(path.join(fixture.outDir, assetName), path.join(destDir, assetName));
    };

    const badByteManifest: RawCataloguesManifest = {
      ...manifest,
      splitFiles: manifest.splitFiles.map((file) => ({
        ...file,
        expectedBytes: file.expectedBytes + 1,
      })),
    };
    const badBytePath = path.join(fixture.outDir, 'bad-bytes.json');
    fs.writeFileSync(badBytePath, JSON.stringify(badByteManifest));

    const restoreWorkspace = registerTempDir('starmap-raw-mismatch-ws-');
    const coreCacheDir = registerTempDir('starmap-raw-mismatch-cache-');
    const tmpBaseDir = registerTempDir('starmap-raw-mismatch-tmp-');

    await expect(
      restoreRawCatalogues({
        manifestPath: badBytePath,
        coreCacheDir,
        cwd: restoreWorkspace,
        tmpBaseDir,
        downloadAsset,
      }),
    ).rejects.toThrow(/Byte-count mismatch/);
    expect(fs.existsSync(path.join(restoreWorkspace, 'data/raw/huge.fits.part'))).toBe(false);

    const badMd5Manifest: RawCataloguesManifest = {
      ...manifest,
      splitFiles: manifest.splitFiles.map((file) => ({
        ...file,
        expectedMd5: 'f'.repeat(32),
      })),
    };
    const badMd5Path = path.join(fixture.outDir, 'bad-md5.json');
    fs.writeFileSync(badMd5Path, JSON.stringify(badMd5Manifest));

    await expect(
      restoreRawCatalogues({
        manifestPath: badMd5Path,
        coreCacheDir,
        cwd: restoreWorkspace,
        tmpBaseDir,
        downloadAsset,
      }),
    ).rejects.toThrow(/MD5 mismatch/);
    expect(fs.existsSync(path.join(restoreWorkspace, 'data/raw/huge.fits.part'))).toBe(false);
    expect(fs.readdirSync(tmpBaseDir)).toEqual([]);
  });

  it('rejects unsafe paths in manifest validation', () => {
    expect(() =>
      parseRawCataloguesManifest({
        releaseTag: 'data-sources-v2',
        coreArchive: { asset: '../escape.tar.gz', sha256: 'a'.repeat(64) },
        splitFiles: [],
      }),
    ).toThrow(/safe filename/);

    expect(() =>
      parseRawCataloguesManifest({
        releaseTag: 'data-sources-v2',
        coreArchive: { asset: CORE_ARCHIVE_ASSET_NAME, sha256: 'a'.repeat(64) },
        splitFiles: [
          {
            destPath: '../outside.fits',
            expectedMd5: 'b'.repeat(32),
            expectedBytes: 10,
            parts: [{ asset: 'part-aa', sha256: 'c'.repeat(64) }],
          },
        ],
      }),
    ).toThrow(/safe relative path/);
  });
});
