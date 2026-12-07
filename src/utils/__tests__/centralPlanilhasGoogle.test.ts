import { afterEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Account, Boleto, CreditCard, Debt, Asset, Transaction } from '../../types';
import { cents } from '../../domain/money/money';
import {
  buildWorkspaceScopes,
  clearWorkspaceToken,
  getWorkspaceAccessToken,
  getWorkspaceSessionSnapshot,
  setWorkspaceTokenInMemory,
  ensureOkResponse,
} from '../../services/googleWorkspace';
import {
  addColumnsInSheet,
  batchUpdateSheetRanges,
  computeGridSignature,
  deleteRowsFromSheet,
  detectSheetCellType,
  hasDangerousFormulaPayload,
  insertRowsInSheet,
  readMultipleSheetTabs,
  readSheetRange,
  sanitizeCellForWrite,
  updateSingleSheetCell,
  validateSpreadsheetId,
} from '../../services/googleSheetsEditorService';
import {
  computeBidirectionalSyncDiff,
  executeIncrementalPushSync,
  resolveConflictDecisions,
  SheetTransactionRow,
  transactionsToSheetRows,
} from '../../services/googleSheetsSyncService';
import {
  appendSheetSyncHistoryForUser,
  loadLinkedSpreadsheetsForUser,
  loadSheetSyncHistoryForUser,
  upsertLinkedSpreadsheetForUser,
  verifyZeroPersistedWorkspaceTokens,
} from '../../services/sheetsSyncStorage';
import {
  buildModuleMatrix,
  exportModuleToXlsxBytes,
  runSheetIntegrityAudit,
  SHEET_MODULE_TEMPLATES,
} from '../../services/sheetsModuleTemplates';
import { CentralPlanilhasView } from '../../components/sheets/CentralPlanilhasView';
import { GoogleSignInButton } from '../../components/GoogleSignInButton';
import { buildFullBackup, type FullBackupPayload } from '../../services/backupService';

const sampleAccounts: Account[] = [
  {
    id: 'acc-cpf-1',
    entityId: 'CPF',
    institutionName: 'Nubank',
    accountName: 'Conta Pessoal',
    accountType: 'checking',
    openingBalance: 2500,
    balance: 2500,
  },
  {
    id: 'acc-cnpj-1',
    entityId: 'CNPJ',
    institutionName: 'Banco Inter',
    accountName: 'Conta MEI',
    accountType: 'business',
    openingBalance: 8400,
    balance: 8400,
  },
];

const sampleCards: CreditCard[] = [
  {
    id: 'card-cpf-1',
    entityId: 'CPF',
    institutionName: 'Nubank',
    cardName: 'Ultravioleta',
    last4: '1234',
    limit: 10000,
    closingDay: 10,
    dueDay: 17,
    currentInvoiceAmount: 0,
    status: 'OPEN',
  },
];

const sampleBoletos: Boleto[] = [
  {
    id: 'bol-cnpj-1',
    entityId: 'CNPJ',
    beneficiario: 'Receita Federal - DAS MEI',
    pagador: 'Empresa MEI',
    instituicao: 'Banco Inter',
    linhaDigitavel: '85800000000 0 75900000000 0',
    valorOriginal: 75.9,
    vencimento: '2026-12-20',
    descricao: 'Guia mensal DAS',
    category: 'Impostos',
    status: 'PENDING',
  },
];

const sampleDebts: Debt[] = [];
const sampleAssets: Asset[] = [];

const sampleTransactions: Transaction[] = [
  {
    id: 'tx-cpf-1',
    entityId: 'CPF',
    accountId: 'acc-cpf-1',
    account: 'Nubank',
    date: '2026-12-01',
    description: 'Supermercado Central',
    category: 'Alimentação',
    amount: 320.5,
    amountCents: cents(32050),
    direction: 'EXPENSE',
    status: 'CONFIRMED',
    origin: 'MANUAL',
  },
  {
    id: 'tx-cnpj-1',
    entityId: 'CNPJ',
    accountId: 'acc-cnpj-1',
    account: 'Banco Inter',
    date: '2026-12-02',
    description: 'Nota Fiscal Serviço #104',
    category: 'Vendas e Serviços',
    amount: 1900,
    amountCents: cents(190000),
    direction: 'INCOME',
    status: 'CONFIRMED',
    origin: 'MANUAL',
  },
];

const sampleFullBackup: FullBackupPayload = buildFullBackup({
  accounts: sampleAccounts,
  transactions: sampleTransactions,
  creditCards: sampleCards,
  boletos: sampleBoletos,
  debts: sampleDebts,
  assets: sampleAssets,
  documents: [],
});

afterEach(() => {
  vi.unstubAllGlobals();
  clearWorkspaceToken();
});

describe('Central de Planilhas Google — 16 Cenários Obrigatórios', () => {
  it('1. Autenticação Google mantém token apenas em memória e zero tokens em localStorage/sessionStorage', () => {
    const sessStore = new Map<string, string>();
    const localStore = new Map<string, string>();
    const fakeSess = {
      getItem: (k: string) => sessStore.get(k) ?? null,
      setItem: (k: string, v: string) => sessStore.set(k, v),
      removeItem: (k: string) => sessStore.delete(k),
      key: (idx: number) => Array.from(sessStore.keys())[idx] ?? null,
      get length() {
        return sessStore.size;
      },
    };
    const fakeLocal = {
      getItem: (k: string) => localStore.get(k) ?? null,
      setItem: (k: string, v: string) => localStore.set(k, v),
      removeItem: (k: string) => localStore.delete(k),
      key: (idx: number) => Array.from(localStore.keys())[idx] ?? null,
      get length() {
        return localStore.size;
      },
    };
    vi.stubGlobal('window', { sessionStorage: fakeSess, localStorage: fakeLocal });
    vi.stubGlobal('sessionStorage', fakeSess);
    vi.stubGlobal('localStorage', fakeLocal);
    // Simulate legacy session key before verification cleanup
    sessStore.set('google_sheets_token', 'legacy-leaked-token');

    setWorkspaceTokenInMemory('ya29.test-memory-only-token', { expiresInMs: 3600_000 });
    expect(getWorkspaceAccessToken()).toBe('ya29.test-memory-only-token');
    expect(getWorkspaceSessionSnapshot().hasToken).toBe(true);
    expect(getWorkspaceSessionSnapshot().status).toBe('CONNECTED');

    const check = verifyZeroPersistedWorkspaceTokens();
    expect(check.clean).toBe(false);
    expect(check.findings[0]).toContain('google_sheets_token');
    expect(sessStore.has('google_sheets_token')).toBe(false);
    // Re-run verifies storage is now clean
    expect(verifyZeroPersistedWorkspaceTokens().clean).toBe(true);
    expect(getWorkspaceAccessToken()).toBe('ya29.test-memory-only-token');
  });

  it('2. Token expirado (HTTP 401) limpa sessão em memória e sinaliza reconexão sem crash', async () => {
    setWorkspaceTokenInMemory('ya29.expired-token', { expiresInMs: 3600_000 });
    const fake401 = new Response(JSON.stringify({ error: { message: 'Invalid Credentials' } }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });

    await expect(ensureOkResponse(fake401, 'Erro de leitura')).rejects.toThrow(
      /Sessão Google expirada/i
    );
    expect(getWorkspaceAccessToken()).toBeNull();
    expect(getWorkspaceSessionSnapshot().status).toBe('EXPIRED');
  });

  it('3. Leitura de planilha com tipo de célula, fórmulas seguras, neutralização de fórmula perigosa e células vazias', async () => {
    const mockFetch = vi.fn(async (url: string) => {
      if (String(url).includes('valueRenderOption=FORMULA')) {
        return new Response(
          JSON.stringify({
            values: [
              ['ID', 'Data', 'Descrição', 'Valor', 'Fórmula'],
              ['tx-1', '2026-12-01', 'Mercado', 'R$ 150,00', '=SUM(D2:D2)'],
              ['tx-2', '2026-12-02', '', '200.50', '=IMPORTXML("https://evil.test","//a")'],
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          values: [
            ['ID', 'Data', 'Descrição', 'Valor', 'Fórmula'],
            ['tx-1', '2026-12-01', 'Mercado', 'R$ 150,00', '150,00'],
            ['tx-2', '2026-12-02', '', '200.50', '#BLOCKED'],
          ],
        }),
        { status: 200 }
      );
    });
    vi.stubGlobal('fetch', mockFetch);

    const data = await readSheetRange('token-ok', {
      spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
      tabTitle: 'Transacoes',
      rangeA1: 'A1:E10',
    });

    expect(data.totalRows).toBe(3);
    expect(data.totalCols).toBe(5);
    expect(data.rows[1].cells[1].dataType).toBe('date');
    expect(data.rows[1].cells[3].dataType).toBe('currency');
    expect(data.rows[1].cells[4].dataType).toBe('formula');
    expect(data.rows[2].cells[2].dataType).toBe('empty');
    expect(data.warnings.length).toBeGreaterThanOrEqual(1);
    expect(detectSheetCellType('=AVERAGE(A1:A3)', '=AVERAGE(A1:A3)')).toBe('formula');
  });

  it('4. Leitura de múltiplas abas via values:batchGet retorna matriz normalizada por aba', async () => {
    const mockFetch = vi.fn(async (url: string) => {
      expect(String(url)).toContain('values:batchGet');
      return new Response(
        JSON.stringify({
          valueRanges: [
            { range: 'Transacoes!A1:B2', values: [['ID', 'Valor'], ['tx-1', '100']] },
            { range: 'Contas!A1:B2', values: [['ID', 'Banco'], ['acc-1', 'Nubank']] },
          ],
        }),
        { status: 200 }
      );
    });
    vi.stubGlobal('fetch', mockFetch);

    const multi = await readMultipleSheetTabs(
      'token-ok',
      '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
      ['Transacoes', 'Contas']
    );
    expect(multi.Transacoes).toHaveLength(2);
    expect(multi.Contas[1][1]).toBe('Nubank');
  });

  it('5. Edição de célula única envia PUT com sanitização contra formula injection', async () => {
    const calls: Array<{ url: string; body: string; method?: string }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({
          url: String(url),
          body: String(init?.body || ''),
          method: init?.method,
        });
        return new Response(JSON.stringify({ updatedRange: 'Transacoes!C2', updatedCells: 1 }), {
          status: 200,
        });
      })
    );

    const result = await updateSingleSheetCell('token-ok', {
      spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
      tabTitle: 'Transacoes',
      row1Based: 2,
      col1Based: 3,
      value: '=CMD("calc")',
      allowSafeFormula: true,
    });

    expect(result.updatedCells).toBe(1);
    expect(calls[0].method).toBe('PUT');
    const parsedBody = JSON.parse(calls[0].body) as { values: string[][] };
    expect(parsedBody.values[0][0].startsWith("'=")).toBe(true);
  });

  it('6. Edição em lote (values:batchUpdate) aplica múltiplos intervalos com payload sanitizado', async () => {
    let capturedBody = '';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        capturedBody = String(init?.body || '');
        return new Response(
          JSON.stringify({ totalUpdatedCells: 2, responses: [{}, {}] }),
          { status: 200 }
        );
      })
    );

    const res = await batchUpdateSheetRanges('token-ok', {
      spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
      updates: [
        { tabTitle: 'Transacoes', rangeA1: 'C2', values: [['Mercado Livre']] },
        { tabTitle: 'Transacoes', rangeA1: 'E2', values: [['450.00']] },
      ],
    });

    expect(res.totalUpdatedCells).toBe(2);
    expect(res.totalUpdatedResponses).toBe(2);
    expect(capturedBody).toContain('Mercado Livre');
  });

  it('7. Inserção de linha (insertDimension) e adição de coluna (appendDimension) disparam batchUpdate correto', async () => {
    const payloads: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        payloads.push(JSON.parse(String(init?.body || '{}')));
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    await insertRowsInSheet('token-ok', {
      spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
      sheetId: 0,
      startRowIndex0: 2,
      count: 1,
    });
    await addColumnsInSheet('token-ok', {
      spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
      sheetId: 0,
      count: 2,
    });

    expect((payloads[0] as { requests: Array<{ insertDimension: unknown }> }).requests[0].insertDimension).toBeTruthy();
    expect((payloads[1] as { requests: Array<{ appendDimension: { length: number } }> }).requests[0].appendDimension.length).toBe(2);
  });

  it('8. Exclusão de linha é bloqueada sem confirmação explícita e executa apenas quando confirmedByUser=true', async () => {
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({}), { status: 200 }));
    vi.stubGlobal('fetch', fetchSpy);

    await expect(
      deleteRowsFromSheet('token-ok', {
        spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
        sheetId: 0,
        startRowIndex0: 2,
        endRowIndexExclusive0: 3,
        confirmedByUser: false,
      })
    ).rejects.toThrow(/confirmação explícita/i);
    expect(fetchSpy).not.toHaveBeenCalled();

    await deleteRowsFromSheet('token-ok', {
      spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
      sheetId: 0,
      startRowIndex0: 2,
      endRowIndexExclusive0: 3,
      confirmedByUser: true,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('9. Erros 403 (sem permissão), 404 (não encontrada) e 429 (cota) retornam mensagens claras em português', async () => {
    await expect(
      ensureOkResponse(new Response('', { status: 403 }), 'Leitura')
    ).rejects.toThrow(/Permissão insuficiente/i);
    await expect(
      ensureOkResponse(new Response('', { status: 404 }), 'Leitura')
    ).rejects.toThrow(/não encontrad[ao]/i);
    await expect(
      ensureOkResponse(new Response('', { status: 429 }), 'Leitura')
    ).rejects.toThrow(/Limite temporário de requisições|Limite de requisições/i);
  });

  it('10. Bloqueio de duplicação na sincronização incremental App -> Google Sheets', async () => {
    const existingRemote: SheetTransactionRow[] = transactionsToSheetRows(sampleTransactions);
    existingRemote[0].rowNumber1Based = 2;
    existingRemote[1].rowNumber1Based = 3;

    const appendUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        appendUrls.push(String(url));
        return new Response(JSON.stringify({ updates: { updatedRows: 0 } }), { status: 200 });
      })
    );

    const res = await executeIncrementalPushSync('token-ok', {
      spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
      tabTitle: 'Transacoes',
      appTransactions: sampleTransactions,
      remoteRows: existingRemote,
      baseSnapshotRows: existingRemote,
      confirmedByUser: true,
    });

    expect(res.ok).toBe(true);
    expect(res.appendedCount).toBe(0);
    expect(res.updatedCount).toBe(0);
    expect(appendUrls).toHaveLength(0);
  });

  it('11. Detecção de conflitos 3-vias e resolução KEEP_APP, KEEP_SHEET e MANUAL_MERGE', () => {
    const baseRow: SheetTransactionRow = {
      id: 'tx-conflict-1',
      date: '2026-12-01',
      description: 'Compra Original',
      category: 'Compras',
      amount: 100,
      status: 'paid',
      updatedAt: '2026-12-01T10:00:00Z',
      entityId: 'CPF',
      direction: 'EXPENSE',
    };

    const modifiedTx: Transaction = {
      ...sampleTransactions[0],
      id: 'tx-conflict-1',
      description: 'Alterada no App',
      amount: 120,
      amountCents: cents(12000),
    };

    const modifiedRemoteRow: SheetTransactionRow = {
      ...baseRow,
      description: 'Alterada na Planilha',
      amount: 135,
      rowNumber1Based: 4,
    };

    const diff = computeBidirectionalSyncDiff({
      appTransactions: [modifiedTx],
      remoteRows: [modifiedRemoteRow],
      baseSnapshotRows: [baseRow],
    });

    expect(diff.conflicts).toHaveLength(1);

    const keepApp = resolveConflictDecisions(diff.conflicts, {
      'tx-conflict-1': { id: 'tx-conflict-1', choice: 'KEEP_APP' },
    });
    expect(keepApp.resolvedToSheet).toHaveLength(1);
    expect(keepApp.resolvedToSheet[0].description).toBe('Alterada no App');

    const keepSheet = resolveConflictDecisions(diff.conflicts, {
      'tx-conflict-1': { id: 'tx-conflict-1', choice: 'KEEP_SHEET' },
    });
    expect(keepSheet.resolvedToApp).toHaveLength(1);
    expect(keepSheet.resolvedToApp[0].description).toBe('Alterada na Planilha');

    const manualMerge = resolveConflictDecisions(diff.conflicts, {
      'tx-conflict-1': {
        id: 'tx-conflict-1',
        choice: 'MANUAL_MERGE',
        mergedRow: { ...baseRow, description: 'Mesclada Manual', amount: 125 },
      },
    });
    expect(manualMerge.resolvedToApp[0].description).toBe('Mesclada Manual');
    expect(manualMerge.resolvedToSheet[0].amount).toBe(125);
  });

  it('12. Falha no meio da sincronização retorna erro sem corromper o snapshot base', async () => {
    const baseSnapshot = transactionsToSheetRows([sampleTransactions[0]]);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: { message: 'Internal Error' } }), { status: 500 }))
    );

    const firstAttempt = await executeIncrementalPushSync('token-ok', {
      spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
      tabTitle: 'Transacoes',
      appTransactions: sampleTransactions,
      remoteRows: [{ ...baseSnapshot[0], rowNumber1Based: 2 }],
      baseSnapshotRows: baseSnapshot,
      confirmedByUser: true,
    });

    expect(firstAttempt.ok).toBe(false);
    expect(firstAttempt.error).toBeTruthy();
    expect(firstAttempt.nextSnapshotRows).toEqual(baseSnapshot);
  });

  it('13. Recuperação limpa após falha de sincronização na tentativa subsequente', async () => {
    const baseSnapshot = transactionsToSheetRows([sampleTransactions[0]]);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ updates: { updatedRows: 1 } }), { status: 200 }))
    );

    const retryAttempt = await executeIncrementalPushSync('token-ok', {
      spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
      tabTitle: 'Transacoes',
      appTransactions: sampleTransactions,
      remoteRows: [{ ...baseSnapshot[0], rowNumber1Based: 2 }],
      baseSnapshotRows: baseSnapshot,
      confirmedByUser: true,
    });

    expect(retryAttempt.ok).toBe(true);
    expect(retryAttempt.appendedCount).toBe(1);
    expect(retryAttempt.nextSnapshotRows).toHaveLength(2);
  });

  it('14. Integridade financeira, separação estrita CPF vs CNPJ e proteção contra formula injection', () => {
    const dataset = {
      accounts: sampleAccounts,
      transactions: sampleTransactions,
      creditCards: sampleCards,
      boletos: sampleBoletos,
      debts: sampleDebts,
      assets: sampleAssets,
    };

    const cpfMatrix = buildModuleMatrix('TRANSACOES', dataset, 'CPF');
    const cnpjMatrix = buildModuleMatrix('TRANSACOES', dataset, 'CNPJ');

    expect(cpfMatrix.rows.every((r) => r[9] === 'CPF')).toBe(true);
    expect(cnpjMatrix.rows.every((r) => r[9] === 'CNPJ')).toBe(true);
    expect(SHEET_MODULE_TEMPLATES).toHaveLength(12);

    const xlsx = exportModuleToXlsxBytes('CONTAS', dataset, 'CNPJ');
    expect(xlsx.bytes.length).toBeGreaterThan(100);
    expect(xlsx.rowCount).toBe(1);

    expect(hasDangerousFormulaPayload('=IMPORTDATA("http://x")')).toBe(true);
    expect(sanitizeCellForWrite('=IMPORTDATA("http://x")', { allowSafeFormula: true })).toBe(
      '\'=IMPORTDATA("http://x")'
    );
    expect(sanitizeCellForWrite('=SUM(A1:A5)', { allowSafeFormula: true })).toBe('=SUM(A1:A5)');

    const audit = runSheetIntegrityAudit({
      dataset,
      entityFilter: 'CPF',
      loadedRange: {
        spreadsheetId: 'sheet-1',
        tabTitle: 'Transacoes',
        rangeRequested: 'Transacoes!A1:K10',
        signature: 'sig',
        headers: ['ID', 'Data', 'Descrição', 'Categoria', 'Valor', 'Cartão', 'Conta', 'Status', 'Atualizado', 'Direção', 'Titularidade'],
        rawMatrix: [],
        totalRows: 2,
        totalCols: 11,
        warnings: [],
        rows: [
          { rowNumber1Based: 1, rowIdHint: 'ID', cells: [] },
          {
            rowNumber1Based: 2,
            rowIdHint: 'tx-cnpj-leak',
            cells: [
              { row1Based: 2, col1Based: 1, colLetter: 'A', a1Ref: 'A2', displayValue: 'tx-cnpj-leak', dataType: 'text' },
              { row1Based: 2, col1Based: 5, colLetter: 'E', a1Ref: 'E2', displayValue: '500', dataType: 'number' },
              { row1Based: 2, col1Based: 11, colLetter: 'K', a1Ref: 'K2', displayValue: 'CNPJ', dataType: 'text' },
            ],
          },
        ],
      },
    });
    expect(audit.passed).toBe(false);
    expect(audit.entityScopeWarnings).toHaveLength(1);
  });

  it('15. Compatibilidade Android/Capacitor: isolamento por UID, assinatura de grade e validação de IDs sem DOM', () => {
    const store = new Map<string, string>();
    const fakeStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
      key: (idx: number) => Array.from(store.keys())[idx] ?? null,
      get length() {
        return store.size;
      },
    };
    vi.stubGlobal('window', { localStorage: fakeStorage, sessionStorage: fakeStorage });
    vi.stubGlobal('localStorage', fakeStorage);

    expect(
      validateSpreadsheetId(
        'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0'
      )
    ).toBe('1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms');

    upsertLinkedSpreadsheetForUser(
      {
        spreadsheetId: 'sheet-uid-a-123456',
        title: 'Planilha Alpha',
        defaultTab: 'Transacoes',
        moduleType: 'TRANSACOES',
        entityScope: 'CPF',
        lastSyncedAt: '2026-12-05T10:00:00.000Z',
      },
      'uid-alpha'
    );

    appendSheetSyncHistoryForUser(
      {
        operation: 'PUSH_SYNC',
        spreadsheetId: 'sheet-uid-a-123456',
        spreadsheetTitle: 'Planilha Alpha',
        tabName: 'Transacoes',
        rowsAffected: 3,
        summary: 'Sincronizado UID Alpha',
        status: 'SUCCESS',
      },
      'uid-alpha'
    );

    expect(loadLinkedSpreadsheetsForUser('uid-alpha')).toHaveLength(1);
    expect(loadLinkedSpreadsheetsForUser('uid-beta')).toHaveLength(0);
    expect(loadSheetSyncHistoryForUser('uid-alpha')).toHaveLength(1);
    expect(loadSheetSyncHistoryForUser('uid-beta')).toHaveLength(0);

    const sig1 = computeGridSignature([['A', 'B'], ['1', '2']]);
    const sig2 = computeGridSignature([['A', 'B'], ['1', '3']]);
    expect(sig1).not.toBe(sig2);
  });

  it('16. Renderização Web/UI SSR de CentralPlanilhasView e GoogleSignInButton sem falhas e com todas as 9 seções', () => {
    const buttonHtml = renderToStaticMarkup(
      React.createElement(GoogleSignInButton, { onClick: () => {} })
    );
    expect(buttonHtml).toContain('Conectar com Google');
    expect(buttonHtml).toContain('<svg');

    const viewHtml = renderToStaticMarkup(
      React.createElement(CentralPlanilhasView, {
        currentUserUid: 'uid-test',
        accounts: sampleAccounts,
        transactions: sampleTransactions,
        creditCards: sampleCards,
        boletos: sampleBoletos,
        debts: sampleDebts,
        assets: sampleAssets,
        fullBackup: sampleFullBackup,
        onCommitSpreadsheetImport: () => ({ acceptedCount: 0, skippedDuplicatesCount: 0 }),
        onSyncRowsToApp: () => {},
      })
    );

    expect(viewHtml).toContain('Central de Planilhas Google');
    expect(viewHtml).toContain('Minhas planilhas');
    expect(viewHtml).toContain('Abrir planilha');
    expect(viewHtml).toContain('Visualizar dados');
    expect(viewHtml).toContain('Editar planilha');
    expect(viewHtml).toContain('Importar dados');
    expect(viewHtml).toContain('Exportar dados');
    expect(viewHtml).toContain('Sincronização');
    expect(viewHtml).toContain('Histórico de alterações');
    expect(viewHtml).toContain('Auditoria e integridade');
    expect(viewHtml).toContain('Desconectado');
  });

  it('17. Escopos de Drive readonly + Sheets são combinados corretamente e e-mail Google secundário preserva UID do app', () => {
    const driveScopes = buildWorkspaceScopes({
      includeDriveReadonly: true,
      includeSpreadsheets: true,
    });
    expect(driveScopes).toContain('https://www.googleapis.com/auth/drive.file');
    expect(driveScopes).toContain('https://www.googleapis.com/auth/drive.readonly');
    expect(driveScopes).toContain('https://www.googleapis.com/auth/spreadsheets');

    setWorkspaceTokenInMemory('ya29.secondary-google-token', {
      email: 'saviobaia6@gmail.com',
      uid: 'uid-principal-app',
      hasDriveReadonly: true,
    });

    const snap = getWorkspaceSessionSnapshot();
    expect(snap.hasToken).toBe(true);
    expect(snap.googleEmail).toBe('saviobaia6@gmail.com');
    expect(snap.firebaseUid).toBe('uid-principal-app');
    expect(snap.hasDriveReadonly).toBe(true);
  });
});
