import type { ReactNode } from 'react';

export interface CardProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  headerActions?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Clinical Precision surface container card with Level 1 elevation and optional header/footer slots.
 */
export function Card({
  title,
  subtitle,
  icon,
  headerActions,
  children,
  footer,
  padding = 'md',
  className = '',
}: CardProps) {
  const hasHeader = title !== undefined || subtitle !== undefined || icon !== undefined || headerActions !== undefined;

  return (
    <section className={`ui-card ui-card--pad-${padding} ${className}`}>
      {hasHeader && (
        <div className="ui-card__header">
          <div className="ui-card__title-wrap">
            {icon && <div className="ui-card__icon">{icon}</div>}
            <div>
              {title && <h2 className="ui-card__title">{title}</h2>}
              {subtitle && <p className="ui-card__subtitle">{subtitle}</p>}
            </div>
          </div>
          {headerActions && <div className="ui-card__actions">{headerActions}</div>}
        </div>
      )}

      <div className="ui-card__body">{children}</div>

      {footer && <div className="ui-card__footer">{footer}</div>}
    </section>
  );
}
