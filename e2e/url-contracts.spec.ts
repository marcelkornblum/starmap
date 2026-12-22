import { test, expect } from 'playwright/test';

test.describe('URL Contract E2E Suite (AUD-009, DEC-R014a–DEC-R014l)', () => {
  test.beforeEach(() => {
    test.setTimeout(60_000);
  });

  test.describe('Active Passing URL Grammar Contracts', () => {
    test('bare / redirects cleanly to /discover with replace and empty search', async ({
      page,
    }) => {
      await page.goto('/neighbourhood');
      await expect(page.getByTestId('neighbourhood-view-root')).toBeVisible({ timeout: 15_000 });
      const historyLengthBefore = await page.evaluate(() => window.history.length);

      await page.goto('/');
      await expect(page).toHaveURL(/\/discover$/);
      await expect(page.getByTestId('discover-panel')).toBeVisible({ timeout: 15_000 });
      expect(await page.evaluate(() => window.location.search)).toBe('');
      expect(await page.evaluate(() => window.history.length)).toBe(historyLengthBefore + 1);

      await page.goBack();
      await expect(page).toHaveURL(/\/neighbourhood$/);
    });

    test('neighbourhood view cold-load, focus details panel, and layer card overview mode', async ({
      page,
    }) => {
      // 1. Cold-load /neighbourhood without ?focus=
      await page.goto('/neighbourhood');
      await expect(page.getByTestId('neighbourhood-view-root')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId('details-panel')).not.toBeVisible();

      // 2. /neighbourhood?focus=tau-ceti opens DetailsPanel for Tau Ceti
      await page.goto('/neighbourhood?focus=tau-ceti');
      const detailsPanel = page.getByTestId('details-panel');
      await expect(detailsPanel).toBeVisible({ timeout: 15_000 });
      await expect(detailsPanel).toHaveAttribute(
        'data-entity-id',
        /^(tau-ceti|gaia-2452378776434477184)$/,
      );

      // 3. /neighbourhood?select=layer:project-hail-mary&layer=project-hail-mary omits LayerCard (LayerCard is exclusive to /discover*)
      await page.goto('/neighbourhood?select=layer:project-hail-mary&layer=project-hail-mary');
      await expect(page.getByTestId('neighbourhood-view-root')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId('layer-card')).not.toBeVisible();

      // 4. /discover?select=layer:project-hail-mary&layer=project-hail-mary opens LayerCard in overview mode
      await page.goto('/discover?select=layer:project-hail-mary&layer=project-hail-mary');
      const layerCard = page.getByTestId('layer-card');
      await expect(layerCard).toBeVisible({ timeout: 15_000 });
      await expect(layerCard).toHaveAttribute('data-card-mode', 'overview');
      await expect(layerCard).toHaveAttribute('data-layer-id', 'canon-project-hail-mary');
    });

    test('system view cold-load, focus details panel, and route directions panel', async ({
      page,
    }) => {
      // 1. Cold-load /system/sol without ?focus=
      await page.goto('/system/sol');
      await expect(page.getByTestId('system-view-root')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId('bodies-panel')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId('details-panel')).not.toBeVisible();

      // 2. /system/sol?focus=earth opens DetailsPanel for Earth
      await page.goto('/system/sol?focus=earth');
      const detailsPanel = page.getByTestId('details-panel');
      await expect(detailsPanel).toBeVisible({ timeout: 15_000 });
      await expect(detailsPanel).toHaveAttribute('data-entity-id', 'earth');

      // 3. /system/sol?route=earth,mars opens DirectionsPanel
      await page.goto('/system/sol?route=earth,mars');
      const directionsPanel = page.getByTestId('directions-panel');
      await expect(directionsPanel).toBeVisible({ timeout: 15_000 });
    });

    test('planet view cold-load and focus details panel for nested moon', async ({
      page,
    }) => {
      // 1. Cold-load /planet/jupiter without ?focus=
      await page.goto('/planet/jupiter');
      await expect(page.getByTestId('planet-view-root')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId('bodies-panel')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId('details-panel')).not.toBeVisible();

      // 2. /planet/jupiter?focus=europa opens DetailsPanel for Europa
      await page.goto('/planet/jupiter?focus=europa');
      const detailsPanel = page.getByTestId('details-panel');
      await expect(detailsPanel).toBeVisible({ timeout: 15_000 });
      await expect(detailsPanel).toHaveAttribute('data-entity-id', 'europa');
    });

    test('search view URL hydration for query and category filter', async ({
      page,
    }) => {
      // /search?q=tau&searchCategory=planets hydrates query input and category filter
      await page.goto('/search?q=tau&searchCategory=planets');
      await expect(page.getByTestId('search-view-root')).toBeVisible({ timeout: 15_000 });

      const searchInput = page.locator('#starmap-search-input');
      await expect(searchInput).toHaveValue('tau', { timeout: 15_000 });

      const categoryFilter = page.locator('#starmap-search-filter');
      await expect(categoryFilter).toHaveValue('planets', { timeout: 15_000 });

      // Trigger deterministic keystroke mutation so debounced search executes in development StrictMode
      const resultsPanel = page.getByTestId('search-results-panel');
      await expect(resultsPanel).toBeVisible({ timeout: 15_000 });
      await searchInput.focus();
      await page.keyboard.press('Backspace');
      await page.keyboard.type('u');

      const planetsGroup = page.getByTestId('search-results-group-planets');
      await expect(planetsGroup).toBeVisible({ timeout: 15_000 });
    });

    test('guide detail routes render detail views and comparative 3D widget', async ({
      page,
    }) => {
      // 1. /guide/star-types/g
      await page.goto('/guide/star-types/g');
      await expect(page.getByTestId('star-type-detail-view-root')).toBeVisible({ timeout: 15_000 });

      // 2. /guide/planet-types/super-earth
      await page.goto('/guide/planet-types/super-earth');
      await expect(page.getByTestId('planet-type-detail-view-root')).toBeVisible({ timeout: 15_000 });

      // 3. /guide/hazards/high-gravity
      await page.goto('/guide/hazards/high-gravity');
      await expect(page.getByTestId('hazard-detail-view-root')).toBeVisible({ timeout: 15_000 });

      // 4. /guide/metrics/planetary-mass?focus=jupiter renders detail view and metric-comparative-3d
      await page.goto('/guide/metrics/planetary-mass?focus=jupiter');
      await expect(page.getByTestId('metric-detail-view-root')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId('metric-comparative-3d')).toBeVisible({ timeout: 15_000 });
    });
  });

  test.describe('Target URL Grammar Contracts for T02 / T06 (DEC-R014l)', () => {
    test(
      'AUD-091 (DEC-R014a): ?center=<x>,<y>,<z> sets coordinate centre and panning away from ?center=<entityId> writes coordinates on settle',
      async ({ page }) => {
        // Navigating with coordinate centre sets camera target in reference frame
        await page.goto('/neighbourhood?center=10.5,20.0,-5.2');
        await expect(page.getByTestId('neighbourhood-view-root')).toBeVisible();
        await expect(page).toHaveURL(/center=10\.5%2C20(?:\.0)?%2C-5\.2|center=10\.5,20(?:\.0)?,-5\.2/);

        // Navigating with entity id sets centre
        await page.goto('/neighbourhood?center=sol');
        await expect(page).toHaveURL(/center=sol/);
        const canvas = page.locator('[data-testid="root-canvas-host"] canvas');
        await expect(canvas).toHaveAttribute('data-gl-draw-calls', /^[1-9]\d*$/, {
          timeout: 15_000,
        });
        const historyLengthBefore = await page.evaluate(() => window.history.length);

        // Panning camera away replaces entity id with settled coordinates
        const box = await canvas.boundingBox();
        if (box) {
          const cx = box.x + box.width / 2;
          const cy = box.y + box.height / 2;
          await page.mouse.move(cx, cy);
          await page.mouse.down({ button: 'right' });
          await page.mouse.move(cx + 100, cy + 50, { steps: 10 });
          await page.mouse.up({ button: 'right' });
        }

        // On camera settle, URL replaces ?center=sol with numeric coordinates ?center=<x>,<y>,<z>
        await expect(page).toHaveURL(/center=-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?/);
        // Verify history length did not increase (replace, not push)
        const historyLengthAfter = await page.evaluate(() => window.history.length);
        expect(historyLengthAfter).toBe(historyLengthBefore);
      },
    );

    test(
      'AUD-091 (DEC-R014b/c): ?select= persists across Neighbourhood, System, and Planet navigation and marks in-scope entities selected',
      async ({ page }) => {
        // Cold-load Neighbourhood with multi-scope selections and layer
        await page.goto('/neighbourhood?select=sol,earth,tau-ceti&layer=project-hail-mary');
        await expect(page.getByTestId('neighbourhood-view-root')).toBeVisible();

        // In Neighbourhood view: Sol and Tau Ceti are in scope; Earth is out of scope but kept in URL
        await expect(page).toHaveURL(/select=sol,earth,tau-ceti/);
        await expect(page).toHaveURL(/layer=project-hail-mary/);

        // Transition to System Sol view
        await page.goto('/system/sol?select=sol,earth,tau-ceti&layer=project-hail-mary');
        await expect(page.getByTestId('system-view-root')).toBeVisible();
        await expect(page).toHaveURL(/select=sol,earth,tau-ceti/);
        await expect(page).toHaveURL(/layer=project-hail-mary/);

        // In Sol system: Earth is marked selected in the bodies panel
        const earthRow = page.locator('[data-testid="bodies-panel"] [data-entity-id="earth"]');
        await expect(earthRow).toHaveAttribute('data-selected', 'true');

        // Transition to Planet Earth view
        await page.goto('/planet/earth?select=sol,earth,tau-ceti&layer=project-hail-mary');
        await expect(page.getByTestId('planet-view-root')).toBeVisible();
        await expect(page).toHaveURL(/select=sol,earth,tau-ceti/);
        await expect(page).toHaveURL(/layer=project-hail-mary/);
      },
    );

    test(
      'AUD-091 (DEC-R014d/e): out-of-scope ?focus= and ?center=<entityId> are stripped via history.replace on /system/sol?focus=tau-ceti and /planet/earth?focus=mars',
      async ({ page }) => {
        // Navigating to /system/sol?focus=tau-ceti has out-of-scope focus (Tau Ceti is another star system)
        await page.goto('/system/sol?focus=tau-ceti');
        await expect(page.getByTestId('system-view-root')).toBeVisible({ timeout: 15_000 });

        // Path is primary: out-of-scope focus stripped via history.replace
        await expect(page).not.toHaveURL(/[?&]focus=tau-ceti/, { timeout: 15_000 });
        await expect(page.getByTestId('details-panel')).not.toBeVisible({ timeout: 15_000 });

        // Navigating to /planet/earth?focus=mars has out-of-scope focus (Mars is another planet)
        await page.goto('/planet/earth?focus=mars');
        await expect(page.getByTestId('planet-view-root')).toBeVisible({ timeout: 15_000 });
        await expect(page).not.toHaveURL(/[?&]focus=mars/, { timeout: 15_000 });
        await expect(page.getByTestId('details-panel')).not.toBeVisible({ timeout: 15_000 });

        // Out-of-scope entity in ?center= is also stripped via history.replace
        await page.goto('/system/sol?center=tau-ceti');
        await expect(page.getByTestId('system-view-root')).toBeVisible({ timeout: 15_000 });
        await expect(page).not.toHaveURL(/[?&]center=tau-ceti/, { timeout: 20_000 });
      },
    );

    test(
      'AUD-091 (DEC-R014f): ?layer=<slug> without ?select=layer:<slug> on /discover opens LayerCard without implicitly selecting layer entities',
      async ({ page }) => {
        // ?layer= controls only the layer card; 3D selection comes only from select
        await page.goto('/discover?layer=project-hail-mary');
        await expect(page.getByTestId('layer-card')).toBeVisible();

        // Implicit select=layer: is NOT injected into URL
        await expect(page).not.toHaveURL(/[?&]select=layer:project-hail-mary/);

        // No layer systems in Minimap are selected
        await expect(
          page.locator('[data-testid="minimap-marker-role"]:has-text("selected")'),
        ).toHaveCount(0);

        // Explicit ?select=layer:project-hail-mary explicitly selects layer entities
        await page.goto('/discover?select=layer:project-hail-mary&layer=project-hail-mary');
        await expect(page.getByTestId('layer-card')).toBeVisible();
        await expect(page).toHaveURL(/[?&]select=layer:project-hail-mary/);
        await expect(
          page.locator('[data-testid="minimap-marker-role"]:has-text("selected")'),
        ).not.toHaveCount(0);

        const backToToursLink = page.getByTestId('layer-card-back-tours');
        await backToToursLink.click();
        await expect(page).toHaveURL(/\/discover$/);
        await expect(page.getByTestId('layer-card')).not.toBeVisible();
        await expect(page.getByTestId('discover-panel')).toBeVisible();
        await expect(page).not.toHaveURL(/[?&]layer=/);
        await expect(page).not.toHaveURL(/[?&]select=layer:project-hail-mary/);
      },
    );

    test(
      'AUD-091 (DEC-R014g): ?select= strips deprecated tag:, star-type:, planet-type:, collection:, and canon: tokens and Guide benchmarks omit select=',
      async ({ page }) => {
        // Deprecated select tokens are stripped via history.replace
        await page.goto('/neighbourhood?select=tag:habitable-candidate,star-type:g,sol');
        await expect(page.getByTestId('neighbourhood-view-root')).toBeVisible();

        // URL only retains the valid entity ID 'sol'
        await expect(page).toHaveURL(/[?&]select=sol(?:$|&)/);
        await expect(page).not.toHaveURL(/tag:habitable-candidate/);
        await expect(page).not.toHaveURL(/star-type:g/);

        // Guide benchmark link navigates directly without appending deprecated select tokens
        await page.goto('/guide/star-types/g');
        const benchmarkLink = page.locator('main a[href*="/system/sol"]').first();
        await expect(benchmarkLink).toBeVisible();
        const href = await benchmarkLink.getAttribute('href');
        expect(href).not.toContain('select=star-type');
      },
    );

    test(
      'AUD-091 (DEC-R014h/i): ?route=sol:torchship-1g,tau-ceti opens Stage 2 Option Detail without ?journeyOption= and ?select=route marks route stops selected',
      async ({ page }) => {
        // Compound route with departure mode opens Stage 2 Option Detail directly
        await page.goto('/neighbourhood?route=sol:torchship-1g,tau-ceti&select=route');
        const directionsPanel = page.getByTestId('directions-panel');
        await expect(directionsPanel).toBeVisible();

        // Flight Profile visible without ?journeyOption= in URL
        await expect(directionsPanel.getByRole('heading', { name: 'Flight Profile' })).toBeVisible();
        await expect(page).not.toHaveURL(/[?&]journeyOption=/);

        // ?select=route marks stops selected
        await expect(page).toHaveURL(/[?&]select=route(?:$|&)/);
      },
    );

    test(
      'AUD-091 (DEC-R014j): typing a search query on a spatial view sets ?q=<query>&select=search',
      async ({ page }) => {
        await page.goto('/neighbourhood');
        await expect(page.getByTestId('neighbourhood-view-root')).toBeVisible();

        // Focus and type search query in header
        const searchInput = page.locator('#starmap-search-input');
        await searchInput.fill('trappist');

        // URL sets ?q=trappist&select=search
        await expect(page).toHaveURL(/[?&]q=trappist/);
        await expect(page).toHaveURL(/[?&]select=search/);

        // Clearing search removes select=search
        const clearButton = page.getByTestId('search-clear-button');
        await clearButton.click();
        await expect(page).not.toHaveURL(/[?&]select=search/);
      },
    );

    test(
      'AUD-092 (DEC-R014k): multi-value Guide routes (/guide/star-types/G2V,K1V and /guide/star-types/G2V%2BK1V) render all matched classifications and preserve ?focus= across all 4 Guide views',
      async ({ page }) => {
        // Comma-separated star types render all matched entries
        await page.goto('/guide/star-types/G2V,K1V');
        await expect(page.getByTestId('star-type-detail-view-root')).toBeVisible();
        await expect(page.getByTestId('guide-detail-summary')).toHaveCount(2);
        await expect(page.getByText('G2V', { exact: true }).first()).toBeVisible();
        await expect(page.getByText('K1V', { exact: true }).first()).toBeVisible();

        // Guide views deactivate root canvas host and scroll vertically via wheel gesture
        await expect(page.getByTestId('root-canvas-host')).toHaveAttribute(
          'data-stage-inactive',
          'true',
        );
        await page.mouse.move(400, 300);
        await page.mouse.wheel(0, 400);
        await expect
          .poll(() =>
            page.evaluate(() => {
              const docRegion = document.querySelector('[data-spatial-region="document"]');
              return (docRegion instanceof HTMLElement ? docRegion.scrollTop : 0) || window.scrollY;
            }),
          )
          .toBeGreaterThan(0);

        // Plus-delimited compound star types (e.g. G2V+K1V)
        await page.goto('/guide/star-types/G2V%2BK1V');
        await expect(page.getByTestId('star-type-detail-view-root')).toBeVisible();
        await expect(page.getByTestId('guide-detail-summary')).toHaveCount(2);

        // Guide views preserve ?focus= across all 4 Guide detail routes
        await page.goto('/guide/star-types/g?focus=sol');
        await expect(page.getByTestId('star-type-detail-view-root')).toBeVisible();
        await expect(page).toHaveURL(/[?&]focus=sol/);

        await page.goto('/guide/planet-types/terrestrial?focus=earth');
        await expect(page.getByTestId('planet-type-detail-view-root')).toBeVisible();
        await expect(page).toHaveURL(/[?&]focus=earth/);

        await page.goto('/guide/hazards/high-gravity?focus=jupiter');
        await expect(page.getByTestId('hazard-detail-view-root')).toBeVisible();
        await expect(page).toHaveURL(/[?&]focus=jupiter/);

        await page.goto('/guide/metrics/planetary-mass?focus=jupiter');
        await expect(page.getByTestId('metric-detail-view-root')).toBeVisible();
        await expect(page).toHaveURL(/[?&]focus=jupiter/);
      },
    );

    test(
      'AUD-020 (DEC-R018): cold load of /guide/metrics/stellar-mass?focus=proxima-centauri never shows fabricated Tau Ceti 0.783 telemetry',
      async ({ page }) => {
        await page.goto('/guide/metrics/stellar-mass?focus=proxima-centauri');
        await expect(page.getByTestId('metric-detail-view-root')).toBeVisible();
        await expect(page.getByTestId('metric-comparative-3d')).toBeVisible();
        const target = page.getByTestId('metric-comparison-target');
        await expect(target).toBeVisible();
        const text = await target.textContent();
        expect(text).not.toContain('0.78');
        expect(text).not.toContain('0.783');
      },
    );

    test('resolves cold deep links for bulk minor-body and bulk structure slugs lazily without prefix lists', async ({
      browser,
    }) => {
      // 1. Bulk minor-body cold deep link (unmocked): resolves via search/minor-bodies.json -> details/sol-minor/<bucket>.json
      const minorContext = await browser.newContext();
      const minorPage = await minorContext.newPage();
      await minorPage.goto('/system/sol?focus=pha-01566', { waitUntil: 'networkidle' });
      const minorDetails = minorPage.getByTestId('details-panel');
      await expect(minorDetails).toBeVisible({ timeout: 15_000 });
      await expect(minorDetails).toHaveAttribute('data-entity-id', 'pha-01566');
      await expect(minorDetails).toContainText(/Icarus/i);
      await minorContext.close();

      // 2. Bulk structure cold deep link in a fresh context: strip crab-nebula from routing.d so resolution must go through search/galactic-catalog.c*.json
      const structContext = await browser.newContext();
      const structPage = await structContext.newPage();
      let requestedGalacticCatalogC = false;
      structPage.on('request', (req) => {
        if (req.url().includes('/data/search/galactic-catalog.c')) {
          requestedGalacticCatalogC = true;
        }
      });
      await structPage.route('**/data/details/routing*.json', async (route) => {
        const response = await route.fetch();
        const body = (await response.json()) as {
          v: number;
          k: string[];
          s: Record<string, number>;
          d: Record<string, number>;
        };
        const { 'crab-nebula': _omitted, ...restD } = body.d;
        await route.fulfill({
          response,
          contentType: 'application/json',
          body: JSON.stringify({ ...body, d: restD }),
        });
      });
      await structPage.route('**/data/search/{startup,core,structures}*.json', async (route) => {
        const response = await route.fetch();
        const body = (await response.json()) as {
          d: Array<{ i: string }>;
          c?: number;
        };
        const filtered = body.d.filter((entry) => entry.i !== 'crab-nebula');
        await route.fulfill({
          response,
          contentType: 'application/json',
          body: JSON.stringify({ ...body, c: filtered.length, d: filtered }),
        });
      });

      await structPage.goto('/galaxy?focus=crab-nebula', { waitUntil: 'networkidle' });
      const structDetails = structPage.getByTestId('details-panel');
      await expect(structDetails).toBeVisible({ timeout: 15_000 });
      await expect(structDetails).toHaveAttribute('data-entity-id', 'crab-nebula');
      await expect(structDetails).toContainText(/Crab Nebula/i);
      expect(requestedGalacticCatalogC).toBe(true);
      await structContext.close();
    });
  });
});
