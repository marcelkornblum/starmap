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

  test('5. populates BodiesPanel scope="galaxy" (<= 96 rows), syncs hover to 3D selected label, and focuses on click', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/galaxy?pose=solar-quadrant', { waitUntil: 'networkidle' });
    await waitForGalaxyCanvasReady(page);

    const bodiesPanel = page.getByTestId('bodies-panel');
    await expect(bodiesPanel).toBeVisible({ timeout: 15_000 });
    await expect(bodiesPanel).toHaveAttribute('data-scope', 'galaxy');

    const regionRows = bodiesPanel.locator('[data-testid="bodies-galaxy-region-item"]');
    await expect
      .poll(async () => regionRows.count(), { timeout: 15_000 })
      .toBeGreaterThan(0);

    const rowCount = await regionRows.count();
    expect(rowCount).toBeLessThanOrEqual(96);

    const targetRow = regionRows.first();
    const matchedRegionId = await targetRow.getAttribute('data-region-id');
    if (!matchedRegionId) {
      throw new Error('Expected data-region-id on first galaxy region row');
    }
    await targetRow.hover();

    const targetLabel = page.getByTestId(`entity-label-inner-${matchedRegionId}`);
    await expect(targetLabel).toHaveAttribute('data-state', 'selected', { timeout: 5_000 });

    const targetLink = targetRow.getByTestId('bodies-galaxy-region-link');
    await targetLink.click();

    await expect(page).toHaveURL(new RegExp(`focus=${matchedRegionId}`), { timeout: 15_000 });
    const detailsPanel = page.getByTestId('details-panel');
    await expect(detailsPanel).toBeVisible({ timeout: 15_000 });
    await expect(detailsPanel).toHaveAttribute('data-entity-id', matchedRegionId);
  });

  test('6. transitions Sol -> Neighbourhood, hydrates Local Bubble ISM section, and climbs Galaxy breadcrumb preserving Tau Ceti at 10.50 kpc', async ({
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
    await expect(page.getByTestId('bodies-neighbourhood-ism-section')).toBeAttached({ timeout: 15_000 });

    await page.goto('/neighbourhood?focus=local-bubble', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('neighbourhood-view-root')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('bodies-neighbourhood-ism-section')).toBeVisible({ timeout: 15_000 });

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
});
