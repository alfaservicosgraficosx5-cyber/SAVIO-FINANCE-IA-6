import {
  DEFAULT_SALARY_DRIVE_FOLDER,
  type SalarySheetFolderConfig,
  type SalarySheetLink,
  type SalarySheetPendingBatch,
  type SalarySheetSnapshot,
  type SalarySheetSyncHistoryEntry,
  type DriveFolderSnapshotItem,
} from '../../types-sub/salarySheet';

const KEY_PREFIX = 'savio_salary_sheet';
const MAX_HISTORY_ENTRIES = 80;

const memoryFallbackStore = new Map<string, string>();

const SENSITIVE_KEY_PATTERN = /(accessToken|refreshToken|clientSecret|idToken|password|bearer)/i;

function resolveStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // ignore storage access issues
  }
  return null;
}

function readKey(key: string): string | null {
  const store = resolveStorage();
  if (store) {
    try {
      return store.getItem(key);
    } catch {
      return memoryFallbackStore.get(key) ?? null;
    }
  }
  return memoryFallbackStore.get(key) ?? null;
}

function writeKey(key: string, value: string): void {
  if (SENSITIVE_KEY_PATTERN.test(value)) {
    throw new Error('Bloqueado: tentativa de persistir credencial ou token OAuth em armazenamento local.');
  }
  memoryFallbackStore.set(key, value);
  const store = resolveStorage();
  if (store) {
    try {
      store.setItem(key, value);
    } catch {
      // ignore quota error; memory fallback keeps session state
    }
  }
}

function removeKey(key: string): void {
  memoryFallbackStore.delete(key);
  const store = resolveStorage();
  if (store) {
    try {
      store.removeItem(key);
    } catch {
      // ignore
    }
  }
}

export function normalizeSalarySheetUid(uid?: string): string {
  const clean = (uid || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  return clean || 'local_default';
}

function getStorageKey(section: string, uid?: string): string {
  return `${KEY_PREFIX}_${section}_${normalizeSalarySheetUid(uid)}`;
}

function safeParseArray<T>(raw: string | null): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function safeParseRecord<T>(raw: string | null): Record<string, T> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, T>)
      : {};
  } catch {
    return {};
  }
}

// ============================================================
// 1. VÍNCULOS DE PLANILHAS E MAPEAMENTO
// ============================================================

export function loadSalarySheetLinks(uid?: string): SalarySheetLink[] {
  const effectiveUid = normalizeSalarySheetUid(uid);
  return safeParseArray<SalarySheetLink>(readKey(getStorageKey('links', effectiveUid))).filter(
    (item) => !item.ownerUid || normalizeSalarySheetUid(item.ownerUid) === effectiveUid
  );
}

export function saveSalarySheetLinks(links: SalarySheetLink[], uid?: string): void {
  const effectiveUid = normalizeSalarySheetUid(uid);
  const foreign = links.find(
    (l) => l.ownerUid && normalizeSalarySheetUid(l.ownerUid) !== effectiveUid
  );
  if (foreign) {
    throw new Error('Acesso negado: vínculo de planilha pertence a outro usuário.');
  }
  const owned = links.map((l) => ({ ...l, ownerUid: effectiveUid }));
  writeKey(getStorageKey('links', effectiveUid), JSON.stringify(owned));
}

export function upsertSalarySheetLink(link: SalarySheetLink, uid?: string): SalarySheetLink[] {
  const effectiveUid = normalizeSalarySheetUid(uid || link.ownerUid);
  if (uid && link.ownerUid && normalizeSalarySheetUid(link.ownerUid) !== effectiveUid) {
    throw new Error('Acesso negado: vínculo de planilha pertence a outro usuário.');
  }
  const current = loadSalarySheetLinks(effectiveUid);
  const nextItem: SalarySheetLink = {
    ...link,
    ownerUid: effectiveUid,
    updatedAt: new Date().toISOString(),
  };
  const idx = current.findIndex(
    (item) => item.id === nextItem.id || item.spreadsheetId === nextItem.spreadsheetId
  );
  const next =
    idx >= 0
      ? current.map((item, i) => (i === idx ? nextItem : item))
      : [nextItem, ...current];
  saveSalarySheetLinks(next, effectiveUid);
  return next;
}

export function removeSalarySheetLink(linkId: string, uid?: string): SalarySheetLink[] {
  const effectiveUid = normalizeSalarySheetUid(uid);
  const next = loadSalarySheetLinks(effectiveUid).filter((item) => item.id !== linkId);
  saveSalarySheetLinks(next, effectiveUid);

  // Also clear pending batch and snapshot for removed link cleanly (never deletes SalaryDataset records!)
  const pending = loadPendingSalaryBatches(effectiveUid);
  if (pending[linkId]) {
    delete pending[linkId];
    writeKey(getStorageKey('pending', effectiveUid), JSON.stringify(pending));
  }
  const snapshots = loadSalarySheetSnapshots(effectiveUid);
  if (snapshots[linkId]) {
    delete snapshots[linkId];
    writeKey(getStorageKey('snapshots', effectiveUid), JSON.stringify(snapshots));
  }
  return next;
}

// ============================================================
// 2. PASTAS DO GOOGLE DRIVE
// ============================================================

export function loadSalaryDriveFolders(uid?: string): SalarySheetFolderConfig[] {
  const effectiveUid = normalizeSalarySheetUid(uid);
  const loaded = safeParseArray<SalarySheetFolderConfig>(
    readKey(getStorageKey('folders', effectiveUid))
  ).filter((f) => !f.ownerUid || normalizeSalarySheetUid(f.ownerUid) === effectiveUid);

  const hasDefault = loaded.some((f) => f.folderId === DEFAULT_SALARY_DRIVE_FOLDER.folderId);
  if (hasDefault) return loaded;

  const nowIso = new Date().toISOString();
  const defaultFolder: SalarySheetFolderConfig = {
    id: `folder-${DEFAULT_SALARY_DRIVE_FOLDER.folderId}`,
    ownerUid: effectiveUid,
    folderId: DEFAULT_SALARY_DRIVE_FOLDER.folderId,
    folderUrl: DEFAULT_SALARY_DRIVE_FOLDER.folderUrl,
    label: DEFAULT_SALARY_DRIVE_FOLDER.label,
    isDefault: true,
    readOnly: true,
    lastStatus: 'UNVERIFIED',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const seeded = [...loaded, defaultFolder];
  writeKey(getStorageKey('folders', effectiveUid), JSON.stringify(seeded));
  return seeded;
}

export function saveSalaryDriveFolders(
  folders: SalarySheetFolderConfig[],
  uid?: string
): void {
  const effectiveUid = normalizeSalarySheetUid(uid);
  const foreign = folders.find(
    (f) => f.ownerUid && normalizeSalarySheetUid(f.ownerUid) !== effectiveUid
  );
  if (foreign) {
    throw new Error('Acesso negado: pasta do Drive pertence a outro usuário.');
  }
  const owned = folders.map((f) => ({ ...f, ownerUid: effectiveUid }));
  writeKey(getStorageKey('folders', effectiveUid), JSON.stringify(owned));
}

export function upsertSalaryDriveFolder(
  folder: SalarySheetFolderConfig,
  uid?: string
): SalarySheetFolderConfig[] {
  const effectiveUid = normalizeSalarySheetUid(uid || folder.ownerUid);
  if (uid && folder.ownerUid && normalizeSalarySheetUid(folder.ownerUid) !== effectiveUid) {
    throw new Error('Acesso negado: pasta do Drive pertence a outro usuário.');
  }
  const current = loadSalaryDriveFolders(effectiveUid);
  const nextItem: SalarySheetFolderConfig = {
    ...folder,
    ownerUid: effectiveUid,
    readOnly: true,
    updatedAt: new Date().toISOString(),
  };
  const idx = current.findIndex((f) => f.folderId === nextItem.folderId);
  const next =
    idx >= 0 ? current.map((f, i) => (i === idx ? nextItem : f)) : [nextItem, ...current];
  saveSalaryDriveFolders(next, effectiveUid);
  return next;
}

export function removeSalaryDriveFolder(folderId: string, uid?: string): SalarySheetFolderConfig[] {
  const effectiveUid = normalizeSalarySheetUid(uid);
  const next = loadSalaryDriveFolders(effectiveUid).filter(
    (f) => f.folderId !== folderId || f.isDefault
  );
  saveSalaryDriveFolders(next, effectiveUid);
  return next;
}

export function loadDriveFolderSnapshot(
  folderId: string,
  uid?: string
): DriveFolderSnapshotItem[] {
  const map = safeParseRecord<DriveFolderSnapshotItem[]>(
    readKey(getStorageKey('folder_snapshots', uid))
  );
  return Array.isArray(map[folderId]) ? map[folderId] : [];
}

export function saveDriveFolderSnapshot(
  folderId: string,
  items: DriveFolderSnapshotItem[],
  uid?: string
): void {
  const effectiveUid = normalizeSalarySheetUid(uid);
  const map = safeParseRecord<DriveFolderSnapshotItem[]>(
    readKey(getStorageKey('folder_snapshots', effectiveUid))
  );
  map[folderId] = items;
  writeKey(getStorageKey('folder_snapshots', effectiveUid), JSON.stringify(map));
}

// ============================================================
// 3. SNAPSHOTS DA ÚLTIMA LEITURA APLICADA
// ============================================================

export function loadSalarySheetSnapshots(
  uid?: string
): Record<string, SalarySheetSnapshot> {
  return safeParseRecord<SalarySheetSnapshot>(readKey(getStorageKey('snapshots', uid)));
}

export function getSalarySheetSnapshot(
  linkId: string,
  uid?: string
): SalarySheetSnapshot | null {
  const all = loadSalarySheetSnapshots(uid);
  return all[linkId] || null;
}

export function saveSalarySheetSnapshot(
  snapshot: SalarySheetSnapshot,
  uid?: string
): void {
  const effectiveUid = normalizeSalarySheetUid(uid || snapshot.ownerUid);
  const all = loadSalarySheetSnapshots(effectiveUid);
  all[snapshot.linkId] = {
    ...snapshot,
    ownerUid: effectiveUid,
  };
  writeKey(getStorageKey('snapshots', effectiveUid), JSON.stringify(all));
}

// ============================================================
// 4. ALTERAÇÕES PENDENTES DE APROVAÇÃO
// ============================================================

export function loadPendingSalaryBatches(
  uid?: string
): Record<string, SalarySheetPendingBatch> {
  return safeParseRecord<SalarySheetPendingBatch>(readKey(getStorageKey('pending', uid)));
}

export function getPendingSalaryBatch(
  linkId: string,
  uid?: string
): SalarySheetPendingBatch | null {
  const all = loadPendingSalaryBatches(uid);
  return all[linkId] || null;
}

export function savePendingSalaryBatch(
  batch: SalarySheetPendingBatch,
  uid?: string
): void {
  const effectiveUid = normalizeSalarySheetUid(uid || batch.ownerUid);
  const all = loadPendingSalaryBatches(effectiveUid);
  all[batch.linkId] = {
    ...batch,
    ownerUid: effectiveUid,
  };
  writeKey(getStorageKey('pending', effectiveUid), JSON.stringify(all));
}

export function clearPendingSalaryBatch(linkId: string, uid?: string): void {
  const effectiveUid = normalizeSalarySheetUid(uid);
  const all = loadPendingSalaryBatches(effectiveUid);
  if (all[linkId]) {
    delete all[linkId];
    writeKey(getStorageKey('pending', effectiveUid), JSON.stringify(all));
  }
}

// ============================================================
// 5. HISTÓRICO E AUDITORIA
// ============================================================

export function loadSalarySheetHistory(uid?: string): SalarySheetSyncHistoryEntry[] {
  return safeParseArray<SalarySheetSyncHistoryEntry>(readKey(getStorageKey('history', uid)));
}

export function appendSalarySheetHistory(
  entry: SalarySheetSyncHistoryEntry,
  uid?: string
): SalarySheetSyncHistoryEntry[] {
  const effectiveUid = normalizeSalarySheetUid(uid || entry.ownerUid);
  const current = loadSalarySheetHistory(effectiveUid);
  const next = [
    {
      ...entry,
      ownerUid: effectiveUid,
    },
    ...current.filter((e) => e.id !== entry.id),
  ].slice(0, MAX_HISTORY_ENTRIES);
  writeKey(getStorageKey('history', effectiveUid), JSON.stringify(next));
  return next;
}

export function updateSalarySheetHistoryEntry(
  entryId: string,
  updater: (entry: SalarySheetSyncHistoryEntry) => SalarySheetSyncHistoryEntry,
  uid?: string
): SalarySheetSyncHistoryEntry[] {
  const effectiveUid = normalizeSalarySheetUid(uid);
  const current = loadSalarySheetHistory(effectiveUid);
  const next = current.map((e) => (e.id === entryId ? updater(e) : e));
  writeKey(getStorageKey('history', effectiveUid), JSON.stringify(next));
  return next;
}

export function clearSalarySheetUserStorage(uid?: string): void {
  const effectiveUid = normalizeSalarySheetUid(uid);
  removeKey(getStorageKey('links', effectiveUid));
  removeKey(getStorageKey('folders', effectiveUid));
  removeKey(getStorageKey('folder_snapshots', effectiveUid));
  removeKey(getStorageKey('snapshots', effectiveUid));
  removeKey(getStorageKey('pending', effectiveUid));
  removeKey(getStorageKey('history', effectiveUid));
}

export function verifyZeroPersistedSalarySheetTokens(): {
  clean: boolean;
  flaggedKeys: string[];
} {
  const flaggedKeys: string[] = [];
  const store = resolveStorage();
  if (store) {
    try {
      for (let i = 0; i < store.length; i += 1) {
        const key = store.key(i);
        if (!key || !key.startsWith(KEY_PREFIX)) continue;
        const val = store.getItem(key) || '';
        if (SENSITIVE_KEY_PATTERN.test(val) || /ya29\.[A-Za-z0-9_-]+/.test(val)) {
          flaggedKeys.push(key);
        }
      }
    } catch {
      // ignore
    }
  }
  return {
    clean: flaggedKeys.length === 0,
    flaggedKeys,
  };
}
