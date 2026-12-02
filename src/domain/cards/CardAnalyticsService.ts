import type { CardInvoice, CreditCard, Transaction } from '../../types';
import { isCardBillPaymentTransaction } from '../accounts/BalanceCalculator';
import {
  filterTransactions,
  groupExpensesByCategory,
  type ExpenseCategoryItem,
  type FinanceFilters,
} from '../finance/FinanceConsolidationService';
import { cents, fromCents, getTransactionAmountCents, toCents } from '../money/money';
import {
  addMonthsToYm,
  CARD_ENTRY_KIND_LABELS,
  classifyCardTransactionKind,
  getEffectiveCardTxCycleYm,
  type CardEntryKind,
} from './CardLedgerService';
import {
  computeCardCycleInvoiceAmountCents,
  resolveOpenBillingCycle,
} from './CardInvoiceService';

export interface CardLimitAnalysis {
  totalLimit: number;
  usedLimit: number;
  availableLimit: number;
  usagePercentage: number;
  isNearLimit: boolean;
}

export interface CardMonthlyPoint {
  ym: string;
  label: string;
  totalSpent: number;
  cashSpent: number;
  installmentSpent: number;
}

export interface CardEntryTypeBreakdownItem {
  kind: CardEntryKind;
  label: string;
  totalAmount: number;
  count: number;
  percentage: number;
}

export interface CardAnalyticsResult {
  card: CreditCard;
  limitAnalysis: CardLimitAnalysis;
  currentBillAmount: number;
  nextBillEstimate: number;
  totalPurchasesFiltered: number;
  cashPurchasesTotal: number;
  installmentPurchasesTotal: number;
  reversalsTotal: number;
  installmentCount: number;
  purchasesCount: number;
  openCycleYm: string;
  closingDate: string;
  dueDate: string;
  nextClosingDate?: string;
  activeInvoice?: CardInvoice;
  expensesByCategory: ExpenseCategoryItem[];
  spendingByType: CardEntryTypeBreakdownItem[];
  monthlySeries: CardMonthlyPoint[];
  purchases: Transaction[];
  billPayments: Transaction[];
}

const MONTH_SHORT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

export function calculateCardLimit(totalLimit: number, usedLimit: number): CardLimitAnalysis {
  const safeTotal = Math.max(0, Number.isFinite(totalLimit) ? totalLimit : 0);
  const safeUsed = Math.max(0, Number.isFinite(usedLimit) ? usedLimit : 0);
  const available = Math.max(0, Number((safeTotal - safeUsed).toFixed(2)));
  const usagePercentage = safeTotal > 0 ? Number(((safeUsed / safeTotal) * 100).toFixed(1)) : 0;

  return {
    totalLimit: safeTotal,
    usedLimit: safeUsed,
    availableLimit: available,
    usagePercentage,
    isNearLimit: usagePercentage >= 80,
  };
}

function isInstallmentTx(tx: Transaction): boolean {
  return (
    classifyCardTransactionKind(tx) === 'INSTALLMENT' ||
    (typeof tx.installmentTotal === 'number' && tx.installmentTotal > 1)
  );
}

export function calculateCardAnalytics(
  card: CreditCard,
  allTransactions: readonly Transaction[],
  filters: FinanceFilters = {},
  invoices: readonly CardInvoice[] = [],
  referenceDate?: string
): CardAnalyticsResult {
  const cardAllTx = allTransactions.filter(
    (t) =>
      t.status !== 'CANCELLED' &&
      (t.creditCardId === card.id || t.accountId === card.id)
  );

  const openCycleInfo = resolveOpenBillingCycle(card, invoices, cardAllTx, referenceDate);
  const openCycleYm = openCycleInfo.cycleYm;
  const nextCycleYm = addMonthsToYm(openCycleYm, 1).ym;
  const activeInvoice = openCycleInfo.activeInvoice;

  // Separate consumption charges/reversals vs bill payments (never mix bill payment as spend!)
  const billPayments = cardAllTx
    .filter((t) => isCardBillPaymentTransaction(t))
    .sort((a, b) => b.date.localeCompare(a.date));

  const nonPaymentTxs = cardAllTx.filter(
    (t) => !isCardBillPaymentTransaction(t) && !t.isInternalTransfer
  );

  const hasExplicitDateFilter = Boolean(filters.startDate || filters.endDate);

  // When no explicit date filter is active, exclude future PLANNED/PENDING cycles (> openCycleYm)
  // so KPI totals reflect actual/current purchases while future installments stay in nextBillEstimate/limit.
  const allPurchases = nonPaymentTxs.filter((t) => {
    if (t.direction !== 'EXPENSE' || t.cardEntryKind === 'REVERSAL') return false;
    if (!hasExplicitDateFilter) {
      const cycleYm = getEffectiveCardTxCycleYm(card, t);
      if (cycleYm > openCycleYm && (t.status === 'PENDING' || t.status === 'PLANNED')) {
        return false;
      }
    }
    return true;
  });

  const filteredPurchases = filterTransactions([...allPurchases], {
    ...filters,
    accountId: undefined,
    cardId: undefined,
  }).sort((a, b) => b.date.localeCompare(a.date));

  const filteredReversals = filterTransactions(
    nonPaymentTxs.filter((t) => t.direction === 'INCOME' || t.cardEntryKind === 'REVERSAL'),
    {
      ...filters,
      accountId: undefined,
      cardId: undefined,
    }
  );
  const reversalsCents = filteredReversals.reduce(
    (sum, t) => sum + (getTransactionAmountCents(t) as number),
    0
  );

  let cashCents = 0;
  let installmentCents = 0;
  let feeCents = 0;
  let cashCount = 0;
  let installmentCount = 0;
  let feeCount = 0;

  for (const tx of filteredPurchases) {
    const amt = getTransactionAmountCents(tx) as number;
    const kind = classifyCardTransactionKind(tx);
    if (kind === 'INSTALLMENT' || isInstallmentTx(tx)) {
      installmentCents += amt;
      installmentCount += 1;
    } else if (kind === 'FEE') {
      feeCents += amt;
      feeCount += 1;
      cashCents += amt;
    } else {
      cashCents += amt;
      cashCount += 1;
    }
  }

  // Next billing cycle forecast: includes PENDING, PLANNED, and any charges mapped to nextCycleYm
  let nextBillCents = 0;
  for (const tx of nonPaymentTxs) {
    const cycleKey = getEffectiveCardTxCycleYm(card, tx);
    if (cycleKey !== nextCycleYm) continue;
    const amt = getTransactionAmountCents(tx) as number;
    if (tx.cardEntryKind === 'REVERSAL' || tx.direction === 'INCOME') {
      nextBillCents -= amt;
    } else {
      nextBillCents += amt;
    }
  }
  nextBillCents = Math.max(0, nextBillCents);

  // Current bill calculation from CardInvoice + cycle transactions (or legacy fallback)
  let currentBillCents = 0;
  if (openCycleInfo.hasLedgerItemsInCycle) {
    const ledgerCents = computeCardCycleInvoiceAmountCents(
      card,
      openCycleYm,
      cardAllTx
    ) as number;
    const paidCents = activeInvoice
      ? ((activeInvoice.paidAmountCents ?? toCents(activeInvoice.paidAmount)) as number)
      : 0;
    currentBillCents =
      activeInvoice?.status === 'PAID' ? 0 : Math.max(0, ledgerCents - paidCents);
  } else if (activeInvoice) {
    const totalCents = (activeInvoice.totalAmountCents ??
      toCents(activeInvoice.totalAmount)) as number;
    const paidCents = (activeInvoice.paidAmountCents ??
      toCents(activeInvoice.paidAmount)) as number;
    currentBillCents =
      activeInvoice.status === 'PAID' ? 0 : Math.max(0, totalCents - paidCents);
  } else {
    currentBillCents =
      card.status === 'PAID' ? 0 : Math.max(0, toCents(card.currentInvoiceAmount) as number);
  }

  // Future committed installments across cycles > openCycleYm
  const futureInstallmentsCents = nonPaymentTxs
    .filter((t) => {
      if (t.direction !== 'EXPENSE' || t.cardEntryKind === 'REVERSAL') return false;
      const cycleKey = getEffectiveCardTxCycleYm(card, t);
      return cycleKey > openCycleYm && (t.status === 'PENDING' || t.status === 'PLANNED');
    })
    .reduce((sum, t) => sum + (getTransactionAmountCents(t) as number), 0);

  const effectiveTotalLimit =
    activeInvoice?.creditLimit && activeInvoice.creditLimit > 0
      ? activeInvoice.creditLimit
      : card.limit;

  const computedUsedCents = currentBillCents + futureInstallmentsCents;
  let usedLimitCents = computedUsedCents;
  if (activeInvoice?.usedLimit && activeInvoice.usedLimit > 0) {
    const reportedUsedCents = (activeInvoice.usedLimitCents ??
      toCents(activeInvoice.usedLimit)) as number;
    const paidCents = (activeInvoice.paidAmountCents ??
      toCents(activeInvoice.paidAmount)) as number;
    if (activeInvoice.status === 'PAID') {
      usedLimitCents = Math.max(0, futureInstallmentsCents);
    } else {
      usedLimitCents = Math.max(reportedUsedCents - paidCents, computedUsedCents);
    }
  }

  const limitAnalysis = calculateCardLimit(
    effectiveTotalLimit,
    fromCents(cents(usedLimitCents))
  );

  // Group monthlySeries by effective billingCycleYm (prevents ghost months from purchaseDate!)
  const byCycle = new Map<string, { cash: number; installment: number }>();
  for (const tx of nonPaymentTxs) {
    const ym = getEffectiveCardTxCycleYm(card, tx);
    if (!/^\d{4}-\d{2}$/.test(ym)) continue;
    const curr = byCycle.get(ym) || { cash: 0, installment: 0 };
    const amt = getTransactionAmountCents(tx) as number;
    const kind = classifyCardTransactionKind(tx);
    if (kind === 'REVERSAL' || tx.direction === 'INCOME') {
      curr.cash = Math.max(0, curr.cash - amt);
    } else if (kind === 'INSTALLMENT' || isInstallmentTx(tx)) {
      curr.installment += amt;
    } else {
      curr.cash += amt;
    }
    byCycle.set(ym, curr);
  }

  const monthlySeries: CardMonthlyPoint[] = Array.from(byCycle.keys())
    .sort()
    .map((ym) => {
      const m = byCycle.get(ym)!;
      const mIdx = Number(ym.slice(5, 7)) - 1;
      return {
        ym,
        label: `${MONTH_SHORT[mIdx] || ym.slice(5, 7)}/${ym.slice(2, 4)}`,
        totalSpent: fromCents(cents(m.cash + m.installment)),
        cashSpent: fromCents(cents(m.cash)),
        installmentSpent: fromCents(cents(m.installment)),
      };
    });

  const grossFilteredCents = cashCents + installmentCents;
  const typeRows: Array<{ kind: CardEntryKind; amountCents: number; count: number }> = [
    { kind: 'PURCHASE', amountCents: Math.max(0, cashCents - feeCents), count: cashCount },
    { kind: 'INSTALLMENT', amountCents: installmentCents, count: installmentCount },
    { kind: 'FEE', amountCents: feeCents, count: feeCount },
    { kind: 'REVERSAL', amountCents: reversalsCents, count: filteredReversals.length },
  ];
  const spendingByType: CardEntryTypeBreakdownItem[] = typeRows
    .filter((row) => row.amountCents > 0)
    .map((row) => ({
      kind: row.kind,
      label: CARD_ENTRY_KIND_LABELS[row.kind],
      totalAmount: fromCents(cents(row.amountCents)),
      count: row.count,
      percentage:
        grossFilteredCents > 0
          ? Number(((row.amountCents / grossFilteredCents) * 100).toFixed(1))
          : 0,
    }));

  return {
    card,
    limitAnalysis,
    currentBillAmount: fromCents(cents(currentBillCents)),
    nextBillEstimate: fromCents(cents(nextBillCents)),
    totalPurchasesFiltered: fromCents(cents(cashCents + installmentCents)),
    cashPurchasesTotal: fromCents(cents(cashCents)),
    installmentPurchasesTotal: fromCents(cents(installmentCents)),
    reversalsTotal: fromCents(cents(reversalsCents)),
    installmentCount,
    purchasesCount: filteredPurchases.length,
    openCycleYm,
    closingDate: openCycleInfo.closingDate,
    dueDate: openCycleInfo.dueDate,
    nextClosingDate: openCycleInfo.nextClosingDate,
    activeInvoice,
    expensesByCategory: groupExpensesByCategory(filteredPurchases),
    spendingByType,
    monthlySeries,
    purchases: filteredPurchases,
    billPayments,
  };
}
