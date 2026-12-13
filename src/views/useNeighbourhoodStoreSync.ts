import { useEffect, useRef } from 'react';
import type { SpatialEntityStore } from '../components/canvas/entity/SpatialEntityStore';
import type { SpatialEntityDefinition } from '../types/spatial';
import { useCameraStore } from '../stores/useCameraStore';
import { useUIStore } from '../stores/useUIStore';

export interface UseNeighbourhoodStoreSyncParams {
  readonly storeApi: SpatialEntityStore;
  readonly urlFocusSlug: string | null;
  readonly actualUrlFocusSlug?: string | null;
  readonly hasExplicitFocus: boolean;
  readonly focusedEntity: SpatialEntityDefinition | null;
  readonly urlSelectedEntities: readonly SpatialEntityDefinition[];
  readonly hasExplicitSelection: boolean;
  readonly apertureIds: Set<string>;
  readonly liveApertureRadius: number | null;
  readonly pathname: string;
  readonly search: string;
  readonly isExplicitLocation: boolean;
}

export function useNeighbourhoodStoreSync({
  storeApi,
  urlFocusSlug,
  actualUrlFocusSlug,
  hasExplicitFocus,
  focusedEntity,
  urlSelectedEntities,
  hasExplicitSelection,
  apertureIds,
  liveApertureRadius,
  pathname,
  search,
  isExplicitLocation,
}: UseNeighbourhoodStoreSyncParams): void {
  const prevUrlFocusSlugRef = useRef<string | null>(urlFocusSlug);
  const prevActualUrlFocusSlugRef = useRef<string | null | undefined>(actualUrlFocusSlug);

  useEffect(() => {
    const prevActual = prevActualUrlFocusSlugRef.current;
    prevActualUrlFocusSlugRef.current = actualUrlFocusSlug;
    const pending = useCameraStore.getState().pendingCenterSlug;
    if (pending && prevActual !== null && prevActual !== undefined && !actualUrlFocusSlug) {
      useCameraStore.getState().setPendingCenterSlug(null);
    }
  }, [actualUrlFocusSlug]);

  useEffect(() => {
    const store = storeApi.getState();
    const currentFocusedId = store.focusedId;

    if (urlFocusSlug) {
      if (focusedEntity) {
        if (!store.entities[focusedEntity.id]) {
          store.registerEntity(focusedEntity);
        }
        if (store.focusedId !== focusedEntity.id) {
          store.setFocused(focusedEntity.id);
        }
      } else if (currentFocusedId !== urlFocusSlug) {
        store.setFocused(urlFocusSlug);
      }
      if (useUIStore.getState().detailsDetent === 'collapsed') {
        useUIStore.getState().setDetailsDetent('peek');
      }
    } else if (isExplicitLocation && !hasExplicitFocus) {
      if (currentFocusedId !== null) {
        store.setFocused(null);
      }
    } else if (prevUrlFocusSlugRef.current !== null && !urlFocusSlug) {
      if (currentFocusedId !== null) {
        store.setFocused(null);
      }
    }
    prevUrlFocusSlugRef.current = urlFocusSlug;
  }, [urlFocusSlug, focusedEntity, storeApi, isExplicitLocation, hasExplicitFocus]);

  useEffect(() => {
    if (pathname === '/neighbourhood') {
      useCameraStore.getState().setLastNeighbourhoodSearch(search);
    }
  }, [pathname, search]);

  useEffect(() => {
    if (urlSelectedEntities.length > 0 || hasExplicitSelection) {
      const store = storeApi.getState();
      for (const entity of urlSelectedEntities) {
        if (!storeApi.getState().entities[entity.id]) {
          store.registerEntity(entity);
        }
      }
      const nextIds = urlSelectedEntities.map((e) => e.id);
      const current = store.selectedIds;
      if (
        current.size !== nextIds.length ||
        !nextIds.every((id) => current.has(id))
      ) {
        store.setSelectedIds(nextIds);
      }
    }
  }, [urlSelectedEntities, hasExplicitSelection, storeApi, search]);

  useEffect(() => {
    if (liveApertureRadius === null) {
      storeApi.getState().setApertureIds(apertureIds);
    }
  }, [storeApi, apertureIds, liveApertureRadius]);
}
