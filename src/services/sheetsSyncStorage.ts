import type { EntityScope } from '../types';
import type { SheetTransactionRow } from './googleSheetsSyncService';

export type FinancialSheetModuleKey =
  | 'TRANSACOES'
  | 'CONTAS'
  | 'CARTOES'
  | 'FATURAS'
  | 'SALARIOS'
  | 'RECEITAS'
  | 'DESPESAS'
  | 'BOLETOS'
  | 'DIVIDAS'
  | 'INVESTIMENTOS'
  | 'PLANEJAMENTO'
  | 'RELATORIOS';

export type SheetSyncOperationType =
  | 'OPEN'
  | 'CREATE'
  | 'EDIT_CELL'
  | 'BATCH_EDIT'
  | 'INSERT_ROW'
  | 'ADD_COLUMN'
  | 'DELETE_ROW'
  | 'PULL_SYNC'
  | 'PUSH_SYNC'
  | 'IMPORT_MODULE'
  | 'EXPORT_XLSX'
  | 'BACKUP_DRIVE'
  | 'CONFLICT_RESOLVED';

export interface LinkedSpreadsheetEntry {
  spreadsheetId: string;
  title: string;
  webViewLink?: string;
  defaultTab: string;
  moduleType: FinancialSheetModuleKey;
  entityScope: EntityScope;
  lastSyncedAt?: string;
  lastModifiedTime?: string;
  lastSignature?: string;
  snapshotRows?: SheetTransactionRow[];
}

export interface SheetSyncHistoryEntry {
  id: string;
  ownerUid: string;
  timestamp: string;
  spreadsheetId: string;
  spreadsheetTitle?: string;
  tabName?: string;
  operation: SheetSyncOperationType;
  status: 'SUCCESS' | 'ERROR' | 'CANCELLED' | 'PARTIAL';
  rowsAffected: number;
  summary: string;
  errorDetail?: string;
}

const REGISTRY_PREFIX = 'finance_ia_sheets_registry_v1::';
const HISTORY_PREFIX = 'finance_ia_sheets_history_v1::';

function resolveUidKey(ownerUid?: string): string {
  const clean = (ownerUid || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return clean || 'anonymous-local';
}

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Security check: guarantees sync metadata contains ZERO OAuth tokens.
 */
function stripSensitiveKeys<T>(obj: T): T {
  if (!obj || typeof obj !== 'object') return obj;
  const serialized = JSON.stringify(obj, (key, val) => {
    if (/token|secret|password|authorization|bearer/i.test(key)) {
      return undefined;
    }
    return val;
  });
  return JSON.parse(serialized) as T;
}

export function loadLinkedSpreadsheetsForUser(
  ownerUid?: string
): LinkedSpreadsheetEntry[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(`${REGISTRY_PREFIX}${resolveUidKey(ownerUid)}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LinkedSpreadsheetEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveLinkedSpreadsheetsForUser(
  entries: LinkedSpreadsheetEntry[],
  ownerUid?: string
): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    const safe = stripSensitiveKeys(entries.slice(0, 40));
    storage.setItem(
      `${REGISTRY_PREFIX}${resolveUidKey(ownerUid)}`,
      JSON.stringify(safe)
    );
  } catch {
    // non-fatal storage quota fallback
  }
}

export function upsertLinkedSpreadsheetForUser(
  entry: LinkedSpreadsheetEntry,
  ownerUid?: string
): LinkedSpreadsheetEntry[] {
  const current = loadLinkedSpreadsheetsForUser(ownerUid);
  const idx = current.findIndex((item) => item.spreadsheetId === entry.spreadsheetId);
  const next = [...current];
  if (idx >= 0) {
    next[idx] = { ...current[idx], ...entry };
  } else {
    next.unshift(entry);
  }
  saveLinkedSpreadsheetsForUser(next, ownerUid);
  return next;
}

export function removeLinkedSpreadsheetForUser(
  spreadsheetId: string,
  ownerUid?: string
): LinkedSpreadsheetEntry[] {
  const next = loadLinkedSpreadsheetsForUser(ownerUid).filter(
    (item) => item.spreadsheetId !== spreadsheetId
  );
  saveLinkedSpreadsheetsForUser(next, ownerUid);
  return next;
}

export function loadSheetSyncHistoryForUser(
  ownerUid?: string
): SheetSyncHistoryEntry[] {
  const storage = getStorage();
  if (!storage) return [];
  const uidKey = resolveUidKey(ownerUid);
  try {
    const raw = storage.getItem(`${HISTORY_PREFIX}${uidKey}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as SheetSyncHistoryEntry[]).filter(
      (item) => item.ownerUid === uidKey
    );
  } catch {
    return [];
  }
}

export function appendSheetSyncHistoryForUser(
  entry: Omit<SheetSyncHistoryEntry, 'id' | 'ownerUid' | 'timestamp'>,
  ownerUid?: string
): SheetSyncHistoryEntry[] {
  const storage = getStorage();
  const uidKey = resolveUidKey(ownerUid);
  const created: SheetSyncHistoryEntry = {
    ...entry,
    id:
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `shist-${crypto.randomUUID()}`
        : `shist-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    ownerUid: uidKey,
    timestamp: new Date().toISOString(),
  };

  const current = loadSheetSyncHistoryForUser(ownerUid);
  const next = stripSensitiveKeys([created, ...current].slice(0, 120));
  if (storage) {
    try {
      storage.setItem(`${HISTORY_PREFIX}${uidKey}`, JSON.stringify(next));
    } catch {
      // ignore quota error
    }
  }
  return next;
}

export function clearSheetSyncHistoryForUser(ownerUid?: string): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(`${HISTORY_PREFIX}${resolveUidKey(ownerUid)}`);
  } catch {
    // ignore
  }
}

export function verifyZeroPersistedWorkspaceTokens(): {
  clean: boolean;
  findings: string[];
} {
  const findings: string[] = [];
  if (typeof window === 'undefined') {
    return { clean: true, findings };
  }
  try {
    if (window.sessionStorage.getItem('google_sheets_token')) {
      window.sessionStorage.removeItem('google_sheets_token');
      findings.push('Chave legada google_sheets_token removida do sessionStorage.');
    }
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && /google_sheets_token|workspace_access_token|oauth_access_token/i.test(k)) {
        findings.push(`Chave sensível inesperada encontrada no localStorage: ${k}`);
      }
    }
  } catch {
    // ignore storage access errors in restricted environments
  }
  return { clean: findings.length === 0, findings };
}
