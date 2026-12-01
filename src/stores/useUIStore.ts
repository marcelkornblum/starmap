import { create } from 'zustand';
import { areViewportSafeRectsEqual, type ViewportSafeRect } from '../utils/viewportSafeRect';

export type ActivePanel = 'details' | 'search' | 'settings' | 'filters' | null;

export type ActivePrimaryPanel = 'details' | 'directions' | null;
export type DetailsDetent = 'collapsed' | 'peek' | 'partial' | 'full';
export type DirectionsDetent = 'collapsed' | 'peek' | 'partial' | 'full';
export type PrimaryPanelPriority = 'details' | 'directions';
export type DualPanelPolicy = 'auto' | 'single' | 'simultaneous';
export type ActiveDrawer = 'bodies' | 'search' | 'settings' | 'filters' | null;

export interface EphemeralUIState {
  // Global ephemeral states
  isAudioPlaying: boolean;
  activePanel: ActivePanel;
  hoveredNodeId: string | null;

  // View-level ephemeral states
  isCameraTransitioning: boolean;

  // Panel lifecycle & UI shell states
  activePrimaryPanel: ActivePrimaryPanel;
  detailsDetent: DetailsDetent;
  isDetailsOpen: boolean;
  isDirectionsOpen: boolean;
  directionsDetent: DirectionsDetent;
  primaryPanelPriority: PrimaryPanelPriority;
  dualPanelPolicy: DualPanelPolicy;
  activeDrawer: ActiveDrawer;
  lastMapHref: string;
  lastDiscoverHref: string;
  viewportSafeRect: ViewportSafeRect | null;
  lastCanvasEntityClickAt: number | null;
}

export interface EphemeralUIActions {
  setAudioPlaying: (playing: boolean) => void;
  toggleAudio: () => void;
  setActivePanel: (panel: ActivePanel) => void;
  setHoveredNodeId: (id: string | null) => void;
  setCameraTransitioning: (transitioning: boolean) => void;
  setActivePrimaryPanel: (panel: ActivePrimaryPanel) => void;
  setDetailsDetent: (detent: DetailsDetent) => void;
  setDetailsOpen: (isOpen: boolean) => void;
  setDirectionsOpen: (isOpen: boolean) => void;
  setDirectionsDetent: (detent: DirectionsDetent) => void;
  setPrimaryPanelPriority: (priority: PrimaryPanelPriority) => void;
  setDualPanelPolicy: (policy: DualPanelPolicy) => void;
  setActiveDrawer: (drawer: ActiveDrawer) => void;
  toggleDrawer: (drawer: Exclude<ActiveDrawer, null>) => void;
  setLastMapHref: (href: string) => void;
  setLastDiscoverHref: (href: string) => void;
  setViewportSafeRect: (rect: ViewportSafeRect | null) => void;
  markCanvasEntityClick: () => void;
  clearCanvasEntityClick: () => void;
  resetUI: () => void;
}

export type UIStore = EphemeralUIState & EphemeralUIActions;

export const INITIAL_UI_STATE: EphemeralUIState = {
  isAudioPlaying: false,
  activePanel: null,
  hoveredNodeId: null,
  isCameraTransitioning: false,
  activePrimaryPanel: 'details',
  detailsDetent: 'peek',
  isDetailsOpen: true,
  isDirectionsOpen: true,
  directionsDetent: 'peek',
  primaryPanelPriority: 'directions',
  dualPanelPolicy: 'auto',
  activeDrawer: null,
  lastMapHref: '/neighbourhood',
  lastDiscoverHref: '/discover',
  viewportSafeRect: null,
  lastCanvasEntityClickAt: null,
};

export const useUIStore = create<UIStore>()((set) => ({
  ...INITIAL_UI_STATE,
  setAudioPlaying: (isAudioPlaying: boolean) => set({ isAudioPlaying }),
  toggleAudio: () => set((state) => ({ isAudioPlaying: !state.isAudioPlaying })),
  setActivePanel: (activePanel: ActivePanel) => set({ activePanel }),
  setHoveredNodeId: (hoveredNodeId: string | null) => set({ hoveredNodeId }),
  setCameraTransitioning: (isCameraTransitioning: boolean) => set({ isCameraTransitioning }),
  setActivePrimaryPanel: (activePrimaryPanel: ActivePrimaryPanel) => set({ activePrimaryPanel }),
  setDetailsDetent: (detailsDetent: DetailsDetent) => set({ detailsDetent }),
  setDetailsOpen: (isDetailsOpen: boolean) => set({ isDetailsOpen }),
  setDirectionsOpen: (isDirectionsOpen: boolean) => set({ isDirectionsOpen }),
  setDirectionsDetent: (directionsDetent: DirectionsDetent) => set({ directionsDetent }),
  setPrimaryPanelPriority: (primaryPanelPriority: PrimaryPanelPriority) => set({ primaryPanelPriority }),
  setDualPanelPolicy: (dualPanelPolicy: DualPanelPolicy) => set({ dualPanelPolicy }),
  setActiveDrawer: (activeDrawer: ActiveDrawer) => set({ activeDrawer }),
  toggleDrawer: (drawer: Exclude<ActiveDrawer, null>) =>
    set((state) => ({ activeDrawer: state.activeDrawer === drawer ? null : drawer })),
  setLastMapHref: (lastMapHref: string) =>
    set((state) => (state.lastMapHref === lastMapHref ? state : { lastMapHref })),
  setLastDiscoverHref: (lastDiscoverHref: string) =>
    set((state) => (state.lastDiscoverHref === lastDiscoverHref ? state : { lastDiscoverHref })),
  setViewportSafeRect: (viewportSafeRect: ViewportSafeRect | null) =>
    set((state) =>
      areViewportSafeRectsEqual(state.viewportSafeRect, viewportSafeRect)
        ? state
        : { viewportSafeRect },
    ),
  markCanvasEntityClick: () =>
    set({
      lastCanvasEntityClickAt: typeof performance !== 'undefined' ? performance.now() : Date.now(),
    }),
  clearCanvasEntityClick: () =>
    set((state) =>
      state.lastCanvasEntityClickAt === null ? state : { lastCanvasEntityClickAt: null },
    ),
  resetUI: () => set({ ...INITIAL_UI_STATE }),
}));

