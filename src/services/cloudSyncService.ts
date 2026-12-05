import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  onSnapshot,
  query,
  setDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  Account,
  Asset,
  Boleto,
  CategoryBudget,
  CategoryRule,
  CreditCard,
  Debt,
  DocumentItem,
  Transaction,
} from '../types';
import type { SalaryDataset } from '../types-sub/salary';
import {
  AppDataset,
  AppSettingsSnapshot,
  BackupSummaryCounts,
  applyBackupDataset,
  computeDatasetChecksum,
  getBackupCounts,
  sanitizeDocumentsForMetadata,
} from './backupService';
import {
  captureAndValidateExistingLocalBackup,
  countDatasetRecords,
  hasNonEmptyDataset,
} from './dataProtectionService';
import { OperationType, firestoreDb, handleFirestoreError } from './firebaseClient';
import { db, type CloudSyncQueueRecord } from './indexedDb';
import { readRawKeySafe, removeRawKeySafe, writeStringSafe } from './storage';
import type { AuthUserSummary } from './authService';
import {
  sanitizeVisualState,
  serializeVisualStateForCloud,
} from '../utils/visualTheme';

export type SyncStatus =
  | 'IDLE'
  | 'SYNCING'
  | 'SYNCED'
  | 'PENDING_OFFLINE'
  | 'CONFLICT'
  | 'UNVERIFIED_EMAIL'
  | 'ERROR';

export type ConflictResolutionStrategy = 'KEEP_LOCAL' | 'USE_CLOUD' | 'MERGE_BOTH';

export interface SyncConflictState {
  uid: string;
  previousOwnerUid?: string | null;
  detectedAt: string;
  localDataset: AppDataset;
  cloudDataset: AppDataset;
  localCounts: BackupSummaryCounts;
  cloudCounts: BackupSummaryCounts;
  localHash: string;
  cloudHash: string;
}

export interface CloudReconciliationResult {
  outcome:
    | 'EMPTY_BOTH'
    | 'PULLED_CLOUD'
    | 'MIGRATED_LOCAL'
    | 'SYNCED_MATCH'
    | 'CONFLICT'
    | 'QUEUED_OFFLINE'
    | 'UNVERIFIED_EMAIL'
    | 'ABORTED_BACKUP_VALIDATION';
  status: SyncStatus;
  statusMessage: string;
  dataset?: AppDataset;
  conflict?: SyncConflictState;
  lastSyncedAt?: string;
  error?: string;
}

const SYNC_QUEUE_FALLBACK_KEY = 'finance_ia_cloud_sync_queue_fallback';
const SYNC_META_FALLBACK_PREFIX = 'finance_ia_sync_meta_';
const MAX_BATCH_OPERATIONS = 350;

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val.trim() : fallback;
  const effective = s || fallback;
  return effective.slice(0, maxLen);
}

function clampNum(val: unknown, min: number, max: number, fallback = 0): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, val));
}

function isValidFirestoreDocId(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    id.length >= 1 &&
    id.length <= 128 &&
    id !== '.' &&
    id !== '..' &&
    !/[/\\]/.test(id)
  );
}

function validTimestampOrFallback(val: unknown, fallback: string): string {
  if (typeof val === 'string') {
    if (val.length >= 10 && val.length <= 64) {
      return val;
    }
    const trimmed = val.trim();
    if (trimmed.length >= 10 && trimmed.length <= 64) {
      return trimmed;
    }
  }
  return fallback;
}

function validDateOrFallback(val: unknown, fallbackDate: string): string {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed.length >= 8 && trimmed.length <= 32) {
      return trimmed;
    }
  }
  return fallbackDate;
}

const VALID_ACCOUNT_TYPES = new Set(['checking', 'savings', 'business', 'investment']);
const VALID_TX_STATUSES = new Set([
  'PLANNED',
  'PENDING',
  'CONFIRMED',
  'CANCELLED',
  'paid',
  'pending',
  'scheduled',
]);
const VALID_TX_ORIGINS = new Set([
  'MANUAL',
  'IMPORT',
  'OPEN_FINANCE',
  'BOLETO',
  'BANK_NOTIFICATION',
]);
const VALID_INCOME_ORIGINS = new Set([
  'salary',
  'boticario',
  'mei',
  'recargapay',
  'nubank',
  'investment',
  'extra',
  'other',
]);
const VALID_CROSS_ENTITY_NATURES = new Set([
  'TRANSFERENCIA_NEUTRA',
  'APORTE_CAPITAL',
  'RETIRADA_SOCIO',
  'DISTRIBUICAO_LUCROS',
  'EMPRESTIMO_SOCIO',
]);
const VALID_CARD_STATUSES = new Set(['OPEN', 'CLOSED', 'PAID']);
const VALID_DEBT_STATUSES = new Set(['ACTIVE', 'PAID', 'RENEGOTIATED']);
const VALID_ASSET_TYPES = new Set([
  'Reserva',
  'Renda Fixa',
  'Renda Variável',
  'Fundos',
  'Produtos Boticário',
  'Outros',
]);
const VALID_DOC_TYPES = new Set(['PDF', 'EPUB', 'Imagem', 'CSV', 'XLSX', 'OFX']);
const VALID_BUDGET_SCOPES = new Set(['CPF', 'CNPJ', 'CONSOLIDATED']);

function serializeLinkedGoogleSheet(
  cfg: Account['linkedGoogleSheet']
): Record<string, unknown> | undefined {
  if (!cfg || typeof cfg !== 'object') return undefined;
  const spreadsheetId = clampStr(cfg.spreadsheetId, 128);
  const sheetTabName = clampStr(cfg.sheetTabName, 128);
  if (!spreadsheetId || !sheetTabName) return undefined;
  return {
    spreadsheetId,
    sheetTabName,
    ...(cfg.spreadsheetName ? { spreadsheetName: clampStr(cfg.spreadsheetName, 256) } : {}),
    ...(cfg.lastSyncedAt ? { lastSyncedAt: clampStr(cfg.lastSyncedAt, 64) } : {}),
    ...(typeof cfg.autoSyncOnLoad === 'boolean' ? { autoSyncOnLoad: cfg.autoSyncOnLoad } : {}),
  };
}

async function getSyncMeta(key: string): Promise<string | null> {
  if (db) {
    try {
      const rec = await db.syncMetadata.get(key);
      if (rec) return rec.value;
    } catch {
      // fall back to localStorage
    }
  }
  return readRawKeySafe(`${SYNC_META_FALLBACK_PREFIX}${key}`);
}

async function setSyncMeta(key: string, value: string): Promise<void> {
  const nowIso = new Date().toISOString();
  writeStringSafe(`${SYNC_META_FALLBACK_PREFIX}${key}`, value);
  if (db) {
    try {
      await db.syncMetadata.put({ key, value, updatedAt: nowIso });
    } catch {
      // ignore IndexedDB mirror error
    }
  }
}

export async function clearActiveOwnerMeta(): Promise<void> {
  removeRawKeySafe(`${SYNC_META_FALLBACK_PREFIX}activeOwnerUid`);
  if (db) {
    try {
      await db.syncMetadata.delete('activeOwnerUid');
    } catch {
      // ignore IndexedDB delete error
    }
  }
}

export async function getLastSyncInfo(uid: string): Promise<{
  lastSyncedAt: string | null;
  lastSyncedHash: string | null;
}> {
  const [lastSyncedAt, lastSyncedHash] = await Promise.all([
    getSyncMeta(`lastSyncedAt:${uid}`),
    getSyncMeta(`lastSyncedHash:${uid}`),
  ]);
  return { lastSyncedAt, lastSyncedHash };
}

function readQueueFallback(): CloudSyncQueueRecord[] {
  const raw = readRawKeySafe(SYNC_QUEUE_FALLBACK_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CloudSyncQueueRecord[]) : [];
  } catch {
    return [];
  }
}

function writeQueueFallback(items: CloudSyncQueueRecord[]): void {
  if (items.length === 0) {
    removeRawKeySafe(SYNC_QUEUE_FALLBACK_KEY);
  } else {
    writeStringSafe(SYNC_QUEUE_FALLBACK_KEY, JSON.stringify(items));
  }
}

export async function getPendingCloudSyncCount(uid: string): Promise<number> {
  if (db) {
    try {
      const rows = await db.syncQueue.where('uid').equals(uid).toArray();
      return rows.length;
    } catch {
      // fallback
    }
  }
  return readQueueFallback().filter((r) => r.uid === uid).length;
}

export async function enqueueCloudDatasetSync(
  uid: string,
  dataset: AppDataset,
  reasonError?: string
): Promise<number> {
  const nowIso = new Date().toISOString();
  const record: CloudSyncQueueRecord = {
    id: `full-sync-${uid}`,
    uid,
    collectionName: 'FULL_DATASET',
    entityId: uid,
    operation: 'FULL_DATASET_SYNC',
    payloadJson: JSON.stringify(dataset),
    status: 'PENDING',
    attempts: 1,
    ...(reasonError ? { lastError: reasonError.slice(0, 240) } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (db) {
    try {
      await db.syncQueue.put(record);
    } catch {
      // fall through to localStorage fallback
    }
  }

  const currentFallback = readQueueFallback().filter((item) => item.id !== record.id);
  currentFallback.push(record);
  writeQueueFallback(currentFallback);

  return getPendingCloudSyncCount(uid);
}

export async function clearCloudSyncQueueForUser(uid: string): Promise<void> {
  if (db) {
    try {
      const keys = await db.syncQueue.where('uid').equals(uid).primaryKeys();
      if (keys.length > 0) {
        await db.syncQueue.bulkDelete(keys);
      }
    } catch {
      // ignore
    }
  }
  const remaining = readQueueFallback().filter((item) => item.uid !== uid);
  writeQueueFallback(remaining);
}

export function serializeAccountDoc(
  uid: string,
  acc: Account,
  nowIso: string,
  existingCreatedAt?: string
): Record<string, unknown> {
  const linkedSheet = serializeLinkedGoogleSheet(acc.linkedGoogleSheet);
  return {
    id: acc.id,
    ownerUid: uid,
    entityId: acc.entityId === 'CNPJ' ? 'CNPJ' : 'CPF',
    institutionName: clampStr(acc.institutionName, 120, 'Instituição'),
    ...(acc.bankCode ? { bankCode: clampStr(acc.bankCode, 16) } : {}),
    ...(acc.logoUrl ? { logoUrl: clampStr(acc.logoUrl, 500) } : {}),
    accountName: clampStr(acc.accountName, 120, 'Conta'),
    accountType: VALID_ACCOUNT_TYPES.has(acc.accountType) ? acc.accountType : 'checking',
    ...(typeof acc.openingBalanceCents === 'number' && Number.isSafeInteger(acc.openingBalanceCents)
      ? { openingBalanceCents: clampNum(acc.openingBalanceCents, -100000000000, 100000000000) }
      : {}),
    ...(typeof acc.balanceCents === 'number' && Number.isSafeInteger(acc.balanceCents)
      ? { balanceCents: clampNum(acc.balanceCents, -100000000000, 100000000000) }
      : {}),
    ...(typeof acc.projectedBalanceCents === 'number' && Number.isSafeInteger(acc.projectedBalanceCents)
      ? { projectedBalanceCents: clampNum(acc.projectedBalanceCents, -100000000000, 100000000000) }
      : {}),
    ...(typeof acc.projectedBalance === 'number' && Number.isFinite(acc.projectedBalance)
      ? { projectedBalance: clampNum(acc.projectedBalance, -1000000000, 1000000000) }
      : {}),
    balance: clampNum(acc.balance, -1000000000, 1000000000, 0),
    openingBalance: clampNum(acc.openingBalance, -1000000000, 1000000000, 0),
    ...(typeof acc.archived === 'boolean' ? { archived: acc.archived } : {}),
    ...(linkedSheet ? { linkedGoogleSheet: linkedSheet } : {}),
    createdAt: validTimestampOrFallback(existingCreatedAt, nowIso),
    updatedAt: nowIso,
  };
}

export function serializeTransactionDoc(
  uid: string,
  tx: Transaction,
  nowIso: string,
  existingCreatedAt?: string
): Record<string, unknown> {
  const safeIncomeOrigin =
    tx.incomeOrigin && VALID_INCOME_ORIGINS.has(tx.incomeOrigin) ? tx.incomeOrigin : undefined;
  const safeCrossEntityNature =
    tx.crossEntityNature && VALID_CROSS_ENTITY_NATURES.has(tx.crossEntityNature)
      ? tx.crossEntityNature
      : undefined;

  return {
    id: tx.id,
    ownerUid: uid,
    entityId: tx.entityId === 'CNPJ' ? 'CNPJ' : 'CPF',
    accountId: clampStr(tx.accountId, 128, 'acc-default'),
    ...(tx.creditCardId ? { creditCardId: clampStr(tx.creditCardId, 128) } : {}),
    date: validDateOrFallback(tx.date, nowIso.slice(0, 10)),
    description: clampStr(tx.description, 300, 'Lançamento'),
    ...(tx.originalDescription
      ? { originalDescription: clampStr(tx.originalDescription, 300) }
      : {}),
    category: clampStr(tx.category, 120, 'Outros'),
    account: clampStr(tx.account, 200, ''),
    ...(typeof tx.amountCents === 'number' && Number.isSafeInteger(tx.amountCents)
      ? { amountCents: clampNum(tx.amountCents, 0, 100000000000) }
      : {}),
    amount: clampNum(tx.amount, 0, 1000000000, 0),
    direction: tx.direction === 'INCOME' ? 'INCOME' : 'EXPENSE',
    status: VALID_TX_STATUSES.has(tx.status) ? tx.status : 'PENDING',
    origin: VALID_TX_ORIGINS.has(tx.origin) ? tx.origin : 'MANUAL',
    ...(typeof tx.isInternalTransfer === 'boolean'
      ? { isInternalTransfer: tx.isInternalTransfer }
      : {}),
    ...(typeof tx.isCardBillPayment === 'boolean'
      ? { isCardBillPayment: tx.isCardBillPayment }
      : {}),
    ...(safeIncomeOrigin ? { incomeOrigin: safeIncomeOrigin } : {}),
    ...(tx.incomeSourceName
      ? { incomeSourceName: clampStr(tx.incomeSourceName, 160) }
      : {}),
    ...(tx.incomeSourceId ? { incomeSourceId: clampStr(tx.incomeSourceId, 128) } : {}),
    ...(typeof tx.installmentCurrent === 'number' &&
    Number.isSafeInteger(tx.installmentCurrent) &&
    tx.installmentCurrent >= 1
      ? { installmentCurrent: clampNum(tx.installmentCurrent, 1, 360) }
      : {}),
    ...(typeof tx.installmentTotal === 'number' &&
    Number.isSafeInteger(tx.installmentTotal) &&
    tx.installmentTotal >= 1
      ? { installmentTotal: clampNum(tx.installmentTotal, 1, 360) }
      : {}),
    ...(typeof tx.confidenceScore === 'number' && Number.isFinite(tx.confidenceScore)
      ? { confidenceScore: clampNum(tx.confidenceScore, 0, 1) }
      : {}),
    ...(typeof tx.reviewRequired === 'boolean' ? { reviewRequired: tx.reviewRequired } : {}),
    ...(tx.operationType ? { operationType: clampStr(tx.operationType, 40) } : {}),
    ...(tx.counterparty ? { counterparty: clampStr(tx.counterparty, 200) } : {}),
    ...(tx.externalId ? { externalId: clampStr(tx.externalId, 200) } : {}),
    ...(tx.salaryRecordId ? { salaryRecordId: clampStr(tx.salaryRecordId, 128) } : {}),
    ...(tx.transferId ? { transferId: clampStr(tx.transferId, 128) } : {}),
    ...(tx.destinationAccountId
      ? { destinationAccountId: clampStr(tx.destinationAccountId, 128) }
      : {}),
    ...(safeCrossEntityNature ? { crossEntityNature: safeCrossEntityNature } : {}),
    ...(tx.importBatchId ? { importBatchId: clampStr(tx.importBatchId, 128) } : {}),
    ...(tx.notes ? { notes: clampStr(tx.notes, 500) } : {}),
    ...(tx.idempotencyKey ? { idempotencyKey: clampStr(tx.idempotencyKey, 160) } : {}),
    ...(tx.reversedTransactionId
      ? { reversedTransactionId: clampStr(tx.reversedTransactionId, 128) }
      : {}),
    ...(tx.reversalTransactionId
      ? { reversalTransactionId: clampStr(tx.reversalTransactionId, 128) }
      : {}),
    ...(tx.cancelledAt ? { cancelledAt: clampStr(tx.cancelledAt, 64) } : {}),
    ...(tx.cancellationReason
      ? { cancellationReason: clampStr(tx.cancellationReason, 300) }
      : {}),
    ...(tx.purchaseDate ? { purchaseDate: clampStr(tx.purchaseDate, 32) } : {}),
    ...(tx.postingDate ? { postingDate: clampStr(tx.postingDate, 32) } : {}),
    ...(tx.billingCycleYm ? { billingCycleYm: clampStr(tx.billingCycleYm, 16) } : {}),
    ...(tx.billingClosingDate ? { billingClosingDate: clampStr(tx.billingClosingDate, 32) } : {}),
    ...(tx.billingDueDate ? { billingDueDate: clampStr(tx.billingDueDate, 32) } : {}),
    ...(tx.cardEntryKind ? { cardEntryKind: clampStr(tx.cardEntryKind, 32) } : {}),
    ...(tx.installmentGroupId ? { installmentGroupId: clampStr(tx.installmentGroupId, 128) } : {}),
    ...(tx.import_hash ? { import_hash: clampStr(tx.import_hash, 128) } : {}),
    createdAt: validTimestampOrFallback(existingCreatedAt, nowIso),
    updatedAt: nowIso,
  };
}

export function serializeCreditCardDoc(
  uid: string,
  card: CreditCard,
  nowIso: string,
  existingCreatedAt?: string
): Record<string, unknown> {
  const linkedSheet = serializeLinkedGoogleSheet(card.linkedGoogleSheet);
  return {
    id: card.id,
    ownerUid: uid,
    entityId: card.entityId === 'CNPJ' ? 'CNPJ' : 'CPF',
    institutionName: clampStr(card.institutionName, 120, 'Banco'),
    ...(card.bankCode ? { bankCode: clampStr(card.bankCode, 16) } : {}),
    ...(card.logoUrl ? { logoUrl: clampStr(card.logoUrl, 500) } : {}),
    ...(card.linkedAccountId ? { linkedAccountId: clampStr(card.linkedAccountId, 128) } : {}),
    cardName: clampStr(card.cardName, 120, 'Cartão'),
    last4: clampStr(card.last4, 8, '0000'),
    limit: clampNum(card.limit, 0, 100000000, 0),
    closingDay: Math.round(clampNum(card.closingDay, 1, 31, 10)),
    dueDay: Math.round(clampNum(card.dueDay, 1, 31, 17)),
    currentInvoiceAmount: clampNum(card.currentInvoiceAmount, 0, 100000000, 0),
    status: VALID_CARD_STATUSES.has(card.status) ? card.status : 'OPEN',
    ...(linkedSheet ? { linkedGoogleSheet: linkedSheet } : {}),
    createdAt: validTimestampOrFallback(existingCreatedAt, nowIso),
    updatedAt: nowIso,
  };
}

export function serializeBoletoDoc(
  uid: string,
  b: Boleto,
  nowIso: string,
  existingCreatedAt?: string
): Record<string, unknown> {
  return {
    id: b.id,
    ownerUid: uid,
    beneficiario: clampStr(b.beneficiario, 160, 'Beneficiário'),
    pagador: clampStr(b.pagador, 160, 'Pagador'),
    instituicao: clampStr(b.instituicao, 120, 'Instituição'),
    linhaDigitavel: clampStr(b.linhaDigitavel, 120, ''),
    vencimento: validDateOrFallback(b.vencimento, nowIso.slice(0, 10)),
    valorOriginal: clampNum(b.valorOriginal, 0, 100000000, 0),
    descricao: clampStr(b.descricao, 300, ''),
    status: b.status === 'PAID' ? 'PAID' : 'PENDING',
    entityId: b.entityId === 'CNPJ' ? 'CNPJ' : 'CPF',
    category: clampStr(b.category, 120, 'Outros'),
    ...(b.paidAt ? { paidAt: clampStr(b.paidAt, 64) } : {}),
    ...(typeof b.paidAmount === 'number' && Number.isFinite(b.paidAmount)
      ? { paidAmount: clampNum(b.paidAmount, 0, 100000000) }
      : {}),
    ...(b.paidAccountId ? { paidAccountId: clampStr(b.paidAccountId, 128) } : {}),
    createdAt: validTimestampOrFallback(existingCreatedAt, nowIso),
    updatedAt: nowIso,
  };
}

export function serializeDebtDoc(
  uid: string,
  d: Debt,
  nowIso: string,
  existingCreatedAt?: string
): Record<string, unknown> {
  return {
    id: d.id,
    ownerUid: uid,
    entityId: d.entityId === 'CNPJ' ? 'CNPJ' : 'CPF',
    creditorName: clampStr(d.creditorName, 160, 'Credor'),
    description: clampStr(d.description, 300, ''),
    originalAmount: clampNum(d.originalAmount, 0, 1000000000, 0),
    outstandingAmount: clampNum(d.outstandingAmount, 0, 1000000000, 0),
    ...(typeof d.installmentAmount === 'number' && Number.isFinite(d.installmentAmount)
      ? { installmentAmount: clampNum(d.installmentAmount, 0, 100000000) }
      : {}),
    ...(typeof d.interestRate === 'number' && Number.isFinite(d.interestRate)
      ? { interestRate: clampNum(d.interestRate, 0, 1000) }
      : {}),
    ...(typeof d.totalInstallments === 'number' &&
    Number.isSafeInteger(d.totalInstallments) &&
    d.totalInstallments >= 1
      ? { totalInstallments: clampNum(d.totalInstallments, 1, 600) }
      : {}),
    ...(typeof d.paidInstallments === 'number' && Number.isSafeInteger(d.paidInstallments)
      ? { paidInstallments: clampNum(d.paidInstallments, 0, 600) }
      : {}),
    ...(d.nextDueDate ? { nextDueDate: clampStr(d.nextDueDate, 32) } : {}),
    dueDay: Math.round(clampNum(d.dueDay, 1, 31, 10)),
    status: VALID_DEBT_STATUSES.has(d.status) ? d.status : 'ACTIVE',
    createdAt: validTimestampOrFallback(existingCreatedAt, nowIso),
    updatedAt: nowIso,
  };
}

export function serializeAssetDoc(
  uid: string,
  a: Asset,
  nowIso: string,
  existingCreatedAt?: string
): Record<string, unknown> {
  return {
    id: a.id,
    ownerUid: uid,
    entityId: a.entityId === 'CNPJ' ? 'CNPJ' : 'CPF',
    assetType: VALID_ASSET_TYPES.has(a.assetType) ? a.assetType : 'Outros',
    institutionName: clampStr(a.institutionName, 120, 'Instituição'),
    description: clampStr(a.description, 300, 'Ativo'),
    currentValue: clampNum(a.currentValue, 0, 1000000000, 0),
    valuationDate: validDateOrFallback(a.valuationDate, nowIso.slice(0, 10)),
    createdAt: validTimestampOrFallback(existingCreatedAt, nowIso),
    updatedAt: nowIso,
  };
}

export function serializeDocumentMetaDoc(
  uid: string,
  d: DocumentItem,
  nowIso: string,
  existingCreatedAt?: string
): Record<string, unknown> {
  const rawType = String(d.type || 'PDF').trim();
  const mappedType = rawType === 'XLS' ? 'XLSX' : rawType;
  const safeType = VALID_DOC_TYPES.has(mappedType) ? mappedType : 'PDF';
  return {
    id: d.id,
    ownerUid: uid,
    name: clampStr(d.name, 200, 'Documento'),
    type: safeType,
    date: clampStr(d.date, 32, nowIso.slice(0, 10)),
    size: clampStr(d.size, 40, '0 KB'),
    status: d.status === 'PROCESSED' ? 'PROCESSED' : 'PENDING',
    hasBlob: Boolean(d.hasBlob),
    ...(d.fileId ? { fileId: clampStr(d.fileId, 160) } : {}),
    ...(d.mimeType ? { mimeType: clampStr(d.mimeType, 120) } : {}),
    ...(d.textContent ? { textContent: clampStr(d.textContent, 12000) } : {}),
    ...(Array.isArray(d.extractedTransactions)
      ? { extractedTransactionsCount: Math.min(10000, d.extractedTransactions.length) }
      : {}),
    createdAt: validTimestampOrFallback(existingCreatedAt, nowIso),
    updatedAt: nowIso,
  };
}

export function serializeBudgetDoc(
  uid: string,
  b: CategoryBudget,
  nowIso: string,
  existingCreatedAt?: string
): Record<string, unknown> {
  return {
    id: b.id,
    ownerUid: uid,
    entityScope: VALID_BUDGET_SCOPES.has(b.entityScope) ? b.entityScope : 'CONSOLIDATED',
    category: clampStr(b.category, 120, 'Outros'),
    limitCents: clampNum(b.limitCents, 0, 100000000000, 0),
    limitAmount: clampNum(b.limitAmount, 0, 1000000000, 0),
    createdAt: validTimestampOrFallback(existingCreatedAt, nowIso),
    updatedAt: validTimestampOrFallback(b.updatedAt, nowIso),
  };
}

export function serializeCategoryRuleDoc(
  uid: string,
  r: CategoryRule,
  nowIso: string,
  existingCreatedAt?: string
): Record<string, unknown> {
  const safeProfile =
    r.profile === 'CPF' || r.profile === 'CNPJ'
      ? r.profile
      : r.entityId === 'CPF' || r.entityId === 'CNPJ'
        ? r.entityId
        : undefined;
  const categoryVal = clampStr(r.category || r.category_id, 120, 'Outros');
  return {
    id: r.id,
    ownerUid: uid,
    keyword: clampStr(r.keyword, 120, 'regra'),
    category: categoryVal,
    ...(r.category_id || categoryVal ? { category_id: clampStr(r.category_id || categoryVal, 120, 'Outros') } : {}),
    ...(safeProfile ? { profile: safeProfile, entityId: safeProfile } : {}),
    ...(r.card_id ? { card_id: clampStr(r.card_id, 128) } : {}),
    ...(r.direction === 'INCOME' || r.direction === 'EXPENSE' ? { direction: r.direction } : {}),
    createdAt: validTimestampOrFallback(existingCreatedAt || r.createdAt, nowIso),
    updatedAt: nowIso,
  };
}

export function serializeSettingsDoc(
  uid: string,
  settings: AppSettingsSnapshot,
  nowIso: string,
  existingCreatedAt?: string
): Record<string, unknown> {
  const rawZoom = clampStr(settings.zoom, 12, '100%');
  const safeZoom = rawZoom.length >= 2 ? rawZoom : '100%';
  return {
    id: 'preferences',
    ownerUid: uid,
    theme: settings.theme === 'dark' ? 'dark' : 'light',
    density:
      settings.density === 'compact' || settings.density === 'enlarged'
        ? settings.density
        : 'standard',
    zoom: safeZoom,
    ...(settings.visualCustomization
      ? { visualCustomization: serializeVisualStateForCloud(settings.visualCustomization) }
      : {}),
    lastSyncAt: nowIso,
    createdAt: validTimestampOrFallback(existingCreatedAt, nowIso),
    updatedAt: nowIso,
  };
}

function stripCloudMeta<T extends Record<string, unknown>>(docData: T): T {
  const { ownerUid: _o, createdAt: _c, updatedAt: _u, ...rest } = docData;
  return rest as T;
}

function userOwnedSubcollectionQuery(uid: string, colName: string) {
  return query(collection(firestoreDb, 'users', uid, colName), where('ownerUid', '==', uid));
}

export async function fetchUserCloudDataset(uid: string): Promise<{
  dataset: AppDataset;
  hasAnyCloudData: boolean;
}> {
  const [
    accSnap,
    txSnap,
    cardSnap,
    bolSnap,
    debtSnap,
    assetSnap,
    docSnap,
    salarySnap,
    budgetSnap,
    ruleSnap,
    settingsSnap,
  ] = await Promise.all([
    getDocs(userOwnedSubcollectionQuery(uid, 'accounts')).catch((e) =>
      handleFirestoreError(e, OperationType.LIST, `users/${uid}/accounts`)
    ),
    getDocs(userOwnedSubcollectionQuery(uid, 'transactions')).catch((e) =>
      handleFirestoreError(e, OperationType.LIST, `users/${uid}/transactions`)
    ),
    getDocs(userOwnedSubcollectionQuery(uid, 'creditCards')).catch((e) =>
      handleFirestoreError(e, OperationType.LIST, `users/${uid}/creditCards`)
    ),
    getDocs(userOwnedSubcollectionQuery(uid, 'boletos')).catch((e) =>
      handleFirestoreError(e, OperationType.LIST, `users/${uid}/boletos`)
    ),
    getDocs(userOwnedSubcollectionQuery(uid, 'debts')).catch((e) =>
      handleFirestoreError(e, OperationType.LIST, `users/${uid}/debts`)
    ),
    getDocs(userOwnedSubcollectionQuery(uid, 'assets')).catch((e) =>
      handleFirestoreError(e, OperationType.LIST, `users/${uid}/assets`)
    ),
    getDocs(userOwnedSubcollectionQuery(uid, 'documents')).catch((e) =>
      handleFirestoreError(e, OperationType.LIST, `users/${uid}/documents`)
    ),
    getDoc(doc(firestoreDb, 'users', uid, 'salaries', 'main')).catch((e) =>
      handleFirestoreError(e, OperationType.GET, `users/${uid}/salaries/main`)
    ),
    getDocs(userOwnedSubcollectionQuery(uid, 'budgets')).catch((e) =>
      handleFirestoreError(e, OperationType.LIST, `users/${uid}/budgets`)
    ),
    getDocs(userOwnedSubcollectionQuery(uid, 'categoryRules')).catch((e) =>
      handleFirestoreError(e, OperationType.LIST, `users/${uid}/categoryRules`)
    ),
    getDoc(doc(firestoreDb, 'users', uid, 'settings', 'preferences')).catch((e) =>
      handleFirestoreError(e, OperationType.GET, `users/${uid}/settings/preferences`)
    ),
  ]);

  const accounts = accSnap.docs.map((d) => stripCloudMeta(d.data()) as unknown as Account);
  const transactions = txSnap.docs.map((d) => stripCloudMeta(d.data()) as unknown as Transaction);
  const creditCards = cardSnap.docs.map((d) => stripCloudMeta(d.data()) as unknown as CreditCard);
  const boletos = bolSnap.docs.map((d) => stripCloudMeta(d.data()) as unknown as Boleto);
  const debts = debtSnap.docs.map((d) => stripCloudMeta(d.data()) as unknown as Debt);
  const assets = assetSnap.docs.map((d) => stripCloudMeta(d.data()) as unknown as Asset);
  const documents = sanitizeDocumentsForMetadata(
    docSnap.docs.map((d) => stripCloudMeta(d.data()) as unknown as DocumentItem)
  );
  const budgets = budgetSnap.docs.map((d) => stripCloudMeta(d.data()) as unknown as CategoryBudget);
  const categoryRules = ruleSnap.docs.map((d) => {
    const raw = stripCloudMeta(d.data()) as unknown as CategoryRule;
    const profile =
      raw.profile === 'CPF' || raw.profile === 'CNPJ'
        ? raw.profile
        : raw.entityId === 'CPF' || raw.entityId === 'CNPJ'
          ? raw.entityId
          : undefined;
    return {
      ...raw,
      category: raw.category || raw.category_id || 'Outros',
      category_id: raw.category_id || raw.category || 'Outros',
      ...(profile ? { profile, entityId: profile } : {}),
    };
  });

  let salaries: SalaryDataset = { sources: [], records: [], adjustments: [] };
  if (salarySnap.exists()) {
    const rawSal = salarySnap.data();
    salaries = {
      sources: Array.isArray(rawSal.sources) ? rawSal.sources : [],
      records: Array.isArray(rawSal.records) ? rawSal.records : [],
      adjustments: Array.isArray(rawSal.adjustments) ? rawSal.adjustments : [],
    };
  }

  let settings: AppSettingsSnapshot | undefined;
  if (settingsSnap.exists()) {
    const rawSet = settingsSnap.data();
    const resolvedTheme: 'light' | 'dark' = rawSet.theme === 'dark' ? 'dark' : 'light';
    settings = {
      theme: resolvedTheme,
      density:
        rawSet.density === 'compact' || rawSet.density === 'enlarged'
          ? rawSet.density
          : 'standard',
      zoom: typeof rawSet.zoom === 'string' ? rawSet.zoom : '100%',
      ...(rawSet.visualCustomization && typeof rawSet.visualCustomization === 'object'
        ? {
            visualCustomization: sanitizeVisualState(
              rawSet.visualCustomization,
              resolvedTheme
            ),
          }
        : {}),
    };
  }

  const dataset: AppDataset = {
    accounts,
    transactions,
    creditCards,
    boletos,
    debts,
    assets,
    documents,
    salaries,
    budgets,
    categoryRules,
    ...(settings ? { settings } : {}),
  };

  return {
    dataset,
    hasAnyCloudData: hasNonEmptyDataset(dataset),
  };
}

interface BatchWriteOp {
  type: 'set' | 'delete';
  path: [string, string, ...string[]];
  data?: Record<string, unknown>;
}

function normalizeForDiff(val: unknown): unknown {
  if (val === undefined) return undefined;
  if (val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) {
    return val.map((item) => normalizeForDiff(item));
  }
  const obj = val as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(obj).sort()) {
    const normalized = normalizeForDiff(obj[key]);
    if (normalized !== undefined) {
      sorted[key] = normalized;
    }
  }
  return sorted;
}

export function areSyncedDocsEquivalent(
  existingDoc: Record<string, unknown> | undefined | null,
  nextDoc: Record<string, unknown>
): boolean {
  if (!existingDoc || typeof existingDoc !== 'object') return false;
  const IGNORED_VOLATILE_KEYS = new Set(['updatedAt', 'lastSyncAt']);

  const pickComparable = (src: Record<string, unknown>) => {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(src).sort()) {
      if (IGNORED_VOLATILE_KEYS.has(key)) continue;
      const val = src[key];
      if (val !== undefined) {
        out[key] = normalizeForDiff(val);
      }
    }
    return out;
  };

  return JSON.stringify(pickComparable(existingDoc)) === JSON.stringify(pickComparable(nextDoc));
}

async function commitSingleOp(op: BatchWriteOp): Promise<void> {
  const ref = doc(firestoreDb, ...op.path);
  try {
    if (op.type === 'set' && op.data) {
      await setDoc(ref, op.data);
    } else if (op.type === 'delete') {
      await deleteDoc(ref);
    }
  } catch (err) {
    let effectiveErr: unknown = err;
    if (op.type === 'set' && op.data) {
      const serverProbe: Record<string, unknown> = {
        pathIdMatches: op.path[op.path.length - 1] === op.data.id,
        pathUidMatches: op.path[1] === op.data.ownerUid,
      };
      try {
        const serverSnap = await getDocFromServer(ref);
        if (serverSnap.exists()) {
          const serverData = serverSnap.data() as Record<string, unknown>;
          const serverCreatedAt = serverData?.createdAt;
          serverProbe.serverExists = true;
          serverProbe.serverIdMatches = serverData?.id === op.data.id;
          serverProbe.serverOwnerMatches = serverData?.ownerUid === op.data.ownerUid;
          serverProbe.serverCreatedAtMatches = serverCreatedAt === op.data.createdAt;
          serverProbe.serverEquivalent = areSyncedDocsEquivalent(serverData, op.data);
          serverProbe.serverKeys = Object.keys(serverData).sort();

          const diffKeys: string[] = [];
          const allKeys = new Set([...Object.keys(serverData), ...Object.keys(op.data)]);
          for (const k of allKeys) {
            if (k === 'updatedAt' || k === 'lastSyncAt') continue;
            if (
              JSON.stringify(normalizeForDiff(serverData[k])) !==
              JSON.stringify(normalizeForDiff(op.data[k]))
            ) {
              diffKeys.push(k);
            }
          }
          serverProbe.diffKeys = diffKeys;

          if (
            typeof serverCreatedAt === 'string' &&
            serverCreatedAt.length >= 10 &&
            serverCreatedAt.length <= 64 &&
            serverCreatedAt !== op.data.createdAt
          ) {
            serverProbe.retriedWithServerCreatedAt = true;
            try {
              await setDoc(ref, { ...op.data, createdAt: serverCreatedAt });
              return;
            } catch (retryErr) {
              effectiveErr = retryErr;
            }
          }
        } else {
          serverProbe.serverExists = false;
        }
      } catch (probeErr) {
        serverProbe.probeError =
          probeErr instanceof Error ? probeErr.message : String(probeErr);
      }

      const fieldMeta = Object.fromEntries(
        Object.entries(op.data).map(([k, v]) => [
          k,
          typeof v === 'string'
            ? `str(${v.length})`
            : typeof v === 'number'
              ? `num(${Number.isFinite(v) ? 'finite' : 'nonfinite'})`
              : typeof v,
        ])
      );
      const enumMeta =
        op.path[2] === 'transactions'
          ? {
              entityId: op.data.entityId,
              direction: op.data.direction,
              status: op.data.status,
              origin: op.data.origin,
              cardEntryKind: op.data.cardEntryKind,
              operationType: op.data.operationType,
            }
          : undefined;
      const errObj = effectiveErr as { code?: string; message?: string };
      console.error('Firestore write rejected payload shape:', op.path.join('/'), {
        code: errObj?.code || 'unknown',
        message: errObj?.message || String(effectiveErr),
        fields: fieldMeta,
        ...(enumMeta ? { enums: enumMeta } : {}),
        serverProbe,
      });
    }
    handleFirestoreError(
      effectiveErr,
      op.type === 'delete' ? OperationType.DELETE : OperationType.WRITE,
      op.path.join('/')
    );
  }
}

async function commitOperationsInChunks(ops: BatchWriteOp[]): Promise<void> {
  if (ops.length === 0) return;
  for (let i = 0; i < ops.length; i += MAX_BATCH_OPERATIONS) {
    const chunk = ops.slice(i, i + MAX_BATCH_OPERATIONS);
    const batch = writeBatch(firestoreDb);
    for (const op of chunk) {
      const ref = doc(firestoreDb, ...op.path);
      if (op.type === 'set' && op.data) {
        batch.set(ref, op.data);
      } else if (op.type === 'delete') {
        batch.delete(ref);
      }
    }
    try {
      await batch.commit();
    } catch {
      // Bisect/isolate failing document so valid records succeed, createdAt mismatches heal, and exact path is reported
      for (const single of chunk) {
        await commitSingleOp(single);
      }
    }
  }
}

async function fetchDocServerFirst(ref: ReturnType<typeof doc>) {
  try {
    return await getDocFromServer(ref);
  } catch {
    return await getDoc(ref).catch(() => null);
  }
}

export interface ExistingServerDocEntry {
  createdAt?: string;
  data: Record<string, unknown>;
}

async function collectExistingServerDocsMap(
  uid: string,
  colName: string
): Promise<Map<string, ExistingServerDocEntry>> {
  const q = userOwnedSubcollectionQuery(uid, colName);
  try {
    const snap = await getDocsFromServer(q).catch(() => getDocs(q));
    const map = new Map<string, ExistingServerDocEntry>();
    snap.docs.forEach((d) => {
      const data = (d.data() ?? {}) as Record<string, unknown>;
      const createdAt = typeof data.createdAt === 'string' ? data.createdAt : undefined;
      map.set(d.id, { createdAt, data });
    });
    return map;
  } catch {
    return new Map();
  }
}

export interface ExistingCloudStateForDiff {
  profileDoc?: Record<string, unknown> | null;
  accounts: Map<string, ExistingServerDocEntry>;
  transactions: Map<string, ExistingServerDocEntry>;
  creditCards: Map<string, ExistingServerDocEntry>;
  boletos: Map<string, ExistingServerDocEntry>;
  debts: Map<string, ExistingServerDocEntry>;
  assets: Map<string, ExistingServerDocEntry>;
  documents: Map<string, ExistingServerDocEntry>;
  salariesDoc?: Record<string, unknown> | null;
  budgets: Map<string, ExistingServerDocEntry>;
  categoryRules: Map<string, ExistingServerDocEntry>;
  settingsDoc?: Record<string, unknown> | null;
}

export function buildDatasetSyncOps(params: {
  user: AuthUserSummary;
  dataset: AppDataset;
  nowIso: string;
  existing: ExistingCloudStateForDiff;
}): BatchWriteOp[] {
  const { user, dataset, nowIso, existing } = params;
  const uid = user.uid;
  const ops: BatchWriteOp[] = [];

  const profileCreatedAt = validTimestampOrFallback(existing.profileDoc?.createdAt, nowIso);
  const safeEmail = clampStr(user.email, 254, `${uid}@user.local`);
  const nextProfileDoc: Record<string, unknown> = {
    uid,
    email: safeEmail.length >= 3 ? safeEmail : `${uid}@user.local`.slice(0, 254),
    ...(user.displayName ? { displayName: clampStr(user.displayName, 120) } : {}),
    ...(user.photoURL ? { photoURL: clampStr(user.photoURL, 500) } : {}),
    lastSyncAt: nowIso,
    createdAt: profileCreatedAt,
    updatedAt: nowIso,
  };
  if (!areSyncedDocsEquivalent(existing.profileDoc, nextProfileDoc)) {
    ops.push({
      type: 'set',
      path: ['users', uid],
      data: nextProfileDoc,
    });
  }

  const enqueueCollectionSync = <T extends { id: string }>(
    colName: string,
    items: T[],
    existingEntries: Map<string, ExistingServerDocEntry>,
    serializer: (item: T, createdAt?: string) => Record<string, unknown>
  ) => {
    const activeById = new Map<string, T>();
    for (const item of items) {
      if (!isValidFirestoreDocId(item?.id)) continue;
      activeById.set(item.id, item);
    }
    for (const [id, item] of activeById.entries()) {
      const serverEntry = existingEntries.get(id);
      const serialized = serializer(item, serverEntry?.createdAt);
      if (serverEntry && areSyncedDocsEquivalent(serverEntry.data, serialized)) {
        continue;
      }
      ops.push({
        type: 'set',
        path: ['users', uid, colName, id],
        data: serialized,
      });
    }
    for (const existingId of existingEntries.keys()) {
      if (!activeById.has(existingId) && isValidFirestoreDocId(existingId)) {
        ops.push({
          type: 'delete',
          path: ['users', uid, colName, existingId],
        });
      }
    }
  };

  enqueueCollectionSync('accounts', dataset.accounts, existing.accounts, (item, createdAt) =>
    serializeAccountDoc(uid, item, nowIso, createdAt)
  );
  enqueueCollectionSync(
    'transactions',
    dataset.transactions,
    existing.transactions,
    (item, createdAt) => serializeTransactionDoc(uid, item, nowIso, createdAt)
  );
  enqueueCollectionSync(
    'creditCards',
    dataset.creditCards,
    existing.creditCards,
    (item, createdAt) => serializeCreditCardDoc(uid, item, nowIso, createdAt)
  );
  enqueueCollectionSync('boletos', dataset.boletos, existing.boletos, (item, createdAt) =>
    serializeBoletoDoc(uid, item, nowIso, createdAt)
  );
  enqueueCollectionSync('debts', dataset.debts, existing.debts, (item, createdAt) =>
    serializeDebtDoc(uid, item, nowIso, createdAt)
  );
  enqueueCollectionSync('assets', dataset.assets, existing.assets, (item, createdAt) =>
    serializeAssetDoc(uid, item, nowIso, createdAt)
  );
  enqueueCollectionSync(
    'documents',
    sanitizeDocumentsForMetadata(dataset.documents),
    existing.documents,
    (item, createdAt) => serializeDocumentMetaDoc(uid, item, nowIso, createdAt)
  );
  enqueueCollectionSync('budgets', dataset.budgets ?? [], existing.budgets, (item, createdAt) =>
    serializeBudgetDoc(uid, item, nowIso, createdAt)
  );
  enqueueCollectionSync(
    'categoryRules',
    dataset.categoryRules ?? [],
    existing.categoryRules,
    (item, createdAt) => serializeCategoryRuleDoc(uid, item, nowIso, createdAt)
  );

  const sal = dataset.salaries ?? { sources: [], records: [], adjustments: [] };
  const salCreatedAt = validTimestampOrFallback(existing.salariesDoc?.createdAt, nowIso);
  const nextSalDoc: Record<string, unknown> = {
    id: 'main',
    ownerUid: uid,
    sources: Array.isArray(sal.sources) ? sal.sources.slice(0, 200) : [],
    records: Array.isArray(sal.records) ? sal.records.slice(0, 2000) : [],
    adjustments: Array.isArray(sal.adjustments) ? sal.adjustments.slice(0, 500) : [],
    createdAt: salCreatedAt,
    updatedAt: nowIso,
  };
  if (!areSyncedDocsEquivalent(existing.salariesDoc, nextSalDoc)) {
    ops.push({
      type: 'set',
      path: ['users', uid, 'salaries', 'main'],
      data: nextSalDoc,
    });
  }

  if (dataset.settings) {
    const setCreatedAt = validTimestampOrFallback(existing.settingsDoc?.createdAt, nowIso);
    const nextSettingsDoc = serializeSettingsDoc(uid, dataset.settings, nowIso, setCreatedAt);
    if (!areSyncedDocsEquivalent(existing.settingsDoc, nextSettingsDoc)) {
      ops.push({
        type: 'set',
        path: ['users', uid, 'settings', 'preferences'],
        data: nextSettingsDoc,
      });
    }
  }

  return ops;
}

const activePushByUid = new Map<string, Promise<{ ok: boolean; syncedAt?: string; error?: string }>>();

export function pushDatasetToFirestore(params: {
  user: AuthUserSummary;
  dataset: AppDataset;
}): Promise<{ ok: boolean; syncedAt?: string; error?: string }> {
  const uid = params.user.uid;
  const prev = activePushByUid.get(uid) ?? Promise.resolve({ ok: true });
  const run = prev
    .catch(() => ({ ok: false }))
    .then(() => executePushDatasetToFirestore(params));
  activePushByUid.set(uid, run);
  return run.finally(() => {
    if (activePushByUid.get(uid) === run) {
      activePushByUid.delete(uid);
    }
  });
}

async function executePushDatasetToFirestore(params: {
  user: AuthUserSummary;
  dataset: AppDataset;
}): Promise<{ ok: boolean; syncedAt?: string; error?: string }> {
  const { user, dataset } = params;
  if (!user.emailVerified) {
    return {
      ok: false,
      error: 'Confirme seu e-mail para liberar a gravação sincronizada na nuvem.',
    };
  }

  const uid = user.uid;
  const nowIso = new Date().toISOString();

  const [
    profileSnap,
    accounts,
    transactions,
    creditCards,
    boletos,
    debts,
    assets,
    documents,
    salSnap,
    budgets,
    categoryRules,
    settingsSnap,
  ] = await Promise.all([
    fetchDocServerFirst(doc(firestoreDb, 'users', uid)),
    collectExistingServerDocsMap(uid, 'accounts'),
    collectExistingServerDocsMap(uid, 'transactions'),
    collectExistingServerDocsMap(uid, 'creditCards'),
    collectExistingServerDocsMap(uid, 'boletos'),
    collectExistingServerDocsMap(uid, 'debts'),
    collectExistingServerDocsMap(uid, 'assets'),
    collectExistingServerDocsMap(uid, 'documents'),
    fetchDocServerFirst(doc(firestoreDb, 'users', uid, 'salaries', 'main')),
    collectExistingServerDocsMap(uid, 'budgets'),
    collectExistingServerDocsMap(uid, 'categoryRules'),
    fetchDocServerFirst(doc(firestoreDb, 'users', uid, 'settings', 'preferences')),
  ]);

  const ops = buildDatasetSyncOps({
    user,
    dataset,
    nowIso,
    existing: {
      profileDoc:
        profileSnap && profileSnap.exists()
          ? (profileSnap.data() as Record<string, unknown>)
          : null,
      accounts,
      transactions,
      creditCards,
      boletos,
      debts,
      assets,
      documents,
      salariesDoc:
        salSnap && salSnap.exists() ? (salSnap.data() as Record<string, unknown>) : null,
      budgets,
      categoryRules,
      settingsDoc:
        settingsSnap && settingsSnap.exists()
          ? (settingsSnap.data() as Record<string, unknown>)
          : null,
    },
  });

  if (ops.length > 0) {
    try {
      await commitOperationsInChunks(ops);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        error: msg,
      };
    }
  }
  const hash = computeDatasetChecksum(dataset);
  await Promise.all([
    setSyncMeta(`lastSyncedAt:${uid}`, nowIso),
    setSyncMeta(`lastSyncedHash:${uid}`, hash),
    setSyncMeta('activeOwnerUid', uid),
    clearCloudSyncQueueForUser(uid),
  ]);

  return { ok: true, syncedAt: nowIso };
}

/**
 * Policy on login/startup:
 * 1. Never overwrite cloud data with an empty local database.
 * 2. Never delete/overwrite existing unmigrated local data without validated backup.
 * 3. Detect genuine divergence between local and cloud and surface explicit conflict resolution.
 */
export async function reconcileCloudAndLocalOnLogin(params: {
  user: AuthUserSummary;
  localDataset: AppDataset;
  isOnline: boolean;
}): Promise<CloudReconciliationResult> {
  const { user, localDataset, isOnline } = params;
  const uid = user.uid;
  const localHasData = hasNonEmptyDataset(localDataset);

  if (!isOnline) {
    if (localHasData) {
      await enqueueCloudDatasetSync(uid, localDataset, 'Dispositivo offline durante inicialização');
    }
    return {
      outcome: 'QUEUED_OFFLINE',
      status: 'PENDING_OFFLINE',
      statusMessage: 'Existem alterações aguardando sincronização.',
    };
  }

  let cloudResult: { dataset: AppDataset; hasAnyCloudData: boolean };
  try {
    cloudResult = await fetchUserCloudDataset(uid);
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const isOfflineErr =
      rawMsg.toLowerCase().includes('client is offline') ||
      rawMsg.toLowerCase().includes('unavailable');

    if (localHasData) {
      await enqueueCloudDatasetSync(
        uid,
        localDataset,
        isOfflineErr ? 'Dispositivo ou Firestore offline' : rawMsg
      );
    }
    return {
      outcome: 'QUEUED_OFFLINE',
      status: 'PENDING_OFFLINE',
      statusMessage: 'Existem alterações aguardando sincronização.',
      error: isOfflineErr ? undefined : rawMsg,
    };
  }

  const { dataset: cloudDataset, hasAnyCloudData: cloudHasData } = cloudResult;

  // Case 1: New empty user + empty cloud
  if (!localHasData && !cloudHasData) {
    const nowIso = new Date().toISOString();
    await setSyncMeta('activeOwnerUid', uid);
    if (user.emailVerified) {
      try {
        const existingProfile = await getDoc(doc(firestoreDb, 'users', uid)).catch(() => null);
        const createdAt = validTimestampOrFallback(
          existingProfile && existingProfile.exists() ? existingProfile.data()?.createdAt : undefined,
          nowIso
        );
        const safeEmail = clampStr(user.email, 254, `${uid}@user.local`);
        await setDoc(doc(firestoreDb, 'users', uid), {
          uid,
          email: safeEmail.length >= 3 ? safeEmail : `${uid}@user.local`.slice(0, 254),
          ...(user.displayName ? { displayName: clampStr(user.displayName, 120) } : {}),
          ...(user.photoURL ? { photoURL: clampStr(user.photoURL, 500) } : {}),
          lastSyncAt: nowIso,
          createdAt,
          updatedAt: nowIso,
        });
      } catch {
        // non-fatal profile bootstrap failure
      }
    }
    return {
      outcome: 'EMPTY_BOTH',
      status: user.emailVerified ? 'SYNCED' : 'UNVERIFIED_EMAIL',
      statusMessage: user.emailVerified
        ? 'Sincronização com a nuvem concluída.'
        : 'Confirme seu e-mail para sincronizar alterações na nuvem.',
      lastSyncedAt: nowIso,
    };
  }

  // Case 2: Empty local device + existing cloud data -> pull safely from cloud
  if (!localHasData && cloudHasData) {
    const nowIso = new Date().toISOString();
    const cloudHash = computeDatasetChecksum(cloudDataset);
    await Promise.all([
      setSyncMeta(`lastSyncedAt:${uid}`, nowIso),
      setSyncMeta(`lastSyncedHash:${uid}`, cloudHash),
      setSyncMeta('activeOwnerUid', uid),
    ]);
    return {
      outcome: 'PULLED_CLOUD',
      status: 'SYNCED',
      statusMessage: 'Sincronização com a nuvem concluída.',
      dataset: cloudDataset,
      lastSyncedAt: nowIso,
    };
  }

  // Case 3: Local device has data + cloud is empty
  if (localHasData && !cloudHasData) {
    const previousOwnerUid = await getSyncMeta('activeOwnerUid');
    if (previousOwnerUid && previousOwnerUid !== uid) {
      return {
        outcome: 'CONFLICT',
        status: 'CONFLICT',
        statusMessage:
          'Esta conta está vazia na nuvem, mas há dados locais da conta anterior. Escolha começar do zero ou importar.',
        conflict: {
          uid,
          previousOwnerUid,
          detectedAt: new Date().toISOString(),
          localDataset,
          cloudDataset,
          localCounts: getBackupCounts(localDataset),
          cloudCounts: getBackupCounts(cloudDataset),
          localHash: computeDatasetChecksum(localDataset),
          cloudHash: computeDatasetChecksum(cloudDataset),
        },
      };
    }

    const backupCheck = captureAndValidateExistingLocalBackup(localDataset, 'pre_migration', uid);
    if (!backupCheck.ok) {
      return {
        outcome: 'ABORTED_BACKUP_VALIDATION',
        status: 'ERROR',
        statusMessage: 'Não foi possível validar o backup. Seus dados originais foram preservados.',
        error: backupCheck.error,
      };
    }

    if (!user.emailVerified) {
      await enqueueCloudDatasetSync(uid, localDataset, 'Aguardando confirmação de e-mail');
      return {
        outcome: 'UNVERIFIED_EMAIL',
        status: 'UNVERIFIED_EMAIL',
        statusMessage: 'Seus dados estão salvos neste dispositivo. Confirme o e-mail para enviar à nuvem.',
      };
    }

    const pushRes = await pushDatasetToFirestore({ user, dataset: localDataset });
    if (!pushRes.ok) {
      await enqueueCloudDatasetSync(uid, localDataset, pushRes.error);
      return {
        outcome: 'QUEUED_OFFLINE',
        status: 'PENDING_OFFLINE',
        statusMessage: 'Existem alterações aguardando sincronização.',
        error: pushRes.error,
      };
    }

    return {
      outcome: 'MIGRATED_LOCAL',
      status: 'SYNCED',
      statusMessage: 'Sincronização com a nuvem concluída.',
      lastSyncedAt: pushRes.syncedAt,
    };
  }

  // Case 4: Both local and cloud have data
  const localHash = computeDatasetChecksum(localDataset);
  const cloudHash = computeDatasetChecksum(cloudDataset);
  const { lastSyncedHash } = await getLastSyncInfo(uid);

  if (localHash === cloudHash) {
    const nowIso = new Date().toISOString();
    await Promise.all([
      setSyncMeta(`lastSyncedAt:${uid}`, nowIso),
      setSyncMeta(`lastSyncedHash:${uid}`, cloudHash),
      setSyncMeta('activeOwnerUid', uid),
    ]);
    return {
      outcome: 'SYNCED_MATCH',
      status: 'SYNCED',
      statusMessage: 'Sincronização com a nuvem concluída.',
      lastSyncedAt: nowIso,
    };
  }

  // If local hasn't changed since last sync and cloud has newer data, adopt cloud cleanly
  if (lastSyncedHash && localHash === lastSyncedHash) {
    const nowIso = new Date().toISOString();
    await Promise.all([
      setSyncMeta(`lastSyncedAt:${uid}`, nowIso),
      setSyncMeta(`lastSyncedHash:${uid}`, cloudHash),
      setSyncMeta('activeOwnerUid', uid),
    ]);
    return {
      outcome: 'PULLED_CLOUD',
      status: 'SYNCED',
      statusMessage: 'Sincronização com a nuvem concluída.',
      dataset: cloudDataset,
      lastSyncedAt: nowIso,
    };
  }

  // Genuine divergence or unmigrated local data alongside existing cloud data -> surface explicit conflict
  return {
    outcome: 'CONFLICT',
    status: 'CONFLICT',
    statusMessage: 'Conflito detectado entre este dispositivo e a nuvem. Escolha qual versão preservar.',
    conflict: {
      uid,
      detectedAt: new Date().toISOString(),
      localDataset,
      cloudDataset,
      localCounts: getBackupCounts(localDataset),
      cloudCounts: getBackupCounts(cloudDataset),
      localHash,
      cloudHash,
    },
  };
}

export async function resolveSyncConflict(params: {
  user: AuthUserSummary;
  conflict: SyncConflictState;
  strategy: ConflictResolutionStrategy;
}): Promise<{
  ok: boolean;
  dataset?: AppDataset;
  syncedAt?: string;
  error?: string;
}> {
  const { user, conflict, strategy } = params;

  // Always protect local data with a validated backup before any conflict resolution
  const backupCheck = captureAndValidateExistingLocalBackup(
    conflict.localDataset,
    'pre_migration',
    user.uid
  );
  if (!backupCheck.ok) {
    return {
      ok: false,
      error: backupCheck.error || 'Não foi possível validar o backup. Seus dados originais foram preservados.',
    };
  }

  if (strategy === 'USE_CLOUD') {
    const nowIso = new Date().toISOString();
    await Promise.all([
      setSyncMeta(`lastSyncedAt:${user.uid}`, nowIso),
      setSyncMeta(`lastSyncedHash:${user.uid}`, conflict.cloudHash),
      setSyncMeta('activeOwnerUid', user.uid),
      clearCloudSyncQueueForUser(user.uid),
    ]);
    return {
      ok: true,
      dataset: conflict.cloudDataset,
      syncedAt: nowIso,
    };
  }

  const targetDataset =
    strategy === 'KEEP_LOCAL'
      ? conflict.localDataset
      : applyBackupDataset(conflict.cloudDataset, conflict.localDataset, 'merge').next;

  if (!user.emailVerified) {
    await enqueueCloudDatasetSync(user.uid, targetDataset, 'Aguardando verificação de e-mail');
    return {
      ok: true,
      dataset: targetDataset,
    };
  }

  const pushRes = await pushDatasetToFirestore({ user, dataset: targetDataset });
  if (!pushRes.ok) {
    await enqueueCloudDatasetSync(user.uid, targetDataset, pushRes.error);
    return {
      ok: false,
      dataset: targetDataset,
      error: pushRes.error,
    };
  }

  return {
    ok: true,
    dataset: targetDataset,
    syncedAt: pushRes.syncedAt,
  };
}

export function subscribeUserCloudTransactions(
  uid: string,
  onRemoteUpdate: () => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const txQuery = userOwnedSubcollectionQuery(uid, 'transactions');
  return onSnapshot(
    txQuery,
    () => {
      onRemoteUpdate();
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, `users/${uid}/transactions`);
      }
    }
  );
}

export async function purgeUserCloudData(uid: string): Promise<void> {
  const subcollections = [
    'accounts',
    'transactions',
    'creditCards',
    'boletos',
    'debts',
    'assets',
    'documents',
    'salaries',
    'budgets',
    'categoryRules',
    'settings',
    'backups',
  ];

  const ops: BatchWriteOp[] = [];
  for (const colName of subcollections) {
    const snap = await getDocs(userOwnedSubcollectionQuery(uid, colName));
    snap.docs.forEach((d) => {
      ops.push({ type: 'delete', path: ['users', uid, colName, d.id] });
    });
  }
  await commitOperationsInChunks(ops);
  try {
    await deleteDoc(doc(firestoreDb, 'users', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}`);
  }
  await clearCloudSyncQueueForUser(uid);
}

export async function saveUserVisualSettingsToFirestore(params: {
  user: AuthUserSummary;
  settings: AppSettingsSnapshot;
}): Promise<{ ok: boolean; syncedAt?: string; error?: string }> {
  const { user, settings } = params;
  if (!user.emailVerified) {
    return {
      ok: false,
      error: 'E-mail aguardando verificação para sincronizar preferências na nuvem.',
    };
  }
  const uid = user.uid;
  const nowIso = new Date().toISOString();
  const ref = doc(firestoreDb, 'users', uid, 'settings', 'preferences');
  try {
    const existing = await fetchDocServerFirst(ref);
    const createdAt = validTimestampOrFallback(
      existing && existing.exists() ? existing.data()?.createdAt : undefined,
      nowIso
    );
    const payload = serializeSettingsDoc(uid, settings, nowIso, createdAt);
    await setDoc(ref, payload);
    return { ok: true, syncedAt: nowIso };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: msg };
  }
}

export function subscribeUserCloudSettings(
  uid: string,
  onRemoteSettings: (settings: AppSettingsSnapshot) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const settingsRef = doc(firestoreDb, 'users', uid, 'settings', 'preferences');
  return onSnapshot(
    settingsRef,
    (snap) => {
      if (!snap.exists()) return;
      const rawSet = snap.data();
      if (!rawSet || rawSet.ownerUid !== uid) return;
      const resolvedTheme: 'light' | 'dark' = rawSet.theme === 'dark' ? 'dark' : 'light';
      onRemoteSettings({
        theme: resolvedTheme,
        density:
          rawSet.density === 'compact' || rawSet.density === 'enlarged'
            ? rawSet.density
            : 'standard',
        zoom: typeof rawSet.zoom === 'string' ? rawSet.zoom : '100%',
        ...(rawSet.visualCustomization && typeof rawSet.visualCustomization === 'object'
          ? {
              visualCustomization: sanitizeVisualState(
                rawSet.visualCustomization,
                resolvedTheme
              ),
            }
          : {}),
      });
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.GET, `users/${uid}/settings/preferences`);
      }
    }
  );
}

export { countDatasetRecords };
