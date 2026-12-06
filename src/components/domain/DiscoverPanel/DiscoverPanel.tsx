import React, { useMemo, useState, type ReactNode } from 'react';
import type { DatasetLayerIndexEntry } from '../../../types/datasetLayers';
import { useLayerIndex } from '../../../hooks/useLayerData';
import { useSpaLinkClick } from '../../../hooks/spaNavigation';
import {
  useOptionalRouter,
  type StarmapSearchParams,
} from '../../../hooks/useSpaLocation';
import {
  pickRandomLayerOverviewHref,
} from '../../../services/layerCardService';
import { resolveLayerKindLabel } from '../../../services/layerCardNavigation';
import { parseLayerQueryParam, resolveAppHref } from '../../../utils/url';
import {
  Badge,
  Block,
  Button,
  Center,
  Cluster,
  CollapsibleSection,
  Grid,
  Heading,
  Icon,
  Input,
  Quantity,
  Stack,
} from '../../interface';
import {
  buildDiscoverLayerHref,
  filterAndGroupDiscoverLayers,
  isDiscoverLayerActive,
} from './discoverPanelHelpers';
import styles from './DiscoverPanel.module.css';

export interface DiscoverPanelProps {
  readonly layers?: readonly DatasetLayerIndexEntry[];
  readonly activeLayerSlug?: string | null;
  readonly onClose?: () => void;
  readonly onSelectLayer?: (layerSlug: string, href: string) => void;
}

interface DiscoverGroupProps {
  readonly title: string;
  readonly testId: string;
  readonly entries: readonly DatasetLayerIndexEntry[];
  readonly activeLayerSlug?: string | null;
  readonly onSelectLayer?: (layerSlug: string, href: string) => void;
  readonly handleSpaLinkClick: (
    event: React.MouseEvent<HTMLElement>,
    href?: string | null,
  ) => boolean;
}

const DiscoverGroup = React.memo(function DiscoverGroup({
  title,
  testId,
  entries,
  activeLayerSlug,
  onSelectLayer,
  handleSpaLinkClick,
}: DiscoverGroupProps): ReactNode {
  if (entries.length === 0) {
    return null;
  }

  return (
    <CollapsibleSection
      title={title}
      headingAs="h2"
      actions={
        <Quantity
          value={entries.length}
          unit={entries.length === 1 ? 'collection' : 'collections'}
        />
      }
      data-testid={testId}
    >
      <Grid as="ul" minWidth="md" gap="default">
        {entries.map((entry) => {
          const { slug, href } = buildDiscoverLayerHref(entry.layerId);
          const isSelected = isDiscoverLayerActive(activeLayerSlug, entry.layerId, slug);

          return (
            <Block
              key={entry.layerId}
              as="li"
              interactive
              selected={isSelected}
              padding="default"
              data-testid="discover-layer-item"
              data-layer-slug={slug}
            >
              <a
                href={resolveAppHref(href)}
                className={styles.itemLink}
                data-testid="discover-layer-link"
                onClick={(e) => {
                  const isPlainPrimaryClick =
                    e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
                  handleSpaLinkClick(e, href);
                  if (isPlainPrimaryClick) {
                    onSelectLayer?.(slug, href);
                  }
                }}
              >
                <Stack gap="dense">
                  <Cluster justify="between" align="center" gap="tight">
                    <Badge status={entry.kind === 'scientific-overlay' ? 'info' : 'neutral'}>
                      {resolveLayerKindLabel(entry.kind)}
                    </Badge>
                    <Quantity
                      value={entry.entryCount}
                      unit={entry.entryCount === 1 ? 'stop' : 'stops'}
                    />
                  </Cluster>
                  <span className={styles.itemTitle}>{entry.title}</span>
                  {entry.source?.creator ? (
                    <span className={styles.itemCreator}>{entry.source.creator}</span>
                  ) : null}
                  <p className={styles.itemDescription}>{entry.description}</p>
                  <div className={styles.itemFooter}>
                    <span className={styles.itemSummary}>{entry.source?.summary ?? ''}</span>
                    <span className={styles.itemCta}>
                      Overview <Icon direction="right" size="sm" />
                    </span>
                  </div>
                </Stack>
              </a>
            </Block>
          );
        })}
      </Grid>
    </CollapsibleSection>
  );
});

export const DiscoverPanel = React.memo(function DiscoverPanel({
  layers,
  activeLayerSlug,
  onClose,
  onSelectLayer,
}: DiscoverPanelProps): ReactNode {
  const storeLayers = useLayerIndex();
  const resolvedLayers = layers ?? storeLayers;
  const [query, setQuery] = useState('');
  const handleSpaLinkClick = useSpaLinkClick();
  const router = useOptionalRouter();

  const handleRandomLayer = (): void => {
    if (resolvedLayers.length === 0) return;
    const routerSearch = router?.state?.location?.search as StarmapSearchParams | undefined;
    const currentLayer = activeLayerSlug ?? routerSearch?.layer ?? null;
    const nextHref = pickRandomLayerOverviewHref(currentLayer, Math.random, resolvedLayers);
    const parsedNext = parseLayerQueryParam(
      new URLSearchParams(nextHref.split('?')[1] ?? '').get('layer'),
    );
    if (!parsedNext?.layerSlug) return;
    onSelectLayer?.(parsedNext.layerSlug, nextHref);
    if (router?.state && typeof router.navigate === 'function') {
      void router.navigate({
        to: '/discover',
        search: (): StarmapSearchParams => ({
          select: `layer:${parsedNext.layerSlug}`,
          layer: parsedNext.layerSlug,
        }),
      });
    }
  };

  const grouped = useMemo(
    () => filterAndGroupDiscoverLayers(resolvedLayers, query),
    [resolvedLayers, query],
  );

  const hasAnyResults =
    grouped.scientific.length > 0 ||
    grouped.canon.length > 0 ||
    grouped.custom.length > 0;

  return (
    <section
      className={styles.discoverPanel}
      aria-label="Discover curated highlights and universes"
      data-testid="discover-panel"
    >
      <Center max="xl" gutter="none">
        <Stack gap="section">
          <header className={styles.heroHeader}>
            <Heading
              as="h1"
              size="hero"
              eyebrow="Starmap Atlas"
              subtitle="Step through curated astronomical surveys and fictional canon mapped onto real parallax positions from Gaia DR3, RECONS, and NASA Exoplanet Archive. Choose a collection below to frame its stops on the chart."
            >
              Explore the Real Solar Neighbourhood
            </Heading>
            {onClose ? (
              <Button
                variant="subtle"
                size="sm"
                onClick={onClose}
                aria-label="Close Discover"
                data-testid="discover-close-button"
              >
                <Icon size="sm">
                  <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                    <path d="M3 3L9 9M9 3L3 9" />
                  </svg>
                </Icon>
              </Button>
            ) : null}
          </header>

          <div className={styles.toolbar}>
            <div className={styles.filterField}>
              <Input
                type="search"
                sizeVariant="md"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter tours, surveys & universes…"
                aria-label="Filter highlights and universes"
                data-testid="discover-filter-input"
              />
            </div>
            <div className={styles.toolbarActions}>
              <Button
                variant="primary"
                size="md"
                onClick={handleRandomLayer}
                disabled={resolvedLayers.length === 0}
                data-testid="discover-random-layer-button"
              >
                Random Tour
              </Button>
            </div>
          </div>

          {hasAnyResults ? (
            <Stack gap="section">
              <DiscoverGroup
                title="Scientific Highlights"
                testId="discover-scientific-group"
                entries={grouped.scientific}
                activeLayerSlug={activeLayerSlug}
                onSelectLayer={onSelectLayer}
                handleSpaLinkClick={handleSpaLinkClick}
              />
              <DiscoverGroup
                title="Fictional Universes"
                testId="discover-canon-group"
                entries={grouped.canon}
                activeLayerSlug={activeLayerSlug}
                onSelectLayer={onSelectLayer}
                handleSpaLinkClick={handleSpaLinkClick}
              />
              <DiscoverGroup
                title="Saved Collections"
                testId="discover-custom-group"
                entries={grouped.custom}
                activeLayerSlug={activeLayerSlug}
                onSelectLayer={onSelectLayer}
                handleSpaLinkClick={handleSpaLinkClick}
              />
            </Stack>
          ) : (
            <p className={styles.emptyState} data-testid="discover-empty">
              {query.trim()
                ? `No highlights or universes match "${query.trim()}".`
                : 'No highlights or universes available.'}
            </p>
          )}
        </Stack>
      </Center>
    </section>
  );
});

DiscoverPanel.displayName = 'DiscoverPanel';
