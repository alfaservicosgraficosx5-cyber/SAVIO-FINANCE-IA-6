import type * as ExcelJSTypes from 'exceljs';
import {
  KNOWN_WORKBOOK_SHEETS,
  type ExcelBackupSnapshot,
  type ExcelCellSemanticType,
  type ExcelCellSnapshot,
  type ExcelCellStyleSnapshot,
  type ExcelColumnProfile,
  type ExcelFormulaReference,
  type ExcelInterpretedRecord,
  type ExcelReadCommand,
  type ExcelRelationshipLink,
  type ExcelSheetPurpose,
  type ExcelSheetSnapshot,
  type ExcelWorkbookSession,
  type KnownWorkbookSheetName,
} from '../../types-sub/excelIntel';
import { loadExcelWorkbookFromBytes } from './excelEngine';

function normalizeLookup(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function columnNumberToLetter(col1Based: number): string {
  let num = Math.max(1, Math.floor(col1Based));
  let res = '';
  while (num > 0) {
    const rem = (num - 1) % 26;
    res = String.fromCharCode(65 + rem) + res;
    num = Math.floor((num - 1) / 26);
  }
  return res;
}

export function matchKnownWorkbookSheet(sheetName: string): KnownWorkbookSheetName | undefined {
  const normalized = normalizeLookup(sheetName).replace(/\s+/g, '_');
  for (const known of KNOWN_WORKBOOK_SHEETS) {
    if (normalizeLookup(known).replace(/\s+/g, '_') === normalized) {
      return known;
    }
  }
  return undefined;
}

export function inferSheetPurpose(
  sheetName: string,
  headers: string[],
  rowsMatrix: string[][]
): { purpose: ExcelSheetPurpose; summary: string } {
  const known = matchKnownWorkbookSheet(sheetName);
  const nameNorm = normalizeLookup(sheetName);
  const sampleText = `${sheetName} ${headers.join(' ')} ${rowsMatrix
    .slice(0, 4)
    .flat()
    .join(' ')}`;
  const norm = normalizeLookup(sampleText);

  const byKnown: Record<KnownWorkbookSheetName, { purpose: ExcelSheetPurpose; summary: string }> = {
    LEIAME: {
      purpose: 'DOCUMENTACAO',
      summary: 'Aba de instruções, regras de uso e apresentação da planilha.',
    },
    Painel: {
      purpose: 'PAINEL_INDICADORES',
      summary: 'Painel executivo com indicadores consolidados e totais vinculados.',
    },
    Resumo_Mensal: {
      purpose: 'RESUMO_MENSAL',
      summary: 'Consolidado mensal de receitas, despesas e resultado financeiro.',
    },
    Receitas: {
      purpose: 'RECEITAS',
      summary: 'Registro detalhado de entradas, receitas e recebimentos financeiros.',
    },
    Despesas: {
      purpose: 'DESPESAS',
      summary: 'Registro detalhado de saídas, despesas e pagamentos realizados ou previstos.',
    },
    Faturas_Cartao: {
      purpose: 'FATURAS_CARTAO',
      summary: 'Controle de faturas de cartão de crédito, vencimentos e status de pagamento.',
    },
    Boletos: {
      purpose: 'BOLETOS',
      summary: 'Controle de boletos, vencimentos, beneficiários e situação de quitação.',
    },
    Boletos_Sem_Data: {
      purpose: 'BOLETOS_SEM_DATA',
      summary: 'Boletos identificados que ainda não possuem data de vencimento preenchida.',
    },
    Boticario_Recebimentos: {
      purpose: 'RECEBIMENTOS_PARCEIRO',
      summary: 'Controle específico de recebimentos e comissões vinculados ao Boticário.',
    },
    Clientes: {
      purpose: 'CLIENTES',
      summary: 'Cadastro e acompanhamento de clientes, cobranças e pendências.',
    },
    Conciliacao: {
      purpose: 'CONCILIACAO',
      summary: 'Conferência e conciliação entre extratos, recebimentos e lançamentos.',
    },
    Pendencias: {
      purpose: 'PENDENCIAS',
      summary: 'Lista de pendências financeiras, cadastrais ou itens aguardando resolução.',
    },
    Dicionario: {
      purpose: 'DICIONARIO_DADOS',
      summary: 'Dicionário de campos, categorias, siglas e regras estruturais da planilha.',
    },
  };

  if (known) {
    return byKnown[known];
  }

  // Fallback prioritizing sheet name before scanning body content (avoids e.g. 'Cliente' column in 'Pendencias' overriding)
  if (nameNorm.includes('leiame') || nameNorm.includes('instruc') || norm.includes('leiame')) {
    return byKnown.LEIAME;
  }
  if (nameNorm.includes('painel') || nameNorm.includes('dashboard') || nameNorm.includes('kpi')) {
    return byKnown.Painel;
  }
  if (nameNorm.includes('resumo') && nameNorm.includes('mensal')) {
    return byKnown.Resumo_Mensal;
  }
  if (nameNorm.includes('pendencia')) {
    return byKnown.Pendencias;
  }
  if (nameNorm.includes('conciliacao')) {
    return byKnown.Conciliacao;
  }
  if (nameNorm.includes('boticario')) {
    return byKnown.Boticario_Recebimentos;
  }
  if (nameNorm.includes('boleto') && nameNorm.includes('sem data')) {
    return byKnown.Boletos_Sem_Data;
  }
  if (nameNorm.includes('boleto')) {
    return byKnown.Boletos;
  }
  if (nameNorm.includes('fatura') || nameNorm.includes('cartao')) {
    return byKnown.Faturas_Cartao;
  }
  if (nameNorm.includes('receita')) {
    return byKnown.Receitas;
  }
  if (nameNorm.includes('despesa')) {
    return byKnown.Despesas;
  }
  if (nameNorm.includes('cliente')) {
    return byKnown.Clientes;
  }
  if (nameNorm.includes('dicionario')) {
    return byKnown.Dicionario;
  }

  if (norm.includes('resumo') && norm.includes('mensal')) return byKnown.Resumo_Mensal;
  if (norm.includes('receita') && !norm.includes('despesa')) return byKnown.Receitas;
  if (norm.includes('despesa') && !norm.includes('receita')) return byKnown.Despesas;
  if (norm.includes('fatura') || norm.includes('cartao')) return byKnown.Faturas_Cartao;
  if (norm.includes('boleto') && norm.includes('sem data')) return byKnown.Boletos_Sem_Data;
  if (norm.includes('boleto')) return byKnown.Boletos;
  if (norm.includes('boticario')) return byKnown.Boticario_Recebimentos;
  if (norm.includes('pendencia')) return byKnown.Pendencias;
  if (norm.includes('conciliacao')) return byKnown.Conciliacao;
  if (norm.includes('cliente')) return byKnown.Clientes;
  if (norm.includes('dicionario')) return byKnown.Dicionario;

  return {
    purpose: 'DESCONHECIDA',
    summary: `Aba identificada "${sheetName}" com ${headers.filter(Boolean).length} coluna(s) de dados.`,
  };
}

export function parseBrazilianOrIsoDate(raw: unknown): { iso?: string; display?: string } {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getUTCFullYear();
    const m = String(raw.getUTCMonth() + 1).padStart(2, '0');
    const d = String(raw.getUTCDate()).padStart(2, '0');
    if (y >= 1990 && y <= 2100) {
      return { iso: `${y}-${m}-${d}`, display: `${d}/${m}/${y}` };
    }
    return {};
  }

  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 30000 && raw < 80000) {
    // Excel serial date (epoch 1899-12-30)
    const utcMs = Math.round((raw - 25569) * 86400 * 1000);
    const dt = new Date(utcMs);
    if (!Number.isNaN(dt.getTime())) {
      const y = dt.getUTCFullYear();
      const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
      const d = String(dt.getUTCDate()).padStart(2, '0');
      return { iso: `${y}-${m}-${d}`, display: `${d}/${m}/${y}` };
    }
  }

  const text = String(raw ?? '').trim();
  if (!text) return {};

  // YYYY-MM-DD
  const isoMatch = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:T.*)?$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      const mm = String(m).padStart(2, '0');
      const dd = String(d).padStart(2, '0');
      return { iso: `${y}-${mm}-${dd}`, display: `${dd}/${mm}/${y}` };
    }
    return {};
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const brMatch = text.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (brMatch) {
    const d = Number(brMatch[1]);
    const m = Number(brMatch[2]);
    let y = Number(brMatch[3]);
    if (y < 100) y += 2000;
    if (isValidCalendarDate(y, m, d)) {
      const mm = String(m).padStart(2, '0');
      const dd = String(d).padStart(2, '0');
      return { iso: `${y}-${mm}-${dd}`, display: `${dd}/${mm}/${y}` };
    }
    return {};
  }

  return {};
}

function isValidCalendarDate(y: number, m: number, d: number): boolean {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d
  );
}

export function parseFlexibleLocaleNumber(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw;
  }
  const text = String(raw ?? '').trim();
  if (!text) return undefined;

  // Reject pure dates
  if (/^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}$/.test(text) || /^\d{4}-\d{2}-\d{2}/.test(text)) {
    return undefined;
  }

  const isNegativeParen = /^\(.*\)$/.test(text);
  const cleaned = text
    .replace(/R\$/gi, '')
    .replace(/[()%+\s]/g, '')
    .trim();

  if (!cleaned || !/\d/.test(cleaned)) return undefined;

  let normalized = cleaned;
  const hasComma = normalized.includes(',');
  const hasDot = normalized.includes('.');
  if (hasComma && hasDot) {
    if (normalized.lastIndexOf(',') > normalized.lastIndexOf('.')) {
      normalized = normalized.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = normalized.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = normalized.split(',');
    if (parts[parts.length - 1].length <= 2) {
      normalized = normalized.replace(',', '.');
    } else {
      normalized = normalized.replace(/,/g, '');
    }
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return undefined;
  return isNegativeParen ? -Math.abs(parsed) : parsed;
}

export function classifyColumnSemanticRole(
  headerName: string
): ExcelColumnProfile['semanticRole'] {
  const norm = normalizeLookup(headerName);
  if (!norm) return 'TEXTO';
  if (
    norm.includes('vencimento') ||
    norm.includes('pagamento') && norm.includes('data') ||
    norm === 'data' ||
    norm.startsWith('data ') ||
    norm.endsWith(' data')
  ) {
    return 'DATA';
  }
  if (norm.includes('competencia') || norm === 'mes' || norm.includes('mes ref')) {
    return 'MES_COMPETENCIA';
  }
  if (norm.includes('percent') || norm.includes('taxa') || norm.includes('comissao') || norm.includes('margem') || norm.includes('%')) {
    return 'PERCENTUAL';
  }
  if (norm.includes('qtd') || norm.includes('quant') || norm.includes('parcela')) {
    return 'QUANTIDADE';
  }
  if (
    norm.includes('valor') ||
    norm.includes('receita') ||
    norm.includes('despesa') ||
    norm.includes('total') ||
    norm.includes('saldo') ||
    norm.includes('liquido') ||
    norm.includes('bruto') ||
    norm.includes('fatura') ||
    norm.includes('preco') ||
    norm.includes('repasse')
  ) {
    return 'VALOR_MONETARIO';
  }
  if (norm.includes('categ') || norm.includes('grupo') || norm.includes('centro de custo')) {
    return 'CATEGORIA';
  }
  if (norm.includes('status') || norm.includes('situacao') || norm.includes('pago') || norm.includes('estado')) {
    return 'STATUS_PAGAMENTO';
  }
  if (norm.includes('cliente') || norm.includes('sacado') || norm.includes('pagador') || norm.includes('beneficiario') || norm.includes('fornecedor')) {
    return 'CLIENTE';
  }
  if (norm.includes('id') || norm.includes('codigo') || norm.includes('ref') || norm.includes('documento') || norm.includes('nf')) {
    return 'REFERENCIA';
  }
  if (norm.includes('descr') || norm.includes('histor') || norm.includes('observ') || norm.includes('titulo') || norm.includes('item')) {
    return 'DESCRICAO';
  }
  return 'TEXTO';
}

function extractFormulaReferences(formula: string): {
  referencedSheets: string[];
  referencedAddresses: string[];
} {
  const sheets = new Set<string>();
  const addresses = new Set<string>();

  // Quoted sheet names: 'Resumo_Mensal'!A1:B10
  const quotedRe = /'([^']+)'!(\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?)/g;
  let m: RegExpExecArray | null;
  while ((m = quotedRe.exec(formula)) !== null) {
    sheets.add(m[1]);
    addresses.add(`${m[1]}!${m[2]}`);
  }

  // Unquoted sheet names: Receitas!D2:D50
  const unquotedRe = /(?:^|[^A-Za-z0-9_'])([A-Za-z0-9_]+)!(\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?)/g;
  while ((m = unquotedRe.exec(formula)) !== null) {
    sheets.add(m[1]);
    addresses.add(`${m[1]}!${m[2]}`);
  }

  return {
    referencedSheets: Array.from(sheets),
    referencedAddresses: Array.from(addresses),
  };
}

function extractColorHex(colorObj: { argb?: string; theme?: number } | undefined): string | undefined {
  if (!colorObj) return undefined;
  if (colorObj.argb) {
    const clean = colorObj.argb.replace(/^FF/i, '');
    return `#${clean}`;
  }
  if (colorObj.theme !== undefined) {
    return `theme:${colorObj.theme}`;
  }
  return undefined;
}

function extractCellStyle(cell: ExcelJSTypes.Cell): ExcelCellStyleSnapshot {
  const style: ExcelCellStyleSnapshot = {};
  if (cell.font) {
    if (cell.font.name) style.fontName = cell.font.name;
    if (cell.font.size) style.fontSize = cell.font.size;
    if (cell.font.bold) style.fontBold = true;
    const fc = extractColorHex(cell.font.color as { argb?: string; theme?: number } | undefined);
    if (fc) style.fontColor = fc;
  }
  if (cell.fill && cell.fill.type === 'pattern' && cell.fill.fgColor) {
    const fillHex = extractColorHex(cell.fill.fgColor as { argb?: string; theme?: number });
    if (fillHex && fillHex !== '#000000' && fillHex !== '#FFFFFF') {
      style.fillColor = fillHex;
    } else if (fillHex) {
      style.fillColor = fillHex;
    }
  }
  if (cell.border) {
    const b = cell.border;
    if (b.top?.style || b.bottom?.style || b.left?.style || b.right?.style) {
      style.hasBorders = true;
    }
  }
  if (cell.alignment) {
    if (cell.alignment.horizontal) style.alignmentHorizontal = cell.alignment.horizontal;
    if (cell.alignment.vertical) style.alignmentVertical = cell.alignment.vertical;
  }
  if (cell.numFmt && cell.numFmt !== 'General') {
    style.numFmt = cell.numFmt;
  }
  return style;
}

function unpackCellValue(cell: ExcelJSTypes.Cell): {
  rawValue: unknown;
  formula?: string;
  formulaError?: string;
  richText?: string;
} {
  const val = cell.value;
  if (val === null || val === undefined) {
    return { rawValue: null };
  }
  if (typeof val === 'object' && !(val instanceof Date)) {
    const obj = val as unknown as Record<string, unknown>;
    if ('formula' in obj || 'sharedFormula' in obj) {
      const f =
        typeof obj.formula === 'string'
          ? obj.formula
          : typeof obj.sharedFormula === 'string'
            ? `SHARED:${obj.sharedFormula}`
            : undefined;
      const result = obj.result;
      if (
        result &&
        typeof result === 'object' &&
        'error' in (result as Record<string, unknown>)
      ) {
        return {
          rawValue: null,
          formula: f,
          formulaError: String((result as Record<string, unknown>).error),
        };
      }
      return {
        rawValue: result ?? null,
        formula: f,
      };
    }
    if ('error' in obj) {
      return {
        rawValue: null,
        formulaError: String(obj.error),
      };
    }
    if ('richText' in obj && Array.isArray(obj.richText)) {
      const joined = obj.richText
        .map((r: unknown) =>
          typeof r === 'object' && r !== null && 'text' in (r as Record<string, unknown>)
            ? String((r as Record<string, unknown>).text)
            : ''
        )
        .join('');
      return { rawValue: joined, richText: joined };
    }
    if ('text' in obj) {
      return { rawValue: String(obj.text) };
    }
  }
  return { rawValue: val };
}

function detectCellSemanticType(params: {
  rawValue: unknown;
  formula?: string;
  formulaError?: string;
  numFmt?: string;
  columnRole: ExcelColumnProfile['semanticRole'];
}): {
  dataType: ExcelCellSemanticType;
  numericValue?: number;
  dateIso?: string;
  displayValue: string;
} {
  const { rawValue, formula, formulaError, numFmt = '', columnRole } = params;
  if (formulaError) {
    return {
      dataType: 'error',
      displayValue: formulaError,
    };
  }
  if (rawValue === null || rawValue === undefined || String(rawValue).trim() === '') {
    if (formula) {
      return { dataType: 'formula', displayValue: `=${formula}` };
    }
    return { dataType: 'empty', displayValue: '' };
  }

  if (typeof rawValue === 'boolean') {
    return { dataType: 'boolean', displayValue: rawValue ? 'Sim' : 'Não' };
  }

  const isDateFmt = /[dm]{1,2}[\/\-][dm]{1,2}|yy/i.test(numFmt) && !/\[h\]|mm:ss/i.test(numFmt);
  if (rawValue instanceof Date || columnRole === 'DATA' || isDateFmt) {
    const parsedDt = parseBrazilianOrIsoDate(rawValue);
    if (parsedDt.iso && parsedDt.display) {
      return {
        dataType: formula ? 'formula' : 'date',
        dateIso: parsedDt.iso,
        displayValue: parsedDt.display,
      };
    }
  }

  const isCurrencyFmt = /R\$|\$|#,##0\.00|0\.00/.test(numFmt);
  const isPercentFmt = /%/.test(numFmt);
  const numVal = parseFlexibleLocaleNumber(rawValue);

  if (numVal !== undefined) {
    if (isPercentFmt || columnRole === 'PERCENTUAL' || String(rawValue).includes('%')) {
      const normalizedPct =
        isPercentFmt && Math.abs(numVal) <= 1 ? numVal * 100 : numVal;
      return {
        dataType: formula ? 'formula' : 'percentage',
        numericValue: normalizedPct,
        displayValue: `${normalizedPct.toFixed(2).replace('.', ',')}%`,
      };
    }
    if (
      isCurrencyFmt ||
      columnRole === 'VALOR_MONETARIO' ||
      String(rawValue).includes('R$')
    ) {
      return {
        dataType: formula ? 'formula' : 'currency',
        numericValue: numVal,
        displayValue: `R$ ${numVal.toLocaleString('pt-BR', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`,
      };
    }
    if (columnRole === 'QUANTIDADE') {
      return {
        dataType: formula ? 'formula' : 'quantity',
        numericValue: numVal,
        displayValue: String(numVal),
      };
    }
    return {
      dataType: formula ? 'formula' : 'number',
      numericValue: numVal,
      displayValue: String(numVal),
    };
  }

  return {
    dataType: formula ? 'formula' : 'text',
    displayValue: String(rawValue).trim(),
  };
}

function detectHeaderRowIndex(ws: ExcelJSTypes.Worksheet, maxCol: number): number {
  const rowCount = Math.min(ws.rowCount || 1, 15);
  let bestRow = 1;
  let bestScore = -1;
  for (let r = 1; r <= rowCount; r += 1) {
    const row = ws.getRow(r);
    let nonEmptyTextCols = 0;
    let semanticHits = 0;
    const distinctValues = new Set<string>();
    for (let c = 1; c <= maxCol; c += 1) {
      const cell = row.getCell(c);
      if (cell.isMerged && cell.master && cell.master.address !== cell.address) {
        continue;
      }
      const { rawValue } = unpackCellValue(cell);
      const text = rawValue !== null && rawValue !== undefined ? String(rawValue).trim() : '';
      if (!text) continue;
      distinctValues.add(text.toLowerCase());
      if (parseFlexibleLocaleNumber(text) === undefined) {
        nonEmptyTextCols += 1;
      }
      if (classifyColumnSemanticRole(text) !== 'TEXTO') {
        semanticHits += 1;
      }
    }
    if (distinctValues.size < 2) continue;
    const score = nonEmptyTextCols + semanticHits * 3;
    if (score > bestScore && nonEmptyTextCols >= 2) {
      bestScore = score;
      bestRow = r;
    }
  }
  return bestRow;
}

function extractSheetMergeMap(ws: ExcelJSTypes.Worksheet): {
  mergedRanges: string[];
  cellToMergeRange: Map<string, string>;
} {
  const modelMerges = (ws.model as { merges?: string[] } | undefined)?.merges;
  const mergedRanges = Array.isArray(modelMerges) ? [...modelMerges] : [];
  const cellToMergeRange = new Map<string, string>();

  for (const rangeStr of mergedRanges) {
    const parts = rangeStr.split(':');
    if (parts.length !== 2) continue;
    const start = parts[0].match(/^([A-Z]+)(\d+)$/i);
    const end = parts[1].match(/^([A-Z]+)(\d+)$/i);
    if (!start || !end) continue;
    const c1 = letterToColumnNumber(start[1]);
    const r1 = Number(start[2]);
    const c2 = letterToColumnNumber(end[1]);
    const r2 = Number(end[2]);
    for (let r = r1; r <= r2; r += 1) {
      for (let c = c1; c <= c2; c += 1) {
        cellToMergeRange.set(`${columnNumberToLetter(c)}${r}`, rangeStr);
      }
    }
  }
  return { mergedRanges, cellToMergeRange };
}

function letterToColumnNumber(letters: string): number {
  let num = 0;
  const up = letters.toUpperCase();
  for (let i = 0; i < up.length; i += 1) {
    num = num * 26 + (up.charCodeAt(i) - 64);
  }
  return num;
}

function buildRowCompetenceYm(dateIso: string | undefined, rawCompetence: string | undefined): string | undefined {
  if (dateIso) return dateIso.slice(0, 7);
  if (!rawCompetence) return undefined;
  const ymMatch = rawCompetence.match(/(\d{4})[\/\-](\d{1,2})/);
  if (ymMatch) {
    return `${ymMatch[1]}-${String(Number(ymMatch[2])).padStart(2, '0')}`;
  }
  const myMatch = rawCompetence.match(/(\d{1,2})[\/\-](\d{4})/);
  if (myMatch) {
    return `${myMatch[2]}-${String(Number(myMatch[1])).padStart(2, '0')}`;
  }
  const monthNames: Record<string, string> = {
    janeiro: '01', jan: '01',
    fevereiro: '02', fev: '02',
    marco: '03', mar: '03',
    abril: '04', abr: '04',
    maio: '05', mai: '05',
    junho: '06', jun: '06',
    julho: '07', jul: '07',
    agosto: '08', ago: '08',
    setembro: '09', set: '09',
    outubro: '10', out: '10',
    novembro: '11', nov: '11',
    dezembro: '12', dez: '12',
  };
  const norm = normalizeLookup(rawCompetence);
  for (const [label, mm] of Object.entries(monthNames)) {
    if (norm.includes(label)) {
      const yearMatch = norm.match(/\b(20\d{2})\b/);
      return `${yearMatch ? yearMatch[1] : '2026'}-${mm}`;
    }
  }
  return undefined;
}

function readWorksheetSnapshot(
  ws: ExcelJSTypes.Worksheet,
  index: number
): ExcelSheetSnapshot {
  const rowCount = Math.max(ws.rowCount || 0, ws.actualRowCount || 0);
  const colCount = Math.max(ws.columnCount || 0, ws.actualColumnCount || 0, 1);
  const { mergedRanges, cellToMergeRange } = extractSheetMergeMap(ws);
  const headerRowNumber = rowCount > 0 ? detectHeaderRowIndex(ws, colCount) : 1;

  // Read headers first so cell detection has full column context
  const headers: string[] = [];
  const headerRow = ws.getRow(headerRowNumber);
  for (let c = 1; c <= colCount; c += 1) {
    const { rawValue } = unpackCellValue(headerRow.getCell(c));
    const hText = rawValue !== null && rawValue !== undefined ? String(rawValue).trim() : '';
    headers.push(hText || `Coluna_${columnNumberToLetter(c)}`);
  }

  const columnRoles = headers.map((h) => classifyColumnSemanticRole(h));
  const cells: ExcelCellSnapshot[] = [];
  const rowsMatrix: string[][] = [];
  const formulas: ExcelFormulaReference[] = [];
  const interpretedRecords: ExcelInterpretedRecord[] = [];
  const categoriesSet = new Set<string>();
  const fillsSet = new Set<string>();
  const fontsSet = new Set<string>();

  let styledCellsCount = 0;
  let currencyFormattedCount = 0;
  let dateFormattedCount = 0;
  let percentFormattedCount = 0;
  let borderedCellsCount = 0;
  let totalsNumericCount = 0;

  const colStats = headers.map((h, idx) => ({
    colIndex: idx + 1,
    colLetter: columnNumberToLetter(idx + 1),
    headerName: h,
    semanticRole: columnRoles[idx],
    detectedNumFmt: undefined as string | undefined,
    nonEmptyCount: 0,
    emptyCount: 0,
    formulaCount: 0,
    currentWidth: ws.getColumn(idx + 1).width,
  }));

  for (let r = 1; r <= rowCount; r += 1) {
    const row = ws.getRow(r);
    const rowStrings: string[] = [];
    let rowHasContent = false;

    for (let c = 1; c <= colCount; c += 1) {
      const cell = row.getCell(c);
      const colLetter = columnNumberToLetter(c);
      const address = `${colLetter}${r}`;
      const style = extractCellStyle(cell);
      const unpacked = unpackCellValue(cell);
      const columnRole = columnRoles[c - 1];
      const semantic = detectCellSemanticType({
        rawValue: unpacked.rawValue,
        formula: unpacked.formula,
        formulaError: unpacked.formulaError,
        numFmt: style.numFmt,
        columnRole,
      });

      if (semantic.dataType !== 'empty') {
        rowHasContent = true;
      }

      if (style.fillColor || style.fontBold || style.hasBorders || style.numFmt) {
        styledCellsCount += 1;
      }
      if (style.fillColor) fillsSet.add(style.fillColor);
      if (style.fontName) fontsSet.add(style.fontName);
      if (style.hasBorders) borderedCellsCount += 1;
      if (semantic.dataType === 'currency' || /R\$|\$/.test(style.numFmt || '')) {
        currencyFormattedCount += 1;
      }
      if (semantic.dataType === 'date') dateFormattedCount += 1;
      if (semantic.dataType === 'percentage') percentFormattedCount += 1;
      if (semantic.numericValue !== undefined) totalsNumericCount += 1;

      const mergeRange = cellToMergeRange.get(address);
      const isMerged = Boolean(mergeRange) || Boolean(cell.isMerged);

      const snapshot: ExcelCellSnapshot = {
        sheetName: ws.name,
        address,
        row: r,
        col: c,
        colLetter,
        headerName: headers[c - 1],
        rawValue: unpacked.rawValue,
        displayValue: semantic.displayValue,
        numericValue: semantic.numericValue,
        dateIso: semantic.dateIso,
        formula: unpacked.formula,
        formulaError: unpacked.formulaError,
        dataType: semantic.dataType,
        isMerged,
        mergeRange,
        style,
      };
      cells.push(snapshot);
      rowStrings.push(semantic.displayValue);

      if (r > headerRowNumber) {
        if (semantic.dataType === 'empty') {
          colStats[c - 1].emptyCount += 1;
        } else {
          colStats[c - 1].nonEmptyCount += 1;
          if (style.numFmt && !colStats[c - 1].detectedNumFmt) {
            colStats[c - 1].detectedNumFmt = style.numFmt;
          }
        }
        if (unpacked.formula) {
          colStats[c - 1].formulaCount += 1;
        }
      }

      if (unpacked.formula) {
        const refs = extractFormulaReferences(unpacked.formula);
        formulas.push({
          sheetName: ws.name,
          address,
          headerName: headers[c - 1],
          formula: unpacked.formula,
          evaluatedDisplay: semantic.displayValue,
          evaluatedNumber: semantic.numericValue,
          hasError: Boolean(unpacked.formulaError),
          referencedSheets: refs.referencedSheets,
          referencedAddresses: refs.referencedAddresses,
        });
      }
    }

    rowsMatrix.push(rowStrings);

    if (r > headerRowNumber && rowHasContent) {
      // Build contextual semantic interpretation for this row
      const rowCells = cells.slice(cells.length - colCount);
      const fields: Record<string, string> = {};
      let dateIso: string | undefined;
      let dateDisplay: string | undefined;
      let rawCompetence: string | undefined;
      let amount: number | undefined;
      let percentage: number | undefined;
      let quantity: number | undefined;
      let category: string | undefined;
      let description: string | undefined;
      let paymentStatus: string | undefined;
      let clientName: string | undefined;
      let referenceId: string | undefined;
      let hasFormula = false;

      rowCells.forEach((rc, idx) => {
        const header = headers[idx];
        const role = columnRoles[idx];
        if (rc.displayValue) {
          fields[header] = rc.displayValue;
        }
        if (rc.formula) hasFormula = true;

        if ((role === 'DATA' || rc.dataType === 'date') && !dateIso && rc.dateIso) {
          dateIso = rc.dateIso;
          dateDisplay = rc.displayValue;
        } else if (role === 'MES_COMPETENCIA' && rc.displayValue && !rawCompetence) {
          rawCompetence = rc.displayValue;
        } else if (role === 'VALOR_MONETARIO' && amount === undefined && rc.numericValue !== undefined) {
          amount = rc.numericValue;
        } else if (role === 'PERCENTUAL' && percentage === undefined && rc.numericValue !== undefined) {
          percentage = rc.numericValue;
        } else if (role === 'QUANTIDADE' && quantity === undefined && rc.numericValue !== undefined) {
          quantity = rc.numericValue;
        } else if (role === 'CATEGORIA' && rc.displayValue && !category) {
          category = rc.displayValue;
          categoriesSet.add(rc.displayValue);
        } else if (role === 'STATUS_PAGAMENTO' && rc.displayValue && !paymentStatus) {
          paymentStatus = rc.displayValue;
        } else if (role === 'CLIENTE' && rc.displayValue && !clientName) {
          clientName = rc.displayValue;
        } else if (role === 'REFERENCIA' && rc.displayValue && !referenceId) {
          referenceId = rc.displayValue;
        } else if (role === 'DESCRICAO' && rc.displayValue && !description) {
          description = rc.displayValue;
        }
      });

      // Fallback numeric inference only when sheet has monetary rows and header wasn't explicitly classified
      if (amount === undefined) {
        const monetaryCell = rowCells.find((rc) => rc.dataType === 'currency');
        if (monetaryCell?.numericValue !== undefined) {
          amount = monetaryCell.numericValue;
        }
      }
      if (!description) {
        const firstText = rowCells.find(
          (rc, idx) =>
            rc.dataType === 'text' &&
            rc.displayValue &&
            columnRoles[idx] !== 'STATUS_PAGAMENTO' &&
            columnRoles[idx] !== 'CATEGORIA'
        );
        if (firstText) description = firstText.displayValue;
      }

      const purposeInfo = inferSheetPurpose(ws.name, headers, rowsMatrix);
      interpretedRecords.push({
        id: `${ws.name}#R${r}`,
        sheetName: ws.name,
        sheetPurpose: purposeInfo.purpose,
        rowNumber: r,
        dateIso,
        dateDisplay,
        competenceYm: buildRowCompetenceYm(dateIso, rawCompetence),
        amount,
        percentage,
        quantity,
        category,
        description,
        paymentStatus,
        clientName,
        referenceId,
        hasFormula,
        fields,
      });
    }
  }

  const purposeInfo = inferSheetPurpose(ws.name, headers, rowsMatrix);
  const autoFilterObj = ws.autoFilter;
  const autoFilterRange =
    typeof autoFilterObj === 'string'
      ? autoFilterObj
      : autoFilterObj && typeof autoFilterObj === 'object'
        ? JSON.stringify(autoFilterObj)
        : undefined;

  let frozenRowCount = 0;
  let frozenColCount = 0;
  if (Array.isArray(ws.views) && ws.views.length > 0) {
    const v = ws.views[0] as { state?: string; ySplit?: number; xSplit?: number };
    if (v.state === 'frozen') {
      frozenRowCount = v.ySplit || 0;
      frozenColCount = v.xSplit || 0;
    }
  }

  const usedRangeA1 =
    rowCount > 0 ? `A1:${columnNumberToLetter(colCount)}${rowCount}` : 'A1:A1';

  return {
    index,
    name: ws.name,
    knownSheetMatch: matchKnownWorkbookSheet(ws.name),
    purpose: purposeInfo.purpose,
    purposeSummary: purposeInfo.summary,
    headerRowNumber,
    headers,
    columnProfiles: colStats,
    usedRangeA1,
    rowCount,
    dataRowCount: interpretedRecords.length,
    colCount,
    mergedRanges,
    hasAutoFilter: Boolean(autoFilterRange),
    autoFilterRange,
    frozenRowCount,
    frozenColCount,
    cells,
    rowsMatrix,
    formulas,
    interpretedRecords,
    categoriesDetected: Array.from(categoriesSet),
    totalsNumericCount,
    formattingSummary: {
      styledCellsCount,
      currencyFormattedCount,
      dateFormattedCount,
      percentFormattedCount,
      distinctFills: Array.from(fillsSet),
      distinctFonts: Array.from(fontsSet),
      borderedCellsCount,
    },
  };
}

export function mapWorkbookRelationships(
  sheets: ExcelSheetSnapshot[]
): ExcelRelationshipLink[] {
  const links: ExcelRelationshipLink[] = [];
  const seen = new Set<string>();

  // 1. Cross-sheet Excel formulas
  for (const sheet of sheets) {
    for (const f of sheet.formulas) {
      f.referencedSheets.forEach((targetSheet) => {
        if (targetSheet === sheet.name) return;
        const key = `F::${sheet.name}::${f.address}::${targetSheet}`;
        if (seen.has(key)) return;
        seen.add(key);
        links.push({
          fromSheet: sheet.name,
          fromAddress: f.address,
          toSheet: targetSheet,
          toAddress: f.referencedAddresses.find((a) => a.startsWith(`${targetSheet}!`)),
          relationKind: 'FORMULA_CROSS_SHEET',
          detail: `Fórmula "${f.formula}" em ${sheet.name}!${f.address} referencia a aba "${targetSheet}".`,
        });
      });
    }
  }

  // 2. Client name cross-links between Clientes and financial sheets
  const clientsSheet = sheets.find((s) => s.purpose === 'CLIENTES');
  if (clientsSheet) {
    const clientNames = new Set(
      clientsSheet.interpretedRecords
        .map((r) => normalizeLookup(r.clientName || r.description || ''))
        .filter((n) => n.length >= 3)
    );
    for (const sheet of sheets) {
      if (sheet.name === clientsSheet.name) continue;
      for (const rec of sheet.interpretedRecords) {
        const candidate = normalizeLookup(rec.clientName || '');
        if (candidate && clientNames.has(candidate)) {
          const key = `C::${sheet.name}::R${rec.rowNumber}::${candidate}`;
          if (seen.has(key)) continue;
          seen.add(key);
          links.push({
            fromSheet: sheet.name,
            fromAddress: `Linha ${rec.rowNumber}`,
            toSheet: clientsSheet.name,
            relationKind: 'REFERENCIA_CLIENTE',
            detail: `Cliente "${rec.clientName}" na aba "${sheet.name}" está vinculado ao cadastro em "${clientsSheet.name}".`,
          });
        }
      }
    }
  }

  // 3. Conciliacao <-> Receitas/Despesas/Faturas
  const conciliacaoSheet = sheets.find((s) => s.purpose === 'CONCILIACAO');
  if (conciliacaoSheet) {
    const targetSheets = sheets
      .filter((s) => s.purpose === 'RECEITAS' || s.purpose === 'DESPESAS' || s.purpose === 'FATURAS_CARTAO')
      .map((s) => s.name);
    for (const target of targetSheets) {
      const key = `CONC::${conciliacaoSheet.name}::${target}`;
      if (!seen.has(key)) {
        seen.add(key);
        links.push({
          fromSheet: conciliacaoSheet.name,
          fromAddress: conciliacaoSheet.usedRangeA1,
          toSheet: target,
          relationKind: 'CONCILIACAO',
          detail: `Aba "${conciliacaoSheet.name}" concilia valores com "${target}".`,
        });
      }
    }
  }

  return links;
}

/**
 * ABRIR_EXCEL: abre e interpreta o arquivo preservando cópia de segurança binária imutável.
 */
export async function openAndInspectExcelWorkbook(params: {
  bytes: Uint8Array;
  fileName: string;
  onProgress?: (pct: number, stage: string) => void;
}): Promise<ExcelWorkbookSession> {
  const { bytes, fileName, onProgress } = params;
  onProgress?.(10, 'Abrindo arquivo Excel e criando cópia de segurança...');

  const { workbook, normalizedXlsxBytes, extension, sourceFormatNote } =
    await loadExcelWorkbookFromBytes(bytes, fileName);

  const sheets: ExcelSheetSnapshot[] = [];
  const totalSheets = Math.max(1, workbook.worksheets.length);

  workbook.worksheets.forEach((ws, idx) => {
    const pct = 20 + Math.round(((idx + 1) / totalSheets) * 60);
    onProgress?.(pct, `Lendo aba ${idx + 1}/${totalSheets}: ${ws.name}...`);
    sheets.push(readWorksheetSnapshot(ws, idx));
  });

  onProgress?.(88, 'Mapeando fórmulas e relacionamentos entre abas...');
  const relationships = mapWorkbookRelationships(sheets);

  const recognizedSet = new Set<KnownWorkbookSheetName>();
  sheets.forEach((s) => {
    if (s.knownSheetMatch) recognizedSet.add(s.knownSheetMatch);
  });

  const recognizedKnownSheets = KNOWN_WORKBOOK_SHEETS.filter((k) => recognizedSet.has(k));
  const missingKnownSheets = KNOWN_WORKBOOK_SHEETS.filter((k) => !recognizedSet.has(k));

  const totalFormulasCount = sheets.reduce((sum, s) => sum + s.formulas.length, 0);
  const totalRecordsCount = sheets.reduce((sum, s) => sum + s.dataRowCount, 0);
  const allCategories = Array.from(new Set(sheets.flatMap((s) => s.categoriesDetected)));

  const baseName = fileName.replace(/\.(xlsx|xls)$/i, '');
  const nowIso = new Date().toISOString();
  const backup: ExcelBackupSnapshot = {
    fileName,
    backupFileName: `${baseName}_BACKUP_ORIGINAL_${nowIso.slice(0, 10)}.xlsx`,
    createdAtIso: nowIso,
    byteLength: normalizedXlsxBytes.byteLength,
    sheetCount: sheets.length,
    formulaCount: totalFormulasCount,
    totalDataRows: totalRecordsCount,
    originalBytes: normalizedXlsxBytes,
  };

  onProgress?.(100, 'Leitura e interpretação concluídas com preservação total dos dados.');

  return {
    id: `xlsx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    fileName,
    fileExtension: extension,
    importedAtIso: nowIso,
    sourceFormatNote,
    backup,
    sheets,
    recognizedKnownSheets,
    missingKnownSheets,
    relationships,
    totalRecordsCount,
    totalFormulasCount,
    allCategories,
    executedReadCommands: [
      'ABRIR_EXCEL',
      'LER_ABAS',
      'LER_CABECALHOS',
      'LER_LINHAS',
      'LER_CELULAS',
      'LER_FORMULAS',
      'LER_FORMATACAO',
      'LER_DATAS',
      'LER_VALORES',
      'LER_CATEGORIAS',
      'MAPEAR_RELACIONAMENTOS',
    ],
  };
}

/**
 * Dispatcher explícito para os 11 comandos de leitura do protocolo.
 */
export function executeExcelReadCommand(
  session: ExcelWorkbookSession,
  command: ExcelReadCommand,
  sheetName?: string
): unknown {
  const targetSheets = sheetName
    ? session.sheets.filter((s) => s.name === sheetName)
    : session.sheets;

  switch (command) {
    case 'ABRIR_EXCEL':
      return {
        fileName: session.fileName,
        extension: session.fileExtension,
        backupFileName: session.backup.backupFileName,
        sheetCount: session.sheets.length,
      };
    case 'LER_ABAS':
      return targetSheets.map((s) => ({
        name: s.name,
        knownSheetMatch: s.knownSheetMatch,
        purpose: s.purpose,
        purposeSummary: s.purposeSummary,
        usedRangeA1: s.usedRangeA1,
        dataRowCount: s.dataRowCount,
      }));
    case 'LER_CABECALHOS':
      return targetSheets.map((s) => ({
        sheetName: s.name,
        headerRowNumber: s.headerRowNumber,
        headers: s.headers,
        columnProfiles: s.columnProfiles,
      }));
    case 'LER_LINHAS':
      return targetSheets.flatMap((s) => s.interpretedRecords);
    case 'LER_CELULAS':
      return targetSheets.flatMap((s) => s.cells);
    case 'LER_FORMULAS':
      return targetSheets.flatMap((s) => s.formulas);
    case 'LER_FORMATACAO':
      return targetSheets.map((s) => ({
        sheetName: s.name,
        formattingSummary: s.formattingSummary,
        mergedRanges: s.mergedRanges,
        hasAutoFilter: s.hasAutoFilter,
        frozenRowCount: s.frozenRowCount,
      }));
    case 'LER_DATAS':
      return targetSheets.flatMap((s) =>
        s.interpretedRecords
          .filter((r) => r.dateIso || r.competenceYm)
          .map((r) => ({
            sheetName: r.sheetName,
            rowNumber: r.rowNumber,
            dateIso: r.dateIso,
            dateDisplay: r.dateDisplay,
            competenceYm: r.competenceYm,
          }))
      );
    case 'LER_VALORES':
      return targetSheets.flatMap((s) =>
        s.interpretedRecords
          .filter(
            (r) =>
              r.amount !== undefined || r.percentage !== undefined || r.quantity !== undefined
          )
          .map((r) => ({
            sheetName: r.sheetName,
            rowNumber: r.rowNumber,
            description: r.description,
            amount: r.amount,
            percentage: r.percentage,
            quantity: r.quantity,
          }))
      );
    case 'LER_CATEGORIAS':
      return Array.from(new Set(targetSheets.flatMap((s) => s.categoriesDetected)));
    case 'MAPEAR_RELACIONAMENTOS':
      return sheetName
        ? session.relationships.filter(
            (rel) => rel.fromSheet === sheetName || rel.toSheet === sheetName
          )
        : session.relationships;
  }
}
