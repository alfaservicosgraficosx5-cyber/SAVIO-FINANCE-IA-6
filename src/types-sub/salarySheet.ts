import type { MoneyCents } from '../domain/money/money';
import type {
  SalaryCategory,
  SalaryRecord,
  SalaryRecordStatus,
  SalarySource,
} from './salary';

export type SalarySheetSourceKind = 'GOOGLE_SHEET' | 'EXCEL' | 'CSV';

export type SalarySheetAccessStatus =
  | 'UNVERIFIED'
  | 'ACCESSIBLE'
  | 'PERMISSION_DENIED'
  | 'NOT_FOUND'
  | 'EXPIRED_TOKEN'
  | 'ERROR';

export interface SalarySheetSuggestion {
  spreadsheetId: string;
  url: string;
  label: string;
  description: string;
  isInitialSuggestion: true;
}

export interface SalarySheetFolderConfig {
  id: string;
  ownerUid: string;
  folderId: string;
  folderUrl: string;
  label: string;
  isDefault: boolean;
  readOnly: true;
  lastCheckedAt?: string;
  lastFileCount?: number;
  lastStatus?: SalarySheetAccessStatus;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export const INITIAL_SALARY_DRIVE_SUGGESTIONS: readonly SalarySheetSuggestion[] = [
  {
    spreadsheetId: '1y8oyS9Bdk9qD-JapGSrN9IwZtGTH1DpzT4Qdd_lSixs',
    url: 'https://docs.google.com/spreadsheets/d/1y8oyS9Bdk9qD-JapGSrN9IwZtGTH1DpzT4Qdd_lSixs/edit?usp=drive_link',
    label: 'Planilha Sugerida 1',
    description: 'Sugestão inicial do Google Drive — requer verificação real de acesso',
    isInitialSuggestion: true,
  },
  {
    spreadsheetId: '1u1VdPOA4pxwz4UT5yuxA5hxVoeuhicqFfBo5BS4S_r4',
    url: 'https://docs.google.com/spreadsheets/d/1u1VdPOA4pxwz4UT5yuxA5hxVoeuhicqFfBo5BS4S_r4/edit?usp=drive_link',
    label: 'Planilha Sugerida 2',
    description: 'Sugestão inicial do Google Drive — requer verificação real de acesso',
    isInitialSuggestion: true,
  },
  {
    spreadsheetId: '1pQvvFasa8w2lAUEJAvJayMEk2clkbS723vCzd3Lp3c0',
    url: 'https://docs.google.com/spreadsheets/d/1pQvvFasa8w2lAUEJAvJayMEk2clkbS723vCzd3Lp3c0/edit?usp=drive_link',
    label: 'Planilha Sugerida 3',
    description: 'Sugestão inicial do Google Drive — requer verificação real de acesso',
    isInitialSuggestion: true,
  },
  {
    spreadsheetId: '1soOfPRL1rw4CDJH77VwBKhcVX3opQPuRxNWDVaBWTh0',
    url: 'https://docs.google.com/spreadsheets/d/1soOfPRL1rw4CDJH77VwBKhcVX3opQPuRxNWDVaBWTh0/edit?usp=drive_link',
    label: 'Planilha Sugerida 4',
    description: 'Sugestão inicial do Google Drive — requer verificação real de acesso',
    isInitialSuggestion: true,
  },
];

export const DEFAULT_SALARY_DRIVE_FOLDER = {
  folderId: '1X2UZSQWIg-_U1Fk3LZSfp_gtqCbWKW-Z',
  folderUrl: 'https://drive.google.com/drive/folders/1X2UZSQWIg-_U1Fk3LZSfp_gtqCbWKW-Z?usp=sharing',
  label: 'Pasta Principal — Google Drive (Somente leitura)',
} as const;

export type SalarySheetFormat = 'horizontal' | 'vertical';

export interface SalarySheetColumnMapping {
  format: SalarySheetFormat;
  sheetName: string;
  rangeA1: string;
  headerRowIndex: number; // 0-indexed relative to fetched grid
  startRowIndex: number; // 0-indexed first data row
  endRowIndex?: number; // 0-indexed inclusive last data row
  institutionCol: number; // -1 if unused
  sourceNameCol: number; // main source/institution label
  categoryCol: number; // -1 if unused (use defaultCategory or auto-classify)
  defaultCategory?: SalaryCategory;
  yearCol: number; // -1 if using fixedYear
  fixedYear?: number;
  /** Used in vertical layout */
  monthCol: number; // -1 in horizontal mode
  /** Used in vertical layout */
  valueCol: number; // -1 in horizontal mode
  /** Used in horizontal layout: month number 1..12 -> column index (0-based) */
  monthCols: Partial<Record<number, number>>;
  statusCol: number; // -1 if unused
  defaultStatus: SalaryRecordStatus;
  notesCol: number; // -1 if unused
  ignoredCols: number[];
  excludedRowIndexes: number[];
  ignoreTotalRows: boolean;
}

export interface SalarySheetLink {
  id: string;
  ownerUid: string;
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  sourceKind: SalarySheetSourceKind;
  folderId?: string;
  sheetId?: number;
  sheetName: string;
  rangeA1: string;
  mapping: SalarySheetColumnMapping;
  syncEnabled: boolean;
  isInitialSuggestion?: boolean;
  accessStatus: SalarySheetAccessStatus;
  lastError?: string;
  lastCheckedAt?: string;
  lastSyncedAt?: string;
  lastModifiedTime?: string;
  lastSignature?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DriveFolderChildItem {
  id: string;
  name: string;
  mimeType: string;
  kind: 'GOOGLE_SHEET' | 'EXCEL' | 'CSV' | 'FOLDER' | 'OTHER';
  modifiedTime?: string;
  sizeBytes?: number;
  webViewLink?: string;
  parents?: string[];
  changeFlag?: 'NEW' | 'MODIFIED' | 'UNCHANGED' | 'INACCESSIBLE';
  accessError?: string;
}

export interface DriveFolderSnapshotItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
}

export interface DriveFolderListingResult {
  folderId: string;
  folderName: string;
  folderUrl?: string;
  readOnly: true;
  files: DriveFolderChildItem[];
  subfolders: DriveFolderChildItem[];
  unsupportedFilesCount: number;
  removedLinkedIds: string[];
  pageCount: number;
  totalFetched: number;
  partialPermissionWarning?: string;
  checkedAt: string;
}

export type SalaryGridCellKind =
  | 'empty'
  | 'text'
  | 'currency'
  | 'number'
  | 'date'
  | 'formula'
  | 'error';

export interface SalaryGridCellMeta {
  row: number;
  col: number;
  displayValue: string;
  rawFormula?: string;
  kind: SalaryGridCellKind;
  numericValue?: number | null;
  errorToken?: string;
  hasFormulaWarning?: boolean;
}

export interface ParsedSalaryRow {
  stableKey: string; // normalizedSourceKey::year::month
  normalizedSourceKey: string;
  institutionName: string;
  sourceName: string;
  category: SalaryCategory;
  year: number;
  month: number; // 1..12
  amount: number | null;
  amountCents: MoneyCents | null;
  status: SalaryRecordStatus;
  notes?: string;
  sourceRow: number; // 1-indexed sheet row
  sourceColLabel?: string;
  rawCellDisplay: string;
  rawFormula?: string;
  hasFormulaWarning?: boolean;
}

export interface ParsedSalaryGridResult {
  sheetName: string;
  rangeA1: string;
  rowCount: number;
  colCount: number;
  detectedFormat: SalarySheetFormat;
  suggestedMapping: SalarySheetColumnMapping;
  cellMetaGrid: SalaryGridCellMeta[][];
  parsedRows: ParsedSalaryRow[];
  warnings: string[];
  errors: string[];
  signature: string;
}

export interface SalarySheetSnapshotRecord {
  stableKey: string;
  sourceName: string;
  institutionName: string;
  category: SalaryCategory;
  year: number;
  month: number;
  amount: number | null;
  amountCents: MoneyCents | null;
  status: SalaryRecordStatus;
  notes?: string;
  sourceRow?: number;
}

export interface SalarySheetSnapshot {
  linkId: string;
  ownerUid: string;
  spreadsheetId: string;
  sheetName: string;
  rangeA1: string;
  capturedAt: string;
  signature: string;
  modifiedTime?: string;
  records: SalarySheetSnapshotRecord[];
}

export type SalarySheetChangeType =
  | 'NEW'
  | 'INCREASE'
  | 'DECREASE'
  | 'MODIFIED'
  | 'REMOVED'
  | 'CONFLICT';

export type SalarySheetDiffStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'IGNORED'
  | 'DEFERRED'
  | 'CONFLICT';

export type SalaryConflictResolution = 'USE_SHEET' | 'KEEP_APP' | 'IGNORE';

export interface SalarySheetDiffItem {
  id: string;
  linkId: string;
  stableKey: string;
  sourceId: string;
  sourceName: string;
  institutionName: string;
  category: SalaryCategory;
  previousCategory?: SalaryCategory;
  referenceYear: number;
  referenceMonth: number;
  previousAmount: number | null;
  newAmount: number | null;
  difference: number | null; // new - previous when both numeric
  localAppAmount?: number | null;
  previousStatus?: SalaryRecordStatus;
  newStatus: SalaryRecordStatus;
  changeType: SalarySheetChangeType;
  isRetroactive: boolean;
  isNewSource: boolean;
  status: SalarySheetDiffStatus;
  conflictResolution?: SalaryConflictResolution;
  reason: string;
  notes?: string;
  sourceRow?: number;
  detectedAt: string;
}

export interface SalarySheetPendingBatch {
  linkId: string;
  ownerUid: string;
  spreadsheetId: string;
  spreadsheetTitle: string;
  sheetName: string;
  rangeA1: string;
  checkedAt: string;
  signature: string;
  modifiedTime?: string;
  parsedSnapshotRecords: SalarySheetSnapshotRecord[];
  items: SalarySheetDiffItem[];
}

export interface SalarySheetHistoryDiffSummary {
  stableKey: string;
  sourceName: string;
  referenceYear: number;
  referenceMonth: number;
  changeType: SalarySheetChangeType;
  decision: 'APPROVED' | 'IGNORED' | 'DEFERRED' | 'CONFLICT_KEEP_APP';
  previousAmount: number | null;
  newAmount: number | null;
}

export interface SalarySheetSyncHistoryEntry {
  id: string;
  linkId: string;
  ownerUid: string;
  spreadsheetId: string;
  spreadsheetTitle: string;
  sheetId?: number;
  sheetName: string;
  rangeA1: string;
  timestamp: string;
  executedByUid: string;
  executedByLabel?: string;
  rowsRead: number;
  newCount: number;
  updatedCount: number;
  removedCount: number;
  conflictCount: number;
  approvedCount: number;
  ignoredCount: number;
  deferredCount: number;
  status: 'SUCCESS' | 'PARTIAL' | 'NO_CHANGES' | 'UNDONE' | 'ERROR';
  message: string;
  items: SalarySheetHistoryDiffSummary[];
  affectedRecordIds: string[];
  affectedSourceIds: string[];
  /** Snapshots before applying so Undo restores exact prior state safely */
  previousRecordsSnapshot: SalaryRecord[];
  previousSourcesSnapshot: SalarySource[];
  previousLinkSnapshot?: SalarySheetSnapshot;
  undoneAt?: string;
  undoneByUid?: string;
}
