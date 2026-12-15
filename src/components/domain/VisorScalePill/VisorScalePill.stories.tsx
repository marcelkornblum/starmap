import type { Meta, StoryObj } from '@storybook/react-vite';
import { MACRO_GALAXY_FRAME } from '../../../config/referenceFrames';
import type { MinimapOrientationSummary } from '../../../services/details/detailsNavigationTypes';
import { Stack } from '../../interface';
import storyStyles from '../domainStories.module.css';
import { VisorScalePill } from './VisorScalePill';

const galaxyOrientation: MinimapOrientationSummary = {
  scope: 'galaxy',
  anchorId: MACRO_GALAXY_FRAME.id,
  anchorName: MACRO_GALAXY_FRAME.name,
  systemId: MACRO_GALAXY_FRAME.id,
  systemName: MACRO_GALAXY_FRAME.name,
  coordinatesPc: MACRO_GALAXY_FRAME.camera.defaultTarget,
  cameraAzimuthDeg: 22,
  cameraElevationDeg: 38,
  cameraDistance: 52,
  focusedMarker: null,
  selectedMarkers: [],
  markers: [],
};

const neighbourhoodOrientation: MinimapOrientationSummary = {
  scope: 'neighbourhood',
  anchorId: 'anchor-origin',
  anchorName: 'Origin Reference',
  systemId: 'sys-origin',
  systemName: 'Origin',
  coordinatesPc: [0, 0, 0],
  distanceFromOriginPc: 0,
  cameraAzimuthDeg: 45,
  cameraElevationDeg: 30,
  cameraDistance: 42,
  focusedMarker: null,
  selectedMarkers: [],
  markers: [],
};

const systemOrientation: MinimapOrientationSummary = {
  scope: 'system',
  anchorId: 'sys-origin',
  anchorName: 'Origin System',
  systemId: 'sys-origin',
  systemName: 'Origin',
  planeInclinationDeg: 60.19,
  outerOrbitalRadiusAu: 30.1,
  orbitingBodyCount: 8,
  cameraAzimuthDeg: 20,
  cameraElevationDeg: 45,
  cameraDistance: 15,
  focusedMarker: null,
  selectedMarkers: [],
  markers: [],
};

const planetOrientation: MinimapOrientationSummary = {
  scope: 'planet',
  anchorId: 'planet-origin',
  anchorName: 'Origin Planet',
  systemId: 'sys-origin',
  systemName: 'Origin',
  planeInclinationDeg: 60.19,
  axialTiltDeg: 23.44,
  parentSemiMajorAxisAu: 1.0,
  orbitingBodyCount: 1,
  cameraAzimuthDeg: 10,
  cameraElevationDeg: 18,
  cameraDistance: 8,
  focusedMarker: null,
  selectedMarkers: [],
  markers: [],
};

interface VisorScalePillStoryArgs {
  scope: 'galaxy' | 'neighbourhood' | 'system' | 'planet';
}

const meta: Meta<VisorScalePillStoryArgs> = {
  title: 'DOMAIN/Navigation',
  parameters: {
    layout: 'centered',
  },
  argTypes: {
    scope: {
      control: 'radio',
      options: ['galaxy', 'neighbourhood', 'system', 'planet'],
      description: 'Spatial scope for the visor scale pill',
    },
  },
};

export default meta;
type Story = StoryObj<VisorScalePillStoryArgs>;

export const VisorScalePillStory: Story = {
  name: 'VisorScalePill',
  args: {
    scope: 'neighbourhood',
  },
  render: (args) => {
    const activeOrientation =
      args.scope === 'galaxy'
        ? galaxyOrientation
        : args.scope === 'system'
          ? systemOrientation
          : args.scope === 'planet'
            ? planetOrientation
            : neighbourhoodOrientation;

    return (
      <div className={storyStyles.storyWrapper}>
        <header className={storyStyles.header}>
          <h1 className={storyStyles.title}>VisorScalePill</h1>
          <p className={storyStyles.description}>
            Compact mobile visor instrument displaying focal scale and elevation, resetting camera orientation to North on tap.
          </p>
        </header>
        <Stack gap="loose">
          <section className={storyStyles.section}>
            <h2 className={storyStyles.sectionTitle}>Interactive Preview ({args.scope})</h2>
            <div className={storyStyles.panelContainer}>
              <VisorScalePill orientation={activeOrientation} />
            </div>
          </section>
          <section className={storyStyles.section}>
            <h2 className={storyStyles.sectionTitle}>Galaxy Scope (kpc)</h2>
            <div className={storyStyles.panelContainer}>
              <VisorScalePill orientation={galaxyOrientation} />
            </div>
          </section>
          <section className={storyStyles.section}>
            <h2 className={storyStyles.sectionTitle}>Neighbourhood Scope</h2>
            <div className={storyStyles.panelContainer}>
              <VisorScalePill orientation={neighbourhoodOrientation} />
            </div>
          </section>
          <section className={storyStyles.section}>
            <h2 className={storyStyles.sectionTitle}>System Scope</h2>
            <div className={storyStyles.panelContainer}>
              <VisorScalePill orientation={systemOrientation} />
            </div>
          </section>
          <section className={storyStyles.section}>
            <h2 className={storyStyles.sectionTitle}>Planet Scope</h2>
            <div className={storyStyles.panelContainer}>
              <VisorScalePill orientation={planetOrientation} />
            </div>
          </section>
        </Stack>
      </div>
    );
  },
};
