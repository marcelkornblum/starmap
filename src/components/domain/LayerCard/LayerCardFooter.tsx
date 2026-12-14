import type { ReactNode } from 'react';
import { useSpaLinkClick } from '../../../hooks/spaNavigation';
import type { LayerCardStepLink } from '../../../services/layerCardNavigation';
import { resolveAppHref } from '../../../utils/url';
import { Cluster } from '../../interface';
import styles from './LayerCardFooter.module.css';

export interface LayerCardFooterProps {
  readonly steps: readonly LayerCardStepLink[];
}

export const LayerCardFooter = ({ steps }: LayerCardFooterProps): ReactNode => {
  const handleSpaLinkClick = useSpaLinkClick();

  if (steps.length === 0) {
    return null;
  }

  return (
    <nav className={styles.stepsNav} aria-label="Tour steps">
      <Cluster as="ol" gap="fib-1">
        {steps.map((step) => (
          <li key={`${step.index}-${step.itemSlug}`} className={styles.stepItem}>
            <a
              href={resolveAppHref(step.href)}
              data-testid={`layer-card-step-link-${step.index}`}
              data-active={step.isActive ? 'true' : undefined}
              aria-label={`Step ${step.index}: ${step.title}`}
              aria-current={step.isActive ? 'step' : undefined}
              className={styles.stepSegment}
              onClick={(e) => {
                handleSpaLinkClick(e, step.href);
              }}
            />
          </li>
        ))}
      </Cluster>
    </nav>
  );
};
