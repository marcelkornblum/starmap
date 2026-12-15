import type { Meta, StoryObj } from '@storybook/react-vite';
import type {
  FocusedEntityDetails,
  FocusedGalaxyRegionEntityDetails,
} from '../../../services/details/detailsEntityTypes';
import type { DetentLevel } from '../../interface/surfaces/DetentSheet';
import { DetailsPanel } from './DetailsPanel';
import { Stack } from '../../interface/layouts/Stack/Stack';
import {
  DETAILS_BY_KIND,
  systemDetailsFixture,
} from '../../../../.storybook/helpers/detailsPanelFixtures';

import storyStyles from '../domainStories.module.css';

const galaxyRegionDetailsFixture: FocusedGalaxyRegionEntityDetails = {
  id: 'synthetic-spiral-segment',
  systemId: 'synthetic-spiral-segment',
  name: 'Synthetic Spiral Segment',
  systemName: 'Synthetic Spiral Segment',
  focusedKind: 'galaxy-region',
  reticleType: 'stellar-cluster',
  starCount: 0,
  planetCount: 0,
  planetCompositionBreakdown: [],
  planetCompositionSummary: '',
  hasHabitableCandidate: false,
  hazardCount: 0,
  hazards: [],
  hazardSummaryLabel: '0 hazards',
  systemSummary: 'Synthetic spiral-arm filament used to preview macro-scale galactic telemetry.',
  systemSummarySegments: [
    {
      kind: 'text',
      text: 'Synthetic spiral-arm filament used to preview macro-scale galactic telemetry.',
    },
  ],
  coordinatesPc: [0, 0, 0],
  sectorId: '',
  tags: [],
  systemDetailsHref: '/neighbourhood',
  directionsHref: '/galaxy?focus=synthetic-spiral-segment',
  centerHref: '/galaxy?center=synthetic-spiral-segment&focus=synthetic-spiral-segment',
  stars: [],
  planets: [],
  canonAnnotations: [],
  galaxyRegionTelemetry: {
    regionKind: 'arm',
    confidence: 'candidate',
    regime: 'radio-kinematic',
    provenance: 'Synthetic VLBI & dust tomography fixture',
    summary: 'Synthetic spiral-arm filament used to preview macro-scale galactic telemetry.',
    galactocentricRadius: { value: 8.05, unit: 'kpc' },
    heliocentricDistance: { value: 1.45, unit: 'kpc' },
    span: { value: 2.35, unit: 'kpc' },
    hullCount: 2,
    coordinatesKpc: [1.1, 0.94, 0.01],
    diveTargetRoute: '/neighbourhood',
    diveActionLabel: 'Zoom to Neighbourhood',
  },
};

const STORY_DETAILS_BY_KIND: Record<string, FocusedEntityDetails> = {
  ...DETAILS_BY_KIND,
  'galaxy-region': galaxyRegionDetailsFixture,
};

interface DetailsPanelStoryArgs {
  entityType: 'system' | 'star' | 'planet' | 'minor-body' | 'structure' | 'galaxy-region';
  detent: DetentLevel;
}

const meta: Meta<DetailsPanelStoryArgs> = {
  title: 'DOMAIN/Panels',
  parameters: {
    layout: 'centered',
  },
  argTypes: {
    entityType: {
      control: 'select',
      options: ['system', 'star', 'planet', 'minor-body', 'structure', 'galaxy-region'],
      description: 'Entity classification of the focused celestial target',
    },
    detent: {
      control: 'radio',
      options: ['peek', 'partial', 'full'],
      description: 'Vertical detent height state of the details sheet',
    },
  },
};

export default meta;
type Story = StoryObj<DetailsPanelStoryArgs>;

export const DetailsPanelStory: Story = {
  name: 'DetailsPanel',
  args: {
    entityType: 'system',
    detent: 'partial',
  },
  render: (args) => {
    const activeDetails =
      STORY_DETAILS_BY_KIND[args.entityType] ?? systemDetailsFixture;

    return (
      <div className={storyStyles.storyWrapper}>
        <header className={storyStyles.header}>
          <h1 className={storyStyles.title}>DetailsPanel</h1>
          <p className={storyStyles.description}>
            Comprehensive multi-detent inspection sheet presenting telemetry, composition, hazards, and references.
          </p>
        </header>

        <Stack gap="loose">
          <section className={storyStyles.section}>
            <h2 className={storyStyles.sectionTitle}>
              Interactive Preview ({args.entityType} · {args.detent})
            </h2>
            <div className={storyStyles.panelContainer}>
              <DetailsPanel
                details={activeDetails}
                activeDetent={args.detent}
              />
            </div>
          </section>
        </Stack>
      </div>
    );
  },
};
