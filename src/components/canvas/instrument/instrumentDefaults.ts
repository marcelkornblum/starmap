/**
 * Shared cartographic instrument default constants.
 * Eliminates suspicious non-zero literal fallbacks (G-literals).
 */

export const DEFAULT_GALACTIC_CENTER_DISTANCE_PC = 2000;
export const DEFAULT_INSTRUMENT_EXTENT = 1200;
export const DEFAULT_CAMERA_THRESHOLD_START = 0.94;
export const DEFAULT_CAMERA_THRESHOLD_END = 0.985;
export const DEFAULT_TRANSITION_DURATION_SEC = 0.8;
export const DEFAULT_BASE_FOV_DEG = 45;
export const DEFAULT_CAMERA_NEAR = 0.1;
export const DEFAULT_CAMERA_FAR = 25_000;
export const DEFAULT_GALACTIC_MIN_DISTANCE_PC = 2.5;
export const DEFAULT_VIEWPORT_WIDTH_PX = 1920;
export const DEFAULT_VIEWPORT_HEIGHT_PX = 1080;
export const DEFAULT_PLANAR_GRID_GAP = 2.5;
export const DEFAULT_FRAME_RADIUS = 10;
export const DEFAULT_AMBIENT_INTENSITY = 0.6;
export const DEFAULT_DIRECTIONAL_INTENSITY = 0.4;
