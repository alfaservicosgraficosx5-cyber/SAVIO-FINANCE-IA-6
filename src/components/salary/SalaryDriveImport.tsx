import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Cloud,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  Folder,
  FolderOpen,
  GitCompare,
  History,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { generateEntityId } from '../../domain/common/id';
import {
  getWorkspaceAccessToken,
  getWorkspaceSessionSnapshot,
  listDriveSpreadsheetFiles,
  openGoogleDriveFolderPicker,
  openGoogleDrivePicker,
  signInWithGoogleWorkspace,
  subscribeWorkspaceAuthChange,
  type DrivePickedFile,
  type WorkspaceSessionSnapshot,
} from '../../services/googleWorkspace';
import {
  DriveAccessError,
  extractDriveFileId,
  extractDriveFolderId,
  listDriveFolderChildren,
  toFolderSnapshot,
  verifyDriveFileAccessibility,
} from '../../services/googleDriveFolderService';
import {
  loadUserDriveBinding,
  recordSpreadsheetIdInBinding,
  saveUserDriveBinding,
  type UserDriveBindingProfile,
} from '../../services/sheetsSyncStorage';
import {
  loadDriveFolderSnapshot,
  loadPendingSalaryBatches,
  loadSalaryDriveFolders,
  loadSalarySheetHistory,
  loadSalarySheetLinks,
  normalizeSalarySheetUid,
  removeSalaryDriveFolder,
  removeSalarySheetLink,
  saveDriveFolderSnapshot,
  upsertSalaryDriveFolder,
  upsertSalarySheetLink,
} from '../../services/salary/salarySheetStorage';
import { parseSalarySpreadsheetGrid } from '../../domain/salary/SalarySpreadsheetParser';
import {
  applySalarySheetSyncDecisions,
  checkLinkedSpreadsheetForUpdates,
  loadSpreadsheetPreviewForSalary,
  undoSalarySheetSync,
  type DiffDecisionAction,
  type SpreadsheetPreviewLoadResult,
  type UndoSyncConflict,
} from '../../domain/salary/SalarySpreadsheetSyncService';
import {
  DEFAULT_SALARY_DRIVE_FOLDER,
  INITIAL_SALARY_DRIVE_SUGGESTIONS,
  type DriveFolderChildItem,
  type DriveFolderListingResult,
  type SalarySheetAccessStatus,
  type SalarySheetChangeType,
  type SalarySheetColumnMapping,
  type SalarySheetDiffItem,
  type SalarySheetFolderConfig,
  type SalarySheetLink,
  type SalarySheetPendingBatch,
  type SalarySheetSourceKind,
  type SalarySheetSyncHistoryEntry,
} from '../../types-sub/salarySheet';
import { MONTHS_PT_SHORT, type SalaryDataset } from '../../types-sub/salary';
import { usePrivacy } from '../../contexts/PrivacyContext';
import { formatarValor } from '../../utils/formatters';
import { Sheet } from '../Sheet';
import { SalarySheetPreview } from './SalarySheetPreview';
import { SalaryColumnMapping } from './SalaryColumnMapping';

export interface SalaryDriveImportProps {
  dataset: SalaryDataset;
  currentUserUid?: string;
  currentUserEmail?: string;
  onUpdateDataset: (updater: (prev: SalaryDataset) => SalaryDataset) => void;
  onBackupBeforeImport: () => void;
  onPendingCountChange?: (count: number) => void;
  onToast?: (msg: string) => void;
}

const CHANGE_BADGE_MAP: Record<
  SalarySheetChangeType,
  { label: string; className: string }
> = {
  NEW: {
    label: 'Nova receita',
    className:
      'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700',
  },
  INCREASE: {
    label: 'Aumento',
    className:
      'bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-200 border border-blue-300 dark:border-blue-700',
  },
  DECREASE: {
    label: 'Redução',
    className:
      'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-700',
  },
  MODIFIED: {
    label: 'Alteração',
    className:
      'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-200 border border-indigo-300 dark:border-indigo-700',
  },
  REMOVED: {
    label: 'Ausente/Vazio',
    className:
      'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-600',
  },
  CONFLICT: {
    label: 'Conflito manual',
    className:
      'bg-red-100 dark:bg-red-950/70 text-red-800 dark:text-red-200 border border-red-300 dark:border-red-700',
  },
};

function renderAccessStatusBadge(status: SalarySheetAccessStatus) {
  switch (status) {
    case 'ACCESSIBLE':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-200">
          <CheckCircle2 size={11} /> Acessível
        </span>
      );
    case 'PERMISSION_DENIED':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-red-100 dark:bg-red-950/70 text-red-800 dark:text-red-200">
          <ShieldAlert size={11} /> Sem permissão (403)
        </span>
      );
    case 'EXPIRED_TOKEN':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-200">
          <Clock size={11} /> Sessão expirada
        </span>
      );
    case 'NOT_FOUND':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
          <AlertCircle size={11} /> Não encontrada
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
          Não verificado
        </span>
      );
  }
}

export const SalaryDriveImport: React.FC<SalaryDriveImportProps> = ({
  dataset,
  currentUserUid,
  currentUserEmail,
  onUpdateDataset,
  onBackupBeforeImport,
  onPendingCountChange,
  onToast,
}) => {
  const { hideValues } = usePrivacy();
  const effectiveUid = useMemo(() => normalizeSalarySheetUid(currentUserUid), [currentUserUid]);

  const [authSnapshot, setAuthSnapshot] = useState<WorkspaceSessionSnapshot>(() =>
    getWorkspaceSessionSnapshot()
  );
  const [links, setLinks] = useState<SalarySheetLink[]>(() =>
    loadSalarySheetLinks(effectiveUid)
  );
  const [folders, setFolders] = useState<SalarySheetFolderConfig[]>(() =>
    loadSalaryDriveFolders(effectiveUid)
  );
  const [pendingMap, setPendingMap] = useState<Record<string, SalarySheetPendingBatch>>(() =>
    loadPendingSalaryBatches(effectiveUid)
  );
  const [history, setHistory] = useState<SalarySheetSyncHistoryEntry[]>(() =>
    loadSalarySheetHistory(effectiveUid)
  );

  // Suggestions status cache (checked only via explicit user action / valid token)
  const [suggestionStatuses, setSuggestionStatuses] = useState<
    Record<string, { status: SalarySheetAccessStatus; title?: string; message?: string }>
  >({});

  // Connection / UI states
  const [connecting, setConnecting] = useState(false);
  const [manualUrlInput, setManualUrlInput] = useState('');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusSuccess, setStatusSuccess] = useState<string | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  const [driveBinding, setDriveBinding] = useState<UserDriveBindingProfile>(() =>
    loadUserDriveBinding(effectiveUid)
  );
  const [myDriveFiles, setMyDriveFiles] = useState<DrivePickedFile[]>([]);
  const [loadingMyFiles, setLoadingMyFiles] = useState(false);

  // Folder browser state (strictly read-only; defaults to user binding or user's own Drive root)
  const [selectedFolderId, setSelectedFolderId] = useState<string>(
    () => loadUserDriveBinding(effectiveUid).folderId || 'root'
  );
  const [folderBreadcrumb, setFolderBreadcrumb] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [folderListing, setFolderListing] = useState<DriveFolderListingResult | null>(null);
  const [folderError, setFolderError] = useState<string | null>(null);
  const [loadingFolder, setLoadingFolder] = useState(false);
  const [newFolderModalOpen, setNewFolderModalOpen] = useState(false);
  const [newFolderUrlInput, setNewFolderUrlInput] = useState('');
  const [newFolderLabelInput, setNewFolderLabelInput] = useState('');

  // Preview & Column Mapping drawer/panel state
  const [configTargetId, setConfigTargetId] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<SpreadsheetPreviewLoadResult | null>(null);
  const [previewTabName, setPreviewTabName] = useState('');
  const [previewRangeInput, setPreviewRangeInput] = useState('');
  const [draftMapping, setDraftMapping] = useState<SalarySheetColumnMapping | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  // Diff Review modal / inline panel
  const [activeReviewLinkId, setActiveReviewLinkId] = useState<string | null>(null);
  const [decisionMap, setDecisionMap] = useState<Record<string, DiffDecisionAction>>({});

  // History filter & Undo conflict dialog
  const [historyFilterLinkId, setHistoryFilterLinkId] = useState<string>('ALL');
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [undoConflictModal, setUndoConflictModal] = useState<{
    entryId: string;
    conflicts: UndoSyncConflict[];
  } | null>(null);

  const lastAutoCheckRef = useRef<number>(0);

  const reloadStoredState = useCallback(() => {
    const nextLinks = loadSalarySheetLinks(effectiveUid);
    const nextFolders = loadSalaryDriveFolders(effectiveUid);
    const nextPending = loadPendingSalaryBatches(effectiveUid);
    const nextHistory = loadSalarySheetHistory(effectiveUid);
    const nextBinding = loadUserDriveBinding(effectiveUid);
    setLinks(nextLinks);
    setFolders(nextFolders);
    setPendingMap(nextPending);
    setHistory(nextHistory);
    setDriveBinding(nextBinding);
  }, [effectiveUid]);

  useEffect(() => {
    reloadStoredState();
  }, [reloadStoredState]);

  useEffect(() => {
    const unsub = subscribeWorkspaceAuthChange((snap) => {
      setAuthSnapshot(snap);
    });
    return unsub;
  }, []);

  const totalPendingChanges = useMemo(
    () =>
      Object.values(pendingMap).reduce((sum, batch) => sum + (batch?.items?.length || 0), 0),
    [pendingMap]
  );

  useEffect(() => {
    onPendingCountChange?.(totalPendingChanges);
  }, [totalPendingChanges, onPendingCountChange]);

  const notifyOk = (msg: string) => {
    setStatusError(null);
    setStatusSuccess(msg);
    onToast?.(msg);
  };

  const notifyErr = (msg: string) => {
    setStatusSuccess(null);
    setStatusError(msg);
  };

  const formatMoneySafe = (val: number | null) => {
    if (val === null || val === undefined) return 'Vazio';
    return formatarValor(val, hideValues);
  };

  // Connect Google account (supports any Google email independently from app login)
  const handleConnectGoogle = async (options?: {
    includeDriveReadonly?: boolean;
    includeDriveMetadata?: boolean;
    includeSpreadsheets?: boolean;
  }) => {
    setConnecting(true);
    setStatusError(null);
    const mergedOptions = {
      includeDriveReadonly: options?.includeDriveReadonly ?? true,
      includeSpreadsheets: options?.includeSpreadsheets ?? true,
      includeDriveMetadata: options?.includeDriveMetadata,
    };
    try {
      const res = await signInWithGoogleWorkspace(mergedOptions);
      if (res.googleEmail) {
        const nextBinding = saveUserDriveBinding(
          { googleAccountEmail: res.googleEmail },
          effectiveUid
        );
        setDriveBinding(nextBinding);
      }
      const hasFullDriveRead = res.grantedScopes.includes(
        'https://www.googleapis.com/auth/drive.readonly'
      );
      const emailLabel = res.googleEmail ? ` (${res.googleEmail})` : '';
      if (mergedOptions.includeDriveReadonly && !hasFullDriveRead) {
        notifyOk(
          `Conta Google${emailLabel} conectada apenas com escopo básico (drive.file). Para listar pastas compartilhadas, use o Google Picker ou reconecte marcando todas as permissões do Drive.`
        );
      } else {
        notifyOk(`Conta Google${emailLabel} conectada com permissão de leitura no Drive e Sheets.`);
      }
    } catch (err) {
      notifyErr(err instanceof Error ? err.message : 'Falha ao conectar conta Google.');
    } finally {
      setConnecting(false);
    }
  };

  // Check enabled links automatically on mount if token is valid & cooldown elapsed (60s)
  const handleCheckAllLinks = useCallback(
    async (silentIfNoToken = false) => {
      const token = getWorkspaceAccessToken({ ownerUid: effectiveUid });
      if (!token) {
        if (!silentIfNoToken) {
          notifyErr('Conecte sua conta Google para verificar atualizações nas planilhas.');
        }
        return;
      }

      const enabledLinks = links.filter((l) => l.syncEnabled);
      if (enabledLinks.length === 0) return;

      setBusyActionId('check-all');
      let updatedChanges = 0;
      let checkedOk = 0;

      try {
        for (const link of enabledLinks) {
          const outcome = await checkLinkedSpreadsheetForUpdates({
            token,
            link,
            uid: effectiveUid,
            currentDataset: dataset,
          });
          if (outcome.ok) {
            checkedOk += 1;
            recordSpreadsheetIdInBinding(link.spreadsheetId, effectiveUid, {
              googleAccountEmail: authSnapshot.googleEmail,
              lastSuccessfulSync: new Date().toISOString(),
            });
            if (outcome.hasChanges && outcome.pendingBatch) {
              updatedChanges += outcome.pendingBatch.items.length;
            }
          }
        }
        reloadStoredState();
        if (!silentIfNoToken) {
          if (updatedChanges > 0) {
            notifyOk(
              `Verificação concluída: ${updatedChanges} alteração(ões) pendente(s) para sua aprovação.`
            );
          } else if (checkedOk > 0) {
            notifyOk('Todas as planilhas verificadas estão em dia com o aplicativo.');
          }
        }
      } finally {
        setBusyActionId(null);
      }
    },
    [links, effectiveUid, dataset, reloadStoredState, authSnapshot.googleEmail]
  );

  useEffect(() => {
    const now = Date.now();
    if (now - lastAutoCheckRef.current < 60000) return;
    const token = getWorkspaceAccessToken({ ownerUid: effectiveUid });
    const hasAutoLinks = links.some((l) => l.syncEnabled);
    if (token && hasAutoLinks) {
      lastAutoCheckRef.current = now;
      void handleCheckAllLinks(true);
    }
  }, [authSnapshot.hasToken, links.length]);

  // Open spreadsheet structure & preview
  const handleOpenPreview = async (params: {
    spreadsheetId: string;
    sourceKindHint?: SalarySheetSourceKind;
    preferredTabName?: string;
    preferredRangeA1?: string;
    existingLink?: SalarySheetLink;
    isInitialSuggestion?: boolean;
  }) => {
    const token = getWorkspaceAccessToken({ ownerUid: effectiveUid });
    if (!token) {
      notifyErr('Conecte sua conta Google primeiro para abrir a prévia da planilha.');
      return;
    }

    setLoadingPreview(true);
    setStatusError(null);
    setConfigTargetId(params.spreadsheetId);

    try {
      const result = await loadSpreadsheetPreviewForSalary({
        token,
        spreadsheetId: params.spreadsheetId,
        sourceKindHint: params.sourceKindHint,
        preferredTabName: params.preferredTabName || params.existingLink?.sheetName,
        preferredRangeA1: params.preferredRangeA1 ?? params.existingLink?.rangeA1,
        customMapping: params.existingLink?.mapping,
      });

      if (params.isInitialSuggestion) {
        setSuggestionStatuses((prev) => ({
          ...prev,
          [params.spreadsheetId]: {
            status: result.accessStatus,
            title: result.title,
            message: result.errorMessage,
          },
        }));
      }

      if (!result.ok || !result.activeTab) {
        notifyErr(
          result.errorMessage ||
            'Não foi possível acessar esta planilha com a conta atual.'
        );
        setPreviewData(null);
        setDraftMapping(null);
        return;
      }

      const nextBinding = recordSpreadsheetIdInBinding(result.spreadsheetId, effectiveUid, {
        googleAccountEmail: authSnapshot.googleEmail,
        lastSuccessfulSync: new Date().toISOString(),
      });
      setDriveBinding(nextBinding);

      setPreviewData(result);
      setPreviewTabName(result.activeTab.sheetName);
      setPreviewRangeInput(
        params.preferredRangeA1 ??
          params.existingLink?.rangeA1 ??
          result.activeTab.parsed.rangeA1
      );
      setDraftMapping(
        params.existingLink?.mapping &&
          params.existingLink.mapping.sheetName === result.activeTab.sheetName
          ? params.existingLink.mapping
          : result.activeTab.parsed.suggestedMapping
      );
    } finally {
      setLoadingPreview(false);
    }
  };

  // Re-parse locally when draftMapping changes without hitting Sheets API unnecessarily
  const liveParsedPreview = useMemo(() => {
    if (!previewData?.activeTab) return null;
    if (!draftMapping) return previewData.activeTab.parsed;
    return parseSalarySpreadsheetGrid({
      rows: previewData.activeTab.rawRows,
      formulaRows: previewData.activeTab.formulaRows,
      sheetName: previewTabName || previewData.activeTab.sheetName,
      customMapping: draftMapping,
      rowsAlreadySliced:
        previewData.sourceKind === 'GOOGLE_SHEET' &&
        Boolean((previewData.activeTab.parsed.rangeA1 || '').trim()),
    });
  }, [previewData, draftMapping, previewTabName]);

  // Add spreadsheet via Picker (works smoothly under drive.file)
  const handlePickFromDrive = async () => {
    const token = getWorkspaceAccessToken({ ownerUid: effectiveUid });
    if (!token) {
      notifyErr('Conecte sua conta Google antes de abrir o Google Picker.');
      return;
    }
    setBusyActionId('picker');
    try {
      const picked = await openGoogleDrivePicker(token, { mode: 'ANY' });
      if (!picked) return;
      if (picked.kind === 'FOLDER' || picked.mimeType === 'application/vnd.google-apps.folder') {
        const nowIso = new Date().toISOString();
        upsertSalaryDriveFolder(
          {
            id: `folder-${picked.id}`,
            ownerUid: effectiveUid,
            folderId: picked.id,
            folderUrl: picked.url || `https://drive.google.com/drive/folders/${picked.id}`,
            label: picked.name || `Pasta (${picked.id.slice(0, 6)}...)`,
            isDefault: false,
            readOnly: true,
            lastStatus: 'UNVERIFIED',
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          effectiveUid
        );
        setFolders(loadSalaryDriveFolders(effectiveUid));
        setDriveBinding(
          saveUserDriveBinding(
            {
              folderId: picked.id,
              folderLabel: picked.name,
              googleAccountEmail: authSnapshot.googleEmail,
            },
            effectiveUid
          )
        );
        await handleBrowseFolder(picked.id, picked.name, true);
        return;
      }

      await handleOpenPreview({
        spreadsheetId: picked.id,
        sourceKindHint:
          picked.kind === 'EXCEL'
            ? 'EXCEL'
            : picked.kind === 'CSV'
              ? 'CSV'
              : 'GOOGLE_SHEET',
      });
    } catch (err) {
      notifyErr(
        err instanceof Error ? err.message : 'Não foi possível abrir o Google Picker.'
      );
    } finally {
      setBusyActionId(null);
    }
  };

  // Pick a Drive Folder explicitly via Google Picker (solves shared/scoped folder 404s)
  const handlePickFolderFromDrive = async () => {
    const token = getWorkspaceAccessToken({ ownerUid: effectiveUid });
    if (!token) {
      notifyErr('Conecte sua conta Google antes de selecionar a pasta no Picker.');
      return;
    }
    setBusyActionId('folder-picker');
    setFolderError(null);
    try {
      const picked = await openGoogleDriveFolderPicker(token);
      if (!picked) return;
      const nowIso = new Date().toISOString();
      upsertSalaryDriveFolder(
        {
          id: `folder-${picked.id}`,
          ownerUid: effectiveUid,
          folderId: picked.id,
          folderUrl: picked.url || `https://drive.google.com/drive/folders/${picked.id}`,
          label: picked.name || `Pasta (${picked.id.slice(0, 6)}...)`,
          isDefault: false,
          readOnly: true,
          lastStatus: 'UNVERIFIED',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        effectiveUid
      );
      setFolders(loadSalaryDriveFolders(effectiveUid));
      setDriveBinding(
        saveUserDriveBinding(
          {
            folderId: picked.id,
            folderLabel: picked.name,
            googleAccountEmail: authSnapshot.googleEmail,
          },
          effectiveUid
        )
      );
      await handleBrowseFolder(picked.id, picked.name, true);
    } catch (err) {
      setFolderError(
        err instanceof Error
          ? err.message
          : 'Não foi possível selecionar a pasta pelo Google Picker.'
      );
    } finally {
      setBusyActionId(null);
    }
  };

  // List accessible spreadsheets directly from user's Drive (My Drive + Shared with me + Shared Drives)
  const handleListMySpreadsheets = async () => {
    const token = getWorkspaceAccessToken({ ownerUid: effectiveUid });
    if (!token) {
      notifyErr('Conecte sua conta Google para listar suas planilhas do Drive.');
      return;
    }
    setLoadingMyFiles(true);
    setStatusError(null);
    try {
      const found = await listDriveSpreadsheetFiles(token, '', 'ALL');
      setMyDriveFiles(found);
      if (found.length === 0) {
        notifyOk(
          'Nenhuma planilha encontrada automaticamente para este escopo. Use "Selecionar pelo Google Picker" para liberar planilhas ou pastas específicas.'
        );
      } else {
        notifyOk(`${found.length} planilha(s) localizada(s) na conta Google conectada.`);
      }
    } catch (err) {
      notifyErr(
        err instanceof Error ? err.message : 'Erro ao listar planilhas da conta conectada.'
      );
    } finally {
      setLoadingMyFiles(false);
    }
  };

  // Add spreadsheet by link or ID
  const handleOpenByManualUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = extractDriveFileId(manualUrlInput);
    if (!id) {
      notifyErr('Link ou ID do Google Sheets / Drive inválido.');
      return;
    }
    await handleOpenPreview({ spreadsheetId: id });
  };

  // Browse Drive Folder (strictly read-only; never deletes links/history on failure)
  const handleBrowseFolder = async (folderId: string, folderLabel?: string, resetCrumb = false) => {
    const token = getWorkspaceAccessToken({ ownerUid: effectiveUid });
    if (!token) {
      notifyErr('Conecte sua conta Google para listar os arquivos da pasta.');
      return;
    }

    setLoadingFolder(true);
    setFolderError(null);
    setSelectedFolderId(folderId);

    try {
      const prevSnap = loadDriveFolderSnapshot(folderId, effectiveUid);
      const listing = await listDriveFolderChildren(token, folderId, {
        previousSnapshot: prevSnap,
        linkedFileIds: links
          .filter((l) => l.folderId === folderId)
          .map((l) => l.spreadsheetId),
        folderNameHint: folderLabel,
        googleEmail: authSnapshot.googleEmail,
        hasDriveReadonly: authSnapshot.hasDriveReadonly,
      });

      setFolderListing(listing);
      saveDriveFolderSnapshot(folderId, toFolderSnapshot(listing), effectiveUid);
      setDriveBinding(
        saveUserDriveBinding(
          {
            folderId: listing.folderId,
            folderLabel: listing.folderName,
            googleAccountEmail: authSnapshot.googleEmail,
            lastSuccessfulSync: listing.checkedAt,
          },
          effectiveUid
        )
      );

      if (resetCrumb) {
        setFolderBreadcrumb([{ id: listing.folderId, name: listing.folderName }]);
      } else {
        setFolderBreadcrumb((prev) => {
          const existsIdx = prev.findIndex((c) => c.id === listing.folderId);
          if (existsIdx >= 0) return prev.slice(0, existsIdx + 1);
          return [...prev, { id: listing.folderId, name: listing.folderName }];
        });
      }

      const folderRecord = folders.find((f) => f.folderId === folderId);
      if (folderRecord) {
        upsertSalaryDriveFolder(
          {
            ...folderRecord,
            label: folderRecord.isDefault ? folderRecord.label : listing.folderName,
            lastCheckedAt: listing.checkedAt,
            lastFileCount: listing.files.length,
            lastStatus: 'ACCESSIBLE',
            lastError: undefined,
          },
          effectiveUid
        );
        setFolders(loadSalaryDriveFolders(effectiveUid));
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Não foi possível listar a pasta no Drive.';
      const accessStatus: SalarySheetAccessStatus =
        err instanceof DriveAccessError ? err.accessStatus : 'ERROR';
      setFolderError(msg);
      setFolderListing(null);

      // Preserva vínculos e histórico existentes; apenas atualiza o diagnóstico da pasta
      const folderRecord = folders.find((f) => f.folderId === folderId);
      if (folderRecord) {
        upsertSalaryDriveFolder(
          {
            ...folderRecord,
            lastCheckedAt: new Date().toISOString(),
            lastStatus: accessStatus,
            lastError: msg,
          },
          effectiveUid
        );
        setFolders(loadSalaryDriveFolders(effectiveUid));
      }
    } finally {
      setLoadingFolder(false);
    }
  };

  const handleAddFolder = (e: React.FormEvent) => {
    e.preventDefault();
    const id = extractDriveFolderId(newFolderUrlInput);
    if (!id) {
      notifyErr('Informe uma URL ou ID válido de pasta do Google Drive.');
      return;
    }
    const nowIso = new Date().toISOString();
    upsertSalaryDriveFolder(
      {
        id: `folder-${id}`,
        ownerUid: effectiveUid,
        folderId: id,
        folderUrl: `https://drive.google.com/drive/folders/${id}`,
        label: newFolderLabelInput.trim() || `Pasta Drive (${id.slice(0, 6)}...)`,
        isDefault: false,
        readOnly: true,
        lastStatus: 'UNVERIFIED',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      effectiveUid
    );
    setFolders(loadSalaryDriveFolders(effectiveUid));
    setSelectedFolderId(id);
    setDriveBinding(
      saveUserDriveBinding(
        {
          folderId: id,
          folderLabel: newFolderLabelInput.trim() || `Pasta Drive (${id.slice(0, 6)}...)`,
          googleAccountEmail: authSnapshot.googleEmail,
        },
        effectiveUid
      )
    );
    setNewFolderUrlInput('');
    setNewFolderLabelInput('');
    setNewFolderModalOpen(false);
    notifyOk('Pasta cadastrada para descoberta somente leitura.');
  };

  // Verify status of the 4 initial suggested spreadsheets without altering any user data
  const handleVerifySuggestion = async (spreadsheetId: string) => {
    const token = getWorkspaceAccessToken({ ownerUid: effectiveUid });
    if (!token) {
      notifyErr('Conecte sua conta Google para verificar o acesso real às planilhas sugeridas.');
      return;
    }
    setBusyActionId(`verify-${spreadsheetId}`);
    try {
      const res = await verifyDriveFileAccessibility(token, spreadsheetId);
      if (res.accessible) {
        setDriveBinding(
          recordSpreadsheetIdInBinding(spreadsheetId, effectiveUid, {
            googleAccountEmail: authSnapshot.googleEmail,
          })
        );
      }
      setSuggestionStatuses((prev) => ({
        ...prev,
        [spreadsheetId]: {
          status: res.accessStatus,
          title: res.title,
          message: res.errorMessage,
        },
      }));
    } finally {
      setBusyActionId(null);
    }
  };

  // Save link & column mapping configuration
  const handleSaveLinkConfiguration = (): SalarySheetLink | null => {
    if (!previewData || !draftMapping) return null;

    const existing = links.find((l) => l.spreadsheetId === previewData.spreadsheetId);
    const nowIso = new Date().toISOString();
    const isInitial = INITIAL_SALARY_DRIVE_SUGGESTIONS.some(
      (s) => s.spreadsheetId === previewData.spreadsheetId
    );

    const savedLink: SalarySheetLink = {
      id: existing?.id || generateEntityId('salink'),
      ownerUid: effectiveUid,
      spreadsheetId: previewData.spreadsheetId,
      title: previewData.title,
      spreadsheetUrl: previewData.spreadsheetUrl,
      sourceKind: previewData.sourceKind,
      folderId:
        folderListing?.files.some((f) => f.id === previewData.spreadsheetId)
          ? folderListing.folderId
          : existing?.folderId,
      sheetId: previewData.activeTab?.sheetId,
      sheetName: previewTabName || draftMapping.sheetName,
      rangeA1: previewRangeInput.trim() || draftMapping.rangeA1,
      mapping: {
        ...draftMapping,
        sheetName: previewTabName || draftMapping.sheetName,
        rangeA1: previewRangeInput.trim() || draftMapping.rangeA1,
      },
      syncEnabled: existing?.syncEnabled ?? true,
      isInitialSuggestion: isInitial,
      accessStatus: previewData.accessStatus,
      lastCheckedAt: nowIso,
      lastSyncedAt: existing?.lastSyncedAt,
      lastModifiedTime: previewData.modifiedTime,
      lastSignature: liveParsedPreview?.signature,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    upsertSalarySheetLink(savedLink, effectiveUid);
    reloadStoredState();
    notifyOk(`Configuração salva para "${savedLink.title}" (${savedLink.sheetName}).`);
    return savedLink;
  };

  // Save configuration + immediately run comparison diff so user can review & approve
  const handleSaveAndCompareNow = async () => {
    const saved = handleSaveLinkConfiguration();
    if (!saved) return;
    const token = getWorkspaceAccessToken({ ownerUid: effectiveUid });
    if (!token) {
      notifyErr('Sessão expirada. Conecte novamente para comparar os dados.');
      return;
    }

    setBusyActionId(`sync-${saved.id}`);
    try {
      const outcome = await checkLinkedSpreadsheetForUpdates({
        token,
        link: saved,
        uid: effectiveUid,
        currentDataset: dataset,
      });
      reloadStoredState();
      if (!outcome.ok) {
        notifyErr(outcome.errorMessage || 'Erro ao comparar planilha.');
        return;
      }
      if (outcome.hasChanges && outcome.pendingBatch) {
        setActiveReviewLinkId(saved.id);
        const initDecisions: Record<string, DiffDecisionAction> = {};
        outcome.pendingBatch.items.forEach((it) => {
          initDecisions[it.id] = it.changeType === 'CONFLICT' || it.changeType === 'REMOVED' ? 'DEFER' : 'APPROVE';
        });
        setDecisionMap(initDecisions);
        setPreviewData(null);
        setDraftMapping(null);
        setConfigTargetId(null);
        notifyOk(
          `Foram identificadas ${outcome.pendingBatch.items.length} alteração(ões) pendente(s) em "${saved.title}".`
        );
      } else {
        setPreviewData(null);
        setDraftMapping(null);
        setConfigTargetId(null);
        notifyOk(`"${saved.title}" já está sincronizada com Salários e Rendas.`);
      }
    } finally {
      setBusyActionId(null);
    }
  };

  const handleCheckSingleLink = async (link: SalarySheetLink) => {
    const token = getWorkspaceAccessToken({ ownerUid: effectiveUid });
    if (!token) {
      notifyErr('Conecte sua conta Google para verificar esta planilha.');
      return;
    }
    setBusyActionId(`sync-${link.id}`);
    try {
      const outcome = await checkLinkedSpreadsheetForUpdates({
        token,
        link,
        uid: effectiveUid,
        currentDataset: dataset,
      });
      reloadStoredState();
      if (!outcome.ok) {
        notifyErr(outcome.errorMessage || 'Falha na verificação da planilha.');
        return;
      }
      setDriveBinding(
        recordSpreadsheetIdInBinding(link.spreadsheetId, effectiveUid, {
          googleAccountEmail: authSnapshot.googleEmail,
          lastSuccessfulSync: new Date().toISOString(),
          folderId: link.folderId,
        })
      );
      if (outcome.hasChanges && outcome.pendingBatch) {
        setActiveReviewLinkId(link.id);
        const defaults: Record<string, DiffDecisionAction> = {};
        outcome.pendingBatch.items.forEach((item) => {
          defaults[item.id] =
            item.changeType === 'CONFLICT' || item.changeType === 'REMOVED'
              ? 'DEFER'
              : 'APPROVE';
        });
        setDecisionMap(defaults);
        notifyOk(
          `Planilha "${link.title}": ${outcome.pendingBatch.items.length} alteração(ões) detectada(s).`
        );
      } else {
        notifyOk(`Planilha "${link.title}": nenhuma alteração pendente.`);
      }
    } finally {
      setBusyActionId(null);
    }
  };

  const activePendingBatch = activeReviewLinkId ? pendingMap[activeReviewLinkId] || null : null;
  const activeReviewLink = activeReviewLinkId
    ? links.find((l) => l.id === activeReviewLinkId) || null
    : null;

  const openReviewForLink = (linkId: string) => {
    const batch = pendingMap[linkId];
    if (!batch) return;
    const defaults: Record<string, DiffDecisionAction> = {};
    batch.items.forEach((item) => {
      defaults[item.id] =
        item.changeType === 'CONFLICT' || item.changeType === 'REMOVED'
          ? 'DEFER'
          : 'APPROVE';
    });
    setDecisionMap(defaults);
    setActiveReviewLinkId(linkId);
  };

  const handleApplyReviewedDecisions = (overrideMap?: Record<string, DiffDecisionAction>) => {
    if (!activePendingBatch || !activeReviewLink) return;
    const finalDecisions = overrideMap || decisionMap;
    const result = applySalarySheetSyncDecisions({
      uid: effectiveUid,
      executorLabel: currentUserEmail || authSnapshot.googleEmail || effectiveUid,
      link: activeReviewLink,
      pendingBatch: activePendingBatch,
      decisions: finalDecisions,
      currentDataset: dataset,
      onBackupBeforeApply: onBackupBeforeImport,
    });

    if (result.ok) {
      onUpdateDataset(() => result.nextDataset);
      setDriveBinding(
        recordSpreadsheetIdInBinding(activeReviewLink.spreadsheetId, effectiveUid, {
          googleAccountEmail: authSnapshot.googleEmail,
          lastSuccessfulSync: new Date().toISOString(),
          folderId: activeReviewLink.folderId,
        })
      );
      reloadStoredState();
      if (!result.remainingPendingBatch) {
        setActiveReviewLinkId(null);
      }
      if (result.historyEntry) {
        notifyOk(result.historyEntry.message);
      }
    } else {
      notifyErr(result.errorMessage || 'Erro ao aplicar sincronização.');
    }
  };

  const handleUndoHistoryEntry = (entryId: string, force = false) => {
    const res = undoSalarySheetSync({
      uid: effectiveUid,
      historyEntryId: entryId,
      currentDataset: dataset,
      force,
      onBackupBeforeUndo: onBackupBeforeImport,
    });

    if (!res.ok) {
      if (res.conflicts && res.conflicts.length > 0 && !force) {
        setUndoConflictModal({ entryId, conflicts: res.conflicts });
        return;
      }
      notifyErr(res.errorMessage || 'Não foi possível desfazer a sincronização.');
      return;
    }

    if (res.nextDataset) {
      onUpdateDataset(() => res.nextDataset!);
    }
    setUndoConflictModal(null);
    reloadStoredState();
    notifyOk('Sincronização desfeita com segurança e registrada na auditoria.');
  };

  const filteredHistory = useMemo(
    () =>
      historyFilterLinkId === 'ALL'
        ? history
        : history.filter((h) => h.linkId === historyFilterLinkId),
    [history, historyFilterLinkId]
  );

  const selectedFolder = folders.find((f) => f.folderId === selectedFolderId) || folders[0];

  return (
    <div className="space-y-6">
      {/* 1. Cabeçalho Google Auth & Conexão */}
      <div className="sf-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <Cloud size={18} className="text-blue-600 dark:text-blue-300" />
              <h3 className="font-display text-base sm:text-lg font-bold text-[#0F172A] dark:text-white">
                Planilhas Vinculadas (Google Drive & Sheets)
              </h3>
              {authSnapshot.hasToken ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-200">
                  <ShieldCheck size={12} /> Conectado
                  {authSnapshot.googleEmail ? ` · ${authSnapshot.googleEmail}` : ''}
                </span>
              ) : authSnapshot.status === 'EXPIRED' ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-200">
                  <Clock size={12} /> Sessão expirada — reconecte sem perder vínculos
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                  Desconectado
                </span>
              )}
            </div>
            <p className="text-xs text-[#64748B] dark:text-slate-300">
              Descubra, visualize, mapeie e compare alterações de planilhas do Google Drive antes de atualizar seus registros salariais.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleConnectGoogle()}
              disabled={connecting}
              className="min-h-10 px-4 py-2 rounded-xl bg-[#061E3E] dark:bg-blue-600 hover:opacity-90 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {connecting ? <Loader2 size={14} className="animate-spin" /> : <Cloud size={14} />}
              {authSnapshot.hasToken ? 'Trocar / Reconectar Google' : 'Conectar conta Google'}
            </button>

            <button
              type="button"
              onClick={handlePickFromDrive}
              disabled={!authSnapshot.hasToken || busyActionId === 'picker'}
              className="min-h-10 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FolderOpen size={14} />
              Selecionar pelo Google Picker
            </button>

            <button
              type="button"
              onClick={() => void handleListMySpreadsheets()}
              disabled={!authSnapshot.hasToken || loadingMyFiles}
              className="min-h-10 px-3.5 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-[#0F172A] dark:text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {loadingMyFiles ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <FileSpreadsheet size={14} className="text-emerald-600 dark:text-emerald-400" />
              )}
              Listar minhas planilhas
            </button>

            {links.length > 0 && (
              <button
                type="button"
                onClick={() => handleCheckAllLinks(false)}
                disabled={!authSnapshot.hasToken || busyActionId === 'check-all'}
                className="min-h-10 px-3.5 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-[#0F172A] dark:text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  size={14}
                  className={busyActionId === 'check-all' ? 'animate-spin' : ''}
                />
                Atualizar agora
              </button>
            )}
          </div>
        </div>

        {/* Status multiusuário e permissões efetivas */}
        {(authSnapshot.hasToken || driveBinding.lastSuccessfulSync || driveBinding.googleAccountEmail) && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#64748B] dark:text-slate-300 bg-[#F8FAFC] dark:bg-slate-900/60 px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700">
            <span>
              Conta Google:{' '}
              <strong className="text-[#0F172A] dark:text-white">
                {authSnapshot.googleEmail || driveBinding.googleAccountEmail || 'Não informada'}
              </strong>
            </span>
            <span>·</span>
            <span>
              Escopo Drive:{' '}
              <strong
                className={
                  authSnapshot.hasDriveReadonly
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-amber-700 dark:text-amber-300'
                }
              >
                {authSnapshot.hasToken
                  ? authSnapshot.hasDriveReadonly
                    ? 'Leitura de pastas e planilhas (drive.readonly)'
                    : 'Acesso restrito a arquivos escolhidos (drive.file)'
                  : 'Sessão encerrada (vínculos preservados)'}
              </strong>
            </span>
            {driveBinding.lastSuccessfulSync && (
              <>
                <span>·</span>
                <span>
                  Última sincronização confirmada:{' '}
                  <strong>
                    {new Date(driveBinding.lastSuccessfulSync).toLocaleString('pt-BR')}
                  </strong>
                </span>
              </>
            )}
          </div>
        )}

        {/* Planilhas listadas diretamente da conta Google conectada */}
        {myDriveFiles.length > 0 && (
          <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900/60 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#0F172A] dark:text-white">
                Planilhas encontradas no Drive desta conta ({myDriveFiles.length})
              </span>
              <button
                type="button"
                onClick={() => setMyDriveFiles([])}
                className="text-[11px] text-[#64748B] hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
              >
                Ocultar lista
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {myDriveFiles.map((file) => (
                <div
                  key={file.id}
                  className="p-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#0F172A] dark:text-white truncate">
                      {file.name}
                    </p>
                    <p className="text-[10px] text-[#64748B] dark:text-slate-400">
                      {file.kind} · ID: {file.id.slice(0, 12)}...
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void handleOpenPreview({
                        spreadsheetId: file.id,
                        sourceKindHint:
                          file.kind === 'EXCEL'
                            ? 'EXCEL'
                            : file.kind === 'CSV'
                              ? 'CSV'
                              : 'GOOGLE_SHEET',
                      })
                    }
                    className="min-h-8 px-2.5 py-1 rounded-lg bg-[#061E3E] dark:bg-blue-600 text-white text-[11px] font-bold cursor-pointer shrink-0"
                  >
                    Visualizar
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Adicionar planilha por Link */}
        <form onSubmit={handleOpenByManualUrl} className="flex flex-col sm:flex-row gap-2 pt-1">
          <div className="relative flex-1">
            <Link2
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B] dark:text-slate-400"
            />
            <input
              type="text"
              value={manualUrlInput}
              onChange={(e) => setManualUrlInput(e.target.value)}
              placeholder="Cole o link ou ID de uma planilha do Google Drive / Sheets..."
              className="w-full min-h-10 pl-9 pr-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 text-xs text-[#0F172A] dark:text-white"
            />
          </div>
          <button
            type="submit"
            disabled={!manualUrlInput.trim() || loadingPreview}
            className="min-h-10 px-4 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-[#0F172A] dark:text-white cursor-pointer disabled:opacity-50 shrink-0"
          >
            Visualizar planilha por link
          </button>
        </form>

        {statusError && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-200 flex items-start justify-between gap-2">
            <span className="flex items-start gap-2">
              <AlertTriangle size={15} className="shrink-0 mt-0.5" />
              <span>{statusError}</span>
            </span>
            <button
              type="button"
              onClick={() => setStatusError(null)}
              aria-label="Fechar erro"
              className="cursor-pointer opacity-75 hover:opacity-100"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {statusSuccess && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-start justify-between gap-2">
            <span className="flex items-start gap-2">
              <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
              <span>{statusSuccess}</span>
            </span>
            <button
              type="button"
              onClick={() => setStatusSuccess(null)}
              aria-label="Fechar mensagem"
              className="cursor-pointer opacity-75 hover:opacity-100"
            >
              <X size={14} />
            </button>
          </div>
        )}
      </div>

      {/* 2. Notificação global de alterações pendentes */}
      {totalPendingChanges > 0 && (
        <div className="sf-card p-4 sm:p-5 border-2 border-amber-400/70 dark:border-amber-500/70 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="text-sm font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
                <GitCompare size={16} className="text-amber-600 dark:text-amber-300" />
                Planilha atualizada: {totalPendingChanges} alteração(ões) aguardando aprovação
              </p>
              <p className="text-xs text-[#64748B] dark:text-slate-300">
                Nenhuma mudança foi aplicada ao financeiro ainda. Revise, aprove, ignore ou adie cada item.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(Object.values(pendingMap) as SalarySheetPendingBatch[]).map((batch) => (
                <button
                  key={batch.linkId}
                  type="button"
                  onClick={() => openReviewForLink(batch.linkId)}
                  className="min-h-9 px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
                >
                  Revisar {batch.spreadsheetTitle} ({batch.items.length})
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 3. Painel de revisão e aprovação do Diff 3-vias */}
      {activePendingBatch && activeReviewLink && (
        <div className="sf-card p-4 sm:p-5 space-y-4 border-2 border-blue-500/60">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h4 className="font-display text-sm sm:text-base font-bold text-[#0F172A] dark:text-white">
                Comparação detalhada — {activePendingBatch.spreadsheetTitle}
              </h4>
              <p className="text-xs text-[#64748B] dark:text-slate-300">
                Aba: <strong>{activePendingBatch.sheetName}</strong> · Intervalo:{' '}
                <strong>{activePendingBatch.rangeA1 || 'Aba inteira'}</strong> · Lida em{' '}
                {new Date(activePendingBatch.checkedAt).toLocaleString('pt-BR')} ·{' '}
                {activePendingBatch.items.length} alteração(ões)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const allApprove: Record<string, DiffDecisionAction> = {};
                  activePendingBatch.items.forEach((it) => {
                    allApprove[it.id] = it.changeType === 'REMOVED' ? 'DEFER' : 'APPROVE';
                  });
                  setDecisionMap(allApprove);
                  handleApplyReviewedDecisions(allApprove);
                }}
                className="min-h-9 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Check size={14} /> Aprovar todas
              </button>
              <button
                type="button"
                onClick={() => handleApplyReviewedDecisions()}
                className="min-h-9 px-3.5 py-1.5 rounded-xl bg-[#061E3E] dark:bg-blue-600 hover:opacity-90 text-white text-xs font-bold cursor-pointer"
              >
                Confirmar decisões selecionadas
              </button>
              <button
                type="button"
                onClick={() => setActiveReviewLinkId(null)}
                className="min-h-9 px-3 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 text-xs font-semibold text-[#0F172A] dark:text-white cursor-pointer"
              >
                Adiar / Fechar
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {activePendingBatch.items.map((item: SalarySheetDiffItem) => {
              const badge = CHANGE_BADGE_MAP[item.changeType];
              const currentDecision = decisionMap[item.id] || 'DEFER';
              return (
                <div
                  key={item.id}
                  className="p-3.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#080D35]/70 space-y-2"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${badge.className}`}>
                        {badge.label}
                      </span>
                      <span className="text-xs sm:text-sm font-bold text-[#0F172A] dark:text-white">
                        {item.sourceName}
                      </span>
                      <span className="text-xs font-semibold text-[#64748B] dark:text-slate-300">
                        {MONTHS_PT_SHORT[item.referenceMonth - 1]}/{item.referenceYear}
                      </span>
                      {item.isRetroactive && (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-purple-100 dark:bg-purple-950/70 text-purple-800 dark:text-purple-200">
                          Retroativo
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-3 text-xs tabular-nums flex-wrap">
                      <span className="text-[#64748B] dark:text-slate-300">
                        Anterior: <strong>{formatMoneySafe(item.previousAmount)}</strong>
                      </span>
                      <span className="text-[#0F172A] dark:text-white">
                        Novo: <strong>{formatMoneySafe(item.newAmount)}</strong>
                      </span>
                      {item.difference !== null && (
                        <span
                          className={`font-bold ${
                            item.difference >= 0
                              ? 'text-emerald-600 dark:text-emerald-300'
                              : 'text-amber-600 dark:text-amber-300'
                          }`}
                        >
                          {item.difference >= 0 ? '+' : ''}
                          {formatMoneySafe(item.difference)}
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="text-[11px] text-[#64748B] dark:text-slate-300">{item.reason}</p>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        setDecisionMap((prev) => ({ ...prev, [item.id]: 'APPROVE' }))
                      }
                      className={`min-h-8 px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                        currentDecision === 'APPROVE'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-[#0F172A] dark:text-white'
                      }`}
                    >
                      {item.changeType === 'CONFLICT'
                        ? 'Usar valor da planilha'
                        : item.changeType === 'REMOVED'
                          ? 'Marcar como vazio'
                          : 'Aprovar'}
                    </button>

                    {item.changeType === 'CONFLICT' && (
                      <button
                        type="button"
                        onClick={() =>
                          setDecisionMap((prev) => ({ ...prev, [item.id]: 'KEEP_APP' }))
                        }
                        className={`min-h-8 px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                          currentDecision === 'KEEP_APP'
                            ? 'bg-blue-600 text-white'
                            : 'bg-white dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-[#0F172A] dark:text-white'
                        }`}
                      >
                        Manter valor do app
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        setDecisionMap((prev) => ({ ...prev, [item.id]: 'IGNORE' }))
                      }
                      className={`min-h-8 px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                        currentDecision === 'IGNORE'
                          ? 'bg-slate-700 text-white'
                          : 'bg-white dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-[#64748B] dark:text-slate-300'
                      }`}
                    >
                      Ignorar
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setDecisionMap((prev) => ({ ...prev, [item.id]: 'DEFER' }))
                      }
                      className={`min-h-8 px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                        currentDecision === 'DEFER'
                          ? 'bg-amber-600 text-white'
                          : 'bg-white dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-[#64748B] dark:text-slate-300'
                      }`}
                    >
                      Adiar decisão
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 4. Prévia & Mapeamento Interativo quando uma planilha está aberta */}
      {loadingPreview && (
        <div className="sf-card p-6 flex items-center justify-center gap-2 text-xs font-semibold text-[#64748B] dark:text-slate-300">
          <Loader2 size={16} className="animate-spin" />
          Consultando metadados, abas e intervalo no Google Drive / Sheets...
        </div>
      )}

      {!loadingPreview && previewData?.ok && liveParsedPreview && draftMapping && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-blue-600 dark:text-blue-300">
              Configuração e prévia inteligente — {previewData.title}
            </span>
            <button
              type="button"
              onClick={() => {
                setPreviewData(null);
                setDraftMapping(null);
                setConfigTargetId(null);
              }}
              className="text-xs font-semibold text-[#64748B] dark:text-slate-300 hover:text-red-500 cursor-pointer flex items-center gap-1"
            >
              <X size={14} /> Fechar configuração
            </button>
          </div>

          <SalarySheetPreview
            title={previewData.title}
            spreadsheetUrl={previewData.spreadsheetUrl}
            tabs={previewData.tabs}
            selectedTabName={previewTabName}
            rangeInput={previewRangeInput}
            rawRows={previewData.activeTab?.rawRows || []}
            parsed={liveParsedPreview}
            mapping={draftMapping}
            loading={loadingPreview}
            onChangeTab={(nextTab) => {
              if (configTargetId) {
                const existing = links.find((l) => l.spreadsheetId === configTargetId);
                void handleOpenPreview({
                  spreadsheetId: configTargetId,
                  sourceKindHint: previewData.sourceKind,
                  preferredTabName: nextTab,
                  preferredRangeA1: '',
                  existingLink: existing,
                });
              }
            }}
            onChangeRangeInput={setPreviewRangeInput}
            onApplyRangeReload={() => {
              if (configTargetId) {
                const existing = links.find((l) => l.spreadsheetId === configTargetId);
                void handleOpenPreview({
                  spreadsheetId: configTargetId,
                  sourceKindHint: previewData.sourceKind,
                  preferredTabName: previewTabName,
                  preferredRangeA1: previewRangeInput,
                  existingLink: existing,
                });
              }
            }}
            onUpdateMapping={(updater) =>
              setDraftMapping((prev) => (prev ? updater(prev) : prev))
            }
          />

          <SalaryColumnMapping
            headerCells={
              previewData.activeTab?.rawRows[draftMapping.headerRowIndex] || []
            }
            colCount={liveParsedPreview.colCount}
            rowCount={liveParsedPreview.rowCount}
            mapping={draftMapping}
            parsed={liveParsedPreview}
            saving={Boolean(busyActionId)}
            onChangeMapping={(updater) =>
              setDraftMapping((prev) => (prev ? updater(prev) : prev))
            }
            onSaveConfig={() => {
              handleSaveLinkConfiguration();
            }}
            onCheckAndCompareNow={() => {
              void handleSaveAndCompareNow();
            }}
          />
        </div>
      )}

      {/* 5. Planilhas Já Vinculadas */}
      <div className="sf-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="font-display text-sm sm:text-base font-bold text-[#0F172A] dark:text-white">
              Planilhas vinculadas ao seu perfil ({links.length})
            </h4>
            <p className="text-xs text-[#64748B] dark:text-slate-300">
              Cada vínculo mantém configuração de aba, intervalo, mapeamento e histórico independentes.
            </p>
          </div>
        </div>

        {links.length === 0 ? (
          <div className="p-5 rounded-xl border border-dashed border-[#CBD5E1] dark:border-slate-700 text-center space-y-1">
            <p className="text-xs font-semibold text-[#0F172A] dark:text-white">
              Nenhuma planilha configurada ainda.
            </p>
            <p className="text-[11px] text-[#64748B] dark:text-slate-400">
              Use o Google Picker, abra uma das sugestões iniciais abaixo ou navegue pela pasta do Drive.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {links.map((link) => {
              const pendingForLink = pendingMap[link.id];
              const isBusy = busyActionId === `sync-${link.id}`;
              return (
                <div
                  key={link.id}
                  className="p-4 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#080D35]/60 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <FileSpreadsheet
                          size={15}
                          className="text-emerald-600 dark:text-emerald-400 shrink-0"
                        />
                        <h5 className="text-sm font-bold text-[#0F172A] dark:text-white truncate">
                          {link.title}
                        </h5>
                        {renderAccessStatusBadge(link.accessStatus)}
                      </div>
                      <p className="text-[11px] text-[#64748B] dark:text-slate-300 mt-1">
                        Aba: <strong>{link.sheetName}</strong> · Intervalo:{' '}
                        <strong>{link.rangeA1 || 'Aba inteira'}</strong> · Formato:{' '}
                        {link.mapping.format === 'horizontal' ? 'Horizontal' : 'Vertical'}
                      </p>
                      <p className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">
                        Última verificação:{' '}
                        {link.lastCheckedAt
                          ? new Date(link.lastCheckedAt).toLocaleString('pt-BR')
                          : 'Nunca'}{' '}
                        · Última sincronização:{' '}
                        {link.lastSyncedAt
                          ? new Date(link.lastSyncedAt).toLocaleString('pt-BR')
                          : 'Pendente'}
                      </p>
                    </div>

                    {pendingForLink && pendingForLink.items.length > 0 && (
                      <button
                        type="button"
                        onClick={() => openReviewForLink(link.id)}
                        className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-[11px] font-bold cursor-pointer shrink-0"
                      >
                        {pendingForLink.items.length} pendente(s)
                      </button>
                    )}
                  </div>

                  {link.lastError && (
                    <p className="text-[11px] text-red-600 dark:text-red-300">{link.lastError}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleCheckSingleLink(link)}
                      disabled={isBusy || !authSnapshot.hasToken}
                      className="min-h-8 px-3 py-1 rounded-lg bg-[#061E3E] dark:bg-blue-600 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw size={12} className={isBusy ? 'animate-spin' : ''} />
                      Atualizar agora
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        void handleOpenPreview({
                          spreadsheetId: link.spreadsheetId,
                          sourceKindHint: link.sourceKind,
                          preferredTabName: link.sheetName,
                          preferredRangeA1: link.rangeA1,
                          existingLink: link,
                        })
                      }
                      disabled={!authSnapshot.hasToken}
                      className="min-h-8 px-3 py-1 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-bold text-[#0F172A] dark:text-white flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Eye size={12} /> Configurar / Prévia
                    </button>

                    <button
                      type="button"
                      onClick={() => setHistoryFilterLinkId(link.id)}
                      className="min-h-8 px-3 py-1 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-[#64748B] dark:text-slate-300 flex items-center gap-1 cursor-pointer"
                    >
                      <History size={12} /> Histórico
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        upsertSalarySheetLink(
                          { ...link, syncEnabled: !link.syncEnabled },
                          effectiveUid
                        );
                        reloadStoredState();
                      }}
                      className="min-h-8 px-2.5 py-1 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-[#64748B] dark:text-slate-300 cursor-pointer"
                    >
                      {link.syncEnabled ? 'Auto ao abrir: ON' : 'Auto ao abrir: OFF'}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        removeSalarySheetLink(link.id, effectiveUid);
                        reloadStoredState();
                        notifyOk(`Vínculo "${link.title}" removido (seus salários importados foram preservados).`);
                      }}
                      className="min-h-8 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-red-600 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer flex items-center gap-1 ml-auto"
                    >
                      <Trash2 size={12} /> Desvincular
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 6. Pasta Principal do Google Drive (Descoberta Somente Leitura) */}
      <div className="sf-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="font-display text-sm sm:text-base font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
              <FolderOpen size={17} className="text-blue-600 dark:text-blue-300" />
              Pasta do Google Drive (Somente leitura · Descoberta)
            </h4>
            <p className="text-xs text-[#64748B] dark:text-slate-300">
              Lista subpastas e planilhas (Google Sheets, Excel, CSV). Nunca importa automaticamente nem altera arquivos originais.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handlePickFolderFromDrive()}
              disabled={!authSnapshot.hasToken || busyActionId === 'folder-picker'}
              className="min-h-9 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FolderOpen size={13} /> Selecionar pasta pelo Google Picker
            </button>
            <button
              type="button"
              onClick={() => setNewFolderModalOpen(true)}
              className="min-h-9 px-3 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-[#0F172A] dark:text-white flex items-center gap-1 cursor-pointer"
            >
              <Plus size={13} /> Colar ID/Link da pasta
            </button>
            <button
              type="button"
              onClick={() =>
                handleConnectGoogle({ includeDriveReadonly: true })
              }
              disabled={connecting}
              className="min-h-9 px-3 py-1.5 rounded-xl border border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/60 text-xs font-bold text-blue-800 dark:text-blue-200 cursor-pointer"
            >
              Autorizar leitura da pasta no Drive
            </button>
          </div>
        </div>

        {/* Seletor de pastas cadastradas + Meu Drive (Raiz) */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleBrowseFolder('root', 'Meu Drive (Raiz)', true)}
            disabled={!authSnapshot.hasToken || loadingFolder}
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs cursor-pointer disabled:opacity-50 ${
              selectedFolderId === 'root'
                ? 'bg-[#061E3E] dark:bg-blue-600 text-white border-transparent font-bold'
                : 'bg-[#F8FAFC] dark:bg-slate-900 text-[#0F172A] dark:text-white border-[#E2E8F0] dark:border-slate-700 font-semibold'
            }`}
          >
            <Folder size={13} />
            <span>Meu Drive (Raiz)</span>
          </button>

          {folders.map((folder) => {
            const active = folder.folderId === selectedFolderId;
            return (
              <div
                key={folder.id}
                data-folder-id={folder.folderId}
                className={`flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs ${
                  active
                    ? 'bg-[#061E3E] dark:bg-blue-600 text-white border-transparent font-bold'
                    : 'bg-[#F8FAFC] dark:bg-slate-900 text-[#0F172A] dark:text-white border-[#E2E8F0] dark:border-slate-700'
                }`}
              >
                <button
                  type="button"
                  onClick={() =>
                    void handleBrowseFolder(folder.folderId, folder.label, true)
                  }
                  className="cursor-pointer flex items-center gap-1.5"
                >
                  <Folder size={13} />
                  <span>{folder.label}</span>
                </button>
                {!folder.isDefault && (
                  <button
                    type="button"
                    onClick={() => {
                      removeSalaryDriveFolder(folder.folderId, effectiveUid);
                      setFolders(loadSalaryDriveFolders(effectiveUid));
                    }}
                    aria-label="Remover pasta"
                    className="ml-1 opacity-75 hover:opacity-100 cursor-pointer"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => {
              const targetId = selectedFolderId || selectedFolder?.folderId || 'root';
              const targetLabel =
                targetId === 'root' ? 'Meu Drive (Raiz)' : selectedFolder?.label;
              void handleBrowseFolder(targetId, targetLabel, true);
            }}
            disabled={loadingFolder || !authSnapshot.hasToken}
            className="min-h-9 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {loadingFolder ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <RefreshCw size={13} />
            )}
            Listar arquivos acessíveis
          </button>
        </div>

        {selectedFolderId === 'root' ? (
          <div className="text-[11px] text-[#64748B] dark:text-slate-400 flex flex-wrap items-center gap-3">
            <span>
              Origem ativa: <strong>Meu Drive (Raiz da conta conectada)</strong>
            </span>
            <a
              href="https://drive.google.com/drive/my-drive"
              target="_blank"
              rel="noopener noreferrer"
              className="text-blue-600 dark:text-blue-300 hover:underline inline-flex items-center gap-1"
            >
              Abrir Meu Drive <ExternalLink size={11} />
            </a>
          </div>
        ) : selectedFolder ? (
          <div className="text-[11px] text-[#64748B] dark:text-slate-400 flex flex-wrap items-center gap-3">
            <span>
              ID: <code className="font-mono">{selectedFolder.folderId}</code>
            </span>
            <a
              href={selectedFolder.folderUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-blue-600 dark:text-blue-300 hover:underline inline-flex items-center gap-1"
            >
              Abrir pasta no Drive <ExternalLink size={11} />
            </a>
          </div>
        ) : null}

        {folderError && (
          <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 space-y-2.5">
            <p className="font-bold flex items-center gap-1.5">
              <ShieldAlert size={14} /> Permissão ou acesso limitado na pasta (seus vínculos foram preservados)
            </p>
            <p>{folderError}</p>
            <p className="text-[11px]">
              Se esta pasta pertence a outro e-mail ou não foi compartilhada com a conta atual (<code>{authSnapshot.googleEmail || 'desconectada'}</code>), abra <strong>Meu Drive (Raiz)</strong>, selecione uma pasta/planilha pelo <strong>Google Picker</strong> ou liste suas planilhas abaixo.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => void handleBrowseFolder('root', 'Meu Drive (Raiz)', true)}
                disabled={!authSnapshot.hasToken}
                className="min-h-8 px-3 py-1 rounded-lg bg-[#061E3E] dark:bg-blue-600 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
              >
                Abrir Meu Drive (Raiz)
              </button>
              <button
                type="button"
                onClick={() => void handlePickFolderFromDrive()}
                disabled={!authSnapshot.hasToken}
                className="min-h-8 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
              >
                Selecionar outra pasta (Picker)
              </button>
              <button
                type="button"
                onClick={() => void handleListMySpreadsheets()}
                disabled={!authSnapshot.hasToken}
                className="min-h-8 px-3 py-1 rounded-lg border border-amber-400 dark:border-amber-600 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
              >
                Listar minhas planilhas no Drive
              </button>
              <button
                type="button"
                onClick={() => void handleConnectGoogle({ includeDriveReadonly: true })}
                disabled={connecting}
                className="min-h-8 px-3 py-1 rounded-lg border border-amber-400 dark:border-amber-600 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white text-[11px] font-bold cursor-pointer"
              >
                Trocar / Reconectar Google
              </button>
            </div>
          </div>
        )}

        {folderListing && (
          <div className="space-y-3">
            {/* Breadcrumb */}
            {folderBreadcrumb.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {folderBreadcrumb.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const prevFolder = folderBreadcrumb[folderBreadcrumb.length - 2];
                      void handleBrowseFolder(prevFolder.id, prevFolder.name);
                    }}
                    className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[#0F172A] dark:text-white font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <ArrowLeft size={12} /> Voltar
                  </button>
                )}
                {folderBreadcrumb.map((crumb, idx) => (
                  <button
                    key={crumb.id}
                    type="button"
                    onClick={() => void handleBrowseFolder(crumb.id, crumb.name)}
                    className={`cursor-pointer ${
                      idx === folderBreadcrumb.length - 1
                        ? 'font-bold text-[#0F172A] dark:text-white'
                        : 'text-blue-600 dark:text-blue-300 hover:underline'
                    }`}
                  >
                    {crumb.name}
                    {idx < folderBreadcrumb.length - 1 ? ' / ' : ''}
                  </button>
                ))}
                <span className="text-[11px] text-[#64748B] dark:text-slate-400 ml-auto">
                  {folderListing.pageCount} pág. · {folderListing.files.length} planilha(s) ·{' '}
                  {folderListing.subfolders.length} subpasta(s)
                </span>
              </div>
            )}

            {folderListing.partialPermissionWarning && (
              <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200">
                {folderListing.partialPermissionWarning}
              </div>
            )}

            {folderListing.removedLinkedIds.length > 0 && (
              <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-[11px] text-red-700 dark:text-red-200">
                {folderListing.removedLinkedIds.length} arquivo(s) vinculado(s) não aparecem mais nesta pasta ou perderam acesso. Seus dados importados no aplicativo permanecem intactos.
              </div>
            )}

            {/* Subpastas */}
            {folderListing.subfolders.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {folderListing.subfolders.map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => void handleBrowseFolder(sub.id, sub.name)}
                    className="min-h-9 px-3 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-xs font-semibold text-[#0F172A] dark:text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    <Folder size={13} className="text-amber-500" />
                    <span>{sub.name}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Arquivos acessíveis */}
            {folderListing.files.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {folderListing.files.map((file: DriveFolderChildItem) => {
                  const alreadyLinked = links.some((l) => l.spreadsheetId === file.id);
                  return (
                    <div
                      key={file.id}
                      className="p-3 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#080D35]/60 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-bold text-[#0F172A] dark:text-white truncate">
                            {file.name}
                          </span>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-200">
                            {file.kind}
                          </span>
                          {file.changeFlag === 'NEW' && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200">
                              Novo
                            </span>
                          )}
                          {file.changeFlag === 'MODIFIED' && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-200">
                              Modificado
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">
                          Modificado:{' '}
                          {file.modifiedTime
                            ? new Date(file.modifiedTime).toLocaleDateString('pt-BR')
                            : '—'}{' '}
                          · ID: {file.id.slice(0, 12)}...
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          void handleOpenPreview({
                            spreadsheetId: file.id,
                            sourceKindHint:
                              file.kind === 'EXCEL'
                                ? 'EXCEL'
                                : file.kind === 'CSV'
                                  ? 'CSV'
                                  : 'GOOGLE_SHEET',
                            existingLink: links.find((l) => l.spreadsheetId === file.id),
                          })
                        }
                        className="min-h-8 px-3 py-1 rounded-lg bg-[#061E3E] dark:bg-blue-600 text-white text-[11px] font-bold cursor-pointer shrink-0"
                      >
                        {alreadyLinked ? 'Abrir vínculo' : 'Visualizar e mapear'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 7. Sugestões Iniciais Configuráveis (4 Planilhas) */}
      <div className="sf-card p-4 sm:p-5 space-y-3">
        <div>
          <h4 className="font-display text-sm sm:text-base font-bold text-[#0F172A] dark:text-white">
            Fontes iniciais sugeridas do Google Drive (4 planilhas)
          </h4>
          <p className="text-xs text-[#64748B] dark:text-slate-300">
            Cadastradas como sugestões configuráveis. Nenhuma leitura ou importação é presumida sem autorização da conta Google.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {INITIAL_SALARY_DRIVE_SUGGESTIONS.map((s) => {
            const st = suggestionStatuses[s.spreadsheetId];
            const linked = links.find((l) => l.spreadsheetId === s.spreadsheetId);
            const verifying = busyActionId === `verify-${s.spreadsheetId}`;

            return (
              <div
                key={s.spreadsheetId}
                className="p-3.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#080D35]/60 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#0F172A] dark:text-white truncate">
                      {st?.title || linked?.title || s.label}
                    </p>
                    <p className="text-[11px] font-mono text-[#64748B] dark:text-slate-400 truncate">
                      ID: {s.spreadsheetId}
                    </p>
                  </div>
                  {renderAccessStatusBadge(st?.status || linked?.accessStatus || 'UNVERIFIED')}
                </div>

                {st?.message && (
                  <p className="text-[11px] text-red-600 dark:text-red-300">{st.message}</p>
                )}

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleVerifySuggestion(s.spreadsheetId)}
                    disabled={!authSnapshot.hasToken || verifying}
                    className="min-h-8 px-2.5 py-1 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-[#0F172A] dark:text-white cursor-pointer disabled:opacity-50 flex items-center gap-1"
                  >
                    {verifying ? <Loader2 size={11} className="animate-spin" /> : null}
                    Verificar acesso
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void handleOpenPreview({
                        spreadsheetId: s.spreadsheetId,
                        existingLink: linked,
                        isInitialSuggestion: true,
                      })
                    }
                    disabled={!authSnapshot.hasToken}
                    className="min-h-8 px-3 py-1 rounded-lg bg-[#061E3E] dark:bg-blue-600 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                  >
                    {linked ? 'Configurar vínculo' : 'Abrir prévia'}
                  </button>

                  <a
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-8 px-2 py-1 text-[11px] font-semibold text-blue-600 dark:text-blue-300 hover:underline inline-flex items-center gap-1 ml-auto"
                  >
                    Link Drive <ExternalLink size={11} />
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 8. Histórico de Sincronizações & Desfazer */}
      <div className="sf-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 className="font-display text-sm sm:text-base font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
              <History size={16} className="text-blue-600 dark:text-blue-300" />
              Histórico de Auditoria e Reversão ({filteredHistory.length})
            </h4>
            <p className="text-xs text-[#64748B] dark:text-slate-300">
              Registro completo de aba, intervalo, valores anteriores/novos e botão de desfazer com verificação de conflitos.
            </p>
          </div>

          <select
            aria-label="Filtrar histórico por planilha"
            value={historyFilterLinkId}
            onChange={(e) => setHistoryFilterLinkId(e.target.value)}
            className="min-h-9 px-3 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 text-xs font-semibold text-[#0F172A] dark:text-white"
          >
            <option value="ALL">Todas as planilhas</option>
            {links.map((l) => (
              <option key={l.id} value={l.id}>
                {l.title}
              </option>
            ))}
          </select>
        </div>

        {filteredHistory.length === 0 ? (
          <p className="text-xs text-[#64748B] dark:text-slate-400">
            Nenhuma operação de sincronização registrada até o momento.
          </p>
        ) : (
          <div className="space-y-2.5">
            {filteredHistory.map((entry) => {
              const expanded = expandedHistoryId === entry.id;
              return (
                <div
                  key={entry.id}
                  className="p-3.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#080D35]/60 space-y-2"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs sm:text-sm font-bold text-[#0F172A] dark:text-white">
                          {entry.spreadsheetTitle}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            entry.status === 'UNDONE'
                              ? 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                              : entry.status === 'PARTIAL'
                                ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-200'
                                : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200'
                          }`}
                        >
                          {entry.status === 'UNDONE' ? 'Desfeita (preservada)' : entry.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#64748B] dark:text-slate-300 mt-0.5">
                        {new Date(entry.timestamp).toLocaleString('pt-BR')} · Aba: {entry.sheetName} · Intervalo: {entry.rangeA1 || 'Aba inteira'} · Usuário: {entry.executedByLabel || entry.executedByUid}
                      </p>
                      <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                        Lidos: {entry.rowsRead} · Novos: {entry.newCount} · Alterados: {entry.updatedCount} · Aprovados: {entry.approvedCount} · Ignorados: {entry.ignoredCount}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setExpandedHistoryId(expanded ? null : entry.id)}
                        className="min-h-8 px-2.5 py-1 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-[#0F172A] dark:text-white cursor-pointer"
                      >
                        {expanded ? 'Ocultar itens' : `Detalhes (${entry.items.length})`}
                      </button>

                      {entry.status !== 'UNDONE' && entry.approvedCount > 0 && (
                        <button
                          type="button"
                          onClick={() => handleUndoHistoryEntry(entry.id, false)}
                          className="min-h-8 px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Undo2 size={12} /> Desfazer
                        </button>
                      )}
                    </div>
                  </div>

                  {expanded && entry.items.length > 0 && (
                    <div className="pt-2 border-t border-[#E2E8F0] dark:border-slate-700 space-y-1">
                      {entry.items.map((it, idx) => (
                        <div
                          key={idx}
                          className="flex flex-wrap items-center justify-between text-[11px] text-[#64748B] dark:text-slate-300 py-1"
                        >
                          <span>
                            <strong>{it.sourceName}</strong> ({MONTHS_PT_SHORT[it.referenceMonth - 1]}/{it.referenceYear}) · {it.decision}
                          </span>
                          <span className="tabular-nums">
                            {formatMoneySafe(it.previousAmount)} → {formatMoneySafe(it.newAmount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* SHEET: ADICIONAR PASTA DO DRIVE */}
      <Sheet
        open={newFolderModalOpen}
        onClose={() => setNewFolderModalOpen(false)}
        title="Cadastrar pasta do Google Drive"
        subtitle="A pasta será listada em modo somente leitura para descobrir novas planilhas."
      >
        <form onSubmit={handleAddFolder} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              URL ou ID da pasta no Google Drive *
            </label>
            <input
              type="text"
              value={newFolderUrlInput}
              onChange={(e) => setNewFolderUrlInput(e.target.value)}
              placeholder="https://drive.google.com/drive/folders/..."
              className="w-full min-h-11 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-[#0F172A] dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Nome amigável (opcional)
            </label>
            <input
              type="text"
              value={newFolderLabelInput}
              onChange={(e) => setNewFolderLabelInput(e.target.value)}
              placeholder="Ex.: Holerites e Rendimentos 2026"
              className="w-full min-h-11 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-[#0F172A] dark:text-white"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setNewFolderModalOpen(false)}
              className="min-h-10 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="min-h-10 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
            >
              Salvar pasta
            </button>
          </div>
        </form>
      </Sheet>

      {/* SHEET: CONFIRMAÇÃO DE CONFLITO AO DESFAZER */}
      <Sheet
        open={Boolean(undoConflictModal)}
        onClose={() => setUndoConflictModal(null)}
        title="Edições posteriores detectadas"
        subtitle="Alguns registros alterados nesta sincronização foram editados depois dela."
      >
        {undoConflictModal && (
          <div className="space-y-4">
            <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-200">
              {undoConflictModal.conflicts.map((c) => (
                <li
                  key={c.recordId}
                  className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800"
                >
                  <strong>{c.sourceName}</strong> ({MONTHS_PT_SHORT[c.month - 1]}/{c.year}) — alterado em{' '}
                  {new Date(c.updatedAt).toLocaleString('pt-BR')}
                </li>
              ))}
            </ul>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setUndoConflictModal(null)}
                className="min-h-10 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Manter edições atuais
              </button>
              <button
                type="button"
                onClick={() => handleUndoHistoryEntry(undoConflictModal.entryId, true)}
                className="min-h-10 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw size={13} /> Restaurar mesmo assim
              </button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
};
