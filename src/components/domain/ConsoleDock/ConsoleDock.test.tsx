import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { ConsoleDock } from './ConsoleDock';

const mockSpaLinkClick = vi.fn();

vi.mock('../../../hooks/spaNavigation', () => ({
  useSpaLinkClick: () => mockSpaLinkClick,
}));

describe('<ConsoleDock />', () => {
  beforeEach(() => {
    mockSpaLinkClick.mockReset();
  });
  it('renders primary navigation landmark inside Tier 2 Dock with Icon-wrapped Map, Discover, and Guide items', () => {
    render(<ConsoleDock activeItem="map" />);

    const nav = screen.getByRole('navigation', { name: 'Primary navigation' });
    expect(nav).toHaveAttribute('data-testid', 'console-dock');
    expect(nav.parentElement).toHaveAttribute('data-position', 'floating');
    expect(nav.parentElement).toHaveAttribute('data-padded', 'false');

    const mapItem = screen.getByTestId('console-dock-map');
    const discoverItem = screen.getByTestId('console-dock-discover');
    const guideItem = screen.getByTestId('console-dock-guide');

    expect(mapItem).toHaveAttribute('data-dock-item');
    expect(discoverItem).toHaveAttribute('data-dock-item');
    expect(guideItem).toHaveAttribute('data-dock-item');

    expect(mapItem).toHaveTextContent('Map');
    expect(discoverItem).toHaveTextContent('Discover');
    expect(guideItem).toHaveTextContent('Guide');

    for (const item of [mapItem, discoverItem, guideItem]) {
      const svg = item.querySelector('svg');
      expect(svg).toHaveAttribute('aria-hidden', 'true');
      expect(svg?.parentElement).toHaveAttribute('data-size', 'md');
      expect(svg?.parentElement).toHaveAttribute('aria-hidden', 'true');
    }
  });

  it('uses default hrefs for Map, Discover, and Guide and sets active state on activeItem="map"', () => {
    render(<ConsoleDock activeItem="map" />);

    const mapItem = screen.getByTestId('console-dock-map');
    expect(mapItem.tagName.toLowerCase()).toBe('a');
    expect(mapItem).toHaveAttribute('href', '/neighbourhood');
    expect(mapItem).toHaveAttribute('aria-current', 'page');
    expect(mapItem).toHaveAttribute('data-variant', 'subtle');
    expect(mapItem).toHaveAttribute('data-selected', 'true');
    expect(mapItem).toHaveAttribute('data-active', 'true');

    const discoverItem = screen.getByTestId('console-dock-discover');
    expect(discoverItem.tagName.toLowerCase()).toBe('a');
    expect(discoverItem).toHaveAttribute('href', '/discover');
    expect(discoverItem).not.toHaveAttribute('aria-current');
    expect(discoverItem).toHaveAttribute('data-variant', 'subtle');
    expect(discoverItem).not.toHaveAttribute('data-selected');
    expect(discoverItem).not.toHaveAttribute('data-active');

    const guideItem = screen.getByTestId('console-dock-guide');
    expect(guideItem.tagName.toLowerCase()).toBe('a');
    expect(guideItem).toHaveAttribute('href', '/guide/star-types');
    expect(guideItem).not.toHaveAttribute('aria-current');
    expect(guideItem).toHaveAttribute('data-variant', 'subtle');
    expect(guideItem).not.toHaveAttribute('data-selected');
    expect(guideItem).not.toHaveAttribute('data-active');
  });

  it('renders Discover as a link with discoverHref and sets active state when activeItem="discover"', () => {
    render(
      <ConsoleDock
        activeItem="discover"
        discoverHref="/discover/system/tau-ceti?focus=tau-ceti-e"
      />,
    );

    const discoverLink = screen.getByTestId('console-dock-discover');
    expect(discoverLink.tagName.toLowerCase()).toBe('a');
    expect(discoverLink).toHaveAttribute('href', '/discover/system/tau-ceti?focus=tau-ceti-e');
    expect(discoverLink).toHaveAttribute('aria-current', 'page');
    expect(discoverLink).toHaveAttribute('data-variant', 'subtle');
    expect(discoverLink).toHaveAttribute('data-selected', 'true');
    expect(discoverLink).toHaveAttribute('data-active', 'true');
  });

  it('invokes onNavigateItem for Map, Discover, and Guide on plain clicks', () => {
    const onNavigateItem = vi.fn();
    render(
      <ConsoleDock
        activeItem="discover"
        mapHref="/neighbourhood?center=sol"
        discoverHref="/discover"
        guideHref="/guide/planet-types"
        onNavigateItem={onNavigateItem}
      />,
    );

    const mapLink = screen.getByTestId('console-dock-map');
    const discoverLink = screen.getByTestId('console-dock-discover');
    const guideLink = screen.getByTestId('console-dock-guide');
    expect(mapLink).toHaveAttribute('href', '/neighbourhood?center=sol');
    expect(discoverLink).toHaveAttribute('href', '/discover');
    expect(guideLink).toHaveAttribute('href', '/guide/planet-types');

    fireEvent.click(mapLink);
    expect(onNavigateItem).toHaveBeenCalledWith('map');

    fireEvent.click(discoverLink);
    expect(onNavigateItem).toHaveBeenCalledWith('discover');

    fireEvent.click(guideLink);
    expect(onNavigateItem).toHaveBeenCalledWith('guide');
  });

  it('does not invoke onNavigateItem on modified-key clicks (e.g. ctrlKey)', () => {
    const onNavigateItem = vi.fn();
    render(
      <ConsoleDock
        activeItem="discover"
        mapHref="/neighbourhood"
        discoverHref="/discover"
        guideHref="/guide/star-types"
        onNavigateItem={onNavigateItem}
      />,
    );

    const mapLink = screen.getByTestId('console-dock-map');
    const discoverLink = screen.getByTestId('console-dock-discover');
    const guideLink = screen.getByTestId('console-dock-guide');

    fireEvent.click(mapLink, { ctrlKey: true });
    fireEvent.click(discoverLink, { ctrlKey: true });
    fireEvent.click(guideLink, { ctrlKey: true });
    expect(onNavigateItem).not.toHaveBeenCalled();
  });

  it('sets active state on Guide when activeItem="guide" and renders Discover as link', () => {
    render(<ConsoleDock activeItem="guide" />);

    const guideItem = screen.getByTestId('console-dock-guide');
    expect(guideItem).toHaveAttribute('aria-current', 'page');
    expect(guideItem).toHaveAttribute('data-variant', 'subtle');
    expect(guideItem).toHaveAttribute('data-selected', 'true');
    expect(guideItem).toHaveAttribute('data-active', 'true');

    const mapItem = screen.getByTestId('console-dock-map');
    expect(mapItem).not.toHaveAttribute('aria-current');
    expect(mapItem).toHaveAttribute('data-variant', 'subtle');
    expect(mapItem).not.toHaveAttribute('data-selected');

    const discoverLink = screen.getByTestId('console-dock-discover');
    expect(discoverLink.tagName.toLowerCase()).toBe('a');
    expect(discoverLink).toHaveAttribute('href', '/discover');
    expect(discoverLink).not.toHaveAttribute('aria-current');
  });

  it('prevents default navigation on unmodified primary click of the active item by default while still invoking onNavigateItem', () => {
    const onNavigateItem = vi.fn();
    render(
      <ConsoleDock
        activeItem="discover"
        discoverHref="/discover/system/tau-ceti?focus=tau-ceti-e"
        onNavigateItem={onNavigateItem}
      />,
    );

    const discoverLink = screen.getByTestId('console-dock-discover');
    const clickEvent = createEvent.click(discoverLink, { button: 0 });
    fireEvent(discoverLink, clickEvent);

    expect(onNavigateItem).toHaveBeenCalledWith('discover');
    expect(clickEvent.defaultPrevented).toBe(true);
  });

  it('does not prevent default when clicking an inactive item', () => {
    const onNavigateItem = vi.fn();
    render(
      <ConsoleDock
        activeItem="discover"
        mapHref="/neighbourhood"
        onNavigateItem={onNavigateItem}
      />,
    );

    const mapLink = screen.getByTestId('console-dock-map');
    const clickEvent = createEvent.click(mapLink, { button: 0 });
    fireEvent(mapLink, clickEvent);

    expect(onNavigateItem).toHaveBeenCalledWith('map');
    expect(clickEvent.defaultPrevented).toBe(false);
  });

  it('does not prevent default or call onNavigateItem on modified-key click of the active item', () => {
    const onNavigateItem = vi.fn();
    render(
      <ConsoleDock
        activeItem="map"
        mapHref="/neighbourhood"
        onNavigateItem={onNavigateItem}
      />,
    );

    const mapLink = screen.getByTestId('console-dock-map');
    const clickEvent = createEvent.click(mapLink, { button: 0, ctrlKey: true });
    fireEvent(mapLink, clickEvent);

    expect(onNavigateItem).not.toHaveBeenCalled();
    expect(clickEvent.defaultPrevented).toBe(false);
  });

  it('invokes onNavigateItem and does not prevent default on active item when suppressActiveNavigation is false', () => {
    const onNavigateItem = vi.fn();
    render(
      <ConsoleDock
        activeItem="map"
        mapHref="/system/sol?focus=earth"
        suppressActiveNavigation={false}
        onNavigateItem={onNavigateItem}
      />,
    );

    const mapLink = screen.getByTestId('console-dock-map');
    const clickEvent = createEvent.click(mapLink, { button: 0 });
    fireEvent(mapLink, clickEvent);

    expect(onNavigateItem).toHaveBeenCalledWith('map');
    expect(clickEvent.defaultPrevented).toBe(false);
  });
});
