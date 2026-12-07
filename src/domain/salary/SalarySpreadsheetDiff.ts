import { generateEntityId } from '../common/id';
import { toCents } from '../money/money';
import { normalizeSourceNameKey } from '../../utils/salaryCalculations';
import type {
  SalaryCategory,
  SalaryDataset,
  SalaryRecord,
  SalarySource,
} from '../../types-sub/salary';
import type {
  ParsedSalaryRow,
  SalarySheetChangeType,
  SalarySheetDiffItem,
  SalarySheetSnapshot,
  SalarySheetSnapshotRecord,
} from '../../types-sub/salarySheet';

export function isRetroactiveSalaryMonth(
  year: number,
  month: number,
  referenceDate: Date = new Date()
): boolean {
  const refYear = referenceDate.getFullYear();
  const refMonth = referenceDate.getMonth() + 1;
  return year < refYear || (year === refYear && month < refMonth);
}

function getRecordCentsOrNull(
  amount: number | null | undefined,
  amountCents?: number | null
): number | null {
  if (typeof amountCents === 'number' && Number.isSafeInteger(amountCents)) {
    return amountCents;
  }
  if (typeof amount === 'number' && Number.isFinite(amount)) {
    return toCents(amount);
  }
  return null;
}

export function parsedRowsToSnapshotRecords(
  rows: ParsedSalaryRow[]
): SalarySheetSnapshotRecord[] {
  const byKey = new Map<string, SalarySheetSnapshotRecord>();
  for (const r of rows) {
    // Empty cell stays null; only keep record in snapshot if it has a numeric value
    // (or preserve last explicit non-null entry if duplicate row exists).
    const existing = byKey.get(r.stableKey);
    if (existing && r.amount === null) continue;
    byKey.set(r.stableKey, {
      stableKey: r.stableKey,
      sourceName: r.sourceName,
      institutionName: r.institutionName,
      category: r.category,
      year: r.year,
      month: r.month,
      amount: r.amount,
      amountCents: r.amountCents,
      status: r.status,
      notes: r.notes,
      sourceRow: r.sourceRow,
    });
  }
  return Array.from(byKey.values());
}

export interface ComputeSalaryDiffResult {
  items: SalarySheetDiffItem[];
  incomingSnapshotRecords: SalarySheetSnapshotRecord[];
  summary: {
    totalChanges: number;
    newCount: number;
    increaseCount: number;
    decreaseCount: number;
    modifiedCount: number;
    removedCount: number;
    conflictCount: number;
    retroactiveCount: number;
  };
}

/**
 * Comparação 3-vias obrigatória:
 * 1. Último snapshot importado da planilha (`previousSnapshot`)
 * 2. Dados atuais lidos da planilha (`incomingRows`)
 * 3. Estado financeiro atual em `SalaryDataset` (`currentDataset`)
 *
 * Nunca altera registros automaticamente; nunca trata célula vazia como 0.
 */
export function computeSalarySheetThreeWayDiff(params: {
  linkId: string;
  incomingRows: ParsedSalaryRow[];
  previousSnapshot: SalarySheetSnapshot | null;
  currentDataset: SalaryDataset;
  referenceDate?: Date;
}): ComputeSalaryDiffResult {
  const {
    linkId,
    incomingRows,
    previousSnapshot,
    currentDataset,
    referenceDate = new Date(),
  } = params;

  const detectedAt = new Date().toISOString();
  const incomingSnapshotRecords = parsedRowsToSnapshotRecords(incomingRows);
  const incomingByKey = new Map<string, SalarySheetSnapshotRecord>();
  for (const rec of incomingSnapshotRecords) {
    incomingByKey.set(rec.stableKey, rec);
  }

  const prevSnapByKey = new Map<string, SalarySheetSnapshotRecord>();
  if (previousSnapshot) {
    for (const rec of previousSnapshot.records) {
      prevSnapByKey.set(rec.stableKey, rec);
    }
  }

  // Index local sources by normalized name key
  const localSourceByKey = new Map<string, SalarySource>();
  const localSourceById = new Map<string, SalarySource>();
  for (const s of currentDataset.sources) {
    localSourceById.set(s.id, s);
    const key = normalizeSourceNameKey(s.name);
    if (!localSourceByKey.has(key)) {
      localSourceByKey.set(key, s);
    }
  }

  // Index local records by normalizedSourceKey::year::month
  const localRecByKey = new Map<string, SalaryRecord>();
  for (const r of currentDataset.records) {
    const src = localSourceById.get(r.sourceId);
    const sKey = r.externalSourceKey || (src ? normalizeSourceNameKey(src.name) : r.sourceId);
    const composite = `${sKey}::${r.year}::${r.month}`;
    localRecByKey.set(composite, r);
  }

  const allKeys = new Set<string>([
    ...incomingByKey.keys(),
    ...prevSnapByKey.keys(),
  ]);

  const items: SalarySheetDiffItem[] = [];

  for (const stableKey of allKeys) {
    const incoming = incomingByKey.get(stableKey);
    const prevSnap = prevSnapByKey.get(stableKey);
    const localRec = localRecByKey.get(stableKey);
    const localSrc = localRec ? localSourceById.get(localRec.sourceId) : undefined;

    const refYear = incoming?.year ?? prevSnap?.year ?? localRec?.year ?? referenceDate.getFullYear();
    const refMonth = incoming?.month ?? prevSnap?.month ?? localRec?.month ?? 1;
    const isRetro = isRetroactiveSalaryMonth(refYear, refMonth, referenceDate);

    // Case 1: Empty cell in spreadsheet OR missing from spreadsheet when previously present in snapshot
    const incomingAmountIsMissing = !incoming || incoming.amount === null;
    if (incomingAmountIsMissing) {
      const hadPrevValue = prevSnap && prevSnap.amount !== null;
      const hasLocalValue = localRec && localRec.amount !== null;
      const localLinkedToThisSheet =
        Boolean(localRec?.externalSheetLinkId === linkId || hadPrevValue);

      if ((hadPrevValue || (hasLocalValue && localLinkedToThisSheet)) && hasLocalValue) {
        const prevAmount = localRec?.amount ?? prevSnap?.amount ?? null;
        items.push({
          id: generateEntityId('sdiff'),
          linkId,
          stableKey,
          sourceId: localSrc?.id || `pending-${normalizeSourceNameKey(incoming?.sourceName || prevSnap?.sourceName || 'fonte')}`,
          sourceName: incoming?.sourceName || prevSnap?.sourceName || localSrc?.name || 'Fonte',
          institutionName:
            incoming?.institutionName || prevSnap?.institutionName || localSrc?.institution || localSrc?.name || 'Fonte',
          category: incoming?.category || prevSnap?.category || localSrc?.category || 'salary',
          referenceYear: refYear,
          referenceMonth: refMonth,
          previousAmount: prevAmount,
          newAmount: null,
          difference: null,
          localAppAmount: localRec?.amount ?? null,
          previousStatus: localRec?.status,
          newStatus: 'unknown',
          changeType: 'REMOVED',
          isRetroactive: isRetro,
          isNewSource: false,
          status: 'PENDING',
          reason: !incoming
            ? 'Registro/fonte ausente na origem. Dados locais preservados.'
            : 'Célula antes preenchida agora está vazia na planilha (vazio ≠ zero).',
          detectedAt,
        });
      }
      continue;
    }

    // From here on, incoming exists AND incoming.amount !== null
    const matchedLocalSrc =
      localSrc || localSourceByKey.get(normalizeSourceNameKey(incoming.sourceName));
    const isNewSource = !matchedLocalSrc;
    const targetSourceId =
      matchedLocalSrc?.id || `newsrc-${normalizeSourceNameKey(incoming.sourceName)}`;

    const incomingCents = getRecordCentsOrNull(incoming.amount, incoming.amountCents)!;
    const prevSnapCents = prevSnap ? getRecordCentsOrNull(prevSnap.amount, prevSnap.amountCents) : null;
    const localCents = localRec ? getRecordCentsOrNull(localRec.amount, localRec.amountCents) : null;

    // Subcase 2A: No existing record in app (or existing record had null amount)
    if (!localRec || localCents === null) {
      items.push({
        id: generateEntityId('sdiff'),
        linkId,
        stableKey,
        sourceId: targetSourceId,
        sourceName: incoming.sourceName,
        institutionName: incoming.institutionName,
        category: incoming.category,
        referenceYear: incoming.year,
        referenceMonth: incoming.month,
        previousAmount: null,
        newAmount: incoming.amount,
        difference: incoming.amount,
        newStatus: incoming.status,
        changeType: 'NEW',
        isRetroactive: isRetro,
        isNewSource,
        status: 'PENDING',
        reason: isNewSource
          ? 'Nova fonte de renda e valor detectados na planilha.'
          : isRetro
            ? 'Novo valor detectado para mês anterior.'
            : 'Novo lançamento mensal identificado na planilha.',
        notes: incoming.notes,
        sourceRow: incoming.sourceRow,
        detectedAt,
      });
      continue;
    }

    // Compare values, category, and status
    const amountChanged = incomingCents !== localCents;
    const categoryChanged =
      Boolean(matchedLocalSrc) && matchedLocalSrc!.category !== incoming.category;
    const statusChanged = localRec.status !== incoming.status;

    if (!amountChanged && !categoryChanged && !statusChanged) {
      // Identical to current app data -> no diff (idempotent repeated sync)
      continue;
    }

    // Conflict detection:
    // Local record was edited manually (`origin === 'manual'`) OR diverged from the last snapshot
    // (meaning the user edited the app after last import, or a different spreadsheet/manual entry owns it).
    const localEditedManually = localRec.origin === 'manual';
    const localEditedAfterSnapshot =
      previousSnapshot !== null &&
      localRec.updatedAt > previousSnapshot.capturedAt &&
      (prevSnapCents === null || localCents !== prevSnapCents);
    const localDifferentFromSnapshot =
      prevSnapCents !== null && localCents !== prevSnapCents;

    if (localEditedManually || localEditedAfterSnapshot || localDifferentFromSnapshot) {
      const diffVal =
        localRec.amount !== null && incoming.amount !== null
          ? Number(((incomingCents - localCents) / 100).toFixed(2))
          : null;
      items.push({
        id: generateEntityId('sdiff'),
        linkId,
        stableKey,
        sourceId: targetSourceId,
        sourceName: incoming.sourceName,
        institutionName: incoming.institutionName,
        category: incoming.category,
        previousCategory: matchedLocalSrc?.category,
        referenceYear: incoming.year,
        referenceMonth: incoming.month,
        previousAmount: localRec.amount,
        newAmount: incoming.amount,
        difference: diffVal,
        localAppAmount: localRec.amount,
        previousStatus: localRec.status,
        newStatus: incoming.status,
        changeType: 'CONFLICT',
        isRetroactive: isRetro,
        isNewSource: false,
        status: 'CONFLICT',
        reason: localEditedManually
          ? 'Conflito: registro editado manualmente no aplicativo difere da planilha.'
          : 'Conflito: valor no aplicativo foi alterado após a última importação.',
        notes: incoming.notes,
        sourceRow: incoming.sourceRow,
        detectedAt,
      });
      continue;
    }

    let changeType: SalarySheetChangeType = 'MODIFIED';
    let reason = 'Alteração identificada na planilha.';

    if (incomingCents > localCents) {
      changeType = 'INCREASE';
      reason = isRetro
        ? 'Aumento retroativo identificado em relação ao valor salvo.'
        : 'Aumento salarial/renda identificado na planilha.';
    } else if (incomingCents < localCents) {
      changeType = 'DECREASE';
      reason = isRetro
        ? 'Redução retroativa identificada em relação ao valor salvo.'
        : 'Redução de valor identificada na planilha.';
    } else if (categoryChanged) {
      changeType = 'MODIFIED';
      reason = `Categoria alterada (${matchedLocalSrc?.category} → ${incoming.category}).`;
    } else if (statusChanged) {
      changeType = 'MODIFIED';
      reason = `Situação alterada (${localRec.status} → ${incoming.status}).`;
    }

    const diffVal = Number(((incomingCents - localCents) / 100).toFixed(2));
    items.push({
      id: generateEntityId('sdiff'),
      linkId,
      stableKey,
      sourceId: targetSourceId,
      sourceName: incoming.sourceName,
      institutionName: incoming.institutionName,
      category: incoming.category,
      previousCategory: matchedLocalSrc?.category,
      referenceYear: incoming.year,
      referenceMonth: incoming.month,
      previousAmount: localRec.amount,
      newAmount: incoming.amount,
      difference: diffVal,
      localAppAmount: localRec.amount,
      previousStatus: localRec.status,
      newStatus: incoming.status,
      changeType,
      isRetroactive: isRetro,
      isNewSource: false,
      status: 'PENDING',
      reason,
      notes: incoming.notes,
      sourceRow: incoming.sourceRow,
      detectedAt,
    });
  }

  // Sort predictably: year desc, month asc, sourceName asc
  items.sort((a, b) => {
    if (a.referenceYear !== b.referenceYear) return b.referenceYear - a.referenceYear;
    if (a.referenceMonth !== b.referenceMonth) return a.referenceMonth - b.referenceMonth;
    return a.sourceName.localeCompare(b.sourceName, 'pt-BR');
  });

  const summary = {
    totalChanges: items.length,
    newCount: items.filter((i) => i.changeType === 'NEW').length,
    increaseCount: items.filter((i) => i.changeType === 'INCREASE').length,
    decreaseCount: items.filter((i) => i.changeType === 'DECREASE').length,
    modifiedCount: items.filter((i) => i.changeType === 'MODIFIED').length,
    removedCount: items.filter((i) => i.changeType === 'REMOVED').length,
    conflictCount: items.filter((i) => i.changeType === 'CONFLICT').length,
    retroactiveCount: items.filter((i) => i.isRetroactive).length,
  };

  return {
    items,
    incomingSnapshotRecords,
    summary,
  };
}
