import type { Meta, StoryObj } from '@storybook/react-vite';
import type { FocusedGalaxyRegionTelemetry } from '../../../services/details/detailsEntityTypes';
import { Stack } from '../../interface';
import { DetailsGalaxyRegionSection } from './DetailsGalaxyRegionSection';
import storyStyles from '../domainStories.module.css';

interface DetailsGalaxyRegionSectionStoryArgs {
  readonly confidence: FocusedGalaxyRegionTelemetry['confidence'];
  readonly regime: FocusedGalaxyRegionTelemetry['regime'];
  readonly includeSpan: boolean;
}

const meta: Meta<DetailsGalaxyRegionSectionStoryArgs> = {
  title: 'DOMAIN/Panels/DetailsGalaxyRegionSection',
  parameters: {
    layout: 'centered',
  },
  argTypes: {
    confidence: {
      control: 'select',
      options: ['confirmed', 'candidate', 'projected'],
    },
    regime: {
      control: 'select',
      options: ['empirical', 'radio-kinematic', 'parametric'],
    },
    includeSpan: {
      control: 'boolean',
    },
  },
};

export default meta;
type Story = StoryObj<DetailsGalaxyRegionSectionStoryArgs>;

export const Default: Story = {
  args: {
    confidence: 'candidate',
    regime: 'radio-kinematic',
    includeSpan: true,
  },
  render: (args) => {
    const telemetry: FocusedGalaxyRegionTelemetry = {
      regionKind: 'arm',
      confidence: args.confidence,
      regime: args.regime,
      provenance: 'Reid et al. 2019 VLBI maser parallaxes',
      summary: 'Local spiral segment hosting nearby star-forming complexes.',
      galactocentricRadius: { value: 8.15, unit: 'kpc' },
      heliocentricDistance: { value: 0.45, unit: 'kpc' },
      ...(args.includeSpan ? { span: { value: 3.2, unit: 'kpc' } } : {}),
      hullCount: args.includeSpan ? 2 : 0,
      coordinatesKpc: [0.32, -0.31, 0.02],
    };

    return (
      <div className={storyStyles.storyWrapper}>
        <Stack gap="loose">
          <div className={storyStyles.panelContainer}>
            <DetailsGalaxyRegionSection telemetry={telemetry} />
          </div>
        </Stack>
      </div>
    );
  },
};
