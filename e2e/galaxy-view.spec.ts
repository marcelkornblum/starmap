import { test, expect, type Page } from 'playwright/test';

async function parseCameraVector(raw: string | null): Promise<readonly [number, number, number]> {
  if (!raw) {
    throw new Error('Expected non-null camera vector attribute');
  }
  const parts = raw.split(',').map((part) => Number.parseFloat(part));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    throw new Error(`Invalid camera vector attribute: "${raw}"`);
  }
  return [parts[0], parts[1], parts[2]];
}

async function waitForGalaxyCanvasReady(page: Page): Promise<void> {
  await expect(page.getByTestId('galaxy-view-root')).toBeVisible({ timeout: 20_000 });
  const rootHost = page.getByTestId('root-canvas-host');
  await expect(rootHost).toBeVisible({ timeout: 20_000 });
  const canvas = rootHost.locator('canvas');
  await expect(canvas).toBeVisible({ timeout: 20_000 });
  await expect(canvas).toHaveAttribute('data-gl-draw-calls', /^[1-9]\d*$/, { timeout: 20_000 });
}

test.describe('Galaxy View E2E Contracts (Track 06)', () => {
  test.beforeEach(() => {
    test.setTimeout(60_000);
  });

  test('1. cold-loads /galaxy landing pose (28.00 kpc) and /galaxy?pose=solar-quadrant (10.50 kpc) with zero console or page errors', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/galaxy', { waitUntil: 'networkidle' });
    await waitForGalaxyCanvasReady(page);

    const rootHost = page.getByTestId('root-canvas-host');
    await expect
      .poll(async () => {
        const rawDist = await rootHost.getAttribute('data-camera-dist');
        return rawDist ? Number.parseFloat(rawDist) : Number.NaN;
      }, { timeout: 10_000 })
      .toBeCloseTo(28.0, 1);

    await page.goto('/galaxy?pose=solar-quadrant', { waitUntil: 'networkidle' });
    await waitForGalaxyCanvasReady(page);

    await expect
      .poll(async () => {
        const rawDist = await rootHost.getAttribute('data-camera-dist');
        return rawDist ? Number.parseFloat(rawDist) : Number.NaN;
      }, { timeout: 10_000 })
      .toBeCloseTo(10.5, 1);

    const target = await parseCameraVector(await rootHost.getAttribute('data-camera-target'));
    expect(Math.abs(target[0] - 0.4)).toBeLessThan(0.15);
    expect(Math.abs(target[1] - 0.2)).toBeLessThan(0.15);
    expect(Math.abs(target[2])).toBeLessThan(0.15);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('2. restores URL camera query (?center=x,y,z&dist=d) on cold load and replaces ?center=sol with numeric coords on right-button pan', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/galaxy?center=1.5,-2.0,0.1&dist=6.5', { waitUntil: 'networkidle' });
    await waitForGalaxyCanvasReady(page);

    const rootHost = page.getByTestId('root-canvas-host');
    await expect
      .poll(async () => {
        const rawDist = await rootHost.getAttribute('data-camera-dist');
        return rawDist ? Number.parseFloat(rawDist) : Number.NaN;
      }, { timeout: 10_000 })
      .toBeCloseTo(6.5, 1);

    const restoredTarget = await parseCameraVector(await rootHost.getAttribute('data-camera-target'));
    expect(restoredTarget[0]).toBeCloseTo(1.5, 1);
    expect(restoredTarget[1]).toBeCloseTo(-2.0, 1);
    expect(restoredTarget[2]).toBeCloseTo(0.1, 1);

    await page.goto('/galaxy?center=sol', { waitUntil: 'networkidle' });
    await waitForGalaxyCanvasReady(page);
    await expect(page).toHaveURL(/center=sol/);

    const canvas = rootHost.locator('canvas');
    const historyLengthBefore = await page.evaluate(() => window.history.length);
    const box = await canvas.boundingBox();
    if (!box) {
      throw new Error('Expected canvas bounding box');
    }

    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(cx + 120, cy + 60, { steps: 10 });
    await page.mouse.up({ button: 'right' });

    await expect(page).toHaveURL(/center=-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?/, {
      timeout: 10_000,
    });
    const historyLengthAfter = await page.evaluate(() => window.history.length);
    expect(historyLengthAfter).toBe(historyLengthBefore);
  });

  test('3. hydrates DetailsPanel dossiers for /galaxy?focus=perseus-arm (kpc/pc + confidence + Centre CTA) and /galaxy?focus=sol (Zoom to Neighbourhood)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/galaxy?focus=perseus-arm', { waitUntil: 'networkidle' });
    await waitForGalaxyCanvasReady(page);

    const detailsPanel = page.getByTestId('details-panel');
    await expect(detailsPanel).toBeVisible({ timeout: 15_000 });
    await expect(detailsPanel).toHaveAttribute('data-entity-id', 'perseus-arm');
    await expect(detailsPanel).toContainText(/Perseus/i);
    await expect(detailsPanel).toContainText(/(?:kpc|pc)/i);
    await expect(detailsPanel.getByTestId('confidence-pip-wrapper').first()).toBeVisible();
    await expect(detailsPanel.getByTestId('details-button-center')).toBeVisible();

    await page.goto('/galaxy?focus=sol', { waitUntil: 'networkidle' });
    await waitForGalaxyCanvasReady(page);

    await expect(detailsPanel).toBeVisible({ timeout: 15_000 });
    await expect(detailsPanel).toHaveAttribute('data-entity-id', 'sol');
    const zoomCta = detailsPanel.getByTestId('details-button-system-details');
    await expect(zoomCta).toBeVisible();
    await expect(zoomCta).toHaveText('Zoom to Neighbourhood');
    await expect(zoomCta).toHaveAttribute('href', /\/neighbourhood\?.*center=sol/);
  });

  test('4. routes SearchPanel selections cross-scale between /galaxy (Perseus Arm) and /neighbourhood (Tau Ceti)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/galaxy', { waitUntil: 'networkidle' });
    await waitForGalaxyCanvasReady(page);

    const searchInput = page.locator('#starmap-search-input');
    await expect(searchInput).toBeVisible();
    await searchInput.click();
    await page.keyboard.type('perseus');

    const galaxyResult = page.locator('[data-testid^="search-result-"][data-target-view="galaxy"]').first();
    await expect(galaxyResult).toBeVisible({ timeout: 15_000 });
    await galaxyResult.click();

    await expect(page).toHaveURL(/\/galaxy\?.*focus=/, { timeout: 15_000 });
    const detailsPanel = page.getByTestId('details-panel');
    await expect(detailsPanel).toBeVisible({ timeout: 15_000 });

    const clearBtn = page.getByTestId('search-clear-button');
    if (await clearBtn.isVisible()) {
      await clearBtn.click();
    } else {
      await searchInput.fill('');
    }
    await searchInput.click();
    await page.keyboard.type('tau ceti');

    const tauResult = page
      .locator('[data-testid^="search-result-"][data-target-view="neighbourhood"]')
      .filter({ hasText: /Tau Ceti/i })
      .first();
    await expect(tauResult).toBeVisible({ timeout: 15_000 });
    await tauResult.click();

    await expect(page).toHaveURL(/\/neighbourhood\?.*focus=tau-ceti/, { timeout: 15_000 });
    await expect(page.getByTestId('neighbourhood-view-root')).toBeVisible({ timeout: 15_000 });
    await expect(detailsPanel).toHaveAttribute(
      'data-entity-id',
      /^(tau-ceti|gaia-2452378776434477184)$/,
      { timeout: 15_000 },
    );
  });

  test('5. enforces all 3 unified Neighbourhood zoom tiers on /galaxy (> 96 empty state, 11..96 suppressed active labels with hover select, 1..10 automatic active labels and focus on click)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/galaxy?pose=solar-quadrant', { waitUntil: 'networkidle' });
    await waitForGalaxyCanvasReady(page);

    const bodiesPanel = page.getByTestId('bodies-panel');
    await expect(bodiesPanel).toBeVisible({ timeout: 15_000 });
    await expect(bodiesPanel).toHaveAttribute('data-scope', 'galaxy');
    await expect(page.getByTestId('bodies-galaxy-regions-empty')).toHaveText(
      'Zoom in to inspect galactic regions',
      { timeout: 15_000 },
    );

    const regionRows = bodiesPanel.locator('[data-testid="bodies-galaxy-region-item"]');
    expect(await regionRows.count()).toBe(0);
    expect(await page.locator('[data-testid^="entity-label-inner-"]').count()).toBe(0);

    await page.goto('/galaxy?center=0.4,0.2,0&dist=2.2', { waitUntil: 'networkidle' });
    await waitForGalaxyCanvasReady(page);
    await expect(bodiesPanel).toBeVisible({ timeout: 15_000 });

    await expect
      .poll(async () => regionRows.count(), { timeout: 15_000 })
      .toBeGreaterThan(10);

    const tier1Count = await regionRows.count();
    expect(tier1Count).toBeLessThanOrEqual(96);
    await expect
      .poll(
        async () => page.locator('[data-testid^="entity-label-inner-"][data-state="active"]').count(),
        { timeout: 5_000 },
      )
      .toBe(0);

    const tier1Row = regionRows.first();
    const tier1RegionId = await tier1Row.getAttribute('data-region-id');
    if (!tier1RegionId) {
      throw new Error('Expected data-region-id on first galaxy region row in Tier 1');
    }
    await tier1Row.hover();

    const tier1Label = page.getByTestId(`entity-label-inner-${tier1RegionId}`);
    await expect(tier1Label).toHaveAttribute('data-state', 'selected', { timeout: 5_000 });

    await page.goto('/galaxy?center=0.4,0.2,0&dist=1.4', { waitUntil: 'networkidle' });
    await waitForGalaxyCanvasReady(page);
    await expect(bodiesPanel).toBeVisible({ timeout: 15_000 });

    await expect
      .poll(async () => regionRows.count(), { timeout: 15_000 })
      .toBeGreaterThan(0);
    await expect
      .poll(async () => regionRows.count(), { timeout: 15_000 })
      .toBeLessThanOrEqual(10);

    const partialBubbleRow = bodiesPanel.locator(
      '[data-testid="bodies-galaxy-region-item"][data-region-id="local-bubble"]',
    );
    await expect(partialBubbleRow).toBeVisible({ timeout: 10_000 });
    const partialBubbleLabel = page.getByTestId('entity-label-inner-local-bubble');
    await expect(partialBubbleLabel).toHaveAttribute('data-state', 'active', { timeout: 10_000 });
    await expect(partialBubbleLabel).toBeVisible({ timeout: 10_000 });
    const bubbleBox = await partialBubbleLabel.boundingBox();
    if (!bubbleBox) {
      throw new Error('Expected bounding box for clamped active local-bubble label');
    }
    expect(bubbleBox.x + bubbleBox.width / 2).toBeGreaterThan(0);
    expect(bubbleBox.x + bubbleBox.width / 2).toBeLessThan(1440);
    expect(bubbleBox.y + bubbleBox.height / 2).toBeGreaterThan(0);
    expect(bubbleBox.y + bubbleBox.height / 2).toBeLessThan(900);

    const tier2Row = regionRows.first();
    const tier2RegionId = await tier2Row.getAttribute('data-region-id');
    if (!tier2RegionId) {
      throw new Error('Expected data-region-id on first galaxy region row in Tier 2');
    }

    const tier2Label = page.getByTestId(`entity-label-inner-${tier2RegionId}`);
    await expect(tier2Label).toHaveAttribute('data-state', 'active', { timeout: 10_000 });

    await tier2Row.hover();
    await expect(tier2Label).toHaveAttribute('data-state', 'selected', { timeout: 5_000 });

    const targetLink = tier2Row.getByTestId('bodies-galaxy-region-link');
    await targetLink.click();

    await expect(page).toHaveURL(new RegExp(`focus=${tier2RegionId}`), { timeout: 15_000 });
    const detailsPanel = page.getByTestId('details-panel');
    await expect(detailsPanel).toBeVisible({ timeout: 15_000 });
    await expect(detailsPanel).toHaveAttribute('data-entity-id', tier2RegionId);
  });

  test('6. transitions Sol -> Neighbourhood, enforces unified cutoff & zoomed-in ISM section, focuses Local Bubble, and climbs Galaxy breadcrumb preserving Tau Ceti at 10.50 kpc', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/galaxy?focus=sol', { waitUntil: 'networkidle' });
    await waitForGalaxyCanvasReady(page);

    const zoomCta = page.getByTestId('details-button-system-details');
    await expect(zoomCta).toBeVisible({ timeout: 15_000 });
    await zoomCta.click();

    await expect(page).toHaveURL(/\/neighbourhood\?.*center=sol/, { timeout: 15_000 });
    await expect(page.getByTestId('neighbourhood-view-root')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('bodies-neighbourhood-systems-empty')).toHaveText(
      'Zoom in to inspect nearby systems',
      { timeout: 15_000 },
    );

    await page.goto('/neighbourhood?center=sol&dist=7', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('neighbourhood-view-root')).toBeVisible({ timeout: 15_000 });
    await expect(
      page.locator('[data-testid="bodies-neighbourhood-systems-list"] [data-testid="bodies-neighbourhood-system-item"]').first(),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('bodies-neighbourhood-ism-section')).toBeVisible({ timeout: 15_000 });

    await page.goto('/neighbourhood?focus=local-bubble', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('neighbourhood-view-root')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('details-panel')).toHaveAttribute('data-entity-id', 'local-bubble', {
      timeout: 15_000,
    });
    await expect(page.getByTestId('entity-label-inner-local-bubble')).toHaveAttribute(
      'data-state',
      'focused',
      { timeout: 15_000 },
    );

    await page.goto('/neighbourhood?focus=tau-ceti', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('neighbourhood-view-root')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('details-panel')).toHaveAttribute(
      'data-entity-id',
      /^(tau-ceti|gaia-2452378776434477184)$/,
      { timeout: 15_000 },
    );

    const galaxyBreadcrumb = page
      .getByTestId('view-breadcrumbs')
      .locator('a')
      .filter({ hasText: 'Galaxy' });
    await expect(galaxyBreadcrumb).toBeVisible();
    await expect(galaxyBreadcrumb).toHaveAttribute('href', '/galaxy?pose=solar-quadrant&focus=tau-ceti');
    await galaxyBreadcrumb.click();

    await expect(page).toHaveURL(/\/galaxy\?pose=solar-quadrant&focus=tau-ceti/, { timeout: 15_000 });
    await waitForGalaxyCanvasReady(page);
    await expect(page.getByTestId('details-panel')).toHaveAttribute(
      'data-entity-id',
      /^(tau-ceti|gaia-2452378776434477184)$/,
      { timeout: 15_000 },
    );
    await expect
      .poll(async () => {
        const distRaw = await page.getByTestId('root-canvas-host').getAttribute('data-camera-dist');
        return distRaw ? Number.parseFloat(distRaw) : Number.NaN;
      }, { timeout: 10_000 })
      .toBeCloseTo(10.5, 0);
  });

  test('7. enforces Discover boundary invariant (GV-006): mounts discover-panel with zero /discover/galaxy links', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/discover', { waitUntil: 'networkidle' });

    await expect(page.getByTestId('discover-panel')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('a[href*="/discover/galaxy"]')).toHaveCount(0);
  });

  test('8. stays on /galaxy and frames settled search results in-place without unmounting GalaxyView', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/galaxy', { waitUntil: 'networkidle' });
    await waitForGalaxyCanvasReady(page);

    const rootHost = page.getByTestId('root-canvas-host');
    await expect
      .poll(async () => {
        const rawDist = await rootHost.getAttribute('data-camera-dist');
        return rawDist ? Number.parseFloat(rawDist) : Number.NaN;
      }, { timeout: 10_000 })
      .toBeCloseTo(28.0, 1);

    await page.evaluate(() => {
      const galaxyRoot = document.querySelector('[data-testid="galaxy-view-root"]');
      (window as unknown as { __galaxyRootDisconnected?: boolean }).__galaxyRootDisconnected = false;
      const observer = new MutationObserver(() => {
        if (!galaxyRoot || !galaxyRoot.isConnected) {
          (window as unknown as { __galaxyRootDisconnected?: boolean }).__galaxyRootDisconnected = true;
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      (window as unknown as { __galaxyRootObserver?: MutationObserver }).__galaxyRootObserver = observer;
    });

    const searchInput = page.locator('#starmap-search-input');
    await expect(searchInput).toBeVisible();
    await searchInput.click();
    await page.keyboard.type('perseus');

    const resultsPanel = page.getByTestId('search-results-panel');
    await expect(resultsPanel).toBeVisible({ timeout: 15_000 });
    await expect(rootHost).not.toHaveAttribute('data-camera-target', '4.20,0.00,0.00', {
      timeout: 10_000,
    });
    let previousPose = '';
    await expect
      .poll(
        async () => {
          const target = await rootHost.getAttribute('data-camera-target');
          const dist = await rootHost.getAttribute('data-camera-dist');
          const pose = `${target}|${dist}`;
          const stable = pose === previousPose && target !== '4.20,0.00,0.00';
          previousPose = pose;
          return stable;
        },
        { timeout: 10_000, intervals: [250, 250, 300] },
      )
      .toBe(true);

    const disconnected = await page.evaluate(() => {
      const w = window as unknown as {
        __galaxyRootObserver?: MutationObserver;
        __galaxyRootDisconnected?: boolean;
      };
      w.__galaxyRootObserver?.disconnect();
      return w.__galaxyRootDisconnected === true;
    });

    const settledUrl = new URL(page.url());
    expect(settledUrl.pathname).toBe('/galaxy');
    expect(settledUrl.searchParams.get('q')).toBe('perseus');
    expect(disconnected).toBe(false);
    await expect(page.getByTestId('galaxy-view-root')).toBeVisible();
    await expect(resultsPanel).toBeVisible();

    const settledDist = Number.parseFloat((await rootHost.getAttribute('data-camera-dist')) ?? 'NaN');
    expect(Number.isFinite(settledDist)).toBe(true);
    expect(settledDist).toBeGreaterThanOrEqual(0.55);
    expect(settledDist).toBeLessThanOrEqual(95);

    const clearBtn = page.getByTestId('search-clear-button');
    if (await clearBtn.isVisible()) {
      await clearBtn.click();
    } else {
      await searchInput.fill('');
    }

    await expect(rootHost).toHaveAttribute('data-camera-target', '4.20,0.00,0.00', {
      timeout: 10_000,
    });
    await expect
      .poll(async () => {
        const rawDist = await rootHost.getAttribute('data-camera-dist');
        return rawDist ? Number.parseFloat(rawDist) : Number.NaN;
      }, { timeout: 10_000 })
      .toBeCloseTo(28.0, 1);
    expect(new URL(page.url()).pathname).toBe('/galaxy');
  });

  test('9. auto-navigates settled /galaxy search for a local star to /neighbourhood and returns to /galaxy on clear', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/galaxy', { waitUntil: 'networkidle' });
    await waitForGalaxyCanvasReady(page);

    const searchInput = page.locator('#starmap-search-input');
    await expect(searchInput).toBeVisible();
    await searchInput.click();
    await page.keyboard.type('tau ceti');

    await expect(page).toHaveURL(/\/neighbourhood\?.*q=tau/i, { timeout: 15_000 });
    await expect(page.getByTestId('neighbourhood-view-root')).toBeVisible({ timeout: 15_000 });

    const clearBtn = page.getByTestId('search-clear-button');
    if (await clearBtn.isVisible()) {
      await clearBtn.click();
    } else {
      await searchInput.fill('');
    }

    await expect(page).toHaveURL(/\/galaxy(\?|$)/, { timeout: 15_000 });
    await expect(page.getByTestId('galaxy-view-root')).toBeVisible({ timeout: 15_000 });
  });
});
