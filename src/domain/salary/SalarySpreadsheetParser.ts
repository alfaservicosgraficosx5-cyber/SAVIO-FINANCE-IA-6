import * as XLSX from 'xlsx';
import { cents, fromCents, toCents, type MoneyCents } from '../money/money';
import { classifySource } from '../../services/salaryExcelImport';
import { normalizeSourceNameKey } from '../../utils/salaryCalculations';
import type {
  SalaryCategory,
  SalaryRecordStatus,
} from '../../types-sub/salary';
import type {
  ParsedSalaryGridResult,
  ParsedSalaryRow,
  SalaryGridCellKind,
  SalaryGridCellMeta,
  SalarySheetColumnMapping,
  SalarySheetFormat,
} from '../../types-sub/salarySheet';
import { indexToColumnLetters, parseA1Range } from './SalarySpreadsheetValidator';

const FORMULA_ERROR_REGEX = /^#(?:DIV\/0!|REF!|VALUE!|NAME\?|N\/A|NUM!|NULL!)|^Err:\d+|^\s*#{4,}\s*$/i;

const PT_MONTH_MAP: Array<{ month: number; patterns: RegExp[] }> = [
  { month: 1, patterns: [/^janeiro\b/, /^jan\b/] },
  { month: 2, patterns: [/^fevereiro\b/, /^fev\b/] },
  { month: 3, patterns: [/^marco\b/, /^março\b/, /^mar\b/] },
  { month: 4, patterns: [/^abril\b/, /^abr\b/] },
  { month: 5, patterns: [/^maio\b/, /^mai\b/] },
  { month: 6, patterns: [/^junho\b/, /^jun\b/] },
  { month: 7, patterns: [/^julho\b/, /^jul\b/] },
  { month: 8, patterns: [/^agosto\b/, /^ago\b/] },
  { month: 9, patterns: [/^setembro\b/, /^set\b/] },
  { month: 10, patterns: [/^outubro\b/, /^out\b/] },
  { month: 11, patterns: [/^novembro\b/, /^nov\b/] },
  { month: 12, patterns: [/^dezembro\b/, /^dez\b/] },
];

export function normalizeTextToken(raw: string): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function parsePortugueseMonth(raw: string): { month: number; inferredYear?: number } | null {
  const cleaned = normalizeTextToken(raw);
  if (!cleaned) return null;

  // Formats like "01/2026", "1/2026", "2026-01", "2026/01"
  const ymMatch = cleaned.match(/^(\d{4})[-/](\d{1,2})$/);
  if (ymMatch) {
    const y = Number(ymMatch[1]);
    const m = Number(ymMatch[2]);
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12) {
      return { month: m, inferredYear: y };
    }
  }

  const myMatch = cleaned.match(/^(\d{1,2})[-/](\d{2,4})$/);
  if (myMatch) {
    const m = Number(myMatch[1]);
    const rawY = Number(myMatch[2]);
    const y = rawY < 100 ? 2000 + rawY : rawY;
    if (m >= 1 && m <= 12 && y >= 2000 && y <= 2100) {
      return { month: m, inferredYear: y };
    }
  }

  // Exact integer 1..12
  if (/^\d{1,2}$/.test(cleaned)) {
    const num = Number(cleaned);
    if (num >= 1 && num <= 12) return { month: num };
  }

  // Portuguese month names with optional "/2026" or " 2026" or " de 2026"
  const head = cleaned.replace(/(?:\/|-|\s+de\s+|\s+)(20\d{2}|\d{2})$/, '').trim();
  const yearSuffixMatch = cleaned.match(/(?:\/|-|\s+de\s+|\s+)(20\d{2}|\d{2})$/);
  let inferredYear: number | undefined;
  if (yearSuffixMatch) {
    const rawY = Number(yearSuffixMatch[1]);
    inferredYear = rawY < 100 ? 2000 + rawY : rawY;
  }

  for (const entry of PT_MONTH_MAP) {
    if (entry.patterns.some((pat) => pat.test(head) || pat.test(cleaned))) {
      return { month: entry.month, inferredYear };
    }
  }

  // Full date inside month cell e.g. 05/03/2026 or 2026-03-05
  const brDateMatch = cleaned.match(/^(\d{1,2})\/(\d{1,2})\/(20\d{2})$/);
  if (brDateMatch) {
    const m = Number(brDateMatch[2]);
    const y = Number(brDateMatch[3]);
    if (m >= 1 && m <= 12) return { month: m, inferredYear: y };
  }

  const isoDateMatch = cleaned.match(/^(20\d{2})-(\d{1,2})-(\d{1,2})$/);
  if (isoDateMatch) {
    const y = Number(isoDateMatch[1]);
    const m = Number(isoDateMatch[2]);
    if (m >= 1 && m <= 12) return { month: m, inferredYear: y };
  }

  return null;
}

export function parseSalaryYear(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 2000 && raw <= 2100) {
    return raw;
  }
  const str = String(raw ?? '').trim();
  if (!str) return null;
  const fourDigit = str.match(/\b(20\d{2}|19\d{2})\b/);
  if (fourDigit) {
    const yr = Number(fourDigit[1]);
    if (yr >= 2000 && yr <= 2100) return yr;
  }
  return null;
}

/**
 * Interpreta valores monetários brasileiros (R$ 1.234,56), numéricos simples (3924.87),
 * preservando célula vazia como `null` (NUNCA transforma célula vazia em 0).
 */
export function parseSalaryCellAmount(raw: unknown): {
  amount: number | null;
  amountCents: MoneyCents | null;
  errorToken?: string;
} {
  if (raw === null || raw === undefined) {
    return { amount: null, amountCents: null };
  }

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return { amount: null, amountCents: null, errorToken: 'NaN' };
    }
    const c = toCents(raw);
    return { amount: fromCents(c), amountCents: c };
  }

  const str = String(raw).trim();
  if (!str || str === '-' || str === '--' || str === '—') {
    return { amount: null, amountCents: null };
  }

  if (FORMULA_ERROR_REGEX.test(str)) {
    return { amount: null, amountCents: null, errorToken: str };
  }

  // Percentage ignored
  if (/%$/.test(str)) {
    return { amount: null, amountCents: null };
  }

  // Negative parentheses e.g. "(150,00)"
  let negative = false;
  let work = str;
  if (/^\(.*\)$/.test(work)) {
    negative = true;
    work = work.slice(1, -1).trim();
  }

  work = work.replace(/^[-+]\s*/, (m) => {
    if (m.includes('-')) negative = true;
    return '';
  });

  work = work.replace(/R\$\s*/gi, '').replace(/\u00A0/g, '').replace(/\s+/g, '');
  if (!work) return { amount: null, amountCents: null };

  // Handle negative sign after R$, e.g. "R$ -1.234,56"
  if (work.startsWith('-')) {
    negative = true;
    work = work.slice(1);
  }

  let normalized = '';
  const hasComma = work.includes(',');
  const hasDot = work.includes('.');

  if (hasComma && hasDot) {
    // Compare last separator to distinguish PT-BR "1.234,56" from US "1,234.56"
    if (work.lastIndexOf(',') > work.lastIndexOf('.')) {
      normalized = work.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = work.replace(/,/g, '');
    }
  } else if (hasComma) {
    // "1234,56" or "1,234"
    const parts = work.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      normalized = `${parts[0]}.${parts[1]}`;
    } else if (parts.every((p, idx) => idx === 0 || p.length === 3)) {
      normalized = parts.join('');
    } else {
      normalized = work.replace(',', '.');
    }
  } else if (hasDot) {
    const parts = work.split('.');
    if (parts.length === 2 && parts[1].length <= 2) {
      normalized = work;
    } else if (parts.every((p, idx) => idx === 0 || p.length === 3)) {
      // Thousand separator like "3.992" or "1.000.000"
      normalized = parts.join('');
    } else {
      normalized = work;
    }
  } else {
    normalized = work;
  }

  if (!/^\d+(?:\.\d+)?$/.test(normalized)) {
    return { amount: null, amountCents: null };
  }

  const parsedNum = Number(normalized);
  if (!Number.isFinite(parsedNum)) {
    return { amount: null, amountCents: null };
  }

  const finalNum = negative ? -parsedNum : parsedNum;
  const c = cents(Math.round(finalNum * 100));
  return { amount: fromCents(c), amountCents: c };
}

export function mapSalaryStatusToken(
  raw: string,
  fallback: SalaryRecordStatus = 'received'
): SalaryRecordStatus {
  const token = normalizeTextToken(raw);
  if (!token) return fallback;
  if (/recebido parcial|parcial/.test(token)) return 'partially_received';
  if (/previsto|agendado|futuro|a receber/.test(token)) return 'expected';
  if (/cancelado|anulado|estornado/.test(token)) return 'cancelled';
  if (/confirmar|indefinido|pendente/.test(token)) return 'unknown';
  if (/recebido|pago|liquidado|confirmado/.test(token)) return 'received';
  return fallback;
}

export function mapSalaryCategoryToken(raw: string, sourceName: string): SalaryCategory {
  const token = normalizeTextToken(raw);
  if (token) {
    if (/13|decimo/.test(token)) return 'thirteenth';
    if (/ferias/.test(token)) return 'vacation';
    if (/docencia|aula|ensino|professor/.test(token)) return 'teaching';
    if (/fgts/.test(token)) return 'fgts';
    if (/beneficio|abono|vale|auxilio/.test(token)) return 'benefit';
    if (/emprestimo|consignado/.test(token)) return 'loan';
    if (/credito|comissao|bonus/.test(token)) return 'credit';
    if (/extra|eventual|servico|bico|freela/.test(token)) return 'occasional';
    if (/salario|vencimento|provento/.test(token)) return 'salary';
  }
  return classifySource(sourceName);
}

function isSummaryOrTotalRow(cells: string[]): boolean {
  const joined = normalizeTextToken(cells.slice(0, 4).join(' '));
  return /^(total(\s+geral)?|subtotal|soma|somatorio|media(\s+mensal)?|consolidado|resumo)\b/.test(
    joined
  );
}

export function classifySalaryGridCells(
  displayRows: string[][],
  formulaRows?: string[][]
): SalaryGridCellMeta[][] {
  return displayRows.map((row, rIdx) => {
    const fRow = formulaRows?.[rIdx] || [];
    return row.map((rawVal, cIdx) => {
      const displayValue = String(rawVal ?? '').trim();
      const rawFormulaCandidate = String(fRow[cIdx] ?? '').trim();
      const rawFormula =
        rawFormulaCandidate.startsWith('=') ? rawFormulaCandidate : undefined;

      if (!displayValue && !rawFormula) {
        return {
          row: rIdx,
          col: cIdx,
          displayValue: '',
          kind: 'empty' as SalaryGridCellKind,
          numericValue: null,
        };
      }

      if (FORMULA_ERROR_REGEX.test(displayValue)) {
        return {
          row: rIdx,
          col: cIdx,
          displayValue,
          rawFormula,
          kind: 'error' as SalaryGridCellKind,
          numericValue: null,
          errorToken: displayValue,
          hasFormulaWarning: true,
        };
      }

      const money = parseSalaryCellAmount(displayValue);
      if (money.amount !== null) {
        const isCurrency = /R\$/.test(displayValue) || /,\d{2}$/.test(displayValue);
        return {
          row: rIdx,
          col: cIdx,
          displayValue,
          rawFormula,
          kind: rawFormula
            ? ('formula' as SalaryGridCellKind)
            : isCurrency
              ? ('currency' as SalaryGridCellKind)
              : ('number' as SalaryGridCellKind),
          numericValue: money.amount,
        };
      }

      if (rawFormula) {
        return {
          row: rIdx,
          col: cIdx,
          displayValue,
          rawFormula,
          kind: 'formula' as SalaryGridCellKind,
          numericValue: null,
        };
      }

      const isDate =
        /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(displayValue) ||
        /^\d{4}-\d{2}-\d{2}/.test(displayValue);

      return {
        row: rIdx,
        col: cIdx,
        displayValue,
        kind: isDate ? ('date' as SalaryGridCellKind) : ('text' as SalaryGridCellKind),
      };
    });
  });
}

export function detectHeaderAndMapping(
  rows: string[][],
  sheetName: string,
  rangeA1 = ''
): { format: SalarySheetFormat; mapping: SalarySheetColumnMapping } {
  const maxScanRows = Math.min(15, rows.length);
  let bestHeaderRow = 0;
  let bestScore = -1;
  let bestMonthCols: Partial<Record<number, number>> = {};

  for (let r = 0; r < maxScanRows; r += 1) {
    const row = rows[r] || [];
    const monthHits: Partial<Record<number, number>> = {};
    let score = 0;

    row.forEach((cell, cIdx) => {
      const tok = normalizeTextToken(cell);
      if (!tok) return;
      if (/^(instituicao|empresa|orgao|fonte|origem|empregador|pagador)/.test(tok)) score += 4;
      if (/^(ano|year|exercicio|referencia)$/.test(tok)) score += 3;
      if (/^(mes|competencia|month)$/.test(tok)) score += 3;
      if (/^(valor|liquido|salario|remuneracao|recebido|total)/.test(tok)) score += 2;
      if (/^(categoria|tipo|grupo)$/.test(tok)) score += 2;
      const m = parsePortugueseMonth(cell);
      if (m && !monthHits[m.month] && !/^\d+$/.test(tok)) {
        monthHits[m.month] = cIdx;
        score += 2;
      }
    });

    if (Object.keys(monthHits).length >= 2) {
      score += Object.keys(monthHits).length * 2;
    }

    if (score > bestScore) {
      bestScore = score;
      bestHeaderRow = r;
      bestMonthCols = monthHits;
    }
  }

  const headerRow = rows[bestHeaderRow] || [];
  const monthCols: Partial<Record<number, number>> = { ...bestMonthCols };

  let institutionCol = -1;
  let sourceNameCol = -1;
  let yearCol = -1;
  let monthCol = -1;
  let valueCol = -1;
  let categoryCol = -1;
  let statusCol = -1;
  let notesCol = -1;
  const ignoredCols: number[] = [];

  headerRow.forEach((cell, cIdx) => {
    const tok = normalizeTextToken(cell);
    if (!tok) return;

    if (/^(total|total anual|soma|media)$/.test(tok)) {
      ignoredCols.push(cIdx);
      return;
    }

    if (/^(instituicao|empresa|orgao|empregador|pagador)/.test(tok) && institutionCol < 0) {
      institutionCol = cIdx;
      if (sourceNameCol < 0) sourceNameCol = cIdx;
    } else if (/^(fonte|fonte de renda|origem|descricao|vinculo)/.test(tok)) {
      sourceNameCol = cIdx;
    } else if (/^(ano|year|exercicio)/.test(tok) && yearCol < 0) {
      yearCol = cIdx;
    } else if (/^(categoria|tipo|natureza)/.test(tok) && categoryCol < 0) {
      categoryCol = cIdx;
    } else if (/^(mes|competencia|month)$/.test(tok) && monthCol < 0) {
      monthCol = cIdx;
    } else if (/^(valor|valor liquido|liquido|salario|remuneracao|recebido|amount)$/.test(tok) && valueCol < 0) {
      valueCol = cIdx;
    } else if (/^(situacao|status|estado)$/.test(tok) && statusCol < 0) {
      statusCol = cIdx;
    } else if (/^(observac|obs|nota|comentario)/.test(tok) && notesCol < 0) {
      notesCol = cIdx;
    }
  });

  if (sourceNameCol < 0) {
    sourceNameCol = institutionCol >= 0 ? institutionCol : 0;
  }

  // Horizontal format if at least 2 month columns detected; otherwise vertical if monthCol & valueCol exist
  const monthCount = Object.keys(monthCols).length;
  let format: SalarySheetFormat = monthCount >= 2 ? 'horizontal' : 'vertical';

  if (format === 'vertical' && (monthCol < 0 || valueCol < 0)) {
    // Fallback heuristic if header didn't literally name "Mês"/"Valor" cleanly
    if (headerRow.length >= 14 && monthCount >= 1) {
      format = 'horizontal';
    } else if (valueCol < 0 && headerRow.length >= 4) {
      valueCol = Math.max(0, headerRow.length - 1);
    }
  }

  const maxColCount = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const startRowIndex = Math.min(rows.length, bestHeaderRow + 1);
  const endRowIndex = Math.max(startRowIndex, rows.length - 1);
  const computedRange =
    rangeA1.trim() ||
    `A${bestHeaderRow + 1}:${indexToColumnLetters(Math.max(0, maxColCount - 1))}${Math.max(
      1,
      rows.length
    )}`;

  // Detect default fixed year from header/title rows above headerRow if yearCol is missing
  let fixedYear: number | undefined;
  if (yearCol < 0) {
    for (let r = 0; r <= bestHeaderRow; r += 1) {
      for (const c of rows[r] || []) {
        const y = parseSalaryYear(c);
        if (y) {
          fixedYear = y;
          break;
        }
      }
      if (fixedYear) break;
    }
    if (!fixedYear) {
      const mFromTab = parseSalaryYear(sheetName);
      fixedYear = mFromTab || new Date().getFullYear();
    }
  }

  return {
    format,
    mapping: {
      format,
      sheetName,
      rangeA1: computedRange,
      headerRowIndex: bestHeaderRow,
      startRowIndex,
      endRowIndex: rows.length > startRowIndex ? endRowIndex : undefined,
      institutionCol,
      sourceNameCol,
      categoryCol,
      yearCol,
      fixedYear,
      monthCol,
      valueCol,
      monthCols,
      statusCol,
      defaultStatus: 'received',
      notesCol,
      ignoredCols,
      excludedRowIndexes: [],
      ignoreTotalRows: true,
    },
  };
}

function computeGridSignatureSimple(rows: string[][]): string {
  const sample = rows.map((r) => r.join('|')).join('\n');
  let hash = 2166136261;
  for (let i = 0; i < sample.length; i += 1) {
    hash ^= sample.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `salgrid-${(hash >>> 0).toString(16)}`;
}

export function sliceRowsByMappingRange(
  fullRows: string[][],
  rangeA1?: string
): { rows: string[][]; rowOffset: number; colOffset: number } {
  if (!rangeA1 || !rangeA1.trim()) {
    return { rows: fullRows, rowOffset: 0, colOffset: 0 };
  }
  const parsed = parseA1Range(rangeA1);
  if (!parsed) {
    return { rows: fullRows, rowOffset: 0, colOffset: 0 };
  }

  // If range starts at column A row 1 (or covers full grid), keep absolute indices clean
  const startRow = Math.max(0, parsed.startRow);
  const endRow =
    parsed.endRow !== undefined
      ? Math.min(fullRows.length - 1, parsed.endRow)
      : fullRows.length - 1;
  const startCol = Math.max(0, parsed.startCol);

  const sliced: string[][] = [];
  for (let r = startRow; r <= endRow; r += 1) {
    const srcRow = fullRows[r] || [];
    const endCol =
      parsed.endCol !== undefined ? Math.min(srcRow.length - 1, parsed.endCol) : srcRow.length - 1;
    const rowSlice: string[] = [];
    for (let c = startCol; c <= endCol; c += 1) {
      rowSlice.push(srcRow[c] ?? '');
    }
    sliced.push(rowSlice);
  }

  return { rows: sliced, rowOffset: startRow, colOffset: startCol };
}

export function parseSalarySpreadsheetGrid(params: {
  rows: string[][];
  formulaRows?: string[][];
  sheetName: string;
  rangeA1?: string;
  customMapping?: SalarySheetColumnMapping;
  fallbackYear?: number;
  rowsAlreadySliced?: boolean;
}): ParsedSalaryGridResult {
  const {
    rows: rawRows,
    formulaRows,
    sheetName,
    customMapping,
    fallbackYear,
    rowsAlreadySliced = false,
  } = params;
  const effectiveRange = customMapping?.rangeA1 || params.rangeA1 || '';
  const shouldSliceExplicit =
    !rowsAlreadySliced &&
    Boolean(effectiveRange.trim()) &&
    (() => {
      const parsed = parseA1Range(effectiveRange);
      return Boolean(parsed && (parsed.startRow > 0 || parsed.startCol > 0));
    })();

  const sliced = shouldSliceExplicit
    ? sliceRowsByMappingRange(rawRows, effectiveRange)
    : { rows: rawRows, rowOffset: 0, colOffset: 0 };

  const slicedFormulas =
    shouldSliceExplicit && formulaRows
      ? sliceRowsByMappingRange(formulaRows, effectiveRange).rows
      : formulaRows;

  const rows = sliced.rows;
  const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const paddedRows = rows.map((r) => {
    const copy = r.map((c) => String(c ?? '').trim());
    while (copy.length < maxCols) copy.push('');
    return copy;
  });

  const cellMetaGrid = classifySalaryGridCells(paddedRows, slicedFormulas);
  const autoDetected = detectHeaderAndMapping(paddedRows, sheetName, effectiveRange);
  const mapping: SalarySheetColumnMapping = customMapping
    ? { ...customMapping, sheetName: customMapping.sheetName || sheetName }
    : autoDetected.mapping;

  const warnings: string[] = [];
  const errors: string[] = [];
  const parsedRows: ParsedSalaryRow[] = [];
  const seenKeysInGrid = new Set<string>();

  const ignoredSet = new Set(mapping.ignoredCols || []);
  const excludedRowSet = new Set(mapping.excludedRowIndexes || []);
  const lastRowIdx =
    mapping.endRowIndex !== undefined
      ? Math.min(paddedRows.length - 1, mapping.endRowIndex)
      : paddedRows.length - 1;

  for (let r = Math.max(0, mapping.startRowIndex); r <= lastRowIdx; r += 1) {
    if (excludedRowSet.has(r)) continue;
    const row = paddedRows[r];
    if (!row || row.every((c) => !c)) continue;
    if (mapping.ignoreTotalRows && isSummaryOrTotalRow(row)) {
      warnings.push(`Linha ${r + 1 + sliced.rowOffset} ignorada automaticamente (linha de totalização).`);
      continue;
    }

    const rawInst =
      mapping.institutionCol >= 0 && !ignoredSet.has(mapping.institutionCol)
        ? row[mapping.institutionCol] || ''
        : '';
    const rawSource =
      mapping.sourceNameCol >= 0 && !ignoredSet.has(mapping.sourceNameCol)
        ? row[mapping.sourceNameCol] || ''
        : '';

    const sourceName = (rawSource || rawInst).trim();
    const institutionName = (rawInst || rawSource).trim();
    if (!sourceName) continue;

    const yearFromCell =
      mapping.yearCol >= 0 && !ignoredSet.has(mapping.yearCol)
        ? parseSalaryYear(row[mapping.yearCol])
        : null;
    const baseYear = yearFromCell ?? mapping.fixedYear ?? fallbackYear ?? new Date().getFullYear();

    const rawCat =
      mapping.categoryCol >= 0 && !ignoredSet.has(mapping.categoryCol)
        ? row[mapping.categoryCol] || ''
        : '';
    const category = rawCat
      ? mapSalaryCategoryToken(rawCat, sourceName)
      : mapping.defaultCategory || classifySource(sourceName);

    const status =
      mapping.statusCol >= 0 && !ignoredSet.has(mapping.statusCol)
        ? mapSalaryStatusToken(row[mapping.statusCol] || '', mapping.defaultStatus)
        : mapping.defaultStatus;

    const notes =
      mapping.notesCol >= 0 && !ignoredSet.has(mapping.notesCol)
        ? (row[mapping.notesCol] || '').trim() || undefined
        : undefined;

    const normalizedSourceKey = normalizeSourceNameKey(sourceName);
    const sheetRowNum = r + 1 + sliced.rowOffset;

    if (mapping.format === 'horizontal') {
      for (let m = 1; m <= 12; m += 1) {
        const colIdx = mapping.monthCols[m];
        if (colIdx === undefined || colIdx < 0 || ignoredSet.has(colIdx)) continue;

        const cellDisplay = row[colIdx] ?? '';
        const meta = cellMetaGrid[r]?.[colIdx];
        const parsedMoney = parseSalaryCellAmount(cellDisplay);

        if (parsedMoney.errorToken) {
          warnings.push(
            `Erro de fórmula na linha ${sheetRowNum}, coluna ${indexToColumnLetters(colIdx + sliced.colOffset)} (${sourceName}, mês ${m}): ${parsedMoney.errorToken}`
          );
          continue;
        }

        // Preserve empty cell as null (never 0!)
        const headerHint = paddedRows[mapping.headerRowIndex]?.[colIdx] || '';
        const monthHint = parsePortugueseMonth(headerHint);
        const effectiveYear = yearFromCell ?? monthHint?.inferredYear ?? baseYear;
        const stableKey = `${normalizedSourceKey}::${effectiveYear}::${m}`;

        if (parsedMoney.amount !== null && seenKeysInGrid.has(stableKey)) {
          warnings.push(
            `Registro duplicado na planilha para ${sourceName} (${m}/${effectiveYear}) na linha ${sheetRowNum}.`
          );
        }
        seenKeysInGrid.add(stableKey);

        parsedRows.push({
          stableKey,
          normalizedSourceKey,
          institutionName,
          sourceName,
          category,
          year: effectiveYear,
          month: m,
          amount: parsedMoney.amount,
          amountCents: parsedMoney.amountCents,
          status,
          notes,
          sourceRow: sheetRowNum,
          sourceColLabel: indexToColumnLetters(colIdx + sliced.colOffset),
          rawCellDisplay: cellDisplay,
          rawFormula: meta?.rawFormula,
          hasFormulaWarning: meta?.hasFormulaWarning,
        });
      }
    } else {
      // Vertical layout: each row has month + value
      if (mapping.monthCol < 0 || mapping.valueCol < 0) continue;
      if (ignoredSet.has(mapping.monthCol) || ignoredSet.has(mapping.valueCol)) continue;

      const rawMonthCell = row[mapping.monthCol] || '';
      const monthInfo = parsePortugueseMonth(rawMonthCell);
      if (!monthInfo) {
        if (row[mapping.valueCol]) {
          warnings.push(
            `Linha ${sheetRowNum} (${sourceName}): mês não reconhecido "${rawMonthCell}".`
          );
        }
        continue;
      }

      const effectiveYear = yearFromCell ?? monthInfo.inferredYear ?? baseYear;
      const cellDisplay = row[mapping.valueCol] ?? '';
      const meta = cellMetaGrid[r]?.[mapping.valueCol];
      const parsedMoney = parseSalaryCellAmount(cellDisplay);

      if (parsedMoney.errorToken) {
        warnings.push(
          `Erro de fórmula na linha ${sheetRowNum} (${sourceName}, ${monthInfo.month}/${effectiveYear}): ${parsedMoney.errorToken}`
        );
        continue;
      }

      const stableKey = `${normalizedSourceKey}::${effectiveYear}::${monthInfo.month}`;
      if (seenKeysInGrid.has(stableKey)) {
        warnings.push(
          `Registro duplicado na planilha para ${sourceName} (${monthInfo.month}/${effectiveYear}) na linha ${sheetRowNum}.`
        );
      }
      seenKeysInGrid.add(stableKey);

      parsedRows.push({
        stableKey,
        normalizedSourceKey,
        institutionName,
        sourceName,
        category,
        year: effectiveYear,
        month: monthInfo.month,
        amount: parsedMoney.amount,
        amountCents: parsedMoney.amountCents,
        status,
        notes,
        sourceRow: sheetRowNum,
        sourceColLabel: indexToColumnLetters(mapping.valueCol + sliced.colOffset),
        rawCellDisplay: cellDisplay,
        rawFormula: meta?.rawFormula,
        hasFormulaWarning: meta?.hasFormulaWarning,
      });
    }
  }

  return {
    sheetName,
    rangeA1: mapping.rangeA1,
    rowCount: paddedRows.length,
    colCount: maxCols,
    detectedFormat: mapping.format,
    suggestedMapping: mapping,
    cellMetaGrid,
    parsedRows,
    warnings,
    errors,
    signature: computeGridSignatureSimple(paddedRows),
  };
}

export interface ParsedWorkbookTabGrid {
  sheetName: string;
  rows: string[][];
  formulaRows?: string[][];
}

export function extractWorkbookTabsFromBuffer(
  buffer: ArrayBuffer,
  fileName: string
): ParsedWorkbookTabGrid[] {
  if (/\.csv$/i.test(fileName)) {
    let text = '';
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      text = new TextDecoder('windows-1252').decode(buffer);
    }
    const cleanText = text.replace(/^\uFEFF/, '');
    const lines = cleanText.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) return [];
    const semiCount = (lines[0].match(/;/g) || []).length;
    const commaCount = (lines[0].match(/,/g) || []).length;
    const delimiter = semiCount >= commaCount && semiCount > 0 ? ';' : ',';
    const rows = lines.map((line) => line.split(delimiter).map((c) => c.trim().replace(/^"|"$/g, '')));
    return [{ sheetName: 'CSV', rows }];
  }

  const wb = XLSX.read(buffer, { type: 'array', cellFormula: true, cellNF: true });
  return wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    const ref = ws['!ref'];
    if (!ref) {
      return { sheetName: name, rows: [] };
    }
    const range = XLSX.utils.decode_range(ref);
    const rows: string[][] = [];
    const formulaRows: string[][] = [];

    for (let r = range.s.r; r <= range.e.r; r += 1) {
      const rowArr: string[] = [];
      const fArr: string[] = [];
      for (let c = range.s.c; c <= range.e.c; c += 1) {
        const addr = XLSX.utils.encode_cell({ r, c });
        const cell = ws[addr] as XLSX.CellObject | undefined;
        if (!cell) {
          rowArr.push('');
          fArr.push('');
          continue;
        }
        const fText = cell.f ? `=${cell.f}` : '';
        let display = '';
        if (cell.t === 'e' && cell.w) {
          display = cell.w;
        } else if (cell.w !== undefined && cell.w !== '') {
          display = String(cell.w).trim();
        } else if (cell.v !== undefined && cell.v !== null) {
          display = String(cell.v).trim();
        }
        rowArr.push(display);
        fArr.push(fText);
      }
      rows.push(rowArr);
      formulaRows.push(fArr);
    }

    return { sheetName: name, rows, formulaRows };
  }).filter((t) => t.rows.length > 0);
}
