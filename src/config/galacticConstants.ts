/** Distance from Sol to the Galactic Centre in parsecs (GRAVITY Collaboration 2019). */
export const GALACTIC_CENTRE_DISTANCE_PC = 8178;

/** Outer Milky Way disc radius in parsecs. */
export const GALACTIC_DISC_RADIUS_PC = 17_800;

/** Radial margin in parsecs added beyond the disc radius for the outer contour quad bounds. */
export const GALACTIC_CONTOUR_QUAD_MARGIN_PC = 50;

/** Radial margin in parsecs added beyond the disc radius for volumetric raymarch culling. */
export const GALACTIC_VOLUMETRIC_DISC_MARGIN_PC = 700;

/** Half-extent in parsecs from the Galactic Centre to the constrained contour quad edge. */
export const GALACTIC_CONTOUR_QUAD_EXTENT_PC =
  GALACTIC_DISC_RADIUS_PC + GALACTIC_CONTOUR_QUAD_MARGIN_PC;

/** Outer radial cutoff in parsecs for the relative volumetric disc shader. */
export const GALACTIC_VOLUMETRIC_CUTOFF_RADIUS_PC =
  GALACTIC_DISC_RADIUS_PC + GALACTIC_VOLUMETRIC_DISC_MARGIN_PC;

/** Number of parsecs per kiloparsec. */
export const PC_PER_KPC = 1000;

/** Number of kiloparsecs per parsec. */
export const KPC_PER_PC = 1 / PC_PER_KPC;

/** Conversion factor from degrees to radians. */
export const DEG_TO_RAD = Math.PI / 180;

/** Conversion factor from radians to degrees. */
export const RAD_TO_DEG = 180 / Math.PI;

/** Unit Galactic North up vector (`+Z`). */
export const GALACTIC_UP: readonly [number, number, number] = [0, 0, 1];

/** Minimum normalised `+Z` dot product considered aligned with Galactic North. */
export const GALACTIC_UP_DOT_THRESHOLD = 0.9999;

/** Returns `true` when `up` is finite, non-zero, and aligned with Galactic North (`+Z`). */
export function isGalacticUpVector(up: readonly [number, number, number]): boolean {
  const len = Math.hypot(up[0], up[1], up[2]);
  return len > 1e-6 && up[2] / len >= GALACTIC_UP_DOT_THRESHOLD;
}

/** GALX/GTIL byte code for empty or unpopulated cells. */
export const GALAXY_CONFIDENCE_EMPTY = 0;

/** GALX/GTIL byte code for projected / model-derived data. */
export const GALAXY_CONFIDENCE_PROJECTED = 85;

/** GALX/GTIL byte code for candidate empirical measurements. */
export const GALAXY_CONFIDENCE_CANDIDATE = 170;

/** GALX/GTIL byte code for confirmed empirical measurements. */
export const GALAXY_CONFIDENCE_CONFIRMED = 255;

/** Normalised float cadence weight for confirmed galaxy entities. */
export const GALAXY_CONFIDENCE_FLOAT_CONFIRMED = 1.0;

/** Normalised float cadence weight for candidate galaxy entities. */
export const GALAXY_CONFIDENCE_FLOAT_CANDIDATE = 0.67;

/** Normalised float cadence weight for projected galaxy entities. */
export const GALAXY_CONFIDENCE_FLOAT_PROJECTED = 0.33;

/** Midpoint threshold separating broken (candidate) and solid (confirmed) cartographic strokes. */
export const GALAXY_CONFIDENCE_SOLID_THRESHOLD =
  (GALAXY_CONFIDENCE_FLOAT_CANDIDATE + GALAXY_CONFIDENCE_FLOAT_CONFIRMED) * 0.5;

/** Default width in texels for the extracted Z=0 Galactic midplane contour slice. */
export const GALAXY_CONTOUR_SLICE_WIDTH = 256;

/** Default height in texels for the extracted Z=0 Galactic midplane contour slice. */
export const GALAXY_CONTOUR_SLICE_HEIGHT = 256;
