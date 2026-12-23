import { resolveApertureActiveLabelLimitForViewportWidth } from '../deviceTierProfiles';
import type { RankedApertureItem } from './apertureTypes';

const EMPTY_ACTIVE_LABEL_IDS: readonly string[] = Object.freeze([]);

/**
 * Selects automatic active 3D label IDs using a viewport-dynamic budget (`8 / 10 / 15`).
 *
 * Primary entities (`sourceKind !== 'ism'`) claim slots first under an all-or-nothing gate:
 * if primary count exceeds the budget, zero automatic active labels render (pinned
 * `focused`/`selected`/`hovered` labels remain immune). Otherwise, remaining slots fill with
 * the closest ISM clouds in ranked order.
 */
export function computeActiveLabelIds(
  rankedItems: readonly RankedApertureItem[],
  viewportWidthPx: number,
  maxActiveLabels?: number,
): readonly string[] {
  const rawLimit =
    maxActiveLabels !== undefined && Number.isFinite(maxActiveLabels)
      ? Math.floor(maxActiveLabels)
      : resolveApertureActiveLabelLimitForViewportWidth(viewportWidthPx);
  const limit = Math.max(0, rawLimit);
  if (limit === 0 || rankedItems.length === 0) {
    return EMPTY_ACTIVE_LABEL_IDS;
  }

  let primaryCount = 0;
  for (let i = 0; i < rankedItems.length; i++) {
    const entry = rankedItems[i];
    if (entry && entry.item.sourceKind !== 'ism') {
      primaryCount += 1;
      if (primaryCount > limit) {
        return EMPTY_ACTIVE_LABEL_IDS;
      }
    }
  }

  const labelIds: string[] = [];
  for (let i = 0; i < rankedItems.length; i++) {
    const entry = rankedItems[i];
    if (entry && entry.item.sourceKind !== 'ism') {
      labelIds.push(entry.item.id);
    }
  }

  let remaining = limit - primaryCount;
  if (remaining > 0) {
    for (let i = 0; i < rankedItems.length && remaining > 0; i++) {
      const entry = rankedItems[i];
      if (entry && entry.item.sourceKind === 'ism') {
        labelIds.push(entry.item.id);
        remaining -= 1;
      }
    }
  }

  return labelIds;
}
