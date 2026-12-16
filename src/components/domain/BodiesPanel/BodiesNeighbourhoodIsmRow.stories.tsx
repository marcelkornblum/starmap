import type { Meta, StoryObj } from '@storybook/react-vite';
import type { NeighbourhoodBodyIsmItem } from '../../../services/details/detailsHierarchyTypes';
import { Stack } from '../../interface/layouts/Stack/Stack';
import { BodiesNeighbourhoodIsmRow, type BodiesNeighbourhoodIsmRowProps } from './BodiesNeighbourhoodIsmRow';
import storyStyles from '../domainStories.module.css';

const SAMPLE_CLOUD: NeighbourhoodBodyIsmItem = {
  id: 'ism-sample-cloud',
  slug: 'ism-sample-cloud',
  name: 'Diffuse Cloud Alpha',
  kind: 'cloud',
  confidence: 'confirmed',
  distanceFromFocus: { value: 4.12, unit: 'pc' },
  extent: { value: 3, unit: 'pc' },
  href: '/neighbourhood?focus=ism-sample-cloud',
  isFocused: false,
  isSelected: false,
};

const SAMPLE_CAVITY: NeighbourhoodBodyIsmItem = {
  id: 'ism-sample-cavity',
  slug: 'ism-sample-cavity',
  name: 'Interstellar Cavity Beta',
  kind: 'bubble',
  confidence: 'candidate',
  distanceFromFocus: { value: 18.5, unit: 'pc' },
  extent: { value: 150, unit: 'pc' },
  href: '/neighbourhood?focus=ism-sample-cavity',
  isFocused: false,
  isSelected: false,
};

const SAMPLE_FOCUSED_CAVITY: NeighbourhoodBodyIsmItem = {
  ...SAMPLE_CAVITY,
  id: 'ism-sample-focused-cavity',
  slug: 'ism-sample-focused-cavity',
  name: 'Focused Cavity Gamma',
  confidence: 'projected',
  distanceFromFocus: { value: 0, unit: 'pc' },
  href: '/neighbourhood?focus=ism-sample-focused-cavity',
  isFocused: true,
  isSelected: false,
};

const meta: Meta<typeof BodiesNeighbourhoodIsmRow> = {
  title: 'DOMAIN/BodiesPanel/BodiesNeighbourhoodIsmRow',
  component: BodiesNeighbourhoodIsmRow,
  parameters: {
    layout: 'centered',
  },
};

export default meta;
type Story = StoryObj<typeof BodiesNeighbourhoodIsmRow>;

const renderWrappedRow = (args: Partial<BodiesNeighbourhoodIsmRowProps>) => (
  <div className={storyStyles.storyWrapper}>
    <div className={storyStyles.panelContainer}>
      <Stack as="ul" gap="fib-2">
        {args.structure ? (
          <BodiesNeighbourhoodIsmRow
            structure={args.structure}
            isItemFocused={args.isItemFocused ?? args.structure.isFocused}
            isItemSelected={args.isItemSelected ?? args.structure.isSelected}
            isItemHovered={args.isItemHovered ?? false}
            onHoverEntity={args.onHoverEntity}
          />
        ) : null}
      </Stack>
    </div>
  </div>
);

export const Cloud: Story = {
  args: {
    structure: SAMPLE_CLOUD,
    isItemFocused: false,
    isItemSelected: false,
    isItemHovered: false,
  },
  render: renderWrappedRow,
};

export const Cavity: Story = {
  args: {
    structure: SAMPLE_CAVITY,
    isItemFocused: false,
    isItemSelected: false,
    isItemHovered: false,
  },
  render: renderWrappedRow,
};

export const Focused: Story = {
  args: {
    structure: SAMPLE_FOCUSED_CAVITY,
    isItemFocused: true,
    isItemSelected: false,
    isItemHovered: false,
  },
  render: renderWrappedRow,
};
