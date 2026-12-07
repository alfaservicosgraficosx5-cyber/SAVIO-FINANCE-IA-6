import { ensureOkResponse } from './googleWorkspace';
import type {
  DriveFolderChildItem,
  DriveFolderListingResult,
  DriveFolderSnapshotItem,
  SalarySheetAccessStatus,
} from '../types-sub/salarySheet';

export type {
  DriveFolderChildItem,
  DriveFolderListingResult,
  DriveFolderSnapshotItem,
  SalarySheetAccessStatus,
};

const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';
const DRIVE_SHEET_MIME = 'application/vnd.google-apps.spreadsheet';
const DRIVE_SHORTCUT_MIME = 'application/vnd.google-apps.shortcut';
const DRIVE_XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const DRIVE_XLS_MIME = 'application/vnd.ms-excel';
const DRIVE_CSV_MIMES = new Set(['text/csv', 'application/csv', 'text/plain']);

const VALID_DRIVE_ID_RE = /^[A-Za-z0-9_-]{10,128}$/;

export function validateDriveFolderId(folderId: string): boolean {
  const trimmed = folderId.trim();
  return trimmed === 'root' || VALID_DRIVE_ID_RE.test(trimmed);
}

export function extractDriveFolderId(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed === 'root') return 'root';
  if (VALID_DRIVE_ID_RE.test(trimmed)) return trimmed;

  const folderMatch = trimmed.match(/\/folders\/([A-Za-z0-9_-]{10,128})/);
  if (folderMatch) return folderMatch[1];

  const idParamMatch = trimmed.match(/[?&]id=([A-Za-z0-9_-]{10,128})/);
  if (idParamMatch) return idParamMatch[1];

  return null;
}

export function extractDriveFileId(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (VALID_DRIVE_ID_RE.test(trimmed)) return trimmed;

  const docMatch = trimmed.match(/\/(?:spreadsheets|file)\/d\/([A-Za-z0-9_-]{10,128})/);
  if (docMatch) return docMatch[1];

  const idParamMatch = trimmed.match(/[?&]id=([A-Za-z0-9_-]{10,128})/);
  if (idParamMatch) return idParamMatch[1];

  return null;
}

export function classifyDriveChildKind(
  mimeType: string,
  fileName = ''
): DriveFolderChildItem['kind'] {
  if (mimeType === DRIVE_FOLDER_MIME) return 'FOLDER';
  if (mimeType === DRIVE_SHEET_MIME) return 'GOOGLE_SHEET';
  if (mimeType === DRIVE_XLSX_MIME || mimeType === DRIVE_XLS_MIME || /\.xlsx?$/i.test(fileName)) {
    return 'EXCEL';
  }
  if (DRIVE_CSV_MIMES.has(mimeType) || /\.csv$/i.test(fileName)) {
    return 'CSV';
  }
  return 'OTHER';
}

export class DriveAccessError extends Error {
  statusCode: number;
  accessStatus: SalarySheetAccessStatus;

  constructor(message: string, statusCode: number, accessStatus: SalarySheetAccessStatus) {
    super(message);
    this.name = 'DriveAccessError';
    this.statusCode = statusCode;
    this.accessStatus = accessStatus;
  }
}

export interface DriveErrorContext {
  googleEmail?: string;
  hasDriveReadonly?: boolean;
}

export function classifyHttpDriveError(
  status: number,
  apiMessage?: string,
  context: DriveErrorContext = {}
): { accessStatus: SalarySheetAccessStatus; message: string } {
  const accountSuffix = context.googleEmail
    ? ` Conta Google conectada: ${context.googleEmail}.`
    : '';

  if (status === 400) {
    return {
      accessStatus: 'ERROR',
      message: `Requisição inválida ao Google Drive (400): ${
        apiMessage || 'verifique o ID da pasta/arquivo e os parâmetros da consulta.'
      }`,
    };
  }
  if (status === 401) {
    return {
      accessStatus: 'EXPIRED_TOKEN',
      message:
        'Autenticação Google inválida ou expirada (401). Reconecte sua conta Google sem perder seus vínculos.',
    };
  }
  if (status === 403) {
    const scopeHint =
      context.hasDriveReadonly === false ||
      (apiMessage && /insufficient|scope|permission/i.test(apiMessage))
        ? `Falta de permissão ou escopo insuficiente no Google Drive (403): o escopo atual não libera listagem/leitura direta deste recurso sem seleção no Google Picker ou autorização de leitura.${accountSuffix}`
        : `Falta de permissão no Google Drive (403): verifique se a conta Google conectada possui acesso a esta pasta/arquivo.${accountSuffix}`;
    return {
      accessStatus: 'PERMISSION_DENIED',
      message: scopeHint,
    };
  }
  if (status === 404) {
    const scopeNote =
      context.hasDriveReadonly === false
        ? ' O token atual não possui o escopo completo de leitura do Drive (drive.readonly); selecione a pasta/planilha pelo Google Picker ou reconecte marcando a permissão de leitura.'
        : ' Confirme se a pasta/arquivo existe, não está na lixeira e foi compartilhado com a conta conectada.';
    return {
      accessStatus: 'NOT_FOUND',
      message: `Arquivo ou pasta não encontrado no Google Drive (404) ou sem permissão de descoberta.${accountSuffix}${scopeNote}`,
    };
  }
  if (status === 429) {
    return {
      accessStatus: 'ERROR',
      message:
        'Limite de requisições da API do Google Drive atingido (429). Aguarde alguns instantes e tente novamente.',
    };
  }
  return {
    accessStatus: 'ERROR',
    message: apiMessage || `Falha na API do Google Drive (HTTP ${status}).`,
  };
}

async function readDriveErrorPayload(res: Response): Promise<string | undefined> {
  try {
    const body = (await res.json()) as { error?: { message?: string } };
    return body?.error?.message;
  } catch {
    return undefined;
  }
}

export async function getDriveFolderMetadata(
  token: string,
  folderId: string,
  resolveShortcutDepth = 1,
  errorContext: DriveErrorContext = {}
): Promise<{
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
  modifiedTime?: string;
  trashed?: boolean;
  resolvedFromShortcut?: boolean;
}> {
  const cleanId = folderId.trim();
  if (!validateDriveFolderId(cleanId)) {
    throw new DriveAccessError('ID da pasta do Google Drive inválido (400).', 400, 'ERROR');
  }

  const params = new URLSearchParams({
    fields: 'id,name,mimeType,webViewLink,modifiedTime,trashed,shortcutDetails',
    supportsAllDrives: 'true',
  });

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}?${params.toString()}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  if (!res.ok) {
    if (res.status === 401) {
      await ensureOkResponse(res, 'Sessão Google expirada').catch(() => {});
    }
    const apiMsg = await readDriveErrorPayload(res);
    const classified = classifyHttpDriveError(res.status, apiMsg, errorContext);
    throw new DriveAccessError(classified.message, res.status, classified.accessStatus);
  }

  const meta = (await res.json()) as {
    id: string;
    name: string;
    mimeType: string;
    webViewLink?: string;
    modifiedTime?: string;
    trashed?: boolean;
    shortcutDetails?: { targetId?: string; targetMimeType?: string };
  };

  if (meta.trashed) {
    throw new DriveAccessError(
      'Esta pasta está na Lixeira do Google Drive (404). Restaure-a no Drive para listar seus arquivos.',
      404,
      'NOT_FOUND'
    );
  }

  if (
    meta.mimeType === DRIVE_SHORTCUT_MIME &&
    meta.shortcutDetails?.targetId &&
    resolveShortcutDepth > 0
  ) {
    const resolved = await getDriveFolderMetadata(
      token,
      meta.shortcutDetails.targetId,
      resolveShortcutDepth - 1,
      errorContext
    );
    return { ...resolved, resolvedFromShortcut: true };
  }

  if (meta.mimeType !== DRIVE_FOLDER_MIME) {
    throw new DriveAccessError(
      'O ID informado não corresponde a uma pasta do Google Drive.',
      400,
      'ERROR'
    );
  }

  return meta;
}

export interface ListDriveFolderOptions {
  pageSize?: number;
  maxPages?: number;
  previousSnapshot?: DriveFolderSnapshotItem[];
  linkedFileIds?: string[];
  folderNameHint?: string;
  folderUrlHint?: string;
  googleEmail?: string;
  hasDriveReadonly?: boolean;
}

/**
 * Lista filhos acessíveis de uma pasta do Google Drive com paginação real (`nextPageToken`),
 * suporte a Shared Drives (`corpora=allDrives`, `supportsAllDrives=true`, `includeItemsFromAllDrives=true`),
 * verificação de lixeira e resolução de atalhos em modo SOMENTE LEITURA.
 */
export async function listDriveFolderChildren(
  token: string,
  folderId: string,
  options: ListDriveFolderOptions = {}
): Promise<DriveFolderListingResult> {
  const cleanId = folderId.trim();
  if (!validateDriveFolderId(cleanId)) {
    throw new DriveAccessError('ID da pasta do Google Drive inválido (400).', 400, 'ERROR');
  }

  const errContext: DriveErrorContext = {
    googleEmail: options.googleEmail,
    hasDriveReadonly: options.hasDriveReadonly,
  };

  let resolvedFolderId = cleanId;
  let folderName =
    options.folderNameHint || (cleanId === 'root' ? 'Meu Drive (Raiz)' : 'Pasta Google Drive');
  let folderUrl =
    options.folderUrlHint ||
    (cleanId === 'root' ? 'https://drive.google.com/drive/my-drive' : undefined);
  let folderMetaVerified = false;
  let metadataFailure: DriveAccessError | null = null;

  try {
    const meta = await getDriveFolderMetadata(token, cleanId, 1, errContext);
    resolvedFolderId = meta.id || cleanId;
    folderName = meta.name || folderName;
    folderUrl = meta.webViewLink || folderUrl;
    folderMetaVerified = true;
  } catch (err) {
    if (err instanceof DriveAccessError) {
      if (
        err.statusCode === 401 ||
        err.statusCode === 400 ||
        err.message.includes('Lixeira')
      ) {
        throw err;
      }
      metadataFailure = err;
    } else {
      throw err;
    }
  }

  const safeId = resolvedFolderId.replace(/['\\]/g, '');
  const q = `'${safeId}' in parents and trashed = false`;
  const pageSize = Math.min(200, Math.max(10, options.pageSize ?? 100));
  const maxPages = Math.min(30, Math.max(1, options.maxPages ?? 20));

  const prevById = new Map(
    (options.previousSnapshot || []).map((item) => [item.id, item])
  );

  const rawFiles: Array<{
    id: string;
    name: string;
    mimeType: string;
    modifiedTime?: string;
    size?: string;
    webViewLink?: string;
    parents?: string[];
    shortcutDetails?: { targetId?: string; targetMimeType?: string };
  }> = [];

  let nextPageToken: string | undefined;
  let pageCount = 0;

  do {
    pageCount += 1;
    const params = new URLSearchParams({
      q,
      fields:
        'nextPageToken,files(id,name,mimeType,modifiedTime,size,webViewLink,parents,shortcutDetails)',
      orderBy: 'folder,name',
      pageSize: String(pageSize),
      corpora: 'allDrives',
      includeItemsFromAllDrives: 'true',
      supportsAllDrives: 'true',
    });
    if (nextPageToken) {
      params.set('pageToken', nextPageToken);
    }

    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );

    if (!res.ok) {
      if (res.status === 401) {
        await ensureOkResponse(res, 'Sessão Google expirada').catch(() => {});
      }
      const apiMsg = await readDriveErrorPayload(res);
      const classified = classifyHttpDriveError(res.status, apiMsg, errContext);
      throw new DriveAccessError(classified.message, res.status, classified.accessStatus);
    }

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
        shortcutDetails?: { targetId?: string; targetMimeType?: string };
      }>;
    };

    if (Array.isArray(payload.files)) {
      rawFiles.push(...payload.files);
    }
    nextPageToken = payload.nextPageToken || undefined;
  } while (nextPageToken && pageCount < maxPages);

  // Se os metadados da pasta falharam (ex.: 404/403) E nenhum arquivo filho ficou visível,
  // propaga o erro real (jamais mascara 404/403 como "pasta vazia").
  if (!folderMetaVerified && rawFiles.length === 0 && metadataFailure) {
    throw metadataFailure;
  }

  const files: DriveFolderChildItem[] = [];
  const subfolders: DriveFolderChildItem[] = [];
  let unsupportedFilesCount = 0;
  const visibleIds = new Set<string>();

  for (const item of rawFiles) {
    const resolvedId =
      item.mimeType === DRIVE_SHORTCUT_MIME && item.shortcutDetails?.targetId
        ? item.shortcutDetails.targetId
        : item.id;
    const resolvedMime =
      item.mimeType === DRIVE_SHORTCUT_MIME && item.shortcutDetails?.targetMimeType
        ? item.shortcutDetails.targetMimeType
        : item.mimeType;

    visibleIds.add(resolvedId);
    const kind = classifyDriveChildKind(resolvedMime, item.name);
    const prev = prevById.get(resolvedId) || prevById.get(item.id);
    const changeFlag: DriveFolderChildItem['changeFlag'] =
      options.previousSnapshot && options.previousSnapshot.length > 0
        ? !prev
          ? 'NEW'
          : prev.modifiedTime && item.modifiedTime && prev.modifiedTime !== item.modifiedTime
            ? 'MODIFIED'
            : 'UNCHANGED'
        : undefined;

    const mapped: DriveFolderChildItem = {
      id: resolvedId,
      name: item.name,
      mimeType: resolvedMime,
      kind,
      modifiedTime: item.modifiedTime,
      sizeBytes: item.size ? Number(item.size) : undefined,
      webViewLink: item.webViewLink,
      parents: item.parents,
      ...(changeFlag ? { changeFlag } : {}),
    };

    if (kind === 'FOLDER') {
      subfolders.push(mapped);
    } else if (kind === 'GOOGLE_SHEET' || kind === 'EXCEL' || kind === 'CSV') {
      files.push(mapped);
    } else {
      unsupportedFilesCount += 1;
    }
  }

  const removedLinkedIds = (options.linkedFileIds || []).filter(
    (id) => !visibleIds.has(id)
  );

  let partialPermissionWarning: string | undefined;
  if (!folderMetaVerified && rawFiles.length > 0) {
    partialPermissionWarning =
      'Pasta raiz sem permissão direta de descoberta, mas arquivos previamente autorizados via Google Picker foram carregados em modo leitura.';
  } else if (rawFiles.length === 0) {
    partialPermissionWarning =
      options.hasDriveReadonly === false
        ? 'Nenhum item visível nesta pasta para o escopo atual (drive.file). Selecione os arquivos ou a pasta pelo Google Picker ou autorize a leitura completa do Drive.'
        : 'Pasta acessível, porém vazia no momento (nenhuma subpasta ou arquivo encontrado).';
  } else if (nextPageToken) {
    partialPermissionWarning = `Listagem interrompida após ${maxPages} páginas (${rawFiles.length} itens carregados). Navegue por subpastas para refinar.`;
  }

  return {
    folderId: resolvedFolderId,
    folderName,
    folderUrl,
    readOnly: true,
    files,
    subfolders,
    unsupportedFilesCount,
    removedLinkedIds,
    pageCount,
    totalFetched: rawFiles.length,
    partialPermissionWarning,
    checkedAt: new Date().toISOString(),
  };
}

export async function verifyDriveFileAccessibility(
  token: string,
  fileId: string,
  resolveShortcutDepth = 1,
  errorContext: DriveErrorContext = {}
): Promise<{
  accessible: boolean;
  accessStatus: SalarySheetAccessStatus;
  title?: string;
  mimeType?: string;
  modifiedTime?: string;
  webViewLink?: string;
  kind?: DriveFolderChildItem['kind'];
  resolvedFileId?: string;
  errorMessage?: string;
}> {
  const cleanId = extractDriveFileId(fileId) || fileId.trim();
  if (!VALID_DRIVE_ID_RE.test(cleanId)) {
    return {
      accessible: false,
      accessStatus: 'ERROR',
      errorMessage: 'ID do arquivo inválido (400).',
    };
  }

  const params = new URLSearchParams({
    fields: 'id,name,mimeType,modifiedTime,webViewLink,trashed,shortcutDetails',
    supportsAllDrives: 'true',
  });

  try {
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}?${params.toString()}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );

    if (!res.ok) {
      if (res.status === 401) {
        await ensureOkResponse(res, 'Sessão Google expirada').catch(() => {});
      }
      const apiMsg = await readDriveErrorPayload(res);
      const classified = classifyHttpDriveError(res.status, apiMsg, errorContext);
      return {
        accessible: false,
        accessStatus: classified.accessStatus,
        errorMessage: classified.message,
      };
    }

    const meta = (await res.json()) as {
      id: string;
      name: string;
      mimeType: string;
      modifiedTime?: string;
      webViewLink?: string;
      trashed?: boolean;
      shortcutDetails?: { targetId?: string; targetMimeType?: string };
    };

    if (meta.trashed) {
      return {
        accessible: false,
        accessStatus: 'NOT_FOUND',
        errorMessage:
          'Este arquivo está na Lixeira do Google Drive (404). Restaure-o no Drive para continuar.',
      };
    }

    if (
      meta.mimeType === DRIVE_SHORTCUT_MIME &&
      meta.shortcutDetails?.targetId &&
      resolveShortcutDepth > 0
    ) {
      return verifyDriveFileAccessibility(
        token,
        meta.shortcutDetails.targetId,
        resolveShortcutDepth - 1,
        errorContext
      );
    }

    return {
      accessible: true,
      accessStatus: 'ACCESSIBLE',
      resolvedFileId: meta.id,
      title: meta.name,
      mimeType: meta.mimeType,
      modifiedTime: meta.modifiedTime,
      webViewLink: meta.webViewLink,
      kind: classifyDriveChildKind(meta.mimeType, meta.name),
    };
  } catch (err) {
    return {
      accessible: false,
      accessStatus: 'ERROR',
      errorMessage:
        err instanceof Error ? err.message : 'Erro de rede ao consultar arquivo no Google Drive.',
    };
  }
}

export function toFolderSnapshot(result: DriveFolderListingResult): DriveFolderSnapshotItem[] {
  return [...result.subfolders, ...result.files].map((item) => ({
    id: item.id,
    name: item.name,
    mimeType: item.mimeType,
    modifiedTime: item.modifiedTime,
  }));
}
