import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  downloadFile,
  downloadSourceWithFallback,
  fetchAllDataSources,
  formatFetchError,
  hasFetchFailures,
  type FetchSummary,
} from './fetch-sources';

describe('fetch-sources', () => {
  let tempDir = '';
  let tempDestFile = '';
  let tempCsvFile = '';
  let tempGzFile = '';
  let tempEpochPath = '';

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starmap-fetch-test-'));
    tempDestFile = path.join(tempDir, 'fetch.txt');
    tempCsvFile = path.join(tempDir, 'fetch.csv');
    tempGzFile = path.join(tempDir, 'fetch.dat.gz');
    tempEpochPath = path.join(tempDir, 'epoch.json');
  });

  afterEach(() => {
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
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
      expect(fs.existsSync(`${tempCsvFile}.part`)).toBe(false);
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
      expect(fs.existsSync(`${tempCsvFile}.part`)).toBe(false);
    });

    it('streams response.body directly to disk without buffering via arrayBuffer', async () => {
      const chunks = [Buffer.from('col1,col2\n'), Buffer.from('1,alpha\n2,beta\n')];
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

      const bytes = await downloadFile('https://example.com/stream.csv', tempCsvFile, {
        fetchImpl: mockFetch,
        maxRetries: 0,
      });

      expect(arrayBufferSpy).not.toHaveBeenCalled();
      expect(bytes).toBe(Buffer.byteLength('col1,col2\n1,alpha\n2,beta\n'));
      expect(fs.readFileSync(tempCsvFile, 'utf8')).toBe('col1,col2\n1,alpha\n2,beta\n');
      expect(fs.existsSync(`${tempCsvFile}.part`)).toBe(false);
    });

    it('streams and gunzips remote .gz ReadableStream payloads directly to disk', async () => {
      const csvPayload = 'glon,glat,plx\n120.5,-1.2,0.45\n';
      const compressed = zlib.gzipSync(csvPayload);
      const midpoint = Math.floor(compressed.length / 2);
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(compressed.subarray(0, midpoint));
          controller.enqueue(compressed.subarray(midpoint));
          controller.close();
        },
      });
      const response = new Response(stream, { status: 200 });
      const arrayBufferSpy = vi.spyOn(response, 'arrayBuffer');
      const mockFetch: typeof fetch = vi.fn(async () => response);

      const bytes = await downloadFile('https://example.com/catalog/masers.csv.gz', tempCsvFile, {
        fetchImpl: mockFetch,
        maxRetries: 0,
      });

      expect(arrayBufferSpy).not.toHaveBeenCalled();
      expect(bytes).toBe(Buffer.byteLength(csvPayload));
      expect(fs.readFileSync(tempCsvFile, 'utf8')).toBe(csvPayload);
      expect(fs.existsSync(`${tempCsvFile}.part`)).toBe(false);
    });

    it('cleans up temporary .part file when a streamed download fails mid-stream', async () => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(Buffer.from('partial,header\n'));
          controller.error(new Error('Stream reset by peer'));
        },
      });
      const mockFetch: typeof fetch = vi.fn(async () => new Response(stream, { status: 200 }));

      await expect(
        downloadFile('https://example.com/broken.csv', tempCsvFile, {
          fetchImpl: mockFetch,
          maxRetries: 0,
        }),
      ).rejects.toThrow(/Stream reset by peer/);
      expect(fs.existsSync(tempCsvFile)).toBe(false);
      expect(fs.existsSync(`${tempCsvFile}.part`)).toBe(false);
    });

    it('falls back to arrayBuffer only when response.body is null or undefined', async () => {
      const payload = Buffer.from('fallback,body\n1,ok\n');
      const arrayBuf = payload.buffer.slice(
        payload.byteOffset,
        payload.byteOffset + payload.byteLength,
      );
      const mockResponse = {
        ok: true,
        status: 200,
        statusText: 'OK',
        body: null,
        arrayBuffer: vi.fn(async () => arrayBuf),
      } as unknown as Response;
      const mockFetch: typeof fetch = vi.fn(async () => mockResponse);

      const bytes = await downloadFile('https://example.com/mock-no-body.csv', tempCsvFile, {
        fetchImpl: mockFetch,
        maxRetries: 0,
      });

      expect(mockResponse.arrayBuffer).toHaveBeenCalledTimes(1);
      expect(bytes).toBe(Buffer.byteLength('fallback,body\n1,ok\n'));
      expect(fs.readFileSync(tempCsvFile, 'utf8')).toBe('fallback,body\n1,ok\n');
    });

    it('verifies streaming checksum (case-insensitive) and saves file on match', async () => {
      const payload = Buffer.from('col1,col2\n10,20\n');
      const md5Upper = crypto.createHash('md5').update(payload).digest('hex').toUpperCase();
      const mockFetch: typeof fetch = vi.fn(async () => new Response(payload, { status: 200 }));

      const bytes = await downloadFile('https://example.com/verified.csv', tempCsvFile, {
        fetchImpl: mockFetch,
        maxRetries: 0,
        checksum: `md5:${md5Upper}`,
      });

      expect(bytes).toBe(payload.length);
      expect(fs.readFileSync(tempCsvFile)).toEqual(payload);
      expect(fs.existsSync(`${tempCsvFile}.part`)).toBe(false);
    });

    it('rejects checksum mismatch, deletes .part file, and does not retry', async () => {
      const payload = Buffer.from('corrupted payload');
      const mockFetch: typeof fetch = vi.fn(async () => new Response(payload, { status: 200 }));

      await expect(
        downloadFile('https://example.com/corrupted.csv', tempCsvFile, {
          fetchImpl: mockFetch,
          maxRetries: 3,
          retryDelayMs: 1,
          checksum: 'sha256:0000000000000000000000000000000000000000000000000000000000000000',
        }),
      ).rejects.toThrow(/Checksum mismatch/i);

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(fs.existsSync(tempCsvFile)).toBe(false);
      expect(fs.existsSync(`${tempCsvFile}.part`)).toBe(false);
    });

    it('verifies expectedBytes on match and rejects mismatch while deleting .part without retrying', async () => {
      const payload = Buffer.from('exact-length-payload');
      const mockFetch: typeof fetch = vi.fn(async () => new Response(payload, { status: 200 }));

      const okBytes = await downloadFile('https://example.com/exact.txt', tempDestFile, {
        fetchImpl: mockFetch,
        maxRetries: 2,
        expectedBytes: payload.length,
      });
      expect(okBytes).toBe(payload.length);
      expect(fs.existsSync(tempDestFile)).toBe(true);

      const mismatchFile = path.join(tempDir, 'mismatch.txt');
      await expect(
        downloadFile('https://example.com/short.txt', mismatchFile, {
          fetchImpl: mockFetch,
          maxRetries: 3,
          retryDelayMs: 1,
          expectedBytes: payload.length + 100,
        }),
      ).rejects.toThrow(/Byte size mismatch/i);

      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(fs.existsSync(mismatchFile)).toBe(false);
      expect(fs.existsSync(`${mismatchFile}.part`)).toBe(false);
    });

    it('fails fast on permanent 404 without retrying maxRetries times', async () => {
      const mockFetch: typeof fetch = vi.fn(
        async () => new Response('Not Found', { status: 404, statusText: 'Not Found' }),
      );

      await expect(
        downloadFile('https://example.com/missing.csv', tempCsvFile, {
          fetchImpl: mockFetch,
          maxRetries: 3,
          retryDelayMs: 1,
        }),
      ).rejects.toThrow(/HTTP fetch failed \[404 Not Found\]/);

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(fs.existsSync(tempCsvFile)).toBe(false);
      expect(fs.existsSync(`${tempCsvFile}.part`)).toBe(false);
    });

    it('fails fast mid-stream on gzipped HTML error responses when gunzipping', async () => {
      const gzippedHtml = zlib.gzipSync('<!DOCTYPE html><html><body>Gateway error</body></html>');
      const mockFetch: typeof fetch = vi.fn(async () => new Response(gzippedHtml, { status: 200 }));

      await expect(
        downloadFile('https://example.com/bad.csv.gz', tempCsvFile, {
          fetchImpl: mockFetch,
          maxRetries: 3,
          retryDelayMs: 1,
        }),
      ).rejects.toThrow(/Unexpected HTML response/);

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(fs.existsSync(tempCsvFile)).toBe(false);
      expect(fs.existsSync(`${tempCsvFile}.part`)).toBe(false);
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

    it('forwards custom source.timeoutMs > 60_000 through downloadSourceWithFallback', async () => {
      const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
      const mockFetch: typeof fetch = vi.fn(async () => new Response('SIMPLE  = T', { status: 200 }));

      await downloadSourceWithFallback(
        {
          remoteUrl: 'https://primary.example/cube.fits',
          timeoutMs: 300_000,
        },
        tempDestFile,
        { fetchImpl: mockFetch, maxRetries: 0 },
      );

      expect(timeoutSpy).toHaveBeenCalledWith(300_000);
    });

    it('allows caller options.timeoutMs to override source.timeoutMs', async () => {
      const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
      const mockFetch: typeof fetch = vi.fn(async () => new Response('SIMPLE  = T', { status: 200 }));

      await downloadSourceWithFallback(
        {
          remoteUrl: 'https://primary.example/cube.fits',
          timeoutMs: 300_000,
        },
        tempDestFile,
        { fetchImpl: mockFetch, maxRetries: 0, timeoutMs: 5_000 },
      );

      expect(timeoutSpy).toHaveBeenCalledWith(5_000);
    });

    it('forwards source checksum and expectedBytes through downloadSourceWithFallback', async () => {
      const payload = Buffer.from('SIMPLE  = T');
      const md5Hex = crypto.createHash('md5').update(payload).digest('hex');
      const mockFetch: typeof fetch = vi.fn(async () => new Response(payload, { status: 200 }));

      const bytes = await downloadSourceWithFallback(
        {
          remoteUrl: 'https://primary.example/cube.fits',
          expectedBytes: payload.length,
          checksum: `md5:${md5Hex}`,
        },
        tempDestFile,
        { fetchImpl: mockFetch, maxRetries: 0 },
      );

      expect(bytes).toBe(payload.length);
    });
  });

  describe('fetchAllDataSources', () => {
    it('verifies declarative seeds and records cached summaries without downloading', async () => {
      const mockFetch: typeof fetch = vi.fn().mockRejectedValue(new Error('Network disabled in unit test'));
      const summaries = await fetchAllDataSources(false, {
        fetchImpl: mockFetch,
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
        refreshEpoch: true,
        epochFilePath: tempEpochPath,
        timeoutMs: 100,
        maxRetries: 0,
        retryDelayMs: 0,
      });

      expect(fs.existsSync(tempEpochPath)).toBe(true);
      const parsed = JSON.parse(fs.readFileSync(tempEpochPath, 'utf8')) as { generatedAt: string };
      expect(parsed.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    it('skips optionalLargeVolumetric sources by default unless includeLargeVolumetric or sourceIds targets them', async () => {
      const requestedUrls: string[] = [];
      const mockFetch: typeof fetch = vi.fn(async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        requestedUrls.push(url);
        return new Response('Unavailable in unit test', { status: 503, statusText: 'Service Unavailable' });
      });

      const defaultSummaries = await fetchAllDataSources(true, {
        fetchImpl: mockFetch,
        sourceIds: ['galactic-reid-2019-masers', 'galactic-vergely-2022-dust-50pc'],
        maxRetries: 0,
        retryDelayMs: 0,
      });

      expect(defaultSummaries).toHaveLength(2);
      expect(defaultSummaries.find((s) => s.sourceId === 'galactic-vergely-2022-dust-50pc')?.status).toBe('error');

      requestedUrls.length = 0;
      const defaultAllSummaries = await fetchAllDataSources(true, {
        fetchImpl: mockFetch,
        maxRetries: 0,
        retryDelayMs: 0,
      });

      const vergelyDefault = defaultAllSummaries.find((s) => s.sourceId === 'galactic-vergely-2022-dust-50pc');
      const oneillDefault = defaultAllSummaries.find((s) => s.sourceId === 'galactic-oneill-2024-local-bubble');
      const edenhoferDefault = defaultAllSummaries.find((s) => s.sourceId === 'galactic-edenhofer-2024-dust');

      expect(vergelyDefault?.status).toBe('skipped');
      expect(oneillDefault?.status).toBe('skipped');
      expect(edenhoferDefault?.status).toBe('skipped');
      expect(requestedUrls.some((u) => u.includes('explore_cube_density_values_050pc_v2.fits'))).toBe(false);
      expect(requestedUrls.some((u) => u.includes('8955365'))).toBe(false);
      expect(requestedUrls.some((u) => u.includes('mean_and_std_healpix.fits'))).toBe(false);

      requestedUrls.length = 0;
      const includedSummaries = await fetchAllDataSources(true, {
        fetchImpl: mockFetch,
        includeLargeVolumetric: true,
        maxRetries: 0,
        retryDelayMs: 0,
      });

      expect(includedSummaries.find((s) => s.sourceId === 'galactic-vergely-2022-dust-50pc')?.status).toBe('error');
      expect(requestedUrls.some((u) => u.includes('explore_cube_density_values_050pc_v2.fits'))).toBe(true);
    });
  });
});
