import type { Meta, StoryObj } from '@storybook/react-vite';
import { LayerCard } from './LayerCard';
import type {
  ActiveLayerItemCardModel,
  ActiveLayerOverviewCardModel,
} from '../../../services/layerCardNavigation';
import { Stack } from '../../interface/layouts/Stack/Stack';

import storyStyles from '../domainStories.module.css';

interface LayerCardStoryArgs {
  mode: 'overview' | 'item';
}

const overviewFixture: ActiveLayerOverviewCardModel = {
  mode: 'overview',
  layerId: 'hard-scifi',
  layerSlug: 'hard-scifi',
  title: 'Hard Sci-Fi Canon',
  kind: 'fictional-canon',
  kindLabel: 'Fictional Canon',
  description:
    'Real-sky astronomical systems featured across notable hard science fiction literature, including The Expanse, Project Hail Mary, and The Three-Body Problem.',
  itemCount: 14,
  source: {
    summary: 'Hard Sci-Fi Astronomical Bibliography',
    creator: 'Various Authors',
    url: 'https://en.wikipedia.org/wiki/Hard_science_fiction',
  },
  firstItemTitle: 'Sol (Earth / Mars / Belt)',
  startHref: '/discover?select=layer:hard-scifi&layer=hard-scifi:sol',
  prevHref: '/discover',
  prevLabel: 'All Tours',
  prevSubtitle: 'Discover',
  nextHref: '/discover?select=layer:hard-scifi&layer=hard-scifi:sol',
  nextLabel: 'Begin Tour',
  nextSubtitle: 'Sol (Earth / Mars / Belt)',
  steps: [
    {
      index: 1,
      itemSlug: 'sol',
      title: 'Sol (Earth / Mars / Belt)',
      href: '/discover?select=layer:hard-scifi&layer=hard-scifi:sol',
      isActive: false,
    },
    {
      index: 2,
      itemSlug: 'alpha-centauri',
      title: 'Alpha Centauri',
      href: '/discover?select=layer:hard-scifi&layer=hard-scifi:alpha-centauri',
      isActive: false,
    },
    {
      index: 3,
      itemSlug: 'tau-ceti',
      title: 'Tau Ceti (Hail Mary Mission)',
      href: '/discover?select=layer:hard-scifi&layer=hard-scifi:tau-ceti',
      isActive: false,
    },
  ],
  closeHref: '/discover',
};

const itemFixture: ActiveLayerItemCardModel = {
  mode: 'item',
  layerId: 'hard-scifi',
  layerSlug: 'hard-scifi',
  layerTitle: 'Hard Sci-Fi Canon',
  kind: 'fictional-canon',
  kindLabel: 'Fictional Canon',
  overviewHref: '/discover?select=layer:hard-scifi&layer=hard-scifi',
  stepIndex: 3,
  totalItems: 14,
  itemSlug: 'tau-ceti',
  itemTitle: 'Tau Ceti (Hail Mary Mission)',
  subtitle: 'Project Hail Mary (Andy Weir)',
  text:
    'Destination G-type star system of the Hail Mary interstellar mission to harvest Taumoeba and counter Petrova line stellar dimming.',
  confidence: 'confirmed',
  prevHref: '/discover?select=layer:hard-scifi&layer=hard-scifi:alpha-centauri',
  prevLabel: 'Previous',
  prevSubtitle: 'Alpha Centauri',
  nextHref: '/discover?select=layer:hard-scifi&layer=hard-scifi:40-eridani',
  nextLabel: 'Next',
  nextSubtitle: '40 Eridani',
  steps: [
    {
      index: 1,
      itemSlug: 'sol',
      title: 'Sol (Earth / Mars / Belt)',
      href: '/discover?select=layer:hard-scifi&layer=hard-scifi:sol',
      isActive: false,
    },
    {
      index: 2,
      itemSlug: 'alpha-centauri',
      title: 'Alpha Centauri',
      href: '/discover?select=layer:hard-scifi&layer=hard-scifi:alpha-centauri',
      isActive: false,
    },
    {
      index: 3,
      itemSlug: 'tau-ceti',
      title: 'Tau Ceti (Hail Mary Mission)',
      href: '/discover?select=layer:hard-scifi&layer=hard-scifi:tau-ceti',
      isActive: true,
    },
  ],
  inspectMapHref: '/neighbourhood?center=tau-ceti&focus=tau-ceti',
  closeHref: '/discover',
};

const meta: Meta<LayerCardStoryArgs> = {
  title: 'DOMAIN/Panels',
  parameters: {
    layout: 'centered',
  },
  argTypes: {
    mode: {
      control: 'radio',
      options: ['overview', 'item'],
      description: 'LayerCard presentation mode',
    },
  },
};

export default meta;
type Story = StoryObj<LayerCardStoryArgs>;

export const LayerCardStory: Story = {
  name: 'LayerCard',
  args: {
    mode: 'overview',
  },
  render: (args) => {
    const card = args.mode === 'overview' ? overviewFixture : itemFixture;

    return (
      <div className={storyStyles.storyWrapper}>
        <header className={storyStyles.header}>
          <h1 className={storyStyles.title}>LayerCard</h1>
          <p className={storyStyles.description}>
            Non-modal bottom shelf HUD with Zone 1 tour navigation header, Zone 2/3 subject content and step progress, coplanar paddles, and a mobile pull-up secondary action tray.
          </p>
        </header>

        <Stack gap="loose">
          <section className={storyStyles.section}>
            <h2 className={storyStyles.sectionTitle}>Interactive Preview</h2>
            <div className={storyStyles.previewContainer}>
              <LayerCard card={card} />
            </div>
          </section>

          <section className={storyStyles.section}>
            <h2 className={storyStyles.sectionTitle}>Overview Mode</h2>
            <div className={storyStyles.previewContainer}>
              <LayerCard card={overviewFixture} />
            </div>
          </section>

          <section className={storyStyles.section}>
            <h2 className={storyStyles.sectionTitle}>Item Mode</h2>
            <div className={storyStyles.previewContainer}>
              <LayerCard card={itemFixture} />
            </div>
          </section>
        </Stack>
      </div>
    );
  },
};
