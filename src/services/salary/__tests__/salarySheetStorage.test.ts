import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_SALARY_DRIVE_FOLDER,
  INITIAL_SALARY_DRIVE_SUGGESTIONS,
  type SalarySheetLink,
} from '../../../types-sub/salarySheet';
import {
  appendSalarySheetHistory,
  clearSalarySheetUserStorage,
  loadPendingSalaryBatches,
  loadSalaryDriveFolders,
  loadSalarySheetHistory,
  loadSalarySheetLinks,
  loadSalarySheetSnapshots,
  savePendingSalaryBatch,
  saveSalarySheetSnapshot,
  upsertSalarySheetLink,
  verifyZeroPersistedSalarySheetTokens,
} from '../salarySheetStorage';

function sampleLink(uid: string, id = 'lnk-1'): SalarySheetLink {
  return {
    id,
    ownerUid: uid,
    spreadsheetId: '1y8oyS9Bdk9qD-JapGSrN9IwZtGTH1DpzT4Qdd_lSixs',
    title: `Planilha ${uid}`,
    spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/1y8oyS9Bdk9qD-JapGSrN9IwZtGTH1DpzT4Qdd_lSixs',
    sourceKind: 'GOOGLE_SHEET',
    sheetName: 'Folha',
    rangeA1: 'A1:N10',
    mapping: {
      format: 'horizontal',
      sheetName: 'Folha',
      rangeA1: 'A1:N10',
      headerRowIndex: 0,
      startRowIndex: 1,
      institutionCol: 0,
      sourceNameCol: 0,
      categoryCol: -1,
      yearCol: 1,
      monthCol: -1,
      valueCol: -1,
      monthCols: { 1: 2 },
      statusCol: -1,
      defaultStatus: 'received',
      notesCol: -1,
      ignoredCols: [],
      excludedRowIndexes: [],
      ignoreTotalRows: true,
    },
    syncEnabled: true,
    accessStatus: 'UNVERIFIED',
    createdAt: '2026-05-01T00:00:00.000Z',
    updatedAt: '2026-05-01T00:00:00.000Z',
  };
}

describe('salarySheetStorage — isolamento por UID, cadastro de sugestões/pasta e segurança de tokens', () => {
  afterEach(() => {
    clearSalarySheetUserStorage('uid-user-a');
    clearSalarySheetUserStorage('uid-user-b');
  });

  it('mantém cadastradas as 4 planilhas sugeridas iniciais e a pasta principal do Google Drive sem presumir leitura', () => {
    expect(INITIAL_SALARY_DRIVE_SUGGESTIONS).toHaveLength(4);
    expect(INITIAL_SALARY_DRIVE_SUGGESTIONS.map((s) => s.spreadsheetId)).toEqual([
      '1y8oyS9Bdk9qD-JapGSrN9IwZtGTH1DpzT4Qdd_lSixs',
      '1u1VdPOA4pxwz4UT5yuxA5hxVoeuhicqFfBo5BS4S_r4',
      '1pQvvFasa8w2lAUEJAvJayMEk2clkbS723vCzd3Lp3c0',
      '1soOfPRL1rw4CDJH77VwBKhcVX3opQPuRxNWDVaBWTh0',
    ]);

    const folders = loadSalaryDriveFolders('uid-user-a');
    expect(folders).toHaveLength(1);
    expect(folders[0].folderId).toBe(DEFAULT_SALARY_DRIVE_FOLDER.folderId);
    expect(folders[0].readOnly).toBe(true);
    expect(folders[0].lastStatus).toBe('UNVERIFIED');
  });

  it('isola vínculos, snapshots, pendentes e histórico estritamente por UID e bloqueia gravação de tokens', () => {
    upsertSalarySheetLink(sampleLink('uid-user-a', 'lnk-a'), 'uid-user-a');
    upsertSalarySheetLink(sampleLink('uid-user-b', 'lnk-b'), 'uid-user-b');

    saveSalarySheetSnapshot(
      {
        linkId: 'lnk-a',
        ownerUid: 'uid-user-a',
        spreadsheetId: 'sheet-a',
        sheetName: 'Jan',
        rangeA1: 'A1:C5',
        capturedAt: '2026-05-01T00:00:00.000Z',
        signature: 's1',
        records: [],
      },
      'uid-user-a'
    );

    savePendingSalaryBatch(
      {
        linkId: 'lnk-a',
        ownerUid: 'uid-user-a',
        spreadsheetId: 'sheet-a',
        spreadsheetTitle: 'Planilha A',
        sheetName: 'Jan',
        rangeA1: 'A1:C5',
        checkedAt: '2026-05-01T00:00:00.000Z',
        signature: 's1',
        parsedSnapshotRecords: [],
        items: [],
      },
      'uid-user-a'
    );

    appendSalarySheetHistory(
      {
        id: 'h-a',
        linkId: 'lnk-a',
        ownerUid: 'uid-user-a',
        spreadsheetId: 'sheet-a',
        spreadsheetTitle: 'Planilha A',
        sheetName: 'Jan',
        rangeA1: 'A1:C5',
        timestamp: '2026-05-01T00:00:00.000Z',
        executedByUid: 'uid-user-a',
        rowsRead: 1,
        newCount: 1,
        updatedCount: 0,
        removedCount: 0,
        conflictCount: 0,
        approvedCount: 1,
        ignoredCount: 0,
        deferredCount: 0,
        status: 'SUCCESS',
        message: 'OK',
        items: [],
        affectedRecordIds: [],
        affectedSourceIds: [],
        previousRecordsSnapshot: [],
        previousSourcesSnapshot: [],
      },
      'uid-user-a'
    );

    expect(loadSalarySheetLinks('uid-user-a').map((l) => l.id)).toEqual(['lnk-a']);
    expect(loadSalarySheetLinks('uid-user-b').map((l) => l.id)).toEqual(['lnk-b']);
    expect(Object.keys(loadSalarySheetSnapshots('uid-user-b'))).toHaveLength(0);
    expect(Object.keys(loadPendingSalaryBatches('uid-user-b'))).toHaveLength(0);
    expect(loadSalarySheetHistory('uid-user-b')).toHaveLength(0);

    // Guard contra vazamento de OAuth tokens no storage
    expect(() =>
      upsertSalarySheetLink(
        {
          ...sampleLink('uid-user-a', 'lnk-bad'),
          title: 'accessToken=ya29.secret',
        },
        'uid-user-a'
      )
    ).toThrow(/token/i);

    expect(verifyZeroPersistedSalarySheetTokens().clean).toBe(true);
  });
});
