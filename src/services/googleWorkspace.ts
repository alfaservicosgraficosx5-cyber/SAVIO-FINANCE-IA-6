import {
  GoogleAuthProvider,
  User,
  linkWithPopup,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
} from 'firebase/auth';
import { firebaseAuth } from './firebaseClient';
import firebaseConfig from '../../firebase-applet-config.json';
import { sanitizeCellForSheet } from '../utils/sheetGuard';
import { todayLocal, todayDisplayPtBr, addDaysLocal } from '../utils/dateLocal';
import type { Account, Transaction } from '../types';
import { resolveBankIdentity } from '../domain/extractions/banksRepository';

const auth = firebaseAuth;

// Princípio do menor privilégio: o login padrão pede só o necessário.
// - drive.file: arquivos criados pelo app ou escolhidos no Google Picker
//   (também vale para a API do Google Sheets nesses arquivos).
// - calendar.events: lembretes de boletos.
const GOOGLE_BASE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/calendar.events',
] as const;

// Gmail só é pedido quando o usuário abre a aba de extratos do Gmail (somente leitura).
const GOOGLE_GMAIL_SCOPES = ['https://www.googleapis.com/auth/gmail.readonly'] as const;

export const GOOGLE_WORKSPACE_SCOPES = [
  ...GOOGLE_BASE_SCOPES,
  ...GOOGLE_GMAIL_SCOPES,
] as const;

function createWorkspaceProvider(options: { includeGmail?: boolean } = {}): GoogleAuthProvider {
  const p = new GoogleAuthProvider();
  const scopes = options.includeGmail
    ? [...GOOGLE_BASE_SCOPES, ...GOOGLE_GMAIL_SCOPES]
    : [...GOOGLE_BASE_SCOPES];
  scopes.forEach((scope) => p.addScope(scope));
  p.setCustomParameters({
    prompt: 'consent select_account',
    include_granted_scopes: 'true',
  });
  return p;
}

export type WorkspaceAuthStatus =
  | 'DISCONNECTED'
  | 'CONNECTED'
  | 'EXPIRED'
  | 'AUTH_ERROR';

export interface WorkspaceSessionSnapshot {
  status: WorkspaceAuthStatus;
  hasToken: boolean;
  grantedAt: number | null;
  expiresAt: number | null;
  googleEmail?: string;
  firebaseUid?: string;
  lastError?: string;
}

// Token strictly in JS memory — zero persistence in localStorage, sessionStorage, or Firestore.
let cachedAccessToken: string | null = null;
let tokenGrantedAt: number | null = null;
let tokenExpiresAt: number | null = null;
let cachedHasGmail = false;
let activeGoogleEmail: string | undefined;
let activeFirebaseUid: string | undefined;
let authStatusState: WorkspaceAuthStatus = 'DISCONNECTED';
let lastAuthError: string | undefined;
let isSigningIn = false;
let pickerScriptPromise: Promise<void> | null = null;

// Tokens do Google duram ~60 min; renovamos antes de expirar (50 min).
const TOKEN_TTL_MS = 50 * 60 * 1000;
const authListeners = new Set<(snapshot: WorkspaceSessionSnapshot) => void>();

function notifyWorkspaceAuthListeners(): void {
  const snap = getWorkspaceSessionSnapshot();
  authListeners.forEach((listener) => {
    try {
      listener(snap);
    } catch {
      // ignore listener errors
    }
  });
}

export function getWorkspaceSessionSnapshot(): WorkspaceSessionSnapshot {
  const now = Date.now();
  const expired =
    Boolean(cachedAccessToken && tokenExpiresAt && now >= tokenExpiresAt);
  return {
    status: expired ? 'EXPIRED' : authStatusState,
    hasToken: Boolean(cachedAccessToken) && !expired,
    grantedAt: tokenGrantedAt,
    expiresAt: tokenExpiresAt,
    googleEmail: activeGoogleEmail,
    firebaseUid: activeFirebaseUid || auth.currentUser?.uid,
    lastError: lastAuthError,
  };
}

export function subscribeWorkspaceAuthChange(
  listener: (snapshot: WorkspaceSessionSnapshot) => void
): () => void {
  authListeners.add(listener);
  return () => {
    authListeners.delete(listener);
  };
}

export function setWorkspaceTokenInMemory(
  token: string,
  meta?: { email?: string; uid?: string; expiresInMs?: number; hasGmail?: boolean }
): void {
  const now = Date.now();
  cachedAccessToken = token;
  tokenGrantedAt = now;
  tokenExpiresAt = now + (meta?.expiresInMs ?? TOKEN_TTL_MS);
  if (meta?.hasGmail !== undefined) cachedHasGmail = meta.hasGmail;
  if (meta?.email) activeGoogleEmail = meta.email;
  if (meta?.uid) activeFirebaseUid = meta.uid;
  authStatusState = 'CONNECTED';
  lastAuthError = undefined;
  notifyWorkspaceAuthListeners();
}

export function markWorkspaceTokenExpired(reason?: string): void {
  cachedAccessToken = null;
  tokenExpiresAt = null;
  cachedHasGmail = false;
  authStatusState = 'EXPIRED';
  lastAuthError = reason || 'Sessão Google expirada. Conecte novamente.';
  notifyWorkspaceAuthListeners();
}

export interface DrivePickedFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  sizeBytes?: number;
  url?: string;
  kind?: 'GOOGLE_SHEET' | 'EXCEL' | 'CSV' | 'FOLDER' | 'JSON';
  parents?: string[];
}

export interface GoogleSheetTabInfo {
  sheetId: number;
  title: string;
  rowCount?: number;
  columnCount?: number;
  index?: number;
}

export interface GoogleSpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl?: string;
  sheets: GoogleSheetTabInfo[];
}

export const DRIVE_SPREADSHEET_MIME_TYPES = [
  'application/vnd.google-apps.spreadsheet',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'text/csv',
  'application/csv',
] as const;

export const initGoogleAuth = (
  onSuccess: (user: User, token: string) => void,
  onFailure: () => void
) => {
  return onAuthStateChanged(auth, async (user) => {
    if (!user) {
      if (!isSigningIn) {
        clearWorkspaceToken();
        onFailure();
      }
      return;
    }

    if (activeFirebaseUid && activeFirebaseUid !== user.uid) {
      // Prevent token bleed when switching Firebase users
      clearWorkspaceToken();
      activeFirebaseUid = user.uid;
      onFailure();
      return;
    }

    activeFirebaseUid = user.uid;
    const token = getWorkspaceAccessToken();
    if (token) {
      onSuccess(user, token);
    } else if (!isSigningIn) {
      onFailure();
    }
  });
};

export const signInWithGoogleWorkspace = async (
  options: { includeGmail?: boolean } = {}
): Promise<{
  user: User;
  accessToken: string;
}> => {
  const provider = createWorkspaceProvider(options);
  isSigningIn = true;
  lastAuthError = undefined;

  try {
    const currentUser = auth.currentUser;
    let result;

    if (currentUser) {
      const hasGoogleProvider = currentUser.providerData.some(
        (p) => p.providerId === 'google.com'
      );
      if (hasGoogleProvider) {
        try {
          result = await reauthenticateWithPopup(currentUser, provider);
        } catch (reauthErr) {
          const code =
            typeof reauthErr === 'object' && reauthErr !== null && 'code' in reauthErr
              ? String((reauthErr as { code?: unknown }).code || '')
              : '';
          if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
            throw reauthErr;
          }
          result = await signInWithPopup(auth, provider);
        }
      } else {
        try {
          result = await linkWithPopup(currentUser, provider);
        } catch (linkErr) {
          const code =
            typeof linkErr === 'object' && linkErr !== null && 'code' in linkErr
              ? String((linkErr as { code?: unknown }).code || '')
              : '';
          if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
            throw linkErr;
          }
          if (code === 'auth/provider-already-linked') {
            result = await reauthenticateWithPopup(currentUser, provider);
          } else {
            result = await signInWithPopup(auth, provider);
          }
        }
      }
    } else {
      result = await signInWithPopup(auth, provider);
    }

    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      authStatusState = 'AUTH_ERROR';
      lastAuthError = 'Falha ao obter token de acesso do Google Workspace.';
      notifyWorkspaceAuthListeners();
      throw new Error(lastAuthError);
    }

    setWorkspaceTokenInMemory(credential.accessToken, {
      email: result.user.email || undefined,
      uid: result.user.uid,
      hasGmail: Boolean(options.includeGmail),
    });
    return { user: result.user, accessToken: credential.accessToken };
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    let friendly =
      err instanceof Error
        ? err.message
        : 'Não foi possível autorizar o Google Workspace.';
    if (code === 'auth/popup-blocked') {
      friendly =
        'O navegador bloqueou o pop-up do Google. Permita pop-ups para este site e tente novamente.';
    } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      friendly = 'Autorização do Google cancelada pelo usuário.';
    } else if (code === 'auth/unauthorized-domain') {
      friendly =
        'Este domínio ainda não está autorizado no Firebase Authentication / OAuth.';
    }
    authStatusState = 'AUTH_ERROR';
    lastAuthError = friendly;
    notifyWorkspaceAuthListeners();
    throw new Error(friendly);
  } finally {
    isSigningIn = false;
  }
};

/** Retorna o token em memória se ainda estiver válido (e com Gmail, se exigido). */
export const getWorkspaceAccessToken = (
  options: { needGmail?: boolean } = {}
): string | null => {
  if (!cachedAccessToken) return null;
  if (tokenExpiresAt && Date.now() >= tokenExpiresAt) {
    markWorkspaceTokenExpired('Sessão Google expirada. Reconecte para continuar.');
    return null;
  }
  if (options.needGmail && !cachedHasGmail) return null;
  return cachedAccessToken;
};

export const clearWorkspaceToken = () => {
  cachedAccessToken = null;
  tokenGrantedAt = null;
  tokenExpiresAt = null;
  cachedHasGmail = false;
  activeGoogleEmail = undefined;
  authStatusState = 'DISCONNECTED';
  lastAuthError = undefined;
  notifyWorkspaceAuthListeners();
};

export async function ensureOkResponse(
  res: Response,
  fallbackMessage: string
): Promise<Response> {
  if (res.ok) return res;
  if (res.status === 401) {
    markWorkspaceTokenExpired('Sessão Google expirada ou token inválido (401). Conecte novamente.');
    throw new Error('Sessão Google expirada ou token inválido (401). Conecte novamente.');
  }
  const errData = await res.json().catch(() => ({}));
  const apiMsg = errData?.error?.message;
  if (res.status === 403) {
    throw new Error(
      `Permissão insuficiente no Google Workspace (403): ${
        apiMsg ||
        'Verifique se esta planilha foi selecionada pelo app/Google Picker ou se sua conta possui acesso de edição.'
      }`
    );
  }
  if (res.status === 404) {
    throw new Error(
      `Arquivo ou intervalo não encontrado no Google (404): ${apiMsg || 'verifique o ID e a aba selecionada.'}`
    );
  }
  if (res.status === 429) {
    throw new Error(
      'Limite temporário de requisições da API Google atingido (429). Aguarde alguns segundos e tente novamente.'
    );
  }
  throw new Error(apiMsg ? `${fallbackMessage}: ${apiMsg}` : `${fallbackMessage} (${res.status})`);
}

function loadGooglePickerApi(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Google Picker requer navegador web interativo.'));
  }
  const w = window as unknown as {
    gapi?: { load: (api: string, opts: { callback: () => void; onerror?: () => void }) => void };
    google?: { picker?: unknown };
  };

  if (w.google?.picker) {
    return Promise.resolve();
  }

  if (pickerScriptPromise) {
    return pickerScriptPromise;
  }

  pickerScriptPromise = new Promise<void>((resolve, reject) => {
    const startPickerLoad = () => {
      if (!w.gapi) {
        pickerScriptPromise = null;
        reject(new Error('Biblioteca Google API (gapi) não disponível.'));
        return;
      }
      w.gapi.load('picker', {
        callback: () => resolve(),
        onerror: () => {
          pickerScriptPromise = null;
          reject(new Error('Falha ao carregar o Google Drive Picker.'));
        },
      });
    };

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://apis.google.com/js/api.js"]'
    );
    if (existing && w.gapi) {
      startPickerLoad();
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://apis.google.com/js/api.js';
    script.async = true;
    script.defer = true;
    script.onload = startPickerLoad;
    script.onerror = () => {
      pickerScriptPromise = null;
      reject(new Error('Não foi possível carregar o script do Google Picker.'));
    };
    document.head.appendChild(script);
  });

  return pickerScriptPromise;
}

export async function openGoogleDrivePicker(token: string): Promise<DrivePickedFile | null> {
  await loadGooglePickerApi();

  return new Promise<DrivePickedFile | null>((resolve, reject) => {
    const w = window as unknown as {
      google?: {
        picker?: {
          ViewId: { DOCS: unknown };
          Action: { PICKED: string; CANCEL: string };
          DocsView: new (viewId: unknown) => {
            setMimeTypes: (mimes: string) => unknown;
            setIncludeFolders: (flag: boolean) => unknown;
          };
          PickerBuilder: new () => {
            setTitle: (title: string) => unknown;
            addView: (view: unknown) => unknown;
            setOAuthToken: (oauthToken: string) => unknown;
            setAppId: (appId: string) => unknown;
            setDeveloperKey: (key: string) => unknown;
            setOrigin: (origin: string) => unknown;
            setCallback: (
              cb: (data: {
                action: string;
                docs?: Array<{
                  id: string;
                  name: string;
                  mimeType: string;
                  sizeBytes?: number;
                  url?: string;
                }>;
              }) => void
            ) => unknown;
            build: () => { setVisible: (visible: boolean) => void };
          };
        };
      };
    };

    const pickerNs = w.google?.picker;
    if (!pickerNs) {
      reject(new Error('Google Picker não inicializado neste ambiente.'));
      return;
    }

    try {
      const originCandidates = window.location as Location & {
        ancestorOrigins?: DOMStringList;
      };
      const pickerOrigin =
        originCandidates.ancestorOrigins && originCandidates.ancestorOrigins.length > 0
          ? originCandidates.ancestorOrigins[0]
          : window.location.origin;

      const view = new pickerNs.DocsView(pickerNs.ViewId.DOCS);
      view.setMimeTypes(DRIVE_SPREADSHEET_MIME_TYPES.join(','));
      view.setIncludeFolders(true);

      const builder = new pickerNs.PickerBuilder();
      builder.setTitle('Selecionar planilha no Google Drive');
      builder.addView(view);
      builder.setOAuthToken(token);
      // Sem o appId (número do projeto Google Cloud) o escopo drive.file NÃO libera o arquivo escolhido.
      builder.setAppId(firebaseConfig.messagingSenderId);
      builder.setDeveloperKey(
        (import.meta.env.VITE_GOOGLE_PICKER_API_KEY as string | undefined) || firebaseConfig.apiKey
      );
      if (pickerOrigin && !pickerOrigin.startsWith('capacitor:')) {
        builder.setOrigin(pickerOrigin);
      }
      builder.setCallback((data) => {
        if (data.action === pickerNs.Action.PICKED && data.docs && data.docs.length > 0) {
          const docItem = data.docs[0];
          resolve({
            id: docItem.id,
            name: docItem.name,
            mimeType: docItem.mimeType,
            sizeBytes: docItem.sizeBytes,
            url: docItem.url,
            kind: classifyDriveMimeType(docItem.mimeType),
          });
        } else if (data.action === pickerNs.Action.CANCEL) {
          resolve(null);
        }
      });

      const picker = builder.build();
      picker.setVisible(true);
    } catch (err) {
      reject(
        err instanceof Error
          ? err
          : new Error('Não foi possível abrir o seletor do Google Drive.')
      );
    }
  });
}

export function classifyDriveMimeType(
  mimeType: string
): DrivePickedFile['kind'] {
  if (mimeType === 'application/vnd.google-apps.spreadsheet') return 'GOOGLE_SHEET';
  if (mimeType === 'application/vnd.google-apps.folder') return 'FOLDER';
  if (mimeType.includes('csv')) return 'CSV';
  if (mimeType === 'application/json') return 'JSON';
  return 'EXCEL';
}

export async function listDriveSpreadsheetFiles(
  token: string,
  searchTerm = '',
  filterKind: 'ALL' | 'SHEETS' | 'EXCEL_CSV' = 'ALL'
): Promise<DrivePickedFile[]> {
  const mimes =
    filterKind === 'SHEETS'
      ? ['application/vnd.google-apps.spreadsheet']
      : filterKind === 'EXCEL_CSV'
        ? [
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'application/vnd.ms-excel',
            'text/csv',
            'application/csv',
          ]
        : [...DRIVE_SPREADSHEET_MIME_TYPES];

  const mimeClause = mimes.map((m) => `mimeType='${m}'`).join(' or ');
  const safeSearch = searchTerm.trim().replace(/['\\]/g, '');
  const q = safeSearch
    ? `trashed=false and (${mimeClause}) and name contains '${safeSearch}'`
    : `trashed=false and (${mimeClause})`;

  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,mimeType,modifiedTime,size,webViewLink,parents)',
    orderBy: 'modifiedTime desc',
    pageSize: '30',
  });

  const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  await ensureOkResponse(res, 'Falha ao listar planilhas do Google Drive');

  const payload = (await res.json()) as {
    files?: Array<{
      id: string;
      name: string;
      mimeType: string;
      modifiedTime?: string;
      size?: string;
      webViewLink?: string;
      parents?: string[];
    }>;
  };

  return (payload.files || []).map((f) => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    modifiedTime: f.modifiedTime,
    sizeBytes: f.size ? Number(f.size) : undefined,
    url: f.webViewLink,
    kind: classifyDriveMimeType(f.mimeType),
    parents: f.parents,
  }));
}

export async function getDriveFileMetadata(
  token: string,
  fileId: string
): Promise<DrivePickedFile> {
  const params = new URLSearchParams({
    fields: 'id,name,mimeType,modifiedTime,size,webViewLink,parents',
  });
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?${params.toString()}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  await ensureOkResponse(res, 'Falha ao consultar metadados do arquivo no Google Drive');
  const f = (await res.json()) as {
    id: string;
    name: string;
    mimeType: string;
    modifiedTime?: string;
    size?: string;
    webViewLink?: string;
    parents?: string[];
  };
  return {
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    modifiedTime: f.modifiedTime,
    sizeBytes: f.size ? Number(f.size) : undefined,
    url: f.webViewLink,
    kind: classifyDriveMimeType(f.mimeType),
    parents: f.parents,
  };
}

export async function findOrCreateDriveFolder(
  token: string,
  folderName = 'Sávio Finanças Backups',
  parentId?: string
): Promise<{ id: string; name: string; created: boolean }> {
  const cleanName = folderName.trim().replace(/['\\]/g, '') || 'Sávio Finanças Backups';
  const parentClause = parentId ? ` and '${parentId.replace(/['\\]/g, '')}' in parents` : '';
  const q = `trashed=false and mimeType='application/vnd.google-apps.folder' and name='${cleanName}'${parentClause}`;
  const searchParams = new URLSearchParams({
    q,
    fields: 'files(id,name)',
    pageSize: '5',
  });

  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?${searchParams.toString()}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  await ensureOkResponse(searchRes, 'Falha ao verificar pasta no Google Drive');
  const existing = (await searchRes.json()) as {
    files?: Array<{ id: string; name: string }>;
  };

  if (existing.files && existing.files.length > 0) {
    return { id: existing.files[0].id, name: existing.files[0].name, created: false };
  }

  const createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: cleanName,
      mimeType: 'application/vnd.google-apps.folder',
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });
  await ensureOkResponse(createRes, 'Falha ao criar pasta no Google Drive');
  const created = (await createRes.json()) as { id: string; name: string };
  return { id: created.id, name: created.name || cleanName, created: true };
}

export async function copyDriveFileBackup(
  token: string,
  fileId: string,
  backupTitle?: string,
  folderId?: string
): Promise<{ id: string; name: string; webViewLink?: string }> {
  const targetName =
    backupTitle || `Backup_Planilha_${todayLocal()}_${new Date().toISOString().slice(11, 16).replace(':', 'h')}`;
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/copy?fields=id,name,webViewLink`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: targetName,
        ...(folderId ? { parents: [folderId] } : {}),
      }),
    }
  );
  await ensureOkResponse(res, 'Falha ao criar cópia de backup da planilha no Google Drive');
  return (await res.json()) as { id: string; name: string; webViewLink?: string };
}

export async function fetchGoogleSpreadsheetMetadata(
  token: string,
  spreadsheetId: string
): Promise<GoogleSpreadsheetMetadata> {
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title,index,gridProperties)`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  await ensureOkResponse(res, 'Falha ao ler metadados da planilha Google Sheets');
  const data = (await res.json()) as {
    spreadsheetId?: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
    sheets?: Array<{
      properties?: {
        sheetId?: number;
        title?: string;
        index?: number;
        gridProperties?: { rowCount?: number; columnCount?: number };
      };
    }>;
  };

  return {
    spreadsheetId: data.spreadsheetId || spreadsheetId,
    title: data.properties?.title || 'Planilha Google Sheets',
    spreadsheetUrl: data.spreadsheetUrl,
    sheets: (data.sheets || [])
      .map((s) => ({
        sheetId: s.properties?.sheetId ?? 0,
        title: s.properties?.title || 'Planilha1',
        index: s.properties?.index,
        rowCount: s.properties?.gridProperties?.rowCount,
        columnCount: s.properties?.gridProperties?.columnCount,
      }))
      .filter((s) => Boolean(s.title)),
  };
}

export async function fetchGoogleSheetValues(
  token: string,
  spreadsheetId: string,
  sheetTitle: string,
  rangeSuffix?: string
): Promise<string[][]> {
  // Somente o nome da aba quando rangeSuffix é omitido: a API devolve toda a área preenchida (sem limite de 2000 linhas / 26 colunas).
  const safeTab = `'${sheetTitle.replace(/'/g, "''")}'`;
  const cleanSuffix = rangeSuffix?.trim();
  const quotedTitle = cleanSuffix ? `${safeTab}!${cleanSuffix}` : safeTab;
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(quotedTitle)}?valueRenderOption=FORMATTED_VALUE`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  await ensureOkResponse(res, 'Falha ao carregar linhas da aba do Google Sheets');
  const data = (await res.json()) as { values?: unknown[][] };
  return (data.values || []).map((row) =>
    (Array.isArray(row) ? row : []).map((cell) => (cell == null ? '' : String(cell).trim()))
  );
}

export async function downloadDriveFileArrayBuffer(
  token: string,
  fileId: string
): Promise<ArrayBuffer> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  await ensureOkResponse(
    res,
    'Falha ao baixar arquivo do Google Drive (se o arquivo não foi criado pelo app, selecione-o pelo Google Picker para liberar o acesso)'
  );
  return await res.arrayBuffer();
}

// Google Sheets Export with formula injection protection + Banco / Código Banco / Conta
export const exportToGoogleSheets = async (
  token: string,
  transactions: Transaction[],
  accounts: readonly Account[] = []
) => {
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: { title: `Sávio Finanças - Relatório ${todayDisplayPtBr()}` },
    }),
  });
  await ensureOkResponse(createRes, 'Falha ao criar planilha no Google Sheets');
  const spreadsheet = await createRes.json();
  const spreadsheetId = spreadsheet.spreadsheetId;

  const rows = [
    [
      'Data',
      'Descrição',
      'Categoria',
      'Vínculo',
      'Banco',
      'Cód. Banco',
      'Conta',
      'Direção',
      'Valor (R$)',
      'Observações',
    ].map(sanitizeCellForSheet),
    ...transactions.map((t) => {
      const acc = accountById.get(t.accountId);
      const bank = resolveBankIdentity(acc?.institutionName || t.account, acc?.bankCode);
      const accountLabel = acc ? `${acc.institutionName} · ${acc.accountName}` : t.account;
      return [
        sanitizeCellForSheet(t.date),
        sanitizeCellForSheet(t.description),
        sanitizeCellForSheet(t.category),
        sanitizeCellForSheet(t.entityId),
        sanitizeCellForSheet(acc?.institutionName || bank.nome),
        sanitizeCellForSheet(acc?.bankCode || bank.codigo || ''),
        sanitizeCellForSheet(accountLabel),
        sanitizeCellForSheet(
          t.isInternalTransfer
            ? 'Transferência'
            : t.direction === 'INCOME'
              ? 'Receita'
              : 'Despesa'
        ),
        sanitizeCellForSheet(t.amount),
        sanitizeCellForSheet(t.notes || ''),
      ];
    }),
  ];

  const appendRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/A1:append?valueInputOption=USER_ENTERED`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        range: 'A1',
        majorDimension: 'ROWS',
        values: rows,
      }),
    }
  );

  await ensureOkResponse(appendRes, 'Falha ao inserir dados no Google Sheets');

  return spreadsheet.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}`;
};

// Google Calendar Event Sync with exclusive end date for all-day events and res.ok check
export const syncBoletoToCalendar = async (
  token: string,
  boleto: {
    beneficiario: string;
    valorOriginal: number;
    vencimento: string;
    descricao: string;
  }
) => {
  const exclusiveEndDate = addDaysLocal(boleto.vencimento, 1);

  const event = {
    summary: `[Sávio Finanças] Vencimento: ${boleto.beneficiario} - R$ ${boleto.valorOriginal}`,
    description: `Boleto / Conta a pagar: ${boleto.descricao}`,
    start: { date: boleto.vencimento },
    end: { date: exclusiveEndDate },
    reminders: {
      useDefault: false,
      overrides: [{ method: 'popup', minutes: 1440 }],
    },
  };

  const res = await fetch(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(event),
    }
  );

  await ensureOkResponse(res, 'Falha ao sincronizar com Google Calendar');
  return await res.json();
};

// Google Drive Backup with res.ok check & optional backup folder target
export const backupToGoogleDrive = async (
  token: string,
  financialData: unknown,
  options?: { folderId?: string; folderName?: string }
) => {
  let targetFolderId = options?.folderId;
  if (!targetFolderId && options?.folderName) {
    const folder = await findOrCreateDriveFolder(token, options.folderName);
    targetFolderId = folder.id;
  }

  const fileContent = JSON.stringify(financialData, null, 2);
  const metadata: { name: string; mimeType: string; parents?: string[] } = {
    name: `Savio_Financas_Backup_${todayLocal()}.json`,
    mimeType: 'application/json',
    ...(targetFolderId ? { parents: [targetFolderId] } : {}),
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', new Blob([fileContent], { type: 'application/json' }));

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: form,
    }
  );

  await ensureOkResponse(res, 'Falha ao enviar backup para o Google Drive');
  return await res.json();
};

export const uploadExcelToGoogleDrive = async (
  token: string,
  fileName: string,
  workbookBytes: ArrayBuffer | Uint8Array,
  folderId?: string
) => {
  const metadata: { name: string; mimeType: string; parents?: string[] } = {
    name: fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ...(folderId ? { parents: [folderId] } : {}),
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  const bytesCopy =
    workbookBytes instanceof Uint8Array
      ? new Uint8Array(workbookBytes)
      : new Uint8Array(workbookBytes);
  form.append(
    'file',
    new Blob([bytesCopy], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
  );

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: form,
    }
  );

  await ensureOkResponse(res, 'Falha ao enviar planilha Excel para o Google Drive');
  return (await res.json()) as { id: string; name?: string; webViewLink?: string };
};

/**
 * Substitui o conteúdo de um .xlsx que já está no Drive (mesmo arquivo, sem criar duplicata).
 * Requer que o app tenha acesso ao arquivo (criado pelo app ou escolhido no Picker).
 */
export const updateExcelInGoogleDrive = async (
  token: string,
  fileId: string,
  workbookBytes: ArrayBuffer | Uint8Array
) => {
  const bytesCopy = new Uint8Array(workbookBytes as ArrayBuffer);
  const res = await fetch(
    `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      },
      body: new Blob([bytesCopy], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    }
  );
  await ensureOkResponse(res, 'Falha ao atualizar a planilha Excel no Google Drive');
  return (await res.json()) as { id: string; name?: string };
};

export interface GmailAttachmentMeta {
  attachmentId: string;
  filename: string;
  mimeType: string;
  size: number;
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
  hasAttachments: boolean;
  attachments: GmailAttachmentMeta[];
}

export interface GmailMessageDetail extends GmailMessageSummary {
  plainText: string;
}

interface GmailPartPayload {
  mimeType?: string;
  filename?: string;
  body?: {
    data?: string;
    attachmentId?: string;
    size?: number;
  };
  parts?: GmailPartPayload[];
}

interface GmailHeader {
  name?: string;
  value?: string;
}

export function decodeBase64UrlToUint8Array(base64Url: string): Uint8Array {
  const padded = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const normalized = padded + '='.repeat(padLen);
  const binary = atob(normalized);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function decodeBase64UrlToUtf8(base64Url: string): string {
  const bytes = decodeBase64UrlToUint8Array(base64Url);
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function collectGmailParts(
  part: GmailPartPayload | undefined,
  textChunks: string[],
  htmlChunks: string[],
  attachments: GmailAttachmentMeta[]
): void {
  if (!part) return;
  const mime = (part.mimeType || '').toLowerCase();
  const filename = (part.filename || '').trim();

  if (filename && part.body?.attachmentId) {
    attachments.push({
      attachmentId: part.body.attachmentId,
      filename,
      mimeType: mime || 'application/octet-stream',
      size: Number(part.body.size || 0),
    });
  } else if (part.body?.data) {
    const decoded = decodeBase64UrlToUtf8(part.body.data);
    if (mime === 'text/plain') textChunks.push(decoded);
    else if (mime === 'text/html') htmlChunks.push(decoded);
  }

  if (Array.isArray(part.parts)) {
    for (const sub of part.parts) {
      collectGmailParts(sub, textChunks, htmlChunks, attachments);
    }
  }
}

function extractHeaderValue(headers: GmailHeader[] | undefined, name: string): string {
  if (!headers) return '';
  const target = name.toLowerCase();
  return headers.find((h) => (h.name || '').toLowerCase() === target)?.value || '';
}

export async function searchGmailStatementMessages(
  token: string,
  customQuery = '',
  maxResults = 15
): Promise<GmailMessageSummary[]> {
  const defaultQuery =
    '(extrato OR fatura OR cartao OR "cartão" OR comprovante OR nubank OR itau OR bradesco OR santander OR inter OR bb OR caixa OR c6 OR sicredi OR sicoob)';
  const q = customQuery.trim() ? customQuery.trim() : defaultQuery;

  const listParams = new URLSearchParams({
    q,
    maxResults: String(Math.max(1, Math.min(30, maxResults))),
  });

  const listRes = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?${listParams.toString()}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  await ensureOkResponse(listRes, 'Falha ao buscar mensagens financeiras no Gmail');
  const listData = (await listRes.json()) as {
    messages?: Array<{ id: string; threadId: string }>;
  };
  const items = listData.messages || [];
  if (items.length === 0) return [];

  const details = await Promise.all(
    items.slice(0, maxResults).map(async (item): Promise<GmailMessageSummary | null> => {
      const msgRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(item.id)}?format=full`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!msgRes.ok) {
        if (msgRes.status === 401) {
          markWorkspaceTokenExpired(
            'Sessão Google expirada ou token inválido (401). Conecte novamente.'
          );
          throw new Error('Sessão Google expirada ou token inválido (401). Conecte novamente.');
        }
        return null;
      }
      const msgData = (await msgRes.json()) as {
        id: string;
        threadId: string;
        snippet?: string;
        payload?: GmailPartPayload & { headers?: GmailHeader[] };
      };
      const headers = msgData.payload?.headers;
      const attachments: GmailAttachmentMeta[] = [];
      collectGmailParts(msgData.payload, [], [], attachments);

      return {
        id: msgData.id,
        threadId: msgData.threadId,
        subject: extractHeaderValue(headers, 'Subject') || '(Sem assunto)',
        from: extractHeaderValue(headers, 'From') || 'Remetente desconhecido',
        date: extractHeaderValue(headers, 'Date') || '',
        snippet: msgData.snippet || '',
        hasAttachments: attachments.length > 0,
        attachments,
      };
    })
  );

  return details.filter((d): d is GmailMessageSummary => Boolean(d));
}

export async function getGmailMessageDetail(
  token: string,
  messageId: string
): Promise<GmailMessageDetail> {
  const res = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}?format=full`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  await ensureOkResponse(res, 'Falha ao ler conteúdo do e-mail no Gmail');
  const msgData = (await res.json()) as {
    id: string;
    threadId: string;
    snippet?: string;
    payload?: GmailPartPayload & { headers?: GmailHeader[] };
  };

  const textChunks: string[] = [];
  const htmlChunks: string[] = [];
  const attachments: GmailAttachmentMeta[] = [];
  collectGmailParts(msgData.payload, textChunks, htmlChunks, attachments);

  const plainText =
    textChunks.join('\n').trim() ||
    stripHtmlTags(htmlChunks.join('\n')) ||
    msgData.snippet ||
    '';

  const headers = msgData.payload?.headers;
  return {
    id: msgData.id,
    threadId: msgData.threadId,
    subject: extractHeaderValue(headers, 'Subject') || '(Sem assunto)',
    from: extractHeaderValue(headers, 'From') || 'Remetente desconhecido',
    date: extractHeaderValue(headers, 'Date') || '',
    snippet: msgData.snippet || '',
    hasAttachments: attachments.length > 0,
    attachments,
    plainText,
  };
}

export async function downloadGmailAttachmentBytes(
  token: string,
  messageId: string,
  attachmentId: string
): Promise<ArrayBuffer> {
  const res = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(
      messageId
    )}/attachments/${encodeURIComponent(attachmentId)}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  await ensureOkResponse(res, 'Falha ao baixar anexo do Gmail');
  const payload = (await res.json()) as { data?: string };
  if (!payload.data) {
    throw new Error('O anexo retornado pelo Gmail está vazio.');
  }
  const bytes = decodeBase64UrlToUint8Array(payload.data);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}
