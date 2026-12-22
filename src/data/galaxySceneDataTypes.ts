import type { SystemSummaryNode } from '../types/astro';
import type { GalaxyFieldPayload, GalaxyMidplaneSlice } from '../utils/galaxyFieldCodec';
import type { DecodedDetailRecord } from './detailsRepository';

/** Pre-fetched Sol and Galactic Centre detail records supplied by the view-model to `/galaxy` canvas code. */
export interface GalaxyLandmarkDetailsData {
  readonly solDetail?: DecodedDetailRecord;
  readonly solSummary?: SystemSummaryNode;
  readonly solPrimaryBodyDetail?: DecodedDetailRecord;
  readonly galacticCentreDetail?: DecodedDetailRecord;
}

/** Pre-fetched GALX fields, midplane slice, and landmark records passed into `GalaxyScene`. */
export interface GalaxySceneData {
  readonly macroField?: GalaxyFieldPayload;
  readonly localField?: GalaxyFieldPayload;
  readonly midplaneSlice?: GalaxyMidplaneSlice;
  readonly landmarkDetails?: GalaxyLandmarkDetailsData;
}

/** Shallow structural equality helper for `GalaxySceneData` snapshots. */
export function areGalaxySceneDataEqual(
  a: GalaxySceneData | undefined,
  b: GalaxySceneData | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (
    a.macroField !== b.macroField ||
    a.localField !== b.localField ||
    a.midplaneSlice !== b.midplaneSlice
  ) {
    return false;
  }
  if (a.landmarkDetails === b.landmarkDetails) return true;
  const la = a.landmarkDetails;
  const lb = b.landmarkDetails;
  if (!la || !lb) return false;
  return (
    la.solDetail === lb.solDetail &&
    la.solSummary === lb.solSummary &&
    la.solPrimaryBodyDetail === lb.solPrimaryBodyDetail &&
    la.galacticCentreDetail === lb.galacticCentreDetail
  );
}
