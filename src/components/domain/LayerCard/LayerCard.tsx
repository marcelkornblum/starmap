import React, { type ReactNode } from 'react';
import type { ActiveLayerCardModel } from '../../../services/layerCardNavigation';
import { Button, CelestialTitle, Heading, Icon } from '../../interface';
import { LayerCardFooter } from './LayerCardFooter';
import { LayerCardHeader } from './LayerCardHeader';
import styles from './LayerCard.module.css';

export interface LayerCardProps {
  readonly card: ActiveLayerCardModel | null;
}

/**
 * Domain Component (<LayerCard />):
 * Non-modal bottom shelf HUD displaying layer tour context in Overview and Item modes
 * with coplanar previous/next paddles, step progress bar, and responsive mobile controls.
 */
export const LayerCard = React.memo(function LayerCard({
  card,
}: LayerCardProps): ReactNode {
  if (!card) {
    return null;
  }

  const isOverview = card.mode === 'overview';
  const prevAriaLabel = card.prevSubtitle
    ? `${card.prevLabel}: ${card.prevSubtitle}`
    : card.prevLabel;
  const nextAriaLabel = card.nextSubtitle
    ? `${card.nextLabel}: ${card.nextSubtitle}`
    : card.nextLabel;

  return (
    <aside
      data-testid="layer-card"
      data-layer-id={card.layerId}
      data-card-mode={card.mode}
      data-layer-kind={card.kind}
      className={styles.root}
      aria-label={
        isOverview
          ? `${card.title} Overview`
          : `${card.itemTitle} (${card.layerTitle})`
      }
    >
      <div className={styles.prevRegion}>
        <Button
          href={card.prevHref}
          data-testid="layer-card-prev"
          size="md"
          variant="default"
          aria-label={prevAriaLabel}
        >
          <Icon direction="left" size="md" />
          <span className={styles.paddleCopy}>
            <span className={styles.paddleLabel}>{card.prevLabel}</span>
            {card.prevSubtitle ? (
              <span className={styles.paddleSubtitle}>{card.prevSubtitle}</span>
            ) : null}
          </span>
        </Button>
      </div>

      <div className={styles.bodyRegion}>
        <div className={styles.bodyInner}>
          <LayerCardHeader card={card} />
          <div className={styles.titleRow}>
            <Heading as="h3" size="lead" data-testid="layer-card-title">
              {isOverview ? (
                card.title
              ) : (
                <CelestialTitle
                  type="stellar-system"
                  title={card.itemTitle}
                  size="sm"
                  showTooltip={false}
                />
              )}
            </Heading>
            {card.subtitle ? (
              <p data-testid="layer-card-subtitle" className={styles.subtitle}>
                {card.subtitle}
              </p>
            ) : null}
          </div>
          <p
            data-testid={isOverview ? 'layer-card-description' : 'layer-card-text'}
            className={styles.proseSlot}
          >
            {isOverview ? card.description : card.text}
          </p>
          <LayerCardFooter steps={card.steps} />
        </div>
      </div>

      <div className={styles.nextRegion}>
        <Button
          href={isOverview ? card.startHref : card.nextHref}
          data-testid={isOverview ? 'layer-card-start' : 'layer-card-next'}
          size="md"
          variant="primary"
          aria-label={nextAriaLabel}
        >
          <span className={styles.nextCopy}>
            <span className={styles.paddleLabel}>{card.nextLabel}</span>
            {card.nextSubtitle ? (
              <span className={styles.paddleSubtitle}>{card.nextSubtitle}</span>
            ) : null}
          </span>
          <Icon direction="right" size="md" />
        </Button>
      </div>
    </aside>
  );
});

LayerCard.displayName = 'LayerCard';
