import type { ReactNode } from 'react';

export interface TooltipProps {
  content: string;
  placement?: 'top' | 'bottom';
  wrap?: boolean;
  children: ReactNode;
  className?: string;
}

/**
 * Reusable Clinical Precision CSS tooltip wrapper supporting top/bottom placement with arrow indicator.
 */
export function Tooltip({
  content,
  placement = 'top',
  wrap = false,
  children,
  className = '',
}: TooltipProps) {
  const attrProps =
    placement === 'bottom'
      ? { 'data-tooltip-bottom': content }
      : { 'data-tooltip-top': content };

  return (
    <span
      {...attrProps}
      className={`ui-tooltip-trigger ${wrap ? 'tooltip-wrap' : ''} ${className}`}
    >
      {children}
    </span>
  );
}
