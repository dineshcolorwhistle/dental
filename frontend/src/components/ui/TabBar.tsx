import type { ReactNode } from 'react';

export interface TabBarItem {
  id: string;
  label: ReactNode;
  icon?: ReactNode;
  count?: number | string;
  countTone?: 'neutral' | 'blue' | 'rose' | 'violet' | 'emerald';
}

export interface TabBarProps {
  tabs: TabBarItem[];
  activeTab: string;
  onChange: (id: string) => void;
  className?: string;
}

/**
 * Segmented Clinical Precision pill tab track (`var(--bg-muted)` track with elevated active pill).
 */
export function TabBar({ tabs, activeTab, onChange, className = '' }: TabBarProps) {
  return (
    <div className={`ui-tabs-track ${className}`} role="tablist">
      {tabs.map((tab) => {
        const isActive = tab.id === activeTab;
        const countTone = tab.countTone || 'neutral';
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab.id)}
            className={`ui-tab-btn ${isActive ? 'ui-tab-btn--active' : ''}`}
          >
            {tab.icon}
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span className={`ui-tab-count ui-tab-count--${countTone}`}>{tab.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
