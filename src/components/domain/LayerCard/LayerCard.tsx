import React, { type ReactNode } from 'react';
import type { ActiveLayerCardModel } from '../../../services/layerCardNavigation';
import { Button, CelestialTitle, Heading, Icon } from '../../interface';
import { LayerCardFooter } from './LayerCardFooter';
import { LayerCardHeader } from './LayerCardHeader';
import { LayerCardTray } from './LayerCardTray';
import { useLayerCardTray } from './useLayerCardTray';
import styles from './LayerCard.module.css';

export interface LayerCardProps {
  readonly card: ActiveLayerCardModel | null;
}

interface LayerCardSurfaceProps {
  readonly card: ActiveLayerCardModel;
}

const LayerCardSurface = ({ card }: LayerCardSurfaceProps): ReactNode => {
  const {
    isTrayOpen,
    trayId,
    handlePointerDown,
    handleClickCapture,
    handleHandleClick,
    handleHandleKeyDown,
  } = useLayerCardTray();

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
      data-tray-open={isTrayOpen ? 'true' : 'false'}
      className={styles.root}
      aria-label={
        isOverview
          ? `${card.title} Overview`
          : `${card.itemTitle} (${card.layerTitle})`
      }
      onPointerDown={handlePointerDown}
      onClickCapture={handleClickCapture}
    >
      <div
        data-testid="layer-card-tray-handle"
        role="button"
        tabIndex={0}
        aria-expanded={isTrayOpen}
        aria-controls={trayId}
        aria-label={isTrayOpen ? 'Hide tour actions' : 'Show tour actions'}
        className={styles.trayHandleBar}
        onClick={handleHandleClick}
        onKeyDown={handleHandleKeyDown}
      >
        <span className={styles.trayHandlePill} />
      </div>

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
          <div className={styles.subjectSection}>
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

      <LayerCardTray card={card} trayId={trayId} isTrayOpen={isTrayOpen} />
    </aside>
  );
};

/**
 * Domain Component (<LayerCard />):
 * Non-modal bottom shelf HUD displaying layer tour context in Overview and Item modes
 * with Zone 1 navigation header, Zone 2/3 subject & step progress, coplanar previous/next
 * paddles, and Zone 4 mobile pull-up secondary action tray.
 */
export const LayerCard = React.memo(function LayerCard({
  card,
}: LayerCardProps): ReactNode {
  if (!card) {
    return null;
  }

  const surfaceKey = `${card.layerId}:${card.mode}:${
    card.mode === 'item' ? card.itemSlug : 'overview'
  }`;

  return <LayerCardSurface key={surfaceKey} card={card} />;
});

LayerCard.displayName = 'LayerCard';
