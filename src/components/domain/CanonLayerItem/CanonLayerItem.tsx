import { memo, type ReactNode } from 'react';
import type { FocusedCanonAnnotation } from '../../../services/details/detailsCanonTypes';
import { buildLayerDiscoverHref } from '../../../services/search/searchUrls';
import { Badge, Block, Cluster, Stack } from '../../interface';
import styles from './CanonLayerItem.module.css';

export interface CanonLayerItemProps {
  readonly annotation: FocusedCanonAnnotation;
  readonly as?: 'li' | 'div';
}

/**
 * Domain component rendering a tightened canon layer annotation in DetailsPanel (DEC-041).
 * Features:
 * - Direct activation link on the canon title opening LayerCard.
 * - Subtitle rendered without brackets in muted typography.
 * - Layer badge on the right for quick layer overview navigation.
 * - No accordion or duplicate layer prefix.
 */
export const CanonLayerItem = memo(function CanonLayerItem({
  annotation,
  as = 'li',
}: CanonLayerItemProps): ReactNode {
  const title =
    annotation.inUniverseName ||
    annotation.resolvedName ||
    annotation.targetId;

  const badgeHref =
    annotation.layerHref || buildLayerDiscoverHref(annotation.layerId);

  const titleNode = (
    <strong
      className={styles.title}
      data-testid="details-canon-item-title"
    >
      {title}
    </strong>
  );

  return (
    <Block
      as={as}
      padding="tight"
      data-testid="details-canon-item"
      data-layer-id={annotation.layerId}
      data-layer-kind={annotation.kind}
      data-target-id={annotation.targetId}
    >
      <Cluster justify="between" align="start" gap="fib-3">
        <Stack gap="fib-1">
          {annotation.href ? (
            <a
              href={annotation.href}
              className={styles.titleLink}
              data-testid="details-canon-item-link"
            >
              {titleNode}
            </a>
          ) : (
            titleNode
          )}
          {annotation.subtitle ? (
            <span
              className={styles.subtitle}
              data-testid="details-canon-item-subtitle"
            >
              {annotation.subtitle}
            </span>
          ) : null}
        </Stack>
        <Badge
          status={annotation.kind === 'scientific-overlay' ? 'info' : 'neutral'}
          href={badgeHref}
          data-testid="details-canon-link"
        >
          {annotation.layerTitle}
        </Badge>
      </Cluster>
    </Block>
  );
});

CanonLayerItem.displayName = 'CanonLayerItem';
