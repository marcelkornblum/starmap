import type { Meta, StoryObj } from '@storybook/react-vite';
import { StoryCanvas } from '../../../../.storybook/helpers/StoryCanvas';
import { GALACTIC_FRAME } from '../../../config/referenceFrames';
import { NeighbourhoodScene, type NeighbourhoodSceneProps } from './NeighbourhoodScene';

const meta: Meta<NeighbourhoodSceneProps> = {
  title: 'CANVAS/Scenes',
  component: NeighbourhoodScene,
  parameters: {
    layout: 'fullscreen',
  },
};

export default meta;
type Story = StoryObj<NeighbourhoodSceneProps>;

export const NeighbourhoodSceneStory: Story = {
  name: 'Neighbourhood Scene (Parsec Scale)',
  render: (args) => (
    <StoryCanvas
      title="Neighbourhood Scene"
      description="Milky Way top-level galactic cartography scene rendering candidate stellar systems mapped into the Galactic Reference Frame."
      frame={GALACTIC_FRAME}
      cameraDistance={14}
    >
      <NeighbourhoodScene {...args} />
    </StoryCanvas>
  ),
};
