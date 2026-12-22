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
