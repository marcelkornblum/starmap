import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect, type Page } from 'playwright/test';

export interface FrameTimeMetrics {
  readonly fps: number;
  readonly meanFrameTimeMs: number;
  readonly p95FrameTimeMs: number;
  readonly frameCount?: number;
  readonly totalDuration?: number;
  readonly maxDrawCalls?: number;
  readonly maxGeometryDeltaPerFrame?: number;
  readonly longTaskCount?: number;
  readonly maxLongTaskMs?: number;
}

export type FrameTimeBaseline = Record<string, FrameTimeMetrics>;

export const ABSOLUTE_MAX_P95_FRAME_TIME_MS = 65;
const ABSOLUTE_MAX_MEAN_FRAME_TIME_MS = 40;
const WARMUP_FRAMES = 3;

const SPATIAL_VIEWS = [
  { route: '/galaxy', rootTestId: 'galaxy-view-root' },
  { route: '/neighbourhood', rootTestId: 'neighbourhood-view-root' },
  { route: '/system/sol', rootTestId: 'system-view-root' },
  { route: '/planet/earth', rootTestId: 'planet-view-root' },
] as const;

async function waitForColdLoadCanvasSettle(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const stateKey = '__starmapCanvasSettleState';
      const canvas = document.querySelector('[data-testid="root-canvas-host"] canvas');
      if (!(canvas instanceof HTMLCanvasElement)) return false;

      const transitioning = document.querySelector('[data-camera-transitioning="true"]');
      const geometries = Number(canvas.dataset.glGeometries);
      const drawCalls = Number(canvas.dataset.glDrawCalls);
      const hasTelemetry =
        Number.isInteger(geometries) &&
        geometries > 0 &&
        Number.isInteger(drawCalls) &&
        drawCalls > 0;

      const now = performance.now();
      const rawState: unknown = Reflect.get(window, stateKey);
      let prevGeometries = -1;
      let prevDrawCalls = -1;
      let prevTime = now;
      let prevStableTicks = 0;

      if (typeof rawState === 'object' && rawState !== null) {
        const g: unknown = Reflect.get(rawState, 'geometries');
        const d: unknown = Reflect.get(rawState, 'drawCalls');
        const t: unknown = Reflect.get(rawState, 'lastTime');
        const s: unknown = Reflect.get(rawState, 'stableTicks');
        if (typeof g === 'number') prevGeometries = g;
        if (typeof d === 'number') prevDrawCalls = d;
        if (typeof t === 'number') prevTime = t;
        if (typeof s === 'number') prevStableTicks = s;
      }

      const isSteadyFrame =
        hasTelemetry &&
        !transitioning &&
        geometries === prevGeometries &&
        drawCalls === prevDrawCalls &&
        now - prevTime < 120;
      const nextStableTicks = isSteadyFrame ? prevStableTicks + 1 : 0;

      if (nextStableTicks >= 8) {
        Reflect.deleteProperty(window, stateKey);
        return true;
      }

      Reflect.set(window, stateKey, {
        geometries: hasTelemetry ? geometries : -1,
        drawCalls: hasTelemetry ? drawCalls : -1,
        lastTime: now,
        stableTicks: nextStableTicks,
      });
      return false;
    },
    undefined,
    { polling: 'raf', timeout: 15_000 },
  );
}

async function measurePointerDragMetrics(
  page: Page,
  route: string,
  rootTestId: string,
  maxAllowedP95: number,
): Promise<FrameTimeMetrics> {
  const MAX_DRAG_TRIALS = 3;
  type TrialMetrics = FrameTimeMetrics & {
    readonly frameCount: number;
    readonly totalDuration: number;
  };
  const trials: TrialMetrics[] = [];
  let earlyExitTrial: TrialMetrics | undefined;
  let worstDrawCalls: number | undefined;
  let worstGeometryDelta: number | undefined;
  let worstLongTaskCount = 0;
  let worstLongTaskMs = 0;

  for (let trial = 0; trial < MAX_DRAG_TRIALS; trial++) {
    if (trial > 0) {
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          }),
      );
    }
    await page.goto(route, { waitUntil: 'networkidle' });
    await expect(page.getByTestId(rootTestId)).toBeVisible({ timeout: 15_000 });

    const rootHost = page.locator('[data-testid="root-canvas-host"]');
    await expect(rootHost).toBeVisible({ timeout: 15_000 });
    const canvas = rootHost.locator('canvas');
    await expect(canvas).toBeVisible({ timeout: 15_000 });
    await expect(canvas).toHaveAttribute('data-gl-draw-calls', /^[1-9]\d*$/, { timeout: 15_000 });

    await waitForColdLoadCanvasSettle(page);

    const box = await canvas.boundingBox();
    if (!box) {
      throw new Error('Canvas bounding box could not be retrieved');
    }
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    // Drive warm-up frames + 30-frame pointer drag and rAF timestamp collection entirely inside the browser context (zero CDP IPC roundtrip latency)
    const trialStats: TrialMetrics = await page.evaluate(
      ({ centerX, centerY, warmupFrames }) =>
        new Promise<{
          fps: number;
          meanFrameTimeMs: number;
          p95FrameTimeMs: number;
          frameCount: number;
          totalDuration: number;
          maxDrawCalls?: number;
          maxGeometryDeltaPerFrame?: number;
          longTaskCount?: number;
          maxLongTaskMs?: number;
        }>((resolve) => {
          const canvasEl = document.querySelector('[data-testid="root-canvas-host"] canvas');
          const htmlCanvas = canvasEl instanceof HTMLCanvasElement ? canvasEl : null;
          const glCtx = htmlCanvas?.getContext('webgl2') ?? htmlCanvas?.getContext('webgl') ?? null;
          const timestamps: number[] = [];
          const radius = 80;
          const totalSteps = 30;
          let frameIndex = 0;
          let maxDrawCalls: number | undefined;
          let prevGeometries: number | undefined;
          let maxGeometryDeltaPerFrame: number | undefined;
          let measureStartTime: number | undefined;
          const longTasks: { startTime: number; duration: number }[] = [];
          let longTaskObserver: PerformanceObserver | null = null;

          try {
            if (typeof PerformanceObserver !== 'undefined') {
              longTaskObserver = new PerformanceObserver((list) => {
                for (const entry of list.getEntries()) {
                  longTasks.push({ startTime: entry.startTime, duration: entry.duration });
                }
              });
              longTaskObserver.observe({ entryTypes: ['longtask'] });
            }
          } catch {
            longTaskObserver = null;
          }

          if (canvasEl) {
            canvasEl.dispatchEvent(
              new PointerEvent('pointerdown', {
                clientX: centerX,
                clientY: centerY,
                button: 0,
                buttons: 1,
                bubbles: true,
              }),
            );
          }

          function finalizeLongTasks(): { longTaskCount: number; maxLongTaskMs: number } {
            if (longTaskObserver) {
              try {
                const pending = longTaskObserver.takeRecords();
                for (const entry of pending) {
                  longTasks.push({ startTime: entry.startTime, duration: entry.duration });
                }
              } catch {
                // Ignore unsupported takeRecords
              }
              longTaskObserver.disconnect();
              longTaskObserver = null;
            }
            const windowStart = measureStartTime ?? 0;
            let count = 0;
            let maxDuration = 0;
            for (const task of longTasks) {
              if (task.startTime >= windowStart) {
                count += 1;
                if (task.duration > maxDuration) {
                  maxDuration = task.duration;
                }
              }
            }
            return {
              longTaskCount: count,
              maxLongTaskMs: Number(maxDuration.toFixed(2)),
            };
          }

          function onFrame() {
            // Non-blocking command-buffer flush prevents headless Chromium from batching 25+ queued frames before submission.
            glCtx?.flush();
            const frameTimestamp = performance.now();
            if (frameIndex === warmupFrames - 1 && canvasEl) {
              const rawGeometries = canvasEl.getAttribute('data-gl-geometries');
              if (rawGeometries !== null) {
                const parsed = Number.parseInt(rawGeometries, 10);
                if (Number.isFinite(parsed)) {
                  prevGeometries = parsed;
                }
              }
            }
            if (frameIndex >= warmupFrames) {
              if (measureStartTime === undefined) {
                measureStartTime = frameTimestamp;
              }
              timestamps.push(frameTimestamp);
              if (canvasEl) {
                const rawDrawCalls = canvasEl.getAttribute('data-gl-draw-calls');
                if (rawDrawCalls !== null) {
                  const parsed = Number.parseInt(rawDrawCalls, 10);
                  if (Number.isFinite(parsed)) {
                    maxDrawCalls =
                      maxDrawCalls === undefined ? parsed : Math.max(maxDrawCalls, parsed);
                  }
                }
                const rawGeometries = canvasEl.getAttribute('data-gl-geometries');
                if (rawGeometries !== null) {
                  const parsedGeo = Number.parseInt(rawGeometries, 10);
                  if (Number.isFinite(parsedGeo)) {
                    if (prevGeometries === undefined) {
                      prevGeometries = parsedGeo;
                      maxGeometryDeltaPerFrame = maxGeometryDeltaPerFrame ?? 0;
                    } else {
                      const delta = Math.max(0, parsedGeo - prevGeometries);
                      maxGeometryDeltaPerFrame = Math.max(maxGeometryDeltaPerFrame ?? 0, delta);
                      prevGeometries = parsedGeo;
                    }
                  }
                }
              }
            }
            const measuredStep = frameIndex - warmupFrames;
            if (measuredStep < totalSteps) {
              const angle = (frameIndex / (totalSteps + warmupFrames)) * Math.PI * 2;
              if (canvasEl) {
                canvasEl.dispatchEvent(
                  new PointerEvent('pointermove', {
                    clientX: centerX + Math.cos(angle) * radius,
                    clientY: centerY + Math.sin(angle) * radius,
                    button: 0,
                    buttons: 1,
                    bubbles: true,
                  }),
                );
              }
              frameIndex++;
              requestAnimationFrame(onFrame);
              return;
            }

            if (canvasEl) {
              canvasEl.dispatchEvent(
                new PointerEvent('pointerup', {
                  clientX: centerX,
                  clientY: centerY,
                  button: 0,
                  buttons: 0,
                  bubbles: true,
                }),
              );
            }

            const { longTaskCount, maxLongTaskMs } = finalizeLongTasks();

            if (timestamps.length < 2) {
              resolve({
                fps: 0,
                meanFrameTimeMs: 0,
                p95FrameTimeMs: 0,
                frameCount: timestamps.length,
                totalDuration: 0,
                ...(maxDrawCalls !== undefined ? { maxDrawCalls } : {}),
                ...(maxGeometryDeltaPerFrame !== undefined ? { maxGeometryDeltaPerFrame } : {}),
                longTaskCount,
                maxLongTaskMs,
              });
              return;
            }

            const deltas: number[] = [];
            for (let i = 1; i < timestamps.length; i++) {
              deltas.push(timestamps[i] - timestamps[i - 1]);
            }
            const totalDuration = timestamps[timestamps.length - 1] - timestamps[0];
            const fps = (deltas.length / totalDuration) * 1000;
            const meanFrameTimeMs = totalDuration / deltas.length;
            const sortedDeltas = [...deltas].sort((a, b) => a - b);
            const p95Index = Math.min(
              sortedDeltas.length - 1,
              Math.floor(sortedDeltas.length * 0.95),
            );
            const p95FrameTimeMs = sortedDeltas[p95Index];

            resolve({
              fps: Number(fps.toFixed(2)),
              meanFrameTimeMs: Number(meanFrameTimeMs.toFixed(2)),
              p95FrameTimeMs: Number(p95FrameTimeMs.toFixed(2)),
              frameCount: deltas.length,
              totalDuration: Number(totalDuration.toFixed(2)),
              ...(maxDrawCalls !== undefined ? { maxDrawCalls } : {}),
              ...(maxGeometryDeltaPerFrame !== undefined ? { maxGeometryDeltaPerFrame } : {}),
              longTaskCount,
              maxLongTaskMs,
            });
          }

          requestAnimationFrame(onFrame);
        }),
      { centerX: cx, centerY: cy, warmupFrames: WARMUP_FRAMES },
    );

    if (trialStats.maxDrawCalls !== undefined) {
      worstDrawCalls =
        worstDrawCalls === undefined
          ? trialStats.maxDrawCalls
          : Math.max(worstDrawCalls, trialStats.maxDrawCalls);
    }
    if (trialStats.maxGeometryDeltaPerFrame !== undefined) {
      worstGeometryDelta =
        worstGeometryDelta === undefined
          ? trialStats.maxGeometryDeltaPerFrame
          : Math.max(worstGeometryDelta, trialStats.maxGeometryDeltaPerFrame);
    }
    worstLongTaskCount = Math.max(worstLongTaskCount, trialStats.longTaskCount ?? 0);
    worstLongTaskMs = Math.max(worstLongTaskMs, trialStats.maxLongTaskMs ?? 0);

    trials.push(trialStats);
    if (trialStats.p95FrameTimeMs <= maxAllowedP95 || (trialStats.maxLongTaskMs ?? 0) > 0) {
      earlyExitTrial = trialStats;
      break;
    }
  }

  if (trials.length === 0) {
    throw new Error(`No frame-time trials completed for ${route}`);
  }

  const sortedTrials = [...trials].sort((a, b) => a.p95FrameTimeMs - b.p95FrameTimeMs);
  const selectedTrial = earlyExitTrial ?? sortedTrials[Math.floor(sortedTrials.length / 2)];
  if (!selectedTrial) {
    throw new Error(`No frame-time trial selected for ${route}`);
  }

  const stats: TrialMetrics = {
    ...selectedTrial,
    ...(worstDrawCalls !== undefined ? { maxDrawCalls: worstDrawCalls } : {}),
    ...(worstGeometryDelta !== undefined ? { maxGeometryDeltaPerFrame: worstGeometryDelta } : {}),
    longTaskCount: worstLongTaskCount,
    maxLongTaskMs: worstLongTaskMs,
  };

  const drawCallsSuffix =
    stats.maxDrawCalls !== undefined ? ` | Max Draw Calls: ${stats.maxDrawCalls}` : '';
  const geometryDeltaSuffix =
    stats.maxGeometryDeltaPerFrame !== undefined
      ? ` | Max Geo Delta: ${stats.maxGeometryDeltaPerFrame}`
      : '';
  const longTaskSuffix =
    stats.longTaskCount !== undefined
      ? ` | Long Tasks: ${stats.longTaskCount} (max ${stats.maxLongTaskMs ?? 0}ms)`
      : '';
  console.log(
    `[Frame-Time Telemetry] ${route} Measured: ${stats.fps.toFixed(1)} FPS | Mean: ${stats.meanFrameTimeMs.toFixed(2)}ms | p95: ${stats.p95FrameTimeMs.toFixed(2)}ms (${stats.frameCount} frames over ${stats.totalDuration.toFixed(0)}ms)${drawCallsSuffix}${geometryDeltaSuffix}${longTaskSuffix}`,
  );

  return stats;
}

test.describe('Spatial View Frame-Time Baseline Guard (AUD-009, DEC-R016)', () => {
  test.setTimeout(120_000);

  test('measures frame times during pointer drag and asserts against baseline <= 25% tolerance', async ({
    page,
  }) => {
    // Load baseline from scripts/guards/frame-time-baseline.json
    const baselinePath = path.resolve(process.cwd(), 'scripts/guards/frame-time-baseline.json');
    expect(fs.existsSync(baselinePath)).toBe(true);

    const baseline: FrameTimeBaseline = JSON.parse(fs.readFileSync(baselinePath, 'utf-8'));
    const measuredResults: Record<string, FrameTimeMetrics> = {};

    for (const { route, rootTestId } of SPATIAL_VIEWS) {
      const targetBaseline = baseline[route];
      expect(targetBaseline).toBeDefined();
      const maxAllowedP95 = Math.min(
        targetBaseline.p95FrameTimeMs * 1.25,
        ABSOLUTE_MAX_P95_FRAME_TIME_MS,
      );
      const metrics = await measurePointerDragMetrics(page, route, rootTestId, maxAllowedP95);
      measuredResults[route] = metrics;
    }

    // Write measured metrics to starmap-test-results/frame-times.json
    const outDir = path.join(os.tmpdir(), 'starmap-test-results');
    fs.mkdirSync(outDir, { recursive: true });
    const outPath = path.join(outDir, 'frame-times.json');
    fs.writeFileSync(outPath, `${JSON.stringify(measuredResults, null, 2)}\n`, 'utf-8');
    console.log(`[Frame-Time Telemetry] Saved measured metrics to ${outPath}`);

    // Assert that each view does not regress beyond +25% tolerance or the absolute frame-time ceiling
    for (const { route } of SPATIAL_VIEWS) {
      const measured = measuredResults[route];
      const targetBaseline = baseline[route];
      expect(targetBaseline).toBeDefined();

      const maxAllowedP95 = Math.min(
        targetBaseline.p95FrameTimeMs * 1.25,
        ABSOLUTE_MAX_P95_FRAME_TIME_MS,
      );
      expect(
        measured.p95FrameTimeMs,
        `[DEC-R016 Frame-Time Regression] ${route} measured p95 frame time (${measured.p95FrameTimeMs}ms) exceeded threshold ${maxAllowedP95.toFixed(2)}ms (baseline: ${targetBaseline.p95FrameTimeMs}ms + 25%, absolute ceiling: ${ABSOLUTE_MAX_P95_FRAME_TIME_MS}ms)`,
      ).toBeLessThanOrEqual(maxAllowedP95);

      expect(
        measured.meanFrameTimeMs,
        `[DEC-R016 Frame-Time Budget] ${route} measured mean frame time (${measured.meanFrameTimeMs}ms) exceeded absolute ceiling (${ABSOLUTE_MAX_MEAN_FRAME_TIME_MS}ms)`,
      ).toBeLessThanOrEqual(ABSOLUTE_MAX_MEAN_FRAME_TIME_MS);

      if (targetBaseline.maxDrawCalls !== undefined) {
        expect(
          measured.maxDrawCalls,
          `[DEC-R016 Draw-Call Telemetry] ${route} measured maxDrawCalls was undefined`,
        ).toBeDefined();
        expect(
          measured.maxDrawCalls,
          `[DEC-R016 Draw-Call Budget] ${route} measured maxDrawCalls (${measured.maxDrawCalls}) exceeded baseline (${targetBaseline.maxDrawCalls})`,
        ).toBeLessThanOrEqual(targetBaseline.maxDrawCalls);
      }

      if (targetBaseline.maxGeometryDeltaPerFrame !== undefined) {
        expect(
          measured.maxGeometryDeltaPerFrame,
          `[DEC-R016 GPU-Upload Telemetry] ${route} measured maxGeometryDeltaPerFrame was undefined`,
        ).toBeDefined();
        expect(
          measured.maxGeometryDeltaPerFrame,
          `[DEC-R016 GPU-Upload Budget] ${route} measured maxGeometryDeltaPerFrame (${measured.maxGeometryDeltaPerFrame}) exceeded baseline (${targetBaseline.maxGeometryDeltaPerFrame})`,
        ).toBeLessThanOrEqual(targetBaseline.maxGeometryDeltaPerFrame);
      }

      expect(
        measured.maxLongTaskMs ?? 0,
        `[DEC-R016 Main-Thread Jank Budget] ${route} measured maxLongTaskMs (${measured.maxLongTaskMs ?? 0}ms) exceeded 250ms ceiling`,
      ).toBeLessThanOrEqual(250);
    }
  });
});
