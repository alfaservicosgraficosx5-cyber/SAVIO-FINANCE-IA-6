import ExcelJS from 'exceljs';
import type * as ExcelJSTypes from 'exceljs';
import * as XLSX from 'xlsx';

export function createExcelWorkbook(): ExcelJSTypes.Workbook {
  const ns = ExcelJS as unknown as {
    Workbook?: new () => ExcelJSTypes.Workbook;
    default?: { Workbook?: new () => ExcelJSTypes.Workbook };
  };
  const globalExcel =
    typeof window !== 'undefined'
      ? (window as unknown as { ExcelJS?: { Workbook?: new () => ExcelJSTypes.Workbook } }).ExcelJS
      : undefined;

  const Ctor = ns.Workbook || ns.default?.Workbook || globalExcel?.Workbook;
  if (!Ctor) {
    throw new Error('Motor ExcelJS não inicializado neste ambiente.');
  }
  return new Ctor();
}

export async function writeWorkbookToBytes(workbook: ExcelJSTypes.Workbook): Promise<Uint8Array> {
  const raw = await workbook.xlsx.writeBuffer();
  if (raw instanceof Uint8Array) {
    return new Uint8Array(raw);
  }
  return new Uint8Array(raw as ArrayBuffer);
}

export async function loadWorkbookInstance(bytes: Uint8Array): Promise<ExcelJSTypes.Workbook> {
  const wb = createExcelWorkbook();
  const ab = new Uint8Array(bytes).buffer;
  await wb.xlsx.load(ab as unknown as Parameters<typeof wb.xlsx.load>[0]);
  return wb;
}

/**
 * Carrega arquivo .xlsx nativamente via ExcelJS (preservando estilos, fórmulas, bordas, mesclagens e larguras)
 * ou converte arquivo legado .xls via SheetJS para workbook ExcelJS em memória.
 */
export async function loadExcelWorkbookFromBytes(
  bytes: Uint8Array,
  fileName: string
): Promise<{
  workbook: ExcelJSTypes.Workbook;
  normalizedXlsxBytes: Uint8Array;
  extension: 'xlsx' | 'xls';
  sourceFormatNote?: string;
}> {
  const lower = fileName.trim().toLowerCase();
  const isLegacyXls = lower.endsWith('.xls') && !lower.endsWith('.xlsx');

  if (!isLegacyXls) {
    const wb = await loadWorkbookInstance(bytes);
    return {
      workbook: wb,
      normalizedXlsxBytes: new Uint8Array(bytes),
      extension: 'xlsx',
    };
  }

  // Legacy .xls binary workbook -> parse via XLSX and build faithful ExcelJS representation
  const legacyWb = XLSX.read(bytes, {
    type: 'array',
    cellFormula: true,
    cellDates: true,
    cellNF: true,
    cellStyles: true,
  });

  const wb = createExcelWorkbook();
  for (const sheetName of legacyWb.SheetNames) {
    const sheet = legacyWb.Sheets[sheetName];
    if (!sheet) continue;
    const ws = wb.addWorksheet(sheetName);
    const ref = sheet['!ref'];
    if (ref) {
      const range = XLSX.utils.decode_range(ref);
      for (let r = range.s.r; r <= range.e.r; r += 1) {
        for (let c = range.s.c; c <= range.e.c; c += 1) {
          const addr = XLSX.utils.encode_cell({ r, c });
          const cellObj = sheet[addr];
          if (!cellObj) continue;
          const target = ws.getCell(r + 1, c + 1);
          if (cellObj.f) {
            target.value = {
              formula: cellObj.f,
              result: cellObj.v instanceof Date ? cellObj.v : (cellObj.v as string | number | boolean | undefined),
            };
          } else {
            target.value = cellObj.v as ExcelJSTypes.CellValue;
          }
          if (cellObj.z && typeof cellObj.z === 'string') {
            target.numFmt = cellObj.z;
          }
        }
      }
    }

    const cols = sheet['!cols'];
    if (Array.isArray(cols)) {
      cols.forEach((colInfo, idx) => {
        if (colInfo?.wch && Number.isFinite(colInfo.wch)) {
          ws.getColumn(idx + 1).width = colInfo.wch;
        }
      });
    }

    const merges = sheet['!merges'];
    if (Array.isArray(merges)) {
      merges.forEach((m) => {
        try {
          ws.mergeCells(m.s.r + 1, m.s.c + 1, m.e.r + 1, m.e.c + 1);
        } catch {
          // ignore overlapping legacy merge definition
        }
      });
    }
  }

  const normalizedXlsxBytes = await writeWorkbookToBytes(wb);
  return {
    workbook: wb,
    normalizedXlsxBytes,
    extension: 'xls',
    sourceFormatNote:
      'Arquivo .xls legado convertido com segurança para representação .xlsx em memória (cópia de backup preservada).',
  };
}
