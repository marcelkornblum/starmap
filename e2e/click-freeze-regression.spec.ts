import { test, expect } from 'playwright/test';
import { panCanvasOffCenter } from './helpers/safeCanvasCenter';

test.describe('Click freeze & anchor navigation regression', () => {
  test('internal anchor clicks preserve query parameters without stripping them', async ({ page }) => {
    // 1. Opens /neighbourhood
    await page.goto('/neighbourhood');

    // 2. Types "Tau Ceti" into searchbox
    const searchbox = page.getByRole('searchbox', { name: 'Search query' });
    await expect(searchbox).toBeVisible();
    await searchbox.fill('Tau Ceti');

    // 3. Locates "Tau Ceti" link in "Search Results"
    const searchResultsRegion = page.getByRole('region', { name: 'Search Results' });
    await expect(searchResultsRegion).toBeVisible();
    const tauCetiLink = searchResultsRegion
      .getByRole('region', { name: /Stars/i })
      .getByRole('link', { name: 'Tau Ceti' });
    await expect(tauCetiLink).toBeVisible();

    // Verify the anchor element itself specifies the target query parameter
    const href = await tauCetiLink.getAttribute('href');
    expect(href).toContain('focus=tau-ceti');

    // Click the anchor link
    await tauCetiLink.click();

    // The URL must preserve the query parameters (e.g. ?focus=tau-ceti) instead of stripping them to /neighbourhood
    await expect(page).toHaveURL(/focus=tau-ceti/);
  });

  test('clicking system link/search result and repeated clicks does not freeze main thread or trigger infinite re-renders', async ({ page }) => {
    // 1. Opens /neighbourhood
    await page.goto('/neighbourhood');

    // 2. Types "Tau Ceti" into searchbox and clicks the result
    const searchbox = page.getByRole('searchbox', { name: 'Search query' });
    await expect(searchbox).toBeVisible();
    await searchbox.fill('Tau Ceti');

    const searchResultsRegion = page.getByRole('region', { name: 'Search Results' });
    await expect(searchResultsRegion).toBeVisible();
    const tauCetiLink = searchResultsRegion
      .getByRole('region', { name: /Stars/i })
      .getByRole('link', { name: 'Tau Ceti' });
    await expect(tauCetiLink).toBeVisible({ timeout: 10_000 });
    await tauCetiLink.click();

    // Verify Tau Ceti is focused and Details panel opens (dismissing search dropdown)
    await expect(page).toHaveURL(/focus=tau-ceti/);
    const detailsPane = page.getByRole('complementary', { name: 'Details' });
    await expect(detailsPane).toBeVisible();

    // Types "Sol" into searchbox and clicks "Sol" (opening Sol's Details panel)
    await searchbox.fill('Sol');
    await expect(searchResultsRegion).toBeVisible();
    const solLink = searchResultsRegion
      .getByRole('region', { name: /Stars/i })
      .getByRole('link', { name: /\bSol\b/ });
    await expect(solLink).toBeVisible({ timeout: 10_000 });
    await solLink.click();

    // Verify Sol is focused and Details panel is displayed
    await expect(page).toHaveURL(/focus=sol/);
    await expect(detailsPane).toBeVisible();
    await expect(detailsPane.getByTestId('details-peek-name')).toHaveText('Sol');

    // 3. Repeated clicks on persistent links in Details panel / Canon Layers list
    // A. Click "Voyager 1 (Interstellar Probe)" twice in a row in Canon Layers list
    const canonSection = detailsPane.getByTestId('details-canon-section');
    await expect(canonSection).toBeVisible();
    const voyagerLink = canonSection.getByRole('link', { name: /Voyager 1/i }).first();
    await expect(voyagerLink).toBeVisible();
    await voyagerLink.click();
    await expect(page).toHaveURL(/interstellar-probes/);
    await expect(voyagerLink).toBeVisible();
    await voyagerLink.click();

    // B. Click "Mars" twice in a row in Canon Layers list
    const marsLink = canonSection.getByRole('link', { name: 'Mars' }).first();
    await expect(marsLink).toBeVisible();
    await marsLink.click();
    await expect(page.getByRole('complementary', { name: /Mars.*Solar Landmarks/i })).toBeVisible();
    await expect(marsLink).toBeVisible();
    await marsLink.click();

    // C. FS-013 disables "Centred on map" while Sol is already centred; pan off-centre to enable "Centre on map" and click it
    const centreLink = detailsPane.getByTestId('details-button-center');
    await expect(centreLink).toHaveAttribute('aria-disabled', 'true');
    await panCanvasOffCenter(page);
    await expect(centreLink).toHaveText('Centre on map', { timeout: 5_000 });
    await expect(centreLink).not.toHaveAttribute('aria-disabled', 'true');
    await centreLink.click();
    await expect(centreLink).toHaveAttribute('aria-disabled', 'true', { timeout: 5_000 });

    // 4. Type "Sol" again in the searchbox and click "Sol" a second time (re-selecting already focused system)
    await searchbox.fill('Sol');
    await expect(searchResultsRegion).toBeVisible();
    const solLinkAgain = searchResultsRegion
      .getByRole('region', { name: /Stars/i })
      .getByRole('link', { name: /\bSol\b/ });
    await expect(solLinkAgain).toBeVisible();
    await solLinkAgain.click();

    // 5. Measures main-thread responsiveness
    const startTime = Date.now();
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 50)));
    const elapsed = Date.now() - startTime;

    // A responsive main-thread will execute a 50ms timeout within a reasonable threshold (2000ms under software GL).
    // If setShardTick / infinite React re-render loop starves the event loop,
    // this will time out or take excessive time (>30s).
    expect(elapsed).toBeLessThan(2000);

    // Also verify Details pane is visible and responsive
    await expect(detailsPane).toBeVisible();
    await expect(detailsPane.getByTestId('details-peek-name')).toHaveText('Sol');
  });
});
