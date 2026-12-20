import type { MouseEvent, ReactNode } from 'react';
import type { SearchResultItem as SearchResultItemModel } from '../../../services/search/searchTypes';
import {
  Badge,
  Block,
  CelestialBadge,
  Cluster,
  Quantity,
  SpectralBadge,
  shouldDisplaySpectralBadge,
} from '../../interface';
import { useSearchContext } from '../Search/SearchContext';
import { useOptionalSpatialEntityStoreApi } from '../../canvas/entity/SpatialEntityContext';
import { useCameraStore } from '../../../stores/useCameraStore';
import { PC_PER_KPC } from '../../../config/galaxyPoseConstants';
import type { SpatialEntityDefinition } from '../../../types/spatial';
import { resolveAppHref } from '../../../utils/url';
import { toUrlSlug } from '../../../utils/datasetLayerSlugs';
import { useSpaLinkClick } from '../../../hooks/spaNavigation';
import { resolveSpaLocation, useOptionalRouter } from '../../../hooks/useSpaLocation';
import { parseSpatialRouteTarget } from '../../../utils/spatialRoute';
import {
  cancelHoverPrefetch,
  scheduleHoverPrefetch,
} from '../../../services/details/prefetchEntitySelection';
import styles from './SearchResultItem.module.css';

export interface SearchResultItemProps {
  readonly result: SearchResultItemModel;
  readonly onSelect?: (result: SearchResultItemModel) => void;
}

const renderVariationContent = (
  data: SearchResultItemModel,
): ReactNode => {
  const { category, entityKind, spectralType, planetCount, canonTitle } = data;

  switch (category) {
    case 'stars': {
      const hasSpect = shouldDisplaySpectralBadge(spectralType);
      const hasPlanets = planetCount !== undefined && planetCount > 0;
      if (!hasSpect && !hasPlanets) {
        return null;
      }
      return (
        <Cluster gap="tight" align="center" data-testid="result-variation-stars">
          {hasSpect && spectralType ? (
            <SpectralBadge
              spectralType={spectralType}
              interactive={false}
              data-testid="result-spectral-badge"
            />
          ) : null}
          {hasPlanets ? (
            <Quantity
              data-testid="result-planet-summary"
              value={planetCount}
              unit={planetCount === 1 ? 'planet' : 'planets'}
            />
          ) : null}
        </Cluster>
      );
    }

    case 'planets':
      return (
        <span
          data-testid="result-variation-planets"
          data-planet-kind={entityKind}
        />
      );

    case 'structures':
      return <span data-testid="result-variation-structures" />;

    case 'minor-bodies':
      return <span data-testid="result-variation-minor-bodies" />;

    case 'layers':
      return (
        <span data-testid="result-variation-layers">
          {canonTitle ? <Badge status="info">{canonTitle}</Badge> : null}
        </span>
      );
  }
};

function isZeroSpatialPosition(
  position: SpatialEntityDefinition['position'] | readonly [number, number, number],
): boolean {
  if ('x' in position) {
    return position.x === 0 && position.y === 0 && position.z === 0;
  }
  return position[0] === 0 && position[1] === 0 && position[2] === 0;
}

function parseResultHref(href: string): {
  pathname: string;
  focus: string | null;
  hasCenter: boolean;
} {
  try {
    const parsedUrl = new URL(href, 'http://localhost');
    return {
      pathname: parsedUrl.pathname,
      focus: parsedUrl.searchParams.get('focus'),
      hasCenter: parsedUrl.searchParams.has('center'),
    };
  } catch {
    const [pathPart = '', queryPart = ''] = href.split('?');
    const params = new URLSearchParams(queryPart);
    return {
      pathname: pathPart,
      focus: params.get('focus'),
      hasCenter: params.has('center'),
    };
  }
}

function dispatchFocusFromSearch(focusSlug: string, hasCenter: boolean): void {
  if (!focusSlug) {
    return;
  }
  if (hasCenter) {
    useCameraStore.getState().focusFromSearch(focusSlug, { triggerRecenter: false });
  } else {
    useCameraStore.getState().focusFromSearch(focusSlug);
  }
}

function registerInPlaceSearchTarget(
  spatialStore: ReturnType<typeof useOptionalSpatialEntityStoreApi>,
  result: SearchResultItemModel,
  divisor: number,
): void {
  if (!spatialStore || !result.position) {
    return;
  }
  const state = spatialStore.getState();
  const existing = state.entities[result.id];
  if (
    !existing ||
    (isZeroSpatialPosition(existing.position) &&
      !isZeroSpatialPosition(result.position))
  ) {
    state.registerEntity({
      id: result.id,
      name: result.name,
      position: [
        result.position[0] / divisor,
        result.position[1] / divisor,
        result.position[2] / divisor,
      ],
      classification: result.reticleType,
      ...(result.spectralType ? { spectralType: result.spectralType } : {}),
    });
  }
}

/**
 * Domain Component (`<SearchResultItem>`): accepts a `SearchResultItem` domain record,
 * unpacks its identity, navigation link (`href`), reticle classification (`reticleType`),
 * and category-specific metadata (`stars`, `planets`, `structures`, `minor-bodies`, `layers`),
 * and renders a single-anchor keyboard/pointer accessible list item (DEC-R052).
 */
export const SearchResultItem = ({ result, onSelect }: SearchResultItemProps) => {
  const {
    id,
    name,
    category,
    entityKind,
    reticleType,
    targetView,
    href,
    systemId,
  } = result;

  const searchCtx = useSearchContext();
  const spatialStore = useOptionalSpatialEntityStoreApi();
  const router = useOptionalRouter();
  const handleSpaLinkClick = useSpaLinkClick();

  const handleClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    cancelHoverPrefetch();
    const parsedHref = parseResultHref(href);
    const focusParam = parsedHref.focus;
    const focusSlug = focusParam ? toUrlSlug(focusParam) : '';
    const currentPathname = resolveSpaLocation(undefined, undefined, undefined, router?.state).pathname;
    const targetPathname = resolveSpaLocation(parsedHref.pathname).pathname;
    const currentScope = parseSpatialRouteTarget(currentPathname)?.scope;
    const isIntraViewNeighbourhood =
      targetView === 'neighbourhood' && currentScope === 'neighbourhood';
    const isIntraViewGalaxy =
      targetView === 'galaxy' && currentPathname === targetPathname;
    const isIntraViewSystemOrPlanet =
      (targetView === 'system' || targetView === 'planet') &&
      currentPathname === targetPathname;
    const shouldRegisterAndFocusInPlace =
      isIntraViewNeighbourhood || isIntraViewGalaxy;

    if (shouldRegisterAndFocusInPlace) {
      registerInPlaceSearchTarget(
        spatialStore,
        result,
        isIntraViewGalaxy ? PC_PER_KPC : 1,
      );
      dispatchFocusFromSearch(focusSlug, parsedHref.hasCenter);
    } else if (isIntraViewSystemOrPlanet) {
      if (focusSlug) {
        dispatchFocusFromSearch(focusSlug, parsedHref.hasCenter);
      } else if (!parsedHref.hasCenter) {
        useCameraStore.getState().triggerRecenter();
      }
    } else {
      const cam = useCameraStore.getState();
      cam.setPendingCenterSlug(null);
      cam.setInFlightFocusSlug(undefined);
    }

    if (searchCtx.dismissSearch) {
      searchCtx.dismissSearch(result);
    } else {
      searchCtx.setQuery('');
      searchCtx.setIsFocused?.(false);
    }
    if ((shouldRegisterAndFocusInPlace || isIntraViewSystemOrPlanet) && focusSlug && spatialStore) {
      const state = spatialStore.getState();
      const focusTargetId =
        state.resolveEntityId(id) ??
        state.resolveEntityId(focusSlug) ??
        focusSlug;
      state.setFocused(focusTargetId);
    }
    if (onSelect) {
      onSelect(result);
    }
    handleSpaLinkClick(event, href);
  };

  return (
    <Block
      as="li"
      interactive
      padding="none"
      data-testid="search-result-item"
      data-entity-id={id}
      data-system-id={systemId}
      data-category={category}
      data-entity-kind={entityKind}
      data-reticle={reticleType}
      data-target-view={targetView}
    >
      <a
        href={resolveAppHref(href)}
        className={styles.resultLink}
        onClick={handleClick}
        onMouseEnter={() => scheduleHoverPrefetch(id, systemId)}
        onFocus={() => scheduleHoverPrefetch(id, systemId)}
        onMouseLeave={cancelHoverPrefetch}
        onBlur={cancelHoverPrefetch}
      >
        <Cluster gap="tight" align="center">
          <CelestialBadge
            type={reticleType}
            interactive={false}
            data-testid="result-reticle-type"
          />
          <span className={styles.resultName}>{name}</span>
          {renderVariationContent(result)}
        </Cluster>
      </a>
    </Block>
  );
};
