import { sanitizeCellForSheet } from '../utils/sheetGuard';
import {
  ensureOkResponse,
  fetchGoogleSpreadsheetMetadata,
  GoogleSpreadsheetMetadata,
} from './googleWorkspace';

export type SheetCellDataType =
  | 'empty'
  | 'number'
  | 'currency'
  | 'date'
  | 'formula'
  | 'text';

export interface LoadedSheetCell {
  row1Based: number;
  col1Based: number;
  colLetter: string;
  a1Ref: string;
  displayValue: string;
  formulaValue?: string;
  dataType: SheetCellDataType;
  securityWarning?: string;
}

export interface LoadedSheetRow {
  rowNumber1Based: number;
  rowIdHint: string;
  cells: LoadedSheetCell[];
}

export interface LoadedSheetRangeData {
  spreadsheetId: string;
  tabTitle: string;
  rangeRequested: string;
  signature: string;
  headers: string[];
  rows: LoadedSheetRow[];
  rawMatrix: string[][];
  totalRows: number;
  totalCols: number;
  warnings: string[];
}

export interface PendingCellEdit {
  key: string;
  tabTitle: string;
  row1Based: number;
  col1Based: number;
  a1Ref: string;
  previousValue: string;
  nextValue: string;
}

const MAX_REQUEST_PAYLOAD_BYTES = 4 * 1024 * 1024;
const MAX_RANGE_ROW_LIMIT = 50000;

export function validateSpreadsheetId(input: string): string {
  const raw = (input || '').trim();
  if (!raw) {
    throw new Error('Informe o ID ou link da planilha Google Sheets.');
  }
  const urlMatch = raw.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  const candidate = urlMatch && urlMatch[1] ? urlMatch[1] : raw;

  if (!/^[a-zA-Z0-9_-]{8,128}$/.test(candidate)) {
    throw new Error(
      'ID da planilha inválido. Cole a URL oficial do Google Sheets ou um ID válido.'
    );
  }
  return candidate;
}

export function validateTabName(tabTitle: string): string {
  const clean = (tabTitle || '').replace(/[\r\n\t\0]/g, ' ').trim();
  if (!clean || clean.length > 120) {
    throw new Error('Nome da aba inválido ou acima de 120 caracteres.');
  }
  return clean;
}

export function quoteSheetTabTitle(tabTitle: string): string {
  const clean = validateTabName(tabTitle);
  return `'${clean.replace(/'/g, "''")}'`;
}

export function columnIndexToLetter(zeroBasedIndex: number): string {
  if (!Number.isInteger(zeroBasedIndex) || zeroBasedIndex < 0) {
    throw new Error('Índice de coluna inválido.');
  }
  let n = zeroBasedIndex;
  let result = '';
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

export function formatCellA1Ref(
  tabTitle: string | null,
  row1Based: number,
  col1Based: number
): string {
  if (!Number.isInteger(row1Based) || row1Based < 1 || row1Based > MAX_RANGE_ROW_LIMIT) {
    throw new Error('Número de linha fora do intervalo permitido.');
  }
  if (!Number.isInteger(col1Based) || col1Based < 1 || col1Based > 200) {
    throw new Error('Número de coluna fora do intervalo permitido.');
  }
  const colLetter = columnIndexToLetter(col1Based - 1);
  const cellPart = `${colLetter}${row1Based}`;
  return tabTitle ? `${quoteSheetTabTitle(tabTitle)}!${cellPart}` : cellPart;
}

export function validateA1Range(rangeA1: string): string {
  const trimmed = (rangeA1 || '').trim();
  if (!trimmed || trimmed.length > 180) {
    throw new Error('Intervalo A1 inválido ou vazio.');
  }
  if (/[\0\r\n;`|]/.test(trimmed) || trimmed.includes('..')) {
    throw new Error('Intervalo A1 contém caracteres não permitidos.');
  }

  const bangIdx = trimmed.lastIndexOf('!');
  const cellSpec = bangIdx >= 0 ? trimmed.slice(bangIdx + 1).trim() : trimmed;
  if (
    !/^[A-Za-z]{1,3}[0-9]{0,6}(:[A-Za-z]{1,3}[0-9]{0,6})?$/.test(cellSpec)
  ) {
    throw new Error(
      `Intervalo "${trimmed}" não segue a notação A1 válida (ex: A1:Z2000 ou Planilha!A1:I).`
    );
  }

  const rowNums = cellSpec.match(/[0-9]+/g) || [];
  for (const r of rowNums) {
    if (Number(r) > MAX_RANGE_ROW_LIMIT) {
      throw new Error(`Intervalo excede o limite de segurança de ${MAX_RANGE_ROW_LIMIT} linhas.`);
    }
  }

  if (bangIdx >= 0) {
    const rawTab = trimmed.slice(0, bangIdx).trim().replace(/^'(.*)'$/, '$1').replace(/''/g, "'");
    validateTabName(rawTab);
    return `${quoteSheetTabTitle(rawTab)}!${cellSpec}`;
  }
  return cellSpec;
}

export function hasDangerousFormulaPayload(raw: string): boolean {
  const trimmed = (raw || '').trim();
  if (!trimmed) return false;
  return /^(=|\+|-|@)?\s*(IMPORTXML|IMPORTHTML|IMPORTDATA|IMPORTFEED|IMPORTRANGE|HYPERLINK|IMAGE|CMD|SYSTEM|SHELL|WEBSERVICE|EXEC)\s*\(/i.test(
    trimmed
  ) || /^\s*[=+\-@].*\b(CMD|POWERSHELL|SCRIPT|JAVASCRIPT:)\b/i.test(trimmed);
}

export function isApprovedSimpleFormula(raw: string): boolean {
  const trimmed = (raw || '').trim();
  if (!trimmed.startsWith('=')) return false;
  if (hasDangerousFormulaPayload(trimmed)) return false;
  return /^=(SUM|SOMA|AVERAGE|MEDIA|MÉDIA|MIN|MAX|COUNT|[A-Z]{1,3}[0-9]{1,5}|[0-9+\-*/().:;, \t]+)+$/i.test(
    trimmed
  );
}

export function sanitizeCellForWrite(
  value: string | number | null | undefined,
  options?: { allowSafeFormula?: boolean }
): string | number {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  const str = String(value);
  if (options?.allowSafeFormula && isApprovedSimpleFormula(str)) {
    return str.trim();
  }
  return sanitizeCellForSheet(str);
}

export function detectSheetCellType(
  displayValue: string,
  formulaValue?: string
): SheetCellDataType {
  const trimmedFormula = (formulaValue || '').trim();
  if (trimmedFormula.startsWith('=')) {
    return 'formula';
  }
  const trimmed = (displayValue || '').trim();
  if (!trimmed) return 'empty';
  if (/^R\$\s*[-+]?\d{1,3}(\.\d{3})*(,\d{1,2})?$/i.test(trimmed)) {
    return 'currency';
  }
  if (/^(\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4})$/.test(trimmed)) {
    return 'date';
  }
  if (/^[-+]?\d+(?:[.,]\d+)?$/.test(trimmed.replace(/\.(?=\d{3})/g, ''))) {
    return 'number';
  }
  return 'text';
}

export function computeGridSignature(rows: string[][]): string {
  const canonical = JSON.stringify(rows);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < canonical.length; i += 1) {
    const c = canonical.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `gsig-${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}-${rows.length}`;
}

function assertPayloadWithinSizeLimit(payload: unknown): string {
  const bodyStr = JSON.stringify(payload);
  if (bodyStr.length > MAX_REQUEST_PAYLOAD_BYTES) {
    throw new Error('Operação bloqueada: volume de dados excede o limite de 4 MB por envio.');
  }
  return bodyStr;
}

export async function getSpreadsheetMetadata(
  token: string,
  spreadsheetIdOrUrl: string
): Promise<GoogleSpreadsheetMetadata> {
  const cleanId = validateSpreadsheetId(spreadsheetIdOrUrl);
  return fetchGoogleSpreadsheetMetadata(token, cleanId);
}

export async function readSheetRange(
  token: string,
  params: {
    spreadsheetId: string;
    tabTitle: string;
    rangeA1?: string;
  }
): Promise<LoadedSheetRangeData> {
  const cleanId = validateSpreadsheetId(params.spreadsheetId);
  const cleanTab = validateTabName(params.tabTitle);
  const rawSuffix = (params.rangeA1 || 'A1:Z2000').trim();
  const fullRange = validateA1Range(
    rawSuffix.includes('!') ? rawSuffix : `${quoteSheetTabTitle(cleanTab)}!${rawSuffix}`
  );

  const encodedId = encodeURIComponent(cleanId);
  const encodedRange = encodeURIComponent(fullRange);

  const [formattedRes, formulaRes] = await Promise.all([
    fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodedId}/values/${encodedRange}?valueRenderOption=FORMATTED_VALUE`,
      { headers: { Authorization: `Bearer ${token}` } }
    ),
    fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodedId}/values/${encodedRange}?valueRenderOption=FORMULA`,
      { headers: { Authorization: `Bearer ${token}` } }
    ).catch(() => null),
  ]);

  await ensureOkResponse(formattedRes, 'Falha ao ler intervalo da planilha Google Sheets');
  const formattedJson = (await formattedRes.json()) as { values?: unknown[][] };
  let formulaValues: unknown[][] | undefined;
  if (formulaRes && formulaRes.ok) {
    const formulaJson = (await formulaRes.json().catch(() => ({}))) as { values?: unknown[][] };
    formulaValues = formulaJson.values;
  }

  const rawValues = Array.isArray(formattedJson.values) ? formattedJson.values : [];
  const maxCols = Math.max(
    1,
    ...rawValues.map((r) => (Array.isArray(r) ? r.length : 0))
  );

  const normalizedMatrix: string[][] = rawValues.map((row) => {
    const arr = Array.isArray(row) ? row : [];
    return Array.from({ length: maxCols }, (_, colIdx) =>
      arr[colIdx] == null ? '' : String(arr[colIdx])
    );
  });

  const warnings: string[] = [];
  const startRowMatch = fullRange.match(/![A-Za-z]+([0-9]+)/);
  const startRowOffset = startRowMatch ? Math.max(1, Number(startRowMatch[1])) : 1;

  const headers =
    normalizedMatrix[0]?.map((cell, idx) =>
      cell.trim() ? cell.trim() : `Coluna ${columnIndexToLetter(idx)}`
    ) || [];

  const rows: LoadedSheetRow[] = normalizedMatrix.map((rowArr, rIdx) => {
    const row1Based = startRowOffset + rIdx;
    const rawFormulaRow =
      formulaValues && Array.isArray(formulaValues[rIdx]) ? formulaValues[rIdx] : undefined;

    const cells: LoadedSheetCell[] = rowArr.map((cellStr, cIdx) => {
      const col1Based = cIdx + 1;
      const formulaRaw =
        rawFormulaRow && rawFormulaRow[cIdx] != null ? String(rawFormulaRow[cIdx]) : undefined;
      const formulaValue =
        formulaRaw && formulaRaw.trim().startsWith('=') ? formulaRaw.trim() : undefined;
      const dataType = detectSheetCellType(cellStr, formulaValue);
      let securityWarning: string | undefined;
      if (hasDangerousFormulaPayload(formulaValue || cellStr)) {
        securityWarning = 'Fórmula potencialmente insegura bloqueada para execução.';
        warnings.push(
          `Linha ${row1Based}, coluna ${columnIndexToLetter(cIdx)}: fórmula potencialmente insegura detectada e neutralizada.`
        );
      }

      return {
        row1Based,
        col1Based,
        colLetter: columnIndexToLetter(cIdx),
        a1Ref: `${columnIndexToLetter(cIdx)}${row1Based}`,
        displayValue: cellStr,
        ...(formulaValue ? { formulaValue } : {}),
        dataType,
        ...(securityWarning ? { securityWarning } : {}),
      };
    });

    const firstCellId = rowArr[0]?.trim() || `row-${row1Based}`;
    return {
      rowNumber1Based: row1Based,
      rowIdHint: firstCellId,
      cells,
    };
  });

  return {
    spreadsheetId: cleanId,
    tabTitle: cleanTab,
    rangeRequested: fullRange,
    signature: computeGridSignature(normalizedMatrix),
    headers,
    rows,
    rawMatrix: normalizedMatrix,
    totalRows: normalizedMatrix.length,
    totalCols: maxCols,
    warnings,
  };
}

export async function readMultipleSheetTabs(
  token: string,
  spreadsheetId: string,
  tabTitles: string[],
  rangeSuffix = 'A1:Z500'
): Promise<Record<string, string[][]>> {
  const cleanId = validateSpreadsheetId(spreadsheetId);
  if (tabTitles.length === 0) return {};

  const params = new URLSearchParams();
  const normalizedRanges = tabTitles.map((tab) => {
    const validated = validateA1Range(`${quoteSheetTabTitle(tab)}!${rangeSuffix}`);
    params.append('ranges', validated);
    return { tab, validated };
  });
  params.set('valueRenderOption', 'FORMATTED_VALUE');

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}/values:batchGet?${params.toString()}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  await ensureOkResponse(res, 'Falha ao ler múltiplas abas da planilha Google Sheets');
  const json = (await res.json()) as {
    valueRanges?: Array<{ range?: string; values?: unknown[][] }>;
  };

  const out: Record<string, string[][]> = {};
  (json.valueRanges || []).forEach((vr, idx) => {
    const tabKey = normalizedRanges[idx]?.tab || `Aba_${idx + 1}`;
    out[tabKey] = (vr.values || []).map((row) =>
      (Array.isArray(row) ? row : []).map((c) => (c == null ? '' : String(c)))
    );
  });
  return out;
}

export async function createNewSpreadsheet(
  token: string,
  params: {
    title: string;
    tabs?: Array<{ title: string; headers?: string[] }>;
    folderId?: string;
  }
): Promise<{ spreadsheetId: string; title: string; spreadsheetUrl: string }> {
  const cleanTitle = (params.title || '').trim() || 'Sávio Finanças - Planilha';
  const tabs =
    params.tabs && params.tabs.length > 0
      ? params.tabs
      : [{ title: 'Transacoes', headers: [] }];

  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: assertPayloadWithinSizeLimit({
      properties: { title: cleanTitle },
      sheets: tabs.map((t, index) => ({
        properties: {
          title: validateTabName(t.title),
          index,
        },
      })),
    }),
  });
  await ensureOkResponse(createRes, 'Falha ao criar nova planilha no Google Sheets');
  const created = (await createRes.json()) as {
    spreadsheetId: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
  };

  const headerUpdates = tabs
    .filter((t) => Array.isArray(t.headers) && t.headers.length > 0)
    .map((t) => ({
      tabTitle: t.title,
      rangeA1: 'A1',
      values: [t.headers!.map((h) => sanitizeCellForWrite(h))],
    }));

  if (headerUpdates.length > 0) {
    await batchUpdateSheetRanges(token, {
      spreadsheetId: created.spreadsheetId,
      updates: headerUpdates,
    });
  }

  if (params.folderId) {
    await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        created.spreadsheetId
      )}?addParents=${encodeURIComponent(params.folderId)}&fields=id`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` },
      }
    ).catch(() => null);
  }

  return {
    spreadsheetId: created.spreadsheetId,
    title: created.properties?.title || cleanTitle,
    spreadsheetUrl:
      created.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}/edit`,
  };
}

export async function updateSingleSheetCell(
  token: string,
  params: {
    spreadsheetId: string;
    tabTitle: string;
    row1Based: number;
    col1Based: number;
    value: string | number;
    allowSafeFormula?: boolean;
  }
): Promise<{ updatedRange: string; updatedCells: number }> {
  const cleanId = validateSpreadsheetId(params.spreadsheetId);
  const fullA1 = validateA1Range(
    formatCellA1Ref(params.tabTitle, params.row1Based, params.col1Based)
  );
  const safeVal = sanitizeCellForWrite(params.value, {
    allowSafeFormula: params.allowSafeFormula,
  });

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      cleanId
    )}/values/${encodeURIComponent(fullA1)}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: assertPayloadWithinSizeLimit({
        range: fullA1,
        majorDimension: 'ROWS',
        values: [[safeVal]],
      }),
    }
  );
  await ensureOkResponse(res, 'Falha ao atualizar célula na planilha Google Sheets');
  const json = (await res.json()) as { updatedRange?: string; updatedCells?: number };
  return {
    updatedRange: json.updatedRange || fullA1,
    updatedCells: json.updatedCells ?? 1,
  };
}

export async function batchUpdateSheetRanges(
  token: string,
  params: {
    spreadsheetId: string;
    updates: Array<{
      tabTitle: string;
      rangeA1: string;
      values: (string | number)[][];
    }>;
    allowSafeFormula?: boolean;
  }
): Promise<{ totalUpdatedCells: number; totalUpdatedResponses: number }> {
  const cleanId = validateSpreadsheetId(params.spreadsheetId);
  if (params.updates.length === 0) {
    return { totalUpdatedCells: 0, totalUpdatedResponses: 0 };
  }

  const data = params.updates.map((upd) => {
    const cleanRange = upd.rangeA1.includes('!')
      ? validateA1Range(upd.rangeA1)
      : validateA1Range(`${quoteSheetTabTitle(upd.tabTitle)}!${upd.rangeA1}`);
    return {
      range: cleanRange,
      majorDimension: 'ROWS',
      values: upd.values.map((row) =>
        row.map((cell) =>
          sanitizeCellForWrite(cell, { allowSafeFormula: params.allowSafeFormula })
        )
      ),
    };
  });

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      cleanId
    )}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: assertPayloadWithinSizeLimit({
        valueInputOption: 'USER_ENTERED',
        data,
      }),
    }
  );
  await ensureOkResponse(res, 'Falha ao aplicar lote de alterações no Google Sheets');
  const json = (await res.json()) as {
    totalUpdatedCells?: number;
    responses?: unknown[];
  };
  return {
    totalUpdatedCells: json.totalUpdatedCells ?? 0,
    totalUpdatedResponses: Array.isArray(json.responses)
      ? json.responses.length
      : data.length,
  };
}

export async function appendRowsToSheet(
  token: string,
  params: {
    spreadsheetId: string;
    tabTitle: string;
    rows: (string | number)[][];
  }
): Promise<{ updatedRows: number; updatedRange: string }> {
  const cleanId = validateSpreadsheetId(params.spreadsheetId);
  if (params.rows.length === 0) {
    return { updatedRows: 0, updatedRange: '' };
  }
  const rangeA1 = validateA1Range(`${quoteSheetTabTitle(params.tabTitle)}!A1`);
  const safeRows = params.rows.map((r) => r.map((c) => sanitizeCellForWrite(c)));

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      cleanId
    )}/values/${encodeURIComponent(rangeA1)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: assertPayloadWithinSizeLimit({
        range: rangeA1,
        majorDimension: 'ROWS',
        values: safeRows,
      }),
    }
  );
  await ensureOkResponse(res, 'Falha ao adicionar novas linhas no Google Sheets');
  const json = (await res.json()) as {
    updates?: { updatedRows?: number; updatedRange?: string };
  };
  return {
    updatedRows: json.updates?.updatedRows ?? safeRows.length,
    updatedRange: json.updates?.updatedRange || rangeA1,
  };
}

export async function insertRowsInSheet(
  token: string,
  params: {
    spreadsheetId: string;
    sheetId: number;
    startRowIndex0: number;
    count?: number;
  }
): Promise<void> {
  const cleanId = validateSpreadsheetId(params.spreadsheetId);
  const start = Math.max(0, Math.floor(params.startRowIndex0));
  const count = Math.max(1, Math.min(100, Math.floor(params.count ?? 1)));

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: assertPayloadWithinSizeLimit({
        requests: [
          {
            insertDimension: {
              range: {
                sheetId: params.sheetId,
                dimension: 'ROWS',
                startIndex: start,
                endIndex: start + count,
              },
              inheritFromBefore: start > 0,
            },
          },
        ],
      }),
    }
  );
  await ensureOkResponse(res, 'Falha ao inserir linha(s) na planilha Google Sheets');
}

export async function addColumnsInSheet(
  token: string,
  params: {
    spreadsheetId: string;
    sheetId: number;
    count?: number;
  }
): Promise<void> {
  const cleanId = validateSpreadsheetId(params.spreadsheetId);
  const count = Math.max(1, Math.min(20, Math.floor(params.count ?? 1)));

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: assertPayloadWithinSizeLimit({
        requests: [
          {
            appendDimension: {
              sheetId: params.sheetId,
              dimension: 'COLUMNS',
              length: count,
            },
          },
        ],
      }),
    }
  );
  await ensureOkResponse(res, 'Falha ao adicionar coluna(s) na planilha Google Sheets');
}

export async function deleteRowsFromSheet(
  token: string,
  params: {
    spreadsheetId: string;
    sheetId: number;
    startRowIndex0: number;
    endRowIndexExclusive0: number;
    confirmedByUser: boolean;
  }
): Promise<void> {
  if (!params.confirmedByUser) {
    throw new Error(
      'Exclusão bloqueada: confirmação explícita do usuário é obrigatória antes de remover linhas da planilha.'
    );
  }
  const cleanId = validateSpreadsheetId(params.spreadsheetId);
  if (
    params.startRowIndex0 < 0 ||
    params.endRowIndexExclusive0 <= params.startRowIndex0
  ) {
    throw new Error('Intervalo de exclusão de linhas inválido.');
  }

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: assertPayloadWithinSizeLimit({
        requests: [
          {
            deleteDimension: {
              range: {
                sheetId: params.sheetId,
                dimension: 'ROWS',
                startIndex: params.startRowIndex0,
                endIndex: params.endRowIndexExclusive0,
              },
            },
          },
        ],
      }),
    }
  );
  await ensureOkResponse(res, 'Falha ao remover linha(s) da planilha Google Sheets');
}
