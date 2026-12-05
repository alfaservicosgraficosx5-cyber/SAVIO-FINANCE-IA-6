import React from 'react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  Legend,
} from 'recharts';
import { MonthlySimulationSummary } from '../../types-sub/investment';
import { formatPercentBR } from '../../utils/investmentFormatters';
import { usePrivacy } from '../../contexts/PrivacyContext';
import { formatarValor } from '../../utils/formatters';
import { Asset } from '../../types';
import { CollapsibleSection } from '../ui/CollapsibleSection';

interface InvestmentSummaryProps {
  summary: MonthlySimulationSummary;
  assets: Asset[];
  isProjection: boolean;
  cdiPercentage: number;
  productLabel: string;
  theme: 'light' | 'dark';
  onGoToSimulator: () => void;
  onGoToComparator: () => void;
}

export const InvestmentSummary: React.FC<InvestmentSummaryProps> = ({
  summary,
  assets,
  isProjection,
  cdiPercentage,
  productLabel,
  theme,
  onGoToSimulator,
  onGoToComparator,
}) => {
  const { hideValues } = usePrivacy();
  const realAssetsTotal = assets.reduce((acc, a) => acc + (a.currentValue || 0), 0);

  const isDark = theme === 'dark';

  const compositionData = [
    { name: 'Capital inicial', value: Math.max(0, summary.initialAmount), color: isDark ? 'var(--color-info, #60A5FA)' : 'var(--sf-primary, #061E3E)' },
    { name: 'Aportes', value: Math.max(0, summary.totalContributions), color: 'var(--color-purple, #A78BFA)' },
    { name: 'Rendimento líquido', value: Math.max(0, summary.netProfit), color: 'var(--color-success, #10B981)' },
    ...(summary.tax.totalTax > 0
      ? [{ name: 'Impostos estimados', value: summary.tax.totalTax, color: 'var(--color-warning, #FBBF24)' }]
      : []),
  ].filter((item) => item.value > 0);

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Separation notice */}
      <div className="rounded-xl border border-[var(--border-default)] bg-[var(--background-elevated)] px-3.5 py-2.5 sm:px-4 sm:py-3 text-[11px] sm:text-xs text-[var(--text-secondary)] flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2">
        <span>
          <strong>Separação patrimonial:</strong> Simulações não alteram patrimônio real (
          <span className="font-money font-semibold">{formatarValor(realAssetsTotal, hideValues)}</span>).
        </span>
        <span className="text-[11px] font-semibold text-[var(--text-muted)] shrink-0">
          {isProjection ? 'Projeção' : 'Base BCB'} · {productLabel} ({formatPercentBR(cdiPercentage, 1)} CDI)
        </span>
      </div>

      {/* Primary KPI grid (Compact 2-col on mobile) */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-4">
        <div className="sf-card p-3 sm:p-4">
          <span className="text-[11px] sm:text-xs text-[#64748B] dark:text-slate-400 block truncate">
            Capital inicial
          </span>
          <div className="font-money text-base sm:text-xl font-bold text-[#0F172A] dark:text-white mt-0.5 sm:mt-1 truncate">
            {formatarValor(summary.initialAmount, hideValues)}
          </div>
          <span className="font-money text-[10px] sm:text-[11px] text-[#64748B] dark:text-slate-400 mt-1 block truncate">
            Aportes: {formatarValor(summary.totalContributions, hideValues)}
          </span>
        </div>

        <div className="sf-card p-3 sm:p-4">
          <span className="text-[11px] sm:text-xs text-[#64748B] dark:text-slate-400 block truncate">
            Saldo bruto
          </span>
          <div className="font-money text-base sm:text-xl font-bold text-blue-700 dark:text-blue-400 mt-0.5 sm:mt-1 truncate">
            {formatarValor(summary.grossValue, hideValues)}
          </div>
          <span className="font-money text-[10px] sm:text-[11px] text-[#64748B] dark:text-slate-400 mt-1 block truncate">
            Bruto: {hideValues ? formatarValor(summary.grossProfit, true) : `+${formatarValor(summary.grossProfit, false)}`}
          </span>
        </div>

        <div className="sf-card p-3 sm:p-4">
          <span className="text-[11px] sm:text-xs text-[#64748B] dark:text-slate-400 block truncate">
            Imposto est.
          </span>
          <div className="font-money text-base sm:text-xl font-bold text-amber-700 dark:text-amber-400 mt-0.5 sm:mt-1 truncate">
            {formatarValor(summary.tax.totalTax, hideValues)}
          </div>
          <span className="text-[10px] sm:text-[11px] text-[#64748B] dark:text-slate-400 mt-1 block truncate">
            {summary.tax.taxExempt
              ? 'Isento IR/IOF'
              : `IR ${(summary.tax.irRate * 100).toFixed(1).replace('.', ',')}%${
                  summary.tax.iofAmount > 0 ? ` + IOF ${(summary.tax.iofRate * 100).toFixed(0)}%` : ''
                }`}
          </span>
        </div>

        <div className="sf-card p-3 sm:p-4">
          <span className="text-[11px] sm:text-xs text-[#64748B] dark:text-slate-400 block truncate">
            Saldo líquido
          </span>
          <div className="font-money text-base sm:text-xl font-extrabold text-[#059669] dark:text-[#10B981] mt-0.5 sm:mt-1 truncate">
            {formatarValor(summary.netValue, hideValues)}
          </div>
          <span className="font-money text-[10px] sm:text-[11px] text-[#059669]/85 dark:text-[#10B981]/85 mt-1 block truncate">
            {hideValues ? formatarValor(summary.netProfit, true) : `+${formatarValor(summary.netProfit, false)}`} · {formatPercentBR(summary.cumulativeYieldPct)}
          </span>
        </div>
      </div>

      {/* Capital composition & comparison quick bridge */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
        <CollapsibleSection
          storageKey="inv_summary_composition"
          title="Composição do Capital Acumulado"
          mobileTitle="Composição"
          summaryText={formatarValor(summary.investedValue, hideValues)}
          defaultCollapsedOnMobile
        >
          {compositionData.length === 0 ? (
            <div className="h-[200px] sm:h-[240px] flex items-center justify-center text-xs text-slate-400">
              Informe valores positivos para visualizar a composição.
            </div>
          ) : (
            <div className="h-[200px] sm:h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={compositionData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={76}
                    paddingAngle={2}
                  >
                    {compositionData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--background-elevated, #17245F)',
                      borderColor: 'var(--border-highlight, #46558F)',
                      borderRadius: '0.75rem',
                      color: 'var(--text-primary, #FFFFFF)',
                      fontSize: '12px',
                    }}
                    formatter={(val: unknown) => formatarValor(Number(val) || 0, hideValues)}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px', color: 'var(--text-secondary)' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </CollapsibleSection>

        <CollapsibleSection
          storageKey="inv_summary_vs_cdi"
          title="Resumo Comparativo vs CDI 100%"
          mobileTitle="Comparativo CDI"
          summaryText={formatPercentBR(cdiPercentage, 1)}
          defaultCollapsedOnMobile={false}
        >
          <div className="flex flex-col justify-between space-y-3 sm:space-y-4">
            <div className="space-y-2.5">
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                <div className="py-2 flex items-center justify-between gap-2">
                  <span className="text-[#64748B] dark:text-slate-400">Saldo bruto CDI 100%</span>
                  <span className="font-money font-bold text-[#0F172A] dark:text-slate-100">
                    {formatarValor(summary.cdi100GrossValue, hideValues)}
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <span className="text-[#64748B] dark:text-slate-400">
                    Saldo bruto {formatPercentBR(cdiPercentage, 1)} CDI
                  </span>
                  <span className="font-money font-bold text-[#059669] dark:text-[#10B981]">
                    {formatarValor(summary.grossValue, hideValues)}
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <span className="text-[#64748B] dark:text-slate-400">Diferença vs CDI 100%</span>
                  <span
                    className={`font-money font-extrabold ${
                      summary.differenceVsCdiGross >= 0
                        ? 'text-[#059669] dark:text-[#10B981]'
                        : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {hideValues
                      ? formatarValor(summary.differenceVsCdiGross, true)
                      : `${summary.differenceVsCdiGross >= 0 ? '+' : ''}${formatarValor(summary.differenceVsCdiGross, false)}`}
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <span className="text-[#64748B] dark:text-slate-400">Rendimento líquido est.</span>
                  <span className="font-money font-bold text-[#0F172A] dark:text-white">
                    {hideValues
                      ? formatarValor(summary.netProfit, true)
                      : `+${formatarValor(summary.netProfit, false)}`}
                  </span>
                </div>
              </div>

              <p className="text-[11px] text-[#64748B] dark:text-slate-400 leading-relaxed">
                {summary.tax.note}
              </p>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={onGoToComparator}
                className="flex-1 min-h-11 px-3 sm:px-4 rounded-xl border border-[#E2E8F0] dark:border-slate-700 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 text-xs font-bold text-[#0F172A] dark:text-slate-200 cursor-pointer whitespace-nowrap transition-colors"
              >
                Comparador Real
              </button>
              <button
                type="button"
                onClick={onGoToSimulator}
                className="flex-1 min-h-11 px-3 sm:px-4 rounded-xl bg-[#061E3E] hover:bg-[#0F172A] dark:bg-[#059669] dark:hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap transition-colors"
              >
                Simulador
              </button>
            </div>
          </div>
        </CollapsibleSection>
      </div>
    </div>
  );
};
