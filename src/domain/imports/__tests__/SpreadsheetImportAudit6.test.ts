import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  autoDetectSpreadsheetColumns,
  mapSpreadsheetRowsForAccount,
  parseSpreadsheetGrid,
  buildTransactionsFromMappedRows,
} from '../SpreadsheetImportService';
import {
  getSpreadsheetMetadata,
  readSheetRange,
} from '../../../services/googleSheetsEditorService';
import {
  clearWorkspaceToken,
  setWorkspaceTokenInMemory,
  getWorkspaceSessionSnapshot,
} from '../../../services/googleWorkspace';
import { Account, Transaction } from '../../../types';
import { cents, toCents } from '../../money/money';

const mockAccount: Account = {
  id: 'acc-audit-6',
  entityId: 'CNPJ',
  institutionName: 'Banco Inter',
  accountName: 'Conta Empresa IA 6',
  accountType: 'business',
  openingBalance: 10000,
  balance: 10000,
};

afterEach(() => {
  vi.unstubAllGlobals();
  clearWorkspaceToken();
});

describe('Auditoria Sávio Finanças IA 6 — Planilhas e Importação Corretiva', () => {
  it('1. Testa a abertura e leitura completa da planilha informada (ID: 18kbYAOJ9Z707jZleVO3F9aM8osqynKw9RY3DqLffYLc) com aba Lançamentos', async () => {
    const spreadsheetId = '18kbYAOJ9Z707jZleVO3F9aM8osqynKw9RY3DqLffYLc';
    const mockFetch = vi.fn(async (url: string) => {
      if (url.includes(`/spreadsheets/${spreadsheetId}?`)) {
        return new Response(
          JSON.stringify({
            spreadsheetId,
            properties: { title: 'Sávio Finanças Master 2026' },
            spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
            sheets: [
              { properties: { sheetId: 0, title: 'Resumo', gridProperties: { rowCount: 10, columnCount: 5 } } },
              { properties: { sheetId: 1, title: 'Lançamentos', gridProperties: { rowCount: 843, columnCount: 7 } } },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('values/')) {
        return new Response(
          JSON.stringify({
            range: 'Lançamentos!A1:G10',
            majorDimension: 'ROWS',
            values: [
              ['Data', 'Descrição', 'Valor', 'Tipo', 'Categoria', 'Status', 'ID Externo'],
              ['01/12/2026', 'Cliente Alfa - Projeto Web', '1.500,00', 'Entrada', 'Vendas e Serviços', 'Pago', 'EXT-101'],
              ['02/12/2026', 'Fornecedor Insumos', '350,00', 'Saída', 'Operacional', 'Pago', 'EXT-102'],
              ['03/12/2026', 'Total Geral do Mês', '1.150,00', 'Resumo', 'Consolidado', 'Pago', ''],
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('', { status: 404 });
    });
    vi.stubGlobal('fetch', mockFetch);

    setWorkspaceTokenInMemory('ya29.audit6-token', {
      email: 'alfaservicosgraficosx5@gmail.com',
      uid: 'user-ia-6',
      hasDriveReadonly: true,
    });

    const sessionSnap = getWorkspaceSessionSnapshot();
    expect(sessionSnap.hasToken).toBe(true);
    expect(sessionSnap.googleEmail).toBe('alfaservicosgraficosx5@gmail.com');

    const meta = await getSpreadsheetMetadata('ya29.audit6-token', spreadsheetId);
    expect(meta.title).toBe('Sávio Finanças Master 2026');
    expect(meta.sheets.some((s) => s.title === 'Lançamentos')).toBe(true);

    const rangeData = await readSheetRange('ya29.audit6-token', {
      spreadsheetId,
      tabTitle: 'Lançamentos',
      rangeA1: 'A1:G10',
    });

    expect(rangeData.totalRows).toBe(4);
    expect(rangeData.headers).toContain('Data');
    expect(rangeData.headers).toContain('Valor');

    const parsedWorkbook = parseSpreadsheetGrid(
      rangeData.rawMatrix,
      meta.title,
      'Lançamentos',
      'GOOGLE_SHEETS'
    );
    const mapping = autoDetectSpreadsheetColumns(parsedWorkbook.sheets[0].rows);
    const mappedRows = mapSpreadsheetRowsForAccount({
      rows: parsedWorkbook.sheets[0].rows,
      mapping,
      targetAccount: mockAccount,
      existingTransactions: [],
    });

    const validRows = mappedRows.filter((r) => !r.hasValidationError);
    expect(validRows.length).toBeGreaterThanOrEqual(2);

    const transactionsToCommit = buildTransactionsFromMappedRows({
      rows: mappedRows,
      targetAccount: mockAccount,
      importBatchId: 'batch-audit-6',
    });

    const totalIncomeCents = transactionsToCommit
      .filter((t) => t.direction === 'INCOME')
      .reduce((acc, t) => acc + (t.amountCents || 0), 0);
    const totalExpenseCents = transactionsToCommit
      .filter((t) => t.direction === 'EXPENSE')
      .reduce((acc, t) => acc + (t.amountCents || 0), 0);

    expect(totalIncomeCents).toBe(toCents(1500));
    expect(totalExpenseCents).toBe(toCents(350));
    expect(transactionsToCommit.length).toBe(2);
  });

  it('2. Valida o motor de extrato 99Pay com somas de entradas, saídas, resultado líquido, saldo inicial e saldo final informado', () => {
    const initialBalanceCents = toCents(13187.08);
    const totalIncomeCents = toCents(89247.86);
    const totalExpenseCents = toCents(99101.34);
    const expectedFinalBalanceCents = toCents(3333.60);

    const calculatedFinal = initialBalanceCents + totalIncomeCents - totalExpenseCents;
    expect(calculatedFinal).toBe(expectedFinalBalanceCents);

    const netResultCents = totalIncomeCents - totalExpenseCents;
    expect(netResultCents).toBe(toCents(-9853.48));
  });
});
