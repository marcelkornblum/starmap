import type { ReactNode } from 'react';
import { useSpaLinkClick } from '../../../hooks/spaNavigation';
import type { ActiveLayerCardModel } from '../../../services/layerCardNavigation';
import { resolveAppHref } from '../../../utils/url';
import { Button, Icon } from '../../interface';
import styles from './LayerCardHeader.module.css';

export interface LayerCardHeaderProps {
  readonly card: ActiveLayerCardModel;
}

export const ExternalLinkIcon = (): ReactNode => (
  <Icon size="sm">
    <svg
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 2.5H2.5V9.5H9.5V7" />
      <path d="M7 2.5H9.5V5" />
      <path d="M5.5 6.5L9.5 2.5" />
    </svg>
  </Icon>
);

/**
 * Zone 1 top navigation header strip for `<LayerCard />`.
 * Renders an All Tours back link and Overview/Source actions in overview mode,
 * or a tour breadcrumb trail and step counter in item mode.
 */
export const LayerCardHeader = ({ card }: LayerCardHeaderProps): ReactNode => {
  const handleSpaLinkClick = useSpaLinkClick();

  if (card.mode === 'overview') {
    return (
      <header className={styles.header}>
        <div className={styles.headerRow}>
          <a
            href={resolveAppHref(card.closeHref)}
            onClick={(e) => {
              handleSpaLinkClick(e, card.closeHref);
            }}
            data-testid="layer-card-back-tours"
            className={styles.backLink}
          >
            <Icon direction="left" size="sm" />
            <span>All Tours</span>
          </a>
          <div className={styles.headerActions}>
            <span className={styles.contextLabel}>Overview</span>
            {card.source?.url ? (
              <span className={styles.desktopOnlyAction}>
                <Button
                  href={card.source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  variant="subtle"
                  size="sm"
                  data-testid="layer-card-source"
                >
                  Source
                  <ExternalLinkIcon />
                </Button>
              </span>
            ) : null}
          </div>
        </div>
      </header>
    );
  }

  return (
    <header className={styles.header}>
      <div className={styles.headerRow}>
        <nav aria-label="Tour navigation" className={styles.breadcrumbNav}>
          <a
            href={resolveAppHref(card.closeHref)}
            onClick={(e) => {
              handleSpaLinkClick(e, card.closeHref);
            }}
            data-testid="layer-card-back-tours"
            className={styles.breadcrumbRootLink}
          >
            All Tours
          </a>
          <span className={styles.breadcrumbDivider} aria-hidden="true">
            /
          </span>
          <a
            href={resolveAppHref(card.overviewHref)}
            onClick={(e) => {
              handleSpaLinkClick(e, card.overviewHref);
            }}
            data-testid="layer-card-overview-link"
            className={styles.overviewLink}
          >
            <span className={styles.mobileBackChevron}>
              <Icon direction="left" size="sm" />
            </span>
            <span className={styles.overviewLinkText}>{card.layerTitle}</span>
          </a>
        </nav>
        <span data-testid="layer-card-step" className={styles.step}>
          {card.stepIndex} of {card.totalItems}
        </span>
      </div>
    </header>
  );
};
