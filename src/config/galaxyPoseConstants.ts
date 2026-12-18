/** Number of parsecs per kiloparsec. */
export const PC_PER_KPC = 1000;

/** Maximum radial distance and characteristic radius in parsecs for `/neighbourhood` membership. */
export const NEIGHBOURHOOD_HORIZON_CEILING_PC = 500;

/** Canonical Solar Quadrant focus target in kiloparsecs (`MACRO_GALAXY_FRAME`). */
export const GALAXY_SOLAR_QUADRANT_TARGET_KPC = [0.4, 0.2, 0.0] as const;

/** Canonical Solar Quadrant viewing distance in kiloparsecs. */
export const GALAXY_SOLAR_QUADRANT_DISTANCE_KPC = 10.5;

/**
 * Solar Quadrant spherical azimuth in degrees, measured from `-Y` towards `-X`
 * (`dx = -rXy * sin(az)`, `dy = -rXy * cos(az)` — `fromNegY` axis convention).
 */
export const GALAXY_SOLAR_QUADRANT_AZIMUTH_FROM_NEG_Y_DEG = 24;

/** Solar Quadrant spherical elevation angle in degrees above the XY Galactic plane. */
export const GALAXY_SOLAR_QUADRANT_ELEVATION_DEG = 34;
