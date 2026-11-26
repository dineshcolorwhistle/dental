import { Loader2 } from 'lucide-react';

export interface LoadingStateProps {
  variant?: 'spinner' | 'skeleton';
  label?: string;
  rows?: number;
  height?: string | number;
  className?: string;
}

/**
 * Clinical Precision loading indicator supporting centered spinner or shimmer skeleton rows.
 */
export function LoadingState({
  variant = 'spinner',
  label,
  rows = 4,
  height,
  className = '',
}: LoadingStateProps) {
  if (variant === 'skeleton') {
    return (
      <div className={`ui-loading-skeleton ${className}`}>
        {[...Array(rows)].map((_, idx) => (
          <div
            key={idx}
            className="shimmer ui-loading-skeleton__row"
            style={height ? { height } : undefined}
          />
        ))}
        {label && <span className="ui-loading-state__label">{label}</span>}
      </div>
    );
  }

  return (
    <div
      className={`ui-loading-state ${className}`}
      style={height ? { minHeight: height } : undefined}
    >
      <Loader2 size={28} className="spinner ui-loading-state__spinner" />
      {label && <span className="ui-loading-state__label">{label}</span>}
    </div>
  );
}
