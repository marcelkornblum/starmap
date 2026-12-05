import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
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
  overviewHref: '/discover?layer=hard-scifi',
  prevHref: '/discover?layer=hard-scifi:sol',
  prevLabel: 'Sol',
  prevSubtitle: 'Hard Sci-Fi Canon',
  nextHref: '/discover?layer=hard-scifi:alpha-centauri',
  nextLabel: 'Alpha Centauri',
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

describe('<LayerCard />', () => {
  it('returns null when card is null', () => {
    const { container } = render(<LayerCard card={null} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders overview mode with description, count, and start action', () => {
    render(<LayerCard card={mockOverviewCard} />);

    const card = screen.getByTestId('layer-card');
    expect(card.getAttribute('data-card-mode')).toBe('overview');
    expect(card.getAttribute('data-layer-id')).toBe('hard-scifi');

    expect(screen.getByTestId('layer-card-title').textContent).toBe('Hard Sci-Fi Canon');
    expect(screen.getByTestId('layer-card-kind').textContent).toBe('Fictional Canon');
    expect(screen.getByTestId('layer-card-count')).toBeInTheDocument();
    expect(screen.getByTestId('layer-card-source').getAttribute('href')).toBe('https://example.com/source');
    const startButton = screen.getByTestId('layer-card-start');
    expect(startButton.textContent).toContain('Explore: Tau Ceti');
    expect(startButton).toHaveAttribute('data-variant', 'primary');

    const closeButton = screen.getByTestId('layer-card-close');
    expect(closeButton).toHaveAttribute('aria-label', 'Close layer card');
    expect(closeButton).toHaveAttribute('data-variant', 'subtle');
    expect(closeButton.textContent).not.toContain('×');
    expect(closeButton.querySelector('[data-size="sm"] svg')).not.toBeNull();
  });

  it('renders item mode with step counter, text, confidence, and navigation', () => {
    render(<LayerCard card={mockItemCard} />);

    const card = screen.getByTestId('layer-card');
    expect(card.getAttribute('data-card-mode')).toBe('item');

    expect(screen.getByTestId('layer-card-overview-link').textContent).toBe('Hard Sci-Fi Canon');
    expect(screen.getByTestId('layer-card-step')).toBeInTheDocument();
    expect(screen.getByTestId('layer-card-text').textContent).toContain('Destination star system');
    expect(screen.getByTestId('layer-card-confidence')).toBeInTheDocument();

    const closeButton = screen.getByTestId('layer-card-close');
    expect(closeButton).toHaveAttribute('aria-label', 'Close layer card');
    expect(closeButton.textContent).not.toContain('×');
    expect(closeButton.querySelector('[data-size="sm"] svg')).not.toBeNull();

    const prevButton = screen.getByTestId('layer-card-prev');
    const nextButton = screen.getByTestId('layer-card-next');
    expect(prevButton.textContent).toContain('Sol');
    expect(prevButton).toHaveAttribute('data-variant', 'default');
    expect(nextButton.textContent).toContain('Alpha Centauri');
    expect(nextButton).toHaveAttribute('data-variant', 'default');
  });
});
