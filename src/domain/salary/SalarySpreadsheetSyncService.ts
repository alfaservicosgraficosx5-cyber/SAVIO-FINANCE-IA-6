import { generateEntityId } from '../common/id';
import { toCents } from '../money/money';
import { formatReferenceMonth, normalizeSourceNameKey } from '../../utils/salaryCalculations';
import {
  downloadDriveFileArrayBuffer,
  fetchGoogleSpreadsheetMetadata,
  getDriveFileMetadata,
} from '../../services/googleWorkspace';
import { readSheetRange } from '../../services/googleSheetsEditorService';
import { verifyDriveFileAccessibility } from '../../services/googleDriveFolderService';
import {
  appendSalarySheetHistory,
  clearPendingSalaryBatch,
  getSalarySheetSnapshot,
  loadSalarySheetHistory,
  normalizeSalarySheetUid,
  savePendingSalaryBatch,
  saveSalarySheetSnapshot,
  updateSalarySheetHistoryEntry,
  upsertSalarySheetLink,
} from '../../services/salary/salarySheetStorage';
import type {
  SalaryDataset,
  SalaryRecord,
  SalarySource,
} from '../../types-sub/salary';
import type {
  ParsedSalaryGridResult,
  SalarySheetAccessStatus,
  SalarySheetColumnMapping,
  SalarySheetHistoryDiffSummary,
  SalarySheetLink,
  SalarySheetPendingBatch,
  SalarySheetSnapshot,
  SalarySheetSourceKind,
  SalarySheetSyncHistoryEntry,
} from '../../types-sub/salarySheet';
import {
  extractWorkbookTabsFromBuffer,
  parseSalarySpreadsheetGrid,
} from './SalarySpreadsheetParser';
import {
  validateParsedSalaryRows,
  validateSalaryColumnMapping,
  validateSalarySheetTarget,
} from './SalarySpreadsheetValidator';
import {
  computeSalarySheetThreeWayDiff,
  type ComputeSalaryDiffResult,
} from './SalarySpreadsheetDiff';

export interface SpreadsheetPreviewTabData {
  sheetId?: number;
  sheetName: string;
  rowCount?: number;
  columnCount?: number;
  rawRows: string[][];
  formulaRows?: string[][];
  parsed: ParsedSalaryGridResult;
}

export interface SpreadsheetPreviewLoadResult {
  ok: boolean;
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  sourceKind: SalarySheetSourceKind;
  modifiedTime?: string;
  accessStatus: SalarySheetAccessStatus;
  tabs: Array<{ sheetId?: number; title: string; rowCount?: number; columnCount?: number }>;
  activeTab: SpreadsheetPreviewTabData | null;
  errorMessage?: string;
}

export async function loadSpreadsheetPreviewForSalary(params: {
  token: string;
  spreadsheetId: string;
  sourceKindHint?: SalarySheetSourceKind;
  preferredTabName?: string;
  preferredRangeA1?: string;
  customMapping?: SalarySheetColumnMapping;
}): Promise<SpreadsheetPreviewLoadResult> {
  const {
    token,
    spreadsheetId,
    sourceKindHint,
    preferredTabName,
    preferredRangeA1,
    customMapping,
  } = params;

  const targetCheck = validateSalarySheetTarget({
    spreadsheetId,
    sheetName: preferredTabName || '',
    rangeA1: preferredRangeA1,
  });
  if (!targetCheck.ok) {
    return {
      ok: false,
      spreadsheetId,
      title: 'Planilha inválida',
      spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}`,
      sourceKind: sourceKindHint || 'GOOGLE_SHEET',
      accessStatus: 'ERROR',
      tabs: [],
      activeTab: null,
      errorMessage: targetCheck.error,
    };
  }

  const access = await verifyDriveFileAccessibility(token, spreadsheetId);
  let targetSpreadsheetId = access.resolvedFileId || spreadsheetId;
  let sheetsFallbackMeta: Awaited<ReturnType<typeof fetchGoogleSpreadsheetMetadata>> | null = null;

  if (!access.accessible) {
    const canTrySheetsFallback =
      (access.accessStatus === 'PERMISSION_DENIED' || access.accessStatus === 'NOT_FOUND') &&
      sourceKindHint !== 'EXCEL' &&
      sourceKindHint !== 'CSV';

    if (canTrySheetsFallback) {
      sheetsFallbackMeta = await fetchGoogleSpreadsheetMetadata(token, spreadsheetId).catch(
        () => null
      );
    }

    if (!sheetsFallbackMeta) {
      return {
        ok: false,
        spreadsheetId,
        title: 'Planilha indisponível',
        spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}`,
        sourceKind: sourceKindHint || 'GOOGLE_SHEET',
        accessStatus: access.accessStatus,
        tabs: [],
        activeTab: null,
        errorMessage: access.errorMessage,
      };
    }
    targetSpreadsheetId = sheetsFallbackMeta.spreadsheetId || spreadsheetId;
  }

  const detectedKind: SalarySheetSourceKind =
    sheetsFallbackMeta
      ? 'GOOGLE_SHEET'
      : access.kind === 'EXCEL'
        ? 'EXCEL'
        : access.kind === 'CSV'
          ? 'CSV'
          : sourceKindHint || 'GOOGLE_SHEET';

  try {
    if (detectedKind === 'EXCEL' || detectedKind === 'CSV') {
      const buffer = await downloadDriveFileArrayBuffer(token, targetSpreadsheetId);
      const wbTabs = extractWorkbookTabsFromBuffer(buffer, access.title || 'planilha.xlsx');
      const tabs = wbTabs.map((t, idx) => ({
        sheetId: idx,
        title: t.sheetName,
        rowCount: t.rows.length,
        columnCount: t.rows[0]?.length ?? 0,
      }));
      const chosen =
        wbTabs.find((t) => t.sheetName === preferredTabName) || wbTabs[0] || null;
      if (!chosen) {
        return {
          ok: false,
          spreadsheetId: targetSpreadsheetId,
          title: access.title || 'Planilha vazia',
          spreadsheetUrl: access.webViewLink || `https://drive.google.com/file/d/${targetSpreadsheetId}`,
          sourceKind: detectedKind,
          modifiedTime: access.modifiedTime,
          accessStatus: 'ACCESSIBLE',
          tabs,
          activeTab: null,
          errorMessage: 'Nenhuma aba com dados encontrada neste arquivo.',
        };
      }

      const parsed = parseSalarySpreadsheetGrid({
        rows: chosen.rows,
        formulaRows: chosen.formulaRows,
        sheetName: chosen.sheetName,
        rangeA1: preferredRangeA1,
        customMapping:
          customMapping && customMapping.sheetName === chosen.sheetName
            ? customMapping
            : undefined,
        rowsAlreadySliced: false,
      });

      return {
        ok: true,
        spreadsheetId: targetSpreadsheetId,
        title: access.title || 'Planilha Drive',
        spreadsheetUrl: access.webViewLink || `https://drive.google.com/file/d/${targetSpreadsheetId}`,
        sourceKind: detectedKind,
        modifiedTime: access.modifiedTime,
        accessStatus: 'ACCESSIBLE',
        tabs,
        activeTab: {
          sheetName: chosen.sheetName,
          rawRows: chosen.rows,
          formulaRows: chosen.formulaRows,
          parsed,
        },
      };
    }

    // Native Google Sheets path via Google Sheets API v4
    const meta =
      sheetsFallbackMeta || (await fetchGoogleSpreadsheetMetadata(token, targetSpreadsheetId));
    const tabs = meta.sheets.map((s) => ({
      sheetId: s.sheetId,
      title: s.title,
      rowCount: s.rowCount,
      columnCount: s.columnCount,
    }));

    const selectedMetaTab =
      meta.sheets.find((s) => s.title === preferredTabName) || meta.sheets[0];
    if (!selectedMetaTab) {
      return {
        ok: false,
        spreadsheetId: targetSpreadsheetId,
        title: meta.title,
        spreadsheetUrl:
          meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${targetSpreadsheetId}`,
        sourceKind: 'GOOGLE_SHEET',
        modifiedTime: access.modifiedTime,
        accessStatus: 'ACCESSIBLE',
        tabs,
        activeTab: null,
        errorMessage: 'A planilha não possui abas visíveis.',
      };
    }

    const explicitRange =
      preferredRangeA1?.trim() || customMapping?.rangeA1?.trim() || undefined;
    const rangeData = await readSheetRange(token, {
      spreadsheetId: targetSpreadsheetId,
      tabTitle: selectedMetaTab.title,
      rangeA1: explicitRange,
    });

    const rawRows = rangeData.rows.map((r) => r.cells.map((c) => c.displayValue));
    const formulaRows = rangeData.rows.map((r) => r.cells.map((c) => c.formulaValue || ''));

    const parsed = parseSalarySpreadsheetGrid({
      rows: rawRows,
      formulaRows,
      sheetName: selectedMetaTab.title,
      rangeA1: explicitRange,
      customMapping:
        customMapping && customMapping.sheetName === selectedMetaTab.title
          ? customMapping
          : undefined,
      rowsAlreadySliced: Boolean(explicitRange),
    });

    return {
      ok: true,
      spreadsheetId: targetSpreadsheetId,
      title: meta.title,
      spreadsheetUrl:
        meta.spreadsheetUrl ||
        access.webViewLink ||
        `https://docs.google.com/spreadsheets/d/${targetSpreadsheetId}`,
      sourceKind: 'GOOGLE_SHEET',
      modifiedTime: access.modifiedTime,
      accessStatus: 'ACCESSIBLE',
      tabs,
      activeTab: {
        sheetId: selectedMetaTab.sheetId,
        sheetName: selectedMetaTab.title,
        rowCount: selectedMetaTab.rowCount,
        columnCount: selectedMetaTab.columnCount,
        rawRows,
        formulaRows,
        parsed,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Falha ao carregar estrutura da planilha.';
    const is401 = /401|expirad/i.test(msg);
    const is403 = /403|negado|permiss/i.test(msg);
    const is404 = /404|inexistente|n[aã]o encontrad/i.test(msg);
    return {
      ok: false,
      spreadsheetId: targetSpreadsheetId,
      title: access.title || 'Planilha Google Sheets',
      spreadsheetUrl:
        access.webViewLink || `https://docs.google.com/spreadsheets/d/${targetSpreadsheetId}`,
      sourceKind: detectedKind,
      modifiedTime: access.modifiedTime,
      accessStatus: is401
        ? 'EXPIRED_TOKEN'
        : is403
          ? 'PERMISSION_DENIED'
          : is404
            ? 'NOT_FOUND'
            : 'ERROR',
      tabs: [],
      activeTab: null,
      errorMessage: msg,
    };
  }
}

export interface CheckUpdatesOutcome {
  ok: boolean;
  link: SalarySheetLink;
  hasChanges: boolean;
  pendingBatch: SalarySheetPendingBatch | null;
  diffResult?: ComputeSalaryDiffResult;
  warnings: string[];
  errorMessage?: string;
}

export async function checkLinkedSpreadsheetForUpdates(params: {
  token: string;
  link: SalarySheetLink;
  uid?: string;
  currentDataset: SalaryDataset;
  referenceDate?: Date;
}): Promise<CheckUpdatesOutcome> {
  const { token, link, uid, currentDataset, referenceDate } = params;
  const effectiveUid = normalizeSalarySheetUid(uid || link.ownerUid);
  const nowIso = new Date().toISOString();

  const mappingValidation = validateSalaryColumnMapping(link.mapping);
  if (!mappingValidation.valid) {
    return {
      ok: false,
      link,
      hasChanges: false,
      pendingBatch: null,
      warnings: mappingValidation.errors,
      errorMessage: mappingValidation.errors.join(' '),
    };
  }

  let modifiedTime = link.lastModifiedTime;
  try {
    const driveMeta = await getDriveFileMetadata(token, link.spreadsheetId);
    modifiedTime = driveMeta.modifiedTime || modifiedTime;
  } catch {
    // non-fatal if preview read succeeds below
  }

  const preview = await loadSpreadsheetPreviewForSalary({
    token,
    spreadsheetId: link.spreadsheetId,
    sourceKindHint: link.sourceKind,
    preferredTabName: link.sheetName,
    preferredRangeA1: link.rangeA1,
    customMapping: link.mapping,
  });

  if (!preview.ok || !preview.activeTab) {
    const erroredLink: SalarySheetLink = {
      ...link,
      accessStatus: preview.accessStatus,
      lastCheckedAt: nowIso,
      lastError: preview.errorMessage,
      updatedAt: nowIso,
    };
    upsertSalarySheetLink(erroredLink, effectiveUid);
    return {
      ok: false,
      link: erroredLink,
      hasChanges: false,
      pendingBatch: null,
      warnings: [],
      errorMessage: preview.errorMessage || 'Não foi possível ler a planilha.',
    };
  }

  const validation = validateParsedSalaryRows(preview.activeTab.parsed.parsedRows);
  const warnings = [...preview.activeTab.parsed.warnings, ...validation.warnings];
  const prevSnap = getSalarySheetSnapshot(link.id, effectiveUid);

  const diffResult = computeSalarySheetThreeWayDiff({
    linkId: link.id,
    incomingRows: validation.validRows,
    previousSnapshot: prevSnap,
    currentDataset,
    referenceDate,
  });

  const updatedLink: SalarySheetLink = {
    ...link,
    title: preview.title || link.title,
    spreadsheetUrl: preview.spreadsheetUrl || link.spreadsheetUrl,
    sourceKind: preview.sourceKind,
    sheetId: preview.activeTab.sheetId ?? link.sheetId,
    accessStatus: 'ACCESSIBLE',
    lastError: undefined,
    lastCheckedAt: nowIso,
    lastModifiedTime: modifiedTime,
    lastSignature: preview.activeTab.parsed.signature,
    updatedAt: nowIso,
  };
  upsertSalarySheetLink(updatedLink, effectiveUid);

  if (diffResult.items.length === 0) {
    clearPendingSalaryBatch(link.id, effectiveUid);
    return {
      ok: true,
      link: updatedLink,
      hasChanges: false,
      pendingBatch: null,
      diffResult,
      warnings,
    };
  }

  const batch: SalarySheetPendingBatch = {
    linkId: link.id,
    ownerUid: effectiveUid,
    spreadsheetId: link.spreadsheetId,
    spreadsheetTitle: updatedLink.title,
    sheetName: updatedLink.sheetName,
    rangeA1: updatedLink.rangeA1,
    checkedAt: nowIso,
    signature: preview.activeTab.parsed.signature,
    modifiedTime,
    parsedSnapshotRecords: diffResult.incomingSnapshotRecords,
    items: diffResult.items,
  };
  savePendingSalaryBatch(batch, effectiveUid);

  return {
    ok: true,
    link: updatedLink,
    hasChanges: true,
    pendingBatch: batch,
    diffResult,
    warnings,
  };
}

export type DiffDecisionAction = 'APPROVE' | 'IGNORE' | 'DEFER' | 'KEEP_APP';

export interface ApplySyncResult {
  ok: boolean;
  nextDataset: SalaryDataset;
  historyEntry: SalarySheetSyncHistoryEntry | null;
  remainingPendingBatch: SalarySheetPendingBatch | null;
  errorMessage?: string;
}

export function applySalarySheetSyncDecisions(params: {
  uid?: string;
  executorLabel?: string;
  link: SalarySheetLink;
  pendingBatch: SalarySheetPendingBatch;
  decisions: Record<string, DiffDecisionAction>;
  currentDataset: SalaryDataset;
  onBackupBeforeApply?: () => void;
}): ApplySyncResult {
  const {
    uid,
    executorLabel,
    link,
    pendingBatch,
    decisions,
    currentDataset,
    onBackupBeforeApply,
  } = params;

  const effectiveUid = normalizeSalarySheetUid(uid || link.ownerUid);
  const nowIso = new Date().toISOString();
  const operationId = generateEntityId('salsync');

  // Deep-clone before snapshots for atomic rollback/Undo
  const previousRecordsSnapshot: SalaryRecord[] = JSON.parse(
    JSON.stringify(currentDataset.records)
  );
  const previousSourcesSnapshot: SalarySource[] = JSON.parse(
    JSON.stringify(currentDataset.sources)
  );
  const previousLinkSnapshot = getSalarySheetSnapshot(link.id, effectiveUid) || undefined;

  const approvedItems = pendingBatch.items.filter((item) => {
    const act = decisions[item.id];
    return act === 'APPROVE';
  });
  const keepAppItems = pendingBatch.items.filter((item) => decisions[item.id] === 'KEEP_APP');
  const ignoredItems = pendingBatch.items.filter((item) => decisions[item.id] === 'IGNORE');
  const deferredItems = pendingBatch.items.filter((item) => {
    const act = decisions[item.id];
    return !act || act === 'DEFER';
  });

  if (approvedItems.length === 0 && ignoredItems.length === 0 && keepAppItems.length === 0) {
    return {
      ok: true,
      nextDataset: currentDataset,
      historyEntry: null,
      remainingPendingBatch: pendingBatch,
    };
  }

  // Backup before applying batch changes (Section 14)
  if (approvedItems.length > 0) {
    onBackupBeforeApply?.();
  }

  const nextSources: SalarySource[] = [...previousSourcesSnapshot];
  const nextRecords: SalaryRecord[] = [...previousRecordsSnapshot];

  const sourceIdByNormalizedName = new Map<string, string>();
  for (const s of nextSources) {
    const k = normalizeSourceNameKey(s.name);
    if (!sourceIdByNormalizedName.has(k)) {
      sourceIdByNormalizedName.set(k, s.id);
    }
  }

  const affectedRecordIds: string[] = [];
  const affectedSourceIds: string[] = [];
  const historySummaries: SalarySheetHistoryDiffSummary[] = [];

  for (const item of approvedItems) {
    const normSourceKey = normalizeSourceNameKey(item.sourceName);
    let resolvedSourceId = sourceIdByNormalizedName.get(normSourceKey);

    if (!resolvedSourceId) {
      resolvedSourceId = generateEntityId('src');
      const createdSrc: SalarySource = {
        id: resolvedSourceId,
        name: item.sourceName,
        institution: item.institutionName || item.sourceName,
        category: item.category,
        paymentFrequency:
          item.category === 'thirteenth' ||
          item.category === 'vacation' ||
          item.category === 'occasional'
            ? 'occasional'
            : 'monthly',
        active: true,
        externalSheetLinkId: link.id,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      nextSources.push(createdSrc);
      sourceIdByNormalizedName.set(normSourceKey, resolvedSourceId);
      affectedSourceIds.push(resolvedSourceId);
    } else if (item.previousCategory && item.previousCategory !== item.category) {
      const sIdx = nextSources.findIndex((s) => s.id === resolvedSourceId);
      if (sIdx >= 0) {
        nextSources[sIdx] = {
          ...nextSources[sIdx],
          category: item.category,
          updatedAt: nowIso,
        };
        affectedSourceIds.push(resolvedSourceId);
      }
    }

    const existingIdx = nextRecords.findIndex(
      (r) =>
        r.sourceId === resolvedSourceId &&
        r.year === item.referenceYear &&
        r.month === item.referenceMonth
    );

    if (item.changeType === 'REMOVED') {
      // Never physically delete financial history; clear amount to null only when user explicitly approves removal
      if (existingIdx >= 0) {
        const prevRec = nextRecords[existingIdx];
        nextRecords[existingIdx] = {
          ...prevRec,
          amount: null,
          amountCents: null,
          status: 'cancelled',
          notes: prevRec.notes
            ? `${prevRec.notes} (Célula vazia confirmada via sincronização)`
            : 'Célula vazia confirmada via sincronização',
          origin: 'google_sheets',
          externalSheetLinkId: link.id,
          externalSourceKey: normSourceKey,
          lastSyncOperationId: operationId,
          updatedAt: nowIso,
        };
        affectedRecordIds.push(prevRec.id);
      }
    } else {
      const amountCents = item.newAmount !== null ? toCents(item.newAmount) : null;
      if (existingIdx >= 0) {
        const prevRec = nextRecords[existingIdx];
        nextRecords[existingIdx] = {
          ...prevRec,
          amount: item.newAmount,
          amountCents,
          manualNetOverride: true,
          status: item.newStatus,
          notes: item.notes ?? prevRec.notes,
          origin: 'google_sheets',
          sourceRow: item.sourceRow ?? prevRec.sourceRow,
          externalSheetLinkId: link.id,
          externalSourceKey: normSourceKey,
          lastSyncOperationId: operationId,
          updatedAt: nowIso,
        };
        affectedRecordIds.push(prevRec.id);
      } else {
        const newRecId = generateEntityId('salrec');
        const createdRec: SalaryRecord = {
          id: newRecId,
          sourceId: resolvedSourceId,
          year: item.referenceYear,
          month: item.referenceMonth,
          referenceMonth: formatReferenceMonth(item.referenceYear, item.referenceMonth),
          deductions: 0,
          amount: item.newAmount,
          amountCents,
          manualNetOverride: true,
          status: item.newStatus,
          notes: item.notes,
          origin: 'google_sheets',
          sourceRow: item.sourceRow,
          externalSheetLinkId: link.id,
          externalSourceKey: normSourceKey,
          lastSyncOperationId: operationId,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        nextRecords.push(createdRec);
        affectedRecordIds.push(newRecId);
      }
    }

    historySummaries.push({
      stableKey: item.stableKey,
      sourceName: item.sourceName,
      referenceYear: item.referenceYear,
      referenceMonth: item.referenceMonth,
      changeType: item.changeType,
      decision: 'APPROVED',
      previousAmount: item.previousAmount,
      newAmount: item.newAmount,
    });
  }

  for (const item of keepAppItems) {
    historySummaries.push({
      stableKey: item.stableKey,
      sourceName: item.sourceName,
      referenceYear: item.referenceYear,
      referenceMonth: item.referenceMonth,
      changeType: item.changeType,
      decision: 'CONFLICT_KEEP_APP',
      previousAmount: item.previousAmount,
      newAmount: item.newAmount,
    });
  }

  for (const item of ignoredItems) {
    historySummaries.push({
      stableKey: item.stableKey,
      sourceName: item.sourceName,
      referenceYear: item.referenceYear,
      referenceMonth: item.referenceMonth,
      changeType: item.changeType,
      decision: 'IGNORED',
      previousAmount: item.previousAmount,
      newAmount: item.newAmount,
    });
  }

  for (const item of deferredItems) {
    historySummaries.push({
      stableKey: item.stableKey,
      sourceName: item.sourceName,
      referenceYear: item.referenceYear,
      referenceMonth: item.referenceMonth,
      changeType: item.changeType,
      decision: 'DEFERRED',
      previousAmount: item.previousAmount,
      newAmount: item.newAmount,
    });
  }

  // Update snapshot with processed items (keeping previous values for ignored/deferred so future checks still work cleanly)
  const deferredKeys = new Set(deferredItems.map((i) => i.stableKey));
  const snapshotRecords = pendingBatch.parsedSnapshotRecords.filter(
    (rec) => !deferredKeys.has(rec.stableKey)
  );
  const nextSnapshot: SalarySheetSnapshot = {
    linkId: link.id,
    ownerUid: effectiveUid,
    spreadsheetId: link.spreadsheetId,
    sheetName: pendingBatch.sheetName,
    rangeA1: pendingBatch.rangeA1,
    capturedAt: nowIso,
    signature: pendingBatch.signature,
    modifiedTime: pendingBatch.modifiedTime,
    records: snapshotRecords,
  };
  saveSalarySheetSnapshot(nextSnapshot, effectiveUid);

  const updatedLink: SalarySheetLink = {
    ...link,
    lastSyncedAt: approvedItems.length > 0 ? nowIso : link.lastSyncedAt,
    lastSignature: pendingBatch.signature,
    lastModifiedTime: pendingBatch.modifiedTime || link.lastModifiedTime,
    updatedAt: nowIso,
  };
  upsertSalarySheetLink(updatedLink, effectiveUid);

  let remainingPendingBatch: SalarySheetPendingBatch | null = null;
  if (deferredItems.length > 0) {
    remainingPendingBatch = {
      ...pendingBatch,
      items: deferredItems,
    };
    savePendingSalaryBatch(remainingPendingBatch, effectiveUid);
  } else {
    clearPendingSalaryBatch(link.id, effectiveUid);
  }

  const newCount = approvedItems.filter((i) => i.changeType === 'NEW').length;
  const updatedCount = approvedItems.filter(
    (i) => i.changeType === 'INCREASE' || i.changeType === 'DECREASE' || i.changeType === 'MODIFIED'
  ).length;
  const removedCount = approvedItems.filter((i) => i.changeType === 'REMOVED').length;
  const conflictCount = pendingBatch.items.filter((i) => i.changeType === 'CONFLICT').length;

  const historyEntry: SalarySheetSyncHistoryEntry = {
    id: operationId,
    linkId: link.id,
    ownerUid: effectiveUid,
    spreadsheetId: link.spreadsheetId,
    spreadsheetTitle: link.title,
    sheetId: link.sheetId,
    sheetName: pendingBatch.sheetName,
    rangeA1: pendingBatch.rangeA1,
    timestamp: nowIso,
    executedByUid: effectiveUid,
    executedByLabel: executorLabel,
    rowsRead: pendingBatch.parsedSnapshotRecords.length,
    newCount,
    updatedCount,
    removedCount,
    conflictCount,
    approvedCount: approvedItems.length,
    ignoredCount: ignoredItems.length + keepAppItems.length,
    deferredCount: deferredItems.length,
    status: deferredItems.length > 0 ? 'PARTIAL' : 'SUCCESS',
    message:
      approvedItems.length > 0
        ? `Sincronização aplicada: ${approvedItems.length} alteração(ões) confirmada(s), ${ignoredItems.length + keepAppItems.length} ignorada(s), ${deferredItems.length} adiada(s).`
        : `Revisão registrada sem alterar valores: ${ignoredItems.length + keepAppItems.length} ignorada(s), ${deferredItems.length} adiada(s).`,
    items: historySummaries,
    affectedRecordIds,
    affectedSourceIds,
    previousRecordsSnapshot,
    previousSourcesSnapshot,
    previousLinkSnapshot,
  };
  appendSalarySheetHistory(historyEntry, effectiveUid);

  return {
    ok: true,
    nextDataset: {
      ...currentDataset,
      sources: nextSources,
      records: nextRecords,
    },
    historyEntry,
    remainingPendingBatch,
  };
}

export interface UndoSyncConflict {
  recordId: string;
  sourceName: string;
  year: number;
  month: number;
  updatedAt: string;
}

export interface UndoSyncResult {
  ok: boolean;
  nextDataset?: SalaryDataset;
  conflicts?: UndoSyncConflict[];
  errorMessage?: string;
}

/**
 * Desfaz uma sincronização confirmada sem apagar o registro de auditoria original,
 * validando conflitos caso o registro tenha sofrido edições posteriores.
 */
export function undoSalarySheetSync(params: {
  uid?: string;
  historyEntryId: string;
  currentDataset: SalaryDataset;
  force?: boolean;
  onBackupBeforeUndo?: () => void;
}): UndoSyncResult {
  const { uid, historyEntryId, currentDataset, force = false, onBackupBeforeUndo } = params;
  const effectiveUid = normalizeSalarySheetUid(uid);
  const history = loadSalarySheetHistory(effectiveUid);
  const target = history.find((h) => h.id === historyEntryId);

  if (!target) {
    return { ok: false, errorMessage: 'Operação de sincronização não encontrada no histórico.' };
  }
  if (target.status === 'UNDONE') {
    return { ok: false, errorMessage: 'Esta sincronização já foi desfeita anteriormente.' };
  }

  const sourceNameById = new Map(
    currentDataset.sources.map((s) => [s.id, s.name])
  );

  // Detect posterior modifications to affected records
  if (!force && target.affectedRecordIds.length > 0) {
    const conflicts: UndoSyncConflict[] = [];
    for (const recId of target.affectedRecordIds) {
      const curr = currentDataset.records.find((r) => r.id === recId);
      if (
        curr &&
        curr.updatedAt > target.timestamp &&
        curr.lastSyncOperationId !== target.id
      ) {
        conflicts.push({
          recordId: curr.id,
          sourceName: sourceNameById.get(curr.sourceId) || 'Fonte',
          year: curr.year,
          month: curr.month,
          updatedAt: curr.updatedAt,
        });
      }
    }
    if (conflicts.length > 0) {
      return {
        ok: false,
        conflicts,
        errorMessage:
          'Existem edições posteriores em registros alterados por esta operação. Confirme se deseja forçar a restauração.',
      };
    }
  }

  onBackupBeforeUndo?.();

  const nowIso = new Date().toISOString();
  const nextDataset: SalaryDataset = {
    ...currentDataset,
    sources: target.previousSourcesSnapshot,
    records: target.previousRecordsSnapshot,
  };

  if (target.previousLinkSnapshot) {
    saveSalarySheetSnapshot(target.previousLinkSnapshot, effectiveUid);
  }

  // Keep original history record intact and mark UNDONE (Section 9)
  updateSalarySheetHistoryEntry(
    target.id,
    (entry) => ({
      ...entry,
      status: 'UNDONE',
      undoneAt: nowIso,
      undoneByUid: effectiveUid,
    }),
    effectiveUid
  );

  return {
    ok: true,
    nextDataset,
  };
}
