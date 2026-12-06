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

describe('<LayerCard />', () => {
  it('returns null when card is null', () => {
    const { container } = render(<LayerCard card={null} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders overview mode with header metadata, step progress, description, and paddle actions', () => {
    render(<LayerCard card={mockOverviewCard} />);

    const card = screen.getByTestId('layer-card');
    expect(card).toHaveAttribute('data-card-mode', 'overview');
    expect(card).toHaveAttribute('data-layer-id', 'hard-scifi');

    expect(screen.getByTestId('layer-card-title')).toHaveTextContent('Hard Sci-Fi Canon');
    expect(screen.getByTestId('layer-card-subtitle')).toHaveTextContent(
      'Hard science fiction celestial references',
    );
    expect(screen.getByTestId('layer-card-kind')).toHaveTextContent('Fictional Canon');
    expect(screen.getByTestId('layer-card-count')).toHaveTextContent('12');
    expect(screen.getByTestId('layer-card-description')).toHaveTextContent(
      'A curated overlay of worlds and systems from hard science fiction works.',
    );
    expect(screen.getByTestId('layer-card-source')).toHaveAttribute(
      'href',
      'https://example.com/source',
    );

    const closeButton = screen.getByTestId('layer-card-close');
    expect(closeButton).toHaveAttribute('aria-label', 'Close layer card');
    expect(closeButton).toHaveAttribute('data-variant', 'subtle');
    expect(closeButton.textContent).not.toContain('×');
    expect(closeButton.querySelector('[data-size="sm"] svg')).not.toBeNull();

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

    expect(screen.queryByTestId('layer-card-inspect-map')).toBeNull();
  });

  it('renders item mode with step counter, progress links, confidence, inspect map, and paddle navigation', () => {
    render(<LayerCard card={mockItemCard} />);

    const card = screen.getByTestId('layer-card');
    expect(card).toHaveAttribute('data-card-mode', 'item');

    expect(screen.getByTestId('layer-card-kind')).toHaveTextContent('Fictional Canon');
    expect(screen.getByTestId('layer-card-overview-link')).toHaveTextContent('Hard Sci-Fi Canon');
    expect(screen.getByTestId('layer-card-step')).toHaveTextContent('1 of 12');
    expect(screen.getByTestId('layer-card-title')).toHaveTextContent('Tau Ceti');
    expect(screen.getByTestId('layer-card-subtitle')).toHaveTextContent(
      'Project Hail Mary (Andy Weir)',
    );
    expect(screen.getByTestId('layer-card-text')).toHaveTextContent(
      'Destination star system of the Hail Mary mission to synthesize Taumoeba.',
    );
    expect(screen.getByTestId('layer-card-confidence')).toBeInTheDocument();

    const closeButton = screen.getByTestId('layer-card-close');
    expect(closeButton).toHaveAttribute('aria-label', 'Close layer card');
    expect(closeButton.textContent).not.toContain('×');
    expect(closeButton.querySelector('[data-size="sm"] svg')).not.toBeNull();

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

    const inspectMap = screen.getByTestId('layer-card-inspect-map');
    expect(inspectMap).toHaveTextContent('Inspect on Map');
    expect(inspectMap).toHaveAttribute(
      'href',
      '/neighbourhood?center=tau-ceti&focus=tau-ceti',
    );
  });
});
