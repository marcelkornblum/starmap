import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Profiler } from 'react';
import { act, render, screen } from '@testing-library/react';
import { useCameraStore } from '../../../stores/useCameraStore';
import { useCanvasStageStore } from '../../../stores/useCanvasStageStore';
import { createSpatialEntityStore } from '../../canvas/entity/SpatialEntityStore';
import { SpatialEntityStoreContext } from '../../canvas/entity/SpatialEntityContext';
import { DetailsActionControls } from './DetailsActionControls';

describe('<DetailsActionControls />', () => {
  beforeEach(() => {
    useCameraStore.getState().reset();
    useCanvasStageStore.getState().resetCanvasStageStore();
  });

  it('hides details-button-center when centerHref is undefined with zero /neighbourhood fallback', () => {
    render(
      <DetailsActionControls
        id="earth"
        directionsHref="/neighbourhood?focus=sol&anchor=sol"
        centerHref={undefined}
      />,
    );

    expect(screen.queryByTestId('details-button-center')).toBeNull();
    expect(screen.getByTestId('details-button-directions')).toBeInTheDocument();
  });

  it('disables details-button-directions with aria-disabled and no href until routing lands', () => {
    render(
      <DetailsActionControls
        id="tau-ceti"
        directionsHref="/neighbourhood?focus=tau-ceti&anchor=sol"
        centerHref="/neighbourhood?center=tau-ceti&focus=tau-ceti"
      />,
    );

    const directionsBtn = screen.getByTestId('details-button-directions');
    expect(directionsBtn).toHaveAttribute('data-disabled', 'true');
    expect(directionsBtn).toHaveAttribute('aria-disabled', 'true');
    expect(directionsBtn).not.toHaveAttribute('href');
  });

  it('disables details-button-center as "Centred on map" when camera target matches scene-local SpatialEntityStore position on SystemView and enables "Centre on map" with preserved params once panned away', () => {
    const store = createSpatialEntityStore();
    store.getState().registerEntity({
      id: 'earth',
      name: 'Earth',
      classification: 'terrestrial',
      position: [1.5, 0, -0.8],
    });
    useCameraStore.getState().setCameraPose({
      position: [1.5, 2, 1.2],
      target: [1.5, 0, -0.8],
    });

    const centerHref =
      '/system/sol?center=earth&focus=earth&layer=canon-1&select=earth&route=sol,tau-ceti';

    render(
      <SpatialEntityStoreContext.Provider value={store}>
        <DetailsActionControls
          id="earth"
          coordinatesPc={[0, 0, 0]}
          centerHref={centerHref}
          systemDetailsHref="/planet/earth"
          directionsHref="/neighbourhood?focus=sol"
        />
      </SpatialEntityStoreContext.Provider>,
    );

    const zoomBtn = screen.getByTestId('details-button-system-details');
    expect(zoomBtn).toHaveTextContent('Zoom to');
    expect(zoomBtn).toHaveAttribute('data-variant', 'primary');
    expect(screen.getByTestId('details-button-directions')).toHaveAttribute('data-variant', 'default');

    const centredBtn = screen.getByTestId('details-button-center');
    expect(centredBtn).toHaveTextContent('Centred on map');
    expect(centredBtn).toHaveAttribute('data-variant', 'subtle');
    expect(centredBtn).toHaveAttribute('data-disabled', 'true');
    expect(centredBtn).toHaveAttribute('aria-disabled', 'true');

    act(() => {
      useCameraStore.getState().setCameraPose({
        position: [4.5, 2, 1.2],
        target: [3.2, 0.4, -0.8],
      });
    });

    const centreBtn = screen.getByTestId('details-button-center');
    expect(centreBtn).toHaveTextContent('Centre on map');
    expect(centreBtn).toHaveAttribute('data-variant', 'default');
    expect(centreBtn).not.toHaveAttribute('data-disabled');
    expect(centreBtn.getAttribute('href')).toBe(centerHref);
  });

  it('disables details-button-center as "Centred on map" on NeighbourhoodView when camera target matches coordinatesPc and enables "Centre on map" when panned away', () => {
    useCameraStore.getState().setCameraPose({
      position: [-0.94, 2.37, 17.07],
      target: [-0.94, 2.37, -2.93],
    });

    const centerHref = '/neighbourhood?center=tau-ceti&focus=tau-ceti';

    render(
      <DetailsActionControls
        id="tau-ceti"
        coordinatesPc={[-0.94, 2.37, -2.93]}
        centerHref={centerHref}
        directionsHref="/neighbourhood?focus=tau-ceti&anchor=sol"
      />,
    );

    expect(screen.getByTestId('details-button-center')).toHaveTextContent('Centred on map');
    expect(screen.getByTestId('details-button-center')).toHaveAttribute('aria-disabled', 'true');

    act(() => {
      useCameraStore.getState().setCameraPose({
        position: [0, 0, 20],
        target: [0, 0, 0],
      });
    });

    const centreBtn = screen.getByTestId('details-button-center');
    expect(centreBtn).toHaveTextContent('Centre on map');
    expect(centreBtn).not.toHaveAttribute('aria-disabled');
    expect(centreBtn.getAttribute('href')).toBe(centerHref);
  });

  it('prefers activeSceneStore orbital coordinates over outer galactic [0,0,0] stubs', () => {
    const outerStore = createSpatialEntityStore();
    outerStore.getState().registerEntity({
      id: 'mars',
      name: 'Mars',
      classification: 'terrestrial',
      position: [0, 0, 0],
    });

    const sceneStore = createSpatialEntityStore();
    sceneStore.getState().registerEntity({
      id: 'mars',
      name: 'Mars',
      classification: 'terrestrial',
      position: [-1.38, 0.65, 0.04],
    });
    useCanvasStageStore.getState().setActiveSceneStore(sceneStore);
    useCameraStore.getState().setCameraPose({
      position: [0, 0, 22],
      target: [0, 0, 0],
    });

    render(
      <SpatialEntityStoreContext.Provider value={outerStore}>
        <DetailsActionControls
          id="mars"
          coordinatesPc={[0, 0, 0]}
          centerHref="/system/sol?center=mars&focus=mars"
          directionsHref="/system/sol?focus=mars&route=earth,mars"
        />
      </SpatialEntityStoreContext.Provider>,
    );

    expect(screen.getByTestId('details-button-center')).toHaveTextContent('Centre on map');
    expect(screen.getByTestId('details-button-center')).not.toHaveAttribute('aria-disabled');

    act(() => {
      useCameraStore.getState().setCameraPose({
        position: [-1.38, 0.65, 22],
        target: [-1.38, 0.65, 0.04],
      });
    });

    expect(screen.getByTestId('details-button-center')).toHaveTextContent('Centred on map');
    expect(screen.getByTestId('details-button-center')).toHaveAttribute('aria-disabled', 'true');
  });

  it('uses entity.data.truePosition instead of clamped anchor position when checking centred state', () => {
    const store = createSpatialEntityStore();
    store.getState().registerEntity({
      id: 'local-bubble',
      name: 'Local Bubble',
      classification: 'ism',
      position: [0.3, 0.15, 0],
      data: { truePosition: [0.02, 0.01, 0.02], isAnchorClamped: true },
    });
    useCameraStore.getState().setCameraPose({
      position: [0.3, -1, 0.5],
      target: [0.3, 0.15, 0],
    });

    render(
      <SpatialEntityStoreContext.Provider value={store}>
        <DetailsActionControls
          id="local-bubble"
          coordinatesPc={[20, 10, 20]}
          centerHref="/galaxy?center=local-bubble&focus=local-bubble"
          directionsHref="/galaxy?focus=local-bubble"
        />
      </SpatialEntityStoreContext.Provider>,
    );

    expect(screen.getByTestId('details-button-center')).toHaveTextContent('Centre on map');

    act(() => {
      useCameraStore.getState().setCameraPose({
        position: [0.02, -1, 0.5],
        target: [0.02, 0.01, 0.02],
      });
    });

    expect(screen.getByTestId('details-button-center')).toHaveTextContent('Centred on map');
    expect(screen.getByTestId('details-button-center')).toHaveAttribute('aria-disabled', 'true');
  });

  it('ignores non-entity aperture updates on effectiveEntityStore without re-evaluating snapshots', () => {
    const sceneStore = createSpatialEntityStore();
    sceneStore.getState().registerEntity({
      id: 'mars',
      name: 'Mars',
      classification: 'terrestrial',
      position: [-1.38, 0.65, 0.04],
    });
    const resolveSpy = vi.spyOn(sceneStore.getState(), 'resolveEntityId');
    useCanvasStageStore.getState().setActiveSceneStore(sceneStore);

    render(
      <DetailsActionControls
        id="mars"
        coordinatesPc={[0, 0, 0]}
        centerHref="/system/sol?center=mars&focus=mars"
        directionsHref="/system/sol?focus=mars&route=earth,mars"
      />,
    );

    const callsAfterMount = resolveSpy.mock.calls.length;

    act(() => {
      sceneStore.getState().setApertureFrame([1, 2, 3], 10);
      sceneStore.getState().setApertureIds(new Set(['mars']));
    });

    expect(resolveSpy.mock.calls.length).toBe(callsAfterMount);
  });

  it('does not re-render during orbit drag when camera position changes with unchanged target', () => {
    const store = createSpatialEntityStore();
    store.getState().registerEntity({
      id: 'sol',
      name: 'Sol',
      classification: 'star',
      position: [0, 0, 0],
    });
    useCanvasStageStore.getState().setActiveSceneStore(store);
    useCameraStore.getState().setCameraPose({
      position: [0, -18, 12],
      target: [0, 0, 0],
    });

    const onRender = vi.fn();
    render(
      <Profiler id="details-actions" onRender={onRender}>
        <DetailsActionControls
          id="sol"
          coordinatesPc={[0, 0, 0]}
          centerHref="/system/sol?center=sol&focus=sol"
          directionsHref="/neighbourhood?focus=sol"
        />
      </Profiler>,
    );

    const rendersAfterMount = onRender.mock.calls.length;
    expect(rendersAfterMount).toBeGreaterThanOrEqual(1);

    act(() => {
      useCameraStore.getState().setCameraTransform([5, -16, 12], [0, 0, 0]);
      useCameraStore.getState().setCameraTransform([8, -14, 12], [0, 0, 0]);
    });
    expect(onRender).toHaveBeenCalledTimes(rendersAfterMount);
  });

  it('renders custom primaryZoomActionLabel and compares galaxy coordinates in kpc against camera target', () => {
    useCameraStore.getState().setCameraPose({
      position: [8.178, -5, 4],
      target: [8.178, 0, 0],
    });

    const centerHref = '/galaxy?center=sagittarius-a-star&focus=sagittarius-a-star';
    render(
      <DetailsActionControls
        id="sagittarius-a-star"
        coordinatesPc={[8178, 0, 0]}
        centerHref={centerHref}
        systemDetailsHref="/neighbourhood?center=tau-ceti&focus=tau-ceti"
        primaryZoomActionLabel="Zoom to Neighbourhood"
        directionsHref="/galaxy?focus=sagittarius-a-star&route=sol,sagittarius-a-star"
      />,
    );

    expect(screen.getByTestId('details-button-system-details')).toHaveTextContent(
      'Zoom to Neighbourhood',
    );
    expect(screen.getByTestId('details-button-center')).toHaveTextContent('Centred on map');
    expect(screen.getByTestId('details-button-center')).toHaveAttribute('aria-disabled', 'true');

    act(() => {
      useCameraStore.getState().setCameraPose({
        position: [0, 0, 10],
        target: [0, 0, 0],
      });
    });

    const centreBtn = screen.getByTestId('details-button-center');
    expect(centreBtn).toHaveTextContent('Centre on map');
    expect(centreBtn).not.toHaveAttribute('aria-disabled');
    expect(centreBtn.getAttribute('href')).toBe(centerHref);
  });

  it('uses sub-parsec tolerance on /galaxy so Tau Ceti stays enabled when centred on Sol and disables when centred on Tau Ceti', () => {
    useCameraStore.getState().setCameraPose({
      position: [0.4, 0.2, 10],
      target: [0, 0, 0],
    });

    render(
      <DetailsActionControls
        id="tau-ceti"
        coordinatesPc={[-1.9, -2.0, -2.4]}
        centerHref="/galaxy?center=tau-ceti&focus=tau-ceti"
        directionsHref="/galaxy?focus=tau-ceti"
      />,
    );

    const centreBtn = screen.getByTestId('details-button-center');
    expect(centreBtn).toHaveTextContent('Centre on map');
    expect(centreBtn).not.toHaveAttribute('aria-disabled');

    act(() => {
      useCameraStore.getState().setCameraPose({
        position: [0.4, 0.2, 10],
        target: [-0.0019, -0.002, -0.0024],
      });
    });

    expect(screen.getByTestId('details-button-center')).toHaveTextContent('Centred on map');
    expect(screen.getByTestId('details-button-center')).toHaveAttribute('aria-disabled', 'true');
  });
});
