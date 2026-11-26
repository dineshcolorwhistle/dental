import type { ReactNode } from 'react';

export type StatusBadgeVariant =
  | 'neutral'
  | 'primary'
  | 'info'
  | 'success'
  | 'warning'
  | 'danger'
  | 'violet';

export interface StatusBadgeProps {
  label: ReactNode;
  variant?: StatusBadgeVariant;
  dot?: boolean;
  icon?: ReactNode;
  title?: string;
  className?: string;
}

/**
 * Pill status badge (22px height, 9999px radius, tinted border, optional 6px dot or icon).
 */
export function StatusBadge({
  label,
  variant = 'neutral',
  dot,
  icon,
  title,
  className = '',
}: StatusBadgeProps) {
  const showDot = dot ?? !icon;

  return (
    <span className={`ui-status-badge ui-status-badge--${variant} ${className}`} title={title}>
      {icon}
      {showDot && <span className="ui-status-badge__dot" aria-hidden="true" />}
      <span>{label}</span>
    </span>
  );
}
