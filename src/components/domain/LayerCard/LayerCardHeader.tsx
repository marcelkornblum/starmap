import type { ReactNode } from 'react';
import { useSpaLinkClick } from '../../../hooks/spaNavigation';
import type { ActiveLayerCardModel } from '../../../services/layerCardNavigation';
import { resolveAppHref } from '../../../utils/url';
import { Button, CelestialTitle, Heading, Icon } from '../../interface';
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
 * Zone 1 unified top header for `<LayerCard />`.
 * Renders the de-emphasised parent/back eyebrow navigation (with desktop-only Source link
 * in overview mode) above the focal title and optional subtitle.
 */
export const LayerCardHeader = ({ card }: LayerCardHeaderProps): ReactNode => {
  const handleSpaLinkClick = useSpaLinkClick();
  const isOverview = card.mode === 'overview';

  return (
    <header className={styles.header}>
      <div className={styles.headerRow}>
        {isOverview ? (
          <>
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
          </>
        ) : (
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
        )}
      </div>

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
    </header>
  );
};
