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
    const needMacro = macroField === undefined;
    const needLocal = localField === undefined;
    if (!needMacro && !needLocal) {
      return undefined;
    }

    let active = true;
    const controller = new AbortController();

    if (needMacro) {
      void fetchMacroGalaxyField(undefined, controller.signal).then(
        (field) => {
          if (active) setMacroField(field);
        },
        () => {},
      );
    }

    if (needLocal) {
      void fetchLocalGalaxyField(undefined, controller.signal).then(
        (field) => {
          if (active) setLocalField(field);
        },
        () => {},
      );
    }

    return () => {
      active = false;
      controller.abort();
    };
  }, [macroField, localField]);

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
