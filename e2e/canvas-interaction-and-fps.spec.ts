/// <reference lib="dom" />
import { test, expect } from 'playwright/test';
import { equatorialCartesianToGalactic } from '../src/utils/astroCoordinates';
import {
  expectTelemetryTupleWithin,
  getSafeCanvasCenter,
  getViewOffsetPx,
} from './helpers/safeCanvasCenter';

test.describe('3D Canvas Interaction & FPS Telemetry', () => {
  test('pointer hit-test confirms canvas receives pointer events at stage center without overlay occlusion', async ({
    page,
  }) => {
    await page.goto('/neighbourhood');

    const rootHost = page.locator('[data-testid="root-canvas-host"]');
    await expect(rootHost).toBeVisible({ timeout: 15_000 });
    const canvas = rootHost.locator('canvas');
    await expect(canvas).toBeVisible({ timeout: 15_000 });

    const { x: cx, y: cy } = await getSafeCanvasCenter(page, 400);

    const hit = await page.evaluate(
      ({ x, y }) => {
        const el = document.elementFromPoint(x, y);
        return {
          tagName: el?.tagName.toLowerCase(),
          isInsideRootCanvasHost: Boolean(el?.closest('[data-testid="root-canvas-host"]')),
        };
      },
      { x: cx, y: cy },
    );

    expect(hit.tagName).toBe('canvas');
    expect(hit.isInsideRootCanvasHost).toBe(true);
  });

  test('orbit drag (left-button drag) updates camera position telemetry', async ({ page }) => {
    await page.goto('/neighbourhood');

    const rootHost = page.locator('[data-testid="root-canvas-host"]');
    await expect(rootHost).toBeVisible({ timeout: 15_000 });
    const canvas = rootHost.locator('canvas');
    await expect(canvas).toBeVisible({ timeout: 15_000 });

    // Wait until GalacticCameraController mounts and syncs the initial galactic pose
    await expect(rootHost).not.toHaveAttribute('data-camera-pos', '0.00,0.00,10.00', { timeout: 15_000 });
    await expect(rootHost).toHaveAttribute('data-camera-dist', '28.00', { timeout: 15_000 });
    const initialPos = await rootHost.getAttribute('data-camera-pos');
    expect(initialPos).toBeTruthy();

    const { x: cx, y: cy } = await getSafeCanvasCenter(page, 400);

    // Perform left-button orbit drag gesture
    await page.mouse.move(cx, cy);
    await page.mouse.down({ button: 'left' });
    await page.mouse.move(cx + 120, cy + 60, { steps: 10 });
    await page.mouse.up({ button: 'left' });

    // Verify telemetry attribute data-camera-pos updated
    await expect(rootHost).not.toHaveAttribute('data-camera-pos', initialPos!);
  });

  test('pan drag (right-button drag) updates camera target telemetry', async ({ page }) => {
    await page.goto('/neighbourhood');

    const rootHost = page.locator('[data-testid="root-canvas-host"]');
    await expect(rootHost).toBeVisible({ timeout: 15_000 });
    const canvas = rootHost.locator('canvas');
    await expect(canvas).toBeVisible({ timeout: 15_000 });

    await expect(rootHost).not.toHaveAttribute('data-camera-pos', '0.00,0.00,10.00', { timeout: 15_000 });
    await expect(rootHost).toHaveAttribute('data-camera-dist', '28.00', { timeout: 15_000 });
    await expect(rootHost).toHaveAttribute('data-camera-target', /.+/);
    const initialTarget = await rootHost.getAttribute('data-camera-target');
    expect(initialTarget).toBeTruthy();

    const { x: cx, y: cy } = await getSafeCanvasCenter(page, 400);

    // Perform right-button pan drag gesture
    await page.mouse.move(cx, cy);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(cx + 100, cy + 50, { steps: 10 });
    await page.mouse.up({ button: 'right' });

    // Verify telemetry attribute data-camera-target updated
    await expect(rootHost).not.toHaveAttribute('data-camera-target', initialTarget!);
  });

  test('wheel zoom decreases camera focal distance telemetry', async ({ page }) => {
    await page.goto('/neighbourhood');

    const rootHost = page.locator('[data-testid="root-canvas-host"]');
    await expect(rootHost).toBeVisible({ timeout: 15_000 });
    const canvas = rootHost.locator('canvas');
    await expect(canvas).toBeVisible({ timeout: 15_000 });

    await expect(rootHost).not.toHaveAttribute('data-camera-pos', '0.00,0.00,10.00', { timeout: 15_000 });
    await expect(rootHost).toHaveAttribute('data-camera-dist', '28.00', { timeout: 15_000 });
    const initialDistStr = await rootHost.getAttribute('data-camera-dist');
    expect(initialDistStr).toBeTruthy();
    const initialDist = parseFloat(initialDistStr!);

    const { x: cx, y: cy } = await getSafeCanvasCenter(page, 400);

    // Scroll up (negative deltaY) to zoom in
    await page.mouse.move(cx, cy);
    await page.mouse.wheel(0, -400);

    // Verify focal distance decreases
    await expect
      .poll(
        async () => {
          const distStr = await rootHost.getAttribute('data-camera-dist');
          return parseFloat(distStr ?? '0');
        },
        { timeout: 5_000 },
      )
      .toBeLessThan(initialDist);
  });

  test('3D raycast tap / click selection at canvas center selects Sol and opens Details panel', async ({
    page,
  }) => {
    // Navigate at dist=10 pc so aperture active count (~20 stars) remains well within the desktop active cutoff (<= 96)
    await page.goto('/neighbourhood?dist=10');

    const rootHost = page.locator('[data-testid="root-canvas-host"]');
    await expect(rootHost).toBeVisible({ timeout: 15_000 });
    const canvas = rootHost.locator('canvas');
    await expect(canvas).toBeVisible({ timeout: 15_000 });

    // Ensure GalacticCameraController and nearby star hydration have settled before raycast click
    await expect(rootHost).not.toHaveAttribute('data-camera-pos', '0.00,0.00,10.00', { timeout: 15_000 });
    await expect(
      page.getByRole('region', { name: 'Galactic Systems' }).getByRole('link', { name: 'Sol' }),
    ).toBeVisible({ timeout: 15_000 });

    const { x: cx, y: cy } = await getSafeCanvasCenter(page, 400);

    // Wait until Sol's 3D hit-area responds to pointer hover before clicking
    await expect
      .poll(
        async () => {
          await page.mouse.move(cx + 1, cy + 1);
          await page.mouse.move(cx, cy);
          return page.evaluate(() => document.body.style.cursor);
        },
        { timeout: 10_000 },
      )
      .toBe('pointer');

    // Click at the exact canvas center where Sol [0, 0, 0] is projected
    await page.mouse.click(cx, cy);

    // Verify URL updates to include focus=sol
    await expect(page).toHaveURL(/focus=sol/, { timeout: 10_000 });

    // Verify Details panel opens and displays Sol
    const detailsPane = page.getByRole('complementary', { name: 'Details' });
    await expect(detailsPane).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('details-peek-name')).toHaveText('Sol');
  });

  test('frame rate telemetry measures active rendering (FPS > 10) during live orbit drag gesture', async ({
    page,
  }) => {
    await page.goto('/neighbourhood');

    const rootHost = page.locator('[data-testid="root-canvas-host"]');
    await expect(rootHost).toBeVisible({ timeout: 15_000 });
    const canvas = rootHost.locator('canvas');
    await expect(canvas).toBeVisible({ timeout: 15_000 });

    const { x: cx, y: cy } = await getSafeCanvasCenter(page, 400);

    // Start requestAnimationFrame timestamp recording in the browser context
    await page.evaluate(() => {
      (window as unknown as { __rafTimestamps: number[]; __rafRunning: boolean }).__rafTimestamps = [];
      (window as unknown as { __rafTimestamps: number[]; __rafRunning: boolean }).__rafRunning = true;
      function recordFrame(now: number) {
        const state = window as unknown as { __rafTimestamps: number[]; __rafRunning: boolean };
        if (!state.__rafRunning) return;
        state.__rafTimestamps.push(now);
        requestAnimationFrame(recordFrame);
      }
      requestAnimationFrame(recordFrame);
    });

    // Perform continuous orbit drag gesture across ~1,000ms
    await page.mouse.move(cx, cy);
    await page.mouse.down({ button: 'left' });
    const radius = 80;
    const steps = 30;
    for (let i = 0; i < steps; i++) {
      const angle = (i / steps) * Math.PI * 2;
      await page.mouse.move(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
      await page.waitForTimeout(30);
    }
    await page.mouse.up({ button: 'left' });

    // Stop recording and compute FPS, mean frame time, and p95 frame time
    const stats = await page.evaluate(() => {
      const state = window as unknown as { __rafTimestamps: number[]; __rafRunning: boolean };
      state.__rafRunning = false;
      const timestamps = state.__rafTimestamps;
      if (timestamps.length < 2) {
        return { fps: 0, meanFrameTime: 0, p95FrameTime: 0, frameCount: timestamps.length, totalDuration: 0 };
      }
      const deltas: number[] = [];
      for (let i = 1; i < timestamps.length; i++) {
        deltas.push(timestamps[i] - timestamps[i - 1]);
      }
      const totalDuration = timestamps[timestamps.length - 1] - timestamps[0];
      const fps = (deltas.length / totalDuration) * 1000;
      const meanFrameTime = totalDuration / deltas.length;

      const sortedDeltas = [...deltas].sort((a, b) => a - b);
      const p95Index = Math.min(
        sortedDeltas.length - 1,
        Math.floor(sortedDeltas.length * 0.95),
      );
      const p95FrameTime = sortedDeltas[p95Index];

      return {
        fps,
        meanFrameTime,
        p95FrameTime,
        frameCount: deltas.length,
        totalDuration,
      };
    });

    console.log(
      `[FPS Telemetry] Measured: ${stats.fps.toFixed(1)} FPS | Mean Frame Time: ${stats.meanFrameTime.toFixed(2)}ms | p95 Frame Time: ${stats.p95FrameTime.toFixed(2)}ms (${stats.frameCount} frames over ${stats.totalDuration.toFixed(0)}ms)`,
    );

    expect(stats.fps).toBeGreaterThan(10);
  });

  test('touch hygiene and mobile gestures: overscroll-behavior is none, user-select is none, and tap highlight is transparent', async ({
    page,
  }) => {
    await page.goto('/neighbourhood');

    const rootHost = page.locator('[data-testid="root-canvas-host"]');
    await expect(rootHost).toBeVisible({ timeout: 15_000 });

    const styles = await page.evaluate(() => {
      const bodyStyle = window.getComputedStyle(document.body);
      const host = document.querySelector('[data-testid="root-canvas-host"]');
      const hostStyle = host ? window.getComputedStyle(host) : null;
      type WebKitStyle = CSSStyleDeclaration & { webkitTapHighlightColor?: string };
      return {
        bodyOverscroll: bodyStyle.overscrollBehavior,
        bodyUserSelect: bodyStyle.userSelect,
        bodyTapHighlight: (bodyStyle as WebKitStyle).webkitTapHighlightColor,
        hostOverscroll: hostStyle?.overscrollBehavior,
        hostUserSelect: hostStyle?.userSelect,
        hostTapHighlight: hostStyle ? (hostStyle as WebKitStyle).webkitTapHighlightColor : null,
      };
    });

    expect(styles.bodyOverscroll).toBe('none');
    expect(styles.bodyUserSelect).toBe('none');
    expect(styles.bodyTapHighlight).toBe('rgba(0, 0, 0, 0)');

    expect(styles.hostOverscroll).toBe('none');
    expect(styles.hostUserSelect).toBe('none');
    expect(styles.hostTapHighlight).toBe('rgba(0, 0, 0, 0)');
  });

  test('focusing a non-Sol star system renders Details link to its own system and navigating renders the star scene', async ({
    page,
  }) => {
    await page.goto('/neighbourhood?focus=tau-ceti');

    const detailsPane = page.getByRole('complementary', { name: 'Details' });
    await expect(detailsPane).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('details-peek-name')).toHaveText('Tau Ceti');

    // Details action link pointing to /system/tau-ceti (located in partial detent section)
    const systemLink = page.getByTestId('details-button-system-details');
    if (!await systemLink.isVisible()) {
      const handle = page.locator('[data-testid$="-detent-sheet-handle"], [data-testid="details-peek-header"]').first();
      if (await handle.isVisible()) {
        await handle.click();
      }
    }
    await expect(systemLink).toBeVisible({ timeout: 10_000 });
    const href = await systemLink.getAttribute('href');
    expect(href).toContain('/system/tau-ceti');
    expect(href).not.toContain('/system/sol');

    // Click the system details link
    await systemLink.click();
    await expect(page).toHaveURL(/\/system\/tau-ceti/);

    // Breadcrumb navigation contains 'Tau Ceti' and does not contain 'Sol'
    const breadcrumbs = page.getByRole('navigation', { name: /breadcrumb/i });
    await expect(breadcrumbs).toBeVisible({ timeout: 15_000 });
    await expect(breadcrumbs).toHaveText(/Tau Ceti/i);
    expect(await breadcrumbs.textContent()).not.toContain('Sol');

    // Verify 3D canvas stage is mounted and active
    const rootHost = page.locator('[data-testid="root-canvas-host"]');
    await expect(rootHost).toBeVisible();
    const canvas = rootHost.locator('canvas');
    await expect(canvas).toBeVisible();

    let cx = 0;
    let cy = 0;

    // Wait until SystemScene settles optical view-offset and mounts Tau Ceti's 3D hit-area at safe centre
    await expect
      .poll(
        async () => {
          const center = await getSafeCanvasCenter(page);
          cx = center.x;
          cy = center.y;
          await page.mouse.move(cx + 1, cy + 1);
          await page.mouse.move(cx, cy);
          return page.evaluate(() => document.body.style.cursor);
        },
        { timeout: 15_000 },
      )
      .toBe('pointer');

    // Click the centre of the 3D canvas on /system/tau-ceti to raycast-select the central star in SystemScene
    await page.mouse.click(cx, cy);

    // Assert details-peek-name displays Tau Ceti (proving SystemScene rendered Tau Ceti at [0, 0, 0] and not Sol)
    await expect(page.getByTestId('details-peek-name')).toHaveText(/Tau Ceti/i, { timeout: 10_000 });
  });

  test('searching for a star and clicking the result focuses the star and opens DetailsPanel', async ({
    page,
  }) => {
    await page.goto('/neighbourhood');

    const rootHost = page.locator('[data-testid="root-canvas-host"]');
    await expect(rootHost).toBeVisible({ timeout: 15_000 });
    const canvas = rootHost.locator('canvas');
    await expect(canvas).toBeVisible({ timeout: 15_000 });

    // Initial camera target should be at Sol (0, 0, 0)
    await expect(rootHost).toHaveAttribute('data-camera-target', /0\.00,\s*0\.00,\s*0\.00/);

    // Locate the search input
    const searchInput = page.getByRole('searchbox', { name: /search query/i });
    await expect(searchInput).toBeVisible({ timeout: 10_000 });
    await searchInput.fill('Tau Ceti');

    // Wait for search result to appear and click it
    const tauCetiResultLink = page
      .getByTestId('search-results-group-stars')
      .getByRole('link', { name: /Tau Ceti/ })
      .first();
    await expect(tauCetiResultLink).toBeVisible({ timeout: 10_000 });
    await tauCetiResultLink.click();

    // Verify URL updates to include focus=tau-ceti
    await expect(page).toHaveURL(/focus=tau-ceti/);

    // Verify DetailsPanel is visible and details-peek-name has text 'Tau Ceti'
    const peekName = page.getByTestId('details-peek-name');
    await expect(peekName).toBeVisible({ timeout: 10_000 });
    await expect(peekName).toHaveText(/Tau Ceti/i);

    // Verify data-camera-target updates to Tau Ceti's Galactic coordinates (-1.03, 0.13, -3.50)
    await expect(rootHost).toHaveAttribute('data-camera-target', /-1\.03,\s*0\.1[23],\s*-3\.(49|50)/, {
      timeout: 10_000,
    });

    // At dist=10 (where nearby star reticles are active), search for Sirius, click the search result,
    // and then click Sol [0, 0, 0] on the 3D canvas (which projects to the open centre-right of the stage)
    await page.goto('/neighbourhood?dist=10');
    await expect(rootHost).toBeVisible({ timeout: 15_000 });
    await expect(canvas).toBeVisible({ timeout: 15_000 });
    await expect(rootHost).toHaveAttribute('data-camera-dist', '10.00', { timeout: 10_000 });
    await expect(searchInput).toBeVisible({ timeout: 10_000 });
    await searchInput.fill('Sirius');
    const siriusResultLink = page
      .getByTestId('search-results-group-stars')
      .getByRole('link', { name: /Sirius/ })
      .first();
    await expect(siriusResultLink).toBeVisible({ timeout: 10_000 });
    await siriusResultLink.click();

    await expect(peekName).toHaveText(/Sirius/i, { timeout: 10_000 });
    await expect(rootHost).toHaveAttribute('data-camera-target', /-1\.7[67],\s*-1\.91,\s*-0\.4[01]/);
    await expect(rootHost).toHaveAttribute('data-camera-pos', /.+/);

    // Wait for frame render and camera settlement
    await page.evaluate(() => {
      return new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      });
    });
    await page.waitForTimeout(450);

    const resolveSolPoint = async (): Promise<{ x: number; y: number } | null> => {
      const canvasBox = await canvas.boundingBox();
      const targetAttr = await rootHost.getAttribute('data-camera-target');
      const posAttr = await rootHost.getAttribute('data-camera-pos');
      if (!canvasBox || !targetAttr || !posAttr) {
        return null;
      }
      const { ox, oy } = await getViewOffsetPx(page);
      const [tX, tY, tZ] = targetAttr.split(',').map(Number);
      const [pX, pY, pZ] = posAttr.split(',').map(Number);
      let zx = pX - tX;
      let zy = pY - tY;
      let zz = pZ - tZ;
      const zLen = Math.hypot(zx, zy, zz) || 1;
      zx /= zLen;
      zy /= zLen;
      zz /= zLen;
      let xx = -zy;
      let xy = zx;
      const xLen = Math.hypot(xx, xy) || 1;
      xx /= xLen;
      xy /= xLen;
      const yx = -zz * xy;
      const yy = zz * xx;
      const yz = zx * xy - zy * xx;
      const dx = -pX;
      const dy = -pY;
      const dz = -pZ;
      const xCam = dx * xx + dy * xy;
      const yCam = dx * yx + dy * yy + dz * yz;
      const zCam = -(dx * zx + dy * zy + dz * zz);
      const aspect = canvasBox.width / canvasBox.height;
      const tanFov = Math.tan(((45 / 2) * Math.PI) / 180);
      const ndcX = xCam / (zCam * tanFov * aspect);
      const ndcY = yCam / (zCam * tanFov);
      return {
        x: canvasBox.x + (ndcX * 0.5 + 0.5) * canvasBox.width - ox,
        y: canvasBox.y + (-ndcY * 0.5 + 0.5) * canvasBox.height - oy,
      };
    };

    const lastSolPt: { current: { x: number; y: number } | null } = { current: null };
    await expect
      .poll(
        async () => {
          const solPt = await resolveSolPoint();
          if (!solPt) {
            return '';
          }
          lastSolPt.current = solPt;
          await page.mouse.move(solPt.x + 1, solPt.y + 1);
          await page.mouse.move(solPt.x, solPt.y);
          return page.evaluate(() => document.body.style.cursor);
        },
        { timeout: 10_000 },
      )
      .toBe('pointer');
    if (!lastSolPt.current) {
      throw new Error('Missing projected Sol coordinates');
    }
    await page.mouse.click(lastSolPt.current.x, lastSolPt.current.y);

    // Clicking Sol on the canvas after searching Sirius focuses Sol without jumping/recentering camera
    await expect(peekName).toHaveText(/^Sol$/i, { timeout: 10_000 });
    await expect(rootHost).toHaveAttribute('data-camera-target', /-1\.7[67],\s*-1\.91,\s*-0\.4[01]/);
  });

  test('navigating from neighbourhood to system view and back via breadcrumbs or browser back preserves neighbourhood camera zoom and position', async ({
    page,
  }) => {
    await page.goto('/neighbourhood?focus=tau-ceti');

    const rootHost = page.locator('[data-testid="root-canvas-host"]');
    await expect(rootHost).toBeVisible({ timeout: 15_000 });
    const canvas = rootHost.locator('canvas');
    await expect(canvas).toBeVisible({ timeout: 15_000 });

    // Wait for camera telemetry attributes to be populated
    await expect(rootHost).toHaveAttribute('data-camera-pos', /.+/);
    await expect(rootHost).toHaveAttribute('data-camera-target', /-1\.03/);

    const { x: cx, y: cy } = await getSafeCanvasCenter(page, 400);

    // Orbit-drag to modify position
    await page.mouse.move(cx, cy);
    await page.mouse.down({ button: 'left' });
    await page.mouse.move(cx + 80, cy + 40, { steps: 8 });
    await page.mouse.up({ button: 'left' });

    // Wheel-zoom to modify focal distance
    await page.mouse.move(cx, cy);
    await page.mouse.wheel(0, -300);

    // Expand DetailsPanel if needed and wait for systemLink to become visible
    const systemLink = page.getByTestId('details-button-system-details');
    if (!(await systemLink.isVisible())) {
      const peekHeader = page.getByTestId('details-panel-heading');
      if (await peekHeader.isVisible()) {
        await peekHeader.click();
      }
    }
    await expect(systemLink).toBeVisible({ timeout: 10_000 });

    // Wait until OrbitControls damping settles completely (3 consecutive matching 150ms samples)
    let consecutiveMatches = 0;
    let prevSample = '';
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(150);
      const currentSample = `${await rootHost.getAttribute('data-camera-pos')}|${await rootHost.getAttribute('data-camera-dist')}`;
      if (currentSample === prevSample && currentSample.length > 5) {
        consecutiveMatches++;
        if (consecutiveMatches >= 3) {
          break;
        }
      } else {
        consecutiveMatches = 0;
      }
      prevSample = currentSample;
    }

    // Record modified neighbourhood camera telemetry right before navigating
    const modifiedPos = await rootHost.getAttribute('data-camera-pos');
    const modifiedTarget = await rootHost.getAttribute('data-camera-target');
    const modifiedDist = await rootHost.getAttribute('data-camera-dist');
    expect(modifiedPos).toBeTruthy();
    expect(modifiedTarget).toBeTruthy();
    expect(modifiedDist).toBeTruthy();

    await systemLink.click();
    await expect(page).toHaveURL(/\/system\/tau-ceti/);
    await expect(page.getByTestId('system-view-root')).toBeVisible({ timeout: 10_000 });
    await expect(rootHost).toHaveAttribute('data-camera-target', '0.00,0.00,0.00', { timeout: 10_000 });

    // Return to Neighbourhood via Breadcrumbs link
    const neighbourhoodBreadcrumbLink = page
      .getByTestId('breadcrumb-link')
      .filter({ hasText: 'Neighbourhood' });
    await expect(neighbourhoodBreadcrumbLink).toBeVisible({ timeout: 10_000 });
    await neighbourhoodBreadcrumbLink.click();

    // Verify URL retains focus=tau-ceti
    await expect(page).toHaveURL(/\/neighbourhood.*focus=tau-ceti/);

    // Verify neighbourhood camera values match the pre-navigation modified telemetry within float rounding epsilon
    await expect
      .poll(
        async () => {
          const pos = await rootHost.getAttribute('data-camera-pos');
          const target = await rootHost.getAttribute('data-camera-target');
          const dist = await rootHost.getAttribute('data-camera-dist');
          try {
            expectTelemetryTupleWithin(pos, modifiedPos!, 0.05);
            expectTelemetryTupleWithin(target, modifiedTarget!, 0.05);
            expectTelemetryTupleWithin(dist, modifiedDist!, 0.05);
            return true;
          } catch {
            return false;
          }
        },
        { timeout: 10_000 },
      )
      .toBe(true);

    // Now navigate to /system/tau-ceti again and verify browser back (page.goBack()) restoration
    await expect(systemLink).toBeVisible({ timeout: 10_000 });
    await systemLink.click();
    await expect(page).toHaveURL(/\/system\/tau-ceti/);
    await expect(page.getByTestId('system-view-root')).toBeVisible({ timeout: 10_000 });
    await expect(rootHost).toHaveAttribute('data-camera-target', '0.00,0.00,0.00', { timeout: 10_000 });

    await page.goBack();
    await expect(page).toHaveURL(/\/neighbourhood.*focus=tau-ceti/);

    // Verify telemetry restored cleanly after browser back
    await expect
      .poll(
        async () => {
          const pos = await rootHost.getAttribute('data-camera-pos');
          const target = await rootHost.getAttribute('data-camera-target');
          const dist = await rootHost.getAttribute('data-camera-dist');
          try {
            expectTelemetryTupleWithin(pos, modifiedPos!, 0.05);
            expectTelemetryTupleWithin(target, modifiedTarget!, 0.05);
            expectTelemetryTupleWithin(dist, modifiedDist!, 0.05);
            return true;
          } catch {
            return false;
          }
        },
        { timeout: 10_000 },
      )
      .toBe(true);
  });

  test('visual stability invariants: no initial-load label flash on default /neighbourhood and no label flicker or reflow on click/tap in /neighbourhood?dist=10', async ({
    page,
  }) => {
    // 1. No initial-load label/reticle flash on /neighbourhood:
    // Install initScript to track any entity labels mounted and removed during the first 1,500ms
    await page.addInitScript(() => {
      const mounted = new Set<string>();
      const flashed = new Set<string>();
      (window as unknown as { __initialLabelHistory: { mounted: Set<string>; flashed: Set<string> } }).__initialLabelHistory = {
        mounted,
        flashed,
      };

      const observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
          for (const node of Array.from(m.addedNodes)) {
            if (node instanceof HTMLElement) {
              const testId = node.getAttribute('data-testid');
              if (testId && testId.startsWith('entity-label-')) {
                mounted.add(testId);
              }
              const childLabels = node.querySelectorAll('[data-testid^="entity-label-"]');
              childLabels.forEach((el) => {
                const id = el.getAttribute('data-testid');
                if (id) mounted.add(id);
              });
            }
          }
          for (const node of Array.from(m.removedNodes)) {
            if (node instanceof HTMLElement) {
              const testId = node.getAttribute('data-testid');
              if (testId && testId.startsWith('entity-label-')) {
                if (mounted.has(testId)) flashed.add(testId);
              }
              const childLabels = node.querySelectorAll('[data-testid^="entity-label-"]');
              childLabels.forEach((el) => {
                const id = el.getAttribute('data-testid');
                if (id && mounted.has(id)) flashed.add(id);
              });
            }
          }
        }
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
    });

    await page.goto('/neighbourhood');
    const rootHost = page.locator('[data-testid="root-canvas-host"]');
    await expect(rootHost).toBeVisible({ timeout: 15_000 });
    const canvas = rootHost.locator('canvas');
    await expect(canvas).toBeVisible({ timeout: 15_000 });

    await page.waitForTimeout(1500);

    const flashStats = await page.evaluate(() => {
      const hist = (window as unknown as {
        __initialLabelHistory?: { mounted: Set<string>; flashed: Set<string> };
      }).__initialLabelHistory;
      return {
        mountedCount: hist ? hist.mounted.size : 0,
        flashedCount: hist ? hist.flashed.size : 0,
        flashedIds: hist ? Array.from(hist.flashed) : [],
      };
    });
    expect(flashStats.flashedCount).toBe(0);

    // 2. No label flicker, position jump, or box dimension reflow when hovering/clicking/tapping on /neighbourhood?dist=10:
    await page.goto('/neighbourhood?dist=10');
    const hostDist10 = page.locator('[data-testid="root-canvas-host"]');
    await expect(hostDist10).toBeVisible({ timeout: 15_000 });
    const canvasDist10 = hostDist10.locator('canvas');
    await expect(canvasDist10).toBeVisible({ timeout: 15_000 });

    // Wait for GalacticCameraController to settle at dist=10 (prevents hitting foreground 61 Cygni at dist=28)
    await expect(hostDist10).toHaveAttribute('data-camera-dist', '10.00', { timeout: 10_000 });

    // Wait for 2 animation frames + 300ms for sector hydration to settle
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              setTimeout(resolve, 300);
            });
          });
        }),
    );

    const { x: cx10, y: cy10 } = await getSafeCanvasCenter(page, 400);

    // Install MutationObserver + rAF sampler on document.body to record occluded="true", label removal, Frame 1 vs Frame 2 position, and selected vs focused dimensions
    await page.evaluate(() => {
      const state = {
        occludedTrueCount: 0,
        labelRemovedCount: 0,
        mounted: false,
        frameRects: [] as Array<{ state: string; left: number; top: number; width: number; height: number }>,
      };
      (window as unknown as { __solFlickerStats: typeof state }).__solFlickerStats = state;

      let rafActive = true;
      const sampleLoop = () => {
        if (!rafActive) return;
        const inner = document.querySelector('[data-testid="entity-label-inner-sol"]') as HTMLElement | null;
        if (inner) {
          state.mounted = true;
          const r = inner.getBoundingClientRect();
          if (r.width > 0 && state.frameRects.length < 15) {
            state.frameRects.push({
              state: inner.getAttribute('data-state') ?? '',
              left: Math.round(r.left),
              top: Math.round(r.top),
              width: Math.round(r.width),
              height: Math.round(r.height),
            });
          }
        }
        requestAnimationFrame(sampleLoop);
      };
      requestAnimationFrame(sampleLoop);
      (window as unknown as { __stopSolRaf?: () => void }).__stopSolRaf = () => {
        rafActive = false;
      };

      const observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.type === 'attributes' && m.attributeName === 'data-occluded') {
            const target = m.target as HTMLElement;
            if (
              target.getAttribute('data-testid') === 'entity-label-inner-sol' &&
              target.getAttribute('data-occluded') === 'true'
            ) {
              state.occludedTrueCount++;
            }
          } else if (m.type === 'childList') {
            for (const node of Array.from(m.removedNodes)) {
              if (node instanceof HTMLElement) {
                const testId = node.getAttribute('data-testid');
                if (
                  testId === 'entity-label-sol' ||
                  testId === 'entity-label-inner-sol' ||
                  node.querySelector('[data-testid="entity-label-inner-sol"]') ||
                  node.querySelector('[data-testid="entity-label-sol"]')
                ) {
                  if (state.mounted) {
                    state.labelRemovedCount++;
                  }
                }
              }
            }
          }
        }
      });

      observer.observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['data-occluded', 'data-state'],
      });
      (window as unknown as { __solObserver: MutationObserver }).__solObserver = observer;
    });

    // Hover Sol first (so we sample 'selected' frames) and then click Sol ('focused')
    await page.mouse.move(cx10, cy10);
    await page.waitForTimeout(80);
    await page.mouse.click(cx10, cy10);

    // Wait 400ms for state and URL transitions to settle
    await page.waitForTimeout(400);

    const solInner = page.locator('[data-testid="entity-label-inner-sol"]');
    await expect(solInner).toBeVisible({ timeout: 10_000 });
    await expect(solInner).toHaveAttribute('data-state', 'focused');
    await expect(solInner).toHaveAttribute('data-occluded', 'false');

    const flickerStats = await page.evaluate(() => {
      const obs = (window as unknown as { __solObserver?: MutationObserver }).__solObserver;
      obs?.disconnect();
      (window as unknown as { __stopSolRaf?: () => void }).__stopSolRaf?.();
      return (
        (window as unknown as {
          __solFlickerStats?: {
            occludedTrueCount: number;
            labelRemovedCount: number;
            frameRects: Array<{ state: string; left: number; top: number; width: number; height: number }>;
          };
        }).__solFlickerStats ?? {
          occludedTrueCount: 0,
          labelRemovedCount: 0,
          frameRects: [],
        }
      );
    });

    expect(flickerStats.occludedTrueCount).toBe(0);
    expect(flickerStats.labelRemovedCount).toBe(0);
    expect(flickerStats.frameRects.length).toBeGreaterThanOrEqual(2);
    const firstRect = flickerStats.frameRects[0]!;
    let prevRect = firstRect;
    let horizontalDirection = 0;
    for (const rect of flickerStats.frameRects) {
      expect(rect.width).toBe(firstRect.width);
      expect(rect.height).toBe(firstRect.height);
      const stepX = rect.left - prevRect.left;
      if (Math.abs(stepX) > 1) {
        const sign = Math.sign(stepX);
        if (horizontalDirection === 0) {
          horizontalDirection = sign;
        } else {
          expect(sign).toBe(horizontalDirection);
        }
      }
      expect(Math.abs(rect.top - firstRect.top)).toBeLessThanOrEqual(2);
      prevRect = rect;
    }

    // 3. Canvas click on non-Sol star does not jump camera target, and label remains visible
    // Get fresh safe optical centre and bounding box now that Details panel is open
    const { x: curCx, y: curCy, box: activeCanvasBox } = await getSafeCanvasCenter(page, 400);

    // Perform a small pan drag to move camera target away from [0, 0, 0]
    await page.mouse.move(curCx, curCy);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(curCx + 40, curCy + 30, { steps: 5 });
    await page.mouse.up({ button: 'right' });

    // Wait until OrbitControls damping settles completely
    let consecutiveMatches = 0;
    let prevSample = '';
    for (let i = 0; i < 30; i++) {
      await page.waitForTimeout(100);
      const currentSample = `${await hostDist10.getAttribute('data-camera-pos')}|${await hostDist10.getAttribute('data-camera-target')}`;
      if (currentSample === prevSample && currentSample.length > 5) {
        consecutiveMatches++;
        if (consecutiveMatches >= 5) {
          break;
        }
      } else {
        consecutiveMatches = 0;
      }
      prevSample = currentSample;
    }

    const targetAfterPan = await hostDist10.getAttribute('data-camera-target');
    const posAfterPan = await hostDist10.getAttribute('data-camera-pos');
    expect(targetAfterPan).toBeTruthy();
    expect(posAfterPan).toBeTruthy();

    const [tX, tY, tZ] = targetAfterPan!.split(',').map(Number);
    const [pX, pY, pZ] = posAfterPan!.split(',').map(Number);

    const nonSolCandidates: Array<{ id: string; name: string; pos: [number, number, number] }> = [
      { id: 'hip-32349', name: 'Sirius', pos: equatorialCartesianToGalactic(-0.494, 2.477, -0.759) },
      { id: 'gaia-2452378776434477184', name: 'Tau Ceti', pos: equatorialCartesianToGalactic(3.154, 1.539, -1.002) },
      { id: 'hip-71683', name: 'Rigil Kentaurus', pos: equatorialCartesianToGalactic(-0.495, -0.414, -1.157) },
    ];

    const { ox: panOx, oy: panOy } = await getViewOffsetPx(page);

    const projectStar = (starPos: [number, number, number]) => {
      // zAxis = normalize(cameraPos - cameraTarget)
      let zx = pX - tX;
      let zy = pY - tY;
      let zz = pZ - tZ;
      const zLen = Math.hypot(zx, zy, zz) || 1;
      zx /= zLen;
      zy /= zLen;
      zz /= zLen;

      // up is [0, 0, 1]
      let xx = -zy;
      let xy = zx;
      let xz = 0;
      const xLen = Math.hypot(xx, xy, xz) || 1;
      xx /= xLen;
      xy /= xLen;
      xz /= xLen;

      // yAxis = cross(zAxis, xAxis)
      const yx = zy * xz - zz * xy;
      const yy = zz * xx - zx * xz;
      const yz = zx * xy - zy * xx;

      // delta = starPos - cameraPos
      const dx = starPos[0] - pX;
      const dy = starPos[1] - pY;
      const dz = starPos[2] - pZ;

      const xCam = dx * xx + dy * xy + dz * xz;
      const yCam = dx * yx + dy * yy + dz * yz;
      const zCam = -(dx * zx + dy * zy + dz * zz);

      const aspect = activeCanvasBox!.width / activeCanvasBox!.height;
      const tanFov = Math.tan(((45 / 2) * Math.PI) / 180);
      const ndcX = xCam / (zCam * tanFov * aspect);
      const ndcY = yCam / (zCam * tanFov);

      return {
        x: activeCanvasBox.x + (ndcX * 0.5 + 0.5) * activeCanvasBox.width - panOx,
        y: activeCanvasBox.y + (-ndcY * 0.5 + 0.5) * activeCanvasBox.height - panOy,
      };
    };

    // Find the first candidate whose projected screen point directly hits the canvas without overlay obstruction
    let selectedStar: { id: string; name: string; pos: [number, number, number]; x: number; y: number } | null = null;
    for (const cand of nonSolCandidates) {
      const pt = projectStar(cand.pos);
      const isCanvasHit = await page.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y)?.tagName.toLowerCase() === 'canvas',
        { x: pt.x, y: pt.y },
      );
      if (isCanvasHit) {
        selectedStar = { ...cand, x: pt.x, y: pt.y };
        break;
      }
    }

    expect(selectedStar).not.toBeNull();

    await page.mouse.move(selectedStar!.x, selectedStar!.y);
    await page.mouse.click(selectedStar!.x, selectedStar!.y);

    await page.waitForTimeout(400);

    // Verify camera target did NOT jump to the first clicked star's coordinates
    const targetAfterFirstClick = await hostDist10.getAttribute('data-camera-target');
    expect(targetAfterFirstClick).toBeTruthy();
    const [click1X, click1Y, click1Z] = targetAfterFirstClick!.split(',').map(Number);
    expect(Math.hypot(click1X - tX, click1Y - tY, click1Z - tZ)).toBeLessThan(0.05);
    expect(
      Math.hypot(
        click1X - selectedStar!.pos[0],
        click1Y - selectedStar!.pos[1],
        click1Z - selectedStar!.pos[2],
      ),
    ).toBeGreaterThan(1.0);

    // Verify first clicked star's label is visible and focused 400ms after the click
    const firstClickedLabel = page.locator(`[data-testid="entity-label-inner-${selectedStar!.id}"]`);
    await expect(firstClickedLabel).toBeVisible({ timeout: 10_000 });
    await expect(firstClickedLabel).toHaveAttribute('data-occluded', 'false');
    await expect(firstClickedLabel).toHaveAttribute('data-state', 'focused');

    // 4. Sequential tap (click without prior hover) on a second active star must not flicker focus or jump camera
    let secondStar: { id: string; name: string; pos: [number, number, number]; x: number; y: number } | null = null;
    for (const cand of nonSolCandidates) {
      if (cand.id === selectedStar!.id) continue;
      const pt = projectStar(cand.pos);
      const isHit = await page.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y)?.tagName.toLowerCase() === 'canvas',
        { x: pt.x, y: pt.y },
      );
      if (isHit) {
        secondStar = { ...cand, x: pt.x, y: pt.y };
        break;
      }
    }

    if (secondStar) {
      await page.evaluate((starId) => {
        const state = {
          seenFocused: false,
          unfocusedAfterFocusedCount: 0,
          occludedAfterFocusedCount: 0,
          removedAfterFocusedCount: 0,
        };
        (window as unknown as { __secondStarFlickerStats: typeof state }).__secondStarFlickerStats = state;

        const innerTestId = `entity-label-inner-${starId}`;
        const outerTestId = `entity-label-${starId}`;

        const observer = new MutationObserver((mutations) => {
          const el = document.querySelector(`[data-testid="${innerTestId}"]`);
          if (el?.getAttribute('data-state') === 'focused') {
            state.seenFocused = true;
          }
          for (const m of mutations) {
            if (
              m.type === 'attributes' &&
              m.target instanceof HTMLElement &&
              m.target.getAttribute('data-testid') === innerTestId
            ) {
              const curState = m.target.getAttribute('data-state');
              if (curState === 'focused') {
                state.seenFocused = true;
              } else if (state.seenFocused && curState !== 'focused') {
                state.unfocusedAfterFocusedCount++;
              }
              if (state.seenFocused && m.target.getAttribute('data-occluded') === 'true') {
                state.occludedAfterFocusedCount++;
              }
            }
            if (m.type === 'childList' && state.seenFocused) {
              for (const node of Array.from(m.removedNodes)) {
                if (node instanceof HTMLElement) {
                  const tid = node.getAttribute('data-testid');
                  if (
                    tid === outerTestId ||
                    tid === innerTestId ||
                    node.querySelector(`[data-testid="${innerTestId}"]`)
                  ) {
                    state.removedAfterFocusedCount++;
                  }
                }
              }
            }
          }
        });

        observer.observe(document.body, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ['data-occluded', 'data-state'],
        });
        (window as unknown as { __secondStarObserver: MutationObserver }).__secondStarObserver = observer;
      }, secondStar.id);

      await page.mouse.click(secondStar.x, secondStar.y);
      await page.waitForTimeout(400);

      const secondClickedLabel = page.locator(`[data-testid="entity-label-inner-${secondStar.id}"]`);
      await expect(secondClickedLabel).toBeVisible({ timeout: 10_000 });
      await expect(secondClickedLabel).toHaveAttribute('data-occluded', 'false');
      await expect(secondClickedLabel).toHaveAttribute('data-state', 'focused');

      const secondFlickerStats = await page.evaluate(() => {
        const obs = (window as unknown as { __secondStarObserver?: MutationObserver }).__secondStarObserver;
        obs?.disconnect();
        return (window as unknown as {
          __secondStarFlickerStats?: {
            seenFocused: boolean;
            unfocusedAfterFocusedCount: number;
            occludedAfterFocusedCount: number;
            removedAfterFocusedCount: number;
          };
        }).__secondStarFlickerStats;
      });

      expect(secondFlickerStats?.seenFocused).toBe(true);
      expect(secondFlickerStats?.unfocusedAfterFocusedCount).toBe(0);
      expect(secondFlickerStats?.occludedAfterFocusedCount).toBe(0);
      expect(secondFlickerStats?.removedAfterFocusedCount).toBe(0);

      const targetAfterSecondClick = await hostDist10.getAttribute('data-camera-target');
      expect(targetAfterSecondClick).toBeTruthy();
      const [click2X, click2Y, click2Z] = targetAfterSecondClick!.split(',').map(Number);
      expect(Math.hypot(click2X - tX, click2Y - tY, click2Z - tZ)).toBeLessThan(0.05);
    }

    // 5. Touch tap sequence does NOT trigger intermediate 'selected' hover state or unmount flicker before 'focused':
    await page.goto('/neighbourhood?dist=10');
    await expect(hostDist10).toBeVisible({ timeout: 15_000 });
    await expect(canvasDist10).toBeVisible({ timeout: 15_000 });
    await expect(hostDist10).toHaveAttribute('data-camera-dist', '10.00', { timeout: 10_000 });
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              setTimeout(resolve, 300);
            });
          });
        }),
    );

    const { x: tapCx, y: tapCy } = await getSafeCanvasCenter(page, 450);

    await page.evaluate(
      async ({ x, y }) => {
        const states: string[] = [];
        let removedCount = 0;
        const obs = new MutationObserver((mutations) => {
          const el = document.querySelector('[data-testid="entity-label-inner-sol"]');
          const s = el?.getAttribute('data-state');
          if (s && states[states.length - 1] !== s) {
            states.push(s);
          }
          for (const m of mutations) {
            for (const node of Array.from(m.removedNodes)) {
              if (
                node instanceof HTMLElement &&
                (node.getAttribute('data-testid') === 'entity-label-sol' ||
                  node.getAttribute('data-testid') === 'entity-label-inner-sol' ||
                  node.querySelector('[data-testid="entity-label-inner-sol"]'))
              ) {
                removedCount++;
              }
            }
          }
        });
        obs.observe(document.body, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ['data-state'],
        });

        const targetEl = document.elementFromPoint(x, y) as HTMLElement | null;
        if (targetEl) {
          targetEl.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, clientX: x, clientY: y, pointerType: 'touch' }));
          targetEl.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: x, clientY: y, pointerType: 'touch' }));
          targetEl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y, pointerType: 'touch' }));
          await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
          targetEl.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: x, clientY: y, pointerType: 'touch' }));
          targetEl.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, clientX: x, clientY: y, pointerType: 'touch' }));
          targetEl.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false, clientX: x, clientY: y, pointerType: 'touch' }));
          await new Promise<void>((r) => requestAnimationFrame(() => r()));
          targetEl.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }));
        }
        await new Promise<void>((r) => setTimeout(r, 200));
        obs.disconnect();
        (window as unknown as { __touchTapStats: { states: string[]; removedCount: number } }).__touchTapStats = {
          states,
          removedCount,
        };
      },
      { x: tapCx, y: tapCy },
    );

    const touchTapStats = await page.evaluate(
      () => (window as unknown as { __touchTapStats: { states: string[]; removedCount: number } }).__touchTapStats,
    );
    expect(touchTapStats.states).toEqual(['focused']);
    expect(touchTapStats.removedCount).toBe(0);
  });

  test('navigating to guide and back preserves active aperture states and canvas selection', async ({
    page,
  }) => {
    await page.goto('/neighbourhood?dist=10');

    const rootHost = page.locator('[data-testid="root-canvas-host"]');
    await expect(rootHost).toBeVisible({ timeout: 15_000 });
    const canvas = rootHost.locator('canvas');
    await expect(canvas).toBeVisible({ timeout: 15_000 });
    await expect(rootHost).toHaveAttribute('data-camera-pos', /.+/);

    await page.waitForTimeout(400);

    // Navigate to Guide via ConsoleDock
    await page.getByTestId('console-dock-guide').click();
    await expect(page).toHaveURL(/\/guide/, { timeout: 10_000 });
    await expect(rootHost).toHaveAttribute('data-stage-inactive', 'true', { timeout: 10_000 });

    // Navigate back to Neighbourhood via ConsoleDock
    await page.getByTestId('console-dock-map').click();
    await expect(page).toHaveURL(/\/neighbourhood/, { timeout: 10_000 });
    await expect(rootHost).not.toHaveAttribute('data-stage-inactive', 'true', { timeout: 10_000 });

    const { x: cx, y: cy } = await getSafeCanvasCenter(page, 400);

    // Wait until Sol's 3D hit-area re-hydrates and responds to pointer hover
    await expect
      .poll(
        async () => {
          await page.mouse.move(cx + 1, cy + 1);
          await page.mouse.move(cx, cy);
          return page.evaluate(() => document.body.style.cursor);
        },
        { timeout: 10_000 },
      )
      .toBe('pointer');

    // Clicking Sol at canvas center must still select Sol and open Details panel
    await page.mouse.click(cx, cy);
    await expect(page).toHaveURL(/focus=sol/, { timeout: 10_000 });
    await expect(page.getByTestId('details-peek-name')).toHaveText('Sol', { timeout: 10_000 });
  });
});
