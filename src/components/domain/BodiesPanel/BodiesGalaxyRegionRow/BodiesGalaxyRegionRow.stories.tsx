import type { Meta, StoryObj } from '@storybook/react-vite';
import { BodiesGalaxyRegionRow } from './BodiesGalaxyRegionRow';
import type { GalaxyBodyRegionItem } from '../../../../services/details/detailsHierarchyTypes';
import storyStyles from '../../domainStories.module.css';

const focusedOriginRegion: GalaxyBodyRegionItem = {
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
};

const activeCloudRegion: GalaxyBodyRegionItem = {
  id: 'carina-ridge',
  name: 'Carina Ridge',
  href: '/galaxy?focus=carina-ridge',
  tier: 'active',
  reticleType: 'nebula',
  categoryLabel: 'Molecular Cloud',
  confidence: 'candidate',
  distanceFromFocus: { value: 1.45, unit: 'kpc' },
  characteristicRadius: { value: 420, unit: 'pc' },
};

const selectedLandmarkRegion: GalaxyBodyRegionItem = {
  id: 'perseus-spur',
  name: 'Perseus Spur',
  href: '/galaxy?focus=perseus-spur',
  tier: 'selected',
  reticleType: 'barycentre',
  categoryLabel: 'Spiral Arm / Landmark',
  confidence: 'projected',
  distanceFromFocus: { value: 2.1, unit: 'kpc' },
};

const meta: Meta<typeof BodiesGalaxyRegionRow> = {
  title: 'DOMAIN/Panels/BodiesGalaxyRegionRow',
  component: BodiesGalaxyRegionRow,
  parameters: {
    layout: 'centered',
  },
  decorators: [
    (Story) => (
      <div className={storyStyles.panelContainer}>
        <ul className={storyStyles.listContainer}>
          <Story />
        </ul>
      </div>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof BodiesGalaxyRegionRow>;

export const FocusedOrigin: Story = {
  args: {
    region: focusedOriginRegion,
    isItemFocused: true,
    isItemSelected: false,
    isItemHovered: false,
  },
};

export const ActiveCloud: Story = {
  args: {
    region: activeCloudRegion,
    isItemFocused: false,
    isItemSelected: false,
    isItemHovered: false,
  },
};

export const SelectedLandmark: Story = {
  args: {
    region: selectedLandmarkRegion,
    isItemFocused: false,
    isItemSelected: true,
    isItemHovered: true,
  },
};
