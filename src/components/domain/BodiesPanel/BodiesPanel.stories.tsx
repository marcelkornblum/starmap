import type { Meta, StoryObj } from '@storybook/react-vite';
import { BodiesPanel } from './BodiesPanel';
import { Stack } from '../../interface/layouts/Stack/Stack';
import type {
  GalaxyBodiesSummary,
  NeighbourhoodBodiesSummary,
} from '../../../services/details/detailsHierarchyTypes';
import {
  earthPlanetaryBodiesFixture,
  solNeighbourhoodBodiesFixture,
  solSystemBodiesFixture,
} from '../../../../.storybook/helpers/bodiesPanelFixtures';

import storyStyles from '../domainStories.module.css';

const galaxyBodiesFixture: GalaxyBodiesSummary = {
  scope: 'galaxy',
  centerId: 'solar-quadrant',
  centerName: 'Solar Quadrant',
  centerCoordinatesKpc: [0.4, 0.2, 0],
  apertureRadiusKpc: 4.5,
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
    {
      id: 'perseus-spur',
      name: 'Perseus Spur',
      href: '/galaxy?focus=perseus-spur',
      tier: 'active',
      reticleType: 'barycentre',
      categoryLabel: 'Spiral Arm / Landmark',
      confidence: 'projected',
      distanceFromFocus: { value: 2.1, unit: 'kpc' },
    },
  ],
};

const neighbourhoodBodiesWithIsmFixture: NeighbourhoodBodiesSummary = {
  ...solNeighbourhoodBodiesFixture,
  ismRegions: [
    {
      id: 'local-bubble',
      name: 'Local Bubble',
      href: '/neighbourhood?focus=local-bubble',
      tier: 'active',
      reticleType: 'ism',
      categoryLabel: 'Superbubble Cavity',
      confidence: 'confirmed',
      distanceFromFocus: { value: 27, unit: 'pc' },
      characteristicRadius: { value: 145, unit: 'pc' },
    },
    {
      id: 'clic-lic',
      name: 'Local Interstellar Cloud',
      href: '/neighbourhood?focus=clic-lic',
      tier: 'active',
      reticleType: 'ism',
      categoryLabel: 'Local ISM Cloud',
      confidence: 'confirmed',
      distanceFromFocus: { value: 1.5, unit: 'pc' },
      characteristicRadius: { value: 3.2, unit: 'pc' },
    },
  ],
};

interface BodiesPanelStoryArgs {
  scope: 'galaxy' | 'system' | 'planet' | 'neighbourhood';
}

const meta: Meta<BodiesPanelStoryArgs> = {
  title: 'DOMAIN/Panels',
  parameters: {
    layout: 'centered',
  },
  argTypes: {
    scope: {
      control: 'radio',
      options: ['galaxy', 'system', 'planet', 'neighbourhood'],
      description: 'Cartographic view scope',
    },
  },
};

export default meta;
type Story = StoryObj<BodiesPanelStoryArgs>;

export const BodiesPanelStory: Story = {
  name: 'BodiesPanel',
  args: {
    scope: 'system',
  },
  render: (args) => {
    const fixture =
      args.scope === 'galaxy'
        ? galaxyBodiesFixture
        : args.scope === 'planet'
          ? earthPlanetaryBodiesFixture
          : args.scope === 'neighbourhood'
            ? neighbourhoodBodiesWithIsmFixture
            : solSystemBodiesFixture;

    return (
      <div className={storyStyles.storyWrapper}>
        <header className={storyStyles.header}>
          <h1 className={storyStyles.title}>BodiesPanel</h1>
          <p className={storyStyles.description}>
            Hierarchical catalog panel showing stars, planets, moons, and minor bodies for the current view scope.
          </p>
        </header>

        <Stack gap="loose">
          <section className={storyStyles.section}>
            <h2 className={storyStyles.sectionTitle}>Interactive Preview ({args.scope})</h2>
            <div className={storyStyles.panelContainer}>
              <BodiesPanel elements={fixture} />
            </div>
          </section>

          <section className={storyStyles.section}>
            <h2 className={storyStyles.sectionTitle}>System Scope (Sol)</h2>
            <div className={storyStyles.panelContainer}>
              <BodiesPanel elements={solSystemBodiesFixture} />
            </div>
          </section>

          <section className={storyStyles.section}>
            <h2 className={storyStyles.sectionTitle}>Planetary Scope (Earth)</h2>
            <div className={storyStyles.panelContainer}>
              <BodiesPanel elements={earthPlanetaryBodiesFixture} />
            </div>
          </section>

          <section className={storyStyles.section}>
            <h2 className={storyStyles.sectionTitle}>Neighbourhood Scope (Sol Neighbourhood)</h2>
            <div className={storyStyles.panelContainer}>
              <BodiesPanel elements={neighbourhoodBodiesWithIsmFixture} />
            </div>
          </section>

          <section className={storyStyles.section}>
            <h2 className={storyStyles.sectionTitle}>Galaxy Scope (Galactic Regions &amp; Landmarks)</h2>
            <div className={storyStyles.panelContainer}>
              <BodiesPanel elements={galaxyBodiesFixture} />
            </div>
          </section>
        </Stack>
      </div>
    );
  },
};
