import { afterEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  clearWorkspaceToken,
  getWorkspaceSessionSnapshot,
  setWorkspaceTokenInMemory,
} from '../../../services/googleWorkspace';
import {
  clearSalarySheetUserStorage,
  loadSalarySheetHistory,
  loadSalarySheetLinks,
  upsertSalarySheetLink,
} from '../../../services/salary/salarySheetStorage';
import {
  applySalarySheetSyncDecisions,
  checkLinkedSpreadsheetForUpdates,
  undoSalarySheetSync,
} from '../SalarySpreadsheetSyncService';
import type { SalaryDataset } from '../../../types-sub/salary';
import type { SalarySheetLink } from '../../../types-sub/salarySheet';
import { SalaryView } from '../../../components/salary/SalaryView';
import { SalaryDriveImport } from '../../../components/salary/SalaryDriveImport';

function buildLink(uid: string): SalarySheetLink {
  return {
    id: 'link-test-1',
    ownerUid: uid,
    spreadsheetId: '1y8oyS9Bdk9qD-JapGSrN9IwZtGTH1DpzT4Qdd_lSixs',
    title: 'Salários 2026 Oficial',
    spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/1y8oyS9Bdk9qD-JapGSrN9IwZtGTH1DpzT4Qdd_lSixs',
    sourceKind: 'GOOGLE_SHEET',
    sheetName: 'Folha 2026',
    rangeA1: 'A1:D10',
    mapping: {
      format: 'horizontal',
      sheetName: 'Folha 2026',
      rangeA1: 'A1:D10',
      headerRowIndex: 0,
      startRowIndex: 1,
      institutionCol: 0,
      sourceNameCol: 0,
      categoryCol: -1,
      yearCol: 1,
      monthCol: -1,
      valueCol: -1,
      monthCols: { 1: 2, 2: 3 },
      statusCol: -1,
      defaultStatus: 'received',
      notesCol: -1,
      ignoredCols: [],
      excludedRowIndexes: [],
      ignoreTotalRows: true,
    },
    syncEnabled: true,
    accessStatus: 'ACCESSIBLE',
    createdAt: '2026-05-01T10:00:00.000Z',
    updatedAt: '2026-05-01T10:00:00.000Z',
  };
}

describe('SalarySpreadsheetSyncService — ciclo completo, backup, histórico, undo, token expirado e UI', () => {
  const uid = 'uid-sync-test-1';

  afterEach(() => {
    vi.restoreAllMocks();
    clearWorkspaceToken();
    clearSalarySheetUserStorage(uid);
  });

  it('consulta planilha via API Google mockada, cria backup antes de aplicar, grava histórico, evita duplicidade na 2ª rodada e desfaz sem apagar histórico', async () => {
    const link = buildLink(uid);
    upsertSalarySheetLink(link, uid);
    setWorkspaceTokenInMemory('mock-token-ok', { uid, email: 'savio@teste.com' });

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      // Drive metadata check
      if (url.includes('googleapis.com/drive/v3/files/')) {
        return new Response(
          JSON.stringify({
            id: link.spreadsheetId,
            name: link.title,
            mimeType: 'application/vnd.google-apps.spreadsheet',
            modifiedTime: '2026-05-10T12:00:00.000Z',
            webViewLink: link.spreadsheetUrl,
          }),
          { status: 200 }
        );
      }

      // Sheets metadata
      if (url.includes('sheets.googleapis.com/v4/spreadsheets/') && !url.includes('/values')) {
        return new Response(
          JSON.stringify({
            spreadsheetId: link.spreadsheetId,
            spreadsheetUrl: link.spreadsheetUrl,
            properties: { title: link.title },
            sheets: [{ properties: { sheetId: 101, title: 'Folha 2026', gridProperties: { rowCount: 10, columnCount: 4 } } }],
          }),
          { status: 200 }
        );
      }

      // Sheets values (FORMATTED_VALUE / FORMULA)
      if (url.includes('/values/')) {
        const isFormulaReq = url.includes('valueRenderOption=FORMULA');
        return new Response(
          JSON.stringify({
            values: isFormulaReq
              ? [
                  ['Instituição', 'Ano', 'Janeiro', 'Fevereiro'],
                  ['Câmara Municipal', 2026, 3992, 4150],
                ]
              : [
                  ['Instituição', 'Ano', 'Janeiro', 'Fevereiro'],
                  ['Câmara Municipal', '2026', 'R$ 3.992,00', 'R$ 4.150,00'],
                ],
          }),
          { status: 200 }
        );
      }

      return new Response('{}', { status: 404 });
    });

    let dataset: SalaryDataset = { sources: [], records: [], adjustments: [] };

    const checkRes = await checkLinkedSpreadsheetForUpdates({
      token: 'mock-token-ok',
      link,
      uid,
      currentDataset: dataset,
    });

    expect(fetchMock).toHaveBeenCalled();
    expect(checkRes.ok).toBe(true);
    expect(checkRes.hasChanges).toBe(true);
    expect(checkRes.pendingBatch?.items).toHaveLength(2);

    const backupSpy = vi.fn();
    const decisions = Object.fromEntries(
      checkRes.pendingBatch!.items.map((it) => [it.id, 'APPROVE' as const])
    );

    const applyRes = applySalarySheetSyncDecisions({
      uid,
      executorLabel: 'savio@teste.com',
      link: checkRes.link,
      pendingBatch: checkRes.pendingBatch!,
      decisions,
      currentDataset: dataset,
      onBackupBeforeApply: backupSpy,
    });

    expect(applyRes.ok).toBe(true);
    expect(backupSpy).toHaveBeenCalledTimes(1);
    dataset = applyRes.nextDataset;
    expect(dataset.sources).toHaveLength(1);
    expect(dataset.records).toHaveLength(2);

    // Histórico gravado com rastreabilidade completa
    const histAfterApply = loadSalarySheetHistory(uid);
    expect(histAfterApply).toHaveLength(1);
    expect(histAfterApply[0].approvedCount).toBe(2);
    expect(histAfterApply[0].sheetName).toBe('Folha 2026');
    expect(histAfterApply[0].rangeA1).toBe('A1:D10');

    // Repetir verificação não duplica registros
    const secondCheck = await checkLinkedSpreadsheetForUpdates({
      token: 'mock-token-ok',
      link: checkRes.link,
      uid,
      currentDataset: dataset,
    });
    expect(secondCheck.ok).toBe(true);
    expect(secondCheck.hasChanges).toBe(false);

    // Desfazer restaura snapshot anterior e preserva o histórico marcando como UNDONE
    const undoRes = undoSalarySheetSync({
      uid,
      historyEntryId: histAfterApply[0].id,
      currentDataset: dataset,
      onBackupBeforeUndo: backupSpy,
    });
    expect(undoRes.ok).toBe(true);
    expect(backupSpy).toHaveBeenCalledTimes(2);
    expect(undoRes.nextDataset?.records).toHaveLength(0);

    const histAfterUndo = loadSalarySheetHistory(uid);
    expect(histAfterUndo).toHaveLength(1);
    expect(histAfterUndo[0].status).toBe('UNDONE');
  });

  it('detecta conflito ao tentar desfazer se um registro afetado foi editado manualmente depois da sincronização', () => {
    const link = buildLink(uid);
    upsertSalarySheetLink(link, uid);

    const initialDataset: SalaryDataset = { sources: [], records: [], adjustments: [] };
    const batch = {
      linkId: link.id,
      ownerUid: uid,
      spreadsheetId: link.spreadsheetId,
      spreadsheetTitle: link.title,
      sheetName: link.sheetName,
      rangeA1: link.rangeA1,
      checkedAt: '2026-05-01T10:00:00.000Z',
      signature: 'sig',
      parsedSnapshotRecords: [],
      items: [
        {
          id: 'd1',
          linkId: link.id,
          stableKey: 'camara::2026::1',
          sourceId: 'src-new',
          sourceName: 'Camara',
          institutionName: 'Camara',
          category: 'salary' as const,
          referenceYear: 2026,
          referenceMonth: 1,
          previousAmount: null,
          newAmount: 4000,
          difference: 4000,
          newStatus: 'received' as const,
          changeType: 'NEW' as const,
          isRetroactive: false,
          isNewSource: true,
          status: 'PENDING' as const,
          reason: 'Novo',
          detectedAt: '2026-05-01T10:00:00.000Z',
        },
      ],
    };

    const applied = applySalarySheetSyncDecisions({
      uid,
      link,
      pendingBatch: batch,
      decisions: { d1: 'APPROVE' },
      currentDataset: initialDataset,
    });

    // Simula edição manual posterior no registro
    const modifiedLaterDataset: SalaryDataset = {
      ...applied.nextDataset,
      records: applied.nextDataset.records.map((r) => ({
        ...r,
        amount: 4500,
        origin: 'manual' as const,
        lastSyncOperationId: undefined,
        updatedAt: '2099-01-01T00:00:00.000Z',
      })),
    };

    const blockedUndo = undoSalarySheetSync({
      uid,
      historyEntryId: applied.historyEntry!.id,
      currentDataset: modifiedLaterDataset,
      force: false,
    });

    expect(blockedUndo.ok).toBe(false);
    expect(blockedUndo.conflicts).toHaveLength(1);
  });

  it('trata token expirado (401) mantendo vínculos e configurações intactos', async () => {
    const link = buildLink(uid);
    upsertSalarySheetLink(link, uid);
    setWorkspaceTokenInMemory('expired-token', { uid });

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'Invalid Credentials' } }), { status: 401 })
    );

    const res = await checkLinkedSpreadsheetForUpdates({
      token: 'expired-token',
      link,
      uid,
      currentDataset: { sources: [], records: [], adjustments: [] },
    });

    expect(res.ok).toBe(false);
    expect(res.link.accessStatus).toBe('EXPIRED_TOKEN');
    expect(getWorkspaceSessionSnapshot().status).toBe('EXPIRED');
    // Vínculo continua preservado
    expect(loadSalarySheetLinks(uid)).toHaveLength(1);
  });

  it('renderiza a aba Planilhas Vinculadas dentro de SalaryView e SalaryDriveImport em SSR sem erros', () => {
    const htmlView = renderToStaticMarkup(
      React.createElement(SalaryView, {
        dataset: { sources: [], records: [], adjustments: [] },
        accounts: [],
        transactions: [],
        currentUserUid: uid,
        onUpdateDataset: () => {},
        onBackupBeforeImport: () => {},
        onLinkSalaryToTransaction: () => {},
      })
    );
    expect(htmlView).toContain('Planilhas Vinculadas');

    const htmlDrive = renderToStaticMarkup(
      React.createElement(SalaryDriveImport, {
        dataset: { sources: [], records: [], adjustments: [] },
        currentUserUid: uid,
        onUpdateDataset: () => {},
        onBackupBeforeImport: () => {},
      })
    );
    expect(htmlDrive).toContain('1X2UZSQWIg-_U1Fk3LZSfp_gtqCbWKW-Z');
    expect(htmlDrive).toContain('1y8oyS9Bdk9qD-JapGSrN9IwZtGTH1DpzT4Qdd_lSixs');
  });
});
