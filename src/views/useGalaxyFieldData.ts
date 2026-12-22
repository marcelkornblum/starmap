import { useEffect, useMemo, useState } from 'react';
import {
  GALAXY_CONTOUR_SLICE_HEIGHT,
  GALAXY_CONTOUR_SLICE_WIDTH,
} from '../config/galacticConstants';
import {
  fetchLocalGalaxyField,
  fetchMacroGalaxyField,
  getCachedLocalGalaxyField,
  getCachedMacroGalaxyField,
  getMacroGalaxyMidplaneSlice,
} from '../data/galaxyRepository';
import {
  extractMidplaneSlice,
  type GalaxyFieldPayload,
  type GalaxyMidplaneSlice,
} from '../utils/galaxyFieldCodec';

export interface UseGalaxyFieldDataResult {
  readonly macroField: GalaxyFieldPayload | undefined;
  readonly localField: GalaxyFieldPayload | undefined;
  readonly midplaneSlice: GalaxyMidplaneSlice | undefined;
}

/**
 * Loads macro and local GALX volumetric density fields and derives the cached
 * Z=0 midplane slice inside the view layer, keeping canvas layers fetch-free.
 * Failed or aborted loads preserve silent fallback semantics (`undefined`).
 */
export function useGalaxyFieldData(): UseGalaxyFieldDataResult {
  const [macroField, setMacroField] = useState<GalaxyFieldPayload | undefined>(
    () => getCachedMacroGalaxyField(),
  );
  const [localField, setLocalField] = useState<GalaxyFieldPayload | undefined>(
    () => getCachedLocalGalaxyField(),
  );

  useEffect(() => {
    if (getCachedMacroGalaxyField() !== undefined) {
      return undefined;
    }
    let active = true;
    const controller = new AbortController();
    void fetchMacroGalaxyField(undefined, controller.signal).then(
      (field) => {
        if (active) setMacroField(field);
      },
      () => {},
    );
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  useEffect(() => {
    if (getCachedLocalGalaxyField() !== undefined) {
      return undefined;
    }
    let active = true;
    const controller = new AbortController();
    void fetchLocalGalaxyField(undefined, controller.signal).then(
      (field) => {
        if (active) setLocalField(field);
      },
      () => {},
    );
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  const midplaneSlice = useMemo<GalaxyMidplaneSlice | undefined>(() => {
    if (!macroField) {
      return undefined;
    }
    return (
      getMacroGalaxyMidplaneSlice(GALAXY_CONTOUR_SLICE_WIDTH, GALAXY_CONTOUR_SLICE_HEIGHT) ??
      extractMidplaneSlice(macroField, GALAXY_CONTOUR_SLICE_WIDTH, GALAXY_CONTOUR_SLICE_HEIGHT)
    );
  }, [macroField]);

  return { macroField, localField, midplaneSlice };
}
