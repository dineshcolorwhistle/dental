import type { ReactNode } from 'react';
import { Search, X, RotateCcw } from 'lucide-react';

export interface FilterBarProps {
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  searchId?: string;
  filters?: ReactNode;
  actions?: ReactNode;
  hasActiveFilters?: boolean;
  onReset?: () => void;
  resetLabel?: string;
  clearLabel?: string;
  bottomSlot?: ReactNode;
  className?: string;
}

/**
 * Horizontal Clinical Precision filter bar with search field, dropdown slots, reset action, and extra controls.
 */
export function FilterBar({
  searchValue = '',
  onSearchChange,
  searchPlaceholder = 'Search...',
  searchId,
  filters,
  actions,
  hasActiveFilters = false,
  onReset,
  resetLabel = 'Reset',
  clearLabel = 'Clear search',
  bottomSlot,
  className = '',
}: FilterBarProps) {
  return (
    <div className={`ui-filter-bar ${className}`}>
      <div className="ui-filter-bar__row">
        {onSearchChange && (
          <div className="ui-search-box">
            <Search size={15} className="ui-search-box__icon" />
            <input
              id={searchId}
              type="text"
              className="ui-search-box__input"
              placeholder={searchPlaceholder}
              value={searchValue}
              onChange={(e) => onSearchChange(e.target.value)}
            />
            {searchValue && (
              <button
                type="button"
                className="ui-search-box__clear"
                onClick={() => onSearchChange('')}
                title={clearLabel}
                aria-label={clearLabel}
              >
                <X size={14} />
              </button>
            )}
          </div>
        )}

        {filters && <div className="ui-filter-bar__filters">{filters}</div>}

        {(actions || (hasActiveFilters && onReset)) && (
          <div className="ui-filter-bar__actions">
            {hasActiveFilters && onReset && (
              <button type="button" className="ui-reset-btn" onClick={onReset}>
                <RotateCcw size={13} />
                <span>{resetLabel}</span>
              </button>
            )}
            {actions}
          </div>
        )}
      </div>

      {bottomSlot && <div className="ui-filter-bar__bottom">{bottomSlot}</div>}
    </div>
  );
}
