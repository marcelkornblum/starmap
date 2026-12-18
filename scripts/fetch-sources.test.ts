import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { DATA_SOURCES_REGISTRY } from './sources.config';
import {
  downloadFile,
  downloadSourceWithFallback,
  fetchAllDataSources,
  formatFetchError,
  hasFetchFailures,
  resolveSourceTimeoutMs,
  verifyCachedFile,
  type FetchSummary,
} from './fetch-sources';

describe('fetch-sources', () => {
  const tempDestFile = path.resolve('/tmp', `starmap-test-fetch-${Date.now()}.txt`);
  const tempCsvFile = path.resolve('/tmp', `starmap-test-fetch-${Date.now()}.csv`);
  const tempGzFile = path.resolve('/tmp', `starmap-test-fetch-${Date.now()}.dat.gz`);
  const tempTarGzFile = path.resolve('/tmp', `starmap-test-fetch-${Date.now()}.tar.gz`);
  const tempEpochPath = path.resolve('/tmp', `starmap-test-epoch-${Date.now()}.json`);
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const file of [
      tempDestFile,
      `${tempDestFile}.part`,
      tempCsvFile,
      `${tempCsvFile}.part`,
      tempGzFile,
      `${tempGzFile}.part`,
      tempTarGzFile,
      `${tempTarGzFile}.part`,
      tempEpochPath,
    ]) {
      if (fs.existsSync(file)) {
        fs.unlinkSync(file);
      }
    }
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    vi.restoreAllMocks();
  });

  describe('hasFetchFailures', () => {
    it('returns true when any summary has status error', () => {
      const summaries: FetchSummary[] = [
        { sourceId: 'src-1', name: 'Source 1', status: 'cached', localPath: '/path1', bytes: 100 },
        { sourceId: 'src-2', name: 'Source 2', status: 'error', localPath: '/path2', bytes: 0, message: 'timeout' },
      ];
      expect(hasFetchFailures(summaries)).toBe(true);
    });

    it('returns false when no summaries have status error', () => {
      const summaries: FetchSummary[] = [
        { sourceId: 'src-1', name: 'Source 1', status: 'cached', localPath: '/path1', bytes: 100 },
        { sourceId: 'src-2', name: 'Source 2', status: 'downloaded', localPath: '/path2', bytes: 500 },
      ];
      expect(hasFetchFailures(summaries)).toBe(false);
    });
  });

  describe('downloadFile hardening', () => {
    it('retries failed requests with exponential backoff and succeeds on recovery', async () => {
      let callCount = 0;
      const mockFetch: typeof fetch = vi.fn(async () => {
        callCount++;
        if (callCount < 2) {
          throw new Error('Transient network glitch');
        }
        return new Response('recovered content', { status: 200 });
      });

      const bytes = await downloadFile('https://example.com/data.txt', tempDestFile, {
        fetchImpl: mockFetch,
        maxRetries: 2,
        retryDelayMs: 10,
        timeoutMs: 1000,
      });

      expect(callCount).toBe(2);
      expect(bytes).toBe(Buffer.byteLength('recovered content'));
      expect(fs.readFileSync(tempDestFile, 'utf8')).toBe('recovered content');
    });

    it('enforces request timeout when fetch hangs or signal aborts', async () => {
      const mockFetch: typeof fetch = vi.fn(async (_url, init) => {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new Error('The operation was aborted due to timeout'));
          });
        });
      });

      await expect(
        downloadFile('https://example.com/hang.txt', tempDestFile, {
          fetchImpl: mockFetch,
          maxRetries: 0,
          timeoutMs: 50,
        }),
      ).rejects.toThrow(/aborted|timeout/i);
    });

    it('throws error after exhausting all retries', async () => {
      let callCount = 0;
      const mockFetch: typeof fetch = vi.fn(async () => {
        callCount++;
        return new Response('Internal Server Error', { status: 500, statusText: 'Server Error' });
      });

      await expect(
        downloadFile('https://example.com/fail.txt', tempDestFile, {
          fetchImpl: mockFetch,
          maxRetries: 2,
          retryDelayMs: 10,
          timeoutMs: 1000,
        }),
      ).rejects.toThrow(/HTTP fetch failed \[500 Server Error\]/);

      expect(callCount).toBe(3);
    });

    it('transparently gunzips remote .csv.gz responses when destination path does not end with .gz', async () => {
      const csvPayload = 'id,hip\n0,Sol\n';
      const compressed = zlib.gzipSync(csvPayload);
      const mockFetch: typeof fetch = vi.fn(async () => new Response(compressed, { status: 200 }));

      const bytes = await downloadFile('https://example.com/catalog/hygdata_v3.csv.gz?download=1', tempCsvFile, {
        fetchImpl: mockFetch,
        maxRetries: 0,
      });

      expect(bytes).toBe(Buffer.byteLength(csvPayload));
      expect(fs.readFileSync(tempCsvFile, 'utf8')).toBe(csvPayload);
    });

    it('preserves compressed bytes when both remote URL and destination path end with .gz', async () => {
      const rawPayload = '00123456 Sol\n';
      const compressed = zlib.gzipSync(rawPayload);
      const mockFetch: typeof fetch = vi.fn(async () => new Response(compressed, { status: 200 }));

      const bytes = await downloadFile('https://example.com/catalog/gaia_dr3_gcns.dat.gz', tempGzFile, {
        fetchImpl: mockFetch,
        maxRetries: 0,
      });

      expect(bytes).toBe(compressed.length);
      expect(fs.readFileSync(tempGzFile)).toEqual(compressed);
    });

    it('rejects Git LFS pointer payloads instead of writing pointer metadata', async () => {
      const lfsPointer = 'version https://git-lfs.github.com/spec/v1\noid sha256:abc123\nsize 1024\n';
      const mockFetch: typeof fetch = vi.fn(async () => new Response(lfsPointer, { status: 200 }));

      await expect(
        downloadFile('https://example.com/data/hyg.csv.gz', tempCsvFile, {
          fetchImpl: mockFetch,
          maxRetries: 0,
        }),
      ).rejects.toThrow(/Git LFS pointer/);
      expect(fs.existsSync(tempCsvFile)).toBe(false);
    });

    it('rejects unexpected HTML responses for non-HTML targets', async () => {
      const htmlBody = '  \n<!DOCTYPE html><html><body>Not found</body></html>';
      const mockFetch: typeof fetch = vi.fn(async () => new Response(htmlBody, { status: 200 }));

      await expect(
        downloadFile('https://example.com/data/catalog.csv', tempCsvFile, {
          fetchImpl: mockFetch,
          maxRetries: 0,
        }),
      ).rejects.toThrow(/Unexpected HTML response/);
      expect(fs.existsSync(tempCsvFile)).toBe(false);
    });

    it('streams response body through .part without calling arrayBuffer and cleans up .part on rename', async () => {
      const chunks = [Buffer.from('chunk-one-'), Buffer.from('chunk-two-'), Buffer.from('chunk-three')];
      const expectedText = 'chunk-one-chunk-two-chunk-three';
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of chunks) {
            controller.enqueue(chunk);
          }
          controller.close();
        },
      });
      const response = new Response(stream, { status: 200 });
      const arrayBufferSpy = vi.spyOn(response, 'arrayBuffer');
      const mockFetch: typeof fetch = vi.fn(async () => response);

      const bytes = await downloadFile('https://example.com/stream.txt', tempDestFile, {
        fetchImpl: mockFetch,
        maxRetries: 0,
      });

      expect(arrayBufferSpy).not.toHaveBeenCalled();
      expect(bytes).toBe(Buffer.byteLength(expectedText));
      expect(fs.readFileSync(tempDestFile, 'utf8')).toBe(expectedText);
      expect(fs.existsSync(`${tempDestFile}.part`)).toBe(false);
    });

    it('preserves compressed archive bytes for .tar.gz destinations', async () => {
      const compressed = zlib.gzipSync('tar-archive-payload');
      const mockFetch: typeof fetch = vi.fn(async () => new Response(compressed, { status: 200 }));

      const bytes = await downloadFile('https://example.com/src/0709.4480.tar.gz', tempTarGzFile, {
        fetchImpl: mockFetch,
        maxRetries: 0,
      });

      expect(bytes).toBe(compressed.length);
      expect(fs.readFileSync(tempTarGzFile)).toEqual(compressed);
    });

    it('verifies expectedMd5 during streaming and deletes .part on mismatch', async () => {
      const payload = Buffer.from('fits-header-and-binary-content');
      const correctMd5 = crypto.createHash('md5').update(payload).digest('hex');
      const mockFetch: typeof fetch = vi.fn(async () => new Response(payload, { status: 200 }));

      const bytes = await downloadFile('https://example.com/valid.fits', tempDestFile, {
        fetchImpl: mockFetch,
        maxRetries: 0,
        expectedMd5: correctMd5,
      });
      expect(bytes).toBe(payload.length);
      expect(fs.existsSync(tempDestFile)).toBe(true);

      fs.unlinkSync(tempDestFile);

      await expect(
        downloadFile('https://example.com/corrupt.fits', tempDestFile, {
          fetchImpl: mockFetch,
          maxRetries: 0,
          expectedMd5: '00000000000000000000000000000000',
        }),
      ).rejects.toThrow(/MD5 checksum mismatch/i);
      expect(fs.existsSync(tempDestFile)).toBe(false);
      expect(fs.existsSync(`${tempDestFile}.part`)).toBe(false);
    });

    it('verifies expectedSha256 and minBytes and cleans up .part on failure', async () => {
      const payload = Buffer.from('small-payload');
      const wrongSha = 'f'.repeat(64);
      const mockFetch: typeof fetch = vi.fn(async () => new Response(payload, { status: 200 }));

      await expect(
        downloadFile('https://example.com/short.dat', tempDestFile, {
          fetchImpl: mockFetch,
          maxRetries: 0,
          minBytes: 1024,
        }),
      ).rejects.toThrow(/too small/i);
      expect(fs.existsSync(`${tempDestFile}.part`)).toBe(false);
      expect(fs.existsSync(tempDestFile)).toBe(false);

      await expect(
        downloadFile('https://example.com/badsha.dat', tempDestFile, {
          fetchImpl: mockFetch,
          maxRetries: 0,
          expectedSha256: wrongSha,
        }),
      ).rejects.toThrow(/SHA-256 checksum mismatch/i);
      expect(fs.existsSync(`${tempDestFile}.part`)).toBe(false);
      expect(fs.existsSync(tempDestFile)).toBe(false);
    });

    it('rejects VizieR #INFO Error= and TAP QUERY_STATUS ERROR payloads and removes .part', async () => {
      const vizierError = '#VizieR\n#INFO Error=Invalid catalog identifier\n';
      const vizierFetch: typeof fetch = vi.fn(async () => new Response(vizierError, { status: 200 }));

      await expect(
        downloadFile('https://vizier.cfa.harvard.edu/viz-bin/asu-tsv', tempCsvFile, {
          fetchImpl: vizierFetch,
          maxRetries: 0,
        }),
      ).rejects.toThrow(/VizieR|error response/i);
      expect(fs.existsSync(`${tempCsvFile}.part`)).toBe(false);
      expect(fs.existsSync(tempCsvFile)).toBe(false);

      const tapError = '<?xml version="1.0"?><VOTABLE><RESOURCE><INFO name="QUERY_STATUS" value="ERROR">Syntax error</INFO></RESOURCE></VOTABLE>';
      const tapFetch: typeof fetch = vi.fn(async () => new Response(tapError, { status: 200 }));

      await expect(
        downloadFile('https://gea.esac.esa.int/tap-server/tap/sync', tempCsvFile, {
          fetchImpl: tapFetch,
          maxRetries: 0,
        }),
      ).rejects.toThrow(/TAP|VizieR|error response/i);
      expect(fs.existsSync(`${tempCsvFile}.part`)).toBe(false);
      expect(fs.existsSync(tempCsvFile)).toBe(false);
    });

    it('cleans up .part when stream aborts mid-transfer', async () => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(Buffer.from('partial-payload-chunk'));
          controller.error(new Error('Socket closed unexpectedly'));
        },
      });
      const mockFetch: typeof fetch = vi.fn(async () => new Response(stream, { status: 200 }));

      await expect(
        downloadFile('https://example.com/broken-stream.fits', tempDestFile, {
          fetchImpl: mockFetch,
          maxRetries: 0,
        }),
      ).rejects.toThrow(/Socket closed unexpectedly/);
      expect(fs.existsSync(`${tempDestFile}.part`)).toBe(false);
      expect(fs.existsSync(tempDestFile)).toBe(false);
    });
  });

  describe('resolveSourceTimeoutMs', () => {
    it('selects 1_800_000 ms for payloads above 100 MiB and honours explicit overrides', () => {
      expect(resolveSourceTimeoutMs({ minBytes: 138_421_440 })).toBe(1_800_000);
      expect(resolveSourceTimeoutMs({ minBytes: 100 * 1024 * 1024 })).toBe(60_000);
      expect(resolveSourceTimeoutMs({ minBytes: 100_000, timeoutMs: 300_000 })).toBe(300_000);
      expect(resolveSourceTimeoutMs({ minBytes: 138_421_440, timeoutMs: 1_800_000 }, 500)).toBe(500);
    });
  });

  describe('verifyCachedFile', () => {
    it('streams cached file hash verification and detects truncated or checksum-mismatched files', async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'starmap-cache-check-'));
      tempDirs.push(dir);
      const filePath = path.join(dir, 'cached.fits');
      const payload = Buffer.from('cached-volumetric-payload');
      const md5 = crypto.createHash('md5').update(payload).digest('hex');
      fs.writeFileSync(filePath, payload);

      const validResult = await verifyCachedFile(filePath, {
        minBytes: payload.length,
        expectedMd5: md5,
      });
      expect(validResult.valid).toBe(true);

      const truncatedResult = await verifyCachedFile(filePath, {
        minBytes: payload.length + 10,
        expectedMd5: md5,
      });
      expect(truncatedResult.valid).toBe(false);

      const mismatchResult = await verifyCachedFile(filePath, {
        minBytes: payload.length,
        expectedMd5: '0'.repeat(32),
      });
      expect(mismatchResult.valid).toBe(false);
    });
  });

  describe('formatFetchError', () => {
    it('appends nested Error cause code and message when present', () => {
      const rootCause = Object.assign(new Error('getaddrinfo ENOTFOUND example.org'), {
        code: 'ENOTFOUND',
      });
      const err = new Error('fetch failed', { cause: rootCause });

      expect(formatFetchError(err)).toBe('fetch failed (getaddrinfo ENOTFOUND example.org)');
      expect(formatFetchError(new Error('plain failure'))).toBe('plain failure');
      expect(formatFetchError('raw string error')).toBe('raw string error');
    });
  });

  describe('downloadSourceWithFallback', () => {
    it('falls back to fallbackUrl when primary remoteUrl fails', async () => {
      const mockFetch: typeof fetch = vi.fn(async (input) => {
        const target = typeof input === 'string' ? input : input.toString();
        if (target.includes('primary.example')) {
          throw new Error('fetch failed', {
            cause: Object.assign(new Error('getaddrinfo ENOTFOUND primary.example'), {
              code: 'ENOTFOUND',
            }),
          });
        }
        return new Response('id,name\n1,Sirius\n', { status: 200 });
      });

      const bytes = await downloadSourceWithFallback(
        {
          remoteUrl: 'https://primary.example/catalog.csv',
          fallbackUrl: 'https://mirror.example/catalog.csv',
        },
        tempCsvFile,
        { fetchImpl: mockFetch, maxRetries: 0 },
      );

      expect(bytes).toBe(Buffer.byteLength('id,name\n1,Sirius\n'));
      expect(fs.readFileSync(tempCsvFile, 'utf8')).toBe('id,name\n1,Sirius\n');
    });

    it('combines primary and fallback errors when both fail', async () => {
      const mockFetch: typeof fetch = vi.fn(async (input) => {
        const target = typeof input === 'string' ? input : input.toString();
        if (target.includes('primary.example')) {
          throw new Error('fetch failed', {
            cause: Object.assign(new Error('getaddrinfo ENOTFOUND primary.example'), {
              code: 'ENOTFOUND',
            }),
          });
        }
        return new Response('Unavailable', { status: 503, statusText: 'Service Unavailable' });
      });

      await expect(
        downloadSourceWithFallback(
          {
            remoteUrl: 'https://primary.example/catalog.csv',
            fallbackUrl: 'https://mirror.example/catalog.csv',
          },
          tempCsvFile,
          { fetchImpl: mockFetch, maxRetries: 0 },
        ),
      ).rejects.toThrow(/Primary \(fetch failed \(getaddrinfo ENOTFOUND primary\.example\)\); Fallback \(HTTP fetch failed \[503 Service Unavailable\]/);
    });
  });

  describe('fetchAllDataSources', () => {
    it('verifies declarative seeds and records cached summaries without downloading', async () => {
      const mockFetch: typeof fetch = vi.fn().mockRejectedValue(new Error('Network disabled in unit test'));
      const declarativeSeedsOnly = DATA_SOURCES_REGISTRY.sources.filter(
        (s) => s.format === 'declarative-seed',
      );
      const summaries = await fetchAllDataSources(false, {
        fetchImpl: mockFetch,
        sources: declarativeSeedsOnly,
        timeoutMs: 100,
        maxRetries: 0,
        retryDelayMs: 0,
      });

      const seedSummaries = summaries.filter((s) =>
        s.sourceId === 'galactic-structures-curated' ||
        s.sourceId === 'solar-system-horizons-primary',
      );
      expect(seedSummaries).toHaveLength(2);
      for (const s of seedSummaries) {
        expect(['cached', 'initialized']).toContain(s.status);
        expect(s.bytes).toBeGreaterThan(0);
      }
    });

    it('refreshes build epoch when refreshEpoch option is true', async () => {
      const mockFetch: typeof fetch = vi.fn().mockRejectedValue(new Error('Network disabled in unit test'));

      await fetchAllDataSources(false, {
        fetchImpl: mockFetch,
        sources: [],
        refreshEpoch: true,
        epochFilePath: tempEpochPath,
        timeoutMs: 100,
        maxRetries: 0,
        retryDelayMs: 0,
      });

      expect(fs.existsSync(tempEpochPath)).toBe(true);
      const parsed: unknown = JSON.parse(fs.readFileSync(tempEpochPath, 'utf8'));
      const generatedAt =
        typeof parsed === 'object' && parsed !== null && 'generatedAt' in parsed
          ? Reflect.get(parsed, 'generatedAt')
          : undefined;
      expect(typeof generatedAt === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(generatedAt)).toBe(true);
    });

    it('re-downloads truncated or MD5-mismatched cached files and applies 1_800_000 ms timeout for >100 MiB sources', async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'starmap-fetchall-cache-'));
      tempDirs.push(dir);
      const cachedPath = path.join(dir, 'volumetric.fits');
      const validPayload = Buffer.from('valid-volumetric-fits-payload-data');
      const validMd5 = crypto.createHash('md5').update(validPayload).digest('hex');
      fs.writeFileSync(cachedPath, Buffer.from('corrupt'));

      const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
      const mockFetch: typeof fetch = vi.fn(async () => new Response(validPayload, { status: 200 }));

      const summaries = await fetchAllDataSources(false, {
        fetchImpl: mockFetch,
        maxRetries: 0,
        sources: [
          {
            id: 'test-volumetric',
            name: 'Test Volumetric',
            layer: 'galactic-structures',
            authority: 'Test',
            description: 'Test',
            format: 'fits',
            remoteUrl: 'https://example.com/volumetric.fits',
            localCachePath: cachedPath,
            expectedMd5: validMd5,
            minBytes: validPayload.length,
            status: 'integrated',
            enabled: true,
            contributions: [],
            targetArtifacts: [],
          },
          {
            id: 'test-large-timeout',
            name: 'Test Large Timeout',
            layer: 'galactic-structures',
            authority: 'Test',
            description: 'Test',
            format: 'fits',
            remoteUrl: 'https://example.com/large.fits',
            localCachePath: path.join(dir, 'missing-large.fits'),
            minBytes: 150 * 1024 * 1024,
            status: 'integrated',
            enabled: true,
            contributions: [],
            targetArtifacts: [],
          },
        ],
      });

      expect(summaries[0]?.status).toBe('downloaded');
      expect(fs.readFileSync(cachedPath)).toEqual(validPayload);
      expect(timeoutSpy).toHaveBeenCalledWith(1_800_000);

      const secondRunFetch: typeof fetch = vi.fn().mockRejectedValue(new Error('Should skip valid cache'));
      const cachedSummaries = await fetchAllDataSources(false, {
        fetchImpl: secondRunFetch,
        maxRetries: 0,
        sources: [
          {
            id: 'test-volumetric',
            name: 'Test Volumetric',
            layer: 'galactic-structures',
            authority: 'Test',
            description: 'Test',
            format: 'fits',
            remoteUrl: 'https://example.com/volumetric.fits',
            localCachePath: cachedPath,
            expectedMd5: validMd5,
            minBytes: validPayload.length,
            status: 'integrated',
            enabled: true,
            contributions: [],
            targetArtifacts: [],
          },
        ],
      });

      expect(cachedSummaries[0]?.status).toBe('cached');
      expect(secondRunFetch).not.toHaveBeenCalled();
    });
  });
});
