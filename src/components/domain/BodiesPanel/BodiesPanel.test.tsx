import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { BodiesPanel } from './BodiesPanel';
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

const mockGalaxyFixture: GalaxyBodiesSummary = {
  scope: 'galaxy',
  focusPointKpc: [0, 0, 0],
  apertureRadiusKpc: 1.5,
  focusedRegionId: 'reg-origin',
  focusedRegionName: 'Origin Marker',
  selectedEntityIds: ['reg-cloud'],
  regions: [
    {
      id: 'reg-origin',
      slug: 'reg-origin',
      name: 'Origin Marker',
      kind: 'origin',
      reticleType: 'star',
      confidence: 'confirmed',
      regime: 'empirical',
      href: '/galaxy?focus=reg-origin',
      isFocused: true,
      isSelected: false,
      distanceFromFocus: { value: 0, unit: 'kpc' },
      heliocentricDistance: { value: 0, unit: 'kpc' },
      galactocentricRadius: { value: 8.178, unit: 'kpc' },
    },
    {
      id: 'reg-cloud',
      slug: 'reg-cloud',
      name: 'Filament Cloud',
      kind: 'cloud',
      reticleType: 'nebula',
      confidence: 'candidate',
      regime: 'radio-kinematic',
      href: '/galaxy?focus=reg-cloud',
      isFocused: false,
      isSelected: true,
      distanceFromFocus: { value: 0.42, unit: 'kpc' },
      heliocentricDistance: { value: 0.42, unit: 'kpc' },
      galactocentricRadius: { value: 8.3, unit: 'kpc' },
      span: { value: 1.4, unit: 'kpc' },
    },
  ],
};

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

  it('renders galaxy scope with distance caption, region rows, stretched links, and hover interactions', () => {
    const onHoverEntity = vi.fn();
    renderWithProvider(
      <BodiesPanel
        elements={mockGalaxyFixture}
        onHoverEntity={onHoverEntity}
      />,
    );

    const panel = screen.getByTestId('bodies-panel');
    expect(panel).toHaveAttribute('data-scope', 'galaxy');
    expect(panel).toHaveAttribute('data-aperture-radius-kpc', '1.5');
    expect(screen.getByText('Distances from Origin Marker')).toBeInTheDocument();

    const list = screen.getByTestId('bodies-galaxy-regions-list');
    expect(list.tagName).toBe('UL');

    const regionItems = screen.getAllByTestId('bodies-galaxy-region-item');
    expect(regionItems).toHaveLength(2);
    expect(regionItems[0]).toHaveAttribute('data-region-id', 'reg-origin');
    expect(regionItems[0]).toHaveAttribute('data-focused', 'true');
    expect(regionItems[1]).toHaveAttribute('data-region-id', 'reg-cloud');
    expect(regionItems[1]).toHaveAttribute('data-selected', 'true');

    const regionLinks = screen.getAllByTestId('bodies-galaxy-region-link');
    expect(regionLinks).toHaveLength(2);
    for (const link of regionLinks) {
      expect(link.tagName).toBe('A');
      expect(link).toHaveAttribute('data-stretch-link', 'true');
      expect(link.querySelector('a')).toBeNull();
    }

    fireEvent.mouseEnter(regionItems[0]);
    expect(onHoverEntity).toHaveBeenCalledWith('reg-origin');
    fireEvent.mouseLeave(regionItems[0]);
    expect(onHoverEntity).toHaveBeenCalledWith(null);
    fireEvent.focus(regionItems[1]);
    expect(onHoverEntity).toHaveBeenCalledWith('reg-cloud');
    fireEvent.blur(regionItems[1]);
    expect(onHoverEntity).toHaveBeenCalledWith(null);
  });

  it('renders empty state when galaxy scope has no overlapping regions', () => {
    renderWithProvider(
      <BodiesPanel
        elements={{
          scope: 'galaxy',
          focusPointKpc: [20, 20, 0],
          apertureRadiusKpc: 0.4,
          regions: [],
        }}
      />,
    );

    expect(screen.getByTestId('bodies-galaxy-regions-empty')).toBeInTheDocument();
  });

  it('renders overlapping neighbourhood ISM structures in bodies-neighbourhood-ism-list alongside systems and forwards selection/hover/focus state', () => {
    const onHoverEntity = vi.fn();
    renderWithProvider(
      <BodiesPanel
        elements={{
          ...mockNeighbourhoodFixture,
          selectedEntityIds: ['ism-test-cloud'],
          ismStructures: [
            {
              id: 'ism-test-cloud',
              slug: 'ism-test-cloud',
              name: 'Test Cloud Alpha',
              kind: 'cloud',
              confidence: 'confirmed',
              distanceFromFocus: { value: 4.5, unit: 'pc' },
              extent: { value: 4, unit: 'pc' },
              href: '/neighbourhood?focus=ism-test-cloud',
              isFocused: false,
              isSelected: true,
            },
          ],
        }}
        hoveredEntityId="ism-test-cloud"
        onHoverEntity={onHoverEntity}
      />,
    );

    expect(screen.getAllByTestId('bodies-neighbourhood-system-item')).toHaveLength(2);
    expect(
      screen.getByRole('heading', { level: 3, name: 'Interstellar Medium' }),
    ).toBeInTheDocument();

    const ismList = screen.getByTestId('bodies-neighbourhood-ism-list');
    expect(ismList.tagName).toBe('UL');

    const ismRow = screen.getByTestId('bodies-neighbourhood-ism-item');
    expect(ismList).toContainElement(ismRow);
    expect(ismRow).toHaveAttribute('data-ism-id', 'ism-test-cloud');
    expect(ismRow).toHaveAttribute('data-ism-kind', 'cloud');
    expect(ismRow).toHaveAttribute('data-selected', 'true');
    expect(ismRow).toHaveAttribute('data-hovered', 'true');

    fireEvent.mouseEnter(ismRow);
    expect(onHoverEntity).toHaveBeenCalledWith('ism-test-cloud');
  });

  it('keeps overlapping ISM structures rendered when systems list is empty (dense star cutoff)', () => {
    renderWithProvider(
      <BodiesPanel
        elements={{
          ...mockNeighbourhoodFixture,
          systems: [],
          ismStructures: [
            {
              id: 'ism-test-cavity',
              slug: 'ism-test-cavity',
              name: 'Test Cavity Beta',
              kind: 'bubble',
              confidence: 'candidate',
              distanceFromFocus: { value: 12.4, unit: 'pc' },
              extent: { value: 150, unit: 'pc' },
              href: '/neighbourhood?focus=ism-test-cavity',
              isFocused: true,
              isSelected: false,
            },
          ],
        }}
      />,
    );

    expect(screen.queryByTestId('bodies-neighbourhood-systems-empty')).toBeNull();
    expect(
      screen.getByRole('heading', { level: 3, name: 'Interstellar Medium' }),
    ).toBeInTheDocument();
    const ismList = screen.getByTestId('bodies-neighbourhood-ism-list');
    expect(ismList).toBeInTheDocument();
    const ismRow = screen.getByTestId('bodies-neighbourhood-ism-item');
    expect(ismRow).toHaveAttribute('data-ism-id', 'ism-test-cavity');
    expect(ismRow).toHaveAttribute('data-focused', 'true');
    expect(ismRow).toHaveAttribute('data-selected', 'true');
  });

  it('renders empty state and omits Interstellar Medium heading when both neighbourhood systems and ismStructures are empty', () => {
    renderWithProvider(
      <BodiesPanel
        elements={{
          ...mockNeighbourhoodFixture,
          systems: [],
          ismStructures: [],
        }}
      />,
    );

    expect(screen.getByTestId('bodies-neighbourhood-systems-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('bodies-neighbourhood-ism-list')).toBeNull();
    expect(
      screen.queryByRole('heading', { level: 3, name: 'Interstellar Medium' }),
    ).toBeNull();
  });
});
