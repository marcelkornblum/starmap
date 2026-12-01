import type { StarmapSearchParams } from '../hooks/useSpaLocation';
import { filterNonLayerSelectValue } from '../services/details/detailsCamera';

/**
 * Builds the Map-exit search parameters when clicking an entity in the 3D scene,
 * focusing `focusId`, removing `layer`, and stripping `layer:*` tokens from `select`.
 */
export function buildMapExitSearch(
  prev: StarmapSearchParams | undefined,
  focusId: string,
): StarmapSearchParams {
  const next: StarmapSearchParams = { ...(prev ?? {}), focus: focusId };
  delete next.layer;

  if (next.select !== undefined) {
    const filteredSelect = filterNonLayerSelectValue(next.select);
    if (filteredSelect === null) {
      delete next.select;
    } else {
      next.select = filteredSelect;
    }
  }

  return next;
}

/**
 * Builds the search parameters when clearing focus on an empty-canvas tap,
 * removing `focus` whilst preserving `layer`, `select`, `center`, and other context.
 */
export function buildDiscoverClearFocusSearch(
  prev: StarmapSearchParams | undefined,
): StarmapSearchParams {
  const next: StarmapSearchParams = { ...(prev ?? {}) };
  delete next.focus;
  return next;
}
