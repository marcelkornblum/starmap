import { useMemo } from 'react';
import type { SpatialEntityDefinition } from '../types/spatial';
import { findFocusedEntryInCorpus } from '../services/search/searchCorpusHelpers';
import { resolveFocusedEntityFromCorpus } from '../services/search/searchSelection';
import { resolveSelectedSystemsFromUrlSelect } from '../services/search/searchUrlSelectionResolvers';
import { SOL_REFERENCE_TARGET } from '../config/referenceTargets';
import { useApertureStore } from '../stores/useApertureStore';
import { toUrlSlug } from '../utils/datasetLayerSlugs';
import type { DatasetLayerIndexEntry, DatasetLayerManifest } from '../types/datasetLayers';
import type { CompactSearchEntry } from '../utils/compactDataTypes';

export interface UseNeighbourhoodFocusAndSelectionParams {
  readonly urlFocusSlug: string | null;
  readonly storeFocusedEntity: SpatialEntityDefinition | null;
  readonly apertureCorpus: readonly CompactSearchEntry[];
  readonly storeSelected: readonly SpatialEntityDefinition[];
  readonly layerIndex: readonly DatasetLayerIndexEntry[];
  readonly loadedLayers: readonly DatasetLayerManifest[];
  readonly selectQuery: string;
}

const EMPTY_ENTITIES: readonly SpatialEntityDefinition[] = [];

function isZeroPosition(pos: SpatialEntityDefinition['position']): boolean {
  return Array.isArray(pos)
    ? pos[0] === 0 && pos[1] === 0 && pos[2] === 0
    : pos.x === 0 && pos.y === 0 && pos.z === 0;
}

function unwrapTruePosition(entity: SpatialEntityDefinition): SpatialEntityDefinition {
  const tp = entity.data?.truePosition;
  if (
    Array.isArray(tp) &&
    tp.length >= 3 &&
    typeof tp[0] === 'number' &&
    typeof tp[1] === 'number' &&
    typeof tp[2] === 'number'
  ) {
    return { ...entity, position: [tp[0], tp[1], tp[2]] };
  }
  return entity;
}

export function useNeighbourhoodFocusAndSelection({
  urlFocusSlug,
  storeFocusedEntity,
  apertureCorpus,
  storeSelected,
  layerIndex,
  loadedLayers,
  selectQuery,
}: UseNeighbourhoodFocusAndSelectionParams) {
  const activeEntities = useApertureStore((s) =>
    s.scope === 'galactic' ? s.activeSpatialEntities : EMPTY_ENTITIES,
  );
  const pinnedEntities = useApertureStore((s) =>
    s.scope === 'galactic' ? s.pinnedSpatialEntities : EMPTY_ENTITIES,
  );

  const urlFocusEntity = useMemo(() => {
    if (!urlFocusSlug) return null;
    const corpusEntity = resolveFocusedEntityFromCorpus(urlFocusSlug, apertureCorpus);
    if (!corpusEntity || corpusEntity.data?.isPlaceholder === true) {
      const matchFn = (e: SpatialEntityDefinition) =>
        e.id === urlFocusSlug ||
        toUrlSlug(e.id) === urlFocusSlug ||
        toUrlSlug(e.name) === urlFocusSlug;
      const snapshotMatch = activeEntities.find(matchFn) ?? pinnedEntities.find(matchFn);
      if (snapshotMatch) {
        return unwrapTruePosition(snapshotMatch);
      }
    }
    return corpusEntity;
  }, [urlFocusSlug, apertureCorpus, activeEntities, pinnedEntities]);

  const focusedEntity = useMemo(() => {
    if (!urlFocusSlug) return storeFocusedEntity ? unwrapTruePosition(storeFocusedEntity) : null;
    if (
      storeFocusedEntity &&
      (storeFocusedEntity.id === urlFocusSlug ||
        toUrlSlug(storeFocusedEntity.id) === urlFocusSlug ||
        toUrlSlug(storeFocusedEntity.name) === urlFocusSlug)
    ) {
      const realEntry = findFocusedEntryInCorpus(urlFocusSlug, apertureCorpus);
      if (realEntry && realEntry.i === storeFocusedEntity.id) {
        const nextName = storeFocusedEntity.name || realEntry.n || realEntry.i;
        const nextSpectral = storeFocusedEntity.spectralType ?? realEntry.m?.[1];
        const isPlaceholderZero = isZeroPosition(storeFocusedEntity.position);
        const hasRealNonZeroCoords =
          realEntry.p !== undefined &&
          (realEntry.p[0] !== 0 || realEntry.p[1] !== 0 || realEntry.p[2] !== 0);
        const nextPosition: SpatialEntityDefinition['position'] =
          isPlaceholderZero && realEntry.i !== SOL_REFERENCE_TARGET.id && hasRealNonZeroCoords && realEntry.p
            ? [realEntry.p[0], realEntry.p[1], realEntry.p[2]]
            : storeFocusedEntity.position;
        if (
          nextName === storeFocusedEntity.name &&
          nextSpectral === storeFocusedEntity.spectralType &&
          nextPosition === storeFocusedEntity.position
        ) {
          return storeFocusedEntity;
        }
        return {
          ...storeFocusedEntity,
          name: nextName,
          spectralType: nextSpectral,
          position: nextPosition,
        };
      }
      if (!realEntry) {
        if (
          storeFocusedEntity.data?.isPlaceholder === true &&
          urlFocusEntity &&
          urlFocusEntity.data?.isPlaceholder !== true
        ) {
          return urlFocusEntity;
        }
        return unwrapTruePosition(storeFocusedEntity);
      }
    }
    return urlFocusEntity ?? (storeFocusedEntity ? unwrapTruePosition(storeFocusedEntity) : null);
  }, [urlFocusSlug, storeFocusedEntity, apertureCorpus, urlFocusEntity]);

  const urlSelectedEntities = useMemo(
    () =>
      resolveSelectedSystemsFromUrlSelect(
        selectQuery,
        apertureCorpus,
        layerIndex,
        loadedLayers,
      ),
    [apertureCorpus, layerIndex, loadedLayers, selectQuery],
  );

  const selectedEntities = useMemo(() => {
    if (urlSelectedEntities.length === 0) {
      return storeSelected;
    }
    if (storeSelected.length === 0) {
      return urlSelectedEntities;
    }
    const storeById = new Map(storeSelected.map((e) => [e.id, e]));
    return urlSelectedEntities.map((e) => {
      const stored = storeById.get(e.id);
      if (!stored) {
        return e;
      }
      const storedIsPlaceholder =
        stored.id !== SOL_REFERENCE_TARGET.id && isZeroPosition(stored.position);
      if (storedIsPlaceholder && !isZeroPosition(e.position)) {
        return e;
      }
      return stored;
    });
  }, [storeSelected, urlSelectedEntities]);

  const canvasEntities = useMemo(() => {
    if (!focusedEntity) {
      return selectedEntities.length > 0 ? selectedEntities : EMPTY_ENTITIES;
    }
    if (selectedEntities.some((e) => e.id === focusedEntity.id)) {
      return selectedEntities;
    }
    return [focusedEntity, ...selectedEntities];
  }, [focusedEntity, selectedEntities]);

  const targetSystemId = useMemo(() => {
    const matchedEntry = focusedEntity
      ? (findFocusedEntryInCorpus(focusedEntity.id, apertureCorpus) ??
         findFocusedEntryInCorpus(focusedEntity.name, apertureCorpus))
      : undefined;
    const urlSystemEntry = urlFocusSlug
      ? findFocusedEntryInCorpus(urlFocusSlug, apertureCorpus)
      : undefined;
    return (
      matchedEntry?.s ??
      matchedEntry?.i ??
      urlSystemEntry?.s ??
      urlSystemEntry?.i ??
      focusedEntity?.parentBodyId ??
      focusedEntity?.id ??
      ''
    );
  }, [focusedEntity, urlFocusSlug, apertureCorpus]);

  return {
    focusedEntity,
    urlSelectedEntities,
    selectedEntities,
    canvasEntities,
    targetSystemId,
  };
}
