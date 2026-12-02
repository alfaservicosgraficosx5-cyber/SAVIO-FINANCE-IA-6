import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CreditCard as CreditCardIcon,
  Layers,
  Pencil,
  ReceiptText,
  Search,
  Wallet,
  X,
} from 'lucide-react';
import type { CardInvoice, CreditCard, Transaction, TransactionStatus } from '../../types';
import { usePrivacy } from '../../contexts/PrivacyContext';
import { formatDateBR } from '../../utils/dateUtils';
import { formatarValor } from '../../utils/formatters';
import { BankLogo } from '../BankLogo';
import { CollapsibleSection } from '../ui/CollapsibleSection';
import { usePersistedCollapse } from '../../hooks/usePersistedCollapse';
import type { FinanceFilters } from '../../domain/finance/FinanceConsolidationService';
import {
  addMonthsToYm,
  type CardEntryKind,
} from '../../domain/cards/CardLedgerService';
import {
  CARD_INDICATOR_TITLES,
  type CardIndicatorSlug,
} from '../../domain/cards/cardRoutes';
import {
  buildCashPurchasesDetail,
  buildCurrentInvoiceDetail,
  buildInstallmentPlansDetail,
  buildNextInvoiceForecastDetail,
  formatCycleYmLabel,
  type CardDetailFilterParams,
  type CardDetailLedgerItem,
  type InstallmentPlanGroup,
} from '../../domain/cards/CardIndicatorDetailsService';

interface CardIndicatorDetailViewProps {
  indicator: CardIndicatorSlug;
  card: CreditCard;
  cards: readonly CreditCard[];
  transactions: readonly Transaction[];
  cardInvoices?: readonly CardInvoice[];
  initialFilters?: FinanceFilters;
  initialCycleYm?: string;
  onFiltersChange?: (filters: FinanceFilters) => void;
  onCycleYmChange?: (cycleYm: string) => void;
  onSelectCard: (cardId: string) => void;
  onSelectIndicator: (indicator: CardIndicatorSlug) => void;
  onBackToPanel: () => void;
  onPayInvoice?: (card: CreditCard) => void;
  onEditTransaction?: (tx: Transaction) => void;
}

const INDICATOR_TABS: Array<{
  slug: CardIndicatorSlug;
  shortLabel: string;
  icon: React.ReactNode;
}> = [
  { slug: 'fatura-atual', shortLabel: 'Fatura atual', icon: <ReceiptText size={14} /> },
  { slug: 'proxima-fatura', shortLabel: 'Próxima fatura', icon: <CreditCardIcon size={14} /> },
  { slug: 'compras-a-vista', shortLabel: 'À vista', icon: <Wallet size={14} /> },
  { slug: 'compras-parceladas', shortLabel: 'Parceladas', icon: <Layers size={14} /> },
];

export const CardIndicatorDetailView: React.FC<CardIndicatorDetailViewProps> = ({
  indicator,
  card,
  cards,
  transactions,
  cardInvoices = [],
  initialFilters,
  initialCycleYm,
  onFiltersChange,
  onCycleYmChange,
  onSelectCard,
  onSelectIndicator,
  onBackToPanel,
  onPayInvoice,
  onEditTransaction,
}) => {
  const { hideValues } = usePrivacy();

  const [search, setSearch] = useState(initialFilters?.search || '');
  const [category, setCategory] = useState(initialFilters?.category || 'ALL');
  const [startDate, setStartDate] = useState(initialFilters?.startDate || '');
  const [endDate, setEndDate] = useState(initialFilters?.endDate || '');
  const [kindFilter, setKindFilter] = useState<CardEntryKind | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<TransactionStatus | 'ALL'>('ALL');
  const [sortOption, setSortOption] = useState<
    'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc' | 'description-asc'
  >(indicator === 'compras-parceladas' ? 'amount-desc' : 'date-desc');
  const [targetCycleYm, setTargetCycleYm] = useState<string | undefined>(initialCycleYm);
  const [expandedPlanKeys, setExpandedPlanKeys] = useState<Record<string, boolean>>({});
  const [expandedItemIds, setExpandedItemIds] = useState<Record<string, boolean>>({});
  const {
    isCollapsed: filtersCollapsed,
    isExpanded: filtersExpanded,
    toggle: toggleFiltersCollapsed,
  } = usePersistedCollapse(`card_detail_filters_${indicator}`, {
    defaultCollapsedOnMobile: true,
  });

  const toggleItemExpanded = (id: string) => {
    setExpandedItemIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const emitFinanceFilters = (patch: {
    search?: string;
    category?: string;
    startDate?: string;
    endDate?: string;
  }) => {
    if (!onFiltersChange) return;
    const nextSearch = patch.search !== undefined ? patch.search : search;
    const nextCat = patch.category !== undefined ? patch.category : category;
    const nextStart = patch.startDate !== undefined ? patch.startDate : startDate;
    const nextEnd = patch.endDate !== undefined ? patch.endDate : endDate;
    onFiltersChange({
      ...initialFilters,
      search: nextSearch.trim() || undefined,
      category: nextCat !== 'ALL' ? nextCat : undefined,
      startDate: nextStart || undefined,
      endDate: nextEnd || undefined,
    });
  };

  const detailFilters: CardDetailFilterParams = useMemo(() => {
    const [sortBy, sortDir] = sortOption.split('-') as [
      'date' | 'amount' | 'description',
      'asc' | 'desc',
    ];
    return {
      search: search.trim() || undefined,
      category: category !== 'ALL' ? category : undefined,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      kind: kindFilter,
      statusFilter,
      sortBy,
      sortDir,
    };
  }, [search, category, startDate, endDate, kindFilter, statusFilter, sortOption]);

  const currentInvoiceDetail = useMemo(
    () =>
      indicator === 'fatura-atual'
        ? buildCurrentInvoiceDetail({
            card,
            transactions,
            invoices: cardInvoices,
            filters: detailFilters,
          })
        : null,
    [indicator, card, transactions, cardInvoices, detailFilters]
  );

  const nextInvoiceDetail = useMemo(
    () =>
      indicator === 'proxima-fatura'
        ? buildNextInvoiceForecastDetail({
            card,
            transactions,
            invoices: cardInvoices,
            targetCycleYm,
            filters: detailFilters,
          })
        : null,
    [indicator, card, transactions, cardInvoices, targetCycleYm, detailFilters]
  );

  const cashPurchasesDetail = useMemo(
    () =>
      indicator === 'compras-a-vista'
        ? buildCashPurchasesDetail({
            card,
            transactions,
            invoices: cardInvoices,
            filters: detailFilters,
          })
        : null,
    [indicator, card, transactions, cardInvoices, detailFilters]
  );

  const installmentPlansDetail = useMemo(
    () =>
      indicator === 'compras-parceladas'
        ? buildInstallmentPlansDetail({
            card,
            transactions,
            invoices: cardInvoices,
            filters: detailFilters,
          })
        : null,
    [indicator, card, transactions, cardInvoices, detailFilters]
  );

  const availableCategories = useMemo(() => {
    if (currentInvoiceDetail) return currentInvoiceDetail.availableCategories;
    if (nextInvoiceDetail) return nextInvoiceDetail.availableCategories;
    if (cashPurchasesDetail) return cashPurchasesDetail.availableCategories;
    if (installmentPlansDetail) return installmentPlansDetail.availableCategories;
    return [];
  }, [currentInvoiceDetail, nextInvoiceDetail, cashPurchasesDetail, installmentPlansDetail]);

  const hasActiveFilters = Boolean(
    search.trim() ||
      category !== 'ALL' ||
      startDate ||
      endDate ||
      kindFilter !== 'ALL' ||
      statusFilter !== 'ALL'
  );

  const clearAllFilters = () => {
    setSearch('');
    setCategory('ALL');
    setStartDate('');
    setEndDate('');
    setKindFilter('ALL');
    setStatusFilter('ALL');
    onFiltersChange?.({ scope: initialFilters?.scope });
  };

  const handleStepFutureMonth = (delta: number) => {
    if (!nextInvoiceDetail) return;
    const minCycle = addMonthsToYm(nextInvoiceDetail.openCycleYm, 1).ym;
    const stepped = addMonthsToYm(nextInvoiceDetail.targetCycleYm, delta).ym;
    const clamped = stepped < minCycle ? minCycle : stepped;
    setTargetCycleYm(clamped);
    onCycleYmChange?.(clamped);
  };

  const togglePlanExpanded = (key: string) => {
    setExpandedPlanKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const statusToneText = (item: CardDetailLedgerItem): string => {
    if (item.status === 'CONFIRMED') return 'text-[#059669] dark:text-[#10B981]';
    if (item.status === 'PLANNED') return 'text-amber-700 dark:text-amber-300';
    return 'text-[#64748B] dark:text-slate-300';
  };

  const amountToneText = (item: CardDetailLedgerItem): string => {
    if (item.kind === 'REVERSAL' || item.transaction.direction === 'INCOME') {
      return 'text-[#059669] dark:text-[#10B981]';
    }
    return 'text-[#0F172A] dark:text-white';
  };

  const formatSignedMoney = (item: CardDetailLedgerItem): string => {
    if (hideValues) return formatarValor(item.amount, true);
    if (item.kind === 'REVERSAL' || item.transaction.direction === 'INCOME') {
      return `− ${formatarValor(item.amount, false)}`;
    }
    return formatarValor(item.amount, false);
  };

  return (
    <div className="space-y-4 sm:space-y-5 animate-fadeIn min-w-0">
      {/* Top Navigation & Indicator Switcher */}
      <div className="sf-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackToPanel}
              className="min-h-10 px-3.5 rounded-xl border border-[#E2E8F0] dark:border-white/15 bg-white dark:bg-[#0B1252] hover:border-[#059669] text-xs font-bold text-[#0F172A] dark:text-white flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
            >
              <ArrowLeft size={15} /> Voltar ao painel
            </button>

            <BankLogo
              bankName={card.institutionName}
              bankCode={card.bankCode}
              logoUrl={card.logoUrl}
              size={40}
            />

            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400 truncate">
                {card.institutionName} · {card.cardName} (Final {card.last4}) · {card.entityId}
              </div>
              <h1 className="font-display text-base sm:text-xl font-extrabold text-[#0F172A] dark:text-white truncate">
                {CARD_INDICATOR_TITLES[indicator]}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {cards.length > 1 && (
              <select
                value={card.id}
                onChange={(e) => onSelectCard(e.target.value)}
                aria-label="Selecionar cartão"
                className="min-h-10 px-3 rounded-xl border border-[#E2E8F0] dark:border-white/15 bg-white dark:bg-[#0B1252] text-xs font-semibold text-[#0F172A] dark:text-white"
              >
                {cards.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.institutionName} · {c.cardName} ({c.last4})
                  </option>
                ))}
              </select>
            )}

            {indicator === 'fatura-atual' &&
              currentInvoiceDetail &&
              currentInvoiceDetail.invoiceTotalAmount > 0 &&
              onPayInvoice && (
                <button
                  type="button"
                  onClick={() =>
                    onPayInvoice({
                      ...card,
                      currentInvoiceAmount: currentInvoiceDetail.invoiceTotalAmount,
                    })
                  }
                  className="min-h-10 px-4 rounded-xl bg-[#059669] hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  Pagar fatura
                </button>
              )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-[#E2E8F0] dark:border-white/10">
          {INDICATOR_TABS.map((t) => {
            const isActive = t.slug === indicator;
            return (
              <button
                key={t.slug}
                type="button"
                onClick={() => onSelectIndicator(t.slug)}
                aria-current={isActive ? 'page' : undefined}
                className={`min-h-10 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#061E3E] text-white dark:bg-[#059669]'
                    : 'bg-slate-50 dark:bg-white/5 text-[#64748B] dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                {t.icon}
                <span className="truncate">{t.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* SCREEN 1 SUMMARY: FATURA ATUAL */}
      {indicator === 'fatura-atual' && currentInvoiceDetail && (
        <div className="sf-card p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pb-4 border-b border-[#E2E8F0] dark:border-white/10">
            <div>
              <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                Instituição / Cartão
              </span>
              <strong className="text-[#0F172A] dark:text-white font-semibold">
                {card.institutionName} · {card.cardName} ({card.last4})
              </strong>
            </div>
            <div>
              <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                Período da fatura
              </span>
              <strong className="font-money text-[#0F172A] dark:text-white">
                {formatDateBR(currentInvoiceDetail.periodStart)} a{' '}
                {formatDateBR(currentInvoiceDetail.closingDate)}
              </strong>
            </div>
            <div>
              <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                Data de fechamento
              </span>
              <strong className="font-money text-[#0F172A] dark:text-white">
                {formatDateBR(currentInvoiceDetail.closingDate)}
              </strong>
            </div>
            <div>
              <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                Data de vencimento
              </span>
              <strong className="font-money text-[#0F172A] dark:text-white">
                {formatDateBR(currentInvoiceDetail.dueDate)}
              </strong>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-white/10 bg-[#F8FAFC] dark:bg-white/5">
              <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                Total da fatura
              </span>
              <strong
                className={`font-money text-base sm:text-lg font-extrabold ${
                  currentInvoiceDetail.invoiceTotalAmount > 0
                    ? 'text-[#DC3545] dark:text-red-400'
                    : 'text-[#059669] dark:text-[#10B981]'
                }`}
              >
                {formatarValor(currentInvoiceDetail.invoiceTotalAmount, hideValues)}
              </strong>
            </div>
            <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-white/10">
              <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                Compras (à vista + parc.)
              </span>
              <strong className="font-money text-base font-bold text-[#0F172A] dark:text-white">
                {formatarValor(currentInvoiceDetail.purchasesTotalAmount, hideValues)}
              </strong>
            </div>
            <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-white/10">
              <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                Parcelas na fatura
              </span>
              <strong className="font-money text-base font-bold text-[#0F172A] dark:text-white">
                {formatarValor(currentInvoiceDetail.installmentsTotalAmount, hideValues)}
              </strong>
            </div>
            <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-white/10">
              <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                Tarifas / Encargos
              </span>
              <strong className="font-money text-base font-bold text-[#0F172A] dark:text-white">
                {formatarValor(currentInvoiceDetail.feesTotalAmount, hideValues)}
              </strong>
            </div>
            <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-white/10">
              <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                Estornos / Créditos
              </span>
              <strong className="font-money text-base font-bold text-[#059669] dark:text-[#10B981]">
                {formatarValor(currentInvoiceDetail.reversalsTotalAmount, hideValues)}
              </strong>
            </div>
            <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-white/10">
              <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                Pagamentos identificados
              </span>
              <strong className="font-money text-base font-bold text-[#059669] dark:text-[#10B981]">
                {formatarValor(currentInvoiceDetail.identifiedPaymentsTotalAmount, hideValues)}
              </strong>
            </div>
          </div>
        </div>
      )}

      {/* SCREEN 2 SUMMARY: PREVISÃO PRÓXIMA FATURA */}
      {indicator === 'proxima-fatura' && nextInvoiceDetail && (
        <div className="sf-card p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E2E8F0] dark:border-white/10">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleStepFutureMonth(-1)}
                disabled={
                  nextInvoiceDetail.targetCycleYm <=
                  addMonthsToYm(nextInvoiceDetail.openCycleYm, 1).ym
                }
                aria-label="Mês anterior"
                className="min-h-10 min-w-10 px-2.5 rounded-xl border border-[#E2E8F0] dark:border-white/15 flex items-center justify-center text-[#0F172A] dark:text-white disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronLeft size={16} />
              </button>
              <div className="px-2">
                <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                  Mês de referência
                </span>
                <strong className="font-display text-sm sm:text-base font-extrabold text-[#0F172A] dark:text-white flex items-center gap-1.5">
                  <Calendar size={14} className="text-amber-600 dark:text-amber-300" />
                  {nextInvoiceDetail.referenceMonthLabel}
                </strong>
              </div>
              <button
                type="button"
                onClick={() => handleStepFutureMonth(1)}
                aria-label="Próximo mês"
                className="min-h-10 min-w-10 px-2.5 rounded-xl border border-[#E2E8F0] dark:border-white/15 flex items-center justify-center text-[#0F172A] dark:text-white cursor-pointer"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {nextInvoiceDetail.availableFutureCycles.slice(0, 6).map((c) => {
                const active = c.ym === nextInvoiceDetail.targetCycleYm;
                return (
                  <button
                    key={c.ym}
                    type="button"
                    onClick={() => {
                      setTargetCycleYm(c.ym);
                      onCycleYmChange?.(c.ym);
                    }}
                    className={`min-h-9 px-2.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#061E3E] text-white border-[#061E3E] dark:bg-[#059669] dark:border-[#059669]'
                        : 'border-[#E2E8F0] dark:border-white/15 text-[#64748B] dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
                    }`}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-white/10 bg-[#F8FAFC] dark:bg-white/5">
              <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                Total previsto
              </span>
              <strong className="font-money text-base sm:text-lg font-extrabold text-amber-600 dark:text-amber-300">
                {formatarValor(nextInvoiceDetail.expectedTotalAmount, hideValues)}
              </strong>
            </div>
            <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-white/10">
              <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                Vencimento previsto
              </span>
              <strong className="font-money text-base font-bold text-[#0F172A] dark:text-white">
                {formatDateBR(nextInvoiceDetail.dueDate)}
              </strong>
            </div>
            <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-white/10">
              <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                Compras pós-fechamento
              </span>
              <strong className="font-money text-base font-bold text-[#0F172A] dark:text-white">
                {formatarValor(nextInvoiceDetail.postClosingPurchasesAmount, hideValues)}
              </strong>
            </div>
            <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-white/10">
              <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                Parcelas no ciclo ({nextInvoiceDetail.installmentsCount}x)
              </span>
              <strong className="font-money text-base font-bold text-[#0F172A] dark:text-white">
                {formatarValor(nextInvoiceDetail.installmentsAmount, hideValues)}
              </strong>
            </div>
            <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-white/10">
              <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                Confirmadas pelo banco
              </span>
              <strong className="font-money text-base font-bold text-[#059669] dark:text-[#10B981]">
                {formatarValor(nextInvoiceDetail.confirmedByBankAmount, hideValues)}
              </strong>
            </div>
            <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-white/10">
              <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                Previstas / Pendentes
              </span>
              <strong className="font-money text-base font-bold text-amber-600 dark:text-amber-300">
                {formatarValor(nextInvoiceDetail.plannedOrPendingAmount, hideValues)}
              </strong>
            </div>
          </div>

          {nextInvoiceDetail.merchantBreakdown.length > 0 && (
            <div className="pt-2 border-t border-[#E2E8F0] dark:border-white/10">
              <CollapsibleSection
                storageKey={`card_detail_merchants_${card.id}`}
                title="Estabelecimentos responsáveis pelo valor previsto"
                mobileTitle="Principais lojas"
                summaryText={`${nextInvoiceDetail.merchantBreakdown.length} lojas`}
                defaultCollapsedOnMobile={true}
                variant="plain"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {nextInvoiceDetail.merchantBreakdown.slice(0, 6).map((m) => (
                    <div
                      key={m.merchant}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-white/10 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#0F172A] dark:text-white truncate">
                          {m.merchant}
                        </div>
                        <div className="text-[11px] text-[#64748B] dark:text-slate-400">
                          {m.count} lançamento(s) · {m.percentage.toFixed(1)}%
                        </div>
                      </div>
                      <strong className="font-money font-bold text-[#0F172A] dark:text-white shrink-0">
                        {formatarValor(m.totalAmount, hideValues)}
                      </strong>
                    </div>
                  ))}
                </div>
              </CollapsibleSection>
            </div>
          )}
        </div>
      )}

      {/* SCREEN 3 SUMMARY: COMPRAS À VISTA */}
      {indicator === 'compras-a-vista' && cashPurchasesDetail && (
        <div className="sf-card p-3.5 sm:p-5 space-y-2.5 sm:space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
            <div className="col-span-2 sm:col-span-1 p-3 rounded-xl border border-[#E2E8F0] dark:border-white/10 bg-[#F8FAFC] dark:bg-white/5">
              <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                <span className="sm:hidden">Total à vista</span>
                <span className="hidden sm:inline">Total em compras à vista (filtrado)</span>
              </span>
              <strong className="font-money text-base sm:text-xl font-extrabold text-[#0F172A] dark:text-white">
                {formatarValor(cashPurchasesDetail.totalAmount, hideValues)}
              </strong>
            </div>
            <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-white/10">
              <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                Quantidade
              </span>
              <strong className="font-money text-base sm:text-lg font-bold text-[#0F172A] dark:text-white">
                {cashPurchasesDetail.count} compra(s)
              </strong>
            </div>
            <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-white/10">
              <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                Ticket médio
              </span>
              <strong className="font-money text-base sm:text-lg font-bold text-[#059669] dark:text-[#10B981]">
                {formatarValor(cashPurchasesDetail.averageAmount, hideValues)}
              </strong>
            </div>
          </div>
          <p className="hidden sm:block text-[11px] text-[#64748B] dark:text-slate-400">
            Exibindo exclusivamente compras sem parcelamento no cartão {card.cardName}. Pagamentos de
            fatura, transferências, encargos, estornos e parcelas ficam separados para evitar duplicidade.
          </p>
        </div>
      )}

      {/* SCREEN 4 SUMMARY: COMPRAS PARCELADAS */}
      {indicator === 'compras-parceladas' && installmentPlansDetail && (
        <div className="sf-card p-3.5 sm:p-5 space-y-2.5 sm:space-y-3">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-white/10 bg-[#F8FAFC] dark:bg-white/5">
              <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                Parcelas ({installmentPlansDetail.filteredInstallmentItemsCount}x)
              </span>
              <strong className="font-money text-base sm:text-xl font-extrabold text-[#0F172A] dark:text-white">
                {formatarValor(installmentPlansDetail.filteredInstallmentsTotalAmount, hideValues)}
              </strong>
            </div>
            <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-white/10">
              <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                Planos ativos
              </span>
              <strong className="font-money text-base sm:text-lg font-bold text-[#0F172A] dark:text-white">
                {installmentPlansDetail.activePlansCount} plano(s)
              </strong>
            </div>
            <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-white/10">
              <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                Já pago
              </span>
              <strong className="font-money text-base sm:text-lg font-bold text-[#059669] dark:text-[#10B981]">
                {formatarValor(installmentPlansDetail.totalPaidAcrossPlansAmount, hideValues)}
              </strong>
            </div>
            <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-white/10">
              <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                Comprometido
              </span>
              <strong className="font-money text-base sm:text-lg font-bold text-amber-600 dark:text-amber-300">
                {formatarValor(installmentPlansDetail.totalCommittedRemainingAmount, hideValues)}
              </strong>
            </div>
          </div>
          <p className="hidden sm:block text-[11px] text-[#64748B] dark:text-slate-400">
            Clique em qualquer compra parcelada abaixo para expandir o cronograma completo de
            parcelas sem confundir o valor da parcela mensal com o valor total da compra.
          </p>
        </div>
      )}

      {/* SHARED FILTER & SEARCH BAR (COLLAPSIBLE ON MOBILE) */}
      <div className="sf-card p-3 sm:p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={toggleFiltersCollapsed}
            aria-expanded={filtersExpanded}
            className="flex-1 min-w-0 min-h-[44px] sm:min-h-8 flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-[#0F172A] dark:text-white">
              <Search size={14} className="text-[#059669] dark:text-[#10B981]" />
              <span className="sm:hidden">Filtros</span>
              <span className="hidden sm:inline">Filtros e ordenação</span>
              {hasActiveFilters && (
                <span className="text-[11px] font-semibold text-[#059669] dark:text-[#10B981]">
                  · ativos
                </span>
              )}
            </div>
            <ChevronDown
              size={15}
              className={`text-[#64748B] shrink-0 transition-transform duration-150 ${
                filtersCollapsed ? '' : 'rotate-180'
              }`}
            />
          </button>
          <div className="flex items-center gap-2 text-xs shrink-0">
            {indicator === 'fatura-atual' && currentInvoiceDetail && (
              <span className="text-[#64748B] dark:text-slate-300">
                <span className="hidden sm:inline">Total filtrado: </span>
                <strong className="font-money text-[#0F172A] dark:text-white">
                  {formatarValor(currentInvoiceDetail.filteredNetAmount, hideValues)}
                </strong>
              </span>
            )}
            {indicator === 'proxima-fatura' && nextInvoiceDetail && (
              <span className="text-[#64748B] dark:text-slate-300">
                <span className="hidden sm:inline">Total filtrado: </span>
                <strong className="font-money text-[#0F172A] dark:text-white">
                  {formatarValor(nextInvoiceDetail.filteredTotalAmount, hideValues)}
                </strong>
              </span>
            )}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex items-center gap-1 px-2.5 min-h-8 rounded-lg bg-slate-100 dark:bg-white/10 text-[11px] font-semibold text-[#64748B] dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
              >
                <X size={12} /> Limpar
              </button>
            )}
          </div>
        </div>

        {filtersExpanded && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-medium text-[#64748B] dark:text-slate-300 mb-1">
              <span className="sm:hidden">Estabelecimento</span>
              <span className="hidden sm:inline">Estabelecimento comercial / Busca</span>
            </label>
            <div className="relative">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8] pointer-events-none"
              />
              <input
                type="text"
                aria-label="Buscar estabelecimento"
                placeholder="Ex.: Supermercado, Amazon, Uber..."
                value={search}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearch(val);
                  emitFinanceFilters({ search: val });
                }}
                className="w-full min-h-10 pl-8 pr-3 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-white/15 bg-white dark:bg-[#0B1252] text-xs text-[#0F172A] dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#64748B] dark:text-slate-300 mb-1">
              Categoria
            </label>
            <select
              aria-label="Filtrar por categoria"
              value={category}
              onChange={(e) => {
                const val = e.target.value;
                setCategory(val);
                emitFinanceFilters({ category: val });
              }}
              className="w-full min-h-10 px-2.5 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-white/15 bg-white dark:bg-[#0B1252] text-xs text-[#0F172A] dark:text-white"
            >
              <option value="ALL">Todas categorias</option>
              {availableCategories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#64748B] dark:text-slate-300 mb-1">
              De
            </label>
            <input
              type="date"
              aria-label="Data inicial"
              value={startDate}
              onChange={(e) => {
                const val = e.target.value;
                setStartDate(val);
                emitFinanceFilters({ startDate: val });
              }}
              className="w-full min-h-10 px-2.5 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-white/15 bg-white dark:bg-[#0B1252] text-xs text-[#0F172A] dark:text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#64748B] dark:text-slate-300 mb-1">
              Até
            </label>
            <input
              type="date"
              aria-label="Data final"
              value={endDate}
              onChange={(e) => {
                const val = e.target.value;
                setEndDate(val);
                emitFinanceFilters({ endDate: val });
              }}
              className="w-full min-h-10 px-2.5 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-white/15 bg-white dark:bg-[#0B1252] text-xs text-[#0F172A] dark:text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#64748B] dark:text-slate-300 mb-1">
              Ordenar por
            </label>
            <select
              aria-label="Ordenar lançamentos"
              value={sortOption}
              onChange={(e) =>
                setSortOption(
                  e.target.value as
                    | 'date-desc'
                    | 'date-asc'
                    | 'amount-desc'
                    | 'amount-asc'
                    | 'description-asc'
                )
              }
              className="w-full min-h-10 px-2.5 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-white/15 bg-white dark:bg-[#0B1252] text-xs text-[#0F172A] dark:text-white"
            >
              <option value="date-desc">Data (mais recente)</option>
              <option value="date-asc">Data (mais antiga)</option>
              <option value="amount-desc">Maior valor</option>
              <option value="amount-asc">Menor valor</option>
              <option value="description-asc">Estabelecimento (A–Z)</option>
            </select>
          </div>
        </div>

        {(indicator === 'fatura-atual' || indicator === 'proxima-fatura') && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
            <div>
              <label className="block text-[11px] font-medium text-[#64748B] dark:text-slate-300 mb-1">
                Tipo de lançamento
              </label>
              <select
                aria-label="Filtrar por tipo de lançamento"
                value={kindFilter}
                onChange={(e) => setKindFilter(e.target.value as CardEntryKind | 'ALL')}
                className="w-full min-h-10 px-2.5 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-white/15 bg-white dark:bg-[#0B1252] text-xs text-[#0F172A] dark:text-white"
              >
                <option value="ALL">Todos os tipos</option>
                <option value="PURCHASE">Compra à vista</option>
                <option value="INSTALLMENT">Parcelada</option>
                <option value="FEE">Tarifa / Encargo</option>
                <option value="REVERSAL">Estorno / Crédito</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#64748B] dark:text-slate-300 mb-1">
                Situação
              </label>
              <select
                aria-label="Filtrar por situação"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as TransactionStatus | 'ALL')}
                className="w-full min-h-10 px-2.5 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-white/15 bg-white dark:bg-[#0B1252] text-xs text-[#0F172A] dark:text-white"
              >
                <option value="ALL">Todas situações</option>
                <option value="CONFIRMED">Confirmada</option>
                <option value="PENDING">Pendente</option>
                <option value="PLANNED">Prevista</option>
              </select>
            </div>
          </div>
        )}
        </div>
        )}
      </div>

      {/* TABLE 1: FATURA ATUAL */}
      {indicator === 'fatura-atual' && currentInvoiceDetail && (
        <>
          <div className="sf-card overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2E8F0] dark:border-white/10 flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-bold text-[#0F172A] dark:text-white">
                Lançamentos da fatura ({currentInvoiceDetail.items.length})
              </h2>
              <span className="text-xs text-[#64748B] dark:text-slate-400">
                Ciclo {formatCycleYmLabel(currentInvoiceDetail.openCycleYm)}
              </span>
            </div>

            {currentInvoiceDetail.items.length === 0 ? (
              <div className="p-6 text-center text-xs sm:text-sm text-[#64748B] dark:text-slate-300">
                Nenhum lançamento encontrado na fatura atual para os filtros aplicados.
              </div>
            ) : (
              <>
                <div className="md:hidden divide-y divide-[#F1F5F9] dark:divide-white/10">
                  {currentInvoiceDetail.items.map((item) => {
                    const isExpanded = Boolean(expandedItemIds[item.transaction.id]);
                    return (
                      <div key={item.transaction.id} className="min-w-0">
                        <button
                          type="button"
                          onClick={() => toggleItemExpanded(item.transaction.id)}
                          aria-expanded={isExpanded}
                          className="w-full min-h-[50px] text-left px-3.5 py-2.5 flex items-center justify-between gap-2.5 hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-semibold text-[#0F172A] dark:text-white truncate">
                              {item.establishment}
                            </div>
                            <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5 truncate">
                              {formatDateBR(item.purchaseDate)}
                              {item.installmentLabel !== 'À vista' ? ` · ${item.installmentLabel}` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className={`font-money text-sm font-bold ${amountToneText(item)}`}>
                              {formatSignedMoney(item)}
                            </span>
                            <ChevronDown
                              size={14}
                              className={`text-[#94A3B8] transition-transform ${
                                isExpanded ? 'rotate-180' : ''
                              }`}
                            />
                          </div>
                        </button>

                        {isExpanded && (
                          <div className="px-3.5 pb-3 pt-2 bg-[#F8FAFC] dark:bg-white/[0.03] border-t border-[#F1F5F9] dark:border-white/10 text-xs space-y-2">
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <span className="text-[10px] uppercase tracking-wide text-[#64748B] dark:text-slate-400 block">
                                  Tipo
                                </span>
                                <span className="font-semibold text-[#0F172A] dark:text-white">
                                  {item.kindLabel}
                                </span>
                              </div>
                              <div>
                                <span className="text-[10px] uppercase tracking-wide text-[#64748B] dark:text-slate-400 block">
                                  Categoria
                                </span>
                                <span className="font-semibold text-[#0F172A] dark:text-white">
                                  {item.transaction.category}
                                </span>
                              </div>
                              <div>
                                <span className="text-[10px] uppercase tracking-wide text-[#64748B] dark:text-slate-400 block">
                                  Parcela
                                </span>
                                <span className="font-money font-semibold text-[#0F172A] dark:text-white">
                                  {item.installmentLabel}
                                </span>
                              </div>
                              <div>
                                <span className="text-[10px] uppercase tracking-wide text-[#64748B] dark:text-slate-400 block">
                                  Situação
                                </span>
                                <span className={`font-semibold ${statusToneText(item)}`}>
                                  {item.statusLabel}
                                </span>
                              </div>
                            </div>
                            {onEditTransaction && (
                              <button
                                type="button"
                                onClick={() => onEditTransaction(item.transaction)}
                                className="w-full min-h-[40px] px-3 rounded-xl border border-[#CBD5E1] dark:border-white/15 bg-white dark:bg-[#0B1252] text-xs font-semibold text-[#0F172A] dark:text-white flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <Pencil size={13} /> Editar lançamento
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="bg-[#F8FAFC] dark:bg-white/5 text-[#64748B] dark:text-slate-300 border-b border-[#E2E8F0] dark:border-white/10">
                        <th className="py-3 px-4 font-semibold">Data</th>
                        <th className="py-3 px-4 font-semibold">Estabelecimento</th>
                        <th className="py-3 px-4 font-semibold">Tipo</th>
                        <th className="py-3 px-4 font-semibold">Categoria</th>
                        <th className="py-3 px-4 font-semibold">Parcela</th>
                        <th className="py-3 px-4 font-semibold text-right">Valor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9] dark:divide-white/10">
                      {currentInvoiceDetail.items.map((item) => (
                        <tr
                          key={item.transaction.id}
                          onClick={() => onEditTransaction?.(item.transaction)}
                          className={
                            onEditTransaction
                              ? 'hover:bg-slate-50 dark:hover:bg-white/5 transition-colors cursor-pointer'
                              : ''
                          }
                        >
                          <td className="py-3 px-4 font-money text-[#64748B] dark:text-slate-300 whitespace-nowrap">
                            {formatDateBR(item.purchaseDate)}
                          </td>
                          <td className="py-3 px-4 font-semibold text-[#0F172A] dark:text-white">
                            {item.establishment}
                          </td>
                          <td className="py-3 px-4 text-[#64748B] dark:text-slate-300">
                            {item.kindLabel}
                          </td>
                          <td className="py-3 px-4 text-[#0F172A] dark:text-slate-200">
                            {item.transaction.category}
                          </td>
                          <td className="py-3 px-4 font-money text-[#64748B] dark:text-slate-300">
                            {item.installmentLabel}
                          </td>
                          <td
                            className={`py-3 px-4 font-money font-bold text-right whitespace-nowrap ${amountToneText(item)}`}
                          >
                            {formatSignedMoney(item)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          {currentInvoiceDetail.identifiedPayments.length > 0 && (
            <div className="sf-card overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-white/10">
                <h3 className="font-display text-sm font-bold text-[#0F172A] dark:text-white">
                  Pagamentos identificados na fatura (não somados como compra)
                </h3>
              </div>
              <div className="divide-y divide-[#F1F5F9] dark:divide-white/10">
                {currentInvoiceDetail.identifiedPayments.map((pay) => (
                  <div
                    key={pay.transaction.id}
                    className="px-5 py-3 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#0F172A] dark:text-white truncate">
                        {pay.transaction.description}
                      </div>
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">
                        {formatDateBR(pay.purchaseDate)} · {pay.statusLabel}
                      </div>
                    </div>
                    <strong className="font-money font-bold text-[#059669] dark:text-[#10B981] shrink-0">
                      {formatarValor(pay.amount, hideValues)}
                    </strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* TABLE 2: PREVISÃO PRÓXIMA FATURA */}
      {indicator === 'proxima-fatura' && nextInvoiceDetail && (
        <div className="sf-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-white/10 flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-[#0F172A] dark:text-white">
              Lançamentos previstos para {nextInvoiceDetail.referenceMonthLabel} (
              {nextInvoiceDetail.items.length})
            </h2>
            <span className="text-xs text-[#64748B] dark:text-slate-400">
              Fechamento {formatDateBR(nextInvoiceDetail.closingDate)}
            </span>
          </div>

          {nextInvoiceDetail.items.length === 0 ? (
            <div className="p-6 text-center text-xs sm:text-sm text-[#64748B] dark:text-slate-300">
              Nenhum lançamento ou parcela prevista para {nextInvoiceDetail.referenceMonthLabel}{' '}
              com os filtros atuais.
            </div>
          ) : (
            <>
              <div className="md:hidden divide-y divide-[#F1F5F9] dark:divide-white/10">
                {nextInvoiceDetail.items.map((item) => {
                  const isExpanded = Boolean(expandedItemIds[item.transaction.id]);
                  return (
                    <div key={item.transaction.id} className="min-w-0">
                      <button
                        type="button"
                        onClick={() => toggleItemExpanded(item.transaction.id)}
                        aria-expanded={isExpanded}
                        className="w-full min-h-[50px] text-left px-3.5 py-2.5 flex items-center justify-between gap-2.5 hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold text-[#0F172A] dark:text-white truncate">
                            {item.establishment}
                          </div>
                          <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5 truncate">
                            {formatDateBR(item.postingDate)} · {item.installmentLabel}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className={`font-money text-sm font-bold ${amountToneText(item)}`}>
                            {formatSignedMoney(item)}
                          </span>
                          <ChevronDown
                            size={14}
                            className={`text-[#94A3B8] transition-transform ${
                              isExpanded ? 'rotate-180' : ''
                            }`}
                          />
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="px-3.5 pb-3 pt-2 bg-[#F8FAFC] dark:bg-white/[0.03] border-t border-[#F1F5F9] dark:border-white/10 text-xs space-y-2">
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <span className="text-[10px] uppercase tracking-wide text-[#64748B] dark:text-slate-400 block">
                                Categoria
                              </span>
                              <span className="font-semibold text-[#0F172A] dark:text-white">
                                {item.transaction.category}
                              </span>
                            </div>
                            <div>
                              <span className="text-[10px] uppercase tracking-wide text-[#64748B] dark:text-slate-400 block">
                                Situação
                              </span>
                              <span className={`font-semibold ${statusToneText(item)}`}>
                                {item.statusLabel}
                              </span>
                            </div>
                            <div className="col-span-2">
                              <span className="text-[10px] uppercase tracking-wide text-[#64748B] dark:text-slate-400 block">
                                Data da compra
                              </span>
                              <span className="font-money font-semibold text-[#0F172A] dark:text-white">
                                {formatDateBR(item.purchaseDate)}
                              </span>
                            </div>
                          </div>
                          {onEditTransaction && (
                            <button
                              type="button"
                              onClick={() => onEditTransaction(item.transaction)}
                              className="w-full min-h-[40px] px-3 rounded-xl border border-[#CBD5E1] dark:border-white/15 bg-white dark:bg-[#0B1252] text-xs font-semibold text-[#0F172A] dark:text-white flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Pencil size={13} /> Editar lançamento
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="bg-[#F8FAFC] dark:bg-white/5 text-[#64748B] dark:text-slate-300 border-b border-[#E2E8F0] dark:border-white/10">
                      <th className="py-3 px-4 font-semibold">Data prevista</th>
                      <th className="py-3 px-4 font-semibold">Estabelecimento</th>
                      <th className="py-3 px-4 font-semibold">Parcela</th>
                      <th className="py-3 px-4 font-semibold text-right">Valor</th>
                      <th className="py-3 px-4 font-semibold">Situação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9] dark:divide-white/10">
                    {nextInvoiceDetail.items.map((item) => (
                      <tr
                        key={item.transaction.id}
                        onClick={() => onEditTransaction?.(item.transaction)}
                        className={
                          onEditTransaction
                            ? 'hover:bg-slate-50 dark:hover:bg-white/5 transition-colors cursor-pointer'
                            : ''
                        }
                      >
                        <td className="py-3 px-4 font-money text-[#64748B] dark:text-slate-300 whitespace-nowrap">
                          {formatDateBR(item.postingDate)}
                        </td>
                        <td className="py-3 px-4 font-semibold text-[#0F172A] dark:text-white">
                          <div>{item.establishment}</div>
                          <div className="text-[11px] font-normal text-[#64748B] dark:text-slate-400">
                            {item.transaction.category} · Compra em {formatDateBR(item.purchaseDate)}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-money text-[#64748B] dark:text-slate-300">
                          {item.installmentLabel}
                        </td>
                        <td
                          className={`py-3 px-4 font-money font-bold text-right whitespace-nowrap ${amountToneText(item)}`}
                        >
                          {formatSignedMoney(item)}
                        </td>
                        <td className={`py-3 px-4 font-semibold ${statusToneText(item)}`}>
                          {item.statusLabel}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* TABLE 3: COMPRAS À VISTA */}
      {indicator === 'compras-a-vista' && cashPurchasesDetail && (
        <div className="sf-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-white/10 flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-[#0F172A] dark:text-white">
              Compras à vista ({cashPurchasesDetail.count})
            </h2>
            <span className="font-money text-xs font-bold text-[#0F172A] dark:text-white">
              {formatarValor(cashPurchasesDetail.totalAmount, hideValues)}
            </span>
          </div>

          {cashPurchasesDetail.items.length === 0 ? (
            <div className="p-6 text-center text-xs sm:text-sm text-[#64748B] dark:text-slate-300">
              Nenhuma compra à vista encontrada para os filtros aplicados.
            </div>
          ) : (
            <>
              <div className="md:hidden divide-y divide-[#F1F5F9] dark:divide-white/10">
                {cashPurchasesDetail.items.map((item) => {
                  const isExpanded = Boolean(expandedItemIds[item.transaction.id]);
                  return (
                    <div key={item.transaction.id} className="min-w-0">
                      <button
                        type="button"
                        onClick={() => toggleItemExpanded(item.transaction.id)}
                        aria-expanded={isExpanded}
                        className="w-full min-h-[50px] text-left px-3.5 py-2.5 flex items-center justify-between gap-2.5 hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold text-[#0F172A] dark:text-white truncate">
                            {item.establishment}
                          </div>
                          <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5 truncate">
                            {formatDateBR(item.purchaseDate)}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="font-money text-sm font-bold text-[#0F172A] dark:text-white">
                            {formatarValor(item.amount, hideValues)}
                          </span>
                          <ChevronDown
                            size={14}
                            className={`text-[#94A3B8] transition-transform ${
                              isExpanded ? 'rotate-180' : ''
                            }`}
                          />
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="px-3.5 pb-3 pt-2 bg-[#F8FAFC] dark:bg-white/[0.03] border-t border-[#F1F5F9] dark:border-white/10 text-xs space-y-2">
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <span className="text-[10px] uppercase tracking-wide text-[#64748B] dark:text-slate-400 block">
                                Categoria
                              </span>
                              <span className="font-semibold text-[#0F172A] dark:text-white">
                                {item.transaction.category}
                              </span>
                            </div>
                            <div>
                              <span className="text-[10px] uppercase tracking-wide text-[#64748B] dark:text-slate-400 block">
                                Situação
                              </span>
                              <span className={`font-semibold ${statusToneText(item)}`}>
                                {item.statusLabel}
                              </span>
                            </div>
                          </div>
                          {onEditTransaction && (
                            <button
                              type="button"
                              onClick={() => onEditTransaction(item.transaction)}
                              className="w-full min-h-[40px] px-3 rounded-xl border border-[#CBD5E1] dark:border-white/15 bg-white dark:bg-[#0B1252] text-xs font-semibold text-[#0F172A] dark:text-white flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Pencil size={13} /> Editar lançamento
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="bg-[#F8FAFC] dark:bg-white/5 text-[#64748B] dark:text-slate-300 border-b border-[#E2E8F0] dark:border-white/10">
                      <th className="py-3 px-4 font-semibold">Data</th>
                      <th className="py-3 px-4 font-semibold">Estabelecimento</th>
                      <th className="py-3 px-4 font-semibold">Categoria</th>
                      <th className="py-3 px-4 font-semibold text-right">Valor</th>
                      <th className="py-3 px-4 font-semibold">Situação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9] dark:divide-white/10">
                    {cashPurchasesDetail.items.map((item) => (
                      <tr
                        key={item.transaction.id}
                        onClick={() => onEditTransaction?.(item.transaction)}
                        className={
                          onEditTransaction
                            ? 'hover:bg-slate-50 dark:hover:bg-white/5 transition-colors cursor-pointer'
                            : ''
                        }
                      >
                        <td className="py-3 px-4 font-money text-[#64748B] dark:text-slate-300 whitespace-nowrap">
                          {formatDateBR(item.purchaseDate)}
                        </td>
                        <td className="py-3 px-4 font-semibold text-[#0F172A] dark:text-white">
                          {item.establishment}
                        </td>
                        <td className="py-3 px-4 text-[#0F172A] dark:text-slate-200">
                          {item.transaction.category}
                        </td>
                        <td className="py-3 px-4 font-money font-bold text-right text-[#0F172A] dark:text-white whitespace-nowrap">
                          {formatarValor(item.amount, hideValues)}
                        </td>
                        <td className={`py-3 px-4 font-semibold ${statusToneText(item)}`}>
                          {item.statusLabel}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* TABLE 4: COMPRAS PARCELADAS + EXPANDABLE INSTALLMENT SCHEDULE */}
      {indicator === 'compras-parceladas' && installmentPlansDetail && (
        <div className="sf-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-white/10 flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-[#0F172A] dark:text-white">
              Compras parceladas ({installmentPlansDetail.plans.length})
            </h2>
            <span className="font-money text-xs font-bold text-[#0F172A] dark:text-white">
              Parcelas filtradas:{' '}
              {formatarValor(installmentPlansDetail.filteredInstallmentsTotalAmount, hideValues)}
            </span>
          </div>

          {installmentPlansDetail.plans.length === 0 ? (
            <div className="p-6 text-center text-xs sm:text-sm text-[#64748B] dark:text-slate-300">
              Nenhuma compra parcelada encontrada para os filtros aplicados.
            </div>
          ) : (
            <div className="divide-y divide-[#F1F5F9] dark:divide-white/10">
              <div className="hidden md:grid md:grid-cols-12 gap-3 px-5 py-3 bg-[#F8FAFC] dark:bg-white/5 text-xs font-semibold text-[#64748B] dark:text-slate-300">
                <div className="col-span-5">Estabelecimento / Compra</div>
                <div className="col-span-2">Parcela</div>
                <div className="col-span-2 text-right">Valor da parcela</div>
                <div className="col-span-1 text-center">Restantes</div>
                <div className="col-span-2 text-right">Próxima cobrança</div>
              </div>

              {installmentPlansDetail.plans.map((plan: InstallmentPlanGroup) => {
                const isExpanded = Boolean(expandedPlanKeys[plan.groupKey]);
                return (
                  <div key={plan.groupKey} className="min-w-0">
                    <button
                      type="button"
                      onClick={() => togglePlanExpanded(plan.groupKey)}
                      aria-expanded={isExpanded}
                      className="w-full text-left px-4 sm:px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors cursor-pointer"
                    >
                      <div className="md:hidden flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-bold text-[#0F172A] dark:text-white truncate">
                            {plan.establishment}
                          </div>
                          <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">
                            Parcela {String(plan.currentInstallment).padStart(2, '0')}/
                            {String(plan.totalInstallments).padStart(2, '0')} · Restam{' '}
                            {plan.remainingInstallments} · Próx.: {plan.nextBillingLabel}
                          </div>
                          <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">
                            Total compra{' '}
                            <span className="font-money font-semibold text-[#0F172A] dark:text-slate-200">
                              {formatarValor(plan.totalPurchaseAmount, hideValues)}
                            </span>{' '}
                            · Comprometido{' '}
                            <span className="font-money font-semibold text-amber-600 dark:text-amber-300">
                              {formatarValor(plan.committedRemainingAmount, hideValues)}
                            </span>
                          </div>
                        </div>
                        <div className="text-right shrink-0 flex flex-col items-end gap-1">
                          <span className="font-money text-sm font-extrabold text-[#0F172A] dark:text-white">
                            {formatarValor(plan.installmentAmount, hideValues)}
                          </span>
                          <ChevronDown
                            size={14}
                            className={`text-[#64748B] transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                          />
                        </div>
                      </div>

                      <div className="hidden md:grid md:grid-cols-12 gap-3 items-center text-xs">
                        <div className="col-span-5 min-w-0">
                          <div className="flex items-center gap-2">
                            <ChevronDown
                              size={14}
                              className={`text-[#64748B] shrink-0 transition-transform ${
                                isExpanded ? 'rotate-180' : ''
                              }`}
                            />
                            <span className="font-bold text-[#0F172A] dark:text-white truncate">
                              {plan.establishment}
                            </span>
                          </div>
                          <div className="pl-5 text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">
                            Compra em {formatDateBR(plan.purchaseDate)} · {plan.category} · Total
                            compra{' '}
                            <span className="font-money font-semibold text-[#0F172A] dark:text-slate-200">
                              {formatarValor(plan.totalPurchaseAmount, hideValues)}
                            </span>
                            {plan.isTotalPurchaseEstimated ? ' (est.)' : ''} · Pago{' '}
                            <span className="font-money text-[#059669] dark:text-[#10B981]">
                              {formatarValor(plan.paidTotalAmount, hideValues)}
                            </span>{' '}
                            · Comprometido{' '}
                            <span className="font-money text-amber-600 dark:text-amber-300">
                              {formatarValor(plan.committedRemainingAmount, hideValues)}
                            </span>
                          </div>
                        </div>
                        <div className="col-span-2 font-money font-semibold text-[#0F172A] dark:text-slate-200">
                          {String(plan.currentInstallment).padStart(2, '0')}/
                          {String(plan.totalInstallments).padStart(2, '0')} · {plan.planStatusLabel}
                        </div>
                        <div className="col-span-2 font-money font-bold text-right text-[#0F172A] dark:text-white">
                          {formatarValor(plan.installmentAmount, hideValues)}
                        </div>
                        <div className="col-span-1 font-money text-center text-[#64748B] dark:text-slate-300">
                          {plan.remainingInstallments}
                        </div>
                        <div className="col-span-2 font-money text-right font-semibold text-[#0F172A] dark:text-slate-200">
                          {plan.nextBillingLabel}
                        </div>
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="px-4 sm:px-6 pb-4 pt-2 bg-[#F8FAFC] dark:bg-white/[0.03] border-t border-[#E2E8F0] dark:border-white/10">
                        <div className="text-[11px] font-bold text-[#0F172A] dark:text-white mb-2">
                          Cronograma completo de parcelas — {plan.establishment}
                        </div>
                        <div className="md:hidden divide-y divide-[#F1F5F9] dark:divide-white/10 rounded-xl border border-[#E2E8F0] dark:border-white/10 bg-white dark:bg-[#0B1252]">
                          {plan.schedule.map((entry) => {
                            const statusCls =
                              entry.statusLabel === 'Paga / Confirmada'
                                ? 'text-[#059669] dark:text-[#10B981]'
                                : entry.statusLabel === 'Na fatura atual'
                                  ? 'text-[#0F172A] dark:text-white'
                                  : 'text-amber-600 dark:text-amber-300';
                            const canEditEntry = Boolean(entry.transaction && onEditTransaction);
                            return (
                              <div
                                key={`${plan.groupKey}-m-${entry.installmentNumber}`}
                                onClick={() => {
                                  if (entry.transaction && onEditTransaction) {
                                    onEditTransaction(entry.transaction);
                                  }
                                }}
                                className={`px-3 py-2.5 flex items-center justify-between gap-2 text-[11px] ${
                                  canEditEntry ? 'active:bg-slate-50 dark:active:bg-white/5 cursor-pointer' : ''
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 font-semibold text-[#0F172A] dark:text-white">
                                    <span className="font-money font-bold">{entry.installmentLabel}</span>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-money text-[#64748B] dark:text-slate-300 truncate">
                                      {formatCycleYmLabel(entry.cycleYm)}
                                    </span>
                                  </div>
                                  <div className="text-[10px] text-[#64748B] dark:text-slate-400 mt-0.5">
                                    Venc. <span className="font-money">{formatDateBR(entry.dueDate)}</span>
                                    <span aria-hidden="true"> · </span>
                                    <span className={`font-semibold ${statusCls}`}>
                                      {entry.statusLabel}
                                      {!entry.isRecorded ? ' (proj.)' : ''}
                                    </span>
                                  </div>
                                </div>
                                <span className="font-money font-bold text-[#0F172A] dark:text-white shrink-0">
                                  {formatarValor(entry.amount, hideValues)}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                        <div className="hidden md:block overflow-x-auto rounded-xl border border-[#E2E8F0] dark:border-white/10 bg-white dark:bg-[#0B1252]">
                          <table className="w-full text-[11px] text-left">
                            <thead>
                              <tr className="border-b border-[#E2E8F0] dark:border-white/10 text-[#64748B] dark:text-slate-400">
                                <th className="py-2 px-3 font-semibold">Parcela</th>
                                <th className="py-2 px-3 font-semibold">Fatura</th>
                                <th className="py-2 px-3 font-semibold">Vencimento</th>
                                <th className="py-2 px-3 font-semibold text-right">Valor</th>
                                <th className="py-2 px-3 font-semibold">Situação</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#F1F5F9] dark:divide-white/10">
                              {plan.schedule.map((entry) => (
                                <tr
                                  key={`${plan.groupKey}-${entry.installmentNumber}`}
                                  onClick={() => {
                                    if (entry.transaction && onEditTransaction) {
                                      onEditTransaction(entry.transaction);
                                    }
                                  }}
                                  className={
                                    entry.transaction && onEditTransaction
                                      ? 'hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer'
                                      : ''
                                  }
                                >
                                  <td className="py-2 px-3 font-money font-bold text-[#0F172A] dark:text-white">
                                    {entry.installmentLabel}
                                  </td>
                                  <td className="py-2 px-3 font-money text-[#64748B] dark:text-slate-300">
                                    {formatCycleYmLabel(entry.cycleYm)}
                                  </td>
                                  <td className="py-2 px-3 font-money text-[#64748B] dark:text-slate-300">
                                    {formatDateBR(entry.dueDate)}
                                  </td>
                                  <td className="py-2 px-3 font-money font-bold text-right text-[#0F172A] dark:text-white">
                                    {formatarValor(entry.amount, hideValues)}
                                  </td>
                                  <td
                                    className={`py-2 px-3 font-semibold ${
                                      entry.statusLabel === 'Paga / Confirmada'
                                        ? 'text-[#059669] dark:text-[#10B981]'
                                        : entry.statusLabel === 'Na fatura atual'
                                          ? 'text-[#0F172A] dark:text-white'
                                          : 'text-amber-600 dark:text-amber-300'
                                    }`}
                                  >
                                    {entry.statusLabel}
                                    {!entry.isRecorded ? ' (projeção)' : ''}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
