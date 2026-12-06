import type { ReactNode } from 'react';
import { useSpaLinkClick } from '../../../hooks/spaNavigation';
import type { ActiveLayerCardModel } from '../../../services/layerCardNavigation';
import { resolveAppHref } from '../../../utils/url';
import {
  Badge,
  Button,
  Cluster,
  ConfidencePip,
  Icon,
  Quantity,
} from '../../interface';
import styles from './LayerCard.module.css';

export interface LayerCardHeaderProps {
  readonly card: ActiveLayerCardModel;
}

const CloseIcon = (): ReactNode => (
  <Icon size="sm">
    <svg
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    >
      <path d="M3 3L9 9M9 3L3 9" />
    </svg>
  </Icon>
);

export const LayerCardHeader = ({ card }: LayerCardHeaderProps): ReactNode => {
  const handleSpaLinkClick = useSpaLinkClick();
  const kindStatus = card.kind === 'scientific-overlay' ? 'info' : 'neutral';

  if (card.mode === 'overview') {
    return (
      <header className={styles.header}>
        <div className={styles.headerRow}>
          <div className={styles.headerMeta}>
            <Cluster gap="tight" align="center">
              <Badge status={kindStatus} data-testid="layer-card-kind">
                {card.kindLabel}
              </Badge>
              <span className={styles.metaLabel}>Overview</span>
              <span className={styles.divider}>·</span>
              <Quantity
                data-testid="layer-card-count"
                value={card.itemCount}
                unit={card.itemCount === 1 ? 'stop' : 'stops'}
              />
            </Cluster>
          </div>
          <div className={styles.headerActions}>
            {card.source?.url ? (
              <a
                href={card.source.url}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="layer-card-source"
                className={styles.sourceLink}
              >
                Source
              </a>
            ) : null}
            <Button
              href={card.closeHref}
              data-testid="layer-card-close"
              aria-label="Close layer card"
              size="sm"
              variant="subtle"
            >
              <CloseIcon />
            </Button>
          </div>
        </div>
      </header>
    );
  }

  return (
    <header className={styles.header}>
      <div className={styles.headerRow}>
        <div className={styles.headerMeta}>
          <Cluster gap="tight" align="center">
            <Badge status={kindStatus} data-testid="layer-card-kind">
              {card.kindLabel}
            </Badge>
            {card.confidence ? (
              <Cluster gap="dense" align="center" data-testid="layer-card-confidence">
                <ConfidencePip confidence={card.confidence} size="sm" />
                <Badge
                  confidence={
                    card.confidence === 'confirmed'
                      ? 'confirmed'
                      : card.confidence === 'candidate'
                        ? 'candidate'
                        : card.confidence === 'theoretical'
                          ? 'projected'
                          : 'unverified'
                  }
                >
                  {card.confidence}
                </Badge>
              </Cluster>
            ) : null}
            <a
              href={resolveAppHref(card.overviewHref)}
              onClick={(e) => {
                handleSpaLinkClick(e, card.overviewHref);
              }}
              data-testid="layer-card-overview-link"
              className={styles.overviewLink}
            >
              {card.layerTitle}
            </a>
            <span className={styles.divider}>/</span>
            <span data-testid="layer-card-step" className={styles.step}>
              {card.stepIndex} of {card.totalItems}
            </span>
          </Cluster>
        </div>
        <div className={styles.headerActions}>
          <span className={styles.inspectMapAction}>
            <Button
              href={card.inspectMapHref}
              data-testid="layer-card-inspect-map"
              size="sm"
              variant="default"
            >
              Inspect on Map <Icon direction="right" size="sm" />
            </Button>
          </span>
          <Button
            href={card.closeHref}
            data-testid="layer-card-close"
            aria-label="Close layer card"
            size="sm"
            variant="subtle"
          >
            <CloseIcon />
          </Button>
        </div>
      </div>
    </header>
  );
};
