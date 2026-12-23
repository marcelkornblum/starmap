export type LegendCartographicPatternKind =
  | 'stellar-disc-stipple'
  | 'molecular-cloud-hachure'
  | 'cavity-diagonal-hatch'
  | 'outer-contour-isolines';

export interface LegendCartographicShadingEntry {
  readonly id: LegendCartographicPatternKind;
  readonly title: string;
  readonly patternLabel: string;
  readonly roleLabel: string;
  readonly description: string;
}

export const LEGEND_CARTOGRAPHIC_SHADING_ENTRIES: readonly LegendCartographicShadingEntry[] = [
  {
    id: 'stellar-disc-stipple',
    title: 'Stellar Disc Halftone Stipple',
    patternLabel: '8 × 6 px staggered stipple',
    roleLabel: 'Galactic stellar disc (+4 px row stagger)',
    description:
      'Perspective-invariant 8 × 6 px screen-space halftone stipple dots with +4 px alternate-row stagger marking galactic spiral arms and stellar disc envelopes without rim outlines.',
  },
  {
    id: 'molecular-cloud-hachure',
    title: 'Molecular Cloud & Dense Gas Hachures',
    patternLabel: '6 × 12 px broken hachures',
    roleLabel: 'Dense ISM & dust (+6 px row stagger)',
    description:
      '6 × 12 px staggered horizontal broken-stroke hachures (+6 px alternate-row stagger) encoding dense neutral gas, dark nebulae, and molecular cloud complexes.',
  },
  {
    id: 'cavity-diagonal-hatch',
    title: 'Evacuated Cavity Diagonal Hatching',
    patternLabel: '45° 7 px hairline hatch',
    roleLabel: 'Superbubble & void hatching',
    description:
      'Crisp 45° 7 px screen-space diagonal hairline hatching delineating evacuated superbubbles and low-density interstellar cavities.',
  },
  {
    id: 'outer-contour-isolines',
    title: 'Galactic Plane Density Isolines',
    patternLabel: 'Z = 0 fwidth contours',
    roleLabel: 'A-channel confidence cadence',
    description:
      'Galactic equator (Z = 0) fwidth density contour isolines whose dash and contour cadence is modulated directly by the A-channel observational confidence value (Confirmed 255, Candidate 170, Projected 85).',
  },
];

export interface LegendCartographicConfidenceTier {
  readonly id: 'confirmed' | 'candidate' | 'projected';
  readonly label: string;
  readonly alphaCode: 255 | 170 | 85;
  readonly cadenceLabel: string;
  readonly description: string;
}

export const LEGEND_CARTOGRAPHIC_CONFIDENCE_TIERS: readonly LegendCartographicConfidenceTier[] = [
  {
    id: 'confirmed',
    label: 'Confirmed',
    alphaCode: 255,
    cadenceLabel: 'Continuous cadence',
    description:
      'Survey-locked astrometric or kinematic footprint encoded at A = 255 for continuous contour strokes and full-weight screen-space hatching.',
  },
  {
    id: 'candidate',
    label: 'Candidate',
    alphaCode: 170,
    cadenceLabel: 'Segmented cadence',
    description:
      'Provisional or parallax-uncertain structure encoded at A = 170 with broken-dash contour cadence awaiting follow-up validation.',
  },
  {
    id: 'projected',
    label: 'Projected',
    alphaCode: 85,
    cadenceLabel: 'Sparse dotted cadence',
    description:
      'Model-completed or far-side galactic envelope encoded at A = 85 with sparse dotted isoline cadence and subdued ink density.',
  },
];
