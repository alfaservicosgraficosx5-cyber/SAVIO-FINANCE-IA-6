import type { Direction, Transaction, TransactionStatus } from '../../types';
import { fromCents, toCents } from '../money/money';
import type { SheetTransactionRow } from '../../services/googleSheetsSyncService';

export interface SheetMergeResult {
  /** Lista completa de transações já com as edições da planilha aplicadas. */
  nextTransactions: Transaction[];
  /** Quantas transações existentes foram alteradas pela planilha. */
  updatedCount: number;
  /** Linhas da planilha que não existem no app (devem seguir o fluxo normal de importação). */
  newRows: SheetTransactionRow[];
}

export function sheetStatusToTransactionStatus(status: string): TransactionStatus {
  const s = (status || '').trim().toLowerCase();
  if (s === 'pending') return 'PENDING';
  if (s === 'scheduled') return 'PLANNED';
  return 'CONFIRMED';
}

export function transactionStatusToSheetStatus(status: TransactionStatus): string {
  if (status === 'CONFIRMED') return 'paid';
  if (status === 'PENDING') return 'pending';
  return 'scheduled';
}

/**
 * Aplica à lista do app as edições feitas na planilha, casando as linhas pelo ID.
 *
 * Regras:
 * - Linha com ID de uma transação existente: atualiza data, descrição, categoria, valor e status
 *   (a planilha vence quando há diferença). Demais campos da transação são preservados.
 * - Transações CANCELLED nunca são reativadas pela planilha.
 * - Linha com ID desconhecido (ou gerado para linhas novas): vai para `newRows`.
 * - Linha removida da planilha NÃO exclui nada no app.
 */
export function applySheetEditsToTransactions(
  existing: Transaction[],
  rows: SheetTransactionRow[]
): SheetMergeResult {
  const byId = new Map(existing.map((t) => [t.id, t]));
  const edits = new Map<string, Transaction>();
  const newRows: SheetTransactionRow[] = [];

  for (const row of rows) {
    const current = byId.get(row.id);
    if (!current) {
      newRows.push(row);
      continue;
    }
    if (current.status === 'CANCELLED') continue;

    const nextDirection: Direction = row.amount < 0 ? 'INCOME' : 'EXPENSE';
    const nextCents = toCents(Math.abs(row.amount));
    const nextStatus = sheetStatusToTransactionStatus(row.status);
    const nextDescription = row.description.trim();
    const nextCategory = row.category.trim() || 'Outros';

    const currentCents =
      typeof current.amountCents === 'number' ? current.amountCents : toCents(current.amount);

    const changed =
      current.date !== row.date ||
      current.description !== nextDescription ||
      current.category !== nextCategory ||
      currentCents !== nextCents ||
      current.direction !== nextDirection ||
      current.status !== nextStatus;

    if (!changed) continue;

    edits.set(current.id, {
      ...current,
      date: row.date,
      description: nextDescription,
      category: nextCategory,
      amountCents: nextCents,
      amount: fromCents(nextCents),
      direction: nextDirection,
      status: nextStatus,
    });
  }

  return {
    nextTransactions: existing.map((t) => edits.get(t.id) ?? t),
    updatedCount: edits.size,
    newRows,
  };
}
