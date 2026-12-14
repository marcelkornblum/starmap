import { test, expect } from 'playwright/test';

test.describe('Journey 3: The Casual Explorer Flow (Serendipitous Discovery)', () => {
  test('redirects / to /discover, opens LayerCard overview, steps through stops, and activates canon layers in-place', async ({
    page,
  }) => {
    test.setTimeout(60_000);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page).toHaveURL(/\/discover$/);

    const discoverToggle = page.getByTestId('console-dock-discover');
    await expect(discoverToggle).toBeVisible();
    await expect(discoverToggle).toHaveAttribute('data-active', 'true');

    const discoverPanel = page.getByTestId('discover-panel');
    await expect(discoverPanel).toBeVisible({ timeout: 15_000 });
    const filterInput = discoverPanel.getByTestId('discover-filter-input');
    const randomLayerButton = discoverPanel.getByTestId('discover-random-layer-button');
    await expect(filterInput).toBeVisible();
    await expect(randomLayerButton).toBeVisible();
    await expect(randomLayerButton).toBeEnabled({ timeout: 10_000 });
    await expect(discoverPanel.getByText(/Open Free-Roam Map/i)).toHaveCount(0);

    await randomLayerButton.click();
    await expect(page).toHaveURL(/\/discover\?.*layer=/);
    const randomLayerCard = page.getByTestId('layer-card');
    await expect(randomLayerCard).toBeVisible();
    await expect(randomLayerCard).toHaveAttribute('data-card-mode', 'overview');
    await expect(discoverPanel).not.toBeVisible();
    await randomLayerCard.getByTestId('layer-card-back-tours').click();
    await expect(page).toHaveURL(/\/discover$/);
    await expect(discoverPanel).toBeVisible();

    await filterInput.fill('Hail Mary');
    const targetLayerLink = discoverPanel
      .locator('[data-testid="discover-layer-item"][data-layer-slug="project-hail-mary"]')
      .getByTestId('discover-layer-link');
    await expect(targetLayerLink).toBeVisible();
    await targetLayerLink.click();

    await expect(page).toHaveURL(/\/discover\?.*layer=project-hail-mary/);
    await expect(discoverPanel).not.toBeVisible();

    const layerCard = page.getByTestId('layer-card');
    await expect(layerCard).toBeVisible();
    await expect(layerCard).toHaveAttribute('data-card-mode', 'overview');
    await expect(layerCard.getByTestId('layer-card-kind')).toHaveCount(0);
    await expect(layerCard.getByTestId('layer-card-count')).toHaveCount(0);
    await expect(layerCard.getByTestId('layer-card-close')).toHaveCount(0);
    await expect(layerCard.getByTestId('layer-card-step')).toHaveCount(0);

    const backToursOverview = layerCard.getByTestId('layer-card-back-tours');
    await expect(backToursOverview).toBeVisible();
    await expect(backToursOverview).toHaveText('All Tours');

    const startLink = layerCard.getByTestId('layer-card-start');
    await expect(startLink).toBeVisible();
    await expect(startLink).toContainText('Begin Tour');

    await expect(layerCard.getByTestId('layer-card-step-link-1')).toBeVisible();
    await expect(layerCard.getByTestId('layer-card-step-link-2')).toBeVisible();

    await startLink.click();
    await expect(page).toHaveURL(/\/discover(?:\/(?:system|planet)\/[^?]+)?\?.*layer=[^&]+:[^&]+/, {
      timeout: 15_000,
    });

    await expect(layerCard).toHaveAttribute('data-card-mode', 'item', { timeout: 15_000 });
    await expect(layerCard.getByTestId('layer-card-kind')).toHaveCount(0);
    await expect(layerCard.getByTestId('layer-card-count')).toHaveCount(0);
    await expect(layerCard.getByTestId('layer-card-close')).toHaveCount(0);
    await expect(layerCard.getByTestId('layer-card-step')).toHaveCount(0);

    const step1Link = layerCard.getByTestId('layer-card-step-link-1');
    const step2Link = layerCard.getByTestId('layer-card-step-link-2');
    await expect(step1Link).toHaveAttribute('aria-current', 'step');
    await expect(step1Link).toHaveAttribute('data-active', 'true');
    await expect(step2Link).not.toHaveAttribute('aria-current', 'step');

    const header = layerCard.locator('header');
    const overviewLink = header.getByTestId('layer-card-overview-link');
    await expect(overviewLink).toBeVisible();
    await expect(header.getByTestId('layer-card-title')).toBeVisible();

    const nextWaypointLink = layerCard.getByTestId('layer-card-next');
    await expect(nextWaypointLink).toBeVisible();
    await nextWaypointLink.click();

    await expect(step2Link).toHaveAttribute('aria-current', 'step', { timeout: 15_000 });
    await expect(step2Link).toHaveAttribute('data-active', 'true');
    await expect(step1Link).not.toHaveAttribute('aria-current', 'step');
    await expect(discoverToggle).toHaveAttribute('data-active', 'true');

    await discoverToggle.click();
    await expect(page).toHaveURL(/\/discover(?:\/(?:system|planet)\/[^?]+)?\?.*layer=[^&]+:[^&]+/);
    await expect(step2Link).toHaveAttribute('aria-current', 'step');

    await overviewLink.click();
    await expect(layerCard).toHaveAttribute('data-card-mode', 'overview');

    await layerCard.getByTestId('layer-card-back-tours').click();
    await expect(page).toHaveURL(/\/discover$/);
    await expect(page.getByTestId('layer-card')).not.toBeVisible();
    await expect(discoverPanel).toBeVisible();

    await page.goto('/neighbourhood?focus=sol');
    const detailsPane = page.getByRole('complementary', { name: 'Details' });
    await expect(detailsPane).toBeVisible();

    const canonSection = detailsPane.getByTestId('details-canon-section');
    await expect(canonSection).toBeVisible();

    const firstCanonLink = canonSection.getByTestId('details-canon-item-link').first();
    await expect(firstCanonLink).toBeVisible();
    await firstCanonLink.click();

    await expect(page).toHaveURL(/\/discover/);
    await expect(page.getByTestId('layer-card')).toBeVisible();
  });

  test('Mobile (390x844): omits DetailsPanel on /discover stops, expands tray actions, hands off via Inspect on Map, and restores active tour from ConsoleDock', async ({
    page,
  }) => {
    test.setTimeout(60_000);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(page).toHaveURL(/\/discover$/);

    const discoverPanel = page.getByTestId('discover-panel');
    await expect(discoverPanel).toBeVisible({ timeout: 15_000 });
    await discoverPanel.getByTestId('discover-filter-input').fill('Hail Mary');
    await discoverPanel
      .locator('[data-testid="discover-layer-item"][data-layer-slug="project-hail-mary"]')
      .getByTestId('discover-layer-link')
      .click();

    const layerCard = page.getByTestId('layer-card');
    await expect(layerCard).toBeVisible();
    await expect(layerCard).toHaveAttribute('data-card-mode', 'overview');

    await layerCard.getByTestId('layer-card-start').click();
    await expect(layerCard).toHaveAttribute('data-card-mode', 'item', { timeout: 15_000 });
    await expect(page.getByTestId('details-panel')).toHaveCount(0);

    const activeLayerParam = new URL(page.url()).searchParams.get('layer') ?? '';
    expect(activeLayerParam).toMatch(/^project-hail-mary:.+/);

    const tray = layerCard.getByTestId('layer-card-tray');
    await expect(layerCard).toHaveAttribute('data-tray-open', 'false');
    await expect(tray).toHaveAttribute('data-tray-open', 'false');

    await layerCard.getByTestId('layer-card-tray-handle').click();
    await expect(layerCard).toHaveAttribute('data-tray-open', 'true');
    await expect(tray).toHaveAttribute('data-tray-open', 'true');

    const trayAllTours = tray.getByTestId('layer-card-tray-all-tours');
    const inspectMapButton = tray.getByTestId('layer-card-inspect-map');
    await expect(trayAllTours).toBeVisible();
    await expect(inspectMapButton).toBeVisible();

    await inspectMapButton.click();
    await expect(page).toHaveURL(/^https?:\/\/[^/]+\/(?:neighbourhood|system\/[^?]+|planet\/[^?]+)/, {
      timeout: 15_000,
    });
    await expect(page.getByTestId('details-panel')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('layer-card')).toHaveCount(0);
    await expect(page.getByText(/Return to Tour/i)).toHaveCount(0);

    const discoverToggle = page.getByTestId('console-dock-discover');
    await expect(discoverToggle).toHaveAttribute('href', new RegExp(`layer=${activeLayerParam}`));
    await discoverToggle.click();
    await expect(page).toHaveURL(new RegExp(`/discover.*layer=${activeLayerParam}`), {
      timeout: 15_000,
    });
    await expect(page.getByTestId('layer-card')).toBeVisible();
    await expect(page.getByTestId('layer-card')).toHaveAttribute('data-card-mode', 'item');
    await expect(page.getByTestId('details-panel')).toHaveCount(0);
  });
});
