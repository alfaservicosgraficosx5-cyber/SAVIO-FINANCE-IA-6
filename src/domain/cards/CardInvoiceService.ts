import type { CardInvoice, CreditCard, Transaction } from '../../types';
import { isCardBillPaymentTransaction } from '../accounts/BalanceCalculator';
import {
  addMonthsToYm,
  classifyCardTransactionKind,
  computeBillingCycleDates,
  computeCycleClosingAndDueForYm,
  getCardPostingDate,
  getCardPurchaseDate,
  getEffectiveCardTxCycleYm,
  parseCardInstallmentMarker,
} from './CardLedgerService';
import {
  cents,
  fromCents,
  getTransactionAmountCents,
  toCents,
  ZERO_CENTS,
  type MoneyCents,
} from '../money/money';
import { todayLocal } from '../../utils/dateUtils';

export function buildCardInvoiceId(cardId: string, cycleYm: string): string {
  return `inv-${cardId}-${cycleYm}`;
}

export interface OpenBillingCycleResolution {
  cycleYm: string;
  closingDate: string;
  dueDate: string;
  nextClosingDate?: string;
  activeInvoice?: CardInvoice;
  hasLedgerItemsInCycle: boolean;
}

/**
 * Computes net invoice charges in integer cents for a specific card and cycle (YYYY-MM).
 * Sums purchases + installments + fees - reversals; strictly excludes bill payments (PAYMENT),
 * cancelled items, internal transfers, and future PLANNED items.
 */
export function computeCardCycleInvoiceAmountCents(
  card: Pick<CreditCard, 'id' | 'closingDay' | 'dueDay'>,
  cycleYm: string,
  transactions: readonly Transaction[],
  options?: { includePlanned?: boolean }
): MoneyCents {
  const includePlanned = options?.includePlanned ?? false;
  let totalNum = 0;

  for (const tx of transactions) {
    if (tx.status === 'CANCELLED') continue;
    if (!includePlanned && tx.status === 'PLANNED') continue;
    if (tx.creditCardId !== card.id && tx.accountId !== card.id) continue;
    if (tx.isInternalTransfer || isCardBillPaymentTransaction(tx)) continue;

    const kind = classifyCardTransactionKind(tx);
    if (kind === 'PAYMENT') continue;

    const effectiveCycle = getEffectiveCardTxCycleYm(card, tx);
    if (effectiveCycle !== cycleYm) continue;

    const amt = getTransactionAmountCents(tx) as number;
    if (kind === 'REVERSAL' || tx.direction === 'INCOME') {
      totalNum -= amt;
    } else {
      totalNum += amt;
    }
  }

  return cents(Math.max(0, totalNum));
}

/**
 * Resolves the currently open billing cycle for a card based on persisted CardInvoice records,
 * ledger transactions, closing/due configuration, and referenceDate.
 */
export function resolveOpenBillingCycle(
  card: CreditCard,
  invoices: readonly CardInvoice[] = [],
  transactions: readonly Transaction[] = [],
  referenceDate?: string
): OpenBillingCycleResolution {
  const refDate =
    referenceDate && /^\d{4}-\d{2}-\d{2}$/.test(referenceDate) ? referenceDate : todayLocal();

  const cardInvoices = invoices
    .filter((inv) => inv.cardId === card.id)
    .slice()
    .sort((a, b) => a.cycleYm.localeCompare(b.cycleYm));

  const cardTxs = transactions.filter(
    (t) =>
      t.status !== 'CANCELLED' &&
      (t.creditCardId === card.id || t.accountId === card.id) &&
      !isCardBillPaymentTransaction(t) &&
      !t.isInternalTransfer
  );

  const countCycleCharges = (cycleYm: string): number =>
    cardTxs.filter(
      (t) => t.status !== 'PLANNED' && getEffectiveCardTxCycleYm(card, t) === cycleYm
    ).length;

  // 1. Prefer an explicitly OPEN (or unpaid CLOSED within due window) CardInvoice
  const openInv =
    cardInvoices.find((inv) => inv.status === 'OPEN') ||
    cardInvoices.find(
      (inv) =>
        inv.status === 'CLOSED' &&
        (inv.paidAmountCents ?? toCents(inv.paidAmount)) <
          (inv.totalAmountCents ?? toCents(inv.totalAmount)) &&
        refDate <= inv.dueDate
    );

  if (openInv) {
    return {
      cycleYm: openInv.cycleYm,
      closingDate: openInv.closingDate,
      dueDate: openInv.dueDate,
      nextClosingDate: openInv.nextClosingDate,
      activeInvoice: openInv,
      hasLedgerItemsInCycle: countCycleCharges(openInv.cycleYm) > 0,
    };
  }

  // 2. Fallback to cycle computed from referenceDate
  const todayCycle = computeBillingCycleDates(refDate, card.closingDay, card.dueDay);
  if (countCycleCharges(todayCycle.cycleYm) > 0) {
    const matchingInv = cardInvoices.find((inv) => inv.cycleYm === todayCycle.cycleYm);
    return {
      cycleYm: todayCycle.cycleYm,
      closingDate: matchingInv?.closingDate || todayCycle.closingDate,
      dueDate: matchingInv?.dueDate || todayCycle.dueDate,
      nextClosingDate: matchingInv?.nextClosingDate,
      activeInvoice: matchingInv,
      hasLedgerItemsInCycle: true,
    };
  }

  // 3. If todayCycle has 0 charges and the immediately prior cycle has active CONFIRMED charges
  // while we are still on or before its due date and the card is OPEN, keep prior cycle as active open bill
  const prevYmObj = addMonthsToYm(todayCycle.cycleYm, -1);
  const prevCycleDates = computeCycleClosingAndDueForYm(
    prevYmObj.year,
    prevYmObj.month,
    card.closingDay,
    card.dueDay
  );
  const prevInv = cardInvoices.find((inv) => inv.cycleYm === prevYmObj.ym);
  const prevDueDate = prevInv?.dueDate || prevCycleDates.dueDate;
  if (
    card.status === 'OPEN' &&
    prevInv?.status !== 'PAID' &&
    refDate <= prevDueDate &&
    countCycleCharges(prevYmObj.ym) > 0
  ) {
    return {
      cycleYm: prevYmObj.ym,
      closingDate: prevInv?.closingDate || prevCycleDates.closingDate,
      dueDate: prevDueDate,
      nextClosingDate: prevInv?.nextClosingDate,
      activeInvoice: prevInv,
      hasLedgerItemsInCycle: true,
    };
  }

  const fallbackInv = cardInvoices.find((inv) => inv.cycleYm === todayCycle.cycleYm);
  return {
    cycleYm: todayCycle.cycleYm,
    closingDate: fallbackInv?.closingDate || todayCycle.closingDate,
    dueDate: fallbackInv?.dueDate || todayCycle.dueDate,
    nextClosingDate: fallbackInv?.nextClosingDate,
    activeInvoice: fallbackInv,
    hasLedgerItemsInCycle: false,
  };
}

/**
 * Dynamically derives a CreditCard's open invoice amount & status from transactions and CardInvoices.
 * Legacy cards with 0 itemized transactions and 0 CardInvoices preserve manual `currentInvoiceAmount`.
 */
export function deriveCardWithDynamicInvoice(
  card: CreditCard,
  transactions: readonly Transaction[],
  invoices: readonly CardInvoice[] = [],
  referenceDate?: string
): CreditCard {
  const resolved = resolveOpenBillingCycle(card, invoices, transactions, referenceDate);
  const activeInv = resolved.activeInvoice;

  const hasAnyCardTxs = transactions.some(
    (t) =>
      t.status !== 'CANCELLED' &&
      (t.creditCardId === card.id || t.accountId === card.id) &&
      !isCardBillPaymentTransaction(t) &&
      !t.isInternalTransfer
  );
  const hasAnyInvoices = invoices.some((inv) => inv.cardId === card.id);

  let derivedInvoiceCents: MoneyCents;
  if (resolved.hasLedgerItemsInCycle) {
    const ledgerCents = computeCardCycleInvoiceAmountCents(
      card,
      resolved.cycleYm,
      transactions
    );
    const paidCents = activeInv
      ? (activeInv.paidAmountCents ?? toCents(activeInv.paidAmount))
      : ZERO_CENTS;
    derivedInvoiceCents =
      activeInv?.status === 'PAID'
        ? ZERO_CENTS
        : cents(Math.max(0, (ledgerCents as number) - (paidCents as number)));
  } else if (activeInv) {
    const totalCents = activeInv.totalAmountCents ?? toCents(activeInv.totalAmount);
    const paidCents = activeInv.paidAmountCents ?? toCents(activeInv.paidAmount);
    derivedInvoiceCents =
      activeInv.status === 'PAID'
        ? ZERO_CENTS
        : cents(Math.max(0, (totalCents as number) - (paidCents as number)));
  } else if (!hasAnyCardTxs && !hasAnyInvoices) {
    derivedInvoiceCents =
      card.status === 'PAID' ? ZERO_CENTS : cents(Math.max(0, toCents(card.currentInvoiceAmount) as number));
  } else {
    // Card already uses itemized ledger/invoices and the open cycle currently has 0 charges
    // (or only historical/future cycles exist — preserve manual currentInvoiceAmount ONLY if unpaid non-zero legacy state without cycles)
    const anyActiveConfirmed = transactions.some(
      (t) =>
        t.status === 'CONFIRMED' &&
        (t.creditCardId === card.id || t.accountId === card.id) &&
        !isCardBillPaymentTransaction(t) &&
        !t.isInternalTransfer
    );
    derivedInvoiceCents =
      !anyActiveConfirmed && !hasAnyInvoices && card.status !== 'PAID'
        ? cents(Math.max(0, toCents(card.currentInvoiceAmount) as number))
        : hasAnyInvoices
          ? ZERO_CENTS
          : card.status === 'PAID'
            ? ZERO_CENTS
            : cents(Math.max(0, toCents(card.currentInvoiceAmount) as number));
  }

  return {
    ...card,
    limit:
      activeInv?.creditLimit && activeInv.creditLimit > 0 ? activeInv.creditLimit : card.limit,
    currentInvoiceAmount: fromCents(derivedInvoiceCents),
    status: derivedInvoiceCents === 0 ? 'PAID' : card.status === 'CLOSED' ? 'CLOSED' : 'OPEN',
  };
}

/**
 * Upserts a CardInvoice record cleanly in integer cents.
 */
export function upsertCardInvoiceRecord(
  invoices: readonly CardInvoice[],
  input: Omit<CardInvoice, 'id'> & { id?: string }
): CardInvoice[] {
  const id = input.id || buildCardInvoiceId(input.cardId, input.cycleYm);
  const totalAmountCents = input.totalAmountCents ?? toCents(input.totalAmount);
  const paidAmountCents = input.paidAmountCents ?? toCents(input.paidAmount);

  const normalized: CardInvoice = {
    ...input,
    id,
    totalAmountCents,
    totalAmount: fromCents(totalAmountCents),
    paidAmountCents,
    paidAmount: fromCents(paidAmountCents),
    ...(input.minimumPayment !== undefined || input.minimumPaymentCents !== undefined
      ? {
          minimumPaymentCents:
            input.minimumPaymentCents ?? toCents(input.minimumPayment ?? 0),
          minimumPayment: fromCents(
            input.minimumPaymentCents ?? toCents(input.minimumPayment ?? 0)
          ),
        }
      : {}),
    ...(input.creditLimit !== undefined || input.creditLimitCents !== undefined
      ? {
          creditLimitCents: input.creditLimitCents ?? toCents(input.creditLimit ?? 0),
          creditLimit: fromCents(input.creditLimitCents ?? toCents(input.creditLimit ?? 0)),
        }
      : {}),
    ...(input.usedLimit !== undefined || input.usedLimitCents !== undefined
      ? {
          usedLimitCents: input.usedLimitCents ?? toCents(input.usedLimit ?? 0),
          usedLimit: fromCents(input.usedLimitCents ?? toCents(input.usedLimit ?? 0)),
        }
      : {}),
  };

  const idx = invoices.findIndex(
    (inv) => inv.id === id || (inv.cardId === input.cardId && inv.cycleYm === input.cycleYm)
  );
  if (idx >= 0) {
    const existing = invoices[idx];
    const merged: CardInvoice = {
      ...existing,
      ...normalized,
      id: existing.id,
      paidAmountCents: input.paidAmountCents ?? existing.paidAmountCents ?? toCents(existing.paidAmount),
      paidAmount: fromCents(
        input.paidAmountCents ?? existing.paidAmountCents ?? toCents(existing.paidAmount)
      ),
    };
    return invoices.map((inv, i) => (i === idx ? merged : inv));
  }
  return [...invoices, normalized];
}

/**
 * Idempotent migration helper for legacy card transactions lacking billingCycleYm,
 * purchaseDate/postingDate, or cardEntryKind. Safe to invoke on every app bootstrap.
 */
export function migrateLegacyCardTransactions(
  cards: readonly CreditCard[],
  transactions: readonly Transaction[],
  referenceDate?: string
): { transactions: Transaction[]; migratedCount: number } {
  if (cards.length === 0 || transactions.length === 0) {
    return { transactions: [...transactions], migratedCount: 0 };
  }

  const cardById = new Map<string, CreditCard>();
  for (const c of cards) cardById.set(c.id, c);

  const openCycleByCardId = new Map<string, string>();
  const refDate =
    referenceDate && /^\d{4}-\d{2}-\d{2}$/.test(referenceDate) ? referenceDate : todayLocal();
  for (const c of cards) {
    openCycleByCardId.set(
      c.id,
      computeBillingCycleDates(refDate, c.closingDay, c.dueDay).cycleYm
    );
  }

  let migratedCount = 0;
  const migrated = transactions.map((tx) => {
    const cardId = tx.creditCardId || (cardById.has(tx.accountId) ? tx.accountId : undefined);
    if (!cardId) return tx;
    const card = cardById.get(cardId);
    if (!card) return tx;

    let changed = false;
    const next: Transaction = { ...tx };

    if (!next.creditCardId) {
      next.creditCardId = card.id;
      changed = true;
    }

    const postingDate = getCardPostingDate(next);
    const purchaseDate = getCardPurchaseDate(next);
    if (!next.purchaseDate) {
      next.purchaseDate = purchaseDate;
      changed = true;
    }
    if (!next.postingDate) {
      next.postingDate = postingDate;
      changed = true;
    }

    const kind = classifyCardTransactionKind(next);
    if (!next.cardEntryKind) {
      next.cardEntryKind = kind;
      changed = true;
    }

    if (kind !== 'PAYMENT' && (!next.installmentTotal || !next.installmentCurrent)) {
      const parsedInst = parseCardInstallmentMarker({ description: next.description || '' });
      if (parsedInst.isInstallment && parsedInst.installmentCurrent && parsedInst.installmentTotal) {
        next.installmentCurrent = parsedInst.installmentCurrent;
        next.installmentTotal = parsedInst.installmentTotal;
        changed = true;
      }
    }

    if (!next.billingCycleYm || !next.billingClosingDate || !next.billingDueDate) {
      const computed = computeBillingCycleDates(postingDate, card.closingDay, card.dueDay);
      const effectiveYm =
        next.billingCycleYm || (kind === 'PAYMENT' ? postingDate.slice(0, 7) : computed.cycleYm);
      const [yStr, mStr] = effectiveYm.split('-');
      const dates = computeCycleClosingAndDueForYm(
        Number(yStr),
        Number(mStr),
        card.closingDay,
        card.dueDay
      );
      if (!next.billingCycleYm) {
        next.billingCycleYm = effectiveYm;
        changed = true;
      }
      if (!next.billingClosingDate) {
        next.billingClosingDate = dates.closingDate;
        changed = true;
      }
      if (!next.billingDueDate) {
        next.billingDueDate = dates.dueDate;
        changed = true;
      }
    }

    const openYm = openCycleByCardId.get(card.id);
    if (
      openYm &&
      next.billingCycleYm &&
      next.billingCycleYm > openYm &&
      kind === 'INSTALLMENT' &&
      next.status === 'CONFIRMED' &&
      next.origin === 'IMPORT'
    ) {
      // Legacy bug imported future pre-contracted installments as CONFIRMED; normalize to PLANNED
      next.status = 'PLANNED';
      changed = true;
    }

    if (changed) migratedCount += 1;
    return changed ? next : tx;
  });

  return { transactions: migrated, migratedCount };
}
