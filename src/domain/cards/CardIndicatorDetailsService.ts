import type { CardInvoice, CreditCard, Transaction, TransactionStatus } from '../../types';
import { isCardBillPaymentTransaction } from '../accounts/BalanceCalculator';
import { filterTransactions, type FinanceFilters } from '../finance/FinanceConsolidationService';
import { cents, fromCents, getTransactionAmountCents, toCents, type MoneyCents } from '../money/money';
import { cleanEstablishmentName } from './CardInvoiceAuditorService';
import {
  computeCardCycleInvoiceAmountCents,
  resolveOpenBillingCycle,
} from './CardInvoiceService';
import {
  addMonthsToYm,
  CARD_ENTRY_KIND_LABELS,
  classifyCardTransactionKind,
  computeBillingCycleDates,
  computeCycleClosingAndDueForYm,
  getCardPostingDate,
  getCardPurchaseDate,
  getEffectiveCardTxCycleYm,
  parseCardInstallmentMarker,
  type CardEntryKind,
} from './CardLedgerService';

export interface CardDetailFilterParams extends FinanceFilters {
  kind?: CardEntryKind | 'ALL';
  statusFilter?: TransactionStatus | 'ALL';
  sortBy?: 'date' | 'amount' | 'description' | 'category';
  sortDir?: 'asc' | 'desc';
}

export interface CardDetailLedgerItem {
  transaction: Transaction;
  kind: CardEntryKind;
  kindLabel: string;
  establishment: string;
  purchaseDate: string;
  postingDate: string;
  cycleYm: string;
  installmentLabel: string;
  amountCents: MoneyCents;
  amount: number;
  signedAmountCents: MoneyCents;
  signedAmount: number;
  status: TransactionStatus;
  statusLabel: string;
}

export interface CurrentInvoiceDetailResult {
  card: CreditCard;
  openCycleYm: string;
  periodStart: string;
  closingDate: string;
  dueDate: string;
  nextClosingDate?: string;
  activeInvoice?: CardInvoice;
  hasLedgerItemsInCycle: boolean;
  invoiceTotalCents: MoneyCents;
  invoiceTotalAmount: number;
  grossInvoiceCents: MoneyCents;
  grossInvoiceAmount: number;
  purchasesTotalCents: MoneyCents;
  purchasesTotalAmount: number;
  cashPurchasesCents: MoneyCents;
  cashPurchasesAmount: number;
  installmentsTotalCents: MoneyCents;
  installmentsTotalAmount: number;
  feesTotalCents: MoneyCents;
  feesTotalAmount: number;
  reversalsTotalCents: MoneyCents;
  reversalsTotalAmount: number;
  paidAmountCents: MoneyCents;
  paidAmount: number;
  identifiedPaymentsTotalCents: MoneyCents;
  identifiedPaymentsTotalAmount: number;
  identifiedPayments: CardDetailLedgerItem[];
  allCycleItemsCount: number;
  items: CardDetailLedgerItem[];
  filteredNetCents: MoneyCents;
  filteredNetAmount: number;
  availableCategories: string[];
}

export interface NextInvoiceMerchantSummary {
  merchant: string;
  count: number;
  totalCents: MoneyCents;
  totalAmount: number;
  percentage: number;
}

export interface NextInvoiceForecastDetailResult {
  card: CreditCard;
  openCycleYm: string;
  targetCycleYm: string;
  referenceMonthLabel: string;
  closingDate: string;
  dueDate: string;
  availableFutureCycles: Array<{ ym: string; label: string; totalAmount: number; count: number }>;
  expectedTotalCents: MoneyCents;
  expectedTotalAmount: number;
  postClosingPurchasesCents: MoneyCents;
  postClosingPurchasesAmount: number;
  installmentsCents: MoneyCents;
  installmentsAmount: number;
  installmentsCount: number;
  reversalsCents: MoneyCents;
  reversalsAmount: number;
  confirmedByBankCents: MoneyCents;
  confirmedByBankAmount: number;
  plannedOrPendingCents: MoneyCents;
  plannedOrPendingAmount: number;
  merchantBreakdown: NextInvoiceMerchantSummary[];
  items: CardDetailLedgerItem[];
  filteredTotalCents: MoneyCents;
  filteredTotalAmount: number;
  availableCategories: string[];
}

export interface CashPurchasesDetailResult {
  card: CreditCard;
  openCycleYm: string;
  items: CardDetailLedgerItem[];
  count: number;
  totalCents: MoneyCents;
  totalAmount: number;
  averageCents: MoneyCents;
  averageAmount: number;
  availableCategories: string[];
}

export interface InstallmentScheduleEntry {
  installmentNumber: number;
  totalInstallments: number;
  installmentLabel: string;
  cycleYm: string;
  dueDate: string;
  postingDate: string;
  amountCents: MoneyCents;
  amount: number;
  statusLabel: 'Paga / Confirmada' | 'Na fatura atual' | 'Prevista' | 'Projetada';
  isRecorded: boolean;
  transaction?: Transaction;
}

export interface InstallmentPlanGroup {
  groupKey: string;
  establishment: string;
  category: string;
  purchaseDate: string;
  totalInstallments: number;
  currentInstallment: number;
  remainingInstallments: number;
  installmentAmountCents: MoneyCents;
  installmentAmount: number;
  totalPurchaseCents: MoneyCents;
  totalPurchaseAmount: number;
  isTotalPurchaseEstimated: boolean;
  paidTotalCents: MoneyCents;
  paidTotalAmount: number;
  committedRemainingCents: MoneyCents;
  committedRemainingAmount: number;
  nextBillingCycleYm: string | null;
  nextBillingLabel: string;
  planStatus: 'OPEN' | 'PLANNED' | 'COMPLETED';
  planStatusLabel: 'Em andamento' | 'Previsto' | 'Quitado';
  filteredItemsCount: number;
  filteredItemsTotalCents: MoneyCents;
  filteredItemsTotalAmount: number;
  schedule: InstallmentScheduleEntry[];
}

export interface InstallmentPlansDetailResult {
  card: CreditCard;
  openCycleYm: string;
  filteredInstallmentItemsCount: number;
  filteredInstallmentsTotalCents: MoneyCents;
  filteredInstallmentsTotalAmount: number;
  plans: InstallmentPlanGroup[];
  activePlansCount: number;
  totalCommittedRemainingCents: MoneyCents;
  totalCommittedRemainingAmount: number;
  totalPaidAcrossPlansCents: MoneyCents;
  totalPaidAcrossPlansAmount: number;
  availableCategories: string[];
}

const MONTH_PT_SHORT = [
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

export function formatCycleYmLabel(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return ym;
  const [y, m] = ym.split('-');
  const idx = Number(m) - 1;
  return `${MONTH_PT_SHORT[idx] || m}/${y}`;
}

export function cleanInstallmentEstablishment(description: string): string {
  const withoutParens = (description || '')
    .replace(/\s*\(\s*\d{1,2}\s*(?:\/|de)\s*\d{1,2}\s*\)\s*/gi, ' ')
    .replace(/\s*\bparc(?:ela)?\.?\s*\d{1,2}\s*(?:\/|de|-)\s*\d{1,2}\b\s*/gi, ' ')
    .replace(/\s+\d{1,2}\s*(?:\/|de)\s*\d{1,2}\s*$/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  const cleaned = cleanEstablishmentName(withoutParens || description || 'Compra no cartão');
  return cleaned || cleanEstablishmentName(description) || 'Compra no cartão';
}

function getStatusLabelPt(status: TransactionStatus, kind?: CardEntryKind): string {
  if (kind === 'PAYMENT') return 'Pagamento identificado';
  if (status === 'CONFIRMED') return 'Confirmada';
  if (status === 'PENDING') return 'Pendente';
  if (status === 'PLANNED') return 'Prevista';
  return 'Cancelada';
}

function deduplicateCardTransactions(
  card: CreditCard,
  allTransactions: readonly Transaction[]
): Transaction[] {
  const seenIds = new Set<string>();
  const out: Transaction[] = [];
  for (const tx of allTransactions) {
    if (tx.status === 'CANCELLED') continue;
    if (tx.creditCardId !== card.id && tx.accountId !== card.id) continue;
    if (seenIds.has(tx.id)) continue;
    seenIds.add(tx.id);
    out.push(tx);
  }
  return out;
}

function toDetailItem(
  card: CreditCard,
  tx: Transaction,
  statusLabelOverride?: string
): CardDetailLedgerItem {
  const kind = classifyCardTransactionKind(tx);
  const purchaseDate = getCardPurchaseDate(tx);
  const postingDate = getCardPostingDate(tx);
  const cycleYm = getEffectiveCardTxCycleYm(card, tx);
  const amtCents = getTransactionAmountCents(tx);
  const amtNum = amtCents as number;
  const signedNum =
    kind === 'REVERSAL' || tx.direction === 'INCOME' || kind === 'PAYMENT' ? -amtNum : amtNum;
  const signedCents = cents(signedNum);

  const parsedMarker = parseCardInstallmentMarker({ description: tx.description || '' });
  const cur = tx.installmentCurrent ?? parsedMarker.installmentCurrent;
  const tot = tx.installmentTotal ?? parsedMarker.installmentTotal;
  const installmentLabel =
    kind === 'INSTALLMENT' && cur && tot
      ? `${String(cur).padStart(2, '0')}/${String(tot).padStart(2, '0')}`
      : kind === 'PAYMENT'
        ? 'Pagamento'
        : kind === 'FEE'
          ? 'Encargo'
          : kind === 'REVERSAL'
            ? 'Estorno'
            : 'À vista';

  const establishment =
    kind === 'INSTALLMENT'
      ? cleanInstallmentEstablishment(tx.originalDescription || tx.description)
      : cleanEstablishmentName(tx.description) || tx.description;

  return {
    transaction: tx,
    kind,
    kindLabel: CARD_ENTRY_KIND_LABELS[kind],
    establishment,
    purchaseDate,
    postingDate,
    cycleYm,
    installmentLabel,
    amountCents: amtCents,
    amount: fromCents(amtCents),
    signedAmountCents: signedCents,
    signedAmount: fromCents(signedCents),
    status: tx.status,
    statusLabel: statusLabelOverride || getStatusLabelPt(tx.status, kind),
  };
}

function applyDetailFiltersAndSort(
  items: CardDetailLedgerItem[],
  filters: CardDetailFilterParams = {}
): CardDetailLedgerItem[] {
  const q = (filters.search || '').trim().toLowerCase();

  const filtered = items.filter((item) => {
    if (filters.kind && filters.kind !== 'ALL' && item.kind !== filters.kind) {
      return false;
    }
    if (filters.statusFilter && filters.statusFilter !== 'ALL' && item.status !== filters.statusFilter) {
      return false;
    }
    if (filters.category && filters.category !== 'ALL' && item.transaction.category !== filters.category) {
      return false;
    }
    if (filters.startDate && item.purchaseDate < filters.startDate && item.postingDate < filters.startDate) {
      return false;
    }
    if (filters.endDate && item.purchaseDate > filters.endDate && item.postingDate > filters.endDate) {
      return false;
    }
    if (q) {
      const hay = `${item.establishment} ${item.transaction.description} ${item.transaction.category} ${item.kindLabel} ${item.installmentLabel}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const sortBy = filters.sortBy || 'date';
  const dirMul = filters.sortDir === 'asc' ? 1 : -1;

  return filtered.slice().sort((a, b) => {
    let cmp = 0;
    if (sortBy === 'date') {
      cmp = a.purchaseDate.localeCompare(b.purchaseDate) || a.postingDate.localeCompare(b.postingDate);
    } else if (sortBy === 'amount') {
      cmp = (a.amountCents as number) - (b.amountCents as number);
    } else if (sortBy === 'description') {
      cmp = a.establishment.localeCompare(b.establishment, 'pt-BR');
    } else if (sortBy === 'category') {
      cmp = (a.transaction.category || '').localeCompare(b.transaction.category || '', 'pt-BR');
    }
    return cmp * dirMul;
  });
}

function collectCategories(items: readonly { transaction: Transaction }[]): string[] {
  const set = new Set<string>();
  for (const item of items) {
    if (item.transaction.category) set.add(item.transaction.category);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

export function buildCurrentInvoiceDetail(params: {
  card: CreditCard;
  transactions: readonly Transaction[];
  invoices?: readonly CardInvoice[];
  filters?: CardDetailFilterParams;
  referenceDate?: string;
}): CurrentInvoiceDetailResult {
  const { card, transactions, invoices = [], filters = {}, referenceDate } = params;
  const cardAllTx = deduplicateCardTransactions(card, transactions);
  const openCycleInfo = resolveOpenBillingCycle(card, invoices, cardAllTx, referenceDate);
  const openCycleYm = openCycleInfo.cycleYm;
  const activeInvoice = openCycleInfo.activeInvoice;

  const prevYm = addMonthsToYm(openCycleYm, -1);
  const prevDates = computeCycleClosingAndDueForYm(
    prevYm.year,
    prevYm.month,
    card.closingDay,
    card.dueDay
  );
  const periodStart = activeInvoice?.periodStart || prevDates.closingDate;

  const identifiedPayments: CardDetailLedgerItem[] = cardAllTx
    .filter((t) => {
      if (!isCardBillPaymentTransaction(t)) return false;
      const pDate = getCardPostingDate(t);
      const effYm = getEffectiveCardTxCycleYm(card, t);
      return (
        effYm === openCycleYm ||
        (pDate >= periodStart && pDate <= openCycleInfo.dueDate)
      );
    })
    .map((t) => toDetailItem(card, t, 'Pagamento da fatura'))
    .sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate));

  const identifiedPaymentsTotalNum = identifiedPayments.reduce(
    (sum, p) => sum + (p.amountCents as number),
    0
  );

  const cycleChargesRaw = cardAllTx.filter((t) => {
    if (isCardBillPaymentTransaction(t) || t.isInternalTransfer) return false;
    if (t.status === 'PLANNED') return false;
    return getEffectiveCardTxCycleYm(card, t) === openCycleYm;
  });

  const cycleItemsAll = cycleChargesRaw.map((t) => toDetailItem(card, t));

  let cashNum = 0;
  let installmentsNum = 0;
  let feesNum = 0;
  let reversalsNum = 0;

  for (const item of cycleItemsAll) {
    const amt = item.amountCents as number;
    if (item.kind === 'REVERSAL' || item.transaction.direction === 'INCOME') {
      reversalsNum += amt;
    } else if (item.kind === 'INSTALLMENT') {
      installmentsNum += amt;
    } else if (item.kind === 'FEE') {
      feesNum += amt;
    } else {
      cashNum += amt;
    }
  }

  let grossInvoiceNum = Math.max(0, cashNum + installmentsNum + feesNum - reversalsNum);
  let invoiceTotalNum = 0;
  const paidNum = activeInvoice
    ? ((activeInvoice.paidAmountCents ?? toCents(activeInvoice.paidAmount)) as number)
    : 0;

  if (openCycleInfo.hasLedgerItemsInCycle) {
    const ledgerNum = computeCardCycleInvoiceAmountCents(
      card,
      openCycleYm,
      cardAllTx
    ) as number;
    grossInvoiceNum = ledgerNum;
    invoiceTotalNum = activeInvoice?.status === 'PAID' ? 0 : Math.max(0, ledgerNum - paidNum);
  } else if (activeInvoice) {
    const totalNum = (activeInvoice.totalAmountCents ??
      toCents(activeInvoice.totalAmount)) as number;
    grossInvoiceNum = totalNum;
    invoiceTotalNum = activeInvoice.status === 'PAID' ? 0 : Math.max(0, totalNum - paidNum);
  } else {
    grossInvoiceNum = Math.max(0, toCents(card.currentInvoiceAmount) as number);
    invoiceTotalNum = card.status === 'PAID' ? 0 : grossInvoiceNum;
  }

  const filteredItems = applyDetailFiltersAndSort(cycleItemsAll, filters);
  let filteredNetNum = 0;
  for (const item of filteredItems) {
    filteredNetNum += item.signedAmountCents as number;
  }

  const purchasesNum = cashNum + installmentsNum;

  return {
    card,
    openCycleYm,
    periodStart,
    closingDate: openCycleInfo.closingDate,
    dueDate: openCycleInfo.dueDate,
    nextClosingDate: openCycleInfo.nextClosingDate,
    activeInvoice,
    hasLedgerItemsInCycle: openCycleInfo.hasLedgerItemsInCycle,
    invoiceTotalCents: cents(invoiceTotalNum),
    invoiceTotalAmount: fromCents(cents(invoiceTotalNum)),
    grossInvoiceCents: cents(grossInvoiceNum),
    grossInvoiceAmount: fromCents(cents(grossInvoiceNum)),
    purchasesTotalCents: cents(purchasesNum),
    purchasesTotalAmount: fromCents(cents(purchasesNum)),
    cashPurchasesCents: cents(cashNum),
    cashPurchasesAmount: fromCents(cents(cashNum)),
    installmentsTotalCents: cents(installmentsNum),
    installmentsTotalAmount: fromCents(cents(installmentsNum)),
    feesTotalCents: cents(feesNum),
    feesTotalAmount: fromCents(cents(feesNum)),
    reversalsTotalCents: cents(reversalsNum),
    reversalsTotalAmount: fromCents(cents(reversalsNum)),
    paidAmountCents: cents(paidNum),
    paidAmount: fromCents(cents(paidNum)),
    identifiedPaymentsTotalCents: cents(identifiedPaymentsTotalNum),
    identifiedPaymentsTotalAmount: fromCents(cents(identifiedPaymentsTotalNum)),
    identifiedPayments,
    allCycleItemsCount: cycleItemsAll.length,
    items: filteredItems,
    filteredNetCents: cents(filteredNetNum),
    filteredNetAmount: fromCents(cents(filteredNetNum)),
    availableCategories: collectCategories(cycleItemsAll),
  };
}

export function buildNextInvoiceForecastDetail(params: {
  card: CreditCard;
  transactions: readonly Transaction[];
  invoices?: readonly CardInvoice[];
  targetCycleYm?: string;
  filters?: CardDetailFilterParams;
  referenceDate?: string;
}): NextInvoiceForecastDetailResult {
  const { card, transactions, invoices = [], filters = {}, referenceDate } = params;
  const cardAllTx = deduplicateCardTransactions(card, transactions);
  const openCycleInfo = resolveOpenBillingCycle(card, invoices, cardAllTx, referenceDate);
  const openCycleYm = openCycleInfo.cycleYm;
  const defaultNextCycleYm = addMonthsToYm(openCycleYm, 1).ym;

  const targetCycleYm =
    params.targetCycleYm &&
    /^\d{4}-\d{2}$/.test(params.targetCycleYm) &&
    params.targetCycleYm >= defaultNextCycleYm
      ? params.targetCycleYm
      : defaultNextCycleYm;

  const nonPaymentTxs = cardAllTx.filter(
    (t) => !isCardBillPaymentTransaction(t) && !t.isInternalTransfer
  );

  const cycleStats = new Map<string, { netCents: number; count: number }>();
  for (let i = 1; i <= 6; i += 1) {
    cycleStats.set(addMonthsToYm(openCycleYm, i).ym, { netCents: 0, count: 0 });
  }
  for (const tx of nonPaymentTxs) {
    const ym = getEffectiveCardTxCycleYm(card, tx);
    if (!/^\d{4}-\d{2}$/.test(ym) || ym <= openCycleYm) continue;
    const prev = cycleStats.get(ym) || { netCents: 0, count: 0 };
    const amt = getTransactionAmountCents(tx) as number;
    if (tx.cardEntryKind === 'REVERSAL' || tx.direction === 'INCOME') {
      prev.netCents -= amt;
    } else {
      prev.netCents += amt;
    }
    prev.count += 1;
    cycleStats.set(ym, prev);
  }

  const availableFutureCycles = Array.from(cycleStats.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([ym, info]) => ({
      ym,
      label: formatCycleYmLabel(ym),
      totalAmount: fromCents(cents(Math.max(0, info.netCents))),
      count: info.count,
    }));

  const [tyStr, tmStr] = targetCycleYm.split('-');
  const targetCycleDates = computeCycleClosingAndDueForYm(
    Number(tyStr),
    Number(tmStr),
    card.closingDay,
    card.dueDay
  );
  const targetInv = invoices.find(
    (inv) => inv.cardId === card.id && inv.cycleYm === targetCycleYm
  );
  const closingDate =
    targetInv?.closingDate ||
    (targetCycleYm === defaultNextCycleYm && openCycleInfo.nextClosingDate
      ? openCycleInfo.nextClosingDate
      : targetCycleDates.closingDate);
  const dueDate = targetInv?.dueDate || targetCycleDates.dueDate;

  const targetTxs = nonPaymentTxs.filter(
    (t) => getEffectiveCardTxCycleYm(card, t) === targetCycleYm
  );

  const itemsAll = targetTxs.map((t) => {
    const statusText =
      t.status === 'CONFIRMED'
        ? 'Confirmada pelo banco'
        : t.status === 'PENDING'
          ? 'Pendente'
          : 'Prevista';
    return toDetailItem(card, t, statusText);
  });

  let postClosingPurchasesNum = 0;
  let installmentsNum = 0;
  let installmentsCount = 0;
  let reversalsNum = 0;
  let confirmedNum = 0;
  let plannedOrPendingNum = 0;

  const merchantMap = new Map<string, { count: number; totalCents: number }>();

  for (const item of itemsAll) {
    const amt = item.amountCents as number;
    const isReversal = item.kind === 'REVERSAL' || item.transaction.direction === 'INCOME';
    if (isReversal) {
      reversalsNum += amt;
    } else if (item.kind === 'INSTALLMENT') {
      installmentsNum += amt;
      installmentsCount += 1;
    } else {
      postClosingPurchasesNum += amt;
    }

    if (item.status === 'CONFIRMED') {
      confirmedNum += isReversal ? -amt : amt;
    } else {
      plannedOrPendingNum += isReversal ? -amt : amt;
    }

    if (!isReversal) {
      const mKey = item.establishment || 'Estabelecimento';
      const curr = merchantMap.get(mKey) || { count: 0, totalCents: 0 };
      curr.count += 1;
      curr.totalCents += amt;
      merchantMap.set(mKey, curr);
    }
  }

  const expectedTotalNum = Math.max(0, postClosingPurchasesNum + installmentsNum - reversalsNum);
  const grossMerchantTotal = postClosingPurchasesNum + installmentsNum;

  const merchantBreakdown: NextInvoiceMerchantSummary[] = Array.from(merchantMap.entries())
    .map(([merchant, val]) => ({
      merchant,
      count: val.count,
      totalCents: cents(val.totalCents),
      totalAmount: fromCents(cents(val.totalCents)),
      percentage:
        grossMerchantTotal > 0
          ? Number(((val.totalCents / grossMerchantTotal) * 100).toFixed(1))
          : 0,
    }))
    .sort((a, b) => (b.totalCents as number) - (a.totalCents as number));

  const filteredItems = applyDetailFiltersAndSort(itemsAll, filters);
  const filteredNet = Math.max(
    0,
    filteredItems.reduce((sum, i) => sum + (i.signedAmountCents as number), 0)
  );

  return {
    card,
    openCycleYm,
    targetCycleYm,
    referenceMonthLabel: formatCycleYmLabel(targetCycleYm),
    closingDate,
    dueDate,
    availableFutureCycles,
    expectedTotalCents: cents(expectedTotalNum),
    expectedTotalAmount: fromCents(cents(expectedTotalNum)),
    postClosingPurchasesCents: cents(postClosingPurchasesNum),
    postClosingPurchasesAmount: fromCents(cents(postClosingPurchasesNum)),
    installmentsCents: cents(installmentsNum),
    installmentsAmount: fromCents(cents(installmentsNum)),
    installmentsCount,
    reversalsCents: cents(reversalsNum),
    reversalsAmount: fromCents(cents(reversalsNum)),
    confirmedByBankCents: cents(Math.max(0, confirmedNum)),
    confirmedByBankAmount: fromCents(cents(Math.max(0, confirmedNum))),
    plannedOrPendingCents: cents(Math.max(0, plannedOrPendingNum)),
    plannedOrPendingAmount: fromCents(cents(Math.max(0, plannedOrPendingNum))),
    merchantBreakdown,
    items: filteredItems,
    filteredTotalCents: cents(filteredNet),
    filteredTotalAmount: fromCents(cents(filteredNet)),
    availableCategories: collectCategories(itemsAll),
  };
}

export function buildCashPurchasesDetail(params: {
  card: CreditCard;
  transactions: readonly Transaction[];
  invoices?: readonly CardInvoice[];
  filters?: CardDetailFilterParams;
  referenceDate?: string;
}): CashPurchasesDetailResult {
  const { card, transactions, invoices = [], filters = {}, referenceDate } = params;
  const cardAllTx = deduplicateCardTransactions(card, transactions);
  const openCycleInfo = resolveOpenBillingCycle(card, invoices, cardAllTx, referenceDate);
  const openCycleYm = openCycleInfo.cycleYm;
  const hasExplicitDateFilter = Boolean(filters.startDate || filters.endDate);

  const cashOnlyTxs = cardAllTx.filter((t) => {
    if (isCardBillPaymentTransaction(t) || t.isInternalTransfer) return false;
    if (t.direction !== 'EXPENSE' || t.cardEntryKind === 'REVERSAL') return false;
    const kind = classifyCardTransactionKind(t);
    if (kind !== 'PURCHASE') return false;
    if (typeof t.installmentTotal === 'number' && t.installmentTotal > 1) return false;

    if (!hasExplicitDateFilter) {
      const cycleYm = getEffectiveCardTxCycleYm(card, t);
      if (cycleYm > openCycleYm && (t.status === 'PENDING' || t.status === 'PLANNED')) {
        return false;
      }
    }
    return true;
  });

  const preFiltered = filterTransactions([...cashOnlyTxs], {
    ...filters,
    category: filters.category === 'ALL' ? undefined : filters.category,
    accountId: undefined,
    cardId: undefined,
    installmentOnly: undefined,
    type: undefined,
  });

  const baseItems = preFiltered.map((t) => toDetailItem(card, t));
  const items = applyDetailFiltersAndSort(baseItems, {
    ...filters,
    startDate: undefined,
    endDate: undefined,
    category: undefined,
    search: undefined,
  });

  const totalNum = items.reduce((sum, i) => sum + (i.amountCents as number), 0);
  const avgNum = items.length > 0 ? Math.round(totalNum / items.length) : 0;

  return {
    card,
    openCycleYm,
    items,
    count: items.length,
    totalCents: cents(totalNum),
    totalAmount: fromCents(cents(totalNum)),
    averageCents: cents(avgNum),
    averageAmount: fromCents(cents(avgNum)),
    availableCategories: collectCategories(cashOnlyTxs.map((t) => ({ transaction: t }))),
  };
}

export function buildInstallmentPlansDetail(params: {
  card: CreditCard;
  transactions: readonly Transaction[];
  invoices?: readonly CardInvoice[];
  filters?: CardDetailFilterParams;
  referenceDate?: string;
}): InstallmentPlansDetailResult {
  const { card, transactions, invoices = [], filters = {}, referenceDate } = params;
  const cardAllTx = deduplicateCardTransactions(card, transactions);
  const openCycleInfo = resolveOpenBillingCycle(card, invoices, cardAllTx, referenceDate);
  const openCycleYm = openCycleInfo.cycleYm;
  const openInvoicePaid = openCycleInfo.activeInvoice?.status === 'PAID' || card.status === 'PAID';
  const hasExplicitDateFilter = Boolean(filters.startDate || filters.endDate);

  const allInstallmentTxs = cardAllTx.filter((t) => {
    if (isCardBillPaymentTransaction(t) || t.isInternalTransfer) return false;
    if (t.direction !== 'EXPENSE' || t.cardEntryKind === 'REVERSAL') return false;
    const kind = classifyCardTransactionKind(t);
    return kind === 'INSTALLMENT' || (typeof t.installmentTotal === 'number' && t.installmentTotal > 1);
  });

  const analyticsScopedInstallments = allInstallmentTxs.filter((t) => {
    if (!hasExplicitDateFilter) {
      const cycleYm = getEffectiveCardTxCycleYm(card, t);
      if (cycleYm > openCycleYm && (t.status === 'PENDING' || t.status === 'PLANNED')) {
        return false;
      }
    }
    return true;
  });

  const filteredAnalyticsInstallments = filterTransactions([...analyticsScopedInstallments], {
    ...filters,
    category: filters.category === 'ALL' ? undefined : filters.category,
    accountId: undefined,
    cardId: undefined,
    installmentOnly: undefined,
    type: undefined,
  });

  const filteredIds = new Set(filteredAnalyticsInstallments.map((t) => t.id));
  const filteredTotalNum = filteredAnalyticsInstallments.reduce(
    (sum, t) => sum + (getTransactionAmountCents(t) as number),
    0
  );

  const groupBuckets = new Map<string, Transaction[]>();
  for (const tx of allInstallmentTxs) {
    const marker = parseCardInstallmentMarker({ description: tx.description || '' });
    const tot = tx.installmentTotal || marker.installmentTotal || 1;
    const cleanName = cleanInstallmentEstablishment(tx.originalDescription || tx.description)
      .toLowerCase()
      .replace(/\s+/g, ' ');
    const pDate = getCardPurchaseDate(tx);
    const groupKey = tx.installmentGroupId
      ? `gid:${tx.installmentGroupId}`
      : `auto:${card.id}:${cleanName}:${tot}:${pDate.slice(0, 7)}`;

    const arr = groupBuckets.get(groupKey) || [];
    arr.push(tx);
    groupBuckets.set(groupKey, arr);
  }

  const plansRaw: InstallmentPlanGroup[] = [];

  for (const [groupKey, groupTxs] of groupBuckets.entries()) {
    const sorted = groupTxs.slice().sort((a, b) => {
      const ma =
        a.installmentCurrent ||
        parseCardInstallmentMarker({ description: a.description }).installmentCurrent ||
        1;
      const mb =
        b.installmentCurrent ||
        parseCardInstallmentMarker({ description: b.description }).installmentCurrent ||
        1;
      if (ma !== mb) return ma - mb;
      return getEffectiveCardTxCycleYm(card, a).localeCompare(getEffectiveCardTxCycleYm(card, b));
    });

    const byInstNum = new Map<number, Transaction>();
    let detectedTotal = 1;
    for (const tx of sorted) {
      const m = parseCardInstallmentMarker({ description: tx.description || '' });
      const cur = tx.installmentCurrent || m.installmentCurrent || 1;
      const tot = tx.installmentTotal || m.installmentTotal || 1;
      if (tot > detectedTotal) detectedTotal = tot;
      if (!byInstNum.has(cur)) {
        byInstNum.set(cur, tx);
      }
    }
    const totalInstallments = Math.max(detectedTotal, byInstNum.size);

    const recordedEntries = Array.from(byInstNum.entries()).sort(([a], [b]) => a - b);
    const firstRecorded = recordedEntries[0];
    const anchorNum = firstRecorded[0];
    const anchorTx = firstRecorded[1];
    const anchorCycleYm = getEffectiveCardTxCycleYm(card, anchorTx);
    const anchorPostingDate = getCardPostingDate(anchorTx);

    const establishment = cleanInstallmentEstablishment(
      anchorTx.originalDescription || anchorTx.description
    );
    const category = anchorTx.category || 'Cartão';
    const purchaseDate = sorted.reduce((earliest, tx) => {
      const d = getCardPurchaseDate(tx);
      return d < earliest ? d : earliest;
    }, getCardPurchaseDate(anchorTx));

    const openCycleTx = recordedEntries.find(
      ([, tx]) => getEffectiveCardTxCycleYm(card, tx) === openCycleYm
    )?.[1];
    const repTx = openCycleTx || anchorTx;
    const installmentAmountNum = getTransactionAmountCents(repTx) as number;

    const schedule: InstallmentScheduleEntry[] = [];
    for (let n = 1; n <= totalInstallments; n += 1) {
      const rec = byInstNum.get(n);
      const offsetFromAnchor = n - anchorNum;
      const cycleYm = rec
        ? getEffectiveCardTxCycleYm(card, rec)
        : addMonthsToYm(anchorCycleYm, offsetFromAnchor).ym;
      const [cy, cm] = cycleYm.split('-').map(Number);
      const dates = computeCycleClosingAndDueForYm(cy, cm, card.closingDay, card.dueDay);
      const postingDate = rec
        ? getCardPostingDate(rec)
        : computeBillingCycleDates(anchorPostingDate, card.closingDay, card.dueDay).closingDate;
      const amtNum = rec ? (getTransactionAmountCents(rec) as number) : installmentAmountNum;

      let statusLabel: InstallmentScheduleEntry['statusLabel'];
      if (cycleYm < openCycleYm || (cycleYm === openCycleYm && openInvoicePaid)) {
        statusLabel = 'Paga / Confirmada';
      } else if (cycleYm === openCycleYm) {
        statusLabel = 'Na fatura atual';
      } else if (rec) {
        statusLabel = rec.status === 'CONFIRMED' ? 'Na fatura atual' : 'Prevista';
      } else {
        statusLabel = 'Projetada';
      }

      schedule.push({
        installmentNumber: n,
        totalInstallments,
        installmentLabel: `${String(n).padStart(2, '0')}/${String(totalInstallments).padStart(2, '0')}`,
        cycleYm,
        dueDate: rec?.billingDueDate || dates.dueDate,
        postingDate: rec ? postingDate : dates.closingDate,
        amountCents: cents(amtNum),
        amount: fromCents(cents(amtNum)),
        statusLabel,
        isRecorded: Boolean(rec),
        ...(rec ? { transaction: rec } : {}),
      });
    }

    const currentEntry =
      schedule.find((s) => s.cycleYm === openCycleYm) ||
      schedule.filter((s) => s.cycleYm <= openCycleYm).slice(-1)[0] ||
      schedule[0];
    const currentInstallment = currentEntry.installmentNumber;

    const futureEntries = schedule.filter((s) => s.cycleYm > openCycleYm);
    const remainingInstallments = futureEntries.length;

    const paidEntries = schedule.filter(
      (s) => s.cycleYm < openCycleYm || (s.cycleYm === openCycleYm && openInvoicePaid)
    );
    const paidTotalNum = paidEntries.reduce((sum, s) => sum + (s.amountCents as number), 0);

    const unpaidCurrentEntries = schedule.filter(
      (s) => s.cycleYm === openCycleYm && !openInvoicePaid
    );
    const committedRemainingNum = [...unpaidCurrentEntries, ...futureEntries].reduce(
      (sum, s) => sum + (s.amountCents as number),
      0
    );

    const allRecorded = byInstNum.size >= totalInstallments;
    const totalPurchaseNum = schedule.reduce((sum, s) => sum + (s.amountCents as number), 0);

    const nextEntry = futureEntries[0] || null;
    const nextBillingCycleYm = nextEntry ? nextEntry.cycleYm : null;
    const nextBillingLabel = nextBillingCycleYm ? formatCycleYmLabel(nextBillingCycleYm) : 'Quitado';

    const firstCycleYm = schedule[0].cycleYm;
    const planStatus: InstallmentPlanGroup['planStatus'] =
      remainingInstallments === 0 && unpaidCurrentEntries.length === 0
        ? 'COMPLETED'
        : firstCycleYm > openCycleYm
          ? 'PLANNED'
          : 'OPEN';
    const planStatusLabel: InstallmentPlanGroup['planStatusLabel'] =
      planStatus === 'COMPLETED'
        ? 'Quitado'
        : planStatus === 'PLANNED'
          ? 'Previsto'
          : 'Em andamento';

    const filteredPlanItems = sorted.filter((t) => filteredIds.has(t.id));
    const filteredPlanTotalNum = filteredPlanItems.reduce(
      (sum, t) => sum + (getTransactionAmountCents(t) as number),
      0
    );

    plansRaw.push({
      groupKey,
      establishment,
      category,
      purchaseDate,
      totalInstallments,
      currentInstallment,
      remainingInstallments,
      installmentAmountCents: cents(installmentAmountNum),
      installmentAmount: fromCents(cents(installmentAmountNum)),
      totalPurchaseCents: cents(totalPurchaseNum),
      totalPurchaseAmount: fromCents(cents(totalPurchaseNum)),
      isTotalPurchaseEstimated: !allRecorded,
      paidTotalCents: cents(paidTotalNum),
      paidTotalAmount: fromCents(cents(paidTotalNum)),
      committedRemainingCents: cents(committedRemainingNum),
      committedRemainingAmount: fromCents(cents(committedRemainingNum)),
      nextBillingCycleYm,
      nextBillingLabel,
      planStatus,
      planStatusLabel,
      filteredItemsCount: filteredPlanItems.length,
      filteredItemsTotalCents: cents(filteredPlanTotalNum),
      filteredItemsTotalAmount: fromCents(cents(filteredPlanTotalNum)),
      schedule,
    });
  }

  const q = (filters.search || '').trim().toLowerCase();
  const filteredPlans = plansRaw.filter((p) => {
    if (filters.category && filters.category !== 'ALL' && p.category !== filters.category) {
      return false;
    }
    if (filters.statusFilter && filters.statusFilter !== 'ALL') {
      const hasMatchingTxStatus = p.schedule.some(
        (s) => s.transaction?.status === filters.statusFilter
      );
      if (!hasMatchingTxStatus) return false;
    }
    if (hasExplicitDateFilter && p.filteredItemsCount === 0) {
      const inRange =
        (!filters.startDate || p.purchaseDate >= filters.startDate) &&
        (!filters.endDate || p.purchaseDate <= filters.endDate);
      if (!inRange) return false;
    }
    if (q) {
      const hay = `${p.establishment} ${p.category} ${p.planStatusLabel}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const sortBy = filters.sortBy || 'amount';
  const dirMul = filters.sortDir === 'asc' ? 1 : -1;
  filteredPlans.sort((a, b) => {
    let cmp = 0;
    if (sortBy === 'date') cmp = a.purchaseDate.localeCompare(b.purchaseDate);
    else if (sortBy === 'amount') {
      cmp = (a.installmentAmountCents as number) - (b.installmentAmountCents as number);
    } else if (sortBy === 'description') {
      cmp = a.establishment.localeCompare(b.establishment, 'pt-BR');
    } else if (sortBy === 'category') {
      cmp = a.category.localeCompare(b.category, 'pt-BR');
    }
    return cmp * dirMul;
  });

  const totalCommittedRemainingNum = filteredPlans.reduce(
    (sum, p) => sum + (p.committedRemainingCents as number),
    0
  );
  const totalPaidAcrossPlansNum = filteredPlans.reduce(
    (sum, p) => sum + (p.paidTotalCents as number),
    0
  );

  return {
    card,
    openCycleYm,
    filteredInstallmentItemsCount: filteredAnalyticsInstallments.length,
    filteredInstallmentsTotalCents: cents(filteredTotalNum),
    filteredInstallmentsTotalAmount: fromCents(cents(filteredTotalNum)),
    plans: filteredPlans,
    activePlansCount: filteredPlans.filter((p) => p.planStatus !== 'COMPLETED').length,
    totalCommittedRemainingCents: cents(totalCommittedRemainingNum),
    totalCommittedRemainingAmount: fromCents(cents(totalCommittedRemainingNum)),
    totalPaidAcrossPlansCents: cents(totalPaidAcrossPlansNum),
    totalPaidAcrossPlansAmount: fromCents(cents(totalPaidAcrossPlansNum)),
    availableCategories: collectCategories(allInstallmentTxs.map((t) => ({ transaction: t }))),
  };
}
