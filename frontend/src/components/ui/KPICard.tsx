import type { ReactNode } from 'react';

export type KPICardTone = 'blue' | 'emerald' | 'rose' | 'amber' | 'violet' | 'indigo';

export interface KPICardProps {
  label: string;
  value: ReactNode;
  icon?: ReactNode;
  tone?: KPICardTone;
  trendChip?: ReactNode;
  sparkline?: ReactNode;
  footerLeft?: ReactNode;
  footerRight?: ReactNode;
  valueTone?: 'default' | 'danger' | 'amber' | 'emerald';
  onClick?: () => void;
  className?: string;
}

/**
 * Clinical Precision Level 1 KPI summary card with gradient overlay, icon pill, sparkline, and footer row.
 */
export function KPICard({
  label,
  value,
  icon,
  tone = 'blue',
  trendChip,
  sparkline,
  footerLeft,
  footerRight,
  valueTone = 'default',
  onClick,
  className = '',
}: KPICardProps) {
  const hasFooter = footerLeft !== undefined || footerRight !== undefined || sparkline !== undefined;

  return (
    <div
      className={`ui-kpi-card ${onClick ? 'ui-kpi-card--clickable' : ''} ${className}`}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
    >
      <div className="ui-kpi-card__top">
        <span className="ui-kpi-card__label">{label}</span>
        {icon && <div className={`ui-kpi-card__icon ui-kpi-card__icon--${tone}`}>{icon}</div>}
      </div>

      <div className="ui-kpi-card__mid">
        <span className={`ui-kpi-card__value ui-kpi-card__value--${valueTone}`}>{value}</span>
        {trendChip}
      </div>

      {hasFooter && (
        <div className="ui-kpi-card__footer">
          <div className="ui-kpi-card__footer-left">{footerLeft}</div>
          <div className="ui-kpi-card__footer-right">
            {sparkline}
            {footerRight}
          </div>
        </div>
      )}
    </div>
  );
}
