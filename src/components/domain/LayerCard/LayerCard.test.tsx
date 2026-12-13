import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { LayerCard } from './LayerCard';
import type {
  ActiveLayerOverviewCardModel,
  ActiveLayerItemCardModel,
} from '../../../services/layerCardNavigation';

const mockOverviewCard: ActiveLayerOverviewCardModel = {
  mode: 'overview',
  layerId: 'hard-scifi',
  layerSlug: 'hard-scifi',
  title: 'Hard Sci-Fi Canon',
  subtitle: 'Hard science fiction celestial references',
  kind: 'fictional-canon',
  kindLabel: 'Fictional Canon',
  description: 'A curated overlay of worlds and systems from hard science fiction works.',
  itemCount: 12,
  source: {
    creator: 'Andy Weir',
    summary: 'Project Source',
    url: 'https://example.com/source',
  },
  closeHref: '/discover',
  startHref: '/discover?focus=tau-ceti&layer=hard-scifi:tau-ceti',
  firstItemTitle: 'Tau Ceti',
  prevHref: '/discover',
  prevLabel: 'All Tours',
  prevSubtitle: 'Discover',
  nextHref: '/discover?focus=tau-ceti&layer=hard-scifi:tau-ceti',
  nextLabel: 'Begin Tour',
  nextSubtitle: 'Tau Ceti',
  steps: [
    {
      index: 1,
      itemSlug: 'tau-ceti',
      title: 'Tau Ceti',
      href: '/discover?focus=tau-ceti&layer=hard-scifi:tau-ceti',
      isActive: false,
    },
  ],
};

const mockOverviewWithoutSource: ActiveLayerOverviewCardModel = {
  ...mockOverviewCard,
  source: undefined,
};

const mockItemCard: ActiveLayerItemCardModel = {
  mode: 'item',
  layerId: 'hard-scifi',
  layerSlug: 'hard-scifi',
  layerTitle: 'Hard Sci-Fi Canon',
  kind: 'fictional-canon',
  kindLabel: 'Fictional Canon',
  itemSlug: 'tau-ceti',
  itemTitle: 'Tau Ceti',
  subtitle: 'Project Hail Mary (Andy Weir)',
  text: 'Destination star system of the Hail Mary mission to synthesize Taumoeba.',
  stepIndex: 1,
  totalItems: 12,
  confidence: 'confirmed',
  closeHref: '/discover',
  overviewHref: '/discover?select=layer:hard-scifi&layer=hard-scifi',
  prevHref: '/discover?layer=hard-scifi:sol',
  prevLabel: 'Overview',
  prevSubtitle: 'Hard Sci-Fi Canon',
  nextHref: '/discover?layer=hard-scifi:alpha-centauri',
  nextLabel: 'Next',
  nextSubtitle: 'Alpha Centauri',
  steps: [
    {
      index: 1,
      itemSlug: 'tau-ceti',
      title: 'Tau Ceti',
      href: '/discover?focus=tau-ceti&layer=hard-scifi:tau-ceti',
      isActive: true,
    },
    {
      index: 2,
      itemSlug: 'alpha-centauri',
      title: 'Alpha Centauri',
      href: '/discover?focus=alpha-centauri&layer=hard-scifi:alpha-centauri',
      isActive: false,
    },
  ],
  inspectMapHref: '/neighbourhood?center=tau-ceti&focus=tau-ceti',
};

const mockNextItemCard: ActiveLayerItemCardModel = {
  ...mockItemCard,
  itemSlug: 'alpha-centauri',
  itemTitle: 'Alpha Centauri',
  stepIndex: 2,
};

describe('<LayerCard />', () => {
  it('returns null when card is null', () => {
    const { container } = render(<LayerCard card={null} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders overview mode without metadata clutter, with Zone 1 navigation header and collapsed tray actions', () => {
    render(<LayerCard card={mockOverviewCard} />);

    const card = screen.getByTestId('layer-card');
    expect(card).toHaveAttribute('data-card-mode', 'overview');
    expect(card).toHaveAttribute('data-layer-id', 'hard-scifi');
    expect(card).toHaveAttribute('data-tray-open', 'false');

    expect(screen.queryByTestId('layer-card-kind')).toBeNull();
    expect(screen.queryByTestId('layer-card-count')).toBeNull();
    expect(screen.queryByTestId('layer-card-confidence')).toBeNull();
    expect(screen.queryByTestId('layer-card-close')).toBeNull();

    const backLink = screen.getByTestId('layer-card-back-tours');
    expect(backLink).toHaveTextContent('All Tours');
    expect(backLink).toHaveAttribute('href', '/discover');
    expect(backLink.querySelector('[data-size="sm"] svg')).not.toBeNull();

    expect(screen.getByText('Overview')).toBeInTheDocument();

    const sourceButton = screen.getByTestId('layer-card-source');
    expect(sourceButton).toHaveTextContent('Source');
    expect(sourceButton).toHaveAttribute('href', 'https://example.com/source');
    expect(sourceButton).toHaveAttribute('target', '_blank');
    expect(sourceButton).toHaveAttribute('rel', 'noopener noreferrer');
    expect(sourceButton).toHaveAttribute('data-variant', 'subtle');
    expect(sourceButton).toHaveAttribute('data-size', 'sm');
    expect(sourceButton.querySelector('[data-size="sm"] svg')).not.toBeNull();

    expect(screen.getByTestId('layer-card-title')).toHaveTextContent('Hard Sci-Fi Canon');
    expect(screen.getByTestId('layer-card-subtitle')).toHaveTextContent(
      'Hard science fiction celestial references',
    );
    expect(screen.getByTestId('layer-card-description')).toHaveTextContent(
      'A curated overlay of worlds and systems from hard science fiction works.',
    );

    const prevButton = screen.getByTestId('layer-card-prev');
    expect(prevButton).toHaveAttribute('data-variant', 'default');
    expect(prevButton).toHaveAttribute('href', '/discover');
    expect(prevButton.textContent).toContain('All Tours');
    expect(prevButton.textContent).toContain('Discover');

    const startButton = screen.getByTestId('layer-card-start');
    expect(startButton).toHaveAttribute('data-variant', 'primary');
    expect(startButton).toHaveAttribute('href', mockOverviewCard.startHref);
    expect(startButton.textContent).toContain('Begin Tour');
    expect(startButton.textContent).toContain('Tau Ceti');

    const stepsNav = screen.getByRole('navigation', { name: 'Tour steps' });
    const step1 = screen.getByTestId('layer-card-step-link-1');
    expect(stepsNav).toContainElement(step1);
    expect(step1).not.toHaveAttribute('aria-current', 'step');

    const handle = screen.getByTestId('layer-card-tray-handle');
    const tray = screen.getByTestId('layer-card-tray');
    expect(handle).toHaveAttribute('role', 'button');
    expect(handle).toHaveAttribute('tabindex', '0');
    expect(handle).toHaveAttribute('aria-expanded', 'false');
    expect(handle).toHaveAttribute('aria-controls', tray.id);
    expect(handle).toHaveAttribute('aria-label', 'Show tour actions');
    expect(tray).toHaveAttribute('aria-hidden', 'true');
    expect(tray).toHaveAttribute('inert');

    const trayAllTours = screen.getByTestId('layer-card-tray-all-tours');
    expect(trayAllTours).toHaveTextContent('All Tours');
    expect(trayAllTours).toHaveAttribute('href', '/discover');
    expect(trayAllTours).toHaveAttribute('data-variant', 'default');
    expect(trayAllTours).toHaveAttribute('data-size', 'md');

    const traySource = screen.getByTestId('layer-card-tray-source');
    expect(traySource).toHaveTextContent('Source');
    expect(traySource).toHaveAttribute('href', 'https://example.com/source');
    expect(traySource).toHaveAttribute('target', '_blank');
    expect(traySource).toHaveAttribute('rel', 'noopener noreferrer');
    expect(traySource).toHaveAttribute('data-variant', 'default');
    expect(traySource).toHaveAttribute('data-size', 'md');

    expect(screen.queryByTestId('layer-card-inspect-map')).toBeNull();
  });

  it('omits source buttons when overview card has no source URL', () => {
    render(<LayerCard card={mockOverviewWithoutSource} />);

    expect(screen.queryByTestId('layer-card-source')).toBeNull();
    expect(screen.queryByTestId('layer-card-tray-source')).toBeNull();
    expect(screen.getByTestId('layer-card-tray-all-tours')).toBeInTheDocument();
  });

  it('renders item mode without metadata clutter, with tour breadcrumb header, step counter, and tray inspect map action', () => {
    render(<LayerCard card={mockItemCard} />);

    const card = screen.getByTestId('layer-card');
    expect(card).toHaveAttribute('data-card-mode', 'item');
    expect(card).toHaveAttribute('data-tray-open', 'false');

    expect(screen.queryByTestId('layer-card-kind')).toBeNull();
    expect(screen.queryByTestId('layer-card-count')).toBeNull();
    expect(screen.queryByTestId('layer-card-confidence')).toBeNull();
    expect(screen.queryByTestId('layer-card-close')).toBeNull();

    const tourNav = screen.getByRole('navigation', { name: 'Tour navigation' });
    const backLink = screen.getByTestId('layer-card-back-tours');
    const overviewLink = screen.getByTestId('layer-card-overview-link');
    expect(tourNav).toContainElement(backLink);
    expect(tourNav).toContainElement(overviewLink);
    expect(backLink).toHaveTextContent('All Tours');
    expect(backLink).toHaveAttribute('href', '/discover');
    expect(overviewLink).toHaveTextContent('Hard Sci-Fi Canon');
    expect(overviewLink).toHaveAttribute('href', mockItemCard.overviewHref);

    expect(screen.getByTestId('layer-card-step')).toHaveTextContent('1 of 12');
    expect(screen.getByTestId('layer-card-title')).toHaveTextContent('Tau Ceti');
    expect(screen.getByTestId('layer-card-subtitle')).toHaveTextContent(
      'Project Hail Mary (Andy Weir)',
    );
    expect(screen.getByTestId('layer-card-text')).toHaveTextContent(
      'Destination star system of the Hail Mary mission to synthesize Taumoeba.',
    );

    const stepsNav = screen.getByRole('navigation', { name: 'Tour steps' });
    const step1 = screen.getByTestId('layer-card-step-link-1');
    const step2 = screen.getByTestId('layer-card-step-link-2');
    expect(stepsNav).toContainElement(step1);
    expect(stepsNav).toContainElement(step2);
    expect(step1).toHaveAttribute('aria-current', 'step');
    expect(step1).toHaveAttribute('data-active', 'true');
    expect(step2).not.toHaveAttribute('aria-current');

    const prevButton = screen.getByTestId('layer-card-prev');
    expect(prevButton).toHaveAttribute('data-variant', 'default');
    expect(prevButton).toHaveAttribute('href', mockItemCard.prevHref);
    expect(prevButton.textContent).toContain(mockItemCard.prevLabel);
    expect(prevButton.textContent).toContain(mockItemCard.prevSubtitle);

    const nextButton = screen.getByTestId('layer-card-next');
    expect(nextButton).toHaveAttribute('data-variant', 'primary');
    expect(nextButton).toHaveAttribute('href', mockItemCard.nextHref);
    expect(nextButton.textContent).toContain(mockItemCard.nextLabel);
    expect(nextButton.textContent).toContain(mockItemCard.nextSubtitle);

    const tray = screen.getByTestId('layer-card-tray');
    const trayAllTours = screen.getByTestId('layer-card-tray-all-tours');
    const inspectMap = screen.getByTestId('layer-card-inspect-map');
    expect(tray).toContainElement(trayAllTours);
    expect(tray).toContainElement(inspectMap);
    expect(trayAllTours).toHaveTextContent('All Tours');
    expect(trayAllTours).toHaveAttribute('href', '/discover');
    expect(inspectMap).toHaveTextContent('Inspect on Map');
    expect(inspectMap).toHaveAttribute(
      'href',
      '/neighbourhood?center=tau-ceti&focus=tau-ceti',
    );
    expect(screen.queryByTestId('layer-card-tray-source')).toBeNull();
  });

  it('toggles mobile tray open and closed via handle click and keyboard interactions', () => {
    render(<LayerCard card={mockItemCard} />);

    const card = screen.getByTestId('layer-card');
    const handle = screen.getByTestId('layer-card-tray-handle');
    const tray = screen.getByTestId('layer-card-tray');

    expect(card).toHaveAttribute('data-tray-open', 'false');
    expect(handle).toHaveAttribute('aria-expanded', 'false');
    expect(handle).toHaveAttribute('aria-label', 'Show tour actions');
    expect(tray).toHaveAttribute('aria-hidden', 'true');
    expect(tray).toHaveAttribute('inert');

    fireEvent.click(handle);
    expect(card).toHaveAttribute('data-tray-open', 'true');
    expect(handle).toHaveAttribute('aria-expanded', 'true');
    expect(handle).toHaveAttribute('aria-label', 'Hide tour actions');
    expect(tray).toHaveAttribute('aria-hidden', 'false');
    expect(tray).not.toHaveAttribute('inert');

    fireEvent.click(handle);
    expect(card).toHaveAttribute('data-tray-open', 'false');

    fireEvent.keyDown(handle, { key: 'Enter' });
    expect(card).toHaveAttribute('data-tray-open', 'true');

    fireEvent.keyDown(handle, { key: 'Escape' });
    expect(card).toHaveAttribute('data-tray-open', 'false');

    fireEvent.keyDown(handle, { key: ' ' });
    expect(card).toHaveAttribute('data-tray-open', 'true');

    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    expect(card).toHaveAttribute('data-tray-open', 'false');

    fireEvent.keyDown(handle, { key: 'ArrowUp' });
    expect(card).toHaveAttribute('data-tray-open', 'true');

    fireEvent.keyDown(handle, { key: 'ArrowUp' });
    expect(card).toHaveAttribute('data-tray-open', 'true');
  });

  it('supports pointer swipe gestures on handle and non-interactive surface, suppresses synthetic click, and ignores interactive elements', () => {
    render(<LayerCard card={mockItemCard} />);

    const card = screen.getByTestId('layer-card');
    const handle = screen.getByTestId('layer-card-tray-handle');
    const prose = screen.getByTestId('layer-card-text');
    const prevLink = screen.getByTestId('layer-card-prev');

    fireEvent.pointerDown(handle, { pointerId: 1, clientX: 100, clientY: 300, button: 0 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 100, clientY: 284 });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 100, clientY: 284 });
    expect(card).toHaveAttribute('data-tray-open', 'false');

    fireEvent.pointerDown(handle, { pointerId: 2, clientX: 100, clientY: 300, button: 0 });
    fireEvent.pointerMove(window, { pointerId: 2, clientX: 145, clientY: 270 });
    fireEvent.pointerUp(window, { pointerId: 2, clientX: 145, clientY: 270 });
    expect(card).toHaveAttribute('data-tray-open', 'false');

    fireEvent.pointerDown(handle, { pointerId: 3, clientX: 100, clientY: 300, button: 0 });
    fireEvent.pointerMove(window, { pointerId: 3, clientX: 104, clientY: 270 });
    fireEvent.pointerUp(window, { pointerId: 3, clientX: 104, clientY: 270 });
    expect(card).toHaveAttribute('data-tray-open', 'true');

    fireEvent.click(handle);
    expect(card).toHaveAttribute('data-tray-open', 'true');

    fireEvent.pointerDown(prose, { pointerId: 4, clientX: 100, clientY: 300, button: 0 });
    fireEvent.pointerMove(window, { pointerId: 4, clientX: 100, clientY: 326 });
    fireEvent.pointerUp(window, { pointerId: 4, clientX: 100, clientY: 326 });
    expect(card).toHaveAttribute('data-tray-open', 'false');

    fireEvent.pointerDown(prevLink, { pointerId: 5, clientX: 50, clientY: 300, button: 0 });
    fireEvent.pointerMove(window, { pointerId: 5, clientX: 50, clientY: 250 });
    fireEvent.pointerUp(window, { pointerId: 5, clientX: 50, clientY: 250 });
    expect(card).toHaveAttribute('data-tray-open', 'false');
  });

  it('resets the mobile tray to collapsed when the active stop or mode changes', () => {
    const { rerender } = render(<LayerCard card={mockItemCard} />);

    fireEvent.click(screen.getByTestId('layer-card-tray-handle'));
    expect(screen.getByTestId('layer-card')).toHaveAttribute('data-tray-open', 'true');

    rerender(<LayerCard card={mockNextItemCard} />);
    expect(screen.getByTestId('layer-card')).toHaveAttribute('data-tray-open', 'false');
    expect(screen.getByTestId('layer-card-tray-handle')).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(screen.getByTestId('layer-card-tray-handle'));
    expect(screen.getByTestId('layer-card')).toHaveAttribute('data-tray-open', 'true');

    rerender(<LayerCard card={mockOverviewCard} />);
    expect(screen.getByTestId('layer-card')).toHaveAttribute('data-tray-open', 'false');
    expect(screen.getByTestId('layer-card-tray-handle')).toHaveAttribute('aria-expanded', 'false');
  });
});
