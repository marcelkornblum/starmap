import { memo, type AnchorHTMLAttributes, type HTMLAttributes, type ReactNode } from 'react';
import { resolveAppHref } from '../../../../utils/url';
import styles from './Badge.module.css';

export type BadgeStatus = 'nominal' | 'caution' | 'critical' | 'info' | 'neutral';
export type BadgeConfidence = 'confirmed' | 'candidate' | 'projected' | 'unverified';
export type BadgeCategory = 'star' | 'planet' | 'nebula' | 'constellation';

const CONFIDENCE_LABELS: Record<BadgeConfidence, string> = {
  confirmed: 'Confirmed',
  candidate: 'Candidate',
  projected: 'Projected',
  unverified: 'Unverified',
};

export interface BadgeProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'className' | 'style'> {
  status?: BadgeStatus;
  confidence?: BadgeConfidence;
  category?: BadgeCategory;
  href?: string;
  target?: string;
  rel?: string;
  children?: ReactNode;
}

export const Badge = memo(function Badge({
  status,
  confidence,
  category,
  href,
  target,
  rel,
  children,
  ...rest
}: BadgeProps) {
  const resolvedChildren = children ?? (confidence ? CONFIDENCE_LABELS[confidence] : undefined);

  if (href !== undefined) {
    return (
      <a
        href={resolveAppHref(href)}
        target={target}
        rel={rel}
        className={styles.badge}
        data-status={status}
        data-confidence={confidence}
        data-category={category}
        {...(rest as unknown as AnchorHTMLAttributes<HTMLAnchorElement>)}
      >
        {resolvedChildren}
      </a>
    );
  }

  return (
    <span
      className={styles.badge}
      data-status={status}
      data-confidence={confidence}
      data-category={category}
      {...rest}
    >
      {resolvedChildren}
    </span>
  );
});

Badge.displayName = 'Badge';
