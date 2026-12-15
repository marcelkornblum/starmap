import type { Meta, StoryObj } from '@storybook/react-vite';
import type { GalaxyBodyRegionItem } from '../../../services/details/detailsHierarchyTypes';
import { Stack } from '../../interface/layouts/Stack/Stack';
import { BodiesGalaxyRegionRow } from './BodiesGalaxyRegionRow';
import storyStyles from '../domainStories.module.css';

const SAMPLE_REGIONS: readonly GalaxyBodyRegionItem[] = [
  {
    id: 'reg-origin',
    slug: 'reg-origin',
    name: 'Heliocentric Origin',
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
    name: 'Molecular Filament',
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
  {
    id: 'reg-arm',
    slug: 'reg-arm',
    name: 'Outer Spiral Segment',
    kind: 'arm',
    reticleType: 'stellar-cluster',
    confidence: 'projected',
    regime: 'parametric',
    href: '/galaxy?focus=reg-arm',
    isFocused: false,
    isSelected: false,
    distanceFromFocus: { value: 4.82, unit: 'kpc' },
    heliocentricDistance: { value: 4.82, unit: 'kpc' },
    galactocentricRadius: { value: 13.0, unit: 'kpc' },
  },
];

const meta: Meta<typeof BodiesGalaxyRegionRow> = {
  title: 'DOMAIN/BodiesPanel/BodiesGalaxyRegionRow',
  component: BodiesGalaxyRegionRow,
  parameters: {
    layout: 'centered',
  },
};

export default meta;
type Story = StoryObj<typeof BodiesGalaxyRegionRow>;

export const BodiesGalaxyRegionRowStory: Story = {
  name: 'BodiesGalaxyRegionRow',
  args: {
    region: SAMPLE_REGIONS[1],
    isItemFocused: false,
    isItemSelected: false,
    isItemHovered: false,
  },
  render: (args) => (
    <div className={storyStyles.storyWrapper}>
      <header className={storyStyles.header}>
        <h1 className={storyStyles.title}>BodiesGalaxyRegionRow</h1>
        <p className={storyStyles.description}>
          Row item for galactic macro regions inside the Objects in View drawer.
        </p>
      </header>
      <Stack gap="loose">
        <section className={storyStyles.section}>
          <h2 className={storyStyles.sectionTitle}>Interactive Preview</h2>
          <div className={storyStyles.panelContainer}>
            <Stack as="ul" gap="fib-2">
              <BodiesGalaxyRegionRow {...args} />
            </Stack>
          </div>
        </section>
        <section className={storyStyles.section}>
          <h2 className={storyStyles.sectionTitle}>Confidence Tiers & States</h2>
          <div className={storyStyles.panelContainer}>
            <Stack as="ul" gap="fib-2">
              <BodiesGalaxyRegionRow
                region={SAMPLE_REGIONS[0]}
                isItemFocused={true}
                isItemSelected={false}
                isItemHovered={false}
              />
              <BodiesGalaxyRegionRow
                region={SAMPLE_REGIONS[1]}
                isItemFocused={false}
                isItemSelected={true}
                isItemHovered={false}
              />
              <BodiesGalaxyRegionRow
                region={SAMPLE_REGIONS[2]}
                isItemFocused={false}
                isItemSelected={false}
                isItemHovered={false}
              />
            </Stack>
          </div>
        </section>
      </Stack>
    </div>
  ),
};
