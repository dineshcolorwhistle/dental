import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

export interface BreadcrumbItem {
  label: string;
  to?: string;
}

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  badge?: ReactNode;
  icon?: ReactNode;
  breadcrumbs?: BreadcrumbItem[];
  actions?: ReactNode;
  bottomSlot?: ReactNode;
  className?: string;
}

/**
 * Standardized Clinical Precision page header card with optional breadcrumbs, badge, and actions slot.
 */
export function PageHeader({
  title,
  subtitle,
  badge,
  icon,
  breadcrumbs,
  actions,
  bottomSlot,
  className = '',
}: PageHeaderProps) {
  return (
    <header className={`ui-page-header ${className}`}>
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav className="ui-breadcrumbs" aria-label="Breadcrumb">
          {breadcrumbs.map((crumb, idx) => (
            <span key={`${crumb.label}-${idx}`} className="ui-breadcrumbs__item">
              {idx > 0 && <ChevronRight size={12} className="ui-breadcrumbs__sep" aria-hidden="true" />}
              {crumb.to && idx < breadcrumbs.length - 1 ? (
                <Link to={crumb.to} className="ui-breadcrumbs__link">
                  {crumb.label}
                </Link>
              ) : (
                <span className="ui-breadcrumbs__current">{crumb.label}</span>
              )}
            </span>
          ))}
        </nav>
      )}

      <div className="ui-page-header__row">
        <div className="ui-page-header__left">
          <div className="ui-page-header__title-row">
            {icon && <div className="ui-page-header__icon">{icon}</div>}
            <h1 className="ui-page-header__title">{title}</h1>
            {badge}
          </div>
          {subtitle && <p className="ui-page-header__subtitle">{subtitle}</p>}
        </div>

        {actions && <div className="ui-page-header__actions">{actions}</div>}
      </div>

      {bottomSlot && <div className="ui-page-header__bottom">{bottomSlot}</div>}
    </header>
  );
}
