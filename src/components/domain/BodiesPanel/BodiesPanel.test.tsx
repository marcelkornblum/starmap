import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { BodiesPanel } from './BodiesPanel';
import { hasActiveBodiesSummary } from './hasActiveBodies';
import { BodiesMinorBodyRow, type BodiesMinorBodyRowProps } from './BodiesMinorBodyRow';
import { BodiesPrimaryRow, type BodiesPrimaryRowProps } from './BodiesPrimaryRow';
import { SpatialEntityProvider } from '../../canvas/entity/SpatialEntityProvider';
import { SpatialEntityStoreContext } from '../../canvas/entity/SpatialEntityContext';
import { createSpatialEntityStore } from '../../canvas/entity/SpatialEntityStore';
import type {
  GalaxyBodiesSummary,
  NeighbourhoodBodiesSummary,
  PlanetaryBodiesSummary,
  SystemBodiesSummary,
} from '../../../services/details/detailsHierarchyTypes';

const renderWithProvider = (ui: React.ReactElement) =>
  render(<SpatialEntityProvider>{ui}</SpatialEntityProvider>);

const mockNeighbourhoodFixture: NeighbourhoodBodiesSummary = {
  scope: 'neighbourhood',
  centerId: 'sol',
  centerName: 'Sol',
  centerCoordinatesPc: [0, 0, 0],
  apertureRadiusPc: 10,
  apertureRadiusLy: 32.62,
  focusedSystemId: 'sol',
  focusedSystemName: 'Sol',
  systems: [
    {
      id: 'sol',
      name: 'Sol',
      href: '/neighbourhood?focus=sol',
      tier: 'focused',
      reticleType: 'stellar-system',
      spectralType: 'G2V',
      starTypeGuideHref: '/guide/star-types/G2V',
      planetCount: 8,
      hasHabitableCandidate: true,
      habitableZoneGuideHref: '/neighbourhood?select=tag:habitable-candidate',
      hazardCount: 0,
      hazardSummaryLabel: '0 hazards',
      hasCriticalHazard: false,
      distanceFromFocusPc: 0,
      distanceFromFocusLy: 0,
      distanceGuideHref: '/guide/metrics/distance?focus=sol',
    },
    {
      id: 'alpha-centauri',
      name: 'Alpha Centauri',
      href: '/neighbourhood?focus=alpha-centauri',
      tier: 'active',
      reticleType: 'stellar-system',
      spectralType: 'G2V',
      starTypeGuideHref: '/guide/star-types/G2V',
      planetCount: 1,
      hasHabitableCandidate: true,
      habitableZoneGuideHref: '/neighbourhood?select=tag:habitable-candidate',
      hazardCount: 1,
      hazardSummaryLabel: '1 hazard',
      hasCriticalHazard: true,
      distanceFromFocusPc: 1.34,
      distanceFromFocusLy: 4.37,
      distanceGuideHref: '/guide/metrics/distance?focus=alpha-centauri',
    },
  ],
};

const mockSystemFixture: SystemBodiesSummary = {
  scope: 'system',
  systemId: 'sol',
  systemName: 'Sol',
  systemHref: '/system/sol',
  focusedEntityId: 'earth',
  selectedEntityIds: ['earth'],
  stars: [
    {
      id: 'sol',
      name: 'Sol',
      componentDesignation: 'A',
      spectralType: 'G2V',
      mag: -26.74,
      absmag: 4.83,
      massMsun: 1.0,
      radiusRsun: 1.0,
      luminosityLsun: 1.0,
      effectiveTempK: 5778,
      href: '/system/sol?focus=sol',
    },
  ],
  planets: [
    {
      id: 'earth',
      name: 'Earth',
      composition: 'terrestrial',
      semiMajorAxisAu: 1.0,
      periodDays: 365.256,
      massMearth: 1.0,
      isHabitableCandidate: true,
      href: '/planet/earth',
    },
  ],
  moonsAndDwarfPlanets: [],
  minorBodiesAndSpacecraft: [
    {
      id: 'voyager-1',
      name: 'Voyager 1',
      href: '/system/sol?focus=voyager-1',
      categoryLabel: 'Spacecraft',
    },
  ],
  canonAnnotations: [],
};

const mockPlanetFixture: PlanetaryBodiesSummary = {
  scope: 'planet',
  planetId: 'earth',
  planetName: 'Earth',
  planetHref: '/planet/earth',
  systemId: 'sol',
  systemName: 'Sol',
  systemHref: '/system/sol',
  focusedEntityId: 'moon',
  selectedEntityIds: ['moon'],
  planetDetail: {
    id: 'earth',
    name: 'Earth',
    composition: 'terrestrial',
    semiMajorAxisAu: 1.0,
    periodDays: 365.256,
    massMearth: 1.0,
    equilibriumTempK: 255,
    isHabitableCandidate: true,
    href: '/planet/earth',
  },
  moons: [
    {
      id: 'moon',
      name: 'Moon',
      href: '/planet/earth?focus=moon',
      categoryLabel: 'Moon',
    },
  ],
  minorBodiesAndSpacecraft: [],
  canonAnnotations: [],
};

const mockGalaxyFixture: GalaxyBodiesSummary = {
  scope: 'galaxy',
  centerId: 'solar-quadrant',
  centerName: 'Solar Quadrant',
  centerCoordinatesPc: [400, 200, 0],
  apertureRadiusPc: 4_500,
  focusedEntityId: 'cygnus-cavity',
  focusedEntityName: 'Cygnus Cavity',
  selectedEntityIds: ['carina-ridge'],
  regions: [
    {
      id: 'cygnus-cavity',
      name: 'Cygnus Cavity',
      href: '/galaxy?focus=cygnus-cavity',
      tier: 'focused',
      reticleType: 'ism',
      categoryLabel: 'Superbubble Cavity',
      confidence: 'confirmed',
      distanceFromFocus: { value: 0, unit: 'kpc' },
      characteristicRadius: { value: 145, unit: 'pc' },
      isFocusedOrigin: true,
    },
    {
      id: 'carina-ridge',
      name: 'Carina Ridge',
      href: '/galaxy?focus=carina-ridge',
      tier: 'selected',
      reticleType: 'nebula',
      categoryLabel: 'Molecular Cloud',
      confidence: 'candidate',
      distanceFromFocus: { value: 1.45, unit: 'kpc' },
      characteristicRadius: { value: 420, unit: 'pc' },
    },
  ],
};

describe('<BodiesPanel />', () => {
  it('returns null when elements is null', () => {
    const { container } = renderWithProvider(<BodiesPanel elements={null} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders neighbourhood scope with distance caption and handles hover interactions', () => {
    const onHoverEntity = vi.fn();
    renderWithProvider(
      <BodiesPanel
        elements={mockNeighbourhoodFixture}
        onHoverEntity={onHoverEntity}
      />
    );

    const panel = screen.getByTestId('bodies-panel');
    expect(panel.getAttribute('data-scope')).toBe('neighbourhood');
    expect(panel.getAttribute('data-center-id')).toBe('sol');
    expect(screen.getByText('Distances from Sol')).toBeInTheDocument();

    const systemItems = screen.getAllByTestId('bodies-neighbourhood-system-item');
    expect(systemItems.length).toBe(2);

    fireEvent.mouseEnter(systemItems[0]);
    expect(onHoverEntity).toHaveBeenCalledWith('sol');

    fireEvent.mouseLeave(systemItems[0]);
    expect(onHoverEntity).toHaveBeenCalledWith(null);

    fireEvent.focus(systemItems[1]);
    expect(onHoverEntity).toHaveBeenCalledWith('alpha-centauri');

    fireEvent.blur(systemItems[1]);
    expect(onHoverEntity).toHaveBeenCalledWith(null);
  });

  it('renders system scope with primary Block rows (stars, planets, disks, dwarf planets), minor bodies, and no orbital-schematic-panel', () => {
    const richSystemFixture: SystemBodiesSummary = {
      ...mockSystemFixture,
      selectedEntityIds: ['earth', 'sol'],
      planets: [
        ...mockSystemFixture.planets,
        {
          id: 'mercury',
          name: 'Mercury',
          composition: 'terrestrial',
          semiMajorAxisAu: 0.387,
          periodDays: 87.97,
          massMearth: 0.055,
          isHabitableCandidate: false,
          href: '/planet/mercury',
        },
      ],
      disks: [
        {
          id: 'main-belt',
          name: 'Main Asteroid Belt',
          kind: 'asteroid-belt',
          kindLabel: 'Asteroid Belt',
          href: '/system/sol?focus=main-belt',
          innerRadiusAu: 2.2,
          outerRadiusAu: 3.2,
          semiMajorAxisAu: 2.7,
          composition: 'Silicate and carbonaceous asteroids',
          guideHref: '/guide/metrics/semi-major-axis',
        },
      ],
      moonsAndDwarfPlanets: [
        {
          id: 'ceres',
          name: '1 Ceres',
          href: '/system/sol?focus=ceres',
          categoryKey: 'dwarf-planet',
          categoryLabel: 'Dwarf Planet',
        },
      ],
    };

    renderWithProvider(<BodiesPanel elements={richSystemFixture} />);

    const panel = screen.getByTestId('bodies-panel');
    expect(panel.getAttribute('data-scope')).toBe('system');
    expect(panel.getAttribute('data-system-id')).toBe('sol');
    expect(screen.queryByTestId('orbital-schematic-panel')).toBeNull();

    const primaryList = screen.getByTestId('bodies-primary-list');
    expect(primaryList.tagName).toBe('UL');
    const primaryItems = screen.getAllByTestId('bodies-primary-item');
    expect(primaryItems).toHaveLength(5);

    expect(primaryItems[0]).toHaveAttribute('data-entity-id', 'sol');
    expect(primaryItems[0]).toHaveAttribute('data-block', 'true');
    expect(primaryItems[0]).toHaveAttribute('data-selected', 'true');
    expect(primaryItems[0]).not.toHaveAttribute('data-focused');
    expect(primaryItems[0].querySelectorAll('[data-celestial-badge]')).toHaveLength(1);
    expect(primaryItems[0].querySelector('[data-spectral-badge]')).not.toBeNull();
    expect(screen.getByText('G2V')).toBeInTheDocument();

    expect(primaryItems[1]).toHaveAttribute('data-entity-id', 'earth');
    expect(primaryItems[1]).toHaveAttribute('data-focused', 'true');
    expect(primaryItems[1]).toHaveAttribute('data-selected', 'true');
    expect(primaryItems[1].querySelectorAll('[data-celestial-badge]')).toHaveLength(2);
    expect(primaryItems[1].querySelector('[data-celestial-badge="terrestrial"]')).not.toBeNull();
    expect(primaryItems[1].querySelector('[data-celestial-badge="habitable-zone"]')).not.toBeNull();

    expect(primaryItems[2]).toHaveAttribute('data-entity-id', 'mercury');
    expect(primaryItems[2].querySelectorAll('[data-celestial-badge]')).toHaveLength(1);
    expect(primaryItems[2].querySelector('[data-celestial-badge="habitable-zone"]')).toBeNull();

    expect(primaryItems[3]).toHaveAttribute('data-entity-id', 'main-belt');
    expect(primaryItems[3].querySelectorAll('[data-celestial-badge]')).toHaveLength(1);

    expect(primaryItems[4]).toHaveAttribute('data-entity-id', 'ceres');
    expect(primaryItems[4].querySelectorAll('[data-celestial-badge]')).toHaveLength(1);

    const minorBodiesSection = screen.getByTestId('bodies-minor-bodies-section');
    expect(minorBodiesSection).toBeInTheDocument();

    const heading = screen.getByRole('heading', { level: 3, name: /minor bodies/i });
    expect(heading).toBeInTheDocument();
    expect(minorBodiesSection).toContainElement(heading);
    expect(heading.getAttribute('data-size')).toBe('eyebrow');

    expect(screen.getByText('Voyager 1')).toBeInTheDocument();
    expect(minorBodiesSection).toHaveAttribute('data-expanded', 'true');

    const toggle = screen.getByRole('button', { name: /Minor Bodies & Spacecraft/i });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Voyager 1')).toBeNull();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Voyager 1')).toBeInTheDocument();
  });

  it('renders empty state when no primary orbital bodies are catalogued', () => {
    const emptySystemFixture: SystemBodiesSummary = {
      ...mockSystemFixture,
      stars: [],
      planets: [],
      disks: [],
      moonsAndDwarfPlanets: [],
      minorBodiesAndSpacecraft: [],
    };

    renderWithProvider(<BodiesPanel elements={emptySystemFixture} />);
    expect(screen.getByTestId('bodies-primary-empty')).toHaveTextContent(
      'No catalogued orbital bodies',
    );
  });

  it('renders planetary scope with host planet and moons as primary Block rows', () => {
    renderWithProvider(<BodiesPanel elements={mockPlanetFixture} />);

    const panel = screen.getByTestId('bodies-panel');
    expect(panel.getAttribute('data-scope')).toBe('planet');
    expect(panel.getAttribute('data-planet-id')).toBe('earth');
    expect(screen.queryByTestId('orbital-schematic-panel')).toBeNull();

    const primaryItems = screen.getAllByTestId('bodies-primary-item');
    expect(primaryItems).toHaveLength(2);
    expect(primaryItems[0]).toHaveAttribute('data-entity-id', 'earth');
    expect(primaryItems[0].querySelectorAll('[data-celestial-badge]')).toHaveLength(1);
    expect(primaryItems[1]).toHaveAttribute('data-entity-id', 'moon');
    expect(primaryItems[1]).toHaveAttribute('data-focused', 'true');
    expect(primaryItems[1]).toHaveAttribute('data-selected', 'true');
    expect(primaryItems[1].querySelectorAll('[data-celestial-badge]')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Moon' })).toBeInTheDocument();
  });

  it('compares primary rows structurally via BodiesPrimaryRow memo comparator', () => {
    const compare = (
      BodiesPrimaryRow as unknown as {
        compare?: (prev: BodiesPrimaryRowProps, next: BodiesPrimaryRowProps) => boolean;
      }
    ).compare;
    const basePlanet = {
      kind: 'planet' as const,
      id: 'earth',
      name: 'Earth',
      href: '/planet/earth',
      composition: 'terrestrial' as const,
      isHabitableCandidate: true,
    };

    expect(compare).toBeTypeOf('function');
    expect(
      compare?.(
        { item: basePlanet, isFocused: false, isSelected: false },
        { item: { ...basePlanet }, isFocused: false, isSelected: false },
      ),
    ).toBe(true);

    expect(
      compare?.(
        { item: basePlanet, isFocused: false, isSelected: false },
        {
          item: { ...basePlanet, isHabitableCandidate: false },
          isFocused: false,
          isSelected: false,
        },
      ),
    ).toBe(false);

    expect(
      compare?.(
        { item: basePlanet, isFocused: false, isSelected: false },
        { item: { ...basePlanet }, isFocused: true, isSelected: false },
      ),
    ).toBe(false);
  });

  it('syncs primary row hover and focus to SpatialEntityStore without re-rendering system-scope BodiesPanel', () => {
    const store = createSpatialEntityStore();
    const onRender = vi.fn();

    render(
      <SpatialEntityStoreContext.Provider value={store}>
        <React.Profiler id="bodies-panel-system" onRender={onRender}>
          <BodiesPanel elements={mockSystemFixture} />
        </React.Profiler>
      </SpatialEntityStoreContext.Provider>,
    );

    expect(onRender).toHaveBeenCalled();
    onRender.mockClear();

    const primaryItems = screen.getAllByTestId('bodies-primary-item');
    fireEvent.mouseEnter(primaryItems[0]);
    expect(store.getState().hoveredId).toBe('sol');
    expect(onRender).not.toHaveBeenCalled();

    fireEvent.mouseLeave(primaryItems[0]);
    expect(store.getState().hoveredId).toBeNull();
    expect(onRender).not.toHaveBeenCalled();

    fireEvent.focus(primaryItems[1]);
    expect(store.getState().hoveredId).toBe('earth');
    expect(onRender).not.toHaveBeenCalled();

    fireEvent.blur(primaryItems[1]);
    expect(store.getState().hoveredId).toBeNull();
    expect(onRender).not.toHaveBeenCalled();

    act(() => {
      store.getState().setHovered('earth');
    });

    expect(onRender).not.toHaveBeenCalled();
  });

  it('compares minor-body rows structurally via BodiesMinorBodyRow memo comparator', () => {
    const compare = (
      BodiesMinorBodyRow as unknown as {
        compare?: (prev: BodiesMinorBodyRowProps, next: BodiesMinorBodyRowProps) => boolean;
      }
    ).compare;
    const baseBody = {
      id: 'ceres',
      name: 'Ceres',
      href: '/system/sol?focus=ceres',
      categoryKey: 'asteroid' as const,
      categoryLabel: 'Minor Body',
    };

    expect(compare).toBeTypeOf('function');
    expect(
      compare?.(
        { body: baseBody, isFocused: false, isSelected: false },
        { body: { ...baseBody }, isFocused: false, isSelected: false },
      ),
    ).toBe(true);

    expect(
      compare?.(
        { body: baseBody, isFocused: false, isSelected: false },
        { body: { ...baseBody }, isFocused: true, isSelected: false },
      ),
    ).toBe(false);
  });

  it('paginates large minor-body lists initially and reveals more on button click', () => {
    const manyMinorBodies = Array.from({ length: 120 }, (_, idx) => ({
      id: `asteroid-${idx}`,
      name: `Asteroid ${idx}`,
      href: `/system/sol?focus=asteroid-${idx}`,
      categoryKey: 'asteroid' as const,
      categoryLabel: 'Minor Body',
    }));

    renderWithProvider(
      <BodiesPanel
        elements={{
          ...mockSystemFixture,
          focusedEntityId: 'asteroid-99',
          minorBodiesAndSpacecraft: manyMinorBodies,
        }}
      />,
    );

    expect(screen.getAllByTestId('bodies-minor-body-item')).toHaveLength(51);
    expect(screen.getByText('Asteroid 99')).toBeInTheDocument();

    const showMoreBtn = screen.getByTestId('bodies-minor-bodies-show-more');
    expect(showMoreBtn).toBeInTheDocument();
    expect(showMoreBtn).toHaveAttribute('data-variant', 'default');
    expect(showMoreBtn).toHaveAttribute('data-size', 'sm');

    fireEvent.click(showMoreBtn);
    expect(screen.getAllByTestId('bodies-minor-body-item')).toHaveLength(100);
    expect(screen.getByTestId('bodies-minor-bodies-show-more')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('bodies-minor-bodies-show-more'));
    expect(screen.getAllByTestId('bodies-minor-body-item')).toHaveLength(120);
    expect(screen.queryByTestId('bodies-minor-bodies-show-more')).toBeNull();
  });

  it('renders stretched primary links on neighbourhood, primary, and minor-body rows without nesting secondary anchors', () => {
    const { unmount } = renderWithProvider(<BodiesPanel elements={mockNeighbourhoodFixture} />);

    const neighbourhoodRows = screen.getAllByTestId('bodies-neighbourhood-system-item');
    for (const row of neighbourhoodRows) {
      const primaryLink = row.querySelector('[data-testid="bodies-neighbourhood-system-link"]');
      expect(primaryLink?.tagName).toBe('A');
      expect(primaryLink).toHaveAttribute('data-stretch-link', 'true');
      expect(primaryLink?.querySelector('a')).toBeNull();

      const anchors = Array.from(row.querySelectorAll('a'));
      expect(anchors.length).toBeGreaterThan(1);
      for (const anchor of anchors) {
        expect(anchor.querySelector('a')).toBeNull();
      }
      const secondaryAnchors = anchors.filter((a) => a !== primaryLink);
      for (const secondary of secondaryAnchors) {
        expect(secondary).not.toHaveAttribute('data-stretch-link');
      }
    }

    unmount();
    renderWithProvider(<BodiesPanel elements={mockSystemFixture} />);

    const primaryLinks = screen.getAllByTestId('bodies-item-link');
    expect(primaryLinks.length).toBeGreaterThan(0);
    for (const primaryLink of primaryLinks) {
      expect(primaryLink.tagName).toBe('A');
      expect(primaryLink).toHaveAttribute('data-stretch-link', 'true');
      expect(primaryLink.querySelector('a')).toBeNull();
    }

    const minorBodyLink = screen.getByTestId('bodies-minor-body-link');
    expect(minorBodyLink.tagName).toBe('A');
    expect(minorBodyLink).toHaveAttribute('data-stretch-link', 'true');
  });

  it('renders galaxy scope regions list, distance caption, stretched links, and bidirectional hover sync', () => {
    const store = createSpatialEntityStore();
    const onHoverEntity = vi.fn();

    render(
      <SpatialEntityStoreContext.Provider value={store}>
        <BodiesPanel elements={mockGalaxyFixture} onHoverEntity={onHoverEntity} />
      </SpatialEntityStoreContext.Provider>,
    );

    const panel = screen.getByTestId('bodies-panel');
    expect(panel).toHaveAttribute('data-scope', 'galaxy');
    expect(panel).toHaveAttribute('data-center-id', 'solar-quadrant');
    expect(panel).toHaveAttribute('data-aperture-radius-pc', '4500');

    const heading = screen.getByRole('heading', {
      level: 2,
      name: 'Galactic Regions & Landmarks',
    });
    expect(heading).toBeInTheDocument();
    expect(screen.getByTestId('bodies-distance-caption')).toHaveTextContent(
      'Distances from Cygnus Cavity',
    );

    const list = screen.getByTestId('bodies-galaxy-regions-list');
    expect(list.tagName).toBe('UL');

    const items = screen.getAllByTestId('bodies-galaxy-region-item');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveAttribute('data-focused', 'true');
    expect(items[1]).toHaveAttribute('data-selected', 'true');

    const primaryLinks = screen.getAllByTestId('bodies-galaxy-region-link');
    for (const link of primaryLinks) {
      expect(link.tagName).toBe('A');
      expect(link).toHaveAttribute('data-stretch-link', 'true');
    }

    fireEvent.mouseEnter(items[1]);
    expect(onHoverEntity).toHaveBeenCalledWith('carina-ridge');
    expect(store.getState().hoveredId).toBe('carina-ridge');

    fireEvent.mouseLeave(items[1]);
    expect(onHoverEntity).toHaveBeenCalledWith(null);
    expect(store.getState().hoveredId).toBeNull();
  });

  it('renders galaxy empty state and reports empty galaxy scope as inactive in hasActiveBodiesSummary', () => {
    const emptyGalaxyFixture: GalaxyBodiesSummary = {
      ...mockGalaxyFixture,
      focusedEntityId: undefined,
      focusedEntityName: undefined,
      selectedEntityIds: undefined,
      regions: [],
    };

    expect(hasActiveBodiesSummary(mockGalaxyFixture)).toBe(true);
    expect(hasActiveBodiesSummary(emptyGalaxyFixture)).toBe(false);

    renderWithProvider(<BodiesPanel elements={emptyGalaxyFixture} />);
    expect(screen.getByTestId('bodies-galaxy-regions-empty')).toHaveTextContent(
      'Zoom in to inspect galactic regions',
    );
  });

  it('renders neighbourhood Interstellar Medium collapsible section, handles bidirectional hover, and activates panel when systems is empty', () => {
    const store = createSpatialEntityStore();
    const onHoverEntity = vi.fn();

    const ismRegions: NonNullable<NeighbourhoodBodiesSummary['ismRegions']> = [
      {
        id: 'local-bubble',
        name: 'Local Bubble',
        href: '/neighbourhood?focus=local-bubble',
        tier: 'focused',
        reticleType: 'ism',
        categoryLabel: 'Superbubble Cavity',
        confidence: 'confirmed',
        distanceFromFocus: { value: 0, unit: 'pc' },
        characteristicRadius: { value: 145, unit: 'pc' },
        isFocusedOrigin: true,
      },
      {
        id: 'coalsack-nebula',
        name: 'Coalsack Nebula',
        href: '/neighbourhood?focus=coalsack-nebula',
        tier: 'selected',
        reticleType: 'nebula',
        categoryLabel: 'Molecular Cloud',
        confidence: 'candidate',
        distanceFromFocus: { value: 180, unit: 'pc' },
        characteristicRadius: { value: 12, unit: 'pc' },
      },
    ];

    const systemsEmptyWithIsm: NeighbourhoodBodiesSummary = {
      ...mockNeighbourhoodFixture,
      focusedSystemId: 'local-bubble',
      focusedSystemName: 'Local Bubble',
      selectedEntityIds: ['coalsack-nebula'],
      systems: [],
      ismRegions,
    };

    expect(hasActiveBodiesSummary(systemsEmptyWithIsm)).toBe(true);
    expect(
      hasActiveBodiesSummary({
        ...mockNeighbourhoodFixture,
        systems: [],
        ismRegions: [],
      }),
    ).toBe(false);

    render(
      <SpatialEntityStoreContext.Provider value={store}>
        <BodiesPanel elements={systemsEmptyWithIsm} onHoverEntity={onHoverEntity} />
      </SpatialEntityStoreContext.Provider>,
    );

    const ismSection = screen.getByTestId('bodies-neighbourhood-ism-section');
    expect(ismSection).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 3, name: /Interstellar Medium/i }),
    ).toBeInTheDocument();

    const ismList = screen.getByTestId('bodies-neighbourhood-ism-list');
    expect(ismList.tagName).toBe('UL');

    const regionRows = screen.getAllByTestId('bodies-galaxy-region-item');
    expect(regionRows).toHaveLength(2);
    expect(regionRows[0]).toHaveAttribute('data-region-id', 'local-bubble');
    expect(regionRows[0]).toHaveAttribute('data-focused', 'true');
    expect(regionRows[1]).toHaveAttribute('data-region-id', 'coalsack-nebula');
    expect(regionRows[1]).toHaveAttribute('data-selected', 'true');

    fireEvent.mouseEnter(regionRows[1]);
    expect(onHoverEntity).toHaveBeenCalledWith('coalsack-nebula');
    expect(store.getState().hoveredId).toBe('coalsack-nebula');

    fireEvent.mouseLeave(regionRows[1]);
    expect(onHoverEntity).toHaveBeenCalledWith(null);
    expect(store.getState().hoveredId).toBeNull();

    act(() => {
      store.getState().setHovered('local-bubble');
    });
    expect(regionRows[0]).toHaveAttribute('data-hovered', 'true');
  });
});
