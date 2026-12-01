import React from 'react';
import type { ActiveLayerCardModel } from '../../../services/layerCardNavigation';
import {
  Badge,
  Button,
  CelestialTitle,
  Cluster,
  ConfidencePip,
  Heading,
  Icon,
  Quantity,
} from '../../interface';
import styles from './LayerCard.module.css';

export interface LayerCardProps {
  readonly card: ActiveLayerCardModel | null;
}

/**
 * Domain Component (<LayerCard />):
 * Non-modal HUD overlay displaying layer context in two modes:
 * 1. Overview Mode: Layer title, kind badge, description, item count, source link, and "Explore Layer" action.
 * 2. Item Mode: Active layer item details, step counter (X of Y), item title, prose text, observational confidence,
 *    thematic tags with filtered neighbourhood links, and step-by-step previous/next navigation with wrapping.
 */
const CloseIcon: React.FC = () => (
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

export const LayerCard: React.FC<LayerCardProps> = React.memo(({ card }) => {
  if (!card) {
    return null;
  }

  if (card.mode === 'overview') {
    return (
      <aside
        data-testid="layer-card"
        data-layer-id={card.layerId}
        data-card-mode={card.mode}
        data-layer-kind={card.kind}
        className={styles.root}
        aria-label={`${card.title} Overview`}
      >
        <header className={styles.header}>
          <Cluster justify="between" align="center">
            <Badge
              status={card.kind === 'scientific-overlay' ? 'info' : 'neutral'}
              data-testid="layer-card-kind"
            >
              {card.kindLabel}
            </Badge>
            <Button
              href={card.closeHref}
              data-testid="layer-card-close"
              aria-label="Close layer card"
              size="sm"
              variant="subtle"
            >
              <CloseIcon />
            </Button>
          </Cluster>
        </header>

        <Heading as="h3" data-testid="layer-card-title">
          {card.title}
        </Heading>
        {card.subtitle ? (
          <p data-testid="layer-card-subtitle" className={styles.subtitle}>
            {card.subtitle}
          </p>
        ) : null}

        <p data-testid="layer-card-description" className={styles.description}>
          {card.description}
        </p>

        <Cluster justify="between" align="center">
          <Quantity
            data-testid="layer-card-count"
            value={card.itemCount}
            unit={card.itemCount === 1 ? 'entry' : 'entries'}
          />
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
        </Cluster>

        <footer className={styles.footer}>
          <Button
            href={card.startHref}
            data-testid="layer-card-start"
            size="sm"
            variant="primary"
          >
            {card.firstItemTitle
              ? `Explore: ${card.firstItemTitle} `
              : 'Explore Layer '}
            <Icon direction="right" size="sm" />
          </Button>
        </footer>
      </aside>
    );
  }

  return (
    <aside
      data-testid="layer-card"
      data-layer-id={card.layerId}
      data-card-mode={card.mode}
      data-layer-kind={card.kind}
      className={styles.root}
      aria-label={`${card.itemTitle} (${card.layerTitle})`}
    >
      <header className={styles.header}>
        <Cluster justify="between" align="center">
          <Cluster gap="tight" align="center">
            <a
              href={card.overviewHref}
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
          <Button
            href={card.closeHref}
            data-testid="layer-card-close"
            aria-label="Close layer card"
            size="sm"
            variant="subtle"
          >
            <CloseIcon />
          </Button>
        </Cluster>
      </header>

      <Heading as="h3" data-testid="layer-card-title">
        <CelestialTitle
          type="stellar-system"
          title={card.itemTitle}
          size="sm"
          showTooltip={false}
        />
      </Heading>
      {card.subtitle ? (
        <p data-testid="layer-card-subtitle" className={styles.subtitle}>
          {card.subtitle}
        </p>
      ) : null}

      <p data-testid="layer-card-text" className={styles.text}>
        {card.text}
      </p>

      {card.confidence ? (
        <div className={styles.confidenceRow}>
          <Cluster gap="dense" align="center" data-testid="layer-card-confidence">
            <ConfidencePip confidence={card.confidence} size="sm" />
            <Badge
              confidence={
                card.confidence === 'confirmed'
                  ? 'confirmed'
                  : card.confidence === 'candidate'
                    ? 'candidate'
                    : 'projected'
              }
            >
              {card.confidence}
            </Badge>
          </Cluster>
        </div>
      ) : null}

      <footer className={styles.footer}>
        <Cluster justify="between" align="center">
          <Button
            href={card.prevHref}
            data-testid="layer-card-prev"
            size="sm"
            variant="default"
          >
            <Icon direction="left" size="sm" />
            {` ${card.prevLabel}`}
          </Button>
          <Button
            href={card.nextHref}
            data-testid="layer-card-next"
            size="sm"
            variant="default"
          >
            {`${card.nextLabel} `}
            <Icon direction="right" size="sm" />
          </Button>
        </Cluster>
      </footer>
    </aside>
  );
});
