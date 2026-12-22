import { GALACTIC_FRAME } from '../../config/referenceFrames';
import { DEFAULT_ORIGIN_TARGETS } from '../../config/referenceTargets';
import { getCachedReferenceBaselines } from '../../data/referenceBaselinesRepository';
import {
  DEFAULT_MIN_APERTURE_CLAMP_DISTANCE,
  computeApertureRadius,
} from '../../utils/spatialMath';
import { PARSEC_TO_LY } from '../../utils/transitDynamics';
import {
  findFocusedEntryInCorpus,
  resolveResultDisplayTitle,
} from '../search/searchCorpusHelpers';
import { formatSlugFallbackTitle } from '../../utils/starNaming';
import { toUrlSlug } from '../../utils/datasetLayerSlugs';
import { toCoordinatesTuple } from './detailsHazards';
import type {
  GalacticApertureCenterMetadata,
  ResolveGalacticApertureCenterMetadataInput,
} from './detailsNavigationTypes';

/**
 * Resolves display metadata (center ID, label, coordinates, and radius) for the
 * `/neighbourhood` aperture header without evaluating membership or cutoffs.
 */
export function resolveGalacticApertureCenterMetadata(
  input: ResolveGalacticApertureCenterMetadataInput,
): GalacticApertureCenterMetadata {
  const {
    cameraState,
    corpus = [],
    focusedEntity,
    centerEntity,
    urlSystemSlug,
    liveApertureCenterPc,
    liveApertureRadiusPc,
  } = input;

  let centerId = DEFAULT_ORIGIN_TARGETS.interstellarOriginId;
  let centerName =
    getCachedReferenceBaselines()?.targets.sol.name ??
    formatSlugFallbackTitle(DEFAULT_ORIGIN_TARGETS.interstellarOriginId);
  let centerCoordinatesPc: readonly [number, number, number] =
    DEFAULT_ORIGIN_TARGETS.galacticOriginCoordinates;

  if (liveApertureCenterPc) {
    centerCoordinatesPc = liveApertureCenterPc;
    if (cameraState?.center) {
      centerId = toUrlSlug(cameraState.center);
      centerName = cameraState.center;
    } else if (focusedEntity) {
      centerId = toUrlSlug(focusedEntity.id) || focusedEntity.id;
      centerName = focusedEntity.name;
    } else if (urlSystemSlug) {
      centerId = toUrlSlug(urlSystemSlug) || urlSystemSlug;
      centerName = formatSlugFallbackTitle(urlSystemSlug);
    }
  } else if (
    cameraState?.x !== undefined &&
    cameraState?.y !== undefined &&
    cameraState?.z !== undefined
  ) {
    centerCoordinatesPc = [cameraState.x, cameraState.y, cameraState.z];
    centerId = cameraState.center ? toUrlSlug(cameraState.center) : 'free';
    centerName = cameraState.center ?? 'Free Origin';
  } else if (cameraState?.center) {
    if (centerEntity) {
      centerId = toUrlSlug(centerEntity.id) || centerEntity.id;
      centerName = centerEntity.name;
      centerCoordinatesPc = toCoordinatesTuple(centerEntity.position);
    } else {
      const matched = findFocusedEntryInCorpus(cameraState.center, corpus);
      if (matched) {
        centerId = toUrlSlug(matched.s ?? matched.i);
        centerName = resolveResultDisplayTitle(matched);
        centerCoordinatesPc = matched.p
          ? [matched.p[0], matched.p[1], matched.p[2]]
          : [0, 0, 0];
      } else {
        centerId = toUrlSlug(cameraState.center) || DEFAULT_ORIGIN_TARGETS.interstellarOriginId;
        centerName = formatSlugFallbackTitle(cameraState.center);
        centerCoordinatesPc = [0, 0, 0];
      }
    }
  } else if (urlSystemSlug || focusedEntity) {
    const targetKey =
      urlSystemSlug ?? focusedEntity?.id ?? DEFAULT_ORIGIN_TARGETS.interstellarOriginId;
    const matched = findFocusedEntryInCorpus(targetKey, corpus);
    if (matched) {
      centerId = toUrlSlug(matched.s ?? matched.i);
      centerName = resolveResultDisplayTitle(matched);
      centerCoordinatesPc = matched.p
        ? [matched.p[0], matched.p[1], matched.p[2]]
        : [0, 0, 0];
    } else if (focusedEntity) {
      centerId = toUrlSlug(focusedEntity.id) || focusedEntity.id;
      centerName = focusedEntity.name;
      centerCoordinatesPc = toCoordinatesTuple(focusedEntity.position);
    } else {
      centerId =
        toUrlSlug(urlSystemSlug ?? DEFAULT_ORIGIN_TARGETS.interstellarOriginId) ||
        DEFAULT_ORIGIN_TARGETS.interstellarOriginId;
      centerName = formatSlugFallbackTitle(centerId);
      centerCoordinatesPc = [0, 0, 0];
    }
  }

  let rawAperturePc: number;
  if (
    liveApertureRadiusPc !== undefined &&
    liveApertureRadiusPc !== null &&
    Number.isFinite(liveApertureRadiusPc) &&
    liveApertureRadiusPc > 0
  ) {
    rawAperturePc = liveApertureRadiusPc;
  } else {
    const frame = input.frame ?? GALACTIC_FRAME;
    const refDist = frame.radius * frame.referenceDistanceMultiplier;
    const baseDist =
      cameraState?.dist !== undefined &&
      Number.isFinite(cameraState.dist) &&
      cameraState.dist > 0
        ? cameraState.dist
        : refDist;
    const zoom =
      cameraState?.zoom !== undefined &&
      Number.isFinite(cameraState.zoom) &&
      cameraState.zoom > 0
        ? cameraState.zoom
        : 1;
    const minClampDist =
      frame.minApertureClampDistance ?? DEFAULT_MIN_APERTURE_CLAMP_DISTANCE;
    rawAperturePc = computeApertureRadius(
      baseDist / zoom,
      frame.radius,
      refDist,
      frame.screenConstant,
      minClampDist,
    );
  }

  const apertureRadiusPc = Math.round(rawAperturePc * 100) / 100;
  const apertureRadiusLy = Math.round(rawAperturePc * PARSEC_TO_LY * 100) / 100;

  return {
    centerId,
    centerName,
    centerCoordinatesPc,
    apertureRadiusPc,
    apertureRadiusLy,
  };
}
