import { describe, it, expect, vi, afterEach } from 'vitest';
import type { ReactNode } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { SearchResultItem } from './SearchResultItem';
import { formatPlanetCountSummary } from './searchResultFormatting';
import { SearchContext, type SearchContextValue } from '../Search/SearchContext';
import { executeCatalogSearch } from '../../../services/search/searchExecution';
import type { SearchResultItem as SearchResultItemModel } from '../../../services/search/searchTypes';
import { useCameraStore } from '../../../stores/useCameraStore';
import { createSpatialEntityStore } from '../../canvas/entity/SpatialEntityStore';
import { SpatialEntityStoreContext } from '../../canvas/entity/SpatialEntityContext';
import { CanvasRouterBridgeContext } from '../../../hooks/useSpaLocation';
import * as prefetchModule from '../../../services/details/prefetchEntitySelection';

function makeResult(overrides: Partial<SearchResultItemModel>): SearchResultItemModel {
  return {
    id: 'sirius',
    name: 'Sirius',
    category: 'stars',
    entityKind: 'star-system',
    reticleType: 'stellar-system',
    targetView: 'neighbourhood',
    href: '/neighbourhood?focus=sirius',
    score: 1.0,
    ...overrides,
  };
}

function renderWithSearchContext(
  ui: ReactNode,
  overrides: Partial<SearchContextValue> = {},
  spatialStore?: ReturnType<typeof createSpatialEntityStore>,
) {
  const value: SearchContextValue = {
    query: 'sol',
    filter: 'all',
    status: 'ready',
    errorMessage: null,
    results: executeCatalogSearch([], { query: 'sol', filter: 'all' }),
    setQuery: vi.fn(),
    setFilter: vi.fn(),
    submitSearch: vi.fn(),
    isFocused: true,
    setIsFocused: vi.fn(),
    dismissSearch: vi.fn(),
    ...overrides,
  };
  const tree = <SearchContext.Provider value={value}>{ui}</SearchContext.Provider>;
  return render(
    spatialStore ? (
      <SpatialEntityStoreContext.Provider value={spatialStore}>
        {tree}
      </SpatialEntityStoreContext.Provider>
    ) : (
      tree
    ),
  );
}

describe('<SearchResultItem />', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useCameraStore.getState().reset();
    window.history.pushState({}, '', '/');
  });
  describe('formatPlanetCountSummary', () => {
    it('returns null for undefined or non-positive values', () => {
      expect(formatPlanetCountSummary(undefined)).toBeNull();
      expect(formatPlanetCountSummary(0)).toBeNull();
      expect(formatPlanetCountSummary(-1)).toBeNull();
    });

    it('formats singular and plural counts correctly', () => {
      expect(formatPlanetCountSummary(1)).toBe('1 planet');
      expect(formatPlanetCountSummary(8)).toBe('8 planets');
    });
  });

  const mockStarResult: SearchResultItemModel = {
    id: 'sol',
    name: 'Sol System',
    category: 'stars',
    entityKind: 'star-system',
    reticleType: 'stellar-system',
    targetView: 'system',
    href: '/system/sol',
    systemId: 'sol',
    spectralType: 'G2V',
    planetCount: 8,
    score: 1.0,
  };

  const mockLayerResult: SearchResultItemModel = {
    id: 'layer-star-trek',
    name: 'Star Trek Federation Space',
    category: 'layers',
    entityKind: 'layer',
    reticleType: 'stellar-cluster',
    targetView: 'neighbourhood',
    href: '/neighbourhood?select=layer:star-trek',
    canonTitle: 'Star Trek Canon',
    score: 0.9,
  };

  it('renders a star result with single anchor, non-interactive badges, and planet count', () => {
    render(<SearchResultItem result={mockStarResult} />);

    const item = screen.getByTestId('search-result-item');
    expect(item.getAttribute('data-entity-id')).toBe('sol');
    expect(item.getAttribute('data-category')).toBe('stars');

    // Single native anchor per row (DEC-R052)
    const links = item.querySelectorAll('a');
    expect(links.length).toBe(1);
    expect(links[0].getAttribute('href')).toBe('/system/sol');

    const reticleBadge = screen.getByTestId('result-reticle-type');
    expect(reticleBadge.tagName).not.toBe('A');
    expect(reticleBadge.closest('a')).toBe(links[0]);

    const spectralBadge = screen.getByTestId('result-spectral-badge');
    expect(spectralBadge.tagName).not.toBe('A');
    expect(spectralBadge.getAttribute('href')).toBeNull();

    expect(screen.getByText('Sol System')).toBeInTheDocument();
    expect(screen.getByTestId('result-planet-summary')).toBeInTheDocument();
  });

  it('renders a layer result with canon badge', () => {
    render(<SearchResultItem result={mockLayerResult} />);

    expect(screen.getByTestId('result-variation-layers')).toBeInTheDocument();
    expect(screen.getByText('Star Trek Canon')).toBeInTheDocument();
  });

  it('renders a bare star without spectral badge when spectral type is missing or unknown', () => {
    render(<SearchResultItem result={makeResult({ id: 'bare-star', name: 'Bare Star', href: '/neighbourhood?focus=bare-star' })} />);

    expect(screen.getByText('Bare Star')).toBeInTheDocument();
    expect(screen.queryByTestId('result-spectral-badge')).toBeNull();
  });

  it('calls onSelect and dismissSearch on single-anchor click', () => {
    const onSelect = vi.fn();
    const dismissSearch = vi.fn();

    renderWithSearchContext(
      <SearchResultItem result={mockStarResult} onSelect={onSelect} />,
      { dismissSearch },
    );

    fireEvent.click(screen.getByRole('link', { name: /sol system/i }));
    expect(dismissSearch).toHaveBeenCalledWith(mockStarResult);
    expect(onSelect).toHaveBeenCalledWith(mockStarResult);
  });

  it('invokes focusFromSearch when clicking a neighbourhood-targeted result with a focus param', () => {
    const focusFromSearchSpy = vi.fn();
    vi.spyOn(useCameraStore, 'getState').mockReturnValue({
      focusFromSearch: focusFromSearchSpy,
      setPendingCenterSlug: vi.fn(),
      setInFlightFocusSlug: vi.fn(),
    } as unknown as ReturnType<typeof useCameraStore.getState>);

    renderWithSearchContext(<SearchResultItem result={makeResult({})} />);
    fireEvent.click(screen.getByRole('link', { name: /sirius/i }));

    expect(focusFromSearchSpy).toHaveBeenCalledWith('sirius');
  });

  it('triggers hover prefetch scheduling on mouse enter and focus, cancelling on mouse leave, blur, and click', () => {
    const scheduleSpy = vi.spyOn(prefetchModule, 'scheduleHoverPrefetch').mockReturnValue();
    const cancelSpy = vi.spyOn(prefetchModule, 'cancelHoverPrefetch').mockReturnValue();

    render(<SearchResultItem result={mockStarResult} />);

    const link = screen.getByRole('link', { name: /sol system/i });
    fireEvent.mouseEnter(link);
    expect(scheduleSpy).toHaveBeenCalledWith('sol', 'sol', undefined, undefined, 'system');
    fireEvent.mouseLeave(link);
    expect(cancelSpy).toHaveBeenCalled();
    fireEvent.focus(link);
    expect(scheduleSpy).toHaveBeenCalledWith('sol', 'sol', undefined, undefined, 'system');
    fireEvent.blur(link);
    expect(cancelSpy).toHaveBeenCalled();
    fireEvent.click(link);
    expect(cancelSpy).toHaveBeenCalled();
  });

  it('registers entity coordinates in SpatialEntityStore (replacing [0,0,0] fallback), invokes focusFromSearch, and preserves focused state after dismissSearch', () => {
    const focusFromSearchSpy = vi.fn();
    vi.spyOn(useCameraStore, 'getState').mockReturnValue({
      focusFromSearch: focusFromSearchSpy,
      setPendingCenterSlug: vi.fn(),
      setInFlightFocusSlug: vi.fn(),
    } as unknown as ReturnType<typeof useCameraStore.getState>);

    const spatialStore = createSpatialEntityStore();
    spatialStore.getState().registerEntity({
      id: 'sirius',
      name: 'Sirius',
      position: [0, 0, 0],
      classification: 'stellar-system',
    });
    spatialStore.getState().setSelectedIds(['sirius']);

    const neighbourhoodResult = makeResult({ position: [-1.61, 2.09, -0.45], spectralType: 'A1V' });
    const dismissSearch = vi.fn(() => {
      spatialStore.getState().setSelectedIds([]);
      spatialStore.getState().setFocused(null);
    });

    renderWithSearchContext(
      <SearchResultItem result={neighbourhoodResult} />,
      { query: 'sirius', dismissSearch },
      spatialStore,
    );

    fireEvent.click(screen.getByRole('link', { name: /sirius/i }));
    expect(focusFromSearchSpy).toHaveBeenCalledWith('sirius');
    expect(dismissSearch).toHaveBeenCalledWith(neighbourhoodResult);
    expect(spatialStore.getState().entities['sirius']?.position).toEqual([-1.61, 2.09, -0.45]);
    expect(spatialStore.getState().focusedId).toBe('sirius');
  });

  it('ignores modified or non-primary clicks before mutating stores or dismissing search', () => {
    const focusFromSearchSpy = vi.fn();
    vi.spyOn(useCameraStore, 'getState').mockReturnValue({
      focusFromSearch: focusFromSearchSpy,
      setPendingCenterSlug: vi.fn(),
      setInFlightFocusSlug: vi.fn(),
    } as unknown as ReturnType<typeof useCameraStore.getState>);
    const spatialStore = createSpatialEntityStore();
    const dismissSearch = vi.fn();
    const onSelect = vi.fn();
    const neighbourhoodResult = makeResult({ position: [-1.61, 2.09, -0.45] });

    renderWithSearchContext(
      <SearchResultItem result={neighbourhoodResult} onSelect={onSelect} />,
      { query: 'sirius', dismissSearch },
      spatialStore,
    );

    const link = screen.getByRole('link', { name: /sirius/i });
    fireEvent.click(link, { ctrlKey: true });
    fireEvent.click(link, { metaKey: true });
    fireEvent.click(link, { button: 1 });

    expect(focusFromSearchSpy).not.toHaveBeenCalled();
    expect(dismissSearch).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
    expect(spatialStore.getState().entities['sirius']).toBeUndefined();
    expect(spatialStore.getState().focusedId).toBeNull();
  });

  it('normalises non-slug focusParam with toUrlSlug before calling focusFromSearch', () => {
    const focusFromSearchSpy = vi.fn();
    vi.spyOn(useCameraStore, 'getState').mockReturnValue({
      focusFromSearch: focusFromSearchSpy,
      setPendingCenterSlug: vi.fn(),
      setInFlightFocusSlug: vi.fn(),
    } as unknown as ReturnType<typeof useCameraStore.getState>);

    renderWithSearchContext(
      <SearchResultItem
        result={makeResult({ id: 'alpha-centauri', name: 'Alpha Centauri', href: '/neighbourhood?focus=Alpha%20Centauri' })}
      />,
    );
    fireEvent.click(screen.getByRole('link', { name: /alpha centauri/i }));
    expect(focusFromSearchSpy).toHaveBeenCalledWith('alpha-centauri');
  });

  it('triggers focusFromSearch or triggerRecenter on intra-view system and planet search clicks', () => {
    const focusFromSearchSpy = vi.fn();
    const triggerRecenterSpy = vi.fn();
    vi.spyOn(useCameraStore, 'getState').mockReturnValue({
      focusFromSearch: focusFromSearchSpy,
      triggerRecenter: triggerRecenterSpy,
    } as unknown as ReturnType<typeof useCameraStore.getState>);

    window.history.pushState({}, '', '/system/sol');
    const planetInSol = makeResult({
      id: 'earth',
      name: 'Earth',
      category: 'planets',
      entityKind: 'planet',
      reticleType: 'terrestrial',
      targetView: 'system',
      href: '/system/sol?focus=Earth',
      systemId: 'sol',
    });
    const { unmount } = renderWithSearchContext(<SearchResultItem result={planetInSol} />);
    fireEvent.click(screen.getByRole('link', { name: /earth/i }));
    expect(focusFromSearchSpy).toHaveBeenCalledWith('earth');
    unmount();

    window.history.pushState({}, '', '/system/sol');
    renderWithSearchContext(<SearchResultItem result={mockStarResult} />);
    fireEvent.click(screen.getByRole('link', { name: /sol system/i }));
    expect(triggerRecenterSpy).toHaveBeenCalledTimes(1);
  });

  it('passes triggerRecenter: false to focusFromSearch when result href already includes ?center=', () => {
    const focusFromSearchSpy = vi.fn();
    vi.spyOn(useCameraStore, 'getState').mockReturnValue({
      focusFromSearch: focusFromSearchSpy,
      triggerRecenter: vi.fn(),
    } as unknown as ReturnType<typeof useCameraStore.getState>);

    window.history.pushState({}, '', '/system/sol');
    const centeredPlanet = makeResult({
      id: 'earth',
      name: 'Earth',
      category: 'planets',
      entityKind: 'planet',
      reticleType: 'terrestrial',
      targetView: 'system',
      href: '/system/sol?center=earth&focus=earth',
      systemId: 'sol',
    });
    renderWithSearchContext(<SearchResultItem result={centeredPlanet} />);
    fireEvent.click(screen.getByRole('link', { name: /earth/i }));
    expect(focusFromSearchSpy).toHaveBeenCalledWith('earth', { triggerRecenter: false });
  });

  it('registers kpc coordinates and focuses in-place when clicking a galaxy result while already on /galaxy', () => {
    const focusFromSearchSpy = vi.fn();
    vi.spyOn(useCameraStore, 'getState').mockReturnValue({
      focusFromSearch: focusFromSearchSpy,
      setPendingCenterSlug: vi.fn(),
      setInFlightFocusSlug: vi.fn(),
    } as unknown as ReturnType<typeof useCameraStore.getState>);
    const spatialStore = createSpatialEntityStore();
    const dismissSearch = vi.fn();
    const onSelect = vi.fn();

    window.history.pushState({}, '', '/galaxy');
    const galaxyStructure = makeResult({
      id: 'sagittarius-a-star',
      name: 'Sagittarius A*',
      category: 'structures',
      entityKind: 'galactic-structure',
      reticleType: 'black-hole',
      targetView: 'galaxy',
      href: '/galaxy?focus=sagittarius-a',
      position: [1200, -3400, -8178],
    });

    renderWithSearchContext(
      <SearchResultItem result={galaxyStructure} onSelect={onSelect} />,
      { query: 'sagittarius', dismissSearch },
      spatialStore,
    );

    fireEvent.click(screen.getByRole('link', { name: /sagittarius a\*/i }));
    expect(spatialStore.getState().entities['sagittarius-a-star']?.position).toEqual([
      1200,
      -3400,
      -8178,
    ]);
    expect(focusFromSearchSpy).toHaveBeenCalledWith('sagittarius-a');
    expect(spatialStore.getState().focusedId).toBe('sagittarius-a-star');
    expect(dismissSearch).toHaveBeenCalledWith(galaxyStructure);
    expect(onSelect).toHaveBeenCalledWith(galaxyStructure);
  });

  it('navigates via SPA without mutating outgoing neighbourhood store when clicking a galaxy result from /neighbourhood', () => {
    const focusFromSearchSpy = vi.fn();
    vi.spyOn(useCameraStore, 'getState').mockReturnValue({
      focusFromSearch: focusFromSearchSpy,
      setPendingCenterSlug: vi.fn(),
      setInFlightFocusSlug: vi.fn(),
    } as unknown as ReturnType<typeof useCameraStore.getState>);
    const spatialStore = createSpatialEntityStore();
    const dismissSearch = vi.fn();
    const onSelect = vi.fn();

    window.history.pushState({}, '', '/neighbourhood');
    const galaxyStructure = makeResult({
      id: 'carina-nebula',
      name: 'Carina Nebula',
      category: 'structures',
      entityKind: 'galactic-structure',
      reticleType: 'stellar-cluster',
      targetView: 'galaxy',
      href: '/galaxy?focus=carina-nebula',
      position: [0, 0, -2300],
    });

    renderWithSearchContext(
      <SearchResultItem result={galaxyStructure} onSelect={onSelect} />,
      { query: 'carina', dismissSearch },
      spatialStore,
    );

    fireEvent.click(screen.getByRole('link', { name: /carina nebula/i }));
    expect(spatialStore.getState().entities['carina-nebula']).toBeUndefined();
    expect(focusFromSearchSpy).not.toHaveBeenCalled();
    expect(spatialStore.getState().focusedId).toBeNull();
    expect(dismissSearch).toHaveBeenCalledWith(galaxyStructure);
    expect(onSelect).toHaveBeenCalledWith(galaxyStructure);
  });

  it('navigates via router without writing pc coordinates into outgoing /galaxy SpatialEntityStore when clicking a neighbourhood star result', () => {
    const focusFromSearchSpy = vi.spyOn(useCameraStore.getState(), 'focusFromSearch');
    const pushSpy = vi.fn();
    const spatialStore = createSpatialEntityStore();
    const dismissSearch = vi.fn();
    const onSelect = vi.fn();

    window.history.pushState({}, '', '/galaxy');
    const neighbourhoodStar = makeResult({
      id: 'tau-ceti',
      name: 'Tau Ceti',
      category: 'stars',
      entityKind: 'star-system',
      reticleType: 'stellar-system',
      targetView: 'neighbourhood',
      href: '/neighbourhood?focus=tau-ceti',
      position: [-1.9, -2.0, -2.4],
      spectralType: 'G8V',
    });

    renderWithSearchContext(
      <CanvasRouterBridgeContext.Provider
        value={{
          state: { location: { pathname: '/galaxy' } },
          history: { push: pushSpy },
        }}
      >
        <SearchResultItem result={neighbourhoodStar} onSelect={onSelect} />
      </CanvasRouterBridgeContext.Provider>,
      { query: 'tau ceti', dismissSearch },
      spatialStore,
    );

    fireEvent.click(screen.getByRole('link', { name: /tau ceti/i }));
    expect(spatialStore.getState().entities['tau-ceti']).toBeUndefined();
    expect(spatialStore.getState().focusedId).toBeNull();
    expect(focusFromSearchSpy).not.toHaveBeenCalled();
    expect(pushSpy).toHaveBeenCalledWith('/neighbourhood?focus=tau-ceti');
    expect(dismissSearch).toHaveBeenCalledWith(neighbourhoodStar);
    expect(onSelect).toHaveBeenCalledWith(neighbourhoodStar);
  });

  it('clears pendingCenterSlug and inFlightFocusSlug when navigating cross-scale from /galaxy Perseus Arm to /neighbourhood Tau Ceti', () => {
    const pushSpy = vi.fn();
    const spatialStore = createSpatialEntityStore();
    const dismissSearch = vi.fn();

    window.history.pushState({}, '', '/galaxy');
    const perseusArm = makeResult({
      id: 'perseus-arm',
      name: 'Perseus Arm',
      category: 'structures',
      entityKind: 'galactic-structure',
      reticleType: 'stellar-cluster',
      targetView: 'galaxy',
      href: '/galaxy?focus=perseus-arm',
      position: [-1600, 1400, 0],
    });
    const tauCeti = makeResult({
      id: 'tau-ceti',
      name: 'Tau Ceti',
      category: 'stars',
      entityKind: 'star-system',
      reticleType: 'stellar-system',
      targetView: 'neighbourhood',
      href: '/neighbourhood?focus=tau-ceti',
      position: [-1.9, -2.0, -2.4],
      spectralType: 'G8V',
    });

    const { rerender } = renderWithSearchContext(
      <CanvasRouterBridgeContext.Provider
        value={{
          state: { location: { pathname: '/galaxy' } },
          history: { push: pushSpy },
        }}
      >
        <SearchResultItem result={perseusArm} />
      </CanvasRouterBridgeContext.Provider>,
      { query: 'perseus', dismissSearch },
      spatialStore,
    );

    fireEvent.click(screen.getByRole('link', { name: /perseus arm/i }));
    expect(useCameraStore.getState().pendingCenterSlug).toBe('perseus-arm');

    rerender(
      <SpatialEntityStoreContext.Provider value={spatialStore}>
        <SearchContext.Provider
          value={{
            query: 'tau ceti',
            filter: 'all',
            status: 'ready',
            errorMessage: null,
            results: executeCatalogSearch([], { query: 'tau ceti', filter: 'all' }),
            setQuery: vi.fn(),
            setFilter: vi.fn(),
            submitSearch: vi.fn(),
            isFocused: true,
            setIsFocused: vi.fn(),
            dismissSearch,
          }}
        >
          <CanvasRouterBridgeContext.Provider
            value={{
              state: { location: { pathname: '/galaxy' } },
              history: { push: pushSpy },
            }}
          >
            <SearchResultItem result={tauCeti} />
          </CanvasRouterBridgeContext.Provider>
        </SearchContext.Provider>
      </SpatialEntityStoreContext.Provider>,
    );

    fireEvent.click(screen.getByRole('link', { name: /tau ceti/i }));
    expect(useCameraStore.getState().pendingCenterSlug).toBeNull();
    expect(useCameraStore.getState().inFlightFocusSlug).toBeUndefined();
    expect(pushSpy).toHaveBeenCalledWith('/neighbourhood?focus=tau-ceti');
  });
});
