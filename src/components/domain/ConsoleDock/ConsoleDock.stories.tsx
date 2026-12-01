import type { Meta, StoryObj } from '@storybook/react-vite';
import { Stack } from '../../interface';
import storyStyles from '../domainStories.module.css';
import { ConsoleDock } from './ConsoleDock';

const meta: Meta<typeof ConsoleDock> = {
  title: 'DOMAIN/Navigation',
  component: ConsoleDock,
  parameters: {
    layout: 'centered',
  },
};

export default meta;
type Story = StoryObj<typeof ConsoleDock>;

const ConsoleDockDemo = () => {
  return (
    <div className={storyStyles.storyWrapper}>
      <header className={storyStyles.header}>
        <h1 className={storyStyles.title}>ConsoleDock</h1>
        <p className={storyStyles.description}>
          Coplanar primary console navigation shelf on mobile and left rail on tablet/desktop.
        </p>
      </header>
      <Stack gap="loose">
        <section className={storyStyles.section}>
          <h2 className={storyStyles.sectionTitle}>Map Active (Preserved Discover Link)</h2>
          <div className={storyStyles.previewContainer}>
            <ConsoleDock
              activeItem="map"
              discoverHref="/discover/system/tau-ceti?focus=tau-ceti-e"
            />
          </div>
        </section>

        <section className={storyStyles.section}>
          <h2 className={storyStyles.sectionTitle}>Discover Active (Root Browser Target)</h2>
          <div className={storyStyles.previewContainer}>
            <ConsoleDock
              activeItem="discover"
              mapHref="/system/sol?focus=earth"
              discoverHref="/discover"
            />
          </div>
        </section>

        <section className={storyStyles.section}>
          <h2 className={storyStyles.sectionTitle}>Guide Active</h2>
          <div className={storyStyles.previewContainer}>
            <ConsoleDock
              activeItem="guide"
              discoverHref="/discover/planet/earth"
            />
          </div>
        </section>
      </Stack>
    </div>
  );
};

export const ConsoleDockStory: Story = {
  name: 'ConsoleDock',
  render: () => <ConsoleDockDemo />,
};
