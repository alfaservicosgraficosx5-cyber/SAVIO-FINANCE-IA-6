import React from 'react';
import { ChevronRight } from 'lucide-react';
import { usePrivacy } from '../../contexts/PrivacyContext';
import { formatarValor } from '../../utils/formatters';

interface FinanceSummaryCardProps {
  title: string;
  value: number;
  subtitle?: string;
  tone?: 'neutral' | 'income' | 'expense' | 'amber' | 'navy';
  icon?: React.ReactNode;
  onClick?: () => void;
  footerRight?: React.ReactNode;
  ariaLabel?: string;
  hintText?: string;
  active?: boolean;
}

export const FinanceSummaryCard: React.FC<FinanceSummaryCardProps> = ({
  title,
  value,
  subtitle,
  tone = 'neutral',
  icon,
  onClick,
  footerRight,
  ariaLabel,
  hintText,
  active = false,
}) => {
  const { hideValues } = usePrivacy();

  const valueColorClass =
    tone === 'income'
      ? 'text-[#059669] dark:text-[#10B981]'
      : tone === 'expense'
        ? 'text-[#DC3545] dark:text-red-400'
        : tone === 'amber'
          ? 'text-amber-600 dark:text-amber-300'
          : 'text-[#0F172A] dark:text-white';

  const badgeClass =
    tone === 'income'
      ? 'sf-icon-badge'
      : tone === 'expense'
        ? 'sf-icon-badge-danger'
        : tone === 'amber'
          ? 'sf-icon-badge-amber'
          : 'sf-icon-badge-navy';

  const content = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="font-sans text-xs font-medium text-[#64748B] dark:text-slate-300 truncate group-hover:text-[#0F172A] dark:group-hover:text-white transition-colors">
          {title}
        </span>
        {icon && (
          <span
            aria-hidden="true"
            className={`${badgeClass} shrink-0 pointer-events-none transition-transform duration-150 group-hover:scale-105`}
          >
            {icon}
          </span>
        )}
      </div>
      <div className={`font-money text-lg sm:text-2xl font-extrabold mt-1 ${valueColorClass}`}>
        {formatarValor(value, hideValues)}
      </div>
      {(subtitle || footerRight || onClick) && (
        <div className="flex items-center justify-between gap-2 mt-1.5 text-[11px] text-[#64748B] dark:text-slate-300">
          <span className="truncate">{subtitle}</span>
          {footerRight ||
            (onClick && (
              <span className="inline-flex items-center gap-0.5 font-semibold text-[#059669] dark:text-[#10B981] shrink-0">
                {hintText && <span className="hidden sm:inline">{hintText}</span>}
                <ChevronRight
                  size={13}
                  strokeWidth={2}
                  className="shrink-0 transition-transform duration-150 group-hover:translate-x-0.5"
                />
              </span>
            ))}
        </div>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel || `Abrir detalhamento de ${title}`}
        className={`sf-card-interactive group text-left p-4 sm:p-5 flex flex-col justify-between cursor-pointer w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#059669] ${
          active ? 'ring-2 ring-[#059669] border-[#059669]' : ''
        }`}
      >
        {content}
      </button>
    );
  }

  return (
    <div className="sf-card p-4 sm:p-5 flex flex-col justify-between">
      {content}
    </div>
  );
};
