import { validateSpreadsheetId, validateTabName } from '../../services/googleSheetsEditorService';
import type {
  ParsedSalaryRow,
  SalarySheetColumnMapping,
} from '../../types-sub/salarySheet';

export interface ParsedA1Range {
  sheetName?: string;
  startCol: number; // 0-indexed
  startRow: number; // 0-indexed
  endCol?: number; // 0-indexed inclusive
  endRow?: number; // 0-indexed inclusive
  normalizedRange: string;
}

export function columnLettersToIndex(letters: string): number {
  const upper = letters.trim().toUpperCase();
  if (!/^[A-Z]{1,4}$/.test(upper)) return -1;
  let result = 0;
  for (let i = 0; i < upper.length; i += 1) {
    result = result * 26 + (upper.charCodeAt(i) - 64);
  }
  return result - 1;
}

export function indexToColumnLetters(index: number): string {
  if (!Number.isInteger(index) || index < 0) return 'A';
  let n = index;
  let out = '';
  while (n >= 0) {
    out = String.fromCharCode((n % 26) + 65) + out;
    n = Math.floor(n / 26) - 1;
  }
  return out;
}

export function parseA1Range(rawRange: string): ParsedA1Range | null {
  const trimmed = rawRange.trim();
  if (!trimmed) return null;

  let sheetName: string | undefined;
  let rect = trimmed;

  const bangIdx = trimmed.indexOf('!');
  if (bangIdx >= 0) {
    const rawSheet = trimmed.slice(0, bangIdx).trim();
    sheetName = rawSheet.replace(/^'/, '').replace(/'$/, '').replace(/''/g, "'");
    rect = trimmed.slice(bangIdx + 1).trim();
  }

  const match = rect.match(/^([A-Za-z]{1,4})(\d+)?(?::([A-Za-z]{1,4})(\d+)?)?$/);
  if (!match) return null;

  const startCol = columnLettersToIndex(match[1]);
  const startRow = match[2] ? Number(match[2]) - 1 : 0;
  const endCol = match[3] ? columnLettersToIndex(match[3]) : startCol;
  const endRow = match[4] ? Number(match[4]) - 1 : undefined;

  if (startCol < 0 || startRow < 0) return null;
  if (endCol !== undefined && endCol < startCol) return null;
  if (endRow !== undefined && endRow < startRow) return null;

  return {
    sheetName,
    startCol,
    startRow,
    endCol,
    endRow,
    normalizedRange: rect.toUpperCase(),
  };
}

export function validateSalarySheetTarget(params: {
  spreadsheetId: string;
  sheetName: string;
  rangeA1?: string;
}): { ok: true } | { ok: false; error: string } {
  try {
    validateSpreadsheetId(params.spreadsheetId);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'ID da planilha inválido.' };
  }

  if (params.sheetName) {
    try {
      validateTabName(params.sheetName);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Nome da aba inválido.' };
    }
  }

  if (params.rangeA1 && params.rangeA1.trim()) {
    const parsed = parseA1Range(params.rangeA1);
    if (!parsed) {
      return {
        ok: false,
        error: 'Intervalo A1 inválido. Use formatos como A1:O24 ou B2:N30.',
      };
    }
  }

  return { ok: true };
}

export function validateSalaryColumnMapping(
  mapping: SalarySheetColumnMapping
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!mapping.sheetName.trim()) {
    errors.push('Selecione uma aba da planilha.');
  }
  if (mapping.sourceNameCol < 0 && mapping.institutionCol < 0) {
    errors.push('Selecione ao menos a coluna de Instituição ou Fonte de renda.');
  }
  if (mapping.yearCol < 0 && (!mapping.fixedYear || mapping.fixedYear < 2000 || mapping.fixedYear > 2100)) {
    errors.push('Selecione a coluna de Ano ou informe um Ano fixo válido.');
  }
  if (mapping.headerRowIndex < 0) {
    errors.push('A linha do cabeçalho deve ser válida (>= 1).');
  }
  if (mapping.startRowIndex <= mapping.headerRowIndex) {
    errors.push('A linha inicial de dados deve ficar abaixo da linha de cabeçalho.');
  }
  if (mapping.endRowIndex !== undefined && mapping.endRowIndex < mapping.startRowIndex) {
    errors.push('A linha final deve ser maior ou igual à linha inicial.');
  }

  if (mapping.format === 'horizontal') {
    const mappedMonths = Object.entries(mapping.monthCols || {}).filter(
      ([, colIdx]) => typeof colIdx === 'number' && colIdx >= 0 && !mapping.ignoredCols.includes(colIdx)
    );
    if (mappedMonths.length === 0) {
      errors.push('No formato horizontal, mapeie ao menos uma coluna de mês (Jan–Dez).');
    }
  } else {
    if (mapping.monthCol < 0) {
      errors.push('No formato vertical, selecione a coluna de Mês.');
    }
    if (mapping.valueCol < 0) {
      errors.push('No formato vertical, selecione a coluna de Valor.');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export function validateParsedSalaryRows(rows: ParsedSalaryRow[]): {
  validRows: ParsedSalaryRow[];
  warnings: string[];
  errors: string[];
} {
  const validRows: ParsedSalaryRow[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];

  for (const row of rows) {
    if (!row.sourceName.trim()) {
      errors.push(`Linha ${row.sourceRow}: nome da fonte/instituição ausente.`);
      continue;
    }
    if (!Number.isInteger(row.year) || row.year < 2000 || row.year > 2100) {
      errors.push(`Linha ${row.sourceRow} (${row.sourceName}): ano inválido (${row.year}).`);
      continue;
    }
    if (!Number.isInteger(row.month) || row.month < 1 || row.month > 12) {
      errors.push(`Linha ${row.sourceRow} (${row.sourceName}): mês inválido (${row.month}).`);
      continue;
    }
    if (row.amount !== null && (!Number.isFinite(row.amount) || row.amount < 0)) {
      warnings.push(
        `Linha ${row.sourceRow} (${row.sourceName}, ${row.month}/${row.year}): valor negativo ou inválido ignorado (${row.rawCellDisplay}).`
      );
      continue;
    }
    if (row.hasFormulaWarning) {
      warnings.push(
        `Linha ${row.sourceRow} (${row.sourceName}, ${row.month}/${row.year}): fórmula/erro detectado (${row.rawCellDisplay}).`
      );
    }
    validRows.push(row);
  }

  return { validRows, warnings, errors };
}
