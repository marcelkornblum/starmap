import { createElement } from 'react';
import { cleanup, render, screen, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@tanstack/react-router', () => ({
  useParams: vi.fn(() => ({})),
  useSearch: vi.fn(() => ({})),
  useRouter: vi.fn(() => undefined),
}));
import { useRouter } from '@tanstack/react-router';
import * as THREE from 'three';
import { SpatialEntityProvider } from '../src/components/canvas/entity/SpatialEntityProvider';
import { createSpatialEntityStore } from '../src/components/canvas/entity/SpatialEntityStore';
import { DetailsPanel } from '../src/components/domain/DetailsPanel';
import { Minimap } from '../src/components/domain/Minimap';
import { OrbitalSchematicPanel } from '../src/components/domain/OrbitalSchematicPanel';
import { PreviewPanel } from '../src/components/domain/PreviewPanel';
import { buildFocusedEntityDetails } from '../src/services/details/focusedEntityDetails';
import { buildFocusedPreviewSummary } from '../src/services/details/detailsPreview';
import { buildOrbitalSchematic } from '../src/services/details/orbitalSchematicBuilder';
import { buildPlanetMinimapOrientation } from '../src/services/details/planetMinimap';
import { buildSystemMinimapOrientation } from '../src/services/details/systemMinimap';
import type {
  FocusedPreviewSummary,
  MinimapOrientationSummary,
} from '../src/services/details/detailsNavigationTypes';
import type { OrbitalSchematicSummary } from '../src/services/details/detailsHierarchyTypes';
import { buildTagNeighbourhoodHref } from '../src/services/search/searchUrls';
import { doesSystemEntryMatchTag } from '../src/services/search/searchTagTriggers';
import { executeCatalogSearch } from '../src/services/search/searchExecution';
import { extractUrlTagFocus } from '../src/services/search/searchUrlSelection';
import { isCatalogTag } from '../src/services/search/searchTagDefinitions';
import { resolveSelectedSystemsFromTag } from '../src/services/search/searchUrlSelectionResolvers';
import { syncSelectedSystemsToStore } from '../src/components/domain/Search/searchStoreSync';
import { type CompactSearchEntry } from '../src/utils/compactDataTypes';
import { NeighbourhoodView } from '../src/views/NeighbourhoodView';
import { PlanetView } from '../src/views/PlanetView';
import { SystemView } from '../src/views/SystemView';
import {
  resetLayerRuntime,
  seedAllLayerData,
} from './fixtures/layerFixtures';
import { SAMPLE_CORPUS } from './fixtures/searchFixtures';

describe('Journey 3: Explorer Flow - Multi-Entity Selection & Astrometry Tags', () => {
  beforeAll(seedAllLayerData);
  afterAll(resetLayerRuntime);

  it('synchronizes focused and selected store states in NeighbourhoodView without debug systems panel', async () => {
    const store = createSpatialEntityStore();
    syncSelectedSystemsToStore(
      store,
      executeCatalogSearch(SAMPLE_CORPUS, { query: 'Adrian' }),
      '?q=Adrian',
      SAMPLE_CORPUS,
      [],
      [],
    );

    // 1. Searching on '/' selects matching systems and parent systems of non-system results, with nothing focused
    cleanup();
    let res: ReturnType<typeof render>;
    await act(async () => {
      res = render(
        createElement(
          SpatialEntityProvider,
          { store },
          createElement(NeighbourhoodView, {
            initialCorpus: SAMPLE_CORPUS,
            locationPathname: '/',
            locationSearch: '?q=Adrian',
          }),
        ),
      );
    });

    expect(screen.getByTestId('neighbourhood-view-root')).toBeInTheDocument();
    expect(screen.queryByTestId('systems-panel')).toBeNull();
    // "Adrian" is a fictional entry in the Tau Ceti system -> Tau Ceti becomes selected
    expect(store.getState().getEntitiesByState('selected').map((e) => e.name)).toEqual([
      'Tau Ceti',
    ]);
    expect(store.getState().getEntitiesByState('focused')).toEqual([]);
    // When nothing is focused, Details panel does not show at all
    expect(screen.queryByTestId('details-panel')).toBeNull();
    res!.unmount();

    // 2. Clicking through to '/neighbourhood?focus=tau-ceti-e' clears selected (since ?q= is not in URL), focuses 'tau Ceti e', and renders Details panel
    cleanup();
    store.getState().setSelectedIds([]);
    await act(async () => {
      res = render(
        createElement(
          SpatialEntityProvider,
          { store },
          createElement(NeighbourhoodView, {
            initialCorpus: SAMPLE_CORPUS,
            locationPathname: '/neighbourhood',
            locationSearch: '?focus=tau-ceti-e',
          }),
        ),
      );
    });

    expect(store.getState().getEntitiesByState('selected')).toEqual([]);
    expect(store.getState().getEntitiesByState('focused').map((e) => e.name)).toEqual([
      'tau Ceti e',
    ]);
    expect(screen.queryByTestId('systems-panel')).toBeNull();
    expect(screen.getByTestId('details-panel')).toBeInTheDocument();
    expect(res!.container.querySelector('#details-panel-heading')?.textContent).toContain('Details');
    expect(res!.container.querySelector('#details-peek-heading')?.textContent).toContain('Peek');
    expect(res!.container.querySelector('#details-partial-heading')?.textContent).toContain('Partial');
    expect(res!.container.querySelector('#details-full-heading')?.textContent).toContain('Full');
    expect(screen.getByTestId('details-button-system-details').getAttribute('href')).toBe('/planet/tau-ceti-e');
    expect(screen.getByTestId('details-button-directions')).toBeInTheDocument();
    expect(res!.container.textContent).toContain('Hail Mary');
    expect(res!.container.textContent).toContain('Adrian');
    res!.unmount();

    // 3. Clicking through to '/neighbourhood?focus=tau-ceti' focuses 'Tau Ceti' and shows Details panel with Peek, Partial, and Full detents
    cleanup();
    await act(async () => {
      res = render(
        createElement(
          SpatialEntityProvider,
          { store },
          createElement(NeighbourhoodView, {
            initialCorpus: SAMPLE_CORPUS,
            locationPathname: '/neighbourhood',
            locationSearch: '?focus=tau-ceti',
          }),
        ),
      );
    });

    expect(store.getState().getEntitiesByState('selected')).toEqual([]);
    expect(store.getState().getEntitiesByState('focused').map((e) => e.name)).toEqual([
      'Tau Ceti',
    ]);
    expect(screen.queryByTestId('systems-panel')).toBeNull();
    expect(screen.getByTestId('details-panel')).toBeInTheDocument();
    expect(screen.getByTestId('details-spectral-badge').getAttribute('data-spectral-badge')).toBe('G8V');
    expect(screen.getByTestId('details-spectral-badge').getAttribute('href')).toBe('/guide/star-types/G8V');
    expect(screen.getByTestId('details-reticle-type').getAttribute('data-celestial-symbol')).toBe('stellar-system');
    expect(res!.container.textContent).toContain('4');
    expect(res!.container.textContent).toContain('planets');
    expect(screen.getByTestId('details-button-system-details').getAttribute('href')).toBe('/system/tau-ceti');
    expect(res!.container.textContent).toContain('Directions');
    expect(res!.container.textContent).toContain('Tau Ceti');
    expect(res!.container.textContent).toContain('Astrophage Destination');
    expect(screen.getAllByTestId('details-canon-item').length).toBeGreaterThan(0);
    expect(screen.getAllByTestId('details-canon-item-title').length).toBeGreaterThan(0);

    // Verify DEC-022 detents: Peek contains systemSummary, Partial contains Canon, and Full contains Astrometry
    const peekDetent = screen.getByTestId('details-detent-peek');
    const partialDetent = screen.getByTestId('details-detent-partial');
    const fullDetent = screen.getByTestId('details-detent-full');
    expect(peekDetent.querySelector('[data-testid="details-system-summary"]')).not.toBeNull();
    expect(partialDetent.querySelector('[data-testid="details-canon-section"]')).not.toBeNull();
    expect(fullDetent.querySelector('[data-testid="details-astrometry-section"]')).not.toBeNull();
    res!.unmount();

    // 4. Navigating to '/neighbourhood' (nothing in URL) clears both focused and selected states and hides Details panel
    cleanup();
    await act(async () => {
      res = render(
        createElement(
          SpatialEntityProvider,
          { store },
          createElement(NeighbourhoodView, {
            initialCorpus: SAMPLE_CORPUS,
            locationPathname: '/neighbourhood',
            locationSearch: '',
          }),
        ),
      );
    });

    expect(store.getState().getEntitiesByState('focused')).toEqual([]);
    expect(store.getState().getEntitiesByState('selected')).toEqual([]);
    expect(screen.queryByTestId('systems-panel')).toBeNull();
    expect(screen.queryByTestId('details-panel')).toBeNull();
    res!.unmount();
  });

  it('links Astrometry tags in DetailsPanel to /neighbourhood?select=tag:<tagSlug> and supports multi-entity ?select= lists alongside ?focus=', async () => {
    expect(buildTagNeighbourhoodHref('ExoplanetHost')).toBe(
      '/neighbourhood?select=tag:exoplanet-host',
    );
    expect(buildTagNeighbourhoodHref('HabitableCandidate')).toBe(
      '/neighbourhood?select=tag:habitable-candidate',
    );
    expect(buildTagNeighbourhoodHref('   ')).toBe('/neighbourhood');
    expect(isCatalogTag('ExoplanetHost')).toBe(true);
    expect(isCatalogTag('exoplanet-host')).toBe(true);
    expect(isCatalogTag('SolarNeighborhood10pc')).toBe(true);
    expect(isCatalogTag('solar-neighborhood-10pc')).toBe(true);
    expect(isCatalogTag('seti')).toBe(false);
    expect(isCatalogTag('')).toBe(false);
    expect(isCatalogTag('tau-ceti-e')).toBe(false);

    expect(extractUrlTagFocus('?select=tag:exoplanet-host')).toBe('exoplanet-host');
    expect(extractUrlTagFocus('?select=tag:seti')).toBeNull();
    expect(extractUrlTagFocus('?select=layer:project-hail-mary')).toBeNull();
    expect(extractUrlTagFocus('?focus=tau-ceti-e')).toBeNull();
    expect(extractUrlTagFocus('')).toBeNull();

    // doesSystemEntryMatchTag evaluates all catalog system tags (both PascalCase and kebab-case)
    const solEntry = SAMPLE_CORPUS[0]!;
    const tauEntry = SAMPLE_CORPUS[1]!;
    const planetEntry = SAMPLE_CORPUS.find((e) => e.i === 'tau-ceti-e')!;
    expect(doesSystemEntryMatchTag(solEntry, 'HomeSystem')).toBe(true);
    expect(doesSystemEntryMatchTag(solEntry, 'home-system')).toBe(true);
    expect(doesSystemEntryMatchTag(solEntry, 'SolarNeighborhood10pc')).toBe(true);
    expect(doesSystemEntryMatchTag(solEntry, 'solar-neighborhood-10pc')).toBe(true);
    expect(doesSystemEntryMatchTag(solEntry, 'NakedEye')).toBe(true);
    expect(doesSystemEntryMatchTag(tauEntry, 'ExoplanetHost')).toBe(true);
    expect(doesSystemEntryMatchTag(tauEntry, 'HabitableCandidate')).toBe(true);
    expect(doesSystemEntryMatchTag(tauEntry, 'habitable-candidate')).toBe(true);
    expect(doesSystemEntryMatchTag(tauEntry, 'VariableStar')).toBe(false);
    expect(doesSystemEntryMatchTag(tauEntry, '')).toBe(false);
    expect(doesSystemEntryMatchTag(planetEntry, 'ExoplanetHost')).toBe(false);

    const focusedDetails = buildFocusedEntityDetails({
      focusedEntity: {
        id: 'gaia-2452378776434477184',
        name: 'Tau Ceti',
        position: [-3.1, -0.4, -2.0],
        classification: 'stellar-system',
      },
      corpus: SAMPLE_CORPUS,
    });
    const { container: detailsContainer, unmount: unmountDetails } = render(
      createElement(DetailsPanel, { details: focusedDetails }),
    );
    expect(detailsContainer.querySelector('[data-testid="details-habitable-zone-link"]')).not.toBeNull();
    expect(detailsContainer.querySelector('[data-testid="details-summary-habitable-link"]')).not.toBeNull();
    expect(detailsContainer.querySelector('[data-testid="details-planet-habitable-link"]')).not.toBeNull();
    expect(detailsContainer.querySelector('[data-testid="details-astrometry-tag-link"]')).not.toBeNull();
    expect(detailsContainer.querySelector('a[href="/neighbourhood?select=tag:solar-neighborhood-10pc"]')).not.toBeNull();
    expect(detailsContainer.querySelector('a[href="/neighbourhood?select=tag:naked-eye"]')).not.toBeNull();
    expect(detailsContainer.querySelector('a[href="/neighbourhood?select=tag:exoplanet-host"]')).not.toBeNull();
    expect(detailsContainer.querySelector('a[href="/neighbourhood?select=tag:habitable-candidate"]')).not.toBeNull();
    expect(detailsContainer.querySelector('[data-testid="details-canon-tag-link"]')).toBeNull();
    unmountDetails();

    // resolveSelectedSystemsFromTag resolves catalog system tags only
    expect(resolveSelectedSystemsFromTag('', SAMPLE_CORPUS)).toEqual([]);
    const exoplanetHosts = resolveSelectedSystemsFromTag(
      'exoplanet-host',
      SAMPLE_CORPUS,
    );
    expect(exoplanetHosts.some((s) => s.name === 'Sol')).toBe(true);
    expect(exoplanetHosts.some((s) => s.name === 'Tau Ceti')).toBe(true);

    const habitableHosts = resolveSelectedSystemsFromTag(
      'habitable-candidate',
      SAMPLE_CORPUS,
    );
    expect(habitableHosts.map((s) => s.name)).toEqual(['Sol', 'Tau Ceti']);

    expect(resolveSelectedSystemsFromTag('seti', SAMPLE_CORPUS)).toEqual([]);

    // MainView loading /neighbourhood?select=tag:habitable-candidate selects all matching systems and focuses nothing
    const store = createSpatialEntityStore();
    let gal1: ReturnType<typeof render>;
    await act(async () => {
      gal1 = render(
        createElement(
          SpatialEntityProvider,
          { store },
          createElement(NeighbourhoodView, {
            initialCorpus: SAMPLE_CORPUS,
            locationPathname: '/neighbourhood',
            locationSearch: '?select=tag:habitable-candidate',
          }),
        ),
      );
    });
    const selected = store.getState().getEntitiesByState('selected');
    expect(selected.map((s) => s.name)).toEqual(['Sol', 'Tau Ceti']);
    expect(store.getState().getEntitiesByState('focused')).toEqual([]);
    expect(screen.queryByTestId('details-panel')).toBeNull();
    expect(screen.queryByTestId('systems-panel')).toBeNull();
    gal1!.unmount();

    // NeighbourhoodView loading /neighbourhood?select=sol,keid&focus=tau-ceti selects Sol + Keid and focuses Tau Ceti
    const multiStore = createSpatialEntityStore();
    let gal2: ReturnType<typeof render>;
    await act(async () => {
      gal2 = render(
        createElement(
          SpatialEntityProvider,
          { store: multiStore },
          createElement(NeighbourhoodView, {
            initialCorpus: SAMPLE_CORPUS,
            locationPathname: '/neighbourhood',
            locationSearch: '?select=sol,keid&focus=tau-ceti',
          }),
        ),
      );
    });
    expect(
      multiStore
        .getState()
        .getEntitiesByState('selected')
        .map((s) => s.name),
    ).toEqual(['Sol', 'Keid']);
    expect(
      multiStore
        .getState()
        .getEntitiesByState('focused')
        .map((s) => s.name),
    ).toEqual(['Tau Ceti']);
    expect(screen.getByTestId('details-panel')).toBeInTheDocument();
    gal2!.unmount();
  });

  it('mounts DiscoverPanel on /discover, LayerCard with breadcrumbs on /discover?layer=, and omits LayerCard on /neighbourhood?layer=', async () => {
    const store = createSpatialEntityStore();
    const mockRouterAt = (pathname: string, searchStr: string): void => {
      vi.mocked(useRouter).mockReturnValue({
        state: { location: { pathname, searchStr } },
        subscribe: vi.fn(() => () => {}),
      } as never);
    };

    try {
      // 1. /discover with empty search mounts discover-panel, renders Discover in breadcrumbs, and omits search-panel
      mockRouterAt('/discover', '');
      let d1: ReturnType<typeof render>;
      await act(async () => {
        d1 = render(
          createElement(
            SpatialEntityProvider,
            { store },
            createElement(NeighbourhoodView, {
              initialCorpus: SAMPLE_CORPUS,
              locationPathname: '/discover',
              locationSearch: '',
            }),
          ),
        );
      });
      expect(screen.getByTestId('discover-panel')).toBeInTheDocument();
      expect(screen.getByTestId('view-breadcrumbs').textContent).toContain('Discover');
      expect(screen.queryByTestId('search-panel')).toBeNull();
      d1!.unmount();

      // 2. /discover with active layer renders layer-card, Discover + Hail Mary in breadcrumbs, and hides discover-panel
      mockRouterAt('/discover', '?select=layer:project-hail-mary&layer=project-hail-mary');
      let d2: ReturnType<typeof render>;
      await act(async () => {
        d2 = render(
          createElement(
            SpatialEntityProvider,
            { store },
            createElement(NeighbourhoodView, {
              initialCorpus: SAMPLE_CORPUS,
              locationPathname: '/discover',
              locationSearch: '?select=layer:project-hail-mary&layer=project-hail-mary',
            }),
          ),
        );
      });
      expect(screen.getByTestId('layer-card')).toBeInTheDocument();
      const breadcrumbsText = screen.getByTestId('view-breadcrumbs').textContent ?? '';
      expect(breadcrumbsText).toContain('Discover');
      expect(breadcrumbsText).toContain('Hail Mary');
      expect(screen.queryByTestId('discover-panel')).toBeNull();
      d2!.unmount();

      // 3. /neighbourhood with ?layer= does not render layer-card
      mockRouterAt('/neighbourhood', '?layer=project-hail-mary');
      let g1: ReturnType<typeof render>;
      await act(async () => {
        g1 = render(
          createElement(
            SpatialEntityProvider,
            { store },
            createElement(NeighbourhoodView, {
              initialCorpus: SAMPLE_CORPUS,
              locationPathname: '/neighbourhood',
              locationSearch: '?layer=project-hail-mary',
            }),
          ),
        );
      });
      expect(screen.queryByTestId('layer-card')).toBeNull();
      g1!.unmount();
    } finally {
      vi.mocked(useRouter).mockReturnValue(undefined as never);
    }
  });
});

describe('Journey 3: Explorer Flow - Orbital Schematic Domain and Component Boundary (DEC-014)', () => {
  it('builds parent-centric orbital schematic for planetary focus with orbiting moons', () => {
    const earthDetails = buildFocusedEntityDetails({
      focusedEntity: {
        id: 'earth',
        name: 'Earth',
        position: [1, 0, 0],
        classification: 'terrestrial',
      },
      urlSystemSlug: 'sol',
      urlPlanetSlug: 'earth',
      urlFocusSlug: 'earth',
      hasExplicitFocus: true,
      corpus: SAMPLE_CORPUS,
      summaryNode: {
        id: 'sol',
        name: 'Sol',
        spect: 'G2V',
        dist: 0,
        starCount: 1,
        planetCount: 8,
        mag: -26.74,
        absmag: 4.83,
        x: 0,
        y: 0,
        z: 0,
        hasHabitableCandidate: true,
        sectorId: 'SEC-0-0-0',
      },
    });

    const schematic = buildOrbitalSchematic({
      focusedDetails: earthDetails,
      corpus: SAMPLE_CORPUS,
    });
    expect(schematic).not.toBeNull();
    expect(schematic?.parentId).toBe('earth');
    expect(schematic?.parentKind).toBe('planet');
    expect(schematic?.systemId).toBe('sol');

    const moonRow = schematic?.rows.find((r) => r.id === 'moon');
    expect(moonRow).toMatchObject({
      id: 'moon',
      kind: 'moon',
      reticleType: 'moon',
      tier: 'primary',
    });
  });

  it('renders <OrbitalSchematicPanel /> with parent-centric tracks, zones, habitable zone group, and semantic attributes', () => {
    const { container: nullContainer, unmount: unmountNull } = render(
      createElement(OrbitalSchematicPanel, { elements: null }),
    );
    expect(nullContainer.firstChild).toBeNull();
    unmountNull();

    const dummySystemSummary: OrbitalSchematicSummary = {
      parentId: 'sol',
      parentName: 'Sol',
      parentKind: 'system',
      systemId: 'sol',
      systemName: 'Sol',
      habitableZoneAu: [0.75, 1.77],
      rows: [
        {
          id: 'earth',
          name: 'Earth',
          href: '/planet/earth',
          kind: 'planet',
          reticleType: 'terrestrial',
          tier: 'primary',
          sortDistanceAu: 1.0,
          lineStyle: 'dashed',
          inHabitableZone: true,
          isFocused: true,
          isSelected: true,
        },
        {
          id: 'ceres',
          name: 'Ceres',
          href: '/system/sol?focus=ceres',
          kind: 'dwarf-planet',
          reticleType: 'dwarf-planet',
          tier: 'primary',
          sortDistanceAu: 2.77,
          lineStyle: 'dashed',
          inHabitableZone: false,
          isFocused: false,
          isSelected: false,
          zoneId: 'asteroid-belt',
        },
      ],
      zones: [
        {
          id: 'asteroid-belt',
          name: 'Asteroid Belt',
          href: '/system/sol?focus=asteroid-belt',
          kind: 'belt',
          innerRadiusAu: 2.1,
          outerRadiusAu: 3.3,
          sortDistanceAu: 2.7,
          isFocused: false,
          isSelected: false,
        },
      ],
      minorBodyCount: 0,
      hasMinorToggle: false,
    };

    const { container: panelContainer, unmount: unmountPanel } = render(
      createElement(OrbitalSchematicPanel, { elements: dummySystemSummary }),
    );
    const panel = panelContainer.querySelector('[data-testid="orbital-schematic-panel"]');
    expect(panel).not.toBeNull();
    expect(panel?.getAttribute('data-parent-id')).toBe('sol');
    expect(panel?.getAttribute('data-parent-kind')).toBe('system');
    expect(panel?.getAttribute('data-system-id')).toBe('sol');
    expect(panelContainer.textContent).toContain('Orbiting Bodies');
    expect(panelContainer.querySelector('[data-testid="orbital-schematic-hz-group"]')).not.toBeNull();
    const rows = panelContainer.querySelectorAll('[data-testid="orbital-schematic-row"]');
    expect(rows.length).toBeGreaterThanOrEqual(2);
    const earthRow = panelContainer.querySelector('[data-testid="orbital-schematic-row"][data-entity-id="earth"]');
    expect(earthRow).not.toBeNull();
    expect(earthRow?.getAttribute('data-kind')).toBe('planet');
    expect(earthRow?.getAttribute('data-focused')).toBe('true');
    expect(earthRow?.getAttribute('data-selected')).toBe('true');
    const zoneEl = panelContainer.querySelector('[data-testid="orbital-schematic-zone"][data-zone-id="asteroid-belt"]');
    expect(zoneEl).not.toBeNull();
    expect(panelContainer.textContent).toContain('Asteroid Belt');
    unmountPanel();
  });
});

describe('Journey 3: Explorer Flow - Focus Preview Domain and Component Boundary (DEC-016)', () => {
  it('renders <PreviewPanel /> with semantic attributes, telemetry, and orbit elements, and hides when preview is null', () => {
    // 1. null preview returns empty markup
    const { container: nullPrevContainer, unmount: unmountNullPrev } = render(
      createElement(PreviewPanel, { preview: null }),
    );
    expect(nullPrevContainer.firstChild).toBeNull();
    unmountNullPrev();

    // 2. Populated preview rendering
    const dummyPreview: FocusedPreviewSummary = {
      targetId: 'earth',
      targetName: 'Earth',
      systemId: 'sol',
      systemName: 'Sol',
      focusedKind: 'planet',
      previewMode: 'planetary-system',
      primarySemiMajorAxisAu: 1.0,
      primaryEccentricity: 0.0167,
      primaryInclinationDeg: 0.0005,
      orbitElements: [
        {
          id: 'moon',
          name: 'Moon',
          kind: 'moon',
          orbitRank: 1,
          semiMajorAxisAu: 0.00257,
          inHabitableZone: false,
        },
      ],
    };

    const { container: prevContainer, unmount: unmountPrev } = render(
      createElement(PreviewPanel, { preview: dummyPreview }),
    );
    const prevPanel = prevContainer.querySelector('[data-testid="preview-panel"]');
    expect(prevPanel).not.toBeNull();
    expect(prevPanel?.getAttribute('data-target-id')).toBe('earth');
    expect(prevPanel?.getAttribute('data-focused-kind')).toBe('planet');
    expect(prevPanel?.getAttribute('data-preview-mode')).toBe('planetary-system');
    expect(prevPanel?.getAttribute('data-camera-mode')).toBe('fixed');
    expect(prevContainer.textContent).toContain('Focus Preview');
    expect(prevContainer.querySelector('[data-testid="preview-canvas-slot"]')).not.toBeNull();
    expect(prevContainer.querySelector('svg[viewBox="0 0 260 156"]')).not.toBeNull();
    expect(prevContainer.querySelector('[data-testid="preview-primary-reticle"]')).not.toBeNull();
    expect(prevContainer.querySelector('[data-testid="preview-target-plane-front"]')).not.toBeNull();
    const moonDot = prevContainer.querySelector('[data-testid="preview-body-dot"]');
    expect(moonDot).not.toBeNull();
    expect(moonDot?.getAttribute('data-symbol-type')).toBe('moon');
    expect(moonDot?.querySelector('svg')?.getAttribute('aria-label')).toContain('Moon');
    unmountPrev();
  });

  it('integrates <PreviewPanel /> across NeighbourhoodView, SystemView, and PlanetView with focus state', async () => {
    // When visiting SystemView or PlanetView without ?focus=, PreviewPanel is hidden
    const unfocusedStore = createSpatialEntityStore();
    let sys1: ReturnType<typeof render>;
    await act(async () => {
      sys1 = render(
        createElement(
          SpatialEntityProvider,
          { store: unfocusedStore },
          createElement(SystemView, {
            initialCorpus: SAMPLE_CORPUS,
            locationPathname: '/system/sol',
            locationSearch: '',
          }),
        ),
      );
    });
    expect(screen.queryByTestId('preview-panel')).toBeNull();
    sys1!.unmount();

    let plan1: ReturnType<typeof render>;
    await act(async () => {
      plan1 = render(
        createElement(
          SpatialEntityProvider,
          { store: unfocusedStore },
          createElement(PlanetView, {
            initialCorpus: SAMPLE_CORPUS,
            locationPathname: '/planet/earth',
            locationSearch: '',
          }),
        ),
      );
    });
    expect(screen.queryByTestId('preview-panel')).toBeNull();
    plan1!.unmount();

    // When ?focus= is present, PreviewPanel is rendered
    const focusedStore = createSpatialEntityStore({
      focusedId: 'earth',
    });
    focusedStore.getState().registerEntity({
      id: 'earth',
      name: 'Earth',
      position: new THREE.Vector3(0, 0, 0),
      classification: 'terrestrial',
    });

    let sys2: ReturnType<typeof render>;
    await act(async () => {
      sys2 = render(
        createElement(
          SpatialEntityProvider,
          { store: focusedStore },
          createElement(SystemView, {
            initialCorpus: SAMPLE_CORPUS,
            locationPathname: '/system/sol',
            locationSearch: '?focus=earth',
          }),
        ),
      );
    });
    const sysPreview = screen.getByTestId('preview-panel');
    expect(sysPreview).toBeInTheDocument();
    expect(sysPreview.getAttribute('data-preview-mode')).toBe('planetary-system');
    expect(screen.getAllByTestId('preview-panel')).toHaveLength(1);
    sys2!.unmount();

    let plan2: ReturnType<typeof render>;
    await act(async () => {
      plan2 = render(
        createElement(
          SpatialEntityProvider,
          { store: focusedStore },
          createElement(PlanetView, {
            initialCorpus: SAMPLE_CORPUS,
            locationPathname: '/planet/earth',
            locationSearch: '?focus=earth',
          }),
        ),
      );
    });
    expect(screen.getByTestId('preview-panel')).toBeInTheDocument();
    expect(screen.getAllByTestId('preview-panel')).toHaveLength(1);
    plan2!.unmount();
  });

  it('renders PreviewPanel in DetailsPanel overview mid-stage and OrbitalSchematicPanel in partial detent without duplicating in full detent', () => {
    const dummyDetails = buildFocusedEntityDetails({
      focusedEntity: { id: 'earth', name: 'Earth', position: [0, 0, 0], classification: 'terrestrial' },
      corpus: SAMPLE_CORPUS,
      summaryNode: undefined,
      systemDetail: undefined,
      entityDetail: undefined,
      urlSystemSlug: 'sol',
      urlFocusSlug: 'earth',
      hasExplicitFocus: true,
      canonRecords: [],
      viewScope: 'system',
      currentPathname: '/system/sol',
      currentSearch: '?focus=earth',
    });
    const dummyPreview = buildFocusedPreviewSummary(dummyDetails);
    const dummySchematic: OrbitalSchematicSummary = {
      parentId: 'earth',
      parentName: 'Earth',
      parentKind: 'planet',
      systemId: 'sol',
      systemName: 'Sol',
      habitableZoneAu: [0.95, 1.37],
      rows: [
        {
          id: 'moon',
          name: 'Moon',
          href: '/planet/earth?focus=moon',
          kind: 'moon',
          reticleType: 'moon',
          tier: 'primary',
          sortDistanceAu: 0.00257,
          lineStyle: 'dashed',
          inHabitableZone: false,
          isFocused: false,
          isSelected: false,
        },
      ],
      zones: [],
      minorBodyCount: 0,
      hasMinorToggle: false,
    };

    const { container: detentContainer, unmount: unmountDetents } = render(
      createElement(DetailsPanel, {
        details: dummyDetails,
        schematic: dummySchematic,
        preview: dummyPreview,
      }),
    );

    const peekDetent = detentContainer.querySelector('[data-testid="details-detent-peek"]');
    const midStage = detentContainer.querySelector('[data-testid="details-overview-mid-stage"]');
    const partialDetent = detentContainer.querySelector('[data-testid="details-detent-partial"]');
    const fullDetent = detentContainer.querySelector('[data-testid="details-detent-full"]');
    expect(peekDetent).not.toBeNull();
    expect(midStage).not.toBeNull();
    expect(partialDetent).not.toBeNull();
    expect(fullDetent).not.toBeNull();
    expect(peekDetent?.contains(midStage)).toBe(true);
    expect(midStage?.querySelector('[data-testid="preview-panel"]')).not.toBeNull();
    expect(partialDetent?.querySelector('[data-testid="preview-panel"]')).toBeNull();
    expect(fullDetent?.querySelector('[data-testid="preview-panel"]')).toBeNull();
    expect(detentContainer.querySelectorAll('[data-testid="preview-panel"]')).toHaveLength(1);
    expect(partialDetent?.querySelector('[data-testid="orbital-schematic-panel"]')).not.toBeNull();
    expect(fullDetent?.querySelector('[data-testid="orbital-schematic-panel"]')).toBeNull();
    expect(detentContainer.querySelectorAll('[data-testid="orbital-schematic-panel"]')).toHaveLength(1);
    unmountDetents();
  });

  it('NeighbourhoodView resolves center coordinates for corpus systems and host systems of planets', async () => {
    const store = createSpatialEntityStore();
    const corpusWithDistantSystem: readonly CompactSearchEntry[] = [
      ...SAMPLE_CORPUS,
      {
        i: 'trappist-1',
        n: 'TRAPPIST-1',
        k: 1,
        p: [12.1, -4.5, 3.2],
        m: [18.8, 'M8V', 7, 1],
      },
      {
        i: 'trappist-1-e',
        n: 'TRAPPIST-1 e',
        k: 2,
        s: 'trappist-1',
        p: [0, 0, 0],
      },
    ];

    let g1: ReturnType<typeof render>;
    await act(async () => {
      g1 = render(
        createElement(
          SpatialEntityProvider,
          { store },
          createElement(NeighbourhoodView, {
            initialCorpus: corpusWithDistantSystem,
            locationPathname: '/neighbourhood',
            locationSearch: '?center=trappist-1',
          }),
        ),
      );
    });

    // CanvasLayer should receive resolved center coordinates [12.1, -4.5, 3.2]
    const root1 = g1!.container.querySelector('[data-center-coords]');
    expect(root1?.getAttribute('data-center-coords')).toBe('12.1,-4.5,3.2');
    g1!.unmount();

    // Resolves coordinates for planet focus target via host system
    let g2: ReturnType<typeof render>;
    await act(async () => {
      g2 = render(
        createElement(
          SpatialEntityProvider,
          { store },
          createElement(NeighbourhoodView, {
            initialCorpus: corpusWithDistantSystem,
            locationPathname: '/neighbourhood',
            locationSearch: '?center=trappist-1-e',
          }),
        ),
      );
    });
    const root2 = g2!.container.querySelector('[data-center-coords]');
    expect(root2?.getAttribute('data-center-coords')).toBe('12.1,-4.5,3.2');
    g2!.unmount();
  });
});

describe('Journey 3: Explorer Flow - Minimap Global Spatial Orientation Panel (DEC-017)', () => {
  it('buildSystemMinimapOrientation produces correct anchor, orbital metrics, and markers', () => {
    const dummySystemBodies = {
      scope: 'system' as const,
      systemId: 'sol',
      systemName: 'Sol',
      systemHref: '/system/sol',
      stars: [
        {
          id: 'sol',
          name: 'Sol',
          componentDesignation: 'A',
          spectralType: 'G2V',
          mag: -26.74,
          absmag: 4.83,
        },
      ],
      planets: [
        {
          id: 'earth',
          name: 'Earth',
          composition: 'terrestrial' as const,
          semiMajorAxisAu: 1.0,
          isHabitableCandidate: true,
        },
        {
          id: 'jupiter',
          name: 'Jupiter',
          composition: 'gas-giant' as const,
          semiMajorAxisAu: 5.2,
          isHabitableCandidate: false,
        },
      ],
      moonsAndDwarfPlanets: [
        { id: 'ceres', name: 'Ceres', href: '/system/sol?focus=ceres', categoryLabel: 'Dwarf Planet' },
      ],
      minorBodiesAndSpacecraft: [
        { id: 'voyager-1', name: 'Voyager 1', href: '/system/sol?focus=voyager-1', categoryLabel: 'Spacecraft' },
      ],
      canonAnnotations: [],
    };

    const dummySchematic: OrbitalSchematicSummary = {
      parentId: 'sol',
      parentName: 'Sol',
      parentKind: 'system',
      systemId: 'sol',
      systemName: 'Sol',
      habitableZoneAu: [0.95, 1.37],
      rows: [],
      zones: [],
      minorBodyCount: 0,
      hasMinorToggle: false,
    };

    const orientation = buildSystemMinimapOrientation(
      dummySystemBodies,
      dummySchematic,
      null,
      {
        id: 'earth',
        name: 'Earth',
        position: [1, 0, 0],
        classification: 'terrestrial',
      },
      [],
    );

    expect(orientation.scope).toBe('system');
    expect(orientation.anchorId).toBe('sol');
    expect(orientation.outerOrbitalRadiusAu).toBe(5.2);
    expect(orientation.habitableZoneAu).toEqual([0.95, 1.37]);
    expect(orientation.orbitingBodyCount).toBe(4); // 2 planets + 1 moon/dwarf + 1 minor/craft
    expect(orientation.focusedMarker?.id).toBe('earth');
    expect(orientation.focusedMarker?.semiMajorAxisAu).toBe(1.0);
    expect(orientation.markers).toHaveLength(2); // anchor (Sol) + focused (Earth)
  });

  it('buildPlanetMinimapOrientation produces correct anchor, parent semi-major axis, and orbiting counts', () => {
    const dummyPlanetaryBodies = {
      scope: 'planet' as const,
      planetId: 'earth',
      planetName: 'Earth',
      planetHref: '/planet/earth',
      systemId: 'sol',
      systemName: 'Sol',
      systemHref: '/system/sol',
      planetDetail: {
        id: 'earth',
        name: 'Earth',
        composition: 'terrestrial' as const,
        semiMajorAxisAu: 1.0,
        isHabitableCandidate: true,
      },
      moons: [
        { id: 'moon', name: 'Moon', href: '/planet/earth?focus=moon', categoryLabel: 'Moon' },
      ],
      minorBodiesAndSpacecraft: [
        { id: 'iss', name: 'ISS', href: '/planet/earth?focus=iss', categoryLabel: 'Spacecraft' },
      ],
      canonAnnotations: [],
    };

    const orientation = buildPlanetMinimapOrientation(
      dummyPlanetaryBodies,
      {
        id: 'moon',
        name: 'Moon',
        position: [0.00257, 0, 0],
        classification: 'hazard',
      },
      [],
    );

    expect(orientation.scope).toBe('planet');
    expect(orientation.anchorId).toBe('earth');
    expect(orientation.parentSemiMajorAxisAu).toBe(1.0);
    expect(orientation.orbitingBodyCount).toBe(2);
    expect(orientation.focusedMarker?.id).toBe('moon');
    expect(orientation.markers).toHaveLength(2); // anchor (Earth) + focused (Moon)
  });

  it('<Minimap /> component renders semantic HTML, badges, telemetry, and marker lists', () => {
    // 1. null orientation renders null
    const { container: nullMapContainer, unmount: unmountNullMap } = render(
      createElement(Minimap, { orientation: null }),
    );
    expect(nullMapContainer.firstChild).toBeNull();
    unmountNullMap();

    // 2. Full orientation rendering
    const dummyOrientation: MinimapOrientationSummary = {
      scope: 'planet',
      anchorId: 'earth',
      anchorName: 'Earth',
      systemId: 'sol',
      systemName: 'Sol',
      parentSemiMajorAxisAu: 1.0,
      orbitingBodyCount: 2,
      focusedMarker: {
        id: 'moon',
        name: 'Moon',
        kind: 'moon',
        role: 'focused',
        href: '/planet/earth?focus=moon',
      },
      selectedMarkers: [],
      markers: [
        {
          id: 'earth',
          name: 'Earth',
          kind: 'planet',
          role: 'anchor',
          href: '/planet/earth?focus=earth',
          semiMajorAxisAu: 1.0,
        },
        {
          id: 'moon',
          name: 'Moon',
          kind: 'moon',
          role: 'focused',
          href: '/planet/earth?focus=moon',
        },
      ],
    };

    const { container: mapContainer, unmount: unmountMap } = render(
      createElement(Minimap, { orientation: dummyOrientation }),
    );
    const panel = mapContainer.querySelector('[data-testid="minimap-panel"]');
    expect(panel).not.toBeNull();
    expect(panel?.getAttribute('data-scope')).toBe('planet');
    expect(panel?.getAttribute('data-anchor-id')).toBe('earth');
    expect(panel?.getAttribute('data-system-id')).toBe('sol');
    expect(mapContainer.querySelector('[data-testid="minimap-viewport-slot"]')).not.toBeNull();
    expect(mapContainer.querySelector('svg[viewBox="0 0 196 128"]')).not.toBeNull();
    expect(mapContainer.textContent).toContain('CORE');
    expect(mapContainer.textContent).toContain('ORB');
    expect(mapContainer.textContent).toContain('N');
    expect(mapContainer.querySelector('[data-testid="minimap-telemetry"]')).not.toBeNull();
    expect(mapContainer.querySelector('[data-testid="minimap-zoom-bar"]')).not.toBeNull();
    expect(mapContainer.querySelector('[data-testid="minimap-focal-distance"]')?.textContent).toContain('km');
    const earthMarker = mapContainer.querySelector('[data-marker-id="earth"]');
    expect(earthMarker).not.toBeNull();
    expect(earthMarker?.getAttribute('data-marker-role')).toBe('anchor');
    const moonMarker = mapContainer.querySelector('[data-marker-id="moon"]');
    expect(moonMarker).not.toBeNull();
    expect(moonMarker?.getAttribute('data-marker-role')).toBe('focused');
    unmountMap();
  });

  it('renders <Minimap /> unconditionally across NeighbourhoodView, SystemView, and PlanetView even without ?focus=', async () => {
    const store = createSpatialEntityStore();

    // 1. NeighbourhoodView without ?focus=
    let g: ReturnType<typeof render>;
    await act(async () => {
      g = render(
        createElement(
          SpatialEntityProvider,
          { store },
          createElement(NeighbourhoodView, {
            initialCorpus: SAMPLE_CORPUS,
            locationPathname: '/neighbourhood',
            locationSearch: '',
          }),
        ),
      );
    });
    const gMinimap = g!.container.querySelector('[data-testid="minimap-panel"]');
    expect(gMinimap).not.toBeNull();
    expect(gMinimap?.getAttribute('data-scope')).toBe('neighbourhood');
    expect(g!.container.querySelector('[data-testid="details-panel"]')).toBeNull();
    g!.unmount();

    // 2. SystemView without ?focus=
    let s: ReturnType<typeof render>;
    await act(async () => {
      s = render(
        createElement(
          SpatialEntityProvider,
          { store },
          createElement(SystemView, {
            initialCorpus: SAMPLE_CORPUS,
            locationPathname: '/system/sol',
            locationSearch: '',
          }),
        ),
      );
    });
    const sMinimap = s!.container.querySelector('[data-testid="minimap-panel"]');
    expect(sMinimap).not.toBeNull();
    expect(sMinimap?.getAttribute('data-scope')).toBe('system');
    expect(s!.container.querySelector('[data-testid="details-panel"]')).toBeNull();
    s!.unmount();

    // 3. PlanetView without ?focus=
    let p: ReturnType<typeof render>;
    await act(async () => {
      p = render(
        createElement(
          SpatialEntityProvider,
          { store },
          createElement(PlanetView, {
            initialCorpus: SAMPLE_CORPUS,
            locationPathname: '/planet/earth',
            locationSearch: '',
          }),
        ),
      );
    });
    const pMinimap = p!.container.querySelector('[data-testid="minimap-panel"]');
    expect(pMinimap).not.toBeNull();
    expect(pMinimap?.getAttribute('data-scope')).toBe('planet');
    expect(p!.container.querySelector('[data-testid="details-panel"]')).toBeNull();
    p!.unmount();
  });
});
