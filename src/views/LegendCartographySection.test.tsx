import { describe, it, expect } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
import {
  LEGEND_CARTOGRAPHIC_CONFIDENCE_TIERS,
  LEGEND_CARTOGRAPHIC_SHADING_ENTRIES,
} from '../content/guide';
import { LegendCartographySection } from './LegendCartographySection';

describe('<LegendCartographySection />', () => {
  it('renders all 4 galactic cartographic shading patterns and 3 confidence cadence tiers', () => {
    render(<LegendCartographySection />);

    const section = screen.getByTestId('legend-cartography-section');
    expect(section).toHaveAttribute('data-expanded', 'true');

    const patternItems = within(section).getAllByTestId('legend-cartography-item');
    expect(patternItems).toHaveLength(LEGEND_CARTOGRAPHIC_SHADING_ENTRIES.length);

    for (const entry of LEGEND_CARTOGRAPHIC_SHADING_ENTRIES) {
      const item = patternItems.find(
        (el) => el.getAttribute('data-carto-pattern') === entry.id,
      );
      expect(item).toBeDefined();
      expect(item?.textContent).toContain(entry.title);
      expect(item?.textContent).toContain(entry.patternLabel);
      expect(item?.querySelector(`[data-carto-pattern="${entry.id}"]`)).not.toBeNull();
    }

    const tierItems = within(section).getAllByTestId('legend-cartography-confidence-tier');
    expect(tierItems).toHaveLength(LEGEND_CARTOGRAPHIC_CONFIDENCE_TIERS.length);

    for (const tier of LEGEND_CARTOGRAPHIC_CONFIDENCE_TIERS) {
      const item = tierItems.find(
        (el) => el.getAttribute('data-confidence') === tier.id,
      );
      expect(item).toBeDefined();
      expect(item?.textContent).toContain(tier.label);
      expect(item?.textContent).toContain(String(tier.alphaCode));
    }
  });

  it('toggles collapsed state via CollapsibleSection button', () => {
    render(<LegendCartographySection />);

    const toggle = screen.getByRole('button', {
      name: /Galactic Cartography & Confidence Cadence/i,
    });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('legend-cartography-item')).toBeNull();
  });
});
