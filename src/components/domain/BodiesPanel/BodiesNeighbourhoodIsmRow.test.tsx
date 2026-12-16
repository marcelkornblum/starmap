import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { NeighbourhoodBodyIsmItem } from '../../../services/details/detailsHierarchyTypes';
import { Stack } from '../../interface';
import {
  BodiesNeighbourhoodIsmRow,
  type BodiesNeighbourhoodIsmRowProps,
} from './BodiesNeighbourhoodIsmRow';

const CLOUD_ITEM: NeighbourhoodBodyIsmItem = {
  id: 'ism-test-cloud',
  slug: 'ism-test-cloud',
  name: 'Test Cloud Alpha',
  kind: 'cloud',
  confidence: 'confirmed',
  distancePc: 4.12,
  radiusPc: 1.5,
  href: '/neighbourhood?focus=ism-test-cloud',
  isFocused: false,
};

const FOCUSED_CAVITY_ITEM: NeighbourhoodBodyIsmItem = {
  id: 'ism-test-cavity',
  slug: 'ism-test-cavity',
  name: 'Test Cavity Beta',
  kind: 'bubble',
  confidence: 'candidate',
  distancePc: 0,
  radiusPc: 75,
  href: '/neighbourhood?focus=ism-test-cavity',
  isFocused: true,
};

describe('BodiesNeighbourhoodIsmRow', () => {
  it('renders title, href, stretched link, reticle symbol, confidence badge, kind badge, and pc quantities for a cloud', () => {
    render(
      <Stack as="ul">
        <BodiesNeighbourhoodIsmRow structure={CLOUD_ITEM} />
      </Stack>,
    );

    const row = screen.getByTestId('bodies-neighbourhood-ism-row-ism-test-cloud');
    expect(row).toHaveAttribute('data-ism-kind', 'cloud');
    expect(row).not.toHaveAttribute('data-selected');
    expect(row).not.toHaveAttribute('data-focused');

    const link = screen.getByTestId('bodies-neighbourhood-ism-link');
    expect(link).toHaveTextContent('Test Cloud Alpha');
    expect(link).toHaveAttribute('href', '/neighbourhood?focus=ism-test-cloud');
    expect(link).toHaveAttribute('data-stretch-link', 'true');

    expect(screen.getByTestId('bodies-neighbourhood-ism-reticle')).toHaveAttribute(
      'data-celestial-badge',
      'ism',
    );
    expect(screen.getByTestId('bodies-neighbourhood-ism-distance')).toHaveTextContent('4.12pc');

    const confidenceBadge = screen.getByTestId('bodies-neighbourhood-ism-confidence');
    expect(confidenceBadge).toHaveTextContent('Confirmed');
    expect(confidenceBadge).toHaveAttribute('data-confidence', 'confirmed');

    expect(screen.getByTestId('bodies-neighbourhood-ism-kind')).toHaveTextContent('Cloud');
    expect(screen.getByTestId('bodies-neighbourhood-ism-extent')).toHaveTextContent('3pc');
  });

  it('renders focused state and Cavity badge for a focused bubble', () => {
    render(
      <Stack as="ul">
        <BodiesNeighbourhoodIsmRow structure={FOCUSED_CAVITY_ITEM} />
      </Stack>,
    );

    const row = screen.getByTestId('bodies-neighbourhood-ism-row-ism-test-cavity');
    expect(row).toHaveAttribute('data-ism-kind', 'bubble');
    expect(row).toHaveAttribute('data-selected', 'true');
    expect(row).toHaveAttribute('data-focused', 'true');

    expect(screen.getByTestId('bodies-neighbourhood-ism-distance')).toHaveTextContent('0pc');
    expect(screen.getByTestId('bodies-neighbourhood-ism-confidence')).toHaveTextContent('Candidate');
    expect(screen.getByTestId('bodies-neighbourhood-ism-kind')).toHaveTextContent('Cavity');
    expect(screen.getByTestId('bodies-neighbourhood-ism-extent')).toHaveTextContent('150pc');
  });

  it('handles mouseEnter, mouseLeave, focus, and blur hover callbacks', () => {
    const onHoverEntity = vi.fn();
    render(
      <Stack as="ul">
        <BodiesNeighbourhoodIsmRow
          structure={CLOUD_ITEM}
          onHoverEntity={onHoverEntity}
        />
      </Stack>,
    );

    const row = screen.getByTestId('bodies-neighbourhood-ism-row-ism-test-cloud');
    fireEvent.mouseEnter(row);
    expect(onHoverEntity).toHaveBeenCalledWith('ism-test-cloud');
    fireEvent.mouseLeave(row);
    expect(onHoverEntity).toHaveBeenCalledWith(null);
    fireEvent.focus(row);
    expect(onHoverEntity).toHaveBeenCalledWith('ism-test-cloud');
    fireEvent.blur(row);
    expect(onHoverEntity).toHaveBeenCalledWith(null);
  });

  it('compares row props structurally via React.memo comparator', () => {
    const compare = (
      BodiesNeighbourhoodIsmRow as unknown as {
        compare?: (prev: BodiesNeighbourhoodIsmRowProps, next: BodiesNeighbourhoodIsmRowProps) => boolean;
      }
    ).compare;

    expect(compare).toBeTypeOf('function');
    expect(
      compare?.(
        { structure: CLOUD_ITEM },
        { structure: { ...CLOUD_ITEM } },
      ),
    ).toBe(true);

    expect(
      compare?.(
        { structure: CLOUD_ITEM },
        { structure: { ...CLOUD_ITEM, isFocused: true } },
      ),
    ).toBe(false);
  });
});
