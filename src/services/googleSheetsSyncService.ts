import { sanitizeCellForSheet } from '../utils/sheetGuard';
import type { Direction, EntityId, EntityScope, Transaction } from '../types';
import {
  clearWorkspaceToken,
  getWorkspaceAccessToken,
  signInWithGoogleWorkspace,
} from './googleWorkspace';

/**
 * Sincronização bidirecional com uma "Planilha Mestre" no Google Drive.
 *
 * Escopo necessário: apenas `drive.file` (a planilha é criada pelo app ou escolhida no Google Picker).
 * A API do Google Sheets aceita esse escopo para arquivos que o app criou/abriu.
 */
export const SHEETS_SCOPES = ['https://www.googleapis.com/auth/drive.file'] as const;

export const TRANSACTIONS_TAB = 'Transacoes';
export const PASTE_TAB = 'Colar_Extrato';
const README_TAB = 'LEIA-ME';

const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE_API = 'https://www.googleapis.com/drive/v3/files';

export const TRANSACTION_HEADERS = [
  'ID',
  'Data',
  'Descrição',
  'Categoria',
  'Valor',
  'ID_Cartao',
  'ID_Conta',
  'Status',
  'Atualizado_Em',
] as const;

export const SHEET_TRANSACTIONS_HEADERS = [
  'ID',
  'Data',
  'Descrição',
  'Categoria',
  'Valor',
  'ID_Cartao',
  'ID_Conta',
  'Status',
  'Atualizado_Em',
  'Titularidade',
  'Direcao',
] as const;

export interface SheetTransactionRow {
  id: string;
  date: string; // YYYY-MM-DD
  description: string;
  category: string;
  amount: number; // positivo = despesa, negativo = receita/estorno
  creditCardId?: string;
  accountId?: string;
  status: string; // paid | pending | scheduled
  updatedAt: string;
  entityId?: EntityId;
  direction?: Direction;
  rowNumber1Based?: number;
}

export interface SheetRejectedRow {
  rowNumber: number;
  reason: string;
}

export interface SheetPullResult {
  rows: SheetTransactionRow[];
  rejected: SheetRejectedRow[];
  modifiedTime: string;
}

export interface SheetSyncOutcome {
  updatedCount: number;
  createdCount: number;
  duplicatesCount: number;
}

/** Lançada quando a planilha mudou na nuvem desde a última sincronização. */
export class SheetConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SheetConflictError';
  }
}

export type SyncDiffKind =
  | 'NEW_REMOTE'
  | 'MODIFIED_REMOTE'
  | 'DELETED_REMOTE'
  | 'NEW_LOCAL'
  | 'MODIFIED_LOCAL'
  | 'CONFLICT'
  | 'UNCHANGED';

export interface SheetSyncDiffItem {
  id: string;
  kind: SyncDiffKind;
  appRow?: SheetTransactionRow;
  remoteRow?: SheetTransactionRow;
  baseRow?: SheetTransactionRow;
  remoteRowNumber1Based?: number;
  entityMismatch?: boolean;
  reason?: string;
}

export interface BidirectionalDiffSummary {
  items: SheetSyncDiffItem[];
  newRemote: SheetSyncDiffItem[];
  modifiedRemote: SheetSyncDiffItem[];
  deletedRemote: SheetSyncDiffItem[];
  newLocal: SheetSyncDiffItem[];
  modifiedLocal: SheetSyncDiffItem[];
  conflicts: SheetSyncDiffItem[];
  unchangedCount: number;
  duplicateRemoteIds: string[];
  entityMismatchCount: number;
}

export type ConflictResolutionChoice = 'KEEP_APP' | 'KEEP_SHEET' | 'MANUAL_MERGE';

export interface ConflictResolutionDecision {
  id: string;
  choice: ConflictResolutionChoice;
  mergedRow?: SheetTransactionRow;
}

/**
 * Extrai o ID de uma planilha a partir de uma URL completa ou do próprio ID.
 */
export function extractSpreadsheetId(input: string): string {
  const trimmed = (input || '').trim();
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch && urlMatch[1]) {
    return urlMatch[1];
  }
  return trimmed;
}

// ---------------------------------------------------------------------------
// Conversões seguras (nunca transformam valor inválido em 0 em silêncio)
// ---------------------------------------------------------------------------

/**
 * Converte valor vindo da planilha em número.
 * Aceita número puro, "1.234,56", "R$ 1.234,56", "-R$ 89,90", "(89,90)", "1234.56".
 * Retorna null quando não for possível interpretar (a linha é rejeitada e informada ao usuário).
 */
export function parseMoney(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value === null || value === undefined) return null;

  let text = String(value).trim();
  if (!text) return null;

  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }

  text = text.replace(/R\$|\s/g, '');
  if (text.startsWith('-')) {
    negative = true;
    text = text.slice(1);
  } else if (text.endsWith('-')) {
    negative = true;
    text = text.slice(0, -1);
  } else if (text.startsWith('+')) {
    text = text.slice(1);
  }
  // Qualquer outro caractere (inclusive hífen no meio, como em "12-03") invalida o valor.
  if (!/^[0-9.,]+$/.test(text) || !/[0-9]/.test(text)) return null;

  const lastComma = text.lastIndexOf(',');
  const lastDot = text.lastIndexOf('.');
  let normalized: string;

  if (lastComma >= 0 && lastDot >= 0) {
    // O separador decimal é o que aparece por último.
    normalized =
      lastComma > lastDot
        ? text.replace(/\./g, '').replace(',', '.')
        : text.replace(/,/g, '');
  } else if (lastComma >= 0) {
    normalized = text.replace(/\./g, '').replace(',', '.');
  } else if (lastDot >= 0) {
    // "1.234" (3 dígitos após o ponto) = milhar pt-BR; "1234.56" = decimal.
    const afterDot = text.length - lastDot - 1;
    const dotCount = (text.match(/\./g) || []).length;
    normalized = afterDot === 3 || dotCount > 1 ? text.replace(/\./g, '') : text;
  } else {
    normalized = text;
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return null;
  return negative ? -Math.abs(parsed) : parsed;
}

/**
 * Converte data da planilha em YYYY-MM-DD.
 * Aceita ISO (2026-03-15), dd/mm/aaaa, dd/mm/aa e número serial do Google Sheets.
 * Retorna '' se inválida.
 */
export function normalizeSheetDate(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';

  const isValid = (y: number, m: number, d: number) => {
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  };
  const fmt = (y: number, m: number, d: number) =>
    `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 1 || value > 80000) return '';
    // Serial do Sheets: dia 0 = 30/12/1899
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000);
    return fmt(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }

  const text = String(value).trim();
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
    return isValid(y, m, d) ? fmt(y, m, d) : '';
  }
  const br = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (br) {
    const d = Number(br[1]);
    const m = Number(br[2]);
    let y = Number(br[3]);
    if (br[3].length === 2) y += 2000;
    return isValid(y, m, d) ? fmt(y, m, d) : '';
  }
  return '';
}

function stableHash(input: string): string {
  let h = 5381;
  for (let i = 0; i < input.length; i += 1) {
    h = ((h << 5) + h + input.charCodeAt(i)) | 0;
  }
  return (h >>> 0).toString(36);
}

function parseRowStartOffset(range: string): number {
  const match = range.match(/![A-Za-z]+([0-9]+)/);
  return match ? Math.max(1, Number(match[1])) : 2;
}

function extractTabTitleFromRangeOrTab(tabOrRange: string): string {
  if (!tabOrRange.includes('!')) return tabOrRange;
  const rawTab = tabOrRange.split('!')[0].trim();
  if (rawTab.startsWith("'") && rawTab.endsWith("'") && rawTab.length >= 2) {
    return rawTab.slice(1, -1).replace(/''/g, "'");
  }
  return rawTab;
}

// ---------------------------------------------------------------------------
// Autenticação e requisições
// ---------------------------------------------------------------------------

/** Usa SEMPRE o mesmo token do app (um único login Google, com validade controlada). */
export async function authorizeGoogleSheets(): Promise<string> {
  const existing = getWorkspaceAccessToken();
  if (existing) return existing;
  const { accessToken } = await signInWithGoogleWorkspace();
  return accessToken;
}

async function googleRequest<T>(
  token: string,
  url: string,
  init: RequestInit | undefined,
  fallbackMessage: string
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init?.headers || {}) },
  });
  if (res.ok) {
    return (res.status === 204 ? {} : await res.json()) as T;
  }
  const errData = await res.json().catch(() => ({}));
  const apiMsg: string | undefined = errData?.error?.message;
  if (res.status === 400) {
    throw new Error(
      `Requisição inválida ao Google Sheets/Drive (400): ${apiMsg || 'verifique os parâmetros e IDs.'}`
    );
  }
  if (res.status === 401) {
    clearWorkspaceToken();
    throw new Error('Autenticação Google inválida ou expirada (401). Conecte novamente.');
  }
  if (res.status === 403) {
    throw new Error(
      `Falta de permissão ou escopo no Google (403): ${
        apiMsg || 'se a planilha não foi criada pelo app, use "Escolher no Drive" para liberar o acesso.'
      }`
    );
  }
  if (res.status === 404) {
    throw new Error(
      `Arquivo ou pasta não encontrado no Google Drive/Sheets (404): ${
        apiMsg || 'confirme se o ID existe, não está na lixeira e foi compartilhado com a conta Google conectada.'
      }`
    );
  }
  if (res.status === 429) {
    throw new Error(
      'Limite de requisições da API do Google atingido (429). Aguarde alguns segundos e tente novamente.'
    );
  }
  const base = `${fallbackMessage}${apiMsg ? `: ${apiMsg}` : ` (${res.status})`}`.replace(/\.$/, '');
  throw new Error(`${base}.`);
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

function quoteTab(tab: string): string {
  return `'${tab.replace(/'/g, "''")}'`;
}

// ---------------------------------------------------------------------------
// Controle de conflito (a planilha foi alterada na nuvem desde a última sincronização?)
// ---------------------------------------------------------------------------

const SYNC_STATE_KEY = 'finance_ia_sheet_sync_state';
type SyncState = Record<string, { modifiedTime: string; syncedAt: string }>;

function readSyncState(): SyncState {
  try {
    return JSON.parse(localStorage.getItem(SYNC_STATE_KEY) || '{}') as SyncState;
  } catch {
    return {};
  }
}

function writeSyncState(spreadsheetId: string, modifiedTime: string) {
  try {
    const state = readSyncState();
    state[spreadsheetId] = { modifiedTime, syncedAt: new Date().toISOString() };
    localStorage.setItem(SYNC_STATE_KEY, JSON.stringify(state));
  } catch {
    // armazenamento indisponível: segue sem controle de conflito
  }
}

async function getModifiedTime(token: string, spreadsheetId: string): Promise<string> {
  const meta = await googleRequest<{ modifiedTime?: string }>(
    token,
    `${DRIVE_API}/${encodeURIComponent(spreadsheetId)}?fields=modifiedTime&supportsAllDrives=true`,
    undefined,
    'Falha ao consultar a planilha no Google Drive'
  );
  return meta.modifiedTime || '';
}

async function ensureTab(token: string, spreadsheetId: string, title: string): Promise<void> {
  const meta = await googleRequest<{ sheets?: Array<{ properties?: { title?: string } }> }>(
    token,
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties.title`,
    undefined,
    'Falha ao ler as abas da planilha'
  );
  if ((meta.sheets || []).some((s) => s.properties?.title === title)) return;
  await googleRequest(
    token,
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ requests: [{ addSheet: { properties: { title } } }] }),
    },
    `Falha ao criar a aba "${title}"`
  );
}

// ---------------------------------------------------------------------------
// Planilha Mestre
// ---------------------------------------------------------------------------

/**
 * Cria no Drive do usuário a "Planilha Mestre" com 3 abas:
 * Colar_Extrato (cole linhas de qualquer extrato), Transacoes (espelho do app) e LEIA-ME.
 */
export async function createMasterSpreadsheet(
  title = 'SAVIO Finanças - Planilha Mestre'
): Promise<{ spreadsheetId: string; url: string }> {
  const token = await authorizeGoogleSheets();

  const created = await googleRequest<{ spreadsheetId: string; spreadsheetUrl?: string }>(
    token,
    `${SHEETS_API}?fields=spreadsheetId,spreadsheetUrl`,
    {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        properties: { title, locale: 'pt_BR' },
        sheets: [
          { properties: { title: PASTE_TAB } },
          { properties: { title: TRANSACTIONS_TAB } },
          { properties: { title: README_TAB } },
        ],
      }),
    },
    'Falha ao criar a planilha mestre no Google Sheets'
  );

  const id = created.spreadsheetId;
  const readme = [
    ['COMO USAR ESTA PLANILHA'],
    [''],
    [`Aba ${PASTE_TAB}: cole aqui linhas de qualquer extrato ou fatura (Data, Descrição, Valor...). No app, use "Importar do Drive".`],
    [`Aba ${TRANSACTIONS_TAB}: espelho dos lançamentos do app. Você pode editar Descrição, Categoria, Valor, Data e Status.`],
    ['Não altere a coluna ID. Linhas SEM ID viram novos lançamentos ao puxar para o app.'],
    ['Valor positivo = despesa; valor negativo = receita/estorno.'],
    ['Status aceitos: paid (pago), pending (pendente), scheduled (agendado).'],
    ['Exclusões devem ser feitas no app (apagar linha aqui não exclui no app).'],
  ];

  await googleRequest(
    token,
    `${SHEETS_API}/${encodeURIComponent(id)}/values:batchUpdate`,
    {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: [
          {
            range: `${quoteTab(PASTE_TAB)}!A1:F1`,
            values: [['Data', 'Descrição', 'Valor', 'Parcela', 'Cartão/Conta', 'Observações']],
          },
          { range: `${quoteTab(TRANSACTIONS_TAB)}!A1:I1`, values: [[...TRANSACTION_HEADERS]] },
          { range: `${quoteTab(README_TAB)}!A1:A${readme.length}`, values: readme },
        ],
      }),
    },
    'Falha ao preparar as abas da planilha mestre'
  );

  return {
    spreadsheetId: id,
    url: created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${id}/edit`,
  };
}

// ---------------------------------------------------------------------------
// Ler (puxar) e gravar (enviar)
// ---------------------------------------------------------------------------

/**
 * Lê a aba de lançamentos. Valores numéricos chegam como número (UNFORMATTED_VALUE),
 * evitando o erro de "R$ 1.234,56" virar 0. Linhas inválidas são rejeitadas e listadas.
 */
export async function pullFromGoogleSheetDetailed(
  spreadsheetId: string,
  tabOrRange = TRANSACTIONS_TAB
): Promise<SheetPullResult> {
  const id = extractSpreadsheetId(spreadsheetId);
  if (!id) throw new Error('ID ou URL da planilha não informado.');

  const token = await authorizeGoogleSheets();
  // Lê o horário ANTES dos valores: se alguém editar no meio, o próximo envio acusa conflito (lado seguro).
  const modifiedTime = await getModifiedTime(token, id);

  const tabName = extractTabTitleFromRangeOrTab(tabOrRange);
  const range = tabOrRange.includes('!') ? tabOrRange : `${quoteTab(tabOrRange)}!A2:I`;
  const startRow = tabOrRange.includes('!') ? parseRowStartOffset(tabOrRange) : 2;

  const data = await googleRequest<{ values?: unknown[][] }>(
    token,
    `${SHEETS_API}/${encodeURIComponent(id)}/values/${encodeURIComponent(range)}?valueRenderOption=UNFORMATTED_VALUE`,
    undefined,
    `Falha ao ler a aba "${tabName}" da planilha`
  );

  const rows: SheetTransactionRow[] = [];
  const rejected: SheetRejectedRow[] = [];

  (data.values || []).forEach((raw, index) => {
    const r = Array.isArray(raw) ? raw : [];
    const rowNumber = index + startRow;
    if (r.every((c) => c === '' || c === null || c === undefined)) return;

    const date = normalizeSheetDate(r[1]);
    if (!date) {
      rejected.push({ rowNumber, reason: `Data inválida (${String(r[1] ?? '')})` });
      return;
    }
    const amount = parseMoney(r[4]);
    if (amount === null) {
      rejected.push({ rowNumber, reason: `Valor inválido (${String(r[4] ?? '')})` });
      return;
    }

    const description = String(r[2] ?? '').trim() || 'Lançamento via Planilha';
    const category = String(r[3] ?? '').trim() || 'Outros';
    const explicitId = String(r[0] ?? '').trim();
    // ID determinístico para linhas novas: reimportar a mesma linha não duplica.
    const rowId = explicitId || `sheet_${stableHash(`${date}|${description}|${amount}|${category}`)}`;

    const entityRaw = String(r[9] ?? '').trim().toUpperCase();
    const entityId: EntityId | undefined =
      entityRaw === 'CPF' || entityRaw === 'CNPJ' ? entityRaw : undefined;

    const dirRaw = String(r[10] ?? '').trim().toUpperCase();
    const direction: Direction | undefined =
      dirRaw === 'INCOME' || dirRaw === 'RECEITA'
        ? 'INCOME'
        : dirRaw === 'EXPENSE' || dirRaw === 'DESPESA'
          ? 'EXPENSE'
          : undefined;

    rows.push({
      id: rowId,
      date,
      description,
      category,
      amount,
      creditCardId: String(r[5] ?? '').trim() || undefined,
      accountId: String(r[6] ?? '').trim() || undefined,
      status: String(r[7] ?? '').trim().toLowerCase() || 'paid',
      updatedAt: String(r[8] ?? '').trim() || new Date().toISOString(),
      ...(entityId ? { entityId } : {}),
      ...(direction ? { direction } : {}),
      rowNumber1Based: rowNumber,
    });
  });

  writeSyncState(id, modifiedTime);
  return { rows, rejected, modifiedTime };
}

/** Compatível com o código antigo: devolve apenas as linhas válidas. */
export async function pullFromGoogleSheet(
  spreadsheetId: string,
  tabOrRange = TRANSACTIONS_TAB
): Promise<SheetTransactionRow[]> {
  return (await pullFromGoogleSheetDetailed(spreadsheetId, tabOrRange)).rows;
}

/**
 * Envia todos os lançamentos para a aba (espelho). Grava com RAW (não interpreta datas/fórmulas),
 * primeiro escreve os dados novos e só depois limpa as linhas que sobraram (sem janela de perda).
 * Se a planilha mudou na nuvem desde a última sincronização, lança SheetConflictError.
 */
export async function pushBackupToGoogleSheet(
  spreadsheetId: string,
  transactions: SheetTransactionRow[],
  tabOrRange = TRANSACTIONS_TAB,
  options: { force?: boolean } = {}
): Promise<void> {
  const id = extractSpreadsheetId(spreadsheetId);
  if (!id) throw new Error('ID ou URL da planilha não informado.');

  const tab = extractTabTitleFromRangeOrTab(tabOrRange);
  const token = await authorizeGoogleSheets();
  const current = await getModifiedTime(token, id);
  const state = readSyncState()[id];

  if (!options.force) {
    if (state && state.modifiedTime !== current) {
      throw new SheetConflictError(
        'A planilha foi alterada na nuvem desde a última sincronização. Clique em "Atualizar Sistema (Puxar)" antes de enviar, para não perder suas edições.'
      );
    }
    if (!state) {
      // Primeira vez com esta planilha: não sobrescrever dados que o app ainda não leu.
      const probe = await googleRequest<{ values?: unknown[][] }>(
        token,
        `${SHEETS_API}/${encodeURIComponent(id)}/values/${encodeURIComponent(`${quoteTab(tab)}!A2:A2`)}`,
        undefined,
        'Falha ao verificar a planilha'
      ).catch(() => ({ values: undefined }));
      if (probe.values && probe.values.length > 0) {
        throw new SheetConflictError(
          'Esta planilha já tem lançamentos que o app ainda não importou. Clique em "Atualizar Sistema (Puxar)" primeiro.'
        );
      }
    }
  }

  await ensureTab(token, id, tab);

  const values: Array<Array<string | number>> = [
    [...TRANSACTION_HEADERS],
    ...transactions.map((tx) => [
      tx.id,
      tx.date,
      tx.description,
      tx.category,
      tx.amount,
      tx.creditCardId || '',
      tx.accountId || '',
      tx.status,
      tx.updatedAt,
    ]),
  ];
  const lastRow = values.length;

  await googleRequest(
    token,
    `${SHEETS_API}/${encodeURIComponent(id)}/values/${encodeURIComponent(`${quoteTab(tab)}!A1:I${lastRow}`)}?valueInputOption=RAW`,
    {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify({ majorDimension: 'ROWS', values }),
    },
    'Falha ao enviar os lançamentos para o Google Sheets'
  );

  await googleRequest(
    token,
    `${SHEETS_API}/${encodeURIComponent(id)}/values/${encodeURIComponent(`${quoteTab(tab)}!A${lastRow + 1}:I`)}:clear`,
    { method: 'POST', headers: JSON_HEADERS, body: '{}' },
    'Falha ao limpar linhas antigas da planilha'
  );

  writeSyncState(id, await getModifiedTime(token, id));
}

// ---------------------------------------------------------------------------
// Helpers do Hub Bidirecional (Central de Planilhas Google)
// ---------------------------------------------------------------------------

export function serializeSheetTransactionRow(
  tx: SheetTransactionRow
): (string | number)[] {
  return [
    sanitizeCellForSheet(tx.id),
    sanitizeCellForSheet(tx.date),
    sanitizeCellForSheet(tx.description),
    sanitizeCellForSheet(tx.category),
    sanitizeCellForSheet(tx.amount),
    sanitizeCellForSheet(tx.creditCardId || ''),
    sanitizeCellForSheet(tx.accountId || ''),
    sanitizeCellForSheet(tx.status),
    sanitizeCellForSheet(tx.updatedAt),
    sanitizeCellForSheet(tx.entityId || 'CPF'),
    sanitizeCellForSheet(tx.direction || (tx.amount < 0 ? 'INCOME' : 'EXPENSE')),
  ];
}

export function hashSheetSyncRow(row: SheetTransactionRow): string {
  const canonical = JSON.stringify({
    id: row.id.trim(),
    date: row.date.trim(),
    description: row.description.trim(),
    category: row.category.trim(),
    amount: Number(row.amount.toFixed(2)),
    creditCardId: (row.creditCardId || '').trim(),
    accountId: (row.accountId || '').trim(),
    status: row.status.trim(),
    entityId: row.entityId || 'CPF',
  });
  let h = 2166136261;
  for (let i = 0; i < canonical.length; i += 1) {
    h ^= canonical.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function transactionsToSheetRows(
  transactions: readonly Transaction[],
  entityFilter: EntityScope = 'CONSOLIDATED'
): SheetTransactionRow[] {
  return transactions
    .filter((t) =>
      entityFilter === 'CONSOLIDATED' ? true : t.entityId === entityFilter
    )
    .map((t) => ({
      id: t.id,
      date: t.date,
      description: t.description,
      category: t.category,
      amount: t.direction === 'EXPENSE' ? Math.abs(t.amount) : -Math.abs(t.amount),
      creditCardId: t.creditCardId || '',
      accountId: t.accountId || '',
      status:
        t.status === 'CONFIRMED'
          ? 'paid'
          : t.status === 'PENDING'
            ? 'pending'
            : t.status === 'CANCELLED'
              ? 'cancelled'
              : 'scheduled',
      updatedAt: t.purchaseDate || t.date || new Date().toISOString(),
      entityId: t.entityId,
      direction: t.direction,
    }));
}

export function computeBidirectionalSyncDiff(params: {
  appTransactions: readonly Transaction[];
  remoteRows: SheetTransactionRow[];
  baseSnapshotRows?: SheetTransactionRow[];
  entityFilter?: EntityScope;
}): BidirectionalDiffSummary {
  const entityFilter = params.entityFilter ?? 'CONSOLIDATED';
  const appRows = transactionsToSheetRows(params.appTransactions, entityFilter);
  const appById = new Map(appRows.map((r) => [r.id, r]));

  const remoteSeenIds = new Set<string>();
  const duplicateRemoteIds: string[] = [];
  const remoteById = new Map<string, SheetTransactionRow>();
  for (const row of params.remoteRows) {
    if (remoteSeenIds.has(row.id)) {
      duplicateRemoteIds.push(row.id);
      continue;
    }
    remoteSeenIds.add(row.id);
    remoteById.set(row.id, row);
  }

  const baseById = new Map(
    (params.baseSnapshotRows || []).map((r) => [r.id, r])
  );

  const allIds = new Set<string>([
    ...appById.keys(),
    ...remoteById.keys(),
    ...baseById.keys(),
  ]);

  const items: SheetSyncDiffItem[] = [];
  let unchangedCount = 0;
  let entityMismatchCount = 0;

  for (const id of allIds) {
    const appRow = appById.get(id);
    const remoteRow = remoteById.get(id);
    const baseRow = baseById.get(id);

    const mismatch =
      entityFilter !== 'CONSOLIDATED' &&
      Boolean(remoteRow?.entityId && remoteRow.entityId !== entityFilter);
    if (mismatch) entityMismatchCount += 1;

    if (remoteRow && !appRow) {
      if (baseRow) {
        items.push({
          id,
          kind: 'NEW_REMOTE',
          remoteRow,
          baseRow,
          remoteRowNumber1Based: remoteRow.rowNumber1Based,
          entityMismatch: mismatch,
          reason: 'Registro presente na planilha (ausente no filtro/lista local).',
        });
      } else {
        items.push({
          id,
          kind: 'NEW_REMOTE',
          remoteRow,
          remoteRowNumber1Based: remoteRow.rowNumber1Based,
          entityMismatch: mismatch,
          reason: 'Novo registro criado no Google Sheets.',
        });
      }
      continue;
    }

    if (appRow && !remoteRow) {
      if (baseRow) {
        items.push({
          id,
          kind: 'DELETED_REMOTE',
          appRow,
          baseRow,
          reason: 'Linha removida no Google Sheets desde a última sincronização (requer revisão).',
        });
      } else {
        items.push({
          id,
          kind: 'NEW_LOCAL',
          appRow,
          reason: 'Novo lançamento no Sávio Finanças ainda não enviado para a planilha.',
        });
      }
      continue;
    }

    if (appRow && remoteRow) {
      const appHash = hashSheetSyncRow(appRow);
      const remoteHash = hashSheetSyncRow(remoteRow);

      if (appHash === remoteHash) {
        unchangedCount += 1;
        continue;
      }

      if (baseRow) {
        const baseHash = hashSheetSyncRow(baseRow);
        const appChanged = appHash !== baseHash;
        const remoteChanged = remoteHash !== baseHash;

        if (appChanged && remoteChanged) {
          items.push({
            id,
            kind: 'CONFLICT',
            appRow,
            remoteRow,
            baseRow,
            remoteRowNumber1Based: remoteRow.rowNumber1Based,
            entityMismatch: mismatch,
            reason: 'Alterado simultaneamente no App e no Google Sheets desde a última sincronização.',
          });
        } else if (remoteChanged) {
          items.push({
            id,
            kind: 'MODIFIED_REMOTE',
            appRow,
            remoteRow,
            baseRow,
            remoteRowNumber1Based: remoteRow.rowNumber1Based,
            entityMismatch: mismatch,
            reason: 'Editado no Google Sheets após a última sincronização.',
          });
        } else {
          items.push({
            id,
            kind: 'MODIFIED_LOCAL',
            appRow,
            remoteRow,
            baseRow,
            remoteRowNumber1Based: remoteRow.rowNumber1Based,
            reason: 'Editado no Sávio Finanças após a última sincronização.',
          });
        }
      } else {
        items.push({
          id,
          kind: 'CONFLICT',
          appRow,
          remoteRow,
          remoteRowNumber1Based: remoteRow.rowNumber1Based,
          entityMismatch: mismatch,
          reason: 'Divergência detectada sem snapshot anterior — escolha qual versão manter.',
        });
      }
    }
  }

  return {
    items,
    newRemote: items.filter((i) => i.kind === 'NEW_REMOTE'),
    modifiedRemote: items.filter((i) => i.kind === 'MODIFIED_REMOTE'),
    deletedRemote: items.filter((i) => i.kind === 'DELETED_REMOTE'),
    newLocal: items.filter((i) => i.kind === 'NEW_LOCAL'),
    modifiedLocal: items.filter((i) => i.kind === 'MODIFIED_LOCAL'),
    conflicts: items.filter((i) => i.kind === 'CONFLICT'),
    unchangedCount,
    duplicateRemoteIds,
    entityMismatchCount,
  };
}

export function resolveConflictDecisions(
  conflicts: SheetSyncDiffItem[],
  decisions: Record<string, ConflictResolutionDecision>
): {
  resolvedToApp: SheetTransactionRow[];
  resolvedToSheet: SheetTransactionRow[];
  unresolvedIds: string[];
} {
  const resolvedToApp: SheetTransactionRow[] = [];
  const resolvedToSheet: SheetTransactionRow[] = [];
  const unresolvedIds: string[] = [];

  for (const conflict of conflicts) {
    const dec = decisions[conflict.id];
    if (!dec) {
      unresolvedIds.push(conflict.id);
      continue;
    }
    if (dec.choice === 'KEEP_APP' && conflict.appRow) {
      resolvedToSheet.push({
        ...conflict.appRow,
        rowNumber1Based: conflict.remoteRowNumber1Based,
      });
    } else if (dec.choice === 'KEEP_SHEET' && conflict.remoteRow) {
      resolvedToApp.push(conflict.remoteRow);
    } else if (dec.choice === 'MANUAL_MERGE' && dec.mergedRow) {
      const merged: SheetTransactionRow = {
        ...dec.mergedRow,
        id: conflict.id,
        updatedAt: new Date().toISOString(),
        rowNumber1Based: conflict.remoteRowNumber1Based,
      };
      resolvedToApp.push(merged);
      resolvedToSheet.push(merged);
    } else {
      unresolvedIds.push(conflict.id);
    }
  }

  return { resolvedToApp, resolvedToSheet, unresolvedIds };
}

export async function executeIncrementalPushSync(
  token: string,
  params: {
    spreadsheetId: string;
    tabTitle: string;
    appTransactions: readonly Transaction[];
    remoteRows: SheetTransactionRow[];
    baseSnapshotRows?: SheetTransactionRow[];
    entityFilter?: EntityScope;
    extraRowUpdates?: SheetTransactionRow[];
    confirmedByUser: boolean;
    createBackupCopyFirst?: boolean;
  }
): Promise<{
  ok: boolean;
  updatedCount: number;
  appendedCount: number;
  backupCopyId?: string;
  nextSnapshotRows: SheetTransactionRow[];
  error?: string;
}> {
  if (!params.confirmedByUser) {
    throw new Error(
      'Envio bloqueado: confirme explicitamente antes de gravar alterações no Google Sheets.'
    );
  }

  const {
    appendRowsToSheet,
    batchUpdateSheetRanges,
    quoteSheetTabTitle,
    validateSpreadsheetId,
  } = await import('./googleSheetsEditorService');

  const cleanId = validateSpreadsheetId(params.spreadsheetId);
  const diff = computeBidirectionalSyncDiff({
    appTransactions: params.appTransactions,
    remoteRows: params.remoteRows,
    baseSnapshotRows: params.baseSnapshotRows,
    entityFilter: params.entityFilter,
  });

  let backupCopyId: string | undefined;
  if (params.createBackupCopyFirst) {
    const { copyDriveFileBackup, findOrCreateDriveFolder } = await import('./googleWorkspace');
    const folder = await findOrCreateDriveFolder(token, 'Sávio Finanças Backups').catch(
      () => null
    );
    const copied = await copyDriveFileBackup(
      token,
      cleanId,
      `Backup_Antes_Sync_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '_')}`,
      folder?.id
    );
    backupCopyId = copied.id;
  }

  const rowUpdates = [
    ...diff.modifiedLocal.map((item) => ({
      row: item.appRow!,
      rowNum: item.remoteRowNumber1Based,
    })),
    ...(params.extraRowUpdates || []).map((row) => ({
      row,
      rowNum: row.rowNumber1Based,
    })),
  ].filter((u) => Boolean(u.rowNum && u.rowNum >= 2));

  let updatedCount = 0;
  let appendedCount = 0;

  try {
    if (params.remoteRows.length === 0) {
      await batchUpdateSheetRanges(token, {
        spreadsheetId: cleanId,
        updates: [
          {
            tabTitle: params.tabTitle,
            rangeA1: 'A1:K1',
            values: [SHEET_TRANSACTIONS_HEADERS.map((h) => sanitizeCellForSheet(h))],
          },
        ],
      });
    }

    if (rowUpdates.length > 0) {
      const updates = rowUpdates.map((u) => ({
        tabTitle: params.tabTitle,
        rangeA1: `${quoteSheetTabTitle(params.tabTitle)}!A${u.rowNum}:K${u.rowNum}`,
        values: [serializeSheetTransactionRow(u.row)],
      }));
      await batchUpdateSheetRanges(token, {
        spreadsheetId: cleanId,
        updates,
      });
      updatedCount = rowUpdates.length;
    }

    const existingRemoteIds = new Set(params.remoteRows.map((r) => r.id));
    const rowsToAppend = diff.newLocal
      .map((item) => item.appRow!)
      .filter((row) => !existingRemoteIds.has(row.id));

    if (rowsToAppend.length > 0) {
      await appendRowsToSheet(token, {
        spreadsheetId: cleanId,
        tabTitle: params.tabTitle,
        rows: rowsToAppend.map(serializeSheetTransactionRow),
      });
      appendedCount = rowsToAppend.length;
    }

    const nextSnapshotRows = transactionsToSheetRows(
      params.appTransactions,
      params.entityFilter ?? 'CONSOLIDATED'
    );

    return {
      ok: true,
      updatedCount,
      appendedCount,
      backupCopyId,
      nextSnapshotRows,
    };
  } catch (err) {
    return {
      ok: false,
      updatedCount,
      appendedCount,
      backupCopyId,
      nextSnapshotRows: params.baseSnapshotRows || params.remoteRows,
      error: err instanceof Error ? err.message : 'Falha parcial durante sincronização.',
    };
  }
}
