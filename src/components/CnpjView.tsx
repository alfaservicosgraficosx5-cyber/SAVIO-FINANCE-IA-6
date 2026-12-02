import React, { useMemo, useState, useDeferredValue, useRef } from 'react';
import { Account, Transaction, Boleto, OPERATION_TYPE_LABELS, LedgerDrilldownFilter } from '../types';
import {
  filterTransactionsByPeriod,
  calculatePeriodMetricsCents,
  getTransactionAmountCents,
  toCents,
  fromCents,
  formatCurrencyBRL,
} from '../utils/financeCalculations';
import { useIsDesktop } from '../hooks/useMediaQuery';
import { computeWindowedRange } from './VirtualList';
import { CollapsibleSection } from './ui/CollapsibleSection';
import { Plus, Pencil, Trash2, Search, RotateCcw, X, Eye, ChevronDown, SlidersHorizontal, Receipt, TrendingUp } from 'lucide-react';
import { usePrivacy } from '../contexts/PrivacyContext';
import { formatarValor } from '../utils/formatters';
import { BankLogo } from './BankLogo';

interface CnpjViewProps {
  transactions: Transaction[];
  accounts?: Account[];
  boletos: Boleto[];
  period: string;
  drilldownFilter?: LedgerDrilldownFilter | null;
  onClearDrilldownFilter?: () => void;
  onAddTransaction: () => void;
  onEditTransaction: (tx: Transaction) => void;
  onDeleteTransaction: (id: string) => void;
  onRestoreTransaction?: (id: string) => void;
  onTraceTransaction?: (tx: Transaction) => void;
  onNavigate: (tab: string) => void;
}

export const CnpjView: React.FC<CnpjViewProps> = ({
  transactions,
  accounts = [],
  boletos,
  period,
  drilldownFilter = null,
  onClearDrilldownFilter,
  onAddTransaction,
  onEditTransaction,
  onDeleteTransaction,
  onRestoreTransaction,
  onTraceTransaction,
  onNavigate,
}) => {
  const { hideValues } = usePrivacy();
  const isDesktop = useIsDesktop();
  const accountById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts]
  );
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [showCancelled, setShowCancelled] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [mobileVisibleCount, setMobileVisibleCount] = useState(40);
  const [tableScrollTop, setTableScrollTop] = useState(0);
  const tableContainerRef = useRef<HTMLDivElement>(null);

  const cnpjTrs = useMemo(() => {
    const byEntity = transactions.filter(
      (t) => t.entityId === 'CNPJ' && (showCancelled || t.status !== 'CANCELLED')
    );
    return filterTransactionsByPeriod(byEntity, period).sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions, period, showCancelled]);

  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return cnpjTrs.filter((t) => {
      const matchesSearch =
        !q ||
        t.description.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.account.toLowerCase().includes(q) ||
        (t.counterparty || '').toLowerCase().includes(q) ||
        (t.externalId || '').toLowerCase().includes(q);
      const matchesCat = !drilldownFilter?.category || t.category === drilldownFilter.category;
      const matchesAccount = !drilldownFilter?.accountId || t.accountId === drilldownFilter.accountId;
      const matchesDirection = !drilldownFilter?.direction || t.direction === drilldownFilter.direction;
      const matchesStatus = !drilldownFilter?.status || t.status === drilldownFilter.status;
      return matchesSearch && matchesCat && matchesAccount && matchesDirection && matchesStatus;
    });
  }, [cnpjTrs, deferredSearch, drilldownFilter]);

  const tableRange = useMemo(
    () =>
      computeWindowedRange({
        totalCount: filtered.length,
        scrollTop: tableScrollTop,
        viewportHeight: tableContainerRef.current?.clientHeight || 560,
        itemHeight: 54,
        threshold: 35,
      }),
    [filtered.length, tableScrollTop]
  );

  const visibleDesktopRows = tableRange.isVirtualized
    ? filtered.slice(tableRange.startIndex, tableRange.endIndex)
    : filtered;

  const { totalCnpjIncome, totalCnpjExpense, operationalResult, pendingCnpjNet } = useMemo(() => {
    const metrics = calculatePeriodMetricsCents(cnpjTrs);
    return {
      totalCnpjIncome: fromCents(metrics.confirmedIncomeCents),
      totalCnpjExpense: fromCents(metrics.confirmedExpenseCents),
      operationalResult: fromCents(metrics.realizedNetCents),
      pendingCnpjNet: fromCents(metrics.pendingNetCents + metrics.plannedNetCents),
    };
  }, [cnpjTrs]);

  const pendingCnpjBoletos = useMemo(() => {
    return boletos.filter((b) => b.entityId === 'CNPJ' && b.status === 'PENDING');
  }, [boletos]);

  const totalPendingCnpjBoletos = useMemo(() => {
    return fromCents(pendingCnpjBoletos.reduce((acc, b) => acc + toCents(b.valorOriginal), 0));
  }, [pendingCnpjBoletos]);

  const cnpjRevenues = useMemo(() => {
    return cnpjTrs.filter(
      (t) => t.status === 'CONFIRMED' && t.direction === 'INCOME' && !t.isInternalTransfer
    );
  }, [cnpjTrs]);

  const handleDelete = (t: Transaction) => {
    onDeleteTransaction(t.id);
  };

  const renderStatusBadge = (t: Transaction) => {
    if (t.reversedTransactionId) {
      return (
        <span className="px-2 py-0.5 bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 rounded-md text-[10px] font-semibold">
          Estorno
        </span>
      );
    }
    if (t.reversalTransactionId) {
      return (
        <span className="px-2 py-0.5 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-md text-[10px] font-semibold">
          Estornado
        </span>
      );
    }
    if (t.status === 'PENDING') {
      return (
        <span className="px-2 py-0.5 bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 rounded-md text-[10px] font-semibold">
          Pendente
        </span>
      );
    }
    if (t.status === 'CANCELLED') {
      return (
        <span className="px-2 py-0.5 bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 rounded-md text-[10px] font-semibold">
          Cancelado
        </span>
      );
    }
    if (t.status === 'PLANNED') {
      return (
        <span className="px-2 py-0.5 bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 rounded-md text-[10px] font-semibold">
          Planejado
        </span>
      );
    }
    return null;
  };

  return (
    <div className="space-y-4 sm:space-y-6 animate-fadeIn">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-0.5">
            <span className="text-[10px] font-bold tracking-wider text-blue-700 dark:text-blue-300">
              EMPRESA · MEI
            </span>
            <h2 className="font-display text-lg sm:text-2xl font-bold text-[#0F172A] dark:text-white truncate">
              Empresa · CNPJ
            </h2>
          </div>
          <p className="font-sans text-xs sm:text-sm text-[#64748B] dark:text-slate-400">
            Competência: <strong className="font-semibold text-[#0F172A] dark:text-slate-200">{period === 'ALL' ? 'Todo período' : period}</strong>
            <span className="hidden sm:inline"> · Controle separado das movimentações empresariais (totais confirmados).</span>
          </p>
        </div>
        <button
          type="button"
          onClick={onAddTransaction}
          className="bg-[#061E3E] hover:bg-[#0F172A] dark:bg-[#059669] dark:hover:bg-emerald-700 text-white px-4 min-h-11 rounded-xl text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span className="sm:hidden">Novo lançamento PJ</span>
          <span className="hidden sm:inline">Registrar movimentação CNPJ</span>
        </button>
      </div>

      <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 px-3.5 py-2.5 rounded-xl text-[11px] sm:text-xs flex items-center gap-2">
        <span>
          <strong>Separação PJ:</strong> Transferências entre contas próprias não somam como faturamento.
        </span>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        <div className="sf-card p-3 sm:p-5">
          <span className="font-sans text-[11px] sm:text-xs font-medium text-[#64748B] dark:text-slate-400 block truncate">
            <span className="sm:hidden">Receita PJ</span>
            <span className="hidden sm:inline">Receita Confirmada CNPJ</span>
          </span>
          <div className="font-money text-base sm:text-2xl font-bold text-[#059669] dark:text-[#10B981] mt-1">
            {formatarValor(totalCnpjIncome, hideValues)}
          </div>
          <small className="text-[11px] text-[#64748B] mt-0.5 hidden sm:block">Faturamento realizado</small>
        </div>

        <div className="sf-card p-3 sm:p-5">
          <span className="font-sans text-[11px] sm:text-xs font-medium text-[#64748B] dark:text-slate-400 block truncate">
            <span className="sm:hidden">Despesas PJ</span>
            <span className="hidden sm:inline">Despesas Confirmadas PJ</span>
          </span>
          <div className="font-money text-base sm:text-2xl font-bold text-[#DC3545] dark:text-red-400 mt-1">
            {formatarValor(totalCnpjExpense, hideValues)}
          </div>
          <small className="text-[11px] text-[#64748B] mt-0.5 hidden sm:block">Custos e insumos pagos</small>
        </div>

        <div className="sf-card p-3 sm:p-5">
          <span className="font-sans text-[11px] sm:text-xs font-medium text-[#64748B] dark:text-slate-400 block truncate">
            <span className="sm:hidden">Resultado PJ</span>
            <span className="hidden sm:inline">Resultado operacional</span>
          </span>
          <div className="font-money text-base sm:text-2xl font-bold text-[#0F172A] dark:text-white mt-1">
            {formatarValor(operationalResult, hideValues)}
          </div>
          <small className="text-[11px] text-[#64748B] mt-0.5 block font-money truncate">
            {Math.abs(pendingCnpjNet) >= 0.01
              ? `Previsto: ${formatarValor(pendingCnpjNet, hideValues)}`
              : 'Líquido realizado'}
          </small>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('boletos')}
          className="sf-card-interactive text-left p-3 sm:p-5 cursor-pointer"
        >
          <span className="font-sans text-[11px] sm:text-xs font-medium text-[#64748B] dark:text-slate-400 block truncate">
            <span className="sm:hidden">Boletos PJ</span>
            <span className="hidden sm:inline">Obrigações / Boletos PJ</span>
          </span>
          <div className="font-money text-base sm:text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1">
            {formatarValor(totalPendingCnpjBoletos, hideValues)}
          </div>
          <small className="text-[11px] text-amber-800 dark:text-amber-300 mt-0.5 block">
            {pendingCnpjBoletos.length} pendente{pendingCnpjBoletos.length !== 1 ? 's' : ''}
          </small>
        </button>
      </div>

      {/* Real revenues & obligations derived from state (collapsible on mobile) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-6">
        <CollapsibleSection
          storageKey="cnpj_revenues_summary"
          title="Entradas de serviços e vendas (confirmadas)"
          mobileTitle="Receitas PJ"
          icon={<TrendingUp size={16} />}
          summaryText={`${cnpjRevenues.length} item(ns)`}
          defaultCollapsedOnMobile
        >
          {cnpjRevenues.length === 0 ? (
            <p className="text-xs text-[#64748B] py-3">Nenhuma receita confirmada CNPJ registrada neste período.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {cnpjRevenues.map((r) => (
                <li key={r.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#0F172A] dark:text-slate-100 truncate">{r.description}</p>
                    <small className="text-[#64748B]">
                      {r.date.split('-').reverse().join('/')} · {r.category}
                    </small>
                  </div>
                  <span className="font-money font-bold text-[#059669] dark:text-[#10B981] shrink-0">
                    {formatarValor(fromCents(getTransactionAmountCents(r)), hideValues)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CollapsibleSection>

        <CollapsibleSection
          storageKey="cnpj_boletos_summary"
          title="Boletos e guias PJ pendentes"
          mobileTitle="Boletos PJ"
          icon={<Receipt size={16} />}
          summaryText={`${pendingCnpjBoletos.length} pend.`}
          defaultCollapsedOnMobile
          headerAction={
            <button
              type="button"
              onClick={() => onNavigate('boletos')}
              className="text-xs font-semibold text-[#059669] dark:text-[#10B981] hover:underline cursor-pointer px-2 py-1 min-h-[36px]"
            >
              Ver todos
            </button>
          }
        >
          {pendingCnpjBoletos.length === 0 ? (
            <p className="text-xs text-slate-400 py-3">Nenhuma guia ou boleto PJ pendente no momento.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {pendingCnpjBoletos.map((b) => (
                <li key={b.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-800 dark:text-slate-100 truncate">{b.beneficiario}</p>
                    <small className="text-slate-400">
                      Vencimento: {b.vencimento.split('-').reverse().join('/')}
                    </small>
                  </div>
                  <span className="font-money text-amber-700 dark:text-amber-300 font-bold shrink-0">
                    {formatarValor(b.valorOriginal, hideValues)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CollapsibleSection>
      </div>

      {/* Collapsible Search & Filters */}
      <CollapsibleSection
        storageKey="cnpj_filters"
        title="Filtros e busca"
        mobileTitle="Filtros"
        icon={<SlidersHorizontal size={16} />}
        summaryText={`${filtered.length} reg.`}
        defaultCollapsedOnMobile
      >
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-3.5 w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Buscar movimentação PJ..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl text-sm bg-slate-50/50 dark:bg-slate-800 dark:text-white outline-none focus:border-emerald-500 min-h-11"
            />
          </div>
          <label className="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer min-h-11 shrink-0">
            <input
              type="checkbox"
              checked={showCancelled}
              onChange={(e) => setShowCancelled(e.target.checked)}
              className="accent-emerald-600"
            />
            Exibir cancelados
          </label>
        </div>
      </CollapsibleSection>

      {/* Transactions List / Table */}
      <div className="sf-card overflow-hidden">
        <div className="px-3.5 py-3 sm:px-6 sm:py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-bold text-[#0F172A] dark:text-white">
            <span className="sm:hidden">Lançamentos PJ</span>
            <span className="hidden sm:inline">Movimentações empresariais</span>
          </h3>
          <span className="text-xs text-[#64748B] dark:text-slate-400 font-money">{filtered.length} reg.</span>
        </div>

        {drilldownFilter && (
          <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-slate-500 dark:text-slate-400">Filtro ativo:</span>
            {drilldownFilter.accountLabel && (
              <span className="px-2.5 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 font-bold">
                Conta: {drilldownFilter.accountLabel}
              </span>
            )}
            {drilldownFilter.category && (
              <span className="px-2.5 py-0.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200 font-bold">
                Categoria: {drilldownFilter.category}
              </span>
            )}
            {drilldownFilter.direction && (
              <span className="px-2.5 py-0.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold">
                {drilldownFilter.direction === 'INCOME' ? 'Somente Receitas' : 'Somente Despesas'}
              </span>
            )}
            {onClearDrilldownFilter && (
              <button
                type="button"
                onClick={onClearDrilldownFilter}
                className="px-2 py-0.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold flex items-center gap-1 cursor-pointer"
              >
                <X size={12} /> Limpar filtro
              </button>
            )}
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="py-10 px-4 text-center text-sm text-slate-500 dark:text-slate-400">
            Nenhuma movimentação CNPJ encontrada no período selecionado.
          </div>
        ) : !isDesktop ? (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.slice(0, mobileVisibleCount).map((t) => {
              const displayAmount = fromCents(getTransactionAmountCents(t));
              const isConfirmed = t.status === 'CONFIRMED';
              const hasReversalLock = Boolean(t.reversedTransactionId || t.reversalTransactionId);
              const acc = t.accountId ? accountById.get(t.accountId) : undefined;
              const isExpanded = expandedId === t.id;
              return (
                <div key={t.id} className="px-3.5 py-2.5">
                  <button
                    type="button"
                    onClick={() => setExpandedId((prev) => (prev === t.id ? null : t.id))}
                    aria-expanded={isExpanded}
                    className="w-full min-h-[44px] flex items-center justify-between gap-2.5 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <BankLogo
                        bankName={acc?.institutionName || t.account || 'Banco'}
                        bankCode={acc?.bankCode}
                        logoUrl={acc?.logoUrl}
                        size={30}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-[13px] text-slate-900 dark:text-white truncate">
                          {t.description}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {t.date.split('-').reverse().slice(0, 2).join('/')} · {t.category} ·{' '}
                          {acc ? acc.institutionName : t.account}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`font-money text-xs font-extrabold ${
                          t.direction === 'INCOME'
                            ? 'text-[#059669] dark:text-[#10B981]'
                            : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {hideValues
                          ? formatarValor(displayAmount, true)
                          : `${t.direction === 'INCOME' ? '+' : '−'} ${formatarValor(displayAmount, false)}`}
                      </span>
                      <ChevronDown
                        size={15}
                        className={`text-slate-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                      />
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5">
                        <div>
                          Data: <strong>{t.date.split('-').reverse().join('/')}</strong> · Conta:{' '}
                          <strong>{acc ? `${acc.institutionName} · ${acc.accountName}` : t.account}</strong>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>Categoria: {t.category}</span>
                          {t.operationType && <span>· {OPERATION_TYPE_LABELS[t.operationType]}</span>}
                          {t.counterparty && <span>· {t.counterparty}</span>}
                          {renderStatusBadge(t)}
                        </div>
                        {t.externalId && (
                          <div className="font-mono text-[10px] text-slate-400 truncate">
                            ID: {t.externalId}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-end gap-1.5">
                        {onTraceTransaction && (t.origin === 'IMPORT' || t.origin === 'OPEN_FINANCE' || Boolean(t.idempotencyKey || t.externalId)) && (
                          <button
                            type="button"
                            onClick={() => onTraceTransaction(t)}
                            className="min-h-11 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 hover:text-[#059669] dark:text-slate-300 dark:hover:text-[#10B981] inline-flex items-center gap-1 cursor-pointer"
                            aria-label={`Rastrear movimentação ${t.description}`}
                          >
                            <Eye className="w-3.5 h-3.5" /> Rastrear
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onEditTransaction(t)}
                          className="min-h-11 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                          aria-label={`Editar ${t.description}`}
                        >
                          <Pencil className="w-3.5 h-3.5" /> Editar
                        </button>
                        {t.status === 'CANCELLED' ? (
                          onRestoreTransaction && (
                            <button
                              type="button"
                              onClick={() => onRestoreTransaction(t.id)}
                              className="min-h-11 px-3 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" /> Restaurar
                            </button>
                          )
                        ) : isConfirmed ? (
                          <button
                            type="button"
                            disabled={hasReversalLock}
                            onClick={() => handleDelete(t)}
                            className="min-h-11 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-amber-700 dark:text-amber-300 disabled:opacity-30 disabled:cursor-not-allowed inline-flex items-center gap-1 cursor-pointer"
                            aria-label={
                              hasReversalLock
                                ? `Estorno já vinculado a ${t.description}`
                                : `Estornar ${t.description}`
                            }
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Estornar
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleDelete(t)}
                            className="min-h-11 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-red-600 dark:text-red-400 inline-flex items-center gap-1 cursor-pointer"
                            aria-label={`Cancelar ${t.description}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Cancelar
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            {filtered.length > mobileVisibleCount && (
              <div className="p-3 text-center">
                <button
                  type="button"
                  onClick={() => setMobileVisibleCount((c) => c + 40)}
                  className="min-h-11 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-white cursor-pointer"
                >
                  Exibir mais ({filtered.length - mobileVisibleCount} restantes)
                </button>
              </div>
            )}
          </div>
        ) : (
          <div
            ref={tableContainerRef}
            onScroll={(e) => setTableScrollTop(e.currentTarget.scrollTop)}
            className={`overflow-x-auto ${tableRange.isVirtualized ? 'max-h-[68vh] overflow-y-auto' : ''}`}
          >
            <table className="w-full text-xs text-left">
              <thead className="sticky top-0 z-10">
                <tr className="bg-slate-50 dark:bg-slate-800/95 text-slate-400 border-b border-slate-100 dark:border-slate-800">
                  <th className="py-3 px-6 font-semibold">Data</th>
                  <th className="py-3 px-6 font-semibold">Descrição</th>
                  <th className="py-3 px-6 font-semibold">Categoria</th>
                  <th className="py-3 px-6 font-semibold">Conta</th>
                  <th className="py-3 px-6 font-semibold text-right">Valor</th>
                  <th className="py-3 px-6 font-semibold text-center">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {tableRange.topPaddingPx > 0 && (
                  <tr aria-hidden="true">
                    <td colSpan={6} style={{ height: tableRange.topPaddingPx, padding: 0 }} />
                  </tr>
                )}
                {visibleDesktopRows.map((t) => {
                  const displayAmount = fromCents(getTransactionAmountCents(t));
                  const isConfirmed = t.status === 'CONFIRMED';
                  const hasReversalLock = Boolean(t.reversedTransactionId || t.reversalTransactionId);
                  return (
                    <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                        <td className="py-3.5 px-6 text-slate-500 dark:text-slate-400">
                          {t.date.split('-').reverse().join('/')}
                        </td>
                        <td className="py-3.5 px-6 font-medium text-slate-800 dark:text-slate-100">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{t.description}</span>
                            {renderStatusBadge(t)}
                            {t.operationType && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold">
                                {OPERATION_TYPE_LABELS[t.operationType]}
                              </span>
                            )}
                            {t.isInternalTransfer && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
                                Transferência
                              </span>
                            )}
                          </div>
                          {(t.counterparty || t.externalId) && (
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              {t.counterparty && <span>{t.counterparty}</span>}
                              {t.counterparty && t.externalId && <span> · </span>}
                              {t.externalId && <span className="font-mono">ID: {t.externalId}</span>}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-6">
                          <span className="px-2 py-1 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 rounded-md text-[10px] font-medium">
                            {t.category}
                          </span>
                        </td>
                        <td className="py-3.5 px-6 text-slate-600 dark:text-slate-300">
                          {(() => {
                            const acc = t.accountId ? accountById.get(t.accountId) : undefined;
                            return (
                              <div className="flex items-center gap-2 min-w-0">
                                <BankLogo
                                  bankName={acc?.institutionName || t.account || 'Banco'}
                                  bankCode={acc?.bankCode}
                                  logoUrl={acc?.logoUrl}
                                  size={28}
                                />
                                <span className="truncate">
                                  {acc ? `${acc.institutionName} · ${acc.accountName}` : t.account}
                                </span>
                              </div>
                            );
                          })()}
                        </td>
                        <td
                          className={`font-money py-3.5 px-6 text-right font-bold ${
                            t.direction === 'INCOME'
                              ? 'text-[#059669] dark:text-[#10B981]'
                              : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {hideValues
                            ? formatarValor(displayAmount, true)
                            : `${t.direction === 'INCOME' ? '+ ' : '− '}${formatarValor(displayAmount, false)}`}
                        </td>
                        <td className="py-3.5 px-6 text-center">
                          <div className="inline-flex items-center gap-1">
                            {onTraceTransaction && (t.origin === 'IMPORT' || t.origin === 'OPEN_FINANCE' || Boolean(t.idempotencyKey || t.externalId)) && (
                              <button
                                type="button"
                                onClick={() => onTraceTransaction(t)}
                                className="p-2 text-slate-400 hover:text-[#059669] hover:bg-[#ECFDF5] dark:hover:bg-emerald-950/50 rounded-lg cursor-pointer"
                                aria-label={`Rastrear movimentação ${t.description}`}
                                title="Rastrear movimentação"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onEditTransaction(t)}
                              className="p-2 text-slate-400 hover:text-[#0F172A] dark:hover:text-white rounded-lg cursor-pointer"
                              title="Editar"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            {t.status === 'CANCELLED' ? (
                              onRestoreTransaction && (
                                <button
                                  type="button"
                                  onClick={() => onRestoreTransaction(t.id)}
                                  className="px-2.5 py-1.5 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                  title="Restaurar lançamento cancelado"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" /> Restaurar
                                </button>
                              )
                            ) : isConfirmed ? (
                              <button
                                type="button"
                                disabled={hasReversalLock}
                                onClick={() => handleDelete(t)}
                                className="p-2 text-slate-400 hover:text-amber-600 disabled:opacity-30 disabled:cursor-not-allowed rounded-lg cursor-pointer"
                                title={
                                  hasReversalLock
                                    ? 'Lançamento já possui estorno vinculado'
                                    : 'Estornar lançamento'
                                }
                              >
                                <RotateCcw className="w-4 h-4" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleDelete(t)}
                                className="p-2 text-slate-400 hover:text-red-600 rounded-lg cursor-pointer"
                                title="Cancelar lançamento"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                {tableRange.bottomPaddingPx > 0 && (
                  <tr aria-hidden="true">
                    <td colSpan={6} style={{ height: tableRange.bottomPaddingPx, padding: 0 }} />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

