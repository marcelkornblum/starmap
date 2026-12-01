import { test, expect } from 'playwright/test';

test.describe('Journey 3: The Casual Explorer Flow (Serendipitous Discovery)', () => {
  test('launches random layer exploration, steps through waypoints, and activates canon layers in-place', async ({
    page,
  }) => {
    test.setTimeout(60_000);

    // 1. User starts on `/`
    await page.goto('/');

    // 2. Opens Discover from ConsoleDock, then clicks "Random Layer" button
    const discoverToggle = page.getByTestId('console-dock-discover');
    await expect(discoverToggle).toBeVisible();
    await discoverToggle.click();
    await expect(page).toHaveURL(/\/discover$/);
    await expect(discoverToggle).toHaveAttribute('data-active', 'true');

    const discoverPanel = page.getByTestId('discover-panel');
    await expect(discoverPanel).toBeVisible();
    const randomLayerButton = discoverPanel.getByTestId('discover-random-layer-button');
    await expect(randomLayerButton).toBeEnabled({ timeout: 10_000 });
    await randomLayerButton.click();

    // 3. Verifies URL updates with `/discover?...layer=` and DiscoverPanel hides
    await expect(page).toHaveURL(/\/discover\?.*layer=/);

    // 4. Verifies Layer Card overview appears and DiscoverPanel is hidden
    const layerCardOverview = page.getByRole('complementary', { name: /Overview$/i });
    await expect(layerCardOverview).toBeVisible();
    await expect(discoverPanel).not.toBeVisible();

    // Heading and entry count
    await expect(layerCardOverview.getByRole('heading', { level: 3 })).toBeVisible();
    await expect(layerCardOverview.getByText(/entr(y|ies)/i)).toBeVisible();

    // Start link: "Explore: ..." or "Explore Layer"
    const startLink = layerCardOverview.getByRole('link', {
      name: /Explore: .*|Explore Layer/i,
    });
    await expect(startLink).toBeVisible();

    // 5. Clicks start link to enter Item Mode
    await startLink.click();
    await expect(page).toHaveURL(/\/discover(?:\/(?:system|planet)\/[^?]+)?\?.*layer=[^&]+:[^&]+/, {
      timeout: 15_000,
    });

    // Verifies Item Mode step counter (e.g. "1 of ...")
    const layerCardItem = page.getByTestId('layer-card');
    await expect(layerCardItem).toHaveAttribute('data-card-mode', 'item', { timeout: 15_000 });
    await expect(layerCardItem.getByTestId('layer-card-step')).toHaveText(/1\s*of\s*\d+/i, {
      timeout: 15_000,
    });

    // 6. Steps forward using next waypoint link ("... →") while Discover remains active
    const nextWaypointLink = layerCardItem.getByTestId('layer-card-next');
    await expect(nextWaypointLink).toBeVisible();
    await nextWaypointLink.click();

    // Verifies step counter advances to 2 of ... and ConsoleDock Discover stays active
    await expect(layerCardItem.getByTestId('layer-card-step')).toHaveText(/2\s*of\s*\d+/i, {
      timeout: 15_000,
    });
    await expect(discoverToggle).toHaveAttribute('data-active', 'true');

    // Tapping active Discover while inside /discover* is an idempotent no-op
    await discoverToggle.click();
    await expect(page).toHaveURL(/\/discover(?:\/(?:system|planet)\/[^?]+)?\?.*layer=[^&]+:[^&]+/);
    await expect(layerCardItem.getByTestId('layer-card-step')).toHaveText(/2\s*of\s*\d+/i);

    // 7. Closes layer card and returns to /discover with DiscoverPanel visible again
    const closeLayerCardLink = layerCardItem.getByTestId('layer-card-close');
    await expect(closeLayerCardLink).toBeVisible();
    await closeLayerCardLink.click();
    await expect(page).toHaveURL(/\/discover$/);
    await expect(page.getByTestId('layer-card')).not.toBeVisible();
    await expect(discoverPanel).toBeVisible();

    // 8. Canon Layer activation from Details pane routes to /discover*
    await page.goto('/neighbourhood?focus=sol');

    const detailsPane = page.getByRole('complementary', { name: 'Details' });
    await expect(detailsPane).toBeVisible();

    const canonSection = detailsPane.getByTestId('details-canon-section');
    await expect(canonSection).toBeVisible();

    // Clicks canon layer item link in Details pane
    const firstCanonLink = canonSection.getByTestId('details-canon-item-link').first();
    await expect(firstCanonLink).toBeVisible();
    await firstCanonLink.click();

    // Verifies route transitions to /discover* and Layer Card is visible
    await expect(page).toHaveURL(/\/discover/);
    await expect(page.getByTestId('layer-card')).toBeVisible();
  });
});
