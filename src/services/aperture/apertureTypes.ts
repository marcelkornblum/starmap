import type { DataConfidence } from '../../types/astro';
import type { CelestialClassification, SpatialEntityDefinition } from '../../types/spatial';

/** Scene origin category of an aperture candidate. */
export type ApertureCandidateSourceKind = 'star' | 'ism' | 'structure' | 'body';

/** Unit-agnostic 3D axis-aligned bounding box `[minX, minY, minZ, maxX, maxY, maxZ]`. */
export type ApertureAxisBounds = readonly [number, number, number, number, number, number];

/** 0D point candidate geometry evaluated via exact centre-in-sphere containment (`dSq <= rSq`). */
export interface AperturePointGeometry {
  readonly kind: 'point';
}

/** Spherical volume candidate geometry evaluated via closest-point distance. */
export interface ApertureSphereGeometry {
  readonly kind: 'sphere';
  readonly radius: number;
}

/** Oriented ellipsoid volume candidate geometry in local candidate units. */
export interface ApertureEllipsoidGeometry {
  readonly kind: 'ellipsoid';
  readonly semiAxes: readonly [number, number, number];
  readonly quaternion: readonly [number, number, number, number];
}

/** Triangle mesh or surface shell candidate geometry in candidate coordinate units. */
export interface ApertureMeshGeometry {
  readonly kind: 'mesh';
  readonly positions: Float32Array;
  readonly indices?: Uint16Array;
  /** When true (e.g. hollow cavity shells), the centroid itself is not considered interior. */
  readonly excludeCenter?: boolean;
}

/** Discriminated union of unit-agnostic candidate shapes supported by the aperture engine. */
export type ApertureCandidateGeometry =
  | AperturePointGeometry
  | ApertureSphereGeometry
  | ApertureEllipsoidGeometry
  | ApertureMeshGeometry;

/** Unit-agnostic candidate evaluated by the unified aperture engine across all scales. */
export interface ApertureCandidate {
  readonly id: string;
  readonly name: string;
  readonly sourceKind: ApertureCandidateSourceKind;
  readonly position: readonly [number, number, number];
  readonly characteristicRadius: number;
  readonly aabb: ApertureAxisBounds;
  readonly geometry: ApertureCandidateGeometry;
  readonly isLandmark: boolean;
  readonly confidenceCode: number;
  readonly kindCode?: number;
  readonly classification?: CelestialClassification;
  readonly confidence?: DataConfidence;
  readonly entity?: SpatialEntityDefinition;
}

/** Pinned entity IDs that remain visible even when outside the aperture or over cutoff. */
export interface PinnedEntityIds {
  readonly focusedId: string | null;
  readonly selectedIds: ReadonlySet<string>;
  readonly hoveredId: string | null;
}

/** Ranked aperture candidate output entry with anchor coordinates. */
export interface RankedApertureItem {
  readonly item: ApertureCandidate;
  readonly distanceSq: number;
  readonly centerDistanceSq: number;
  readonly distanceToFocus: number;
  readonly anchorPosition: readonly [number, number, number];
  readonly isAnchorClamped: boolean;
  readonly score: number;
}

/** Label/drop-stalk anchor in data-space units kept separate from `entity.position`. */
export interface ApertureLabelAnchor {
  readonly labelAnchor: readonly [number, number, number];
  readonly isAnchorClamped: boolean;
}

/** Result returned by `rankApertureCandidates`. */
export interface ApertureEvaluationResult {
  readonly rankedItems: readonly RankedApertureItem[];
  readonly orderedIds: readonly string[];
  readonly totalInApertureCount: number;
  readonly effectiveCutoff: number;
}

/** Interface implemented by `ApertureSpatialIndex` so ranking stays unit- and scene-agnostic. */
export interface ApertureCandidateSpatialIndex {
  readonly items: readonly ApertureCandidate[];
  readonly itemCount: number;
  getItemIndexById(entityId: string): number | undefined;
  resolveByIdOrSlug(idOrSlug: string): ApertureCandidate | undefined;
  queryAabbOverlappingSphereIndices(
    center: readonly [number, number, number],
    radius: number,
    outIndices: number[],
  ): number;
}

/** Either a pre-built spatial hash index or a flat candidate array (used for small system/planet scenes). */
export type ApertureCandidateSource = ApertureCandidateSpatialIndex | readonly ApertureCandidate[];

/** Mutable internal slot reused across zero-allocation `rankApertureCandidates` ticks. */
export interface MutableRankedApertureItem {
  item: ApertureCandidate;
  distanceSq: number;
  centerDistanceSq: number;
  distanceToFocus: number;
  readonly anchorPosition: [number, number, number];
  isAnchorClamped: boolean;
  score: number;
}

/** Reusable scratch buffers enabling zero-allocation per-frame aperture ticks. */
export interface ApertureRankingScratchBuffer {
  readonly candidateIndices: number[];
  readonly intersectingIndices: number[];
  readonly intersectingDistSq: number[];
  readonly intersectingClosest: number[];
  readonly closestPoint: [number, number, number];
  readonly anchorPoint: [number, number, number];
  readonly rankedPool: MutableRankedApertureItem[];
  readonly rankedItems: MutableRankedApertureItem[];
  readonly orderedIds: string[];
  readonly result: {
    rankedItems: readonly RankedApertureItem[];
    orderedIds: readonly string[];
    totalInApertureCount: number;
    effectiveCutoff: number;
  };
}
