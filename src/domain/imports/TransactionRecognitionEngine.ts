import { Account, Direction, Transaction } from '../../types';
import { MoneyCents, fromCents, cents } from '../money/money';
import { generateEntityId } from '../common/id';

export type TransactionClassification =
  | 'NOVA_TRANSACAO'
  | 'DUPLICIDADE_CONFIRMADA'
  | 'POSSIVEL_DUPLICIDADE'
  | 'TRANSACAO_LEGITIMA_SEMELHANTE'
  | 'DADOS_INCOMPLETOS';

export interface RawImportMovement {
  rawRowIndex: number;
  dateStr: string;
  timeStr?: string;
  description: string;
  amountCents: MoneyCents;
  direction: Direction;
  externalId?: string;
  category?: string;
  notes?: string;
}

export interface RecognizedMovementRecord {
  id: string;
  rawRowIndex: number;
  date: string; // YYYY-MM-DD
  time?: string; // HH:mm:ss or HH:mm
  description: string;
  normalizedDescription: string;
  amountCents: MoneyCents;
  direction: Direction;
  externalId?: string;
  fingerprint: string;
  classification: TransactionClassification;
  classificationReason: string;
  matchedExistingTransactionId?: string;
  selected: boolean;
}

export interface ImportBatchAuditLog {
  batchId: string;
  fileName: string;
  sourceType: string;
  accountId: string;
  accountName: string;
  importedAtIso: string;
  operator: string;
  totalAnalyzed: number;
  newCount: number;
  confirmedDuplicatesCount: number;
  possibleDuplicatesCount: number;
  incompleteCount: number;
  ignoredCount: number;
  records: RecognizedMovementRecord[];
}

export function normalizeDescriptionText(text: string): string {
  return (text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function computeTransactionFingerprint(params: {
  accountId: string;
  date: string;
  time?: string;
  amountCents: MoneyCents;
  direction: Direction;
  normalizedDescription: string;
}): string {
  const timePart = params.time ? params.time.trim() : 'no-time';
  const base = `${params.accountId}|${params.date}|${timePart}|${params.direction}|${params.amountCents}|${params.normalizedDescription}`;
  let hash = 2166136261;
  for (let i = 0; i < base.length; i += 1) {
    hash ^= base.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fp-${(hash >>> 0).toString(16)}`;
}

export function recognizeAndClassifyMovements(params: {
  movements: readonly RawImportMovement[];
  targetAccount: Account;
  existingTransactions: readonly Transaction[];
  operatorLabel?: string;
  fileName?: string;
  sourceType?: string;
}): ImportBatchAuditLog {
  const {
    movements,
    targetAccount,
    existingTransactions,
    operatorLabel = 'Sistema',
    fileName = 'PlanilhaImportada.xlsx',
    sourceType = 'EXCEL_CSV',
  } = params;

  const activeExisting = existingTransactions.filter(
    (t) => t.status !== 'CANCELLED' && t.accountId === targetAccount.id
  );

  const existingExternalIds = new Map<string, Transaction>();
  const existingFingerprints = new Map<string, Transaction>();
  const existingKeys = new Map<string, Transaction>();

  activeExisting.forEach((t) => {
    if (t.externalId && t.externalId.trim()) {
      existingExternalIds.set(t.externalId.trim(), t);
    }
    if (t.idempotencyKey) {
      existingKeys.set(t.idempotencyKey, t);
    }
    const normDesc = normalizeDescriptionText(t.description);
    const fp = computeTransactionFingerprint({
      accountId: targetAccount.id,
      date: t.date,
      time: (t as unknown as { time?: string }).time,
      amountCents: cents(t.amountCents || 0),
      direction: t.direction,
      normalizedDescription: normDesc,
    });
    existingFingerprints.set(fp, t);
    const fpNoTime = computeTransactionFingerprint({
      accountId: targetAccount.id,
      date: t.date,
      time: undefined,
      amountCents: cents(t.amountCents || 0),
      direction: t.direction,
      normalizedDescription: normDesc,
    });
    existingFingerprints.set(fpNoTime, t);
  });

  const records: RecognizedMovementRecord[] = [];
  const seenInBatch = new Set<string>();
  let newCount = 0;
  let confirmedDuplicatesCount = 0;
  let possibleDuplicatesCount = 0;
  let incompleteCount = 0;
  let ignoredCount = 0;

  for (const mov of movements) {
    const cleanDate = (mov.dateStr || '').trim();
    const cleanTime = mov.timeStr ? mov.timeStr.trim() : undefined;
    const cleanDesc = (mov.description || '').trim();
    const normDesc = normalizeDescriptionText(cleanDesc);

    if (!cleanDate || mov.amountCents <= 0 || !cleanDesc) {
      const rec: RecognizedMovementRecord = {
        id: generateEntityId('mov'),
        rawRowIndex: mov.rawRowIndex,
        date: cleanDate || '2026-01-01',
        time: cleanTime,
        description: cleanDesc || 'Movimentação sem descrição',
        normalizedDescription: normDesc,
        amountCents: mov.amountCents,
        direction: mov.direction,
        externalId: mov.externalId,
        fingerprint: computeTransactionFingerprint({
          accountId: targetAccount.id,
          date: cleanDate || '2026-01-01',
          time: cleanTime,
          amountCents: mov.amountCents,
          direction: mov.direction,
          normalizedDescription: normDesc,
        }),
        classification: 'DADOS_INCOMPLETOS',
        classificationReason: 'Data, valor ou descrição ausentes ou inválidos.',
        selected: false,
      };
      records.push(rec);
      incompleteCount += 1;
      ignoredCount += 1;
      continue;
    }

    const fp = computeTransactionFingerprint({
      accountId: targetAccount.id,
      date: cleanDate,
      time: cleanTime,
      amountCents: mov.amountCents,
      direction: mov.direction,
      normalizedDescription: normDesc,
    });
    const fpNoTime = computeTransactionFingerprint({
      accountId: targetAccount.id,
      date: cleanDate,
      time: undefined,
      amountCents: mov.amountCents,
      direction: mov.direction,
      normalizedDescription: normDesc,
    });

    const trimmedExt = mov.externalId ? mov.externalId.trim() : undefined;
    const matchByExt = trimmedExt ? existingExternalIds.get(trimmedExt) : undefined;
    const matchByFp = existingFingerprints.get(fp) || existingFingerprints.get(fpNoTime);
    const matchInBatch = seenInBatch.has(fp);
    seenInBatch.add(fp);

    let classification: TransactionClassification = 'NOVA_TRANSACAO';
    let reason = 'Movimentação nova sem correspondência prévia.';
    let matchedId: string | undefined;

    if (matchByExt) {
      classification = 'DUPLICIDADE_CONFIRMADA';
      reason = `Identificador bancário externo original (${trimmedExt}) já cadastrado.`;
      matchedId = matchByExt.id;
      confirmedDuplicatesCount += 1;
      ignoredCount += 1;
    } else if (matchByFp || matchInBatch) {
      classification = 'DUPLICIDADE_CONFIRMADA';
      reason = matchInBatch
        ? 'Movimentação repetida dentro do mesmo lote de importação.'
        : 'Impressão digital exata (conta, data, valor, direção e descrição) já existente.';
      matchedId = matchByFp?.id;
      confirmedDuplicatesCount += 1;
      ignoredCount += 1;
    } else {
      // Heurística de possível duplicidade (mesma data, mesmo valor, descrição muito parecida mas sem ID exato)
      const sameDateAmount = activeExisting.find(
        (t) => t.date === cleanDate && t.amountCents === mov.amountCents && t.direction === mov.direction
      );
      if (sameDateAmount) {
        classification = 'POSSIVEL_DUPLICIDADE';
        reason = 'Mesma data e valor encontrados com descrição semelhante. Requer conferência.';
        matchedId = sameDateAmount.id;
        possibleDuplicatesCount += 1;
      } else {
        newCount += 1;
      }
    }

    const selected = classification === 'NOVA_TRANSACAO';

    records.push({
      id: generateEntityId('mov'),
      rawRowIndex: mov.rawRowIndex,
      date: cleanDate,
      time: cleanTime,
      description: cleanDesc,
      normalizedDescription: normDesc,
      amountCents: mov.amountCents,
      direction: mov.direction,
      externalId: mov.externalId,
      fingerprint: fp,
      classification,
      classificationReason: reason,
      matchedExistingTransactionId: matchedId,
      selected,
    });
  }

  const batchId = `batch-${Date.now().toString(16)}`;

  return {
    batchId,
    fileName,
    sourceType,
    accountId: targetAccount.id,
    accountName: `${targetAccount.institutionName} · ${targetAccount.accountName}`,
    importedAtIso: new Date().toISOString(),
    operator: operatorLabel,
    totalAnalyzed: movements.length,
    newCount,
    confirmedDuplicatesCount,
    possibleDuplicatesCount,
    incompleteCount,
    ignoredCount,
    records,
  };
}
