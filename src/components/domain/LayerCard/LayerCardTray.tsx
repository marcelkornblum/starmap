/* ui-audit-disable-next-line missing-component-quad -- Sub-component of LayerCard quad; styled via LayerCardTray.module.css and tested via LayerCard.test.tsx */
import type { ReactNode } from 'react';
import type { ActiveLayerCardModel } from '../../../services/layerCardNavigation';
import { Button, Icon } from '../../interface';
import { ExternalLinkIcon } from './LayerCardHeader';
import styles from './LayerCardTray.module.css';

export interface LayerCardTrayProps {
  readonly card: ActiveLayerCardModel;
  readonly trayId: string;
  readonly isTrayOpen: boolean;
}

/**
 * Zone 4 mobile pull-up secondary tray containing leave-the-tour actions
 * (`All Tours`, `Inspect on Map`, and `Source`). Hidden on desktop (`>= 768px`).
 */
export const LayerCardTray = ({
  card,
  trayId,
  isTrayOpen,
}: LayerCardTrayProps): ReactNode => (
  <div
    id={trayId}
    data-testid="layer-card-tray"
    data-tray-open={isTrayOpen ? 'true' : 'false'}
    aria-hidden={!isTrayOpen}
    inert={!isTrayOpen || undefined}
    className={styles.trayRegion}
  >
    <div className={styles.trayInner}>
      <div className={styles.trayContent}>
        <Button
          href={card.closeHref}
          data-testid="layer-card-tray-all-tours"
          size="md"
          variant="default"
        >
          <Icon direction="left" size="sm" />
          All Tours
        </Button>
        {card.mode === 'item' ? (
          <Button
            href={card.inspectMapHref}
            data-testid="layer-card-inspect-map"
            size="md"
            variant="default"
          >
            Inspect on Map
            <Icon direction="right" size="sm" />
          </Button>
        ) : card.source?.url ? (
          <Button
            href={card.source.url}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="layer-card-tray-source"
            size="md"
            variant="default"
          >
            Source
            <ExternalLinkIcon />
          </Button>
        ) : null}
      </div>
    </div>
  </div>
);
