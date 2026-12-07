import {
  GoogleAuthProvider,
  User,
  onAuthStateChanged,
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

// Escopos opcionais somente-leitura para descoberta/leitura de pastas e planilhas compartilhadas no Drive
// quando o usuário solicita além do Google Picker (drive.file).
const GOOGLE_DRIVE_METADATA_SCOPE = 'https://www.googleapis.com/auth/drive.metadata.readonly';
const GOOGLE_DRIVE_READONLY_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const GOOGLE_SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';

export const GOOGLE_WORKSPACE_SCOPES = [
  ...GOOGLE_BASE_SCOPES,
  ...GOOGLE_GMAIL_SCOPES,
] as const;

export interface WorkspaceAuthOptions {
  includeGmail?: boolean;
  includeDriveMetadata?: boolean;
  includeDriveReadonly?: boolean;
  includeSpreadsheets?: boolean;
  ownerUid?: string;
}

export function buildWorkspaceScopes(options: WorkspaceAuthOptions = {}): string[] {
  const scopes: string[] = [...GOOGLE_BASE_SCOPES];
  if (options.includeSpreadsheets || options.includeDriveReadonly) {
    scopes.push(GOOGLE_SHEETS_SCOPE);
  }
  if (options.includeGmail) {
    scopes.push(...GOOGLE_GMAIL_SCOPES);
  }
  if (options.includeDriveReadonly) {
    scopes.push(GOOGLE_DRIVE_READONLY_SCOPE);
  } else {
    // Google Picker requires drive.file + drive.metadata.readonly together when full drive.readonly is not requested
    scopes.push(GOOGLE_DRIVE_METADATA_SCOPE);
  }
  return Array.from(new Set(scopes));
}

function createWorkspaceProvider(options: WorkspaceAuthOptions = {}): GoogleAuthProvider {
  const p = new GoogleAuthProvider();
  const scopes = buildWorkspaceScopes(options);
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
  grantedScopes: string[];
  hasDriveFile?: boolean;
  hasDriveMetadata?: boolean;
  hasDriveReadonly?: boolean;
  hasSpreadsheets?: boolean;
  lastError?: string;
}

export function parseGrantedScopes(rawScope?: string): string[] {
  if (!rawScope || typeof rawScope !== 'string') return [];
  return Array.from(
    new Set(
      rawScope
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
}

// Token strictly in JS memory — zero persistence in localStorage, sessionStorage, or Firestore.
let cachedAccessToken: string | null = null;
let tokenGrantedAt: number | null = null;
let tokenExpiresAt: number | null = null;
let cachedGrantedScopes: string[] = [];
let cachedHasGmail = false;
let cachedHasDriveFile = false;
let cachedHasDriveMetadata = false;
let cachedHasDriveReadonly = false;
let cachedHasSpreadsheets = false;
let activeGoogleEmail: string | undefined;
let activeFirebaseUid: string | undefined;
let authStatusState: WorkspaceAuthStatus = 'DISCONNECTED';
let lastAuthError: string | undefined;
let isSigningIn = false;
let pickerScriptPromise: Promise<void> | null = null;
let gisScriptPromise: Promise<void> | null = null;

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
    grantedScopes: expired ? [] : [...cachedGrantedScopes],
    hasDriveFile: cachedHasDriveFile && !expired,
    hasDriveMetadata: cachedHasDriveMetadata && !expired,
    hasDriveReadonly: cachedHasDriveReadonly && !expired,
    hasSpreadsheets: cachedHasSpreadsheets && !expired,
    lastError: lastAuthError,
  };
}

export function hasGrantedWorkspaceScope(scope: string): boolean {
  const snap = getWorkspaceSessionSnapshot();
  if (!snap.hasToken) return false;
  return snap.grantedScopes.includes(scope);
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
  meta?: {
    email?: string;
    uid?: string;
    expiresInMs?: number;
    grantedScopes?: string[];
    hasGmail?: boolean;
    hasDriveFile?: boolean;
    hasDriveMetadata?: boolean;
    hasDriveReadonly?: boolean;
    hasSpreadsheets?: boolean;
  }
): void {
  // Segurança multiusuário: nunca reusar metadados de outro usuário Firebase
  if (meta?.uid && activeFirebaseUid && meta.uid !== activeFirebaseUid) {
    cachedAccessToken = null;
    cachedGrantedScopes = [];
    cachedHasGmail = false;
    cachedHasDriveFile = false;
    cachedHasDriveMetadata = false;
    cachedHasDriveReadonly = false;
    cachedHasSpreadsheets = false;
    activeGoogleEmail = undefined;
  }

  const now = Date.now();
  cachedAccessToken = token;
  tokenGrantedAt = now;
  tokenExpiresAt = now + (meta?.expiresInMs ?? TOKEN_TTL_MS);

  if (Array.isArray(meta?.grantedScopes)) {
    cachedGrantedScopes = [...meta.grantedScopes];
    cachedHasGmail =
      meta.grantedScopes.includes(GOOGLE_GMAIL_SCOPES[0]) || Boolean(meta?.hasGmail);
    cachedHasDriveReadonly = meta.grantedScopes.includes(GOOGLE_DRIVE_READONLY_SCOPE);
    cachedHasDriveMetadata =
      cachedHasDriveReadonly || meta.grantedScopes.includes(GOOGLE_DRIVE_METADATA_SCOPE);
    cachedHasDriveFile =
      cachedHasDriveReadonly ||
      meta.grantedScopes.includes('https://www.googleapis.com/auth/drive.file');
    cachedHasSpreadsheets =
      cachedHasDriveReadonly || meta.grantedScopes.includes(GOOGLE_SHEETS_SCOPE);
  } else {
    if (meta?.hasGmail !== undefined) cachedHasGmail = meta.hasGmail;
    if (meta?.hasDriveFile !== undefined) cachedHasDriveFile = meta.hasDriveFile;
    if (meta?.hasDriveMetadata !== undefined) cachedHasDriveMetadata = meta.hasDriveMetadata;
    if (meta?.hasDriveReadonly !== undefined) cachedHasDriveReadonly = meta.hasDriveReadonly;
    if (meta?.hasSpreadsheets !== undefined) cachedHasSpreadsheets = meta.hasSpreadsheets;
  }

  if (meta?.email !== undefined) activeGoogleEmail = meta.email || undefined;
  if (meta?.uid) activeFirebaseUid = meta.uid;
  else if (!activeFirebaseUid && auth.currentUser?.uid) activeFirebaseUid = auth.currentUser.uid;

  authStatusState = 'CONNECTED';
  lastAuthError = undefined;
  notifyWorkspaceAuthListeners();
}

export function markWorkspaceTokenExpired(reason?: string): void {
  cachedAccessToken = null;
  tokenExpiresAt = null;
  cachedGrantedScopes = [];
  cachedHasGmail = false;
  cachedHasDriveFile = false;
  cachedHasDriveMetadata = false;
  cachedHasDriveReadonly = false;
  cachedHasSpreadsheets = false;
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

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
  error_description?: string;
  scope?: string;
}

interface GisErrorPayload {
  type?: string;
  message?: string;
}

function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Google Identity Services requer navegador interativo.'));
  }

  const w = window as unknown as {
    google?: { accounts?: { oauth2?: { initTokenClient?: unknown } } };
  };
  if (w.google?.accounts?.oauth2?.initTokenClient) {
    return Promise.resolve();
  }
  if (gisScriptPromise) return gisScriptPromise;

  gisScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      if (w.google?.accounts?.oauth2?.initTokenClient) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          gisScriptPromise = null;
          reject(new Error('Não foi possível carregar o Google Identity Services.'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisScriptPromise = null;
      reject(new Error('Não foi possível carregar o Google Identity Services.'));
    };
    document.head.appendChild(script);
  });

  return gisScriptPromise;
}

async function fetchDriveAuthorizedEmail(token: string): Promise<string | undefined> {
  try {
    const res = await fetch(
      'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)',
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    if (!res.ok) return undefined;
    const data = (await res.json()) as { user?: { emailAddress?: string } };
    return data?.user?.emailAddress?.trim() || undefined;
  } catch {
    return undefined;
  }
}

class GisExplicitOAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GisExplicitOAuthError';
  }
}

function translateGisOAuthError(codeOrType: string, description?: string): string {
  const norm = codeOrType.toLowerCase();
  if (norm.includes('access_denied') || norm.includes('admin_policy') || norm.includes('org_internal')) {
    return (
      'Acesso bloqueado pelo Google OAuth (access_denied) para este e-mail. ' +
      'Se outro e-mail não conseguiu conectar, verifique no Google Cloud Console se a "Tela de permissão OAuth" está publicada ("Em produção") ou se este e-mail foi adicionado em "Usuários de teste".'
    );
  }
  if (norm.includes('popup_failed_to_open') || norm.includes('popup_blocked')) {
    return 'O navegador bloqueou o pop-up do Google. Permita pop-ups para este site e tente novamente.';
  }
  if (norm.includes('popup_closed') || norm.includes('user_cancel')) {
    return 'Autorização do Google cancelada pelo usuário.';
  }
  return description
    ? `Não foi possível autorizar este e-mail no Google: ${description}`
    : `Não foi possível autorizar este e-mail no Google (${codeOrType}).`;
}

async function requestWorkspaceTokenViaGis(
  options: WorkspaceAuthOptions
): Promise<{
  accessToken: string;
  email?: string;
  expiresInMs: number;
  grantedScopes: string[];
}> {
  const clientId = (firebaseConfig as { oAuthClientId?: string }).oAuthClientId;
  if (!clientId) {
    throw new Error('OAuth clientId não configurado neste ambiente.');
  }

  await loadGoogleIdentityScript();
  const w = window as unknown as {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient?: (cfg: {
            client_id: string;
            scope: string;
            prompt?: string;
            include_granted_scopes?: boolean;
            callback: (resp: GisTokenResponse) => void;
            error_callback?: (err: GisErrorPayload) => void;
          }) => { requestAccessToken: (override?: { prompt?: string }) => void };
        };
      };
    };
  };

  const initTokenClient = w.google?.accounts?.oauth2?.initTokenClient;
  if (!initTokenClient) {
    throw new Error('Google Identity Token Client indisponível.');
  }

  const scopes = buildWorkspaceScopes(options);

  const tokenResp = await new Promise<GisTokenResponse>((resolve, reject) => {
    let settled = false;
    const client = initTokenClient({
      client_id: clientId,
      scope: scopes.join(' '),
      prompt: 'select_account consent',
      include_granted_scopes: true,
      callback: (resp) => {
        if (settled) return;
        settled = true;
        if (resp.error || !resp.access_token) {
          reject(
            new GisExplicitOAuthError(
              translateGisOAuthError(resp.error || 'access_denied', resp.error_description)
            )
          );
          return;
        }
        resolve(resp);
      },
      error_callback: (err) => {
        if (settled) return;
        settled = true;
        reject(
          new GisExplicitOAuthError(
            translateGisOAuthError(err?.type || 'popup_closed', err?.message)
          )
        );
      },
    });
    client.requestAccessToken({ prompt: 'select_account consent' });
  });

  const accessToken = tokenResp.access_token!;
  const expiresSec = Number(tokenResp.expires_in);
  const expiresInMs =
    Number.isFinite(expiresSec) && expiresSec > 120
      ? (expiresSec - 120) * 1000
      : TOKEN_TTL_MS;
  const parsedScopes = parseGrantedScopes(tokenResp.scope);
  const grantedScopes = parsedScopes.length > 0 ? parsedScopes : scopes;
  const email = await fetchDriveAuthorizedEmail(accessToken);

  return { accessToken, email, expiresInMs, grantedScopes };
}

export const signInWithGoogleWorkspace = async (
  options: WorkspaceAuthOptions = {}
): Promise<{
  user: User | null;
  accessToken: string;
  googleEmail?: string;
  grantedScopes: string[];
}> => {
  isSigningIn = true;
  lastAuthError = undefined;

  try {
    // Prefer decoupled GIS Token Client when available in browser:
    // allows ANY Google account to authorize Drive/Sheets without replacing or conflicting with Firebase user.
    const canTryGis =
      typeof window !== 'undefined' &&
      typeof document !== 'undefined' &&
      Boolean((firebaseConfig as { oAuthClientId?: string }).oAuthClientId) &&
      !window.location.protocol.startsWith('capacitor');

    if (canTryGis) {
      try {
        const gisResult = await requestWorkspaceTokenViaGis(options);
        const appUid = auth.currentUser?.uid || options.ownerUid;
        setWorkspaceTokenInMemory(gisResult.accessToken, {
          email: gisResult.email || '',
          uid: appUid,
          expiresInMs: gisResult.expiresInMs,
          grantedScopes: gisResult.grantedScopes,
        });
        return {
          user: auth.currentUser,
          accessToken: gisResult.accessToken,
          googleEmail: gisResult.email,
          grantedScopes: gisResult.grantedScopes,
        };
      } catch (gisErr) {
        if (gisErr instanceof GisExplicitOAuthError) {
          throw gisErr;
        }
        // Script blocked/offline/environment issue -> fallback to Firebase popup below.
      }
    }

    const provider = createWorkspaceProvider(options);
    const result = await signInWithPopup(auth, provider);

    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      authStatusState = 'AUTH_ERROR';
      lastAuthError = 'Falha ao obter token de acesso do Google Workspace.';
      notifyWorkspaceAuthListeners();
      throw new Error(lastAuthError);
    }

    const requestedScopes = buildWorkspaceScopes(options);
    setWorkspaceTokenInMemory(credential.accessToken, {
      email: result.user.email || undefined,
      uid: result.user.uid,
      grantedScopes: requestedScopes,
      hasGmail: Boolean(options.includeGmail),
      hasDriveFile: true,
      hasDriveMetadata: Boolean(options.includeDriveMetadata || options.includeDriveReadonly),
      hasDriveReadonly: Boolean(options.includeDriveReadonly),
      hasSpreadsheets: Boolean(options.includeSpreadsheets || options.includeDriveReadonly),
    });
    return {
      user: result.user,
      accessToken: credential.accessToken,
      googleEmail: result.user.email || undefined,
      grantedScopes: requestedScopes,
    };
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
    } else if (code === 'auth/user-mismatch' || code === 'auth/credential-already-in-use') {
      friendly =
        'Este e-mail Google difere da conta principal do app no modo fallback. Tente novamente permitindo o script do Google Identity (accounts.google.com).';
    }
    authStatusState = 'AUTH_ERROR';
    lastAuthError = friendly;
    notifyWorkspaceAuthListeners();
    throw new Error(friendly);
  } finally {
    isSigningIn = false;
  }
};

/** Retorna o token em memória se ainda estiver válido, pertencer ao UID atual e atender aos escopos exigidos. */
export const getWorkspaceAccessToken = (
  options: {
    needGmail?: boolean;
    needDriveReadonly?: boolean;
    ownerUid?: string;
  } = {}
): string | null => {
  if (!cachedAccessToken) return null;
  if (tokenExpiresAt && Date.now() >= tokenExpiresAt) {
    markWorkspaceTokenExpired('Sessão Google expirada. Reconecte para continuar.');
    return null;
  }
  const currentAppUid = auth.currentUser?.uid;
  const expectedUid = options.ownerUid || currentAppUid;
  if (activeFirebaseUid && expectedUid && activeFirebaseUid !== expectedUid) {
    return null;
  }
  if (options.needGmail && !cachedHasGmail) return null;
  if (options.needDriveReadonly && !cachedHasDriveReadonly) return null;
  return cachedAccessToken;
};

export const clearWorkspaceToken = () => {
  cachedAccessToken = null;
  tokenGrantedAt = null;
  tokenExpiresAt = null;
  cachedGrantedScopes = [];
  cachedHasGmail = false;
  cachedHasDriveFile = false;
  cachedHasDriveMetadata = false;
  cachedHasDriveReadonly = false;
  cachedHasSpreadsheets = false;
  activeGoogleEmail = undefined;
  activeFirebaseUid = undefined;
  authStatusState = 'DISCONNECTED';
  lastAuthError = undefined;
  notifyWorkspaceAuthListeners();
};

export async function ensureOkResponse(
  res: Response,
  fallbackMessage: string
): Promise<Response> {
  if (res.ok) return res;
  const errData = await res.json().catch(() => ({}));
  const apiMsg = errData?.error?.message;

  if (res.status === 400) {
    throw new Error(
      `Requisição inválida enviada ao Google (400): ${
        apiMsg || 'verifique o ID da pasta/planilha, os parâmetros e o intervalo informado.'
      }`
    );
  }
  if (res.status === 401) {
    markWorkspaceTokenExpired('Sessão Google expirada ou autenticação inválida (401). Conecte novamente.');
    throw new Error(
      'Sessão Google expirada ou autenticação inválida (401). Reconecte sua conta Google para continuar.'
    );
  }
  if (res.status === 403) {
    throw new Error(
      `Permissão insuficiente ou falta de escopo no Google (403): ${
        apiMsg ||
        'se o item pertence a outra conta ou não foi criado pelo app, selecione-o pelo Google Picker ou autorize o acesso de leitura.'
      }`
    );
  }
  if (res.status === 404) {
    throw new Error(
      `Arquivo, pasta ou intervalo não encontrado (inexistente ou inacessível) no Google (404): ${
        apiMsg || 'confirme se o item existe, não está na lixeira e pertence/foi compartilhado com o e-mail Google conectado.'
      }`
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

const PICKED_DRIVE_ID_RE = /^[A-Za-z0-9_-]{10,128}$/;

export interface GooglePickerConfigCheck {
  valid: boolean;
  appId: string;
  clientId: string;
  apiKey: string;
  projectId: string;
  error?: string;
}

export function validateGooglePickerConfig(
  cfg: {
    messagingSenderId?: string;
    oAuthClientId?: string;
    apiKey?: string;
    projectId?: string;
  } = firebaseConfig as {
    messagingSenderId?: string;
    oAuthClientId?: string;
    apiKey?: string;
    projectId?: string;
  },
  overrideApiKey?: string
): GooglePickerConfigCheck {
  const appId = (cfg.messagingSenderId || '').trim();
  const clientId = (cfg.oAuthClientId || '').trim();
  // Nunca reutilizar firebaseConfig.apiKey como Developer Key do Google Picker:
  // chaves Web do Firebase são restritas e causam "The API developer key is invalid." no Picker.
  // O Picker v3 autenticado via OAuth (setOAuthToken + setAppId) não exige developerKey.
  const apiKey = (overrideApiKey || '').trim();
  const projectId = (cfg.projectId || '').trim();

  if (!/^\d{6,20}$/.test(appId)) {
    return {
      valid: false,
      appId,
      clientId,
      apiKey,
      projectId,
      error: 'App ID (Project Number) do Google Picker ausente ou inválido.',
    };
  }
  if (!clientId || !clientId.startsWith(`${appId}-`)) {
    return {
      valid: false,
      appId,
      clientId,
      apiKey,
      projectId,
      error:
        'OAuth Client ID não corresponde ao mesmo número de projeto Google Cloud do App ID do Picker.',
    };
  }
  if (apiKey && !/^AIza[0-9A-Za-z_-]{20,}$/.test(apiKey)) {
    return {
      valid: false,
      appId,
      clientId,
      apiKey,
      projectId,
      error: 'VITE_GOOGLE_PICKER_API_KEY informada possui formato inválido.',
    };
  }
  return { valid: true, appId, clientId, apiKey, projectId };
}

export interface OpenGoogleDrivePickerOptions {
  mode?: 'SPREADSHEET' | 'FOLDER' | 'ANY';
  title?: string;
}

export async function openGoogleDrivePicker(
  token: string,
  options: OpenGoogleDrivePickerOptions = {}
): Promise<DrivePickedFile | null> {
  const mode = options.mode || 'SPREADSHEET';
  const pickerCfg = validateGooglePickerConfig(
    firebaseConfig,
    import.meta.env.VITE_GOOGLE_PICKER_API_KEY as string | undefined
  );
  if (!pickerCfg.valid) {
    throw new Error(pickerCfg.error || 'Configuração do Google Picker inválida.');
  }

  await loadGooglePickerApi();

  return new Promise<DrivePickedFile | null>((resolve, reject) => {
    const w = window as unknown as {
      google?: {
        picker?: {
          ViewId: { DOCS: unknown; FOLDERS?: unknown };
          Action: { PICKED: string; CANCEL: string };
          Feature?: { SUPPORT_DRIVES?: unknown; NAV_HIDDEN?: unknown };
          DocsView: new (viewId: unknown) => {
            setMimeTypes: (mimes: string) => unknown;
            setIncludeFolders: (flag: boolean) => unknown;
            setSelectFolderEnabled?: (flag: boolean) => unknown;
          };
          PickerBuilder: new () => {
            setTitle: (title: string) => unknown;
            addView: (view: unknown) => unknown;
            enableFeature?: (feature: unknown) => unknown;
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
                  parentId?: string;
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
          ? originCandidates.ancestorOrigins[originCandidates.ancestorOrigins.length - 1]
          : window.location.origin;

      const view = new pickerNs.DocsView(
        mode === 'FOLDER' && pickerNs.ViewId.FOLDERS ? pickerNs.ViewId.FOLDERS : pickerNs.ViewId.DOCS
      );
      if (mode === 'FOLDER') {
        view.setMimeTypes('application/vnd.google-apps.folder');
        view.setIncludeFolders(true);
        view.setSelectFolderEnabled?.(true);
      } else if (mode === 'ANY') {
        view.setMimeTypes(
          ['application/vnd.google-apps.folder', ...DRIVE_SPREADSHEET_MIME_TYPES].join(',')
        );
        view.setIncludeFolders(true);
        view.setSelectFolderEnabled?.(true);
      } else {
        view.setMimeTypes(DRIVE_SPREADSHEET_MIME_TYPES.join(','));
        view.setIncludeFolders(true);
      }

      const builder = new pickerNs.PickerBuilder();
      builder.setTitle(
        options.title ||
          (mode === 'FOLDER'
            ? 'Selecionar pasta no Google Drive'
            : mode === 'ANY'
              ? 'Selecionar pasta ou planilha no Google Drive'
              : 'Selecionar planilha no Google Drive')
      );
      builder.addView(view);
      if (pickerNs.Feature?.SUPPORT_DRIVES && builder.enableFeature) {
        builder.enableFeature(pickerNs.Feature.SUPPORT_DRIVES);
      }
      builder.setOAuthToken(token);
      // Sem o appId (número do projeto Google Cloud) o escopo drive.file NÃO libera o arquivo/pasta escolhido.
      builder.setAppId(pickerCfg.appId);
      // Só enviar setDeveloperKey se houver uma chave dedicada de Picker configurada explicitamente.
      // Passar a chave Web do Firebase causa "The API developer key is invalid." dentro do iframe do Google Picker.
      if (pickerCfg.apiKey && builder.setDeveloperKey) {
        builder.setDeveloperKey(pickerCfg.apiKey);
      }
      if (pickerOrigin && !pickerOrigin.startsWith('capacitor:')) {
        builder.setOrigin(pickerOrigin);
      }
      builder.setCallback((data) => {
        if (data.action === pickerNs.Action.PICKED && data.docs && data.docs.length > 0) {
          const docItem = data.docs[0];
          const pickedId = (docItem.id || '').trim();
          if (!PICKED_DRIVE_ID_RE.test(pickedId)) {
            reject(
              new Error('O item selecionado no Google Picker retornou um identificador inválido.')
            );
            return;
          }
          resolve({
            id: pickedId,
            name: docItem.name,
            mimeType: docItem.mimeType,
            sizeBytes: docItem.sizeBytes,
            url: docItem.url,
            kind: classifyDriveMimeType(docItem.mimeType),
            parents: docItem.parentId ? [docItem.parentId] : undefined,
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

export async function openGoogleDriveFolderPicker(token: string): Promise<DrivePickedFile | null> {
  return openGoogleDrivePicker(token, {
    mode: 'FOLDER',
    title: 'Selecionar pasta do Google Drive',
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
  filterKind: 'ALL' | 'SHEETS' | 'EXCEL_CSV' = 'ALL',
  maxPages = 5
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

  const collected: DrivePickedFile[] = [];
  let pageToken: string | undefined;
  let pages = 0;

  do {
    pages += 1;
    const params = new URLSearchParams({
      q,
      fields: 'nextPageToken,files(id,name,mimeType,modifiedTime,size,webViewLink,parents)',
      orderBy: 'modifiedTime desc',
      pageSize: '30',
      corpora: 'allDrives',
      includeItemsFromAllDrives: 'true',
      supportsAllDrives: 'true',
    });
    if (pageToken) {
      params.set('pageToken', pageToken);
    }

    const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    await ensureOkResponse(res, 'Falha ao listar planilhas do Google Drive');

    const payload = (await res.json()) as {
      nextPageToken?: string;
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

    for (const f of payload.files || []) {
      collected.push({
        id: f.id,
        name: f.name,
        mimeType: f.mimeType,
        modifiedTime: f.modifiedTime,
        sizeBytes: f.size ? Number(f.size) : undefined,
        url: f.webViewLink,
        kind: classifyDriveMimeType(f.mimeType),
        parents: f.parents,
      });
    }
    pageToken = payload.nextPageToken || undefined;
  } while (pageToken && pages < maxPages);

  return collected;
}

export async function getDriveFileMetadata(
  token: string,
  fileId: string,
  resolveShortcutDepth = 1
): Promise<DrivePickedFile> {
  const cleanId = fileId.trim();
  if (!PICKED_DRIVE_ID_RE.test(cleanId)) {
    throw new Error('ID de arquivo do Google Drive inválido (400).');
  }
  const params = new URLSearchParams({
    fields: 'id,name,mimeType,modifiedTime,size,webViewLink,parents,trashed,shortcutDetails',
    supportsAllDrives: 'true',
  });
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}?${params.toString()}`,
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
    trashed?: boolean;
    shortcutDetails?: { targetId?: string; targetMimeType?: string };
  };
  if (f.trashed) {
    throw new Error('Este arquivo está na Lixeira do Google Drive (404). Restaure-o no Drive para ler.');
  }
  if (
    f.mimeType === 'application/vnd.google-apps.shortcut' &&
    f.shortcutDetails?.targetId &&
    resolveShortcutDepth > 0
  ) {
    return getDriveFileMetadata(token, f.shortcutDetails.targetId, resolveShortcutDepth - 1);
  }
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
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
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
