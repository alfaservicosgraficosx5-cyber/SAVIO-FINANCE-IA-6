import React from 'react';
import { ChevronDown } from 'lucide-react';
import { usePersistedCollapse } from '../../hooks/usePersistedCollapse';

export interface CollapsibleSectionProps {
  storageKey: string;
  title: string;
  mobileTitle?: string;
  subtitle?: string;
  icon?: React.ReactNode;
  summaryText?: React.ReactNode;
  defaultCollapsedOnMobile?: boolean;
  defaultCollapsed?: boolean;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  contentClassName?: string;
  variant?: 'card' | 'grouped' | 'plain';
}

export const CollapsibleSection: React.FC<CollapsibleSectionProps> = ({
  storageKey,
  title,
  mobileTitle,
  subtitle,
  icon,
  summaryText,
  defaultCollapsedOnMobile = false,
  defaultCollapsed = false,
  headerAction,
  children,
  className = '',
  contentClassName = '',
  variant = 'card',
}) => {
  const { isCollapsed, isExpanded, toggle } = usePersistedCollapse(storageKey, {
    defaultCollapsedOnMobile,
    defaultCollapsed,
  });

  const containerTone =
    variant === 'card'
      ? 'sf-card p-3.5 sm:p-5'
      : variant === 'grouped'
        ? 'sf-grouped-card'
        : '';

  const buttonPadding =
    variant === 'grouped'
      ? 'px-3.5 py-2.5 sm:px-5 sm:py-3.5'
      : variant === 'plain'
        ? 'py-2'
        : 'p-0';

  const bodyPadding =
    variant === 'grouped'
      ? isExpanded
        ? 'border-t border-[#F1F5F9] dark:border-white/10'
        : ''
      : isExpanded
        ? 'pt-3 sm:pt-4'
        : '';

  return (
    <section className={`min-w-0 ${containerTone} ${className}`}>
      <div className={`flex items-center justify-between gap-2 ${variant === 'grouped' ? 'px-3.5 py-2.5 sm:px-5 sm:py-3.5' : ''}`}>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={isExpanded}
          className={`flex-1 min-w-0 min-h-[44px] flex items-center justify-between gap-2 text-left cursor-pointer rounded-lg transition-colors hover:bg-slate-50/70 dark:hover:bg-white/[0.03] px-1 -mx-1 ${
            variant === 'grouped' ? buttonPadding.replace(/px-\S+\s*/g, '').replace(/py-\S+\s*/g, '') : ''
          }`}
        >
          <div className="min-w-0 flex items-center gap-2 sm:gap-2.5 flex-1">
            {icon && <span className="shrink-0 text-[#059669] dark:text-[#10B981]">{icon}</span>}
            <div className="min-w-0 flex-1">
              <h3 className="font-display text-sm sm:text-base font-bold text-[#0F172A] dark:text-white truncate">
                {mobileTitle ? (
                  <>
                    <span className="hidden sm:inline">{title}</span>
                    <span className="sm:hidden">{mobileTitle}</span>
                  </>
                ) : (
                  title
                )}
              </h3>
              {subtitle && (
                <p className="text-[11px] sm:text-xs text-[#64748B] dark:text-slate-300 truncate hidden sm:block">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {summaryText && (
              <span className="text-xs font-semibold text-[#64748B] dark:text-slate-300 font-money truncate max-w-[140px] sm:max-w-none">
                {summaryText}
              </span>
            )}
            <span
              className="w-7 h-7 rounded-lg bg-[#F1F5F9] dark:bg-white/10 text-[#475569] dark:text-slate-300 grid place-items-center shrink-0"
              aria-hidden="true"
            >
              <ChevronDown
                size={15}
                strokeWidth={2}
                className={`transition-transform duration-150 ${isCollapsed ? '' : 'rotate-180'}`}
              />
            </span>
          </div>
        </button>

        {headerAction && (
          <div className="shrink-0 flex items-center gap-1.5">{headerAction}</div>
        )}
      </div>

      {isExpanded && (
        <div className={`${bodyPadding} ${contentClassName}`}>{children}</div>
      )}
    </section>
  );
};
