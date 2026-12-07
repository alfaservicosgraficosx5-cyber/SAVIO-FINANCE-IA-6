import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  classifyHttpDriveError,
  DriveAccessError,
  extractDriveFolderId,
  listDriveFolderChildren,
  verifyDriveFileAccessibility,
} from '../googleDriveFolderService';
import {
  clearWorkspaceToken,
  getWorkspaceAccessToken,
  getWorkspaceSessionSnapshot,
  openGoogleDriveFolderPicker,
  setWorkspaceTokenInMemory,
  validateGooglePickerConfig,
} from '../googleWorkspace';
import { loadSpreadsheetPreviewForSalary } from '../../domain/salary/SalarySpreadsheetSyncService';
import {
  appendSheetSyncHistoryForUser,
  loadLinkedSpreadsheetsForUser,
  loadSheetSyncHistoryForUser,
  loadUserDriveBinding,
  recordSpreadsheetIdInBinding,
  saveUserDriveBinding,
  upsertLinkedSpreadsheetForUser,
} from '../sheetsSyncStorage';
import {
  loadSalaryDriveFolders,
  loadSalarySheetLinks,
  saveSalaryDriveFolders,
  upsertSalaryDriveFolder,
  upsertSalarySheetLink,
} from '../salary/salarySheetStorage';
import type {
  SalarySheetFolderConfig,
  SalarySheetLink,
} from '../../types-sub/salarySheet';

describe('googleDriveFolderService — descoberta somente leitura de pastas no Google Drive', () => {
  const folderId = '1X2UZSQWIg-_U1Fk3LZSfp_gtqCbWKW-Z';

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    clearWorkspaceToken();
  });

  it('1. extrai e valida corretamente o ID da pasta principal a partir da URL do Drive', () => {
    expect(
      extractDriveFolderId(
        'https://drive.google.com/drive/folders/1X2UZSQWIg-_U1Fk3LZSfp_gtqCbWKW-Z?usp=sharing'
      )
    ).toBe(folderId);
    expect(extractDriveFolderId('https://example.com/invalid')).toBeNull();
  });

  it('2. pasta existente, autorizada e paginada (nextPageToken) lista subpastas e planilhas em modo somente leitura', async () => {
    let callIdx = 0;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : String(input);
      // Folder metadata
      if (url.includes(`files/${folderId}?`)) {
        return new Response(
          JSON.stringify({
            id: folderId,
            name: 'Pasta Principal Salários',
            mimeType: 'application/vnd.google-apps.folder',
            webViewLink: `https://drive.google.com/drive/folders/${folderId}`,
          }),
          { status: 200 }
        );
      }

      // Paginated files.list
      callIdx += 1;
      if (callIdx === 1) {
        expect(url).toContain('parents');
        expect(url).toContain('trashed+%3D+false');
        return new Response(
          JSON.stringify({
            nextPageToken: 'page-2-token',
            files: [
              {
                id: 'sub-2026',
                name: '2026',
                mimeType: 'application/vnd.google-apps.folder',
                modifiedTime: '2026-05-01T10:00:00.000Z',
              },
              {
                id: 'sheet-old-updated',
                name: 'Salários UNIP',
                mimeType: 'application/vnd.google-apps.spreadsheet',
                modifiedTime: '2026-05-12T10:00:00.000Z',
              },
            ],
          }),
          { status: 200 }
        );
      }

      expect(url).toContain('pageToken=page-2-token');
      return new Response(
        JSON.stringify({
          files: [
            {
              id: 'xlsx-new',
              name: 'Extrato SENAR.xlsx',
              mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              modifiedTime: '2026-05-15T10:00:00.000Z',
            },
            {
              id: 'pdf-ignored',
              name: 'Comprovante.pdf',
              mimeType: 'application/pdf',
              modifiedTime: '2026-05-01T10:00:00.000Z',
            },
          ],
        }),
        { status: 200 }
      );
    });

    const listing = await listDriveFolderChildren('token-1', folderId, {
      previousSnapshot: [
        {
          id: 'sheet-old-updated',
          name: 'Salários UNIP',
          mimeType: 'application/vnd.google-apps.spreadsheet',
          modifiedTime: '2026-05-01T10:00:00.000Z',
        },
        {
          id: 'sub-2026',
          name: '2026',
          mimeType: 'application/vnd.google-apps.folder',
          modifiedTime: '2026-05-01T10:00:00.000Z',
        },
      ],
      linkedFileIds: ['sheet-old-updated', 'sheet-missing-origin'],
    });

    // Nenhuma operação de escrita (POST/PATCH/DELETE) foi feita
    expect(fetchMock.mock.calls.every(([, init]) => !init?.method || init.method === 'GET')).toBe(true);
    expect(listing.readOnly).toBe(true);
    expect(listing.pageCount).toBe(2);
    expect(listing.subfolders).toHaveLength(1);
    expect(listing.files).toHaveLength(2);
    expect(listing.unsupportedFilesCount).toBe(1);

    const updatedFile = listing.files.find((f) => f.id === 'sheet-old-updated');
    const newFile = listing.files.find((f) => f.id === 'xlsx-new');
    expect(updatedFile?.changeFlag).toBe('MODIFIED');
    expect(newFile?.changeFlag).toBe('NEW');
    expect(newFile?.kind).toBe('EXCEL');
    expect(listing.removedLinkedIds).toEqual(['sheet-missing-origin']);
  });

  it('3. pasta sem permissão (403) classifica PERMISSION_DENIED e propaga DriveAccessError orientando escopo/Picker', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'Insufficient Permission' } }), { status: 403 })
    );

    const access = await verifyDriveFileAccessibility(
      'token-1',
      '1y8oyS9Bdk9qD-JapGSrN9IwZtGTH1DpzT4Qdd_lSixs'
    );
    expect(access.accessible).toBe(false);
    expect(access.accessStatus).toBe('PERMISSION_DENIED');
    expect(access.errorMessage).toMatch(/403/);

    await expect(
      listDriveFolderChildren('token-1', folderId, {
        hasDriveReadonly: false,
        googleEmail: 'saviobaia6@gmail.com',
      })
    ).rejects.toThrow(DriveAccessError);
  });

  it('4. pasta inexistente (404) retorna NOT_FOUND e não mascara erro como pasta vazia', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ error: { message: 'File not found: nonexistentFolderId123.' } }),
        { status: 404 }
      )
    );

    const nonexistentId = '1nonexistentFolderId_123456';
    const access = await verifyDriveFileAccessibility('token-1', nonexistentId);
    expect(access.accessible).toBe(false);
    expect(access.accessStatus).toBe('NOT_FOUND');
    expect(access.errorMessage).toContain('Arquivo ou pasta não encontrado no Google Drive (404)');

    await expect(
      listDriveFolderChildren('token-1', nonexistentId, {
        googleEmail: 'alfaservicosgraficosx5@gmail.com',
        hasDriveReadonly: true,
      })
    ).rejects.toThrow(/404/);
  });

  it('5. conta Google diferente no mesmo UID e validação rigorosa de escopos parciais (drive.file vs drive.readonly)', () => {
    setWorkspaceTokenInMemory('token-conta-1', {
      email: 'alfaservicosgraficosx5@gmail.com',
      uid: 'uid-principal',
      grantedScopes: [
        'https://www.googleapis.com/auth/drive.file',
        'https://www.googleapis.com/auth/calendar.events',
      ],
    });
    const firstSnap = getWorkspaceSessionSnapshot();
    expect(firstSnap.googleEmail).toBe('alfaservicosgraficosx5@gmail.com');
    expect(firstSnap.hasDriveFile).toBe(true);
    expect(firstSnap.hasDriveReadonly).toBe(false);
    expect(getWorkspaceAccessToken({ ownerUid: 'uid-principal', needDriveReadonly: true })).toBeNull();
    expect(getWorkspaceAccessToken({ ownerUid: 'uid-principal' })).toBe('token-conta-1');

    // Troca para outra conta Google dentro do mesmo usuário Firebase com drive.readonly concedido
    setWorkspaceTokenInMemory('token-conta-2', {
      email: 'saviobaia6@gmail.com',
      uid: 'uid-principal',
      grantedScopes: [
        'https://www.googleapis.com/auth/drive.file',
        'https://www.googleapis.com/auth/drive.readonly',
        'https://www.googleapis.com/auth/spreadsheets',
      ],
    });
    const secondSnap = getWorkspaceSessionSnapshot();
    expect(secondSnap.googleEmail).toBe('saviobaia6@gmail.com');
    expect(secondSnap.hasDriveReadonly).toBe(true);
    expect(secondSnap.hasSpreadsheets).toBe(true);
    expect(getWorkspaceAccessToken({ ownerUid: 'uid-principal', needDriveReadonly: true })).toBe(
      'token-conta-2'
    );
  });

  it('6. token expirado (401) invalida sessão sem apagar vínculos nem histórico do usuário', async () => {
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

    upsertLinkedSpreadsheetForUser(
      {
        spreadsheetId: '1y8oyS9Bdk9qD-JapGSrN9IwZtGTH1DpzT4Qdd_lSixs',
        title: 'Planilha Salários Preservada',
        defaultTab: 'Pagamentos',
        moduleType: 'SALARIOS',
        entityScope: 'CPF',
      },
      'uid-preserve'
    );
    appendSheetSyncHistoryForUser(
      {
        operation: 'OPEN',
        spreadsheetId: '1y8oyS9Bdk9qD-JapGSrN9IwZtGTH1DpzT4Qdd_lSixs',
        rowsAffected: 12,
        summary: 'Leitura anterior OK',
        status: 'SUCCESS',
      },
      'uid-preserve'
    );

    setWorkspaceTokenInMemory('ya29.expirado', {
      email: 'saviobaia6@gmail.com',
      uid: 'uid-preserve',
      hasDriveReadonly: true,
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'Invalid Credentials' } }), { status: 401 })
    );

    await expect(listDriveFolderChildren('ya29.expirado', folderId)).rejects.toThrow(/401/);
    expect(getWorkspaceSessionSnapshot().status).toBe('EXPIRED');
    expect(getWorkspaceAccessToken({ ownerUid: 'uid-preserve' })).toBeNull();
    // Vínculos e histórico permanecem intactos após erro 401
    expect(loadLinkedSpreadsheetsForUser('uid-preserve')).toHaveLength(1);
    expect(loadSheetSyncHistoryForUser('uid-preserve')).toHaveLength(1);
  });

  it('7. pasta compartilhada resolve atalho (shortcut), rejeita pasta na lixeira e faz fallback via Sheets API em 404/403 do Drive', async () => {
    const shortcutId = '1shortcutFolderId_123456';
    const targetFolderId = '1targetSharedFolder_123456';
    const trashedFolderId = '1trashedFolderId_123456';

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : String(input);
      if (url.includes(`files/${shortcutId}?`)) {
        return new Response(
          JSON.stringify({
            id: shortcutId,
            name: 'Atalho Salários Compartilhados',
            mimeType: 'application/vnd.google-apps.shortcut',
            shortcutDetails: {
              targetId: targetFolderId,
              targetMimeType: 'application/vnd.google-apps.folder',
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes(`files/${targetFolderId}?`)) {
        return new Response(
          JSON.stringify({
            id: targetFolderId,
            name: 'Salários Compartilhados Real',
            mimeType: 'application/vnd.google-apps.folder',
          }),
          { status: 200 }
        );
      }
      if (url.includes(`files/${trashedFolderId}?`)) {
        return new Response(
          JSON.stringify({
            id: trashedFolderId,
            name: 'Pasta Apagada',
            mimeType: 'application/vnd.google-apps.folder',
            trashed: true,
          }),
          { status: 200 }
        );
      }
      if (url.includes('drive/v3/files?')) {
        expect(url).toContain(targetFolderId);
        return new Response(
          JSON.stringify({
            files: [
              {
                id: '1sharedSpreadsheetId123',
                name: 'Folha Compartilhada',
                mimeType: 'application/vnd.google-apps.spreadsheet',
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('', { status: 404 });
    });

    const resolvedListing = await listDriveFolderChildren('token-shared', shortcutId);
    expect(resolvedListing.folderId).toBe(targetFolderId);
    expect(resolvedListing.folderName).toBe('Salários Compartilhados Real');
    expect(resolvedListing.files).toHaveLength(1);

    await expect(listDriveFolderChildren('token-shared', trashedFolderId)).rejects.toThrow(
      /Lixeira do Google Drive/i
    );

    // Fallback: Drive v3 retorna 404 (token sem drive.readonly), mas Sheets API v4 responde 200 OK para planilha escolhida/compartilhada
    const sheetIdFallback = '1y8oyS9Bdk9qD-JapGSrN9IwZtGTH1DpzT4Qdd_lSixs';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : String(input);
      if (url.includes('googleapis.com/drive/v3/files')) {
        return new Response(JSON.stringify({ error: { message: 'File not found' } }), {
          status: 404,
        });
      }
      if (url.includes(`sheets.googleapis.com/v4/spreadsheets/${sheetIdFallback}?`)) {
        return new Response(
          JSON.stringify({
            spreadsheetId: sheetIdFallback,
            properties: { title: 'Salários via Sheets API' },
            spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${sheetIdFallback}/edit`,
            sheets: [{ properties: { sheetId: 0, title: 'Salarios', gridProperties: { rowCount: 10, columnCount: 6 } } }],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/values/')) {
        return new Response(
          JSON.stringify({
            values: [
              ['Competência', 'Fonte', 'Valor Bruto', 'Líquido'],
              ['2026-05', 'UNIP', '5000', '4200'],
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('', { status: 404 });
    });

    const preview = await loadSpreadsheetPreviewForSalary({
      token: 'token-sheets-only',
      spreadsheetId: sheetIdFallback,
    });
    expect(preview.title).toBe('Salários via Sheets API');
    expect(preview.accessStatus).toBe('ACCESSIBLE');
    expect(preview.activeTab?.rawRows.length).toBeGreaterThanOrEqual(2);
  });

  it('8. Drive compartilhado envia supportsAllDrives=true, includeItemsFromAllDrives=true, corpora=allDrives e valida Picker do projeto 783169117889', async () => {
    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : String(input);
      requestedUrls.push(url);
      if (url.includes(`files/${folderId}?`)) {
        return new Response(
          JSON.stringify({
            id: folderId,
            name: 'Drive Compartilhado Financeiro',
            mimeType: 'application/vnd.google-apps.folder',
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ files: [] }), { status: 200 });
    });

    const emptyListing = await listDriveFolderChildren('token-shared-drive', folderId);
    expect(requestedUrls[0]).toContain('supportsAllDrives=true');
    expect(requestedUrls[1]).toContain('corpora=allDrives');
    expect(requestedUrls[1]).toContain('includeItemsFromAllDrives=true');
    expect(requestedUrls[1]).toContain('supportsAllDrives=true');
    expect(emptyListing.files).toEqual([]);
    expect(emptyListing.subfolders).toEqual([]);
    expect(emptyListing.totalFetched).toBe(0);

    // Validação de configuração do Picker: não deve injetar apiKey do Firebase como developerKey
    const validCfg = validateGooglePickerConfig(
      {
        messagingSenderId: '783169117889',
        oAuthClientId: '783169117889-abc.apps.googleusercontent.com',
        projectId: 'isentropic-snow-477622-h0',
        apiKey: 'AIzaSyFirebaseOnlyKeyShouldNotBeUsed1234',
      },
      undefined
    );
    expect(validCfg.valid).toBe(true);
    expect(validCfg.apiKey).toBe('');

    const invalidExplicitKeyCfg = validateGooglePickerConfig(
      {
        messagingSenderId: '783169117889',
        oAuthClientId: '783169117889-abc.apps.googleusercontent.com',
        projectId: 'isentropic-snow-477622-h0',
      },
      'bad-key'
    );
    expect(invalidExplicitKeyCfg.valid).toBe(false);

    const mismatchedCfg = validateGooglePickerConfig(
      {
        messagingSenderId: '783169117889',
        oAuthClientId: '999999999999-other.apps.googleusercontent.com',
        projectId: 'isentropic-snow-477622-h0',
      },
      undefined
    );
    expect(mismatchedCfg.valid).toBe(false);

    // Simula seleção de pasta via Google Picker validando modo FOLDER, SUPPORT_DRIVES, appId e ausência de setDeveloperKey
    let capturedSelectFolderEnabled = false;
    let capturedSupportDrives = false;
    let capturedAppId = '';
    let developerKeyCalled = false;
    class MockDocsView {
      setMimeTypes() { return this; }
      setIncludeFolders() { return this; }
      setSelectFolderEnabled(flag: boolean) {
        capturedSelectFolderEnabled = flag;
        return this;
      }
    }
    class MockPickerBuilder {
      private cb?: (d: { action: string; docs?: Array<{ id: string; name: string; mimeType: string }> }) => void;
      setTitle() { return this; }
      addView() { return this; }
      enableFeature(f: unknown) {
        if (f === 'SUPPORT_DRIVES') capturedSupportDrives = true;
        return this;
      }
      setOAuthToken() { return this; }
      setAppId(id: string) { capturedAppId = id; return this; }
      setDeveloperKey() { developerKeyCalled = true; return this; }
      setOrigin() { return this; }
      setCallback(cb: (d: { action: string; docs?: Array<{ id: string; name: string; mimeType: string }> }) => void) {
        this.cb = cb;
        return this;
      }
      build() {
        return {
          setVisible: () => {
            this.cb?.({
              action: 'picked',
              docs: [
                {
                  id: folderId,
                  name: 'Pasta Escolhida no Picker',
                  mimeType: 'application/vnd.google-apps.folder',
                },
              ],
            });
          },
        };
      }
    }
    vi.stubGlobal('document', {});
    vi.stubGlobal('window', {
      location: { origin: 'https://isentropic-snow-477622-h0.firebaseapp.com' },
      gapi: { load: (_: string, cb: () => void) => cb() },
      google: {
        picker: {
          ViewId: { DOCS: 'DOCS', FOLDERS: 'FOLDERS' },
          Action: { PICKED: 'picked', CANCEL: 'cancel' },
          Feature: { SUPPORT_DRIVES: 'SUPPORT_DRIVES' },
          DocsView: MockDocsView,
          PickerBuilder: MockPickerBuilder,
        },
      },
    });

    const pickedFolder = await openGoogleDriveFolderPicker('token-picker-ok');
    expect(capturedSelectFolderEnabled).toBe(true);
    expect(capturedSupportDrives).toBe(true);
    expect(capturedAppId).toBe('783169117889');
    expect(developerKeyCalled).toBe(false);
    expect(pickedFolder?.id).toBe(folderId);
    expect(pickedFolder?.kind).toBe('FOLDER');
  });

  it('9. classifica HTTP 400 (requisição inválida) e HTTP 429 (limite de requisições) com mensagens específicas', () => {
    const err400 = classifyHttpDriveError(400, 'Invalid field selection');
    expect(err400.accessStatus).toBe('ERROR');
    expect(err400.message).toMatch(/400|requisição inválida/i);

    const err429 = classifyHttpDriveError(429, 'User Rate Limit Exceeded');
    expect(err429.accessStatus).toBe('ERROR');
    expect(err429.message).toMatch(/429|limite de requisições/i);
  });

  it('10. isolamento multiusuário estrito por ownerUid para pastas, planilhas, tokens e perfis de vínculo', () => {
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

    // Usuário A e Usuário B com pastas e contas Google distintas
    saveUserDriveBinding(
      {
        ownerUid: 'user-A',
        googleAccountEmail: 'alfaservicosgraficosx5@gmail.com',
        folderId: '1folderUserA_123456789',
        folderLabel: 'Pasta Financeira Alfa',
        lastSuccessfulSync: '2026-12-06T10:00:00.000Z',
      },
      'user-A'
    );
    recordSpreadsheetIdInBinding('1sheetUserA_123456789', 'user-A');

    saveUserDriveBinding(
      {
        ownerUid: 'user-B',
        googleAccountEmail: 'saviobaia6@gmail.com',
        folderId: '1folderUserB_987654321',
        folderLabel: 'Pasta Salários Sávio',
        lastSuccessfulSync: '2026-12-06T11:00:00.000Z',
      },
      'user-B'
    );
    recordSpreadsheetIdInBinding('1sheetUserB_987654321', 'user-B');

    const bindingA = loadUserDriveBinding('user-A');
    const bindingB = loadUserDriveBinding('user-B');
    expect(bindingA.folderId).toBe('1folderUserA_123456789');
    expect(bindingA.googleAccountEmail).toBe('alfaservicosgraficosx5@gmail.com');
    expect(bindingA.spreadsheetIds).toEqual(['1sheetUserA_123456789']);
    expect(bindingB.folderId).toBe('1folderUserB_987654321');
    expect(bindingB.googleAccountEmail).toBe('saviobaia6@gmail.com');
    expect(bindingB.spreadsheetIds).toEqual(['1sheetUserB_987654321']);

    // Token em memória do usuário A nunca pode ser entregue ao usuário B
    setWorkspaceTokenInMemory('token-privado-A', {
      uid: 'user-A',
      email: 'alfaservicosgraficosx5@gmail.com',
      hasDriveReadonly: true,
    });
    expect(getWorkspaceAccessToken({ ownerUid: 'user-A' })).toBe('token-privado-A');
    expect(getWorkspaceAccessToken({ ownerUid: 'user-B' })).toBeNull();

    // Salary storage valida ownerUid no save/upsert e rejeita gravação cruzada
    const folderForA: SalarySheetFolderConfig = {
      id: 'folder-A',
      ownerUid: 'user-A',
      folderId: '1folderUserA_123456789',
      folderUrl: 'https://drive.google.com/drive/folders/1folderUserA_123456789',
      label: 'Pasta A',
      isDefault: false,
      readOnly: true,
      lastStatus: 'ACCESSIBLE',
      createdAt: '2026-12-06T10:00:00.000Z',
      updatedAt: '2026-12-06T10:00:00.000Z',
    };
    upsertSalaryDriveFolder(folderForA, 'user-A');
    expect(() => upsertSalaryDriveFolder(folderForA, 'user-B')).toThrow(/Acesso negado/i);
    expect(() => saveSalaryDriveFolders([folderForA], 'user-B')).toThrow(/Acesso negado/i);

    const linkForA: SalarySheetLink = {
      id: 'link-A',
      ownerUid: 'user-A',
      spreadsheetId: '1sheetUserA_123456789',
      title: 'Folha A',
      spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/1sheetUserA_123456789/edit',
      sourceKind: 'GOOGLE_SHEET',
      sheetName: 'Pagamentos',
      rangeA1: 'A1:Z200',
      mapping: {
        format: 'horizontal',
        sheetName: 'Pagamentos',
        rangeA1: 'A1:Z200',
        headerRowIndex: 0,
        startRowIndex: 1,
        institutionCol: 0,
        sourceNameCol: 1,
        categoryCol: -1,
        yearCol: -1,
        fixedYear: 2026,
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
      accessStatus: 'ACCESSIBLE',
      createdAt: '2026-12-06T10:00:00.000Z',
      updatedAt: '2026-12-06T10:00:00.000Z',
    };
    upsertSalarySheetLink(linkForA, 'user-A');
    expect(() => upsertSalarySheetLink(linkForA, 'user-B')).toThrow(/Acesso negado/i);
    expect(
      loadSalaryDriveFolders('user-B').some((f) => f.folderId === '1folderUserA_123456789')
    ).toBe(false);
    expect(loadSalarySheetLinks('user-B')).toEqual([]);
  });

  it('11. permite listar Meu Drive (root) para qualquer conta Google conectada sem exigir pasta compartilhada fixa', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : String(input);
      if (url.includes('/files/root?')) {
        return new Response(
          JSON.stringify({
            id: '0AA_MY_DRIVE_ROOT_ID',
            name: 'Meu Drive',
            mimeType: 'application/vnd.google-apps.folder',
          }),
          { status: 200 }
        );
      }
      if (url.includes('0AA_MY_DRIVE_ROOT_ID')) {
        return new Response(
          JSON.stringify({
            files: [
              {
                id: '1sheetMine1234567890',
                name: 'Minhas Finanças 2026',
                mimeType: 'application/vnd.google-apps.spreadsheet',
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('', { status: 404 });
    });

    const listing = await listDriveFolderChildren('token-any-user', 'root');
    expect(listing.folderId).toBe('0AA_MY_DRIVE_ROOT_ID');
    expect(listing.folderName).toBe('Meu Drive');
    expect(listing.files).toHaveLength(1);
    expect(listing.files[0].name).toBe('Minhas Finanças 2026');
  });
});
