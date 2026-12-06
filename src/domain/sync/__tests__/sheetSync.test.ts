import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../../../types';
import { toCents } from '../../money/money';

vi.mock('../../../services/googleWorkspace', () => ({
  getWorkspaceAccessToken: () => 'token-teste',
  signInWithGoogleWorkspace: vi.fn(),
  clearWorkspaceToken: vi.fn(),
}));

import {
  normalizeSheetDate,
  parseMoney,
  pullFromGoogleSheetDetailed,
  pushBackupToGoogleSheet,
  SheetConflictError,
  type SheetTransactionRow,
} from '../../../services/googleSheetsSyncService';
import { applySheetEditsToTransactions } from '../sheetMerge';

describe('parseMoney', () => {
  it.each([
    [1234.56, 1234.56],
    ['1234,56', 1234.56],
    ['1.234,56', 1234.56],
    ['R$ 1.234,56', 1234.56],
    ['-R$ 89,90', -89.9],
    ['(89,90)', -89.9],
    ['1234.56', 1234.56],
    ['1.234', 1234],
    ['89,9', 89.9],
    ['1,234.56', 1234.56],
  ])('interpreta %s como %s', (input, expected) => {
    expect(parseMoney(input)).toBe(expected);
  });

  it.each(['', '   ', 'abc', '12-03', 'R$', null, undefined, NaN])(
    'rejeita %s (nunca vira 0 em silêncio)',
    (input) => {
      expect(parseMoney(input as unknown)).toBeNull();
    }
  );
});

describe('normalizeSheetDate', () => {
  it('aceita ISO, dd/mm/aaaa, dd/mm/aa e número serial', () => {
    expect(normalizeSheetDate('2026-03-20')).toBe('2026-03-20');
    expect(normalizeSheetDate('20/03/2026')).toBe('2026-03-20');
    expect(normalizeSheetDate('5/3/26')).toBe('2026-03-05');
    const serial =
      (Date.UTC(2026, 2, 20) - Date.UTC(1899, 11, 30)) / 86400000;
    expect(normalizeSheetDate(serial)).toBe('2026-03-20');
  });

  it('rejeita datas inválidas', () => {
    expect(normalizeSheetDate('31/02/2026')).toBe('');
    expect(normalizeSheetDate('ontem')).toBe('');
    expect(normalizeSheetDate('')).toBe('');
  });
});

const baseTx = (over: Partial<Transaction> = {}): Transaction =>
  ({
    id: 'tr_1',
    entityId: 'CPF',
    accountId: 'acc1',
    date: '2026-03-10',
    description: 'Mercado',
    category: 'Alimentação',
    account: 'Conta',
    amount: 100,
    amountCents: toCents(100),
    direction: 'EXPENSE',
    status: 'CONFIRMED',
    origin: 'MANUAL',
    ...over,
  }) as Transaction;

const row = (over: Partial<SheetTransactionRow> = {}): SheetTransactionRow => ({
  id: 'tr_1',
  date: '2026-03-10',
  description: 'Mercado',
  category: 'Alimentação',
  amount: 100,
  status: 'paid',
  updatedAt: '2026-03-10',
  ...over,
});

describe('applySheetEditsToTransactions', () => {
  it('não altera nada quando a planilha é igual ao app', () => {
    const r = applySheetEditsToTransactions([baseTx()], [row()]);
    expect(r.updatedCount).toBe(0);
    expect(r.newRows).toHaveLength(0);
  });

  it('aplica edição de descrição, categoria, valor, data e status por ID', () => {
    const r = applySheetEditsToTransactions(
      [baseTx(), baseTx({ id: 'tr_2', description: 'Outro' })],
      [
        row({
          description: 'Supermercado Central',
          category: 'Mercado',
          amount: 123.45,
          date: '2026-03-12',
          status: 'pending',
        }),
      ]
    );
    expect(r.updatedCount).toBe(1);
    const edited = r.nextTransactions.find((t) => t.id === 'tr_1')!;
    expect(edited.description).toBe('Supermercado Central');
    expect(edited.category).toBe('Mercado');
    expect(edited.amount).toBe(123.45);
    expect(edited.amountCents).toBe(12345);
    expect(edited.date).toBe('2026-03-12');
    expect(edited.status).toBe('PENDING');
    expect(r.nextTransactions.find((t) => t.id === 'tr_2')!.description).toBe('Outro');
  });

  it('valor negativo vira receita', () => {
    const r = applySheetEditsToTransactions([baseTx()], [row({ amount: -100 })]);
    expect(r.nextTransactions[0].direction).toBe('INCOME');
    expect(r.nextTransactions[0].amount).toBe(100);
  });

  it('IDs desconhecidos vão para newRows e cancelados não são reativados', () => {
    const r = applySheetEditsToTransactions(
      [baseTx({ status: 'CANCELLED' })],
      [row({ description: 'Tentando reativar' }), row({ id: 'sheet_abc', description: 'Nova' })]
    );
    expect(r.updatedCount).toBe(0);
    expect(r.nextTransactions[0].status).toBe('CANCELLED');
    expect(r.newRows.map((n) => n.id)).toEqual(['sheet_abc']);
  });
});

// ---------------------------------------------------------------------------
// Fluxo com fetch simulado
// ---------------------------------------------------------------------------

type Call = { url: string; method: string; body?: string };

function installFetch(handler: (c: Call) => unknown) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const call: Call = {
        url: String(url),
        method: init?.method || 'GET',
        body: typeof init?.body === 'string' ? init.body : undefined,
      };
      calls.push(call);
      const payload = handler(call);
      return {
        ok: true,
        status: 200,
        json: async () => payload,
      } as Response;
    })
  );
  return calls;
}

function installLocalStorage() {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
}

describe('pull/push com Google Sheets', () => {
  beforeEach(() => installLocalStorage());
  afterEach(() => vi.unstubAllGlobals());

  it('lê com UNFORMATTED_VALUE, rejeita linhas inválidas e gera ID determinístico', async () => {
    const calls = installFetch((c) => {
      if (c.url.includes('/drive/v3/files/')) return { modifiedTime: 'T1' };
      return {
        values: [
          ['tr_1', '2026-03-10', 'Mercado', 'Alimentação', 123.45, '', 'acc1', 'paid', ''],
          ['', 46101, 'Linha nova', 'Lazer', 'R$ 1.234,56', '', '', 'pending', ''],
          ['tr_9', 'data ruim', 'X', 'Y', 10, '', '', 'paid', ''],
          ['tr_10', '2026-03-11', 'Y', 'Z', 'abc', '', '', 'paid', ''],
          ['', '', '', '', '', '', '', '', ''],
        ],
      };
    });

    const first = await pullFromGoogleSheetDetailed('1AbC_def-123');
    const second = await pullFromGoogleSheetDetailed('1AbC_def-123');

    expect(calls.some((c) => c.url.includes('valueRenderOption=UNFORMATTED_VALUE'))).toBe(true);
    expect(first.rows).toHaveLength(2);
    expect(first.rows[0].amount).toBe(123.45);
    expect(first.rows[1].amount).toBe(1234.56);
    expect(first.rows[1].id.startsWith('sheet_')).toBe(true);
    expect(first.rows[1].id).toBe(second.rows[1].id); // reimportar não duplica
    expect(first.rejected.map((r) => r.rowNumber)).toEqual([4, 5]);
  });

  it('acusa conflito quando a planilha mudou na nuvem e permite forçar', async () => {
    let modified = 'T1';
    const calls = installFetch((c) => {
      if (c.url.includes('/drive/v3/files/')) return { modifiedTime: modified };
      if (c.method === 'GET' && c.url.includes('fields=sheets.properties.title')) {
        return { sheets: [{ properties: { title: 'Transacoes' } }] };
      }
      if (c.url.includes('/values/') && c.method === 'GET') return { values: [] };
      return {};
    });

    await pullFromGoogleSheetDetailed('1AbC_def-123'); // grava T1
    modified = 'T2'; // alguém editou na nuvem

    await expect(pushBackupToGoogleSheet('1AbC_def-123', [row()])).rejects.toBeInstanceOf(
      SheetConflictError
    );
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);

    await pushBackupToGoogleSheet('1AbC_def-123', [row()], undefined, { force: true });
    const put = calls.findIndex((c) => c.method === 'PUT');
    const clear = calls.findIndex((c) => c.url.includes(':clear'));
    expect(put).toBeGreaterThan(-1);
    expect(clear).toBeGreaterThan(put); // escreve primeiro, limpa a sobra depois
    expect(calls[put].url).toContain('valueInputOption=RAW');
    expect(JSON.parse(calls[put].body!).values[0][0]).toBe('ID');
  });

  it('na primeira vez não sobrescreve planilha que já tem dados não importados', async () => {
    installFetch((c) => {
      if (c.url.includes('/drive/v3/files/')) return { modifiedTime: 'T1' };
      if (c.url.includes('/values/') && c.method === 'GET') return { values: [['tr_x']] };
      return {};
    });
    await expect(pushBackupToGoogleSheet('1NovaPlanilha', [row()])).rejects.toBeInstanceOf(
      SheetConflictError
    );
  });
});
