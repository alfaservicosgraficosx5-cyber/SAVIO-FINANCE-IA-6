import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Account,
  APP_CATEGORIES,
  Asset,
  Boleto,
  CategoryBudget,
  CategoryRule,
  CreditCard,
  Debt,
  EntityId,
  EntityScope,
  Transaction,
} from '../../types';
import type { SalaryDataset } from '../../types-sub/salary';
import {
  backupToGoogleDrive,
  clearWorkspaceToken,
  copyDriveFileBackup,
  downloadDriveFileArrayBuffer,
  DrivePickedFile,
  findOrCreateDriveFolder,
  getDriveFileMetadata,
  getWorkspaceAccessToken,
  getWorkspaceSessionSnapshot,
  GoogleSpreadsheetMetadata,
  listDriveSpreadsheetFiles,
  openGoogleDriveFolderPicker,
  openGoogleDrivePicker,
  signInWithGoogleWorkspace,
  subscribeWorkspaceAuthChange,
  uploadExcelToGoogleDrive,
  WorkspaceSessionSnapshot,
} from '../../services/googleWorkspace';
import {
  listDriveFolderChildren,
  type DriveFolderListingResult,
} from '../../services/googleDriveFolderService';
import {
  addColumnsInSheet,
  batchUpdateSheetRanges,
  columnIndexToLetter,
  computeGridSignature,
  createNewSpreadsheet,
  deleteRowsFromSheet,
  getSpreadsheetMetadata,
  insertRowsInSheet,
  LoadedSheetRangeData,
  LoadedSheetRow,
  PendingCellEdit,
  readSheetRange,
  validateSpreadsheetId,
} from '../../services/googleSheetsEditorService';
import {
  BidirectionalDiffSummary,
  computeBidirectionalSyncDiff,
  ConflictResolutionChoice,
  ConflictResolutionDecision,
  createMasterSpreadsheet,
  executeIncrementalPushSync,
  pullFromGoogleSheetDetailed,
  resolveConflictDecisions,
  SheetSyncOutcome,
  SheetTransactionRow,
  transactionsToSheetRows,
} from '../../services/googleSheetsSyncService';
import { applySheetEditsToTransactions } from '../../domain/sync/sheetMerge';
import {
  appendSheetSyncHistoryForUser,
  clearSheetSyncHistoryForUser,
  FinancialSheetModuleKey,
  LinkedSpreadsheetEntry,
  loadLinkedSpreadsheetsForUser,
  loadSheetSyncHistoryForUser,
  loadUserDriveBinding,
  recordSpreadsheetIdInBinding,
  removeLinkedSpreadsheetForUser,
  saveUserDriveBinding,
  SheetSyncHistoryEntry,
  upsertLinkedSpreadsheetForUser,
  type UserDriveBindingProfile,
  verifyZeroPersistedWorkspaceTokens,
} from '../../services/sheetsSyncStorage';
import {
  buildModuleMatrix,
  createPopulatedModuleSpreadsheet,
  exportModuleToXlsxBytes,
  FinancialDatasetForSheets,
  runSheetIntegrityAudit,
  SHEET_MODULE_TEMPLATES,
} from '../../services/sheetsModuleTemplates';
import {
  autoDetectSpreadsheetColumns,
  buildImportBatchFingerprint,
  buildTransactionsFromMappedRows,
  mapSpreadsheetRowsForAccount,
  parseSpreadsheetBuffer,
  parseSpreadsheetGrid,
} from '../../domain/imports/SpreadsheetImportService';
import { FullBackupPayload } from '../../services/backupService';
import { formatarValor } from '../../utils/formatters';
import { todayLocal } from '../../utils/dateLocal';
import { usePrivacy } from '../../contexts/PrivacyContext';
import { GoogleSignInButton } from '../GoogleSignInButton';
import { Sheet } from '../Sheet';
import { ExcelInteligentePanel } from './ExcelInteligentePanel';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Columns,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FolderOpen,
  GitMerge,
  HardDrive,
  History,
  Link2,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';

type HubSection =
  | 'MINHAS'
  | 'ABRIR'
  | 'VISUALIZAR'
  | 'EDITAR'
  | 'IMPORTAR'
  | 'EXPORTAR'
  | 'SINCRONIZAR'
  | 'HISTORICO'
  | 'AUDITORIA'
  | 'EXCEL_INTELIGENTE';

type VisualSyncStatus =
  | 'CONNECTED'
  | 'DISCONNECTED'
  | 'READING'
  | 'PENDING_CHANGES'
  | 'SYNCED'
  | 'CONFLICT_DETECTED'
  | 'AUTH_FAILED';

export interface CentralPlanilhasViewProps {
  currentUserUid?: string;
  initialSpreadsheetId?: string;
  onSaveDefaultSpreadsheetId?: (id: string) => void;
  accounts: readonly Account[];
  transactions: readonly Transaction[];
  creditCards: readonly CreditCard[];
  boletos: readonly Boleto[];
  debts: readonly Debt[];
  assets: readonly Asset[];
  salaries?: SalaryDataset;
  budgets?: readonly CategoryBudget[];
  categoryRules?: readonly CategoryRule[];
  fullBackup: FullBackupPayload;
  defaultScope?: EntityScope;
  onCommitSpreadsheetImport: (
    items: Omit<Transaction, 'id'>[],
    meta: { fileName: string; batchFingerprint: string; accountId: string }
  ) => { acceptedCount: number; skippedDuplicatesCount: number };
  onSyncRowsToApp: (rows: SheetTransactionRow[]) => Promise<unknown> | void;
  onCreatePreSyncSnapshot?: () => void;
}

const HUB_SECTIONS: Array<{
  id: HubSection;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}> = [
  { id: 'MINHAS', label: 'Minhas planilhas', shortLabel: 'Minhas', icon: FolderOpen },
  { id: 'ABRIR', label: 'Abrir planilha', shortLabel: 'Abrir', icon: Link2 },
  { id: 'VISUALIZAR', label: 'Visualizar dados', shortLabel: 'Visualizar', icon: Eye },
  { id: 'EDITAR', label: 'Editar planilha', shortLabel: 'Editar', icon: Pencil },
  { id: 'IMPORTAR', label: 'Importar dados', shortLabel: 'Importar', icon: Download },
  { id: 'EXPORTAR', label: 'Exportar dados', shortLabel: 'Exportar', icon: Upload },
  { id: 'SINCRONIZAR', label: 'Sincronização', shortLabel: 'Sincronizar', icon: ArrowLeftRight },
  { id: 'HISTORICO', label: 'Histórico de alterações', shortLabel: 'Histórico', icon: History },
  { id: 'AUDITORIA', label: 'Auditoria e integridade', shortLabel: 'Auditoria', icon: ShieldCheck },
  { id: 'EXCEL_INTELIGENTE', label: 'Leitor & Editor Excel', shortLabel: 'Excel IA', icon: Sparkles },
];

export const CentralPlanilhasView: React.FC<CentralPlanilhasViewProps> = ({
  currentUserUid,
  initialSpreadsheetId = '',
  onSaveDefaultSpreadsheetId,
  accounts,
  transactions,
  creditCards,
  boletos,
  debts,
  assets,
  salaries,
  budgets,
  categoryRules = [],
  fullBackup,
  defaultScope = 'CONSOLIDATED',
  onCommitSpreadsheetImport,
  onSyncRowsToApp,
  onCreatePreSyncSnapshot,
}) => {
  const { hideValues } = usePrivacy();

  const [section, setSection] = useState<HubSection>('MINHAS');
  const [authSnapshot, setAuthSnapshot] = useState<WorkspaceSessionSnapshot>(() =>
    getWorkspaceSessionSnapshot()
  );
  const [entityFilter, setEntityFilter] = useState<EntityScope>(defaultScope);

  const [busy, setBusy] = useState(false);
  const [readingSheet, setReadingSheet] = useState(false);
  const [bannerStatus, setBannerStatus] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [lastSyncedNotice, setLastSyncedNotice] = useState(false);

  // Registry & History (UID isolated)
  const [linkedSheets, setLinkedSheets] = useState<LinkedSpreadsheetEntry[]>(() =>
    loadLinkedSpreadsheetsForUser(currentUserUid)
  );
  const [historyEntries, setHistoryEntries] = useState<SheetSyncHistoryEntry[]>(() =>
    loadSheetSyncHistoryForUser(currentUserUid)
  );
  const [driveBinding, setDriveBinding] = useState<UserDriveBindingProfile>(() =>
    loadUserDriveBinding(currentUserUid)
  );

  // Drive browser state
  const [driveFiles, setDriveFiles] = useState<DrivePickedFile[]>([]);
  const [folderListing, setFolderListing] = useState<DriveFolderListingResult | null>(null);
  const [driveSearch, setDriveSearch] = useState('');
  const [driveFilterKind, setDriveFilterKind] = useState<'ALL' | 'SHEETS' | 'EXCEL_CSV'>('ALL');

  // Active spreadsheet state
  const [openInput, setOpenInput] = useState(initialSpreadsheetId);
  const [rangeInput, setRangeInput] = useState('A1:Z2000');
  const [activeMeta, setActiveMeta] = useState<GoogleSpreadsheetMetadata | null>(null);
  const [activeDriveMeta, setActiveDriveMeta] = useState<DrivePickedFile | null>(null);
  const [activeTabTitle, setActiveTabTitle] = useState('');
  const [loadedRange, setLoadedRange] = useState<LoadedSheetRangeData | null>(null);
  const [externalChangedAlert, setExternalChangedAlert] = useState<string | null>(null);

  // Viewer pagination & search
  const [viewSearch, setViewSearch] = useState('');
  const [viewPage, setViewPage] = useState(1);
  const [viewPageSize, setViewPageSize] = useState(25);

  // Editor state + undo stack
  const [editableMatrix, setEditableMatrix] = useState<string[][]>([]);
  const [pendingEdits, setPendingEdits] = useState<PendingCellEdit[]>([]);
  const [selectedCell, setSelectedCell] = useState<{ row: number; col: number } | null>(null);
  const [cellDraftValue, setCellDraftValue] = useState('');
  const [mobileEditRowIdx, setMobileEditRowIdx] = useState<number | null>(null);
  const [mobileRowDraft, setMobileRowDraft] = useState<string[]>([]);
  const [confirmPushOpen, setConfirmPushOpen] = useState(false);
  const [createBackupBeforeWrite, setCreateBackupBeforeWrite] = useState(true);
  const [pendingDeleteRowIdx1, setPendingDeleteRowIdx1] = useState<number | null>(null);

  // Create new spreadsheet state
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [newSheetTitle, setNewSheetTitle] = useState(`Sávio Finanças · Planilha ${todayLocal()}`);
  const [newSheetModule, setNewSheetModule] = useState<FinancialSheetModuleKey | 'BLANK'>('TRANSACOES');
  const [saveNewInBackupFolder, setSaveNewInBackupFolder] = useState(true);

  // Import module state
  const [importEntity, setImportEntity] = useState<EntityId>('CPF');
  const [importTargetAccountId, setImportTargetAccountId] = useState('');
  const [importResultMsg, setImportResultMsg] = useState<string | null>(null);
  const [confirmImportOpen, setConfirmImportOpen] = useState(false);

  // Export module state
  const [exportModule, setExportModule] = useState<FinancialSheetModuleKey>('TRANSACOES');
  const [pendingExportAction, setPendingExportAction] = useState<
    'NEW_SHEET' | 'DRIVE_XLSX' | 'DRIVE_JSON' | null
  >(null);

  // Sync & conflict state
  const [syncDiff, setSyncDiff] = useState<BidirectionalDiffSummary | null>(null);
  const [remoteSyncRows, setRemoteSyncRows] = useState<SheetTransactionRow[]>([]);
  const [conflictDecisions, setConflictDecisions] = useState<
    Record<string, ConflictResolutionDecision>
  >({});
  const [mergingConflictId, setMergingConflictId] = useState<string | null>(null);
  const [mergeDraftRow, setMergeDraftRow] = useState<SheetTransactionRow | null>(null);
  const [selectedPullIds, setSelectedPullIds] = useState<Record<string, boolean>>({});
  const [confirmFlowAOpen, setConfirmFlowAOpen] = useState(false);
  const [confirmFlowBOpen, setConfirmFlowBOpen] = useState(false);

  // Clear history confirmation
  const [confirmClearHistoryOpen, setConfirmClearHistoryOpen] = useState(false);

  useEffect(() => {
    setLinkedSheets(loadLinkedSpreadsheetsForUser(currentUserUid));
    setHistoryEntries(loadSheetSyncHistoryForUser(currentUserUid));
    setDriveBinding(loadUserDriveBinding(currentUserUid));
    setFolderListing(null);
  }, [currentUserUid]);

  useEffect(() => {
    return subscribeWorkspaceAuthChange((snap) => {
      setAuthSnapshot(snap);
    });
  }, []);

  const activeAccountsForImport = useMemo(
    () => accounts.filter((a) => !a.archived && a.entityId === importEntity),
    [accounts, importEntity]
  );

  useEffect(() => {
    if (!activeAccountsForImport.some((a) => a.id === importTargetAccountId)) {
      setImportTargetAccountId(activeAccountsForImport[0]?.id || '');
    }
  }, [activeAccountsForImport, importTargetAccountId]);

  const datasetForTemplates: FinancialDatasetForSheets = useMemo(
    () => ({
      accounts,
      transactions,
      creditCards,
      boletos,
      debts,
      assets,
      salaries,
      budgets,
    }),
    [accounts, transactions, creditCards, boletos, debts, assets, salaries, budgets]
  );

  const recordHistory = useCallback(
    (entry: Omit<SheetSyncHistoryEntry, 'id' | 'ownerUid' | 'timestamp'>) => {
      const updated = appendSheetSyncHistoryForUser(entry, currentUserUid);
      setHistoryEntries(updated);
    },
    [currentUserUid]
  );

  const handleAuthConnect = async () => {
    setBusy(true);
    setBannerError(null);
    setBannerStatus(null);
    try {
      const { accessToken, googleEmail, grantedScopes } = await signInWithGoogleWorkspace({
        includeDriveReadonly: true,
        includeSpreadsheets: true,
        ownerUid: currentUserUid,
      });
      const snap = getWorkspaceSessionSnapshot();
      setAuthSnapshot(snap);
      const effectiveEmail = googleEmail || snap.googleEmail;
      setDriveBinding(
        saveUserDriveBinding(
          {
            googleAccountEmail: effectiveEmail,
          },
          currentUserUid
        )
      );
      const hasReadonly =
        grantedScopes.some((s) => s.includes('drive.readonly')) || snap.hasDriveReadonly;
      setBannerStatus(
        `${effectiveEmail ? `Google Workspace conectado (${effectiveEmail})` : 'Google Workspace conectado'}${
          hasReadonly
            ? ' com leitura de pastas (drive.readonly).'
            : ' apenas com escopo drive.file — use o Google Picker para selecionar arquivos/pastas ou reconecte marcando leitura do Drive.'
        }`
      );
      const files = await listDriveSpreadsheetFiles(accessToken, driveSearch, driveFilterKind).catch(
        () => []
      );
      setDriveFiles(files);
    } catch (err) {
      setAuthSnapshot(getWorkspaceSessionSnapshot());
      setBannerError(err instanceof Error ? err.message : 'Falha na autenticação Google.');
    } finally {
      setBusy(false);
    }
  };

  const handleAuthDisconnect = () => {
    clearWorkspaceToken();
    setAuthSnapshot(getWorkspaceSessionSnapshot());
    setBannerStatus('Sessão do Google Workspace encerrada neste navegador (sua conta do Sávio Finanças permanece ativa).');
  };

  const requireTokenOrNotify = (): string | null => {
    const token = getWorkspaceAccessToken({ ownerUid: currentUserUid });
    if (!token) {
      setBannerError(
        'Conecte ou reconecte sua conta Google deste usuário antes de executar esta operação.'
      );
      return null;
    }
    return token;
  };

  const refreshDriveFiles = async (customSearch = driveSearch, customKind = driveFilterKind) => {
    const token = requireTokenOrNotify();
    if (!token) return;
    setBusy(true);
    setBannerError(null);
    try {
      const list = await listDriveSpreadsheetFiles(token, customSearch, customKind);
      setDriveFiles(list);
      setBannerStatus(`${list.length} arquivo(s) localizado(s) no Google Drive.`);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Erro ao listar arquivos no Drive.');
    } finally {
      setBusy(false);
    }
  };

  const loadGoogleSpreadsheetById = async (
    idOrUrl: string,
    preferredTab?: string,
    targetSection?: HubSection
  ) => {
    const token = requireTokenOrNotify();
    if (!token) return;

    let cleanId = '';
    try {
      cleanId = validateSpreadsheetId(idOrUrl);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'ID de planilha inválido.');
      return;
    }

    setReadingSheet(true);
    setBannerError(null);
    setBannerStatus(null);
    setExternalChangedAlert(null);

    try {
      const [meta, driveInfo] = await Promise.all([
        getSpreadsheetMetadata(token, cleanId),
        getDriveFileMetadata(token, cleanId).catch(() => null),
      ]);
      const chosenTab =
        (preferredTab && meta.sheets.some((s) => s.title === preferredTab)
          ? preferredTab
          : meta.sheets[0]?.title) || 'Planilha1';

      const rangeData = await readSheetRange(token, {
        spreadsheetId: meta.spreadsheetId,
        tabTitle: chosenTab,
        rangeA1: rangeInput || 'A1:Z2000',
      });

      const prevLinked = linkedSheets.find((l) => l.spreadsheetId === meta.spreadsheetId);
      if (
        prevLinked?.lastSignature &&
        prevLinked.defaultTab === chosenTab &&
        prevLinked.lastSignature !== rangeData.signature
      ) {
        setExternalChangedAlert(
          'Alteração externa detectada no Google Sheets desde a última leitura ou sincronização.'
        );
      }

      setActiveMeta(meta);
      setActiveDriveMeta(driveInfo);
      setActiveTabTitle(chosenTab);
      setLoadedRange(rangeData);
      setEditableMatrix(rangeData.rawMatrix.map((r) => [...r]));
      setPendingEdits([]);
      setSelectedCell(null);
      setViewPage(1);
      setOpenInput(meta.spreadsheetId);
      onSaveDefaultSpreadsheetId?.(meta.spreadsheetId);

      const updatedRegistry = upsertLinkedSpreadsheetForUser(
        {
          spreadsheetId: meta.spreadsheetId,
          title: meta.title,
          webViewLink: driveInfo?.url || meta.spreadsheetUrl,
          defaultTab: chosenTab,
          moduleType: prevLinked?.moduleType || 'TRANSACOES',
          entityScope: prevLinked?.entityScope || entityFilter,
          lastModifiedTime: driveInfo?.modifiedTime,
          lastSignature: rangeData.signature,
          lastSyncedAt: prevLinked?.lastSyncedAt,
          snapshotRows: prevLinked?.snapshotRows,
        },
        currentUserUid
      );
      setLinkedSheets(updatedRegistry);
      setDriveBinding(
        recordSpreadsheetIdInBinding(meta.spreadsheetId, currentUserUid, {
          googleAccountEmail: authSnapshot.googleEmail,
          lastSuccessfulSync: new Date().toISOString(),
        })
      );

      recordHistory({
        spreadsheetId: meta.spreadsheetId,
        spreadsheetTitle: meta.title,
        tabName: chosenTab,
        operation: 'OPEN',
        status: 'SUCCESS',
        rowsAffected: rangeData.totalRows,
        summary: `Planilha "${meta.title}" (${chosenTab}) carregada com ${rangeData.totalRows} linha(s).`,
      });

      setBannerStatus(
        `Planilha "${meta.title}" · aba "${chosenTab}" carregada (${rangeData.totalRows} linha(s)).`
      );
      if (targetSection) setSection(targetSection);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao abrir planilha Google Sheets.';
      setBannerError(msg);
      recordHistory({
        spreadsheetId: cleanId,
        operation: 'OPEN',
        status: 'ERROR',
        rowsAffected: 0,
        summary: 'Falha ao abrir planilha.',
        errorDetail: msg,
      });
    } finally {
      setReadingSheet(false);
    }
  };

  const handleOpenPicker = async () => {
    const token = requireTokenOrNotify();
    if (!token) return;
    setBusy(true);
    setBannerError(null);
    try {
      const picked = await openGoogleDrivePicker(token);
      if (!picked) return;

      if (picked.mimeType === 'application/vnd.google-apps.spreadsheet') {
        await loadGoogleSpreadsheetById(picked.id, undefined, 'VISUALIZAR');
      } else {
        setReadingSheet(true);
        const buf = await downloadDriveFileArrayBuffer(token, picked.id);
        const parsed = parseSpreadsheetBuffer(buf, picked.name, 'GOOGLE_DRIVE');
        const firstTab = parsed.sheets[0];
        if (!firstTab) {
          setBannerError('O arquivo selecionado do Google Drive não possui linhas válidas.');
          return;
        }
        setActiveDriveMeta(picked);
        setActiveMeta({
          spreadsheetId: picked.id,
          title: picked.name,
          spreadsheetUrl: picked.url,
          sheets: parsed.sheets.map((s, idx) => ({
            sheetId: idx,
            title: s.name,
            rowCount: s.rows.length,
            columnCount: s.rows[0]?.length || 1,
          })),
        });
        setActiveTabTitle(firstTab.name);
        setLoadedRange({
          spreadsheetId: picked.id,
          tabTitle: firstTab.name,
          rangeRequested: 'A1:Z2000',
          signature: computeGridSignature(firstTab.rows),
          headers: firstTab.rows[0] || [],
          rows: firstTab.rows.map((r, rIdx) => ({
            rowNumber1Based: rIdx + 1,
            rowIdHint: r[0] || `row-${rIdx + 1}`,
            cells: r.map((val, cIdx) => ({
              row1Based: rIdx + 1,
              col1Based: cIdx + 1,
              colLetter: columnIndexToLetter(cIdx),
              a1Ref: `${columnIndexToLetter(cIdx)}${rIdx + 1}`,
              displayValue: val,
              dataType: val ? 'text' : 'empty',
            })),
          })),
          rawMatrix: firstTab.rows,
          totalRows: firstTab.rows.length,
          totalCols: firstTab.rows[0]?.length || 1,
          warnings: [],
        });
        setEditableMatrix(firstTab.rows.map((r) => [...r]));
        setSection('IMPORTAR');
        setBannerStatus(`Arquivo Excel/CSV "${picked.name}" carregado para leitura e importação.`);
      }
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'Erro ao abrir seletor do Google Drive.'
      );
    } finally {
      setBusy(false);
      setReadingSheet(false);
    }
  };

  const handleLoadDriveFolderById = async (folderId: string) => {
    const token = requireTokenOrNotify();
    if (!token) return;
    setBusy(true);
    setBannerError(null);
    try {
      const listing = await listDriveFolderChildren(token, folderId, {
        linkedFileIds: linkedSheets.map((l) => l.spreadsheetId),
        hasDriveReadonly: authSnapshot.hasDriveReadonly,
        googleEmail: authSnapshot.googleEmail,
      });
      setFolderListing(listing);
      setDriveFiles(
        listing.files.map((f) => ({
          id: f.id,
          name: f.name,
          mimeType: f.mimeType,
          modifiedTime: f.modifiedTime,
          url: f.webViewLink,
        }))
      );
      setDriveBinding(
        saveUserDriveBinding(
          {
            folderId: listing.folderId,
            folderLabel: listing.folderName,
            googleAccountEmail: authSnapshot.googleEmail,
            lastSuccessfulSync: new Date().toISOString(),
          },
          currentUserUid
        )
      );
      setBannerStatus(
        `Pasta "${listing.folderName}" carregada (${listing.files.length} planilha(s), ${listing.subfolders.length} subpasta(s)).`
      );
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'Erro ao listar arquivos da pasta no Google Drive.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleOpenFolderPickerAndList = async () => {
    const token = requireTokenOrNotify();
    if (!token) return;
    setBusy(true);
    setBannerError(null);
    try {
      const pickedFolder = await openGoogleDriveFolderPicker(token);
      if (!pickedFolder) {
        setBusy(false);
        return;
      }
      await handleLoadDriveFolderById(pickedFolder.id);
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'Erro ao abrir seletor de pastas do Google Drive.'
      );
      setBusy(false);
    }
  };

  const handleSwitchTab = async (tabTitle: string) => {
    if (!activeMeta) return;
    if (activeDriveMeta && activeDriveMeta.mimeType !== 'application/vnd.google-apps.spreadsheet') {
      return;
    }
    await loadGoogleSpreadsheetById(activeMeta.spreadsheetId, tabTitle);
  };

  const handleCreateSpreadsheetConfirm = async () => {
    const token = requireTokenOrNotify();
    if (!token) return;
    setBusy(true);
    setBannerError(null);
    try {
      let folderId: string | undefined;
      if (saveNewInBackupFolder) {
        const folder = await findOrCreateDriveFolder(token, 'Sávio Finanças Planilhas');
        folderId = folder.id;
      }

      let created: { spreadsheetId: string; spreadsheetUrl: string };
      if (newSheetModule === 'BLANK') {
        created = await createNewSpreadsheet(token, {
          title: newSheetTitle,
          tabs: [
            {
              title: 'Transacoes',
              headers: ['ID', 'Data', 'Descrição', 'Categoria', 'Valor', 'Status'],
            },
          ],
          folderId,
        });
      } else {
        created = await createPopulatedModuleSpreadsheet(token, {
          moduleKey: newSheetModule,
          dataset: datasetForTemplates,
          entityFilter,
          title: newSheetTitle,
          folderId,
        });
      }

      setCreateModalOpen(false);
      recordHistory({
        spreadsheetId: created.spreadsheetId,
        spreadsheetTitle: newSheetTitle,
        operation: 'CREATE',
        status: 'SUCCESS',
        rowsAffected: 1,
        summary: `Planilha "${newSheetTitle}" criada no Google Sheets.`,
      });
      await loadGoogleSpreadsheetById(created.spreadsheetId, undefined, 'EDITAR');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Erro ao criar planilha.');
    } finally {
      setBusy(false);
    }
  };

  // Viewer filtered & paginated rows
  const viewerFilteredRows = useMemo(() => {
    if (!loadedRange) return [];
    const dataRows = loadedRange.rows.slice(1);
    const q = viewSearch.trim().toLowerCase();
    if (!q) return dataRows;
    return dataRows.filter((r) =>
      r.cells.some((c) => c.displayValue.toLowerCase().includes(q))
    );
  }, [loadedRange, viewSearch]);

  const totalViewerPages = Math.max(1, Math.ceil(viewerFilteredRows.length / viewPageSize));
  const viewerPageRows = useMemo(() => {
    const safePage = Math.min(viewPage, totalViewerPages);
    const start = (safePage - 1) * viewPageSize;
    return viewerFilteredRows.slice(start, start + viewPageSize);
  }, [viewerFilteredRows, viewPage, totalViewerPages, viewPageSize]);

  // Editor cell actions
  const selectEditorCell = (rowIdx: number, colIdx: number) => {
    setSelectedCell({ row: rowIdx, col: colIdx });
    setCellDraftValue(editableMatrix[rowIdx]?.[colIdx] ?? '');
  };

  const applyLocalCellDraft = (rowIdx: number, colIdx: number, nextValue: string) => {
    if (!activeTabTitle) return;
    const prevValue = editableMatrix[rowIdx]?.[colIdx] ?? '';
    if (prevValue === nextValue) return;

    const nextMatrix = editableMatrix.map((r, rI) =>
      rI === rowIdx ? r.map((c, cI) => (cI === colIdx ? nextValue : c)) : r
    );
    setEditableMatrix(nextMatrix);

    const a1Ref = `${columnIndexToLetter(colIdx)}${rowIdx + 1}`;
    setPendingEdits((prev) => [
      ...prev,
      {
        key: `${a1Ref}-${Date.now()}`,
        tabTitle: activeTabTitle,
        row1Based: rowIdx + 1,
        col1Based: colIdx + 1,
        a1Ref,
        previousValue: prevValue,
        nextValue,
      },
    ]);
  };

  const undoLastLocalEdit = () => {
    if (pendingEdits.length === 0) return;
    const last = pendingEdits[pendingEdits.length - 1];
    setEditableMatrix((prev) =>
      prev.map((r, rI) =>
        rI === last.row1Based - 1
          ? r.map((c, cI) => (cI === last.col1Based - 1 ? last.previousValue : c))
          : r
      )
    );
    setPendingEdits((prev) => prev.slice(0, -1));
    if (
      selectedCell &&
      selectedCell.row === last.row1Based - 1 &&
      selectedCell.col === last.col1Based - 1
    ) {
      setCellDraftValue(last.previousValue);
    }
  };

  const handleConfirmPushCellEdits = async () => {
    const token = requireTokenOrNotify();
    if (!token || !activeMeta || pendingEdits.length === 0) return;
    setConfirmPushOpen(false);
    setBusy(true);
    setBannerError(null);
    try {
      if (createBackupBeforeWrite) {
        const folder = await findOrCreateDriveFolder(token, 'Sávio Finanças Backups').catch(
          () => null
        );
        await copyDriveFileBackup(
          token,
          activeMeta.spreadsheetId,
          `Backup_${activeMeta.title}_${todayLocal()}`,
          folder?.id
        ).catch(() => null);
      }

      // Deduplicate by cell keeping latest edit
      const latestByCell = new Map<string, PendingCellEdit>();
      pendingEdits.forEach((e) => latestByCell.set(`${e.tabTitle}!${e.a1Ref}`, e));

      const updates = Array.from(latestByCell.values()).map((edit) => ({
        tabTitle: edit.tabTitle,
        rangeA1: edit.a1Ref,
        values: [[edit.nextValue]],
      }));

      const res = await batchUpdateSheetRanges(token, {
        spreadsheetId: activeMeta.spreadsheetId,
        updates,
        allowSafeFormula: true,
      });

      recordHistory({
        spreadsheetId: activeMeta.spreadsheetId,
        spreadsheetTitle: activeMeta.title,
        tabName: activeTabTitle,
        operation: updates.length === 1 ? 'EDIT_CELL' : 'BATCH_EDIT',
        status: 'SUCCESS',
        rowsAffected: res.totalUpdatedCells || updates.length,
        summary: `${updates.length} célula(s) gravada(s) em "${activeTabTitle}".`,
      });

      setPendingEdits([]);
      setLastSyncedNotice(true);
      await loadGoogleSpreadsheetById(activeMeta.spreadsheetId, activeTabTitle);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao gravar alterações na planilha.';
      setBannerError(msg);
      recordHistory({
        spreadsheetId: activeMeta.spreadsheetId,
        spreadsheetTitle: activeMeta.title,
        tabName: activeTabTitle,
        operation: 'BATCH_EDIT',
        status: 'ERROR',
        rowsAffected: 0,
        summary: 'Falha ao enviar edições para o Google Sheets.',
        errorDetail: msg,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleInsertEmptyRow = async () => {
    const token = requireTokenOrNotify();
    if (!token || !activeMeta) return;
    const sheetTab = activeMeta.sheets.find((s) => s.title === activeTabTitle);
    if (!sheetTab) return;
    setBusy(true);
    setBannerError(null);
    try {
      const startIndex0 = Math.max(1, editableMatrix.length);
      await insertRowsInSheet(token, {
        spreadsheetId: activeMeta.spreadsheetId,
        sheetId: sheetTab.sheetId,
        startRowIndex0: startIndex0,
        count: 1,
      });
      recordHistory({
        spreadsheetId: activeMeta.spreadsheetId,
        spreadsheetTitle: activeMeta.title,
        tabName: activeTabTitle,
        operation: 'INSERT_ROW',
        status: 'SUCCESS',
        rowsAffected: 1,
        summary: `Linha inserida na aba "${activeTabTitle}".`,
      });
      await loadGoogleSpreadsheetById(activeMeta.spreadsheetId, activeTabTitle);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Erro ao inserir linha.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddColumn = async () => {
    const token = requireTokenOrNotify();
    if (!token || !activeMeta) return;
    const sheetTab = activeMeta.sheets.find((s) => s.title === activeTabTitle);
    if (!sheetTab) return;
    setBusy(true);
    setBannerError(null);
    try {
      await addColumnsInSheet(token, {
        spreadsheetId: activeMeta.spreadsheetId,
        sheetId: sheetTab.sheetId,
        count: 1,
      });
      recordHistory({
        spreadsheetId: activeMeta.spreadsheetId,
        spreadsheetTitle: activeMeta.title,
        tabName: activeTabTitle,
        operation: 'ADD_COLUMN',
        status: 'SUCCESS',
        rowsAffected: 1,
        summary: `Nova coluna adicionada na aba "${activeTabTitle}".`,
      });
      await loadGoogleSpreadsheetById(activeMeta.spreadsheetId, activeTabTitle);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Erro ao adicionar coluna.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteRow = async () => {
    const token = requireTokenOrNotify();
    if (!token || !activeMeta || pendingDeleteRowIdx1 === null) return;
    const sheetTab = activeMeta.sheets.find((s) => s.title === activeTabTitle);
    if (!sheetTab) return;
    const targetRow1 = pendingDeleteRowIdx1;
    setPendingDeleteRowIdx1(null);
    setBusy(true);
    setBannerError(null);

    try {
      await deleteRowsFromSheet(token, {
        spreadsheetId: activeMeta.spreadsheetId,
        sheetId: sheetTab.sheetId,
        startRowIndex0: targetRow1 - 1,
        endRowIndexExclusive0: targetRow1,
        confirmedByUser: true,
      });
      recordHistory({
        spreadsheetId: activeMeta.spreadsheetId,
        spreadsheetTitle: activeMeta.title,
        tabName: activeTabTitle,
        operation: 'DELETE_ROW',
        status: 'SUCCESS',
        rowsAffected: 1,
        summary: `Linha ${targetRow1} removida após confirmação explícita.`,
      });
      await loadGoogleSpreadsheetById(activeMeta.spreadsheetId, activeTabTitle);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Erro ao remover linha.');
    } finally {
      setBusy(false);
    }
  };

  // Import from loaded sheet into app account ledger
  const importPreviewRows = useMemo(() => {
    const targetAcc = activeAccountsForImport.find((a) => a.id === importTargetAccountId);
    if (!loadedRange || !targetAcc) return [];
    const parsed = parseSpreadsheetGrid(
      loadedRange.rawMatrix,
      activeMeta?.title || 'Planilha Google',
      activeTabTitle || 'Aba1',
      'GOOGLE_SHEETS'
    );
    const first = parsed.sheets[0];
    if (!first) return [];
    const mapping = autoDetectSpreadsheetColumns(first.rows);
    return mapSpreadsheetRowsForAccount({
      rows: first.rows,
      mapping,
      targetAccount: targetAcc,
      existingTransactions: transactions,
      categoryRules,
    });
  }, [
    loadedRange,
    activeAccountsForImport,
    importTargetAccountId,
    activeMeta,
    activeTabTitle,
    transactions,
    categoryRules,
  ]);

  const handleCommitModuleImport = () => {
    const targetAcc = activeAccountsForImport.find((a) => a.id === importTargetAccountId);
    if (!targetAcc || importPreviewRows.length === 0) return;

    const batchId = buildImportBatchFingerprint({
      fileName: activeMeta?.title || 'Google Sheets',
      sheetName: activeTabTitle || 'Transacoes',
      accountId: targetAcc.id,
      rowCount: importPreviewRows.length,
      sampleSignature: importPreviewRows.slice(0, 3).map((r) => r.description).join('|'),
    });

    const items = buildTransactionsFromMappedRows({
      rows: importPreviewRows,
      targetAccount: targetAcc,
      importBatchId: batchId,
      entityOverride: targetAcc.entityId,
    });

    onCreatePreSyncSnapshot?.();
    const result = onCommitSpreadsheetImport(items, {
      fileName: activeMeta?.title || 'Google Sheets',
      batchFingerprint: batchId,
      accountId: targetAcc.id,
    });

    setConfirmImportOpen(false);
    setImportResultMsg(
      `${result.acceptedCount} lançamento(s) importado(s) para ${targetAcc.institutionName} · ${targetAcc.accountName} (${targetAcc.entityId}) · ${result.skippedDuplicatesCount} duplicata(s) ignorada(s).`
    );

    if (activeMeta) {
      recordHistory({
        spreadsheetId: activeMeta.spreadsheetId,
        spreadsheetTitle: activeMeta.title,
        tabName: activeTabTitle,
        operation: 'IMPORT_MODULE',
        status: 'SUCCESS',
        rowsAffected: result.acceptedCount,
        summary: `Importação para ${targetAcc.institutionName} (${targetAcc.entityId}): ${result.acceptedCount} novo(s).`,
      });
    }
  };

  // Exports
  const handleDownloadLocalXlsx = () => {
    const { bytes, fileName, rowCount } = exportModuleToXlsxBytes(
      exportModule,
      datasetForTemplates,
      entityFilter
    );
    const copy = new Uint8Array(bytes);
    const blob = new Blob([copy], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
    setBannerStatus(`Arquivo Excel "${fileName}" gerado com ${rowCount} registro(s).`);
  };

  const handleConfirmExportAction = async () => {
    const action = pendingExportAction;
    if (!action) return;
    setPendingExportAction(null);
    const token = requireTokenOrNotify();
    if (!token) return;
    setBusy(true);
    setBannerError(null);

    try {
      const folder = await findOrCreateDriveFolder(token, 'Sávio Finanças Backups');
      if (action === 'NEW_SHEET') {
        const res = await createPopulatedModuleSpreadsheet(token, {
          moduleKey: exportModule,
          dataset: datasetForTemplates,
          entityFilter,
          folderId: folder.id,
        });
        recordHistory({
          spreadsheetId: res.spreadsheetId,
          operation: 'CREATE',
          status: 'SUCCESS',
          rowsAffected: res.rowCount,
          summary: `Exportação de ${exportModule} (${entityFilter}) para nova planilha Google Sheets.`,
        });
        setBannerStatus(`Planilha criada no Google Sheets com ${res.rowCount} registro(s).`);
        await loadGoogleSpreadsheetById(res.spreadsheetId);
      } else if (action === 'DRIVE_XLSX') {
        const { bytes, fileName, rowCount } = exportModuleToXlsxBytes(
          exportModule,
          datasetForTemplates,
          entityFilter
        );
        const uploaded = await uploadExcelToGoogleDrive(token, fileName, bytes, folder.id);
        recordHistory({
          spreadsheetId: uploaded.id,
          spreadsheetTitle: fileName,
          operation: 'EXPORT_XLSX',
          status: 'SUCCESS',
          rowsAffected: rowCount,
          summary: `Relatório XLSX "${fileName}" salvo na pasta "${folder.name}" do Drive.`,
        });
        setBannerStatus(`Arquivo "${fileName}" salvo na pasta "${folder.name}" do Google Drive.`);
      } else if (action === 'DRIVE_JSON') {
        const res = await backupToGoogleDrive(token, fullBackup, { folderId: folder.id });
        recordHistory({
          spreadsheetId: res.id || 'drive-backup',
          spreadsheetTitle: res.name || 'Backup JSON',
          operation: 'BACKUP_DRIVE',
          status: 'SUCCESS',
          rowsAffected: transactions.length,
          summary: `Backup completo JSON salvo na pasta "${folder.name}" do Google Drive.`,
        });
        setBannerStatus(`Backup completo JSON enviado para a pasta "${folder.name}" no Drive.`);
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Erro na exportação para o Google.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateMasterSheet = async () => {
    const token = requireTokenOrNotify();
    if (!token) return;
    setBusy(true);
    setBannerError(null);
    setBannerStatus('Criando Planilha Mestre no Google Drive...');
    try {
      const created = await createMasterSpreadsheet();
      recordHistory({
        spreadsheetId: created.spreadsheetId,
        spreadsheetTitle: 'SAVIO Finanças - Planilha Mestre',
        tabName: 'Transacoes',
        operation: 'CREATE',
        status: 'SUCCESS',
        rowsAffected: 0,
        summary: 'Planilha Mestre (Colar_Extrato, Transacoes, LEIA-ME) criada no Google Drive.',
      });
      await loadGoogleSpreadsheetById(created.spreadsheetId, 'Transacoes', 'VISUALIZAR');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao criar Planilha Mestre.';
      setBannerError(msg);
    } finally {
      setBusy(false);
    }
  };

  // Bidirectional Sync Computation
  const handleRunSyncCompare = async () => {
    const token = requireTokenOrNotify();
    if (!token || !activeMeta) return;
    setReadingSheet(true);
    setBannerError(null);
    setLastSyncedNotice(false);
    try {
      const targetTab = activeTabTitle || 'Transacoes';
      const { rows, rejected } = await pullFromGoogleSheetDetailed(
        activeMeta.spreadsheetId,
        `'${targetTab.replace(/'/g, "''")}'!A2:K`
      );
      const prevEntry = linkedSheets.find((l) => l.spreadsheetId === activeMeta.spreadsheetId);
      const diff = computeBidirectionalSyncDiff({
        appTransactions: transactions,
        remoteRows: rows,
        baseSnapshotRows: prevEntry?.snapshotRows,
        entityFilter,
      });

      const defaultSelected: Record<string, boolean> = {};
      [...diff.newRemote, ...diff.modifiedRemote].forEach((item) => {
        if (!item.entityMismatch) defaultSelected[item.id] = true;
      });

      setRemoteSyncRows(rows);
      setSyncDiff(diff);
      setSelectedPullIds(defaultSelected);
      setConflictDecisions({});
      const rejectedHint =
        rejected.length > 0
          ? ` (${rejected.length} linha(s) ignorada(s) por data/valor inválido: linha ${rejected
              .slice(0, 2)
              .map((r) => r.rowNumber)
              .join(', ')})`
          : '';
      setBannerStatus(
        `Comparação concluída: ${diff.newRemote.length + diff.modifiedRemote.length} atualização(ões) da planilha, ${diff.newLocal.length + diff.modifiedLocal.length} pendente(s) no App e ${diff.conflicts.length} conflito(s).${rejectedHint}`
      );
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Erro ao comparar dados de sincronização.');
    } finally {
      setReadingSheet(false);
    }
  };

  const handleSetConflictChoice = (
    conflictId: string,
    choice: ConflictResolutionChoice,
    mergedRow?: SheetTransactionRow
  ) => {
    setConflictDecisions((prev) => ({
      ...prev,
      [conflictId]: { id: conflictId, choice, mergedRow },
    }));
  };

  const handleConfirmFlowAPull = async () => {
    if (!syncDiff || !activeMeta) return;
    setConfirmFlowAOpen(false);
    setBusy(true);
    setBannerError(null);

    try {
      const conflictRes = resolveConflictDecisions(syncDiff.conflicts, conflictDecisions);
      const approvedPullRows: SheetTransactionRow[] = [
        ...syncDiff.newRemote
          .filter((i) => selectedPullIds[i.id] && !i.entityMismatch && i.remoteRow)
          .map((i) => i.remoteRow!),
        ...syncDiff.modifiedRemote
          .filter((i) => selectedPullIds[i.id] && !i.entityMismatch && i.remoteRow)
          .map((i) => i.remoteRow!),
        ...conflictRes.resolvedToApp,
      ];

      if (approvedPullRows.length === 0) {
        setBannerStatus('Nenhuma linha selecionada ou liberada para trazer da planilha.');
        return;
      }

      onCreatePreSyncSnapshot?.();
      const outcome = (await onSyncRowsToApp(approvedPullRows)) as SheetSyncOutcome | undefined;

      const mergedAfterPull = applySheetEditsToTransactions([...transactions], approvedPullRows);
      const snapshot = transactionsToSheetRows(mergedAfterPull.nextTransactions, entityFilter);
      const nextRegistry = upsertLinkedSpreadsheetForUser(
        {
          spreadsheetId: activeMeta.spreadsheetId,
          title: activeMeta.title,
          defaultTab: activeTabTitle,
          moduleType: 'TRANSACOES',
          entityScope: entityFilter,
          lastSyncedAt: new Date().toISOString(),
          lastSignature: loadedRange?.signature,
          snapshotRows: snapshot,
        },
        currentUserUid
      );
      setLinkedSheets(nextRegistry);
      setDriveBinding(
        recordSpreadsheetIdInBinding(activeMeta.spreadsheetId, currentUserUid, {
          googleAccountEmail: authSnapshot.googleEmail,
          lastSuccessfulSync: new Date().toISOString(),
        })
      );
      setLastSyncedNotice(true);

      const summaryMsg = outcome
        ? `${outcome.updatedCount} atualizado(s), ${outcome.createdCount} novo(s), ${outcome.duplicatesCount} duplicado(s) ignorado(s).`
        : `${approvedPullRows.length} linha(s) aplicada(s) do Google Sheets para o Sávio Finanças.`;

      recordHistory({
        spreadsheetId: activeMeta.spreadsheetId,
        spreadsheetTitle: activeMeta.title,
        tabName: activeTabTitle,
        operation: 'PULL_SYNC',
        status: 'SUCCESS',
        rowsAffected: approvedPullRows.length,
        summary: summaryMsg,
      });

      setBannerStatus(`Sincronização concluída: ${summaryMsg}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao aplicar dados da planilha.';
      setBannerError(msg);
      recordHistory({
        spreadsheetId: activeMeta.spreadsheetId,
        spreadsheetTitle: activeMeta.title,
        tabName: activeTabTitle,
        operation: 'PULL_SYNC',
        status: 'ERROR',
        rowsAffected: 0,
        summary: 'Falha ao importar alterações da sincronização.',
        errorDetail: msg,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmFlowBPush = async () => {
    const token = requireTokenOrNotify();
    if (!token || !activeMeta || !syncDiff) return;
    setConfirmFlowBOpen(false);
    setBusy(true);
    setBannerError(null);

    try {
      const prevEntry = linkedSheets.find((l) => l.spreadsheetId === activeMeta.spreadsheetId);
      const conflictRes = resolveConflictDecisions(syncDiff.conflicts, conflictDecisions);

      const result = await executeIncrementalPushSync(token, {
        spreadsheetId: activeMeta.spreadsheetId,
        tabTitle: activeTabTitle || 'Transacoes',
        appTransactions: transactions,
        remoteRows: remoteSyncRows,
        baseSnapshotRows: prevEntry?.snapshotRows,
        entityFilter,
        extraRowUpdates: conflictRes.resolvedToSheet,
        confirmedByUser: true,
        createBackupCopyFirst: createBackupBeforeWrite,
      });

      if (!result.ok) {
        setBannerError(result.error || 'Falha durante envio incremental.');
        recordHistory({
          spreadsheetId: activeMeta.spreadsheetId,
          spreadsheetTitle: activeMeta.title,
          tabName: activeTabTitle,
          operation: 'PUSH_SYNC',
          status: 'PARTIAL',
          rowsAffected: result.updatedCount + result.appendedCount,
          summary: 'Envio interrompido parcialmente; snapshot preservado.',
          errorDetail: result.error,
        });
        return;
      }

      const nextRegistry = upsertLinkedSpreadsheetForUser(
        {
          spreadsheetId: activeMeta.spreadsheetId,
          title: activeMeta.title,
          defaultTab: activeTabTitle,
          moduleType: 'TRANSACOES',
          entityScope: entityFilter,
          lastSyncedAt: new Date().toISOString(),
          snapshotRows: result.nextSnapshotRows,
        },
        currentUserUid
      );
      setLinkedSheets(nextRegistry);
      setDriveBinding(
        recordSpreadsheetIdInBinding(activeMeta.spreadsheetId, currentUserUid, {
          googleAccountEmail: authSnapshot.googleEmail,
          lastSuccessfulSync: new Date().toISOString(),
        })
      );
      setLastSyncedNotice(true);

      recordHistory({
        spreadsheetId: activeMeta.spreadsheetId,
        spreadsheetTitle: activeMeta.title,
        tabName: activeTabTitle,
        operation: 'PUSH_SYNC',
        status: 'SUCCESS',
        rowsAffected: result.updatedCount + result.appendedCount,
        summary: `Envio incremental: ${result.updatedCount} atualizada(s), ${result.appendedCount} nova(s)${result.backupCopyId ? ' (cópia de backup criada)' : ''}.`,
      });

      setBannerStatus(
        `Sincronização enviada: ${result.updatedCount} linha(s) atualizada(s) e ${result.appendedCount} adicionada(s).`
      );
      await handleRunSyncCompare();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Erro ao enviar alterações para Sheets.');
    } finally {
      setBusy(false);
    }
  };

  // Integrity & token audit
  const integrityAudit = useMemo(
    () =>
      runSheetIntegrityAudit({
        dataset: datasetForTemplates,
        loadedRange,
        entityFilter,
      }),
    [datasetForTemplates, loadedRange, entityFilter]
  );

  const tokenSecurityCheck = useMemo(() => verifyZeroPersistedWorkspaceTokens(), [authSnapshot]);

  // Resolved global indicator state
  const visualStatus: VisualSyncStatus = useMemo(() => {
    if (readingSheet) return 'READING';
    if (authSnapshot.status === 'AUTH_ERROR' || authSnapshot.status === 'EXPIRED') return 'AUTH_FAILED';
    if (syncDiff && syncDiff.conflicts.length > 0) return 'CONFLICT_DETECTED';
    if (pendingEdits.length > 0) return 'PENDING_CHANGES';
    if (!authSnapshot.hasToken) return 'DISCONNECTED';
    if (lastSyncedNotice) return 'SYNCED';
    return 'CONNECTED';
  }, [readingSheet, authSnapshot, syncDiff, pendingEdits.length, lastSyncedNotice]);

  const statusBadgeMeta: Record<
    VisualSyncStatus,
    { label: string; bgClass: string; textClass: string }
  > = {
    CONNECTED: {
      label: 'Conectado',
      bgClass: 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-700',
      textClass: 'text-emerald-700 dark:text-emerald-300',
    },
    DISCONNECTED: {
      label: 'Desconectado',
      bgClass: 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700',
      textClass: 'text-slate-600 dark:text-slate-300',
    },
    READING: {
      label: 'Lendo planilha',
      bgClass: 'bg-sky-50 dark:bg-sky-950/60 border-sky-200 dark:border-sky-700',
      textClass: 'text-sky-700 dark:text-sky-300',
    },
    PENDING_CHANGES: {
      label: `Alterações pendentes (${pendingEdits.length})`,
      bgClass: 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700',
      textClass: 'text-amber-800 dark:text-amber-300',
    },
    SYNCED: {
      label: 'Sincronizado',
      bgClass: 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700',
      textClass: 'text-emerald-800 dark:text-emerald-200',
    },
    CONFLICT_DETECTED: {
      label: `Conflito detectado (${syncDiff?.conflicts.length || 0})`,
      bgClass: 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700',
      textClass: 'text-rose-800 dark:text-rose-200',
    },
    AUTH_FAILED: {
      label: 'Falha de autorização',
      bgClass: 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700',
      textClass: 'text-rose-800 dark:text-rose-200',
    },
  };

  const activeBadge = statusBadgeMeta[visualStatus];

  return (
    <div className="space-y-4 min-w-0 animate-fadeIn">
      {/* Top Unified Header & Auth Status */}
      <section className="sf-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <span className="sf-icon-badge shrink-0 !w-11 !h-11">
              <FileSpreadsheet size={20} strokeWidth={2} />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base sm:text-xl font-extrabold text-[var(--text-primary)] truncate">
                  Central de Planilhas Google
                </h2>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${activeBadge.bgClass} ${activeBadge.textClass}`}
                >
                  {readingSheet && <Loader2 size={12} className="animate-spin" />}
                  {activeBadge.label}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-0.5">
                Editor em nuvem, leitura por intervalos, importação/exportação e sincronização bidirecional CPF/CNPJ.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Scope Segregation Selector */}
            <div
              className="inline-flex rounded-[var(--sf-btn-radius,10px)] border border-[var(--border-default)] bg-[var(--sf-surface-muted)] p-0.5"
              role="group"
              aria-label="Titularidade ativa"
            >
              {(['CONSOLIDATED', 'CPF', 'CNPJ'] as EntityScope[]).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => setEntityFilter(sc)}
                  className={`min-h-9 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                    entityFilter === sc
                      ? 'bg-[var(--sf-card-bg)] text-[var(--text-primary)] shadow-2xs border border-[var(--border-default)]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {sc === 'CONSOLIDATED' ? 'Geral' : sc}
                </button>
              ))}
            </div>

            {!authSnapshot.hasToken ? (
              <GoogleSignInButton
                onClick={handleAuthConnect}
                disabled={busy}
                label="Conectar Google Drive & Sheets"
              />
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleAuthConnect}
                  disabled={busy}
                  className="min-h-10 px-3 rounded-[var(--sf-btn-radius,10px)] border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw size={13} className={busy ? 'animate-spin' : ''} />
                  <span className="hidden sm:inline">Renovar acesso</span>
                </button>
                <button
                  type="button"
                  onClick={handleAuthDisconnect}
                  disabled={busy}
                  className="min-h-10 px-3 rounded-[var(--sf-btn-radius,10px)] border border-[var(--border-default)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--color-danger)] cursor-pointer"
                >
                  Desconectar
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Account, Effective Scope & Folder Binding Context */}
        {(authSnapshot.hasToken || driveBinding.googleAccountEmail || driveBinding.folderId) && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--border-default)] text-[11px] text-[var(--text-secondary)]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
              <span>
                Google:{' '}
                <strong className="text-[var(--text-primary)]">
                  {authSnapshot.googleEmail || driveBinding.googleAccountEmail || 'Não autenticado'}
                </strong>
              </span>
              {authSnapshot.hasToken && (
                <span>
                  Escopo:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {authSnapshot.hasDriveReadonly
                      ? 'drive.readonly (leitura de pastas)'
                      : 'drive.file (via Google Picker)'}
                  </strong>
                </span>
              )}
              {driveBinding.folderId && (
                <span className="truncate max-w-[260px]">
                  Pasta:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {driveBinding.folderLabel || driveBinding.folderId}
                  </strong>
                </span>
              )}
              {driveBinding.lastSuccessfulSync && (
                <span>
                  Último acesso:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {new Date(driveBinding.lastSuccessfulSync).toLocaleString('pt-BR')}
                  </strong>
                </span>
              )}
            </div>
            {driveBinding.folderId && authSnapshot.hasToken && (
              <button
                type="button"
                onClick={() => void handleLoadDriveFolderById(driveBinding.folderId!)}
                disabled={busy}
                className="px-2.5 py-1 rounded-lg border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-[11px] font-bold text-[var(--text-primary)] cursor-pointer disabled:opacity-45"
              >
                Reabrir pasta salva
              </button>
            )}
          </div>
        )}

        {/* Active Sheet Context Strip */}
        {activeMeta && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--border-default)] text-xs">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <FileSpreadsheet size={15} className="text-[var(--icon-primary)] shrink-0" />
              <strong className="text-[var(--text-primary)] truncate max-w-[220px] sm:max-w-md">
                {activeMeta.title}
              </strong>
              <span className="text-[var(--text-secondary)]">
                · Aba: <strong className="text-[var(--text-primary)]">{activeTabTitle}</strong>
              </span>
              {activeDriveMeta?.modifiedTime && (
                <span className="hidden md:inline text-[11px] text-[var(--text-muted)]">
                  · Modificada: {new Date(activeDriveMeta.modifiedTime).toLocaleString('pt-BR')}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {activeMeta.sheets.length > 1 && (
                <select
                  aria-label="Selecionar aba da planilha"
                  value={activeTabTitle}
                  onChange={(e) => void handleSwitchTab(e.target.value)}
                  className="min-h-9 px-2.5 rounded-lg border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-xs font-semibold text-[var(--text-primary)]"
                >
                  {activeMeta.sheets.map((s) => (
                    <option key={s.sheetId} value={s.title}>
                      {s.title}
                    </option>
                  ))}
                </select>
              )}
              <a
                href={
                  activeDriveMeta?.url ||
                  activeMeta.spreadsheetUrl ||
                  `https://docs.google.com/spreadsheets/d/${activeMeta.spreadsheetId}/edit`
                }
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-9 px-2.5 rounded-lg border border-[var(--border-default)] text-xs font-semibold text-[var(--icon-primary)] inline-flex items-center gap-1"
              >
                Abrir no Google <ExternalLink size={12} />
              </a>
            </div>
          </div>
        )}

        {/* Section Tabs (9 Modules — scrollable touch-friendly strip) */}
        <div
          className="flex items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1"
          role="tablist"
          aria-label="Seções da Central de Planilhas Google"
        >
          {HUB_SECTIONS.map((tab) => {
            const Icon = tab.icon;
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSection(tab.id)}
                className={`min-h-[44px] px-3.5 py-2 rounded-[var(--sf-btn-radius,10px)] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                  active
                    ? 'bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] border-transparent shadow-2xs'
                    : 'bg-[var(--sf-card-bg)] text-[var(--text-secondary)] border-[var(--border-default)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon size={14} />
                <span className="sm:hidden">{tab.shortLabel}</span>
                <span className="hidden sm:inline">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Alerts & Feedback Banners */}
      {bannerStatus && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={15} className="shrink-0" />
            <span>{bannerStatus}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerStatus(null)}
            className="text-xs underline cursor-pointer"
          >
            Ocultar
          </button>
        </div>
      )}

      {bannerError && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle size={15} className="shrink-0" />
            <span>{bannerError}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerError(null)}
            className="text-xs underline cursor-pointer"
          >
            Fechar
          </button>
        </div>
      )}

      {externalChangedAlert && (
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 text-xs font-semibold text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle size={15} className="shrink-0" />
            <span>{externalChangedAlert}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setSection('SINCRONIZAR');
              void handleRunSyncCompare();
            }}
            className="min-h-9 px-3 rounded-lg bg-amber-600 text-white text-xs font-bold cursor-pointer"
          >
            Comparar diferenças agora
          </button>
        </div>
      )}

      {/* 1. MINHAS PLANILHAS */}
      {section === 'MINHAS' && (
        <div className="space-y-4">
          <div className="sf-card p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                  Arquivos e Planilhas no Google Drive
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Navegue pelas planilhas autorizadas, use o Google Picker para selecionar novos arquivos ou crie modelos financeiros.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCreateMasterSheet()}
                  disabled={!authSnapshot.hasToken || busy}
                  className="min-h-[44px] px-4 rounded-[var(--sf-btn-radius,10px)] border border-[var(--border-default)] bg-[var(--sf-surface-muted)] text-[var(--text-primary)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                >
                  <FileSpreadsheet size={15} className="text-[var(--icon-primary)]" /> Planilha Mestre
                </button>
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(true)}
                  disabled={!authSnapshot.hasToken || busy}
                  className="min-h-[44px] px-4 rounded-[var(--sf-btn-radius,10px)] bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                >
                  <Plus size={15} /> Nova planilha
                </button>
                <button
                  type="button"
                  onClick={handleOpenPicker}
                  disabled={!authSnapshot.hasToken || busy}
                  className="min-h-[44px] px-4 rounded-[var(--sf-btn-radius,10px)] border border-[var(--border-default)] bg-[var(--sf-surface-muted)] text-[var(--text-primary)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                >
                  <FileSpreadsheet size={15} className="text-[var(--icon-primary)]" /> Google Picker (Arquivos)
                </button>
                <button
                  type="button"
                  onClick={handleOpenFolderPickerAndList}
                  disabled={!authSnapshot.hasToken || busy}
                  className="min-h-[44px] px-4 rounded-[var(--sf-btn-radius,10px)] border border-[var(--border-default)] bg-[var(--sf-surface-muted)] text-[var(--text-primary)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                >
                  <FolderOpen size={15} className="text-[var(--icon-primary)]" /> Selecionar pasta (Picker)
                </button>
                <button
                  type="button"
                  onClick={() => void handleLoadDriveFolderById('root')}
                  disabled={!authSnapshot.hasToken || busy}
                  className="min-h-[44px] px-4 rounded-[var(--sf-btn-radius,10px)] border border-[var(--border-default)] bg-[var(--sf-surface-muted)] text-[var(--text-primary)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                >
                  <HardDrive size={15} className="text-[var(--icon-primary)]" /> Meu Drive (Raiz)
                </button>
              </div>
            </div>

            {folderListing && (
              <div className="p-3 rounded-xl border border-[var(--border-default)] bg-[var(--sf-surface-muted)] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[var(--text-primary)]">
                    Pasta ativa: {folderListing.folderName} ({folderListing.files.length} planilha(s))
                  </span>
                  {folderListing.partialPermissionWarning && (
                    <span className="text-[11px] text-amber-700 dark:text-amber-300">
                      {folderListing.partialPermissionWarning}
                    </span>
                  )}
                </div>
                {folderListing.subfolders.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {folderListing.subfolders.map((sub) => (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => void handleLoadDriveFolderById(sub.id)}
                        disabled={busy}
                        className="px-2.5 py-1 rounded-lg border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-[11px] font-semibold text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <FolderOpen size={12} /> {sub.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {authSnapshot.hasToken && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void refreshDriveFiles(driveSearch, driveFilterKind);
                }}
                className="flex flex-col sm:flex-row gap-2"
              >
                <div className="relative flex-1">
                  <Search
                    size={14}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                  />
                  <input
                    type="text"
                    value={driveSearch}
                    onChange={(e) => setDriveSearch(e.target.value)}
                    placeholder="Buscar planilha por nome no Google Drive..."
                    className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-xs sm:text-sm text-[var(--text-primary)]"
                  />
                </div>
                <select
                  aria-label="Filtrar tipo de arquivo"
                  value={driveFilterKind}
                  onChange={(e) => {
                    const next = e.target.value as 'ALL' | 'SHEETS' | 'EXCEL_CSV';
                    setDriveFilterKind(next);
                    void refreshDriveFiles(driveSearch, next);
                  }}
                  className="min-h-[44px] px-3 rounded-xl border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-xs font-semibold text-[var(--text-primary)]"
                >
                  <option value="ALL">Todos os formatos</option>
                  <option value="SHEETS">Google Sheets nativos</option>
                  <option value="EXCEL_CSV">Excel (.xlsx) &amp; CSV</option>
                </select>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[44px] px-4 rounded-xl bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold cursor-pointer"
                >
                  Buscar no Drive
                </button>
              </form>
            )}

            {driveFiles.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {driveFiles.map((file) => (
                  <div
                    key={file.id}
                    className="p-3 rounded-xl border border-[var(--border-default)] bg-[var(--sf-surface-muted)] flex flex-col justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-display text-xs font-bold text-[var(--text-primary)] line-clamp-2">
                          {file.name}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-[var(--sf-card-bg)] border border-[var(--border-default)] text-[10px] font-bold text-[var(--icon-primary)] shrink-0">
                          {file.mimeType.includes('google-apps') ? 'Sheets' : 'Excel/CSV'}
                        </span>
                      </div>
                      {file.modifiedTime && (
                        <p className="text-[11px] text-[var(--text-muted)] mt-1">
                          Atualizado em {new Date(file.modifiedTime).toLocaleString('pt-BR')}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (file.mimeType === 'application/vnd.google-apps.spreadsheet') {
                            void loadGoogleSpreadsheetById(file.id, undefined, 'VISUALIZAR');
                          } else {
                            setBannerError(
                              'Use o Google Picker ou importe arquivos Excel/CSV diretamente em Extrações Financeiras.'
                            );
                          }
                        }}
                        className="flex-1 min-h-9 px-3 rounded-lg bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold cursor-pointer"
                      >
                        Abrir no app
                      </button>
                      {file.url && (
                        <a
                          href={file.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-w-9 min-h-9 grid place-items-center rounded-lg border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-[var(--icon-primary)]"
                          title="Abrir no Google Drive"
                        >
                          <ExternalLink size={14} />
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Saved Linked Sheets Registry per UID */}
          <div className="sf-card p-4 sm:p-5 space-y-3">
            <h3 className="font-display text-sm sm:text-base font-bold text-[var(--text-primary)]">
              Planilhas vinculadas desta conta ({linkedSheets.length})
            </h3>
            {linkedSheets.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                Nenhuma planilha vinculada ainda. Abra uma planilha por link/ID ou selecione no Google Picker para fixá-la aqui.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {linkedSheets.map((item) => (
                  <div
                    key={item.spreadsheetId}
                    className="p-3.5 rounded-xl border border-[var(--border-default)] bg-[var(--sf-surface-muted)] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-bold text-[var(--text-primary)] truncate">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] truncate">
                        Aba: {item.defaultTab} · Escopo: {item.entityScope}
                        {item.lastSyncedAt
                          ? ` · Sinc: ${new Date(item.lastSyncedAt).toLocaleString('pt-BR')}`
                          : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void loadGoogleSpreadsheetById(
                            item.spreadsheetId,
                            item.defaultTab,
                            'EDITAR'
                          )
                        }
                        className="min-h-10 px-3 rounded-lg bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold cursor-pointer"
                      >
                        Abrir
                      </button>
                      <button
                        type="button"
                        aria-label="Desvincular planilha"
                        onClick={() =>
                          setLinkedSheets(
                            removeLinkedSpreadsheetForUser(item.spreadsheetId, currentUserUid)
                          )
                        }
                        className="min-w-10 min-h-10 grid place-items-center rounded-lg border border-[var(--border-default)] text-[var(--text-muted)] hover:text-[var(--color-danger)] cursor-pointer"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. ABRIR PLANILHA */}
      {section === 'ABRIR' && (
        <div className="sf-card p-4 sm:p-5 space-y-4">
          <div>
            <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
              Abrir Planilha por URL ou ID do Google Sheets
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Cole o endereço completo do navegador ou o identificador da planilha e defina o intervalo inicial de leitura.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-7">
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Link ou ID da planilha Google Sheets
              </label>
              <input
                type="text"
                value={openInput}
                onChange={(e) => setOpenInput(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5.../edit"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-xs sm:text-sm text-[var(--text-primary)]"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Intervalo de leitura (A1)
              </label>
              <input
                type="text"
                value={rangeInput}
                onChange={(e) => setRangeInput(e.target.value)}
                placeholder="A1:Z2000"
                className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-xs sm:text-sm text-[var(--text-primary)]"
              />
            </div>
            <div className="md:col-span-2 flex items-end">
              <button
                type="button"
                disabled={!authSnapshot.hasToken || readingSheet}
                onClick={() => void loadGoogleSpreadsheetById(openInput, undefined, 'VISUALIZAR')}
                className="w-full min-h-[44px] px-4 rounded-xl bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold cursor-pointer disabled:opacity-45"
              >
                {readingSheet ? 'Lendo...' : 'Carregar'}
              </button>
            </div>
          </div>

          {activeMeta && (
            <div className="pt-3 border-t border-[var(--border-default)] space-y-2.5">
              <h4 className="font-display text-sm font-bold text-[var(--text-primary)]">
                Abas detectadas em &quot;{activeMeta.title}&quot; ({activeMeta.sheets.length})
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {activeMeta.sheets.map((tab) => (
                  <button
                    key={tab.sheetId}
                    type="button"
                    onClick={() => void loadGoogleSpreadsheetById(activeMeta.spreadsheetId, tab.title, 'VISUALIZAR')}
                    className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                      activeTabTitle === tab.title
                        ? 'bg-[var(--background-selected)] border-[var(--icon-primary)]'
                        : 'bg-[var(--sf-surface-muted)] border-[var(--border-default)]'
                    }`}
                  >
                    <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                      {tab.title}
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                      Capacidade: {tab.rowCount ?? '?'} lin × {tab.columnCount ?? '?'} col
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. VISUALIZAR DADOS */}
      {section === 'VISUALIZAR' && (
        <div className="sf-card p-4 sm:p-5 space-y-4">
          {!loadedRange ? (
            <div className="py-10 text-center space-y-3">
              <Eye size={34} className="mx-auto text-[var(--text-muted)]" />
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Nenhuma planilha aberta para visualização
              </p>
              <button
                type="button"
                onClick={() => setSection('ABRIR')}
                className="min-h-[44px] px-4 rounded-xl bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold cursor-pointer"
              >
                Abrir planilha agora
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="relative flex-1 max-w-md">
                  <Search
                    size={14}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                  />
                  <input
                    type="text"
                    value={viewSearch}
                    onChange={(e) => {
                      setViewSearch(e.target.value);
                      setViewPage(1);
                    }}
                    placeholder="Filtrar linhas carregadas..."
                    className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-xs text-[var(--text-primary)]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Linhas por página"
                    value={viewPageSize}
                    onChange={(e) => {
                      setViewPageSize(Number(e.target.value));
                      setViewPage(1);
                    }}
                    className="min-h-10 px-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-xs text-[var(--text-primary)]"
                  >
                    <option value={25}>25 / pág</option>
                    <option value={50}>50 / pág</option>
                    <option value={100}>100 / pág</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      activeMeta && void loadGoogleSpreadsheetById(activeMeta.spreadsheetId, activeTabTitle)
                    }
                    className="min-h-10 px-3 rounded-xl border border-[var(--border-default)] text-xs font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw size={13} /> Detectar alterações
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('EDITAR')}
                    className="min-h-10 px-3 rounded-xl bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Pencil size={13} /> Ir para editor
                  </button>
                </div>
              </div>

              {/* Mobile Compact Cards (no squished wide table) */}
              <div className="md:hidden space-y-2">
                {viewerPageRows.map((row: LoadedSheetRow) => (
                  <div
                    key={row.rowNumber1Based}
                    className="p-3 rounded-xl border border-[var(--border-default)] bg-[var(--sf-surface-muted)] space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-[11px] font-bold text-[var(--text-muted)]">
                      <span>Linha {row.rowNumber1Based}</span>
                      <span>ID: {row.rowIdHint}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 text-xs">
                      {row.cells.slice(0, 8).map((cell) => (
                        <div key={cell.a1Ref} className="min-w-0">
                          <span className="text-[10px] text-[var(--text-muted)] block truncate">
                            {loadedRange.headers[cell.col1Based - 1] || cell.colLetter}
                          </span>
                          <span className="font-semibold text-[var(--text-primary)] truncate block">
                            {cell.displayValue || '—'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Full Paginated Table */}
              <div className="hidden md:block overflow-x-auto border border-[var(--border-default)] rounded-xl">
                <table className="sf-table w-full text-left text-xs">
                  <thead>
                    <tr className="bg-[var(--sf-surface-muted)] text-[var(--text-secondary)]">
                      <th className="py-2.5 px-3 font-bold w-14">#</th>
                      {loadedRange.headers.map((h, i) => (
                        <th key={`${h}-${i}`} className="py-2.5 px-3 font-bold whitespace-nowrap">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {viewerPageRows.map((row) => (
                      <tr
                        key={row.rowNumber1Based}
                        className="border-t border-[var(--border-default)] hover:bg-[var(--sf-surface-muted)]/60"
                      >
                        <td className="py-2 px-3 font-mono text-[11px] text-[var(--text-muted)]">
                          {row.rowNumber1Based}
                        </td>
                        {row.cells.map((cell) => (
                          <td
                            key={cell.a1Ref}
                            className="py-2 px-3 max-w-[220px] truncate text-[var(--text-primary)]"
                            title={cell.formulaValue ? `Fórmula: ${cell.formulaValue}` : cell.displayValue}
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="truncate">{cell.displayValue || '—'}</span>
                              {cell.dataType === 'formula' && (
                                <span className="px-1 py-0.2 rounded bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300 text-[9px] font-bold">
                                  fx
                                </span>
                              )}
                            </div>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Pagination Footer */}
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>
                  Mostrando {viewerPageRows.length} de {viewerFilteredRows.length} linha(s) · Página{' '}
                  {viewPage} de {totalViewerPages}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={viewPage <= 1}
                    onClick={() => setViewPage((p) => Math.max(1, p - 1))}
                    className="min-w-10 min-h-10 grid place-items-center rounded-lg border border-[var(--border-default)] disabled:opacity-40 cursor-pointer"
                    aria-label="Página anterior"
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <button
                    type="button"
                    disabled={viewPage >= totalViewerPages}
                    onClick={() => setViewPage((p) => Math.min(totalViewerPages, p + 1))}
                    className="min-w-10 min-h-10 grid place-items-center rounded-lg border border-[var(--border-default)] disabled:opacity-40 cursor-pointer"
                    aria-label="Próxima página"
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* 4. EDITAR PLANILHA */}
      {section === 'EDITAR' && (
        <div className="space-y-4">
          {!loadedRange || !activeMeta ? (
            <div className="sf-card py-10 px-4 text-center space-y-3">
              <Pencil size={34} className="mx-auto text-[var(--text-muted)]" />
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Abra uma planilha Google Sheets para habilitar a edição direta no app.
              </p>
              <button
                type="button"
                onClick={() => setSection('ABRIR')}
                className="min-h-[44px] px-4 rounded-xl bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold cursor-pointer"
              >
                Abrir planilha
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Editor Main Canvas */}
              <div className="lg:col-span-9 sf-card p-4 space-y-3 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-default)]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleInsertEmptyRow}
                      disabled={busy}
                      className="min-h-10 px-3 rounded-xl border border-[var(--border-default)] text-xs font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus size={14} /> Inserir linha
                    </button>
                    <button
                      type="button"
                      onClick={handleAddColumn}
                      disabled={busy}
                      className="min-h-10 px-3 rounded-xl border border-[var(--border-default)] text-xs font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Columns size={14} /> Nova coluna
                    </button>
                    <button
                      type="button"
                      onClick={undoLastLocalEdit}
                      disabled={pendingEdits.length === 0 || busy}
                      className="min-h-10 px-3 rounded-xl border border-[var(--border-default)] text-xs font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                    >
                      <RotateCcw size={14} /> Desfazer ({pendingEdits.length})
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={pendingEdits.length === 0 || busy}
                    onClick={() => setConfirmPushOpen(true)}
                    className="min-h-[44px] px-4 rounded-xl bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                  >
                    <Save size={14} /> Salvar {pendingEdits.length} alteração(ões) no Sheets
                  </button>
                </div>

                {/* Desktop Formula / Active Cell Bar */}
                {selectedCell && (
                  <div className="hidden md:flex items-center gap-2 p-2.5 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--border-default)]">
                    <span className="px-2.5 py-1 rounded-lg bg-[var(--sf-card-bg)] border border-[var(--border-default)] font-mono text-xs font-bold text-[var(--icon-primary)]">
                      {columnIndexToLetter(selectedCell.col)}
                      {selectedCell.row + 1}
                    </span>
                    <input
                      type="text"
                      value={cellDraftValue}
                      onChange={(e) => setCellDraftValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          applyLocalCellDraft(selectedCell.row, selectedCell.col, cellDraftValue);
                        }
                      }}
                      className="flex-1 min-h-9 px-3 rounded-lg border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-xs text-[var(--text-primary)]"
                      aria-label="Valor da célula selecionada"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        applyLocalCellDraft(selectedCell.row, selectedCell.col, cellDraftValue)
                      }
                      className="min-h-9 px-3 rounded-lg bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold cursor-pointer"
                    >
                      Aplicar célula
                    </button>
                  </div>
                )}

                {/* Mobile Touch Row Cards -> Opens Mobile Row Edit Modal */}
                <div className="md:hidden space-y-2">
                  {editableMatrix.slice(0, 60).map((rowArr, rIdx) => (
                    <div
                      key={rIdx}
                      className="p-3 rounded-xl border border-[var(--border-default)] bg-[var(--sf-surface-muted)] flex items-center justify-between gap-2"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setMobileEditRowIdx(rIdx);
                          setMobileRowDraft([...rowArr]);
                        }}
                        className="flex-1 min-h-[44px] text-left min-w-0 cursor-pointer"
                      >
                        <div className="text-[11px] font-bold text-[var(--text-muted)]">
                          Linha {rIdx + 1} {rIdx === 0 ? '(Cabeçalho)' : ''}
                        </div>
                        <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                          {rowArr.slice(0, 4).filter(Boolean).join(' · ') || '(Linha vazia)'}
                        </div>
                      </button>
                      {rIdx > 0 && (
                        <button
                          type="button"
                          onClick={() => setPendingDeleteRowIdx1(rIdx + 1)}
                          className="min-w-10 min-h-10 grid place-items-center rounded-lg border border-[var(--border-default)] text-rose-600 cursor-pointer"
                          aria-label={`Remover linha ${rIdx + 1}`}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                {/* Desktop Interactive Grid */}
                <div className="hidden md:block overflow-x-auto max-h-[480px] border border-[var(--border-default)] rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="sticky top-0 z-10 bg-[var(--sf-surface-muted)]">
                      <tr>
                        <th className="py-2 px-2.5 font-bold text-[var(--text-muted)] border-b border-r border-[var(--border-default)] w-12">
                          #
                        </th>
                        {(editableMatrix[0] || []).map((_, colIdx) => (
                          <th
                            key={colIdx}
                            className="py-2 px-3 font-bold text-[var(--text-secondary)] border-b border-r border-[var(--border-default)] min-w-[130px]"
                          >
                            {columnIndexToLetter(colIdx)}
                          </th>
                        ))}
                        <th className="py-2 px-2.5 font-bold text-right border-b border-[var(--border-default)]">
                          Ação
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {editableMatrix.slice(0, 120).map((rowArr, rIdx) => (
                        <tr
                          key={rIdx}
                          className={
                            rIdx === 0
                              ? 'bg-[var(--sf-surface-muted)]/70 font-bold'
                              : 'hover:bg-[var(--sf-surface-muted)]/40'
                          }
                        >
                          <td className="py-1.5 px-2.5 font-mono text-[11px] text-[var(--text-muted)] border-b border-r border-[var(--border-default)]">
                            {rIdx + 1}
                          </td>
                          {rowArr.map((val, cIdx) => {
                            const isSel =
                              selectedCell?.row === rIdx && selectedCell?.col === cIdx;
                            const isDirty = pendingEdits.some(
                              (e) => e.row1Based === rIdx + 1 && e.col1Based === cIdx + 1
                            );
                            return (
                              <td
                                key={cIdx}
                                onClick={() => selectEditorCell(rIdx, cIdx)}
                                className={`p-0 border-b border-r border-[var(--border-default)] cursor-pointer ${
                                  isSel
                                    ? 'ring-2 ring-inset ring-[var(--icon-primary)] bg-[var(--background-selected)]'
                                    : isDirty
                                      ? 'bg-amber-50 dark:bg-amber-950/35'
                                      : ''
                                }`}
                              >
                                <input
                                  type="text"
                                  value={val}
                                  onFocus={() => selectEditorCell(rIdx, cIdx)}
                                  onChange={(e) => {
                                    setCellDraftValue(e.target.value);
                                    applyLocalCellDraft(rIdx, cIdx, e.target.value);
                                  }}
                                  className="w-full px-2.5 py-2 bg-transparent text-xs text-[var(--text-primary)] outline-none"
                                />
                              </td>
                            );
                          })}
                          <td className="py-1 px-2 text-right border-b border-[var(--border-default)]">
                            {rIdx > 0 && (
                              <button
                                type="button"
                                onClick={() => setPendingDeleteRowIdx1(rIdx + 1)}
                                className="p-1.5 text-[var(--text-muted)] hover:text-rose-600 cursor-pointer"
                                title="Excluir linha com confirmação"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Desktop Side Properties Panel */}
              <aside className="lg:col-span-3 sf-card p-4 space-y-3">
                <h4 className="font-display text-sm font-bold text-[var(--text-primary)]">
                  Propriedades &amp; Segurança
                </h4>
                <div className="space-y-2 text-xs text-[var(--text-secondary)]">
                  <div className="p-2.5 rounded-xl bg-[var(--sf-surface-muted)]">
                    <span className="block text-[10px] uppercase text-[var(--text-muted)]">
                      Aba ativa
                    </span>
                    <strong className="text-[var(--text-primary)]">{activeTabTitle}</strong>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[var(--sf-surface-muted)]">
                    <span className="block text-[10px] uppercase text-[var(--text-muted)]">
                      Edições pendentes
                    </span>
                    <strong className="text-[var(--text-primary)]">
                      {pendingEdits.length} célula(s)
                    </strong>
                  </div>
                  <label className="flex items-start gap-2 pt-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createBackupBeforeWrite}
                      onChange={(e) => setCreateBackupBeforeWrite(e.target.checked)}
                      className="mt-0.5 accent-emerald-600"
                    />
                    <span className="text-[11px] leading-snug">
                      Criar cópia de backup no Google Drive antes de gravar alterações.
                    </span>
                  </label>
                </div>
              </aside>
            </div>
          )}
        </div>
      )}

      {/* 5. IMPORTAR DADOS */}
      {section === 'IMPORTAR' && (
        <div className="sf-card p-4 sm:p-5 space-y-4">
          <div>
            <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
              Importar da Planilha Aberta para o Sávio Finanças
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Associe a planilha à titularidade exata (CPF ou CNPJ), valide duplicidades e confirme antes de alterar seus saldos.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Titularidade de destino (obrigatória)
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(['CPF', 'CNPJ'] as EntityId[]).map((ent) => (
                  <button
                    key={ent}
                    type="button"
                    onClick={() => setImportEntity(ent)}
                    className={`min-h-[44px] rounded-xl text-xs font-bold border cursor-pointer ${
                      importEntity === ent
                        ? 'bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] border-transparent'
                        : 'border-[var(--border-default)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {ent === 'CPF' ? 'Pessoal · CPF' : 'Empresa · CNPJ'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Conta bancária de destino ({importEntity})
              </label>
              <select
                value={importTargetAccountId}
                onChange={(e) => setImportTargetAccountId(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-xs sm:text-sm font-semibold text-[var(--text-primary)]"
              >
                {activeAccountsForImport.length === 0 ? (
                  <option value="">Nenhuma conta {importEntity} cadastrada</option>
                ) : (
                  activeAccountsForImport.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.institutionName} · {a.accountName} ({a.entityId})
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          {importResultMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-700 text-xs font-bold text-emerald-800 dark:text-emerald-200">
              {importResultMsg}
            </div>
          )}

          {!loadedRange ? (
            <p className="text-xs text-[var(--text-secondary)]">
              Abra uma planilha em &quot;Minhas planilhas&quot; ou &quot;Abrir planilha&quot; para gerar a prévia de importação.
            </p>
          ) : (
            <div className="space-y-3">
              <div className="text-xs text-[var(--text-secondary)]">
                Lançamentos mapeados na aba <strong>{activeTabTitle}</strong>:{' '}
                <strong>{importPreviewRows.length}</strong> · Prontos (não duplicados):{' '}
                <strong className="text-[var(--sf-positive)]">
                  {importPreviewRows.filter((r) => r.selected && !r.hasValidationError).length}
                </strong>
              </div>
              <div className="max-h-72 overflow-y-auto border border-[var(--border-default)] rounded-xl divide-y divide-[var(--border-default)]">
                {importPreviewRows.slice(0, 40).map((row) => (
                  <div
                    key={row.rowId}
                    className="p-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-[var(--text-primary)] truncate">
                        {row.description}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        {row.date} · {row.category}
                        {row.isDuplicate ? ' · Duplicada (protegida)' : ''}
                      </div>
                    </div>
                    <strong
                      className={`font-money shrink-0 ${
                        row.direction === 'INCOME'
                          ? 'text-[var(--sf-positive)]'
                          : 'text-[var(--sf-negative)]'
                      }`}
                    >
                      {formatarValor(row.amount, hideValues)}
                    </strong>
                  </div>
                ))}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={
                    importPreviewRows.filter((r) => r.selected && !r.hasValidationError).length === 0
                  }
                  onClick={() => setConfirmImportOpen(true)}
                  className="min-h-[44px] px-5 rounded-xl bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold disabled:opacity-45 cursor-pointer"
                >
                  Revisar e confirmar importação ({importEntity})
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 6. EXPORTAR DADOS */}
      {section === 'EXPORTAR' && (
        <div className="sf-card p-4 sm:p-5 space-y-4">
          <div>
            <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
              Exportar Módulos Financeiros e Backups para Drive / Sheets / Excel
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Selecione o módulo e a titularidade ({entityFilter}). Todas as fórmulas perigosas são neutralizadas automaticamente.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            {SHEET_MODULE_TEMPLATES.map((tpl) => {
              const active = exportModule === tpl.key;
              return (
                <button
                  key={tpl.key}
                  type="button"
                  onClick={() => setExportModule(tpl.key)}
                  className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--background-selected)] border-[var(--icon-primary)]'
                      : 'bg-[var(--sf-surface-muted)] border-[var(--border-default)]'
                  }`}
                >
                  <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                    {tpl.label}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)] line-clamp-2 mt-0.5">
                    {tpl.description}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border-default)]">
            <button
              type="button"
              onClick={handleDownloadLocalXlsx}
              className="min-h-[44px] px-4 rounded-xl border border-[var(--border-default)] bg-[var(--sf-surface-muted)] text-xs font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download size={14} /> Baixar Excel (.xlsx)
            </button>
            <button
              type="button"
              disabled={!authSnapshot.hasToken || busy}
              onClick={() => setPendingExportAction('NEW_SHEET')}
              className="min-h-[44px] px-4 rounded-xl bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
            >
              <Sparkles size={14} /> Criar planilha no Google Sheets
            </button>
            <button
              type="button"
              disabled={!authSnapshot.hasToken || busy}
              onClick={() => setPendingExportAction('DRIVE_XLSX')}
              className="min-h-[44px] px-4 rounded-xl border border-[var(--border-default)] text-xs font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
            >
              <Cloud size={14} className="text-[var(--icon-primary)]" /> Salvar Excel na pasta do Drive
            </button>
            <button
              type="button"
              disabled={!authSnapshot.hasToken || busy}
              onClick={() => setPendingExportAction('DRIVE_JSON')}
              className="min-h-[44px] px-4 rounded-xl border border-[var(--border-default)] text-xs font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
            >
              <HardDrive size={14} className="text-[var(--icon-primary)]" /> Backup completo JSON no Drive
            </button>
          </div>
        </div>
      )}

      {/* 7. SINCRONIZAÇÃO BIDIRECIONAL & CONFLITOS */}
      {section === 'SINCRONIZAR' && (
        <div className="space-y-4">
          <div className="sf-card p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                  Sincronização Bidirecional com Controle de Conflitos
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Compare o estado do Sávio Finanças ({entityFilter}) com a aba ativa do Google Sheets antes de aplicar qualquer alteração.
                </p>
              </div>
              <button
                type="button"
                disabled={!authSnapshot.hasToken || !activeMeta || readingSheet}
                onClick={handleRunSyncCompare}
                className="min-h-[44px] px-4 rounded-xl bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
              >
                <RefreshCw size={14} className={readingSheet ? 'animate-spin' : ''} /> Comparar App vs Planilha
              </button>
            </div>

            {syncDiff && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
                  <div className="p-3 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--border-default)]">
                    <span className="text-[10px] text-[var(--text-muted)] block">Novas na Planilha</span>
                    <strong className="font-money text-base text-[var(--text-primary)]">
                      {syncDiff.newRemote.length}
                    </strong>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--border-default)]">
                    <span className="text-[10px] text-[var(--text-muted)] block">Editadas na Planilha</span>
                    <strong className="font-money text-base text-[var(--text-primary)]">
                      {syncDiff.modifiedRemote.length}
                    </strong>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--border-default)]">
                    <span className="text-[10px] text-[var(--text-muted)] block">Novas no App</span>
                    <strong className="font-money text-base text-[var(--text-primary)]">
                      {syncDiff.newLocal.length}
                    </strong>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--border-default)]">
                    <span className="text-[10px] text-[var(--text-muted)] block">Editadas no App</span>
                    <strong className="font-money text-base text-[var(--text-primary)]">
                      {syncDiff.modifiedLocal.length}
                    </strong>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--border-default)]">
                    <span className="text-[10px] text-[var(--text-muted)] block">Conflitos</span>
                    <strong
                      className={`font-money text-base ${
                        syncDiff.conflicts.length > 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-[var(--sf-positive)]'
                      }`}
                    >
                      {syncDiff.conflicts.length}
                    </strong>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--border-default)]">
                    <span className="text-[10px] text-[var(--text-muted)] block">Idênticas</span>
                    <strong className="font-money text-base text-[var(--sf-positive)]">
                      {syncDiff.unchangedCount}
                    </strong>
                  </div>
                </div>

                {/* Action buttons for Flow A and Flow B */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border-default)]">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmFlowAOpen(true)}
                    className="min-h-[44px] px-4 rounded-xl bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ArrowDownToLine size={14} /> Fluxo A: Aplicar Planilha → App
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmFlowBOpen(true)}
                    className="min-h-[44px] px-4 rounded-xl border border-[var(--border-default)] bg-[var(--sf-surface-muted)] text-[var(--text-primary)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ArrowUpFromLine size={14} /> Fluxo B: Enviar App → Google Sheets
                  </button>
                </div>

                {/* Conflict Resolution Cards */}
                {syncDiff.conflicts.length > 0 && (
                  <div className="space-y-3 pt-2">
                    <h4 className="font-display text-sm font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                      <GitMerge size={16} /> Resolver conflitos detectados ({syncDiff.conflicts.length})
                    </h4>
                    {syncDiff.conflicts.map((conflict) => {
                      const decision = conflictDecisions[conflict.id];
                      return (
                        <div
                          key={conflict.id}
                          className="p-3.5 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50/40 dark:bg-rose-950/20 space-y-2.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <strong className="text-[var(--text-primary)]">
                              ID: {conflict.id} · {conflict.reason}
                            </strong>
                            {decision && (
                              <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-bold text-[10px]">
                                Escolha: {decision.choice}
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                            <div className="p-2.5 rounded-lg bg-[var(--sf-card-bg)] border border-[var(--border-default)]">
                              <span className="text-[10px] font-bold uppercase text-[var(--text-muted)] block">
                                Versão no Sávio Finanças
                              </span>
                              <div className="font-bold text-[var(--text-primary)] mt-0.5">
                                {conflict.appRow?.description}
                              </div>
                              <div className="text-[11px] text-[var(--text-secondary)]">
                                {conflict.appRow?.date} · {conflict.appRow?.category} · R${' '}
                                {conflict.appRow?.amount.toFixed(2)} · {conflict.appRow?.entityId}
                              </div>
                            </div>
                            <div className="p-2.5 rounded-lg bg-[var(--sf-card-bg)] border border-[var(--border-default)]">
                              <span className="text-[10px] font-bold uppercase text-[var(--text-muted)] block">
                                Versão no Google Sheets
                              </span>
                              <div className="font-bold text-[var(--text-primary)] mt-0.5">
                                {conflict.remoteRow?.description}
                              </div>
                              <div className="text-[11px] text-[var(--text-secondary)]">
                                {conflict.remoteRow?.date} · {conflict.remoteRow?.category} · R${' '}
                                {conflict.remoteRow?.amount.toFixed(2)} · {conflict.remoteRow?.entityId || 'CPF'}
                              </div>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => handleSetConflictChoice(conflict.id, 'KEEP_APP')}
                              className={`min-h-9 px-3 rounded-lg border text-xs font-bold cursor-pointer ${
                                decision?.choice === 'KEEP_APP'
                                  ? 'bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] border-transparent'
                                  : 'border-[var(--border-default)] text-[var(--text-primary)]'
                              }`}
                            >
                              Manter App
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSetConflictChoice(conflict.id, 'KEEP_SHEET')}
                              className={`min-h-9 px-3 rounded-lg border text-xs font-bold cursor-pointer ${
                                decision?.choice === 'KEEP_SHEET'
                                  ? 'bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] border-transparent'
                                  : 'border-[var(--border-default)] text-[var(--text-primary)]'
                              }`}
                            >
                              Manter Planilha
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setMergingConflictId(conflict.id);
                                setMergeDraftRow({
                                  ...(conflict.appRow || conflict.remoteRow!),
                                });
                              }}
                              className={`min-h-9 px-3 rounded-lg border text-xs font-bold cursor-pointer ${
                                decision?.choice === 'MANUAL_MERGE'
                                  ? 'bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] border-transparent'
                                  : 'border-[var(--border-default)] text-[var(--text-primary)]'
                              }`}
                            >
                              Mesclar campos manualmente
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Remote changes checklist */}
                {(syncDiff.newRemote.length > 0 || syncDiff.modifiedRemote.length > 0) && (
                  <div className="space-y-2 pt-2">
                    <h4 className="font-display text-xs font-bold uppercase text-[var(--text-muted)]">
                      Alterações vindas da planilha para revisão
                    </h4>
                    <div className="max-h-64 overflow-y-auto border border-[var(--border-default)] rounded-xl divide-y divide-[var(--border-default)]">
                      {[...syncDiff.newRemote, ...syncDiff.modifiedRemote].map((item) => (
                        <label
                          key={item.id}
                          className="p-2.5 flex items-center justify-between gap-2 text-xs cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              disabled={Boolean(item.entityMismatch)}
                              checked={Boolean(selectedPullIds[item.id])}
                              onChange={(e) =>
                                setSelectedPullIds((prev) => ({
                                  ...prev,
                                  [item.id]: e.target.checked,
                                }))
                              }
                              className="w-4 h-4 accent-emerald-600"
                            />
                            <div className="min-w-0">
                              <div className="font-bold text-[var(--text-primary)] truncate">
                                {item.remoteRow?.description}
                              </div>
                              <div className="text-[11px] text-[var(--text-secondary)]">
                                {item.kind === 'NEW_REMOTE' ? 'Nova linha' : 'Modificada'} ·{' '}
                                {item.remoteRow?.date}
                                {item.entityMismatch
                                  ? ` · Bloqueada por divergência CPF/CNPJ`
                                  : ''}
                              </div>
                            </div>
                          </div>
                          <strong className="font-money shrink-0 text-[var(--text-primary)]">
                            {formatarValor(Math.abs(item.remoteRow?.amount || 0), hideValues)}
                          </strong>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* 8. HISTÓRICO DE ALTERAÇÕES */}
      {section === 'HISTORICO' && (
        <div className="sf-card p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                Histórico de Alterações e Sincronizações ({historyEntries.length})
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Registro isolado por usuário de aberturas, edições em lote, sincronizações e backups.
              </p>
            </div>
            {historyEntries.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearHistoryOpen(true)}
                className="min-h-10 px-3 rounded-xl border border-[var(--border-default)] text-xs font-semibold text-[var(--text-secondary)] hover:text-rose-600 cursor-pointer"
              >
                Limpar histórico
              </button>
            )}
          </div>

          {historyEntries.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)] py-6 text-center">
              Nenhuma operação registrada ainda para esta conta.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-default)] border border-[var(--border-default)] rounded-xl overflow-hidden">
              {historyEntries.map((entry) => (
                <div
                  key={entry.id}
                  className="p-3 bg-[var(--sf-card-bg)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-[var(--sf-surface-muted)] font-bold text-[10px] text-[var(--icon-primary)]">
                        {entry.operation}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          entry.status === 'SUCCESS'
                            ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                            : 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {entry.status}
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {new Date(entry.timestamp).toLocaleString('pt-BR')}
                      </span>
                    </div>
                    <div className="font-semibold text-[var(--text-primary)] mt-1">
                      {entry.summary}
                    </div>
                    {entry.errorDetail && (
                      <div className="text-[11px] text-rose-600 dark:text-rose-300 mt-0.5">
                        {entry.errorDetail}
                      </div>
                    )}
                  </div>
                  <span className="text-[11px] font-mono text-[var(--text-secondary)] shrink-0">
                    {entry.rowsAffected} reg.
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 9. AUDITORIA E INTEGRIDADE */}
      {section === 'AUDITORIA' && (
        <div className="sf-card p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                Auditoria, Segurança e Integridade Financeira
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Verificações em tempo real de tokens em memória, fórmulas maliciosas, duplicidades e separação CPF/CNPJ.
              </p>
            </div>
            <span
              className={`px-3 py-1 rounded-full text-xs font-bold ${
                integrityAudit.passed && tokenSecurityCheck.clean
                  ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                  : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
              }`}
            >
              {integrityAudit.passed && tokenSecurityCheck.clean ? 'Aprovado' : 'Atenção requerida'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--border-default)]">
              <span className="text-[11px] text-[var(--text-muted)] block">Armazenamento de Token</span>
              <strong className="text-[var(--sf-positive)] text-sm">
                {tokenSecurityCheck.clean ? '100% em Memória' : 'Chave legada limpa'}
              </strong>
            </div>
            <div className="p-3.5 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--border-default)]">
              <span className="text-[11px] text-[var(--text-muted)] block">Alertas de Fórmula</span>
              <strong className="text-sm text-[var(--text-primary)]">
                {integrityAudit.formulaSecurityAlerts.length}
              </strong>
            </div>
            <div className="p-3.5 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--border-default)]">
              <span className="text-[11px] text-[var(--text-muted)] block">Duplicidades na Planilha</span>
              <strong className="text-sm text-[var(--text-primary)]">
                {integrityAudit.duplicateIdsInSheet.length}
              </strong>
            </div>
            <div className="p-3.5 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--border-default)]">
              <span className="text-[11px] text-[var(--text-muted)] block">
                Lançamentos no App ({entityFilter})
              </span>
              <strong className="text-sm font-money text-[var(--text-primary)]">
                {integrityAudit.appTransactionCount} ·{' '}
                {formatarValor(integrityAudit.appConfirmedNetAmount, hideValues)}
              </strong>
            </div>
          </div>

          {(integrityAudit.formulaSecurityAlerts.length > 0 ||
            integrityAudit.entityScopeWarnings.length > 0 ||
            integrityAudit.invalidValueCells.length > 0) && (
            <div className="p-3.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/40 text-xs space-y-1">
              <strong className="text-amber-900 dark:text-amber-200 block">
                Ocorrências detectadas na planilha aberta:
              </strong>
              {[
                ...integrityAudit.formulaSecurityAlerts,
                ...integrityAudit.entityScopeWarnings,
                ...integrityAudit.invalidValueCells,
              ].map((msg, i) => (
                <div key={i} className="text-amber-800 dark:text-amber-200">
                  • {msg}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {section === 'EXCEL_INTELIGENTE' && <ExcelInteligentePanel />}

      {/* MODALS / CONFIRMATION SHEETS */}
      {/* 1. Create Spreadsheet Modal */}
      <Sheet
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        title="Criar nova planilha no Google Sheets"
        subtitle="Escolha um modelo financeiro pronto ou comece uma planilha em branco."
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Título da planilha
            </label>
            <input
              type="text"
              value={newSheetTitle}
              onChange={(e) => setNewSheetTitle(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-sm text-[var(--text-primary)]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Modelo inicial ({entityFilter})
            </label>
            <select
              value={newSheetModule}
              onChange={(e) =>
                setNewSheetModule(e.target.value as FinancialSheetModuleKey | 'BLANK')
              }
              className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-sm text-[var(--text-primary)]"
            >
              <option value="BLANK">Planilha em branco com cabeçalho padrão</option>
              {SHEET_MODULE_TEMPLATES.map((tpl) => (
                <option key={tpl.key} value={tpl.key}>
                  {tpl.label} (preenchida com seus dados)
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={saveNewInBackupFolder}
              onChange={(e) => setSaveNewInBackupFolder(e.target.checked)}
              className="accent-emerald-600"
            />
            <span>Organizar na pasta &quot;Sávio Finanças Planilhas&quot; no Drive</span>
          </label>
          <div className="flex gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setCreateModalOpen(false)}
              className="flex-1 min-h-11 rounded-xl border border-[var(--border-default)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleCreateSpreadsheetConfirm}
              disabled={busy}
              className="flex-[1.4] min-h-11 rounded-xl bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold cursor-pointer"
            >
              Confirmar criação no Google
            </button>
          </div>
        </div>
      </Sheet>

      {/* 2. Mobile Row Editor Modal */}
      <Sheet
        open={mobileEditRowIdx !== null}
        onClose={() => setMobileEditRowIdx(null)}
        title={`Editar linha ${(mobileEditRowIdx ?? 0) + 1}`}
        subtitle={`Aba: ${activeTabTitle}`}
      >
        {mobileEditRowIdx !== null && (
          <div className="space-y-3">
            {mobileRowDraft.map((val, cIdx) => (
              <div key={cIdx}>
                <label className="block text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                  {loadedRange?.headers[cIdx] || `Coluna ${columnIndexToLetter(cIdx)}`}
                </label>
                <input
                  type="text"
                  value={val}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setMobileRowDraft((prev) =>
                      prev.map((item, idx) => (idx === cIdx ? nextVal : item))
                    );
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-sm text-[var(--text-primary)]"
                />
              </div>
            ))}
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setMobileEditRowIdx(null)}
                className="flex-1 min-h-11 rounded-xl border border-[var(--border-default)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  mobileRowDraft.forEach((nextVal, cIdx) => {
                    applyLocalCellDraft(mobileEditRowIdx, cIdx, nextVal);
                  });
                  setMobileEditRowIdx(null);
                }}
                className="flex-[1.5] min-h-11 rounded-xl bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold cursor-pointer"
              >
                Aplicar na fila local
              </button>
            </div>
          </div>
        )}
      </Sheet>

      {/* 3. Confirm Push Cell Edits */}
      <Sheet
        open={confirmPushOpen}
        onClose={() => setConfirmPushOpen(false)}
        title="Confirmar alterações no Google Sheets"
        subtitle={activeMeta?.title}
      >
        <div className="space-y-4">
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
            <ShieldAlert size={16} className="shrink-0 mt-0.5" />
            <span>
              Você está prestes a gravar <strong>{pendingEdits.length}</strong> alteração(ões) diretamente na aba <strong>{activeTabTitle}</strong> da sua planilha no Google Sheets.
            </span>
          </div>
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => setConfirmPushOpen(false)}
              className="flex-1 min-h-11 rounded-xl border border-[var(--border-default)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirmPushCellEdits}
              className="flex-[1.5] min-h-11 rounded-xl bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold cursor-pointer"
            >
              Sim, gravar no Google Sheets
            </button>
          </div>
        </div>
      </Sheet>

      {/* 4. Confirm Delete Row */}
      <Sheet
        open={pendingDeleteRowIdx1 !== null}
        onClose={() => setPendingDeleteRowIdx1(null)}
        title="Confirmar exclusão de linha"
        subtitle={`Linha ${pendingDeleteRowIdx1 ?? ''} · ${activeTabTitle}`}
      >
        <div className="space-y-4">
          <p className="text-xs sm:text-sm text-[var(--text-primary)]">
            Deseja remover permanentemente a <strong>linha {pendingDeleteRowIdx1}</strong> da planilha no Google Sheets? Esta ação altera o arquivo remoto.
          </p>
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => setPendingDeleteRowIdx1(null)}
              className="flex-1 min-h-11 rounded-xl border border-[var(--border-default)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirmDeleteRow}
              className="flex-[1.4] min-h-11 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
            >
              Confirmar exclusão da linha
            </button>
          </div>
        </div>
      </Sheet>

      {/* 5. Confirm Module Import */}
      <Sheet
        open={confirmImportOpen}
        onClose={() => setConfirmImportOpen(false)}
        title="Confirmar importação para o financeiro"
        subtitle={`Titularidade: ${importEntity}`}
      >
        <div className="space-y-4">
          <p className="text-xs sm:text-sm text-[var(--text-primary)]">
            Confirmar gravação dos lançamentos selecionados ({importEntity}) na conta bancária escolhida? Um ponto de restauração automático será criado antes da importação.
          </p>
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => setConfirmImportOpen(false)}
              className="flex-1 min-h-11 rounded-xl border border-[var(--border-default)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
            >
              Revisar
            </button>
            <button
              type="button"
              onClick={handleCommitModuleImport}
              className="flex-[1.5] min-h-11 rounded-xl bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold cursor-pointer"
            >
              Confirmar importação
            </button>
          </div>
        </div>
      </Sheet>

      {/* 6. Confirm Export to Drive / Sheets */}
      <Sheet
        open={pendingExportAction !== null}
        onClose={() => setPendingExportAction(null)}
        title="Confirmar envio para o Google"
        subtitle={`Módulo: ${exportModule} · Escopo: ${entityFilter}`}
      >
        <div className="space-y-4">
          <p className="text-xs sm:text-sm text-[var(--text-primary)]">
            {pendingExportAction === 'NEW_SHEET'
              ? `Deseja criar uma nova planilha no Google Sheets com os dados de "${exportModule}" (${entityFilter})?`
              : pendingExportAction === 'DRIVE_XLSX'
                ? `Deseja enviar o relatório Excel (.xlsx) de "${exportModule}" para a pasta de backups no Google Drive?`
                : 'Deseja salvar o backup completo JSON do Sávio Finanças no seu Google Drive?'}
          </p>
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => setPendingExportAction(null)}
              className="flex-1 min-h-11 rounded-xl border border-[var(--border-default)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirmExportAction}
              className="flex-[1.5] min-h-11 rounded-xl bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold cursor-pointer"
            >
              Confirmar envio
            </button>
          </div>
        </div>
      </Sheet>

      {/* 7. Confirm Flow A Pull */}
      <Sheet
        open={confirmFlowAOpen}
        onClose={() => setConfirmFlowAOpen(false)}
        title="Confirmar Fluxo A (Google Sheets → App)"
        subtitle={activeMeta?.title}
      >
        <div className="space-y-4">
          <p className="text-xs sm:text-sm text-[var(--text-primary)]">
            Aplicar os lançamentos aprovados do Google Sheets no Sávio Finanças? Duplicatas e divergências de CPF/CNPJ permanecem protegidas e um snapshot pré-sincronização será salvo.
          </p>
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => setConfirmFlowAOpen(false)}
              className="flex-1 min-h-11 rounded-xl border border-[var(--border-default)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
            >
              Voltar
            </button>
            <button
              type="button"
              onClick={handleConfirmFlowAPull}
              className="flex-[1.5] min-h-11 rounded-xl bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold cursor-pointer"
            >
              Sim, atualizar Sávio Finanças
            </button>
          </div>
        </div>
      </Sheet>

      {/* 8. Confirm Flow B Push */}
      <Sheet
        open={confirmFlowBOpen}
        onClose={() => setConfirmFlowBOpen(false)}
        title="Confirmar Fluxo B (App → Google Sheets)"
        subtitle={activeMeta?.title}
      >
        <div className="space-y-4">
          <p className="text-xs sm:text-sm text-[var(--text-primary)]">
            Enviar atualizações incrementais ({syncDiff?.modifiedLocal.length || 0} modificadas,{' '}
            {syncDiff?.newLocal.length || 0} novas) para a aba <strong>{activeTabTitle}</strong> preservando as demais abas?
          </p>
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => setConfirmFlowBOpen(false)}
              className="flex-1 min-h-11 rounded-xl border border-[var(--border-default)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
            >
              Voltar
            </button>
            <button
              type="button"
              onClick={handleConfirmFlowBPush}
              className="flex-[1.5] min-h-11 rounded-xl bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold cursor-pointer"
            >
              Confirmar envio para Sheets
            </button>
          </div>
        </div>
      </Sheet>

      {/* 9. Manual Field-by-Field Conflict Merge Modal */}
      <Sheet
        open={Boolean(mergingConflictId && mergeDraftRow)}
        onClose={() => {
          setMergingConflictId(null);
          setMergeDraftRow(null);
        }}
        title="Mesclar campos manualmente"
        subtitle={`ID: ${mergingConflictId || ''}`}
      >
        {mergingConflictId && mergeDraftRow && (
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Descrição
              </label>
              <input
                type="text"
                value={mergeDraftRow.description}
                onChange={(e) =>
                  setMergeDraftRow({ ...mergeDraftRow, description: e.target.value })
                }
                className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-sm text-[var(--text-primary)]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Data
                </label>
                <input
                  type="date"
                  value={mergeDraftRow.date}
                  onChange={(e) => setMergeDraftRow({ ...mergeDraftRow, date: e.target.value })}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-sm text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Valor (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={mergeDraftRow.amount}
                  onChange={(e) =>
                    setMergeDraftRow({
                      ...mergeDraftRow,
                      amount: Number(e.target.value) || 0,
                    })
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-sm text-[var(--text-primary)]"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Categoria
              </label>
              <select
                value={mergeDraftRow.category}
                onChange={(e) =>
                  setMergeDraftRow({ ...mergeDraftRow, category: e.target.value })
                }
                className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-sm text-[var(--text-primary)]"
              >
                {APP_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  setMergingConflictId(null);
                  setMergeDraftRow(null);
                }}
                className="flex-1 min-h-11 rounded-xl border border-[var(--border-default)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  handleSetConflictChoice(mergingConflictId, 'MANUAL_MERGE', mergeDraftRow);
                  setMergingConflictId(null);
                  setMergeDraftRow(null);
                }}
                className="flex-[1.5] min-h-11 rounded-xl bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold cursor-pointer"
              >
                Aplicar mesclagem manual
              </button>
            </div>
          </div>
        )}
      </Sheet>

      {/* 10. Confirm Clear Sync History */}
      <Sheet
        open={confirmClearHistoryOpen}
        onClose={() => setConfirmClearHistoryOpen(false)}
        title="Limpar histórico de planilhas?"
      >
        <div className="space-y-4">
          <p className="text-xs sm:text-sm text-[var(--text-primary)]">
            Isso remove apenas os registros visuais do histórico desta conta. Seus dados financeiros e arquivos no Google Drive permanecem intactos.
          </p>
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => setConfirmClearHistoryOpen(false)}
              className="flex-1 min-h-11 rounded-xl border border-[var(--border-default)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                clearSheetSyncHistoryForUser(currentUserUid);
                setHistoryEntries([]);
                setConfirmClearHistoryOpen(false);
              }}
              className="flex-[1.3] min-h-11 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer"
            >
              Confirmar limpeza
            </button>
          </div>
        </div>
      </Sheet>
    </div>
  );
};
