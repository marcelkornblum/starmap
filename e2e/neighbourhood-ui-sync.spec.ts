/// <reference lib="dom" />
import { test, expect } from 'playwright/test';
import { equatorialCartesianToGalactic } from '../src/utils/astroCoordinates';
import { getSafeCanvasCenter } from './helpers/safeCanvasCenter';

test.describe('3D Canvas <-> DOM UI Synchronization & Mobile DetentSheet', () => {
  test('Desktop (1440x900): syncs live wheel zoom aperture, canvas star clicks, BodiesPanel hover, Escape clear, and route roundtrips', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/neighbourhood');
    await expect(page.getByTestId('neighbourhood-view-root')).toBeVisible({ timeout: 15_000 });
    const rootHost = page.getByTestId('root-canvas-host');
    await expect(rootHost.locator('canvas')).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(1500);

    // 1. Zoom in via live mouse wheel (without ?dist= in URL) and verify BodiesPanel + 3D reticles populate
    await page.mouse.move(500, 450);
    for (let i = 0; i < 28; i++) {
      await page.mouse.wheel(0, -350);
      await page.waitForTimeout(50);
    }

    await expect
      .poll(
        async () =>
          page.locator('[data-testid="bodies-neighbourhood-systems-list"] [data-testid="bodies-neighbourhood-system-item"]').count(),
        { timeout: 15_000 },
      )
      .toBeGreaterThan(0);

    // 2. Project Alpha Centauri onto the canvas and click it directly in 3D
    const targetStar = equatorialCartesianToGalactic(-0.495, -0.414, -1.157);
    const alphaPoint = await page.evaluate((star) => {
      const host = document.querySelector('[data-testid="root-canvas-host"]');
      const canvas = host?.querySelector('canvas');
      if (!host || !canvas) return null;
      const camPos = (host.getAttribute('data-camera-pos') ?? '0,0,10').split(',').map(Number);
      const camTarget = (host.getAttribute('data-camera-target') ?? '0,0,0').split(',').map(Number);
      const viewOffset = (host.getAttribute('data-view-offset') ?? '0,0').split(',').map(Number);
      const box = canvas.getBoundingClientRect();

      let zx = (camPos[0] ?? 0) - (camTarget[0] ?? 0);
      let zy = (camPos[1] ?? 0) - (camTarget[1] ?? 0);
      let zz = (camPos[2] ?? 10) - (camTarget[2] ?? 0);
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
      const aspect = box.width / box.height;
      const tanFov = Math.tan(((45 / 2) * Math.PI) / 180);

      const dx = (star[0] ?? 0) - (camPos[0] ?? 0);
      const dy = (star[1] ?? 0) - (camPos[1] ?? 0);
      const dz = (star[2] ?? 0) - (camPos[2] ?? 0);
      const xCam = dx * xx + dy * xy;
      const yCam = dx * yx + dy * yy + dz * yz;
      const zCam = -(dx * zx + dy * zy + dz * zz);
      const ndcX = xCam / (zCam * tanFov * aspect);
      const ndcY = yCam / (zCam * tanFov);
      return {
        x: Math.round(box.x + (ndcX * 0.5 + 0.5) * box.width - (viewOffset[0] ?? 0)),
        y: Math.round(box.y + (-ndcY * 0.5 + 0.5) * box.height - (viewOffset[1] ?? 0)),
      };
    }, targetStar);

    expect(alphaPoint).not.toBeNull();
    if (alphaPoint) {
      await page.mouse.click(alphaPoint.x, alphaPoint.y);
    }

    const detailsPanel = page.getByTestId('details-panel');
    await expect(detailsPanel).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('details-peek-name')).toHaveText('Alpha Centauri');
    const desktopBox = await detailsPanel.boundingBox();
    expect(desktopBox).not.toBeNull();
    if (desktopBox) {
      expect(desktopBox.height).toBeGreaterThan(200);
    }

    // 3. Hover an on-screen active row in BodiesPanel (WISE 0855-0714) and verify its 3D label elevates active -> selected -> active via outerStore -> scopedStore bridge
    const hoverRow = page
      .locator('[data-testid="bodies-neighbourhood-system-item"][data-system-id="wise-0855"]')
      .first();
    await expect(hoverRow).toBeVisible();
    await expect(page.getByTestId('entity-label-inner-wise-0855')).toHaveAttribute(
      'data-state',
      'active',
    );
    await hoverRow.hover();
    await expect(page.getByTestId('entity-label-inner-wise-0855')).toHaveAttribute(
      'data-state',
      'selected',
      { timeout: 5_000 },
    );
    await page.mouse.move(500, 100);
    await expect(page.getByTestId('entity-label-inner-wise-0855')).toHaveAttribute(
      'data-state',
      'active',
      { timeout: 5_000 },
    );

    // 4. Press Escape to clear focus and verify both DetailsPanel and 3D focus clear
    await page.keyboard.press('Escape');
    await expect(detailsPanel).not.toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('entity-label-inner-hip-71683')).not.toHaveAttribute(
      'data-state',
      'focused',
    );

    // 5. Route roundtrip /neighbourhood?focus=sol -> /system/sol -> /neighbourhood still keeps canvas clicks wired
    await page.goto('/neighbourhood?focus=sol&dist=8');
    await expect(detailsPanel).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('details-button-system-details').click();
    await expect(page).toHaveURL(/\/system\/sol/);
    await expect(page.getByTestId('system-view-root')).toBeVisible({ timeout: 10_000 });

    await page
      .locator('[data-spatial-region="breadcrumbs"] a', { hasText: 'Neighbourhood' })
      .first()
      .click();
    await expect(page.getByTestId('neighbourhood-view-root')).toBeVisible({ timeout: 10_000 });
    await expect(detailsPanel).toBeVisible({ timeout: 10_000 });
    expect(errors).toEqual([]);
  });

  test('Mobile (390x844): tapping a star displays visible identity header and anchored CTAs in peek above ConsoleDock, and expands to partial on tap', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/neighbourhood?dist=4');
    await expect(page.getByTestId('neighbourhood-view-root')).toBeVisible({ timeout: 15_000 });

    // Wait until GalacticScene settles optical view-offset and mounts Sol's 3D hit-area at safe centre
    let safeMobileX = 0;
    let safeMobileY = 0;
    await expect
      .poll(
        async () => {
          const center = await getSafeCanvasCenter(page);
          safeMobileX = center.x;
          safeMobileY = center.y;
          await page.mouse.move(safeMobileX + 1, safeMobileY + 1);
          await page.mouse.move(safeMobileX, safeMobileY);
          return page.evaluate(() => document.body.style.cursor);
        },
        { timeout: 15_000 },
      )
      .toBe('pointer');

    await page.mouse.click(safeMobileX, safeMobileY);

    const detailsPanel = page.getByTestId('details-panel');
    await expect(detailsPanel).toBeVisible({ timeout: 10_000 });
    await expect(detailsPanel).toHaveAttribute('data-detent', 'peek');

    const peekSection = page.getByTestId('details-detent-peek');
    const peekName = page.getByTestId('details-peek-name');
    const systemDetailsBtn = page.getByTestId('details-button-system-details');
    await expect(peekName).toHaveText('Sol');
    await expect(systemDetailsBtn).toBeVisible();

    const panelBox = await detailsPanel.boundingBox();
    const peekBox = await peekSection.boundingBox();
    const nameBox = await peekName.boundingBox();
    const actionBox = await systemDetailsBtn.boundingBox();
    const consoleDock = page.getByTestId('console-dock');
    const dockBox = await consoleDock.boundingBox();
    const bodiesToggle = page.getByTestId('spatial-shell-bodies-toggle');
    const bodiesToggleBox = await bodiesToggle.boundingBox();

    expect(panelBox).not.toBeNull();
    expect(peekBox).not.toBeNull();
    expect(nameBox).not.toBeNull();
    expect(actionBox).not.toBeNull();
    expect(dockBox).not.toBeNull();
    expect(bodiesToggleBox).not.toBeNull();

    if (panelBox && peekBox && nameBox && actionBox && dockBox && bodiesToggleBox) {
      // Peek sheet fits measured identity + anchored CTAs without overlapping visor Bodies trigger or bottom ConsoleDock
      expect(panelBox.height).toBeGreaterThanOrEqual(80);
      expect(panelBox.height).toBeLessThanOrEqual(220);
      expect(peekBox.height).toBeGreaterThanOrEqual(40);
      expect(nameBox.height).toBeGreaterThanOrEqual(14);
      expect(nameBox.y).toBeGreaterThanOrEqual(panelBox.y);
      expect(nameBox.y + nameBox.height).toBeLessThanOrEqual(panelBox.y + panelBox.height);
      expect(actionBox.y + actionBox.height).toBeLessThanOrEqual(panelBox.y + panelBox.height);

      // Objects in View trigger sits in the top-right corner, and peek sheet sits above ConsoleDock
      expect(bodiesToggleBox.y).toBeLessThan(60);
      expect(bodiesToggleBox.x).toBeGreaterThan(200);
      expect(bodiesToggleBox.y + bodiesToggleBox.height).toBeLessThanOrEqual(panelBox.y);
      expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(dockBox.y + 1);
    }

    // Dragging upward directly from the DetailsPanel body (not just the handle pill) expands peek -> partial -> full
    const startNameBox = await peekName.boundingBox();
    expect(startNameBox).not.toBeNull();
    if (startNameBox) {
      const dragX = startNameBox.x + startNameBox.width / 2;
      const dragStartY = startNameBox.y + startNameBox.height / 2;
      await page.mouse.move(dragX, dragStartY);
      await page.mouse.down();
      await page.mouse.move(dragX, dragStartY - 240, { steps: 8 });
      await page.mouse.up();
    }

    await expect(detailsPanel).toHaveAttribute('data-detent', 'partial');
    await expect
      .poll(async () => (await detailsPanel.boundingBox())?.height ?? 0, { timeout: 3_000 })
      .toBeGreaterThan((panelBox?.height ?? 0) + 40);
    await expect(page.getByTestId('details-overview-mid-stage')).toBeVisible();
    await expect(systemDetailsBtn).toBeVisible();

    // Dragging downward on the mid-stage overview collapses partial -> peek without triggering navigation
    const midStage = page.getByTestId('details-overview-mid-stage');
    const midBox = await midStage.boundingBox();
    expect(midBox).not.toBeNull();
    if (midBox) {
      const midX = midBox.x + midBox.width / 2;
      const midY = midBox.y + midBox.height / 2;
      await page.mouse.move(midX, midY);
      await page.mouse.down();
      await page.mouse.move(midX, midY + 240, { steps: 8 });
      await page.mouse.up();
    }
    await expect(detailsPanel).toHaveAttribute('data-detent', 'peek');
    await expect(page).toHaveURL(/focus=sol/);
  });

  test('Search result selection displays visible 3D focused entity label across default and zoomed apertures', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/neighbourhood');
    await expect(page.getByTestId('neighbourhood-view-root')).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(1500);

    const assertSearchTargetLabelVisible = async (query: string) => {
      const searchInput = page.getByRole('searchbox', { name: /search query/i });
      await searchInput.click();
      await searchInput.fill('');
      await searchInput.pressSequentially(query, { delay: 35 });
      const firstResult = page
        .locator('[data-testid="search-result-item"][data-target-view="neighbourhood"] a')
        .first();
      await expect(firstResult).toBeVisible({ timeout: 10_000 });
      await page.waitForTimeout(250);
      await firstResult.click();

      const focusedLabel = page
        .locator('[data-testid^="entity-label-inner-"][data-state="focused"]')
        .first();
      await expect(focusedLabel).toBeVisible({ timeout: 10_000 });
      await expect(focusedLabel).toHaveAttribute('data-occluded', 'false');
      const box = await focusedLabel.boundingBox();
      expect(box).not.toBeNull();
      if (box) {
        expect(box.width).toBeGreaterThan(40);
        expect(box.height).toBeGreaterThan(20);
      }
    };

    await assertSearchTargetLabelVisible('Tau Ceti');
    await assertSearchTargetLabelVisible('51 Pegasi');
    await assertSearchTargetLabelVisible('Aldebaran');
    await assertSearchTargetLabelVisible('Betelgeuse');
    await assertSearchTargetLabelVisible('Kepler');
    await assertSearchTargetLabelVisible('Sirius');

    // Also verify when zoomed in (dist=10)
    await page.goto('/neighbourhood?dist=10');
    await page.waitForTimeout(1500);
    await assertSearchTargetLabelVisible('Tau Ceti');
    await assertSearchTargetLabelVisible('Barnard');
    await assertSearchTargetLabelVisible('51 Pegasi');
  });
});
