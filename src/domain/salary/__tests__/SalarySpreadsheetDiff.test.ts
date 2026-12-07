import { describe, expect, it } from 'vitest';
import { computeSalarySheetThreeWayDiff } from '../SalarySpreadsheetDiff';
import { toCents } from '../../money/money';
import { normalizeSourceNameKey } from '../../../utils/salaryCalculations';
import type { SalaryDataset } from '../../../types-sub/salary';
import type { ParsedSalaryRow, SalarySheetSnapshot } from '../../../types-sub/salarySheet';

function makeRow(partial: Partial<ParsedSalaryRow> & Pick<ParsedSalaryRow, 'sourceName' | 'year' | 'month' | 'amount'>): ParsedSalaryRow {
  const keyName = normalizeSourceNameKey(partial.sourceName);
  return {
    stableKey: `${keyName}::${partial.year}::${partial.month}`,
    normalizedSourceKey: keyName,
    institutionName: partial.institutionName || partial.sourceName,
    sourceName: partial.sourceName,
    category: partial.category || 'salary',
    year: partial.year,
    month: partial.month,
    amount: partial.amount,
    amountCents: partial.amount !== null ? toCents(partial.amount) : null,
    status: partial.status || 'received',
    sourceRow: partial.sourceRow || 2,
    rawCellDisplay: partial.amount !== null ? String(partial.amount) : '',
  };
}

describe('SalarySpreadsheetDiff — comparação 3-vias e regras financeiras', () => {
  const referenceDate = new Date(2026, 4, 15); // Maio de 2026

  it('detecta novo salário, aumento, redução, alteração retroativa, conflito manual e remoção sem excluir dados locais', () => {
    const dataset: SalaryDataset = {
      sources: [
        {
          id: 'src-camara',
          name: 'Câmara',
          category: 'salary',
          active: true,
          externalSheetLinkId: 'link-1',
          createdAt: '2026-01-01T10:00:00.000Z',
        },
        {
          id: 'src-unip',
          name: 'UNIP',
          category: 'teaching',
          active: true,
          externalSheetLinkId: 'link-1',
          createdAt: '2026-01-01T10:00:00.000Z',
        },
        {
          id: 'src-extra',
          name: 'SENAR',
          category: 'occasional',
          active: true,
          externalSheetLinkId: 'link-1',
          createdAt: '2026-01-01T10:00:00.000Z',
        },
        {
          id: 'src-manual',
          name: 'Consultoria Manual',
          category: 'occasional',
          active: true,
          createdAt: '2026-01-01T10:00:00.000Z',
        },
      ],
      records: [
        // Aumento normal (Maio)
        {
          id: 'rec-camara-mai',
          sourceId: 'src-camara',
          year: 2026,
          month: 5,
          amount: 3992,
          amountCents: toCents(3992),
          status: 'received',
          origin: 'google_sheets',
          externalSheetLinkId: 'link-1',
          createdAt: '2026-05-01T10:00:00.000Z',
          updatedAt: '2026-05-01T10:00:00.000Z',
        },
        // Redução retroativa (Março)
        {
          id: 'rec-unip-mar',
          sourceId: 'src-unip',
          year: 2026,
          month: 3,
          amount: 1500,
          amountCents: toCents(1500),
          status: 'received',
          origin: 'google_sheets',
          externalSheetLinkId: 'link-1',
          createdAt: '2026-03-01T10:00:00.000Z',
          updatedAt: '2026-03-01T10:00:00.000Z',
        },
        // Removido na origem (Abril agora está vazio / ausente)
        {
          id: 'rec-senar-abr',
          sourceId: 'src-extra',
          year: 2026,
          month: 4,
          amount: 900,
          amountCents: toCents(900),
          status: 'received',
          origin: 'google_sheets',
          externalSheetLinkId: 'link-1',
          createdAt: '2026-04-01T10:00:00.000Z',
          updatedAt: '2026-04-01T10:00:00.000Z',
        },
        // Editado manualmente no app -> deve gerar CONFLICT
        {
          id: 'rec-manual-mai',
          sourceId: 'src-manual',
          year: 2026,
          month: 5,
          amount: 2500,
          amountCents: toCents(2500),
          status: 'received',
          origin: 'manual',
          createdAt: '2026-05-02T10:00:00.000Z',
          updatedAt: '2026-05-05T12:00:00.000Z',
        },
      ],
      adjustments: [],
    };

    const prevSnapshot: SalarySheetSnapshot = {
      linkId: 'link-1',
      ownerUid: 'uid-1',
      spreadsheetId: 'sheet-1',
      sheetName: '2026',
      rangeA1: 'A1:N10',
      capturedAt: '2026-05-01T10:00:00.000Z',
      signature: 'sig-1',
      records: [
        {
          stableKey: 'camara::2026::5',
          sourceName: 'Câmara',
          institutionName: 'Câmara',
          category: 'salary',
          year: 2026,
          month: 5,
          amount: 3992,
          amountCents: toCents(3992),
          status: 'received',
        },
        {
          stableKey: 'unip::2026::3',
          sourceName: 'UNIP',
          institutionName: 'UNIP',
          category: 'teaching',
          year: 2026,
          month: 3,
          amount: 1500,
          amountCents: toCents(1500),
          status: 'received',
        },
        {
          stableKey: 'senar::2026::4',
          sourceName: 'SENAR',
          institutionName: 'SENAR',
          category: 'occasional',
          year: 2026,
          month: 4,
          amount: 900,
          amountCents: toCents(900),
          status: 'received',
        },
      ],
    };

    const incomingRows: ParsedSalaryRow[] = [
      makeRow({ sourceName: 'Câmara', year: 2026, month: 5, amount: 4150 }), // +158 INCREASE
      makeRow({ sourceName: 'UNIP', year: 2026, month: 3, amount: 1200, category: 'teaching' }), // -300 DECREASE + retroactive
      makeRow({ sourceName: 'SENAR', year: 2026, month: 4, amount: null, category: 'occasional' }), // Empty at source -> REMOVED (not 0)
      makeRow({ sourceName: 'Consultoria Manual', year: 2026, month: 5, amount: 2100, category: 'occasional' }), // CONFLICT with manual
      makeRow({ sourceName: 'Nova Escola', year: 2026, month: 5, amount: 1800, category: 'teaching' }), // NEW
    ];

    const diff = computeSalarySheetThreeWayDiff({
      linkId: 'link-1',
      incomingRows,
      previousSnapshot: prevSnapshot,
      currentDataset: dataset,
      referenceDate,
    });

    expect(diff.summary.increaseCount).toBe(1);
    expect(diff.summary.decreaseCount).toBe(1);
    expect(diff.summary.removedCount).toBe(1);
    expect(diff.summary.conflictCount).toBe(1);
    expect(diff.summary.newCount).toBe(1);

    const inc = diff.items.find((i) => i.changeType === 'INCREASE');
    expect(inc?.previousAmount).toBe(3992);
    expect(inc?.newAmount).toBe(4150);
    expect(inc?.difference).toBe(158);

    const dec = diff.items.find((i) => i.changeType === 'DECREASE');
    expect(dec?.isRetroactive).toBe(true);
    expect(dec?.difference).toBe(-300);

    const rem = diff.items.find((i) => i.changeType === 'REMOVED');
    expect(rem?.newAmount).toBeNull();
    expect(rem?.previousAmount).toBe(900);
    // Não altera o dataset local durante o diff
    expect(dataset.records.find((r) => r.id === 'rec-senar-abr')?.amount).toBe(900);

    const conf = diff.items.find((i) => i.changeType === 'CONFLICT');
    expect(conf?.status).toBe('CONFLICT');
    expect(conf?.localAppAmount).toBe(2500);
    expect(conf?.newAmount).toBe(2100);
  });

  it('sincronização repetida com valores idênticos retorna 0 diferenças (sem duplicar)', () => {
    const dataset: SalaryDataset = {
      sources: [
        {
          id: 'src-1',
          name: 'Câmara Municipal',
          category: 'salary',
          active: true,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      records: [
        {
          id: 'rec-1',
          sourceId: 'src-1',
          year: 2026,
          month: 1,
          amount: 4000,
          amountCents: toCents(4000),
          status: 'received',
          origin: 'google_sheets',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      adjustments: [],
    };

    const incomingRows = [
      makeRow({ sourceName: 'Câmara Municipal', year: 2026, month: 1, amount: 4000 }),
      makeRow({ sourceName: 'Câmara Municipal', year: 2026, month: 2, amount: null }),
    ];

    const diff = computeSalarySheetThreeWayDiff({
      linkId: 'link-1',
      incomingRows,
      previousSnapshot: null,
      currentDataset: dataset,
      referenceDate,
    });

    expect(diff.items).toHaveLength(0);
  });
});
