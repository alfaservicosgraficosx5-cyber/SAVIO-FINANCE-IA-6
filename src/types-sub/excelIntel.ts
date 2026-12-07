export type ExcelReadCommand =
  | 'ABRIR_EXCEL'
  | 'LER_ABAS'
  | 'LER_CABECALHOS'
  | 'LER_LINHAS'
  | 'LER_CELULAS'
  | 'LER_FORMULAS'
  | 'LER_FORMATACAO'
  | 'LER_DATAS'
  | 'LER_VALORES'
  | 'LER_CATEGORIAS'
  | 'MAPEAR_RELACIONAMENTOS';

export type ExcelAuditCommand =
  | 'AUDITAR_PLANILHA'
  | 'IDENTIFICAR_DUPLICIDADES'
  | 'IDENTIFICAR_CAMPOS_VAZIOS'
  | 'VALIDAR_DATAS'
  | 'VALIDAR_VALORES'
  | 'AUDITAR_FORMULAS'
  | 'CONFERIR_TOTAIS'
  | 'IDENTIFICAR_INCONSISTENCIAS'
  | 'GERAR_RELATORIO';

export type ExcelEditCommand =
  | 'ORGANIZAR_PLANILHA'
  | 'FORMATAR_CABECALHOS'
  | 'AJUSTAR_COLUNAS'
  | 'FORMATAR_MOEDA'
  | 'FORMATAR_DATAS'
  | 'FORMATAR_PERCENTUAIS'
  | 'APLICAR_FILTROS'
  | 'CONGELAR_CABECALHOS'
  | 'APLICAR_CORES'
  | 'CRIAR_FORMATACAO_CONDICIONAL'
  | 'ORGANIZAR_TABELAS'
  | 'MELHORAR_PAINEL';

export const KNOWN_WORKBOOK_SHEETS = [
  'LEIAME',
  'Painel',
  'Resumo_Mensal',
  'Receitas',
  'Despesas',
  'Faturas_Cartao',
  'Boletos',
  'Boletos_Sem_Data',
  'Boticario_Recebimentos',
  'Clientes',
  'Conciliacao',
  'Pendencias',
  'Dicionario',
] as const;

export type KnownWorkbookSheetName = (typeof KNOWN_WORKBOOK_SHEETS)[number];

export type ExcelSheetPurpose =
  | 'DOCUMENTACAO'
  | 'PAINEL_INDICADORES'
  | 'RESUMO_MENSAL'
  | 'RECEITAS'
  | 'DESPESAS'
  | 'FATURAS_CARTAO'
  | 'BOLETOS'
  | 'BOLETOS_SEM_DATA'
  | 'RECEBIMENTOS_PARCEIRO'
  | 'CLIENTES'
  | 'CONCILIACAO'
  | 'PENDENCIAS'
  | 'DICIONARIO_DADOS'
  | 'DESCONHECIDA';

export type ExcelCellSemanticType =
  | 'empty'
  | 'text'
  | 'currency'
  | 'percentage'
  | 'quantity'
  | 'number'
  | 'date'
  | 'boolean'
  | 'formula'
  | 'error';

export interface ExcelCellStyleSnapshot {
  fontName?: string;
  fontSize?: number;
  fontBold?: boolean;
  fontColor?: string;
  fillColor?: string;
  hasBorders?: boolean;
  alignmentHorizontal?: string;
  alignmentVertical?: string;
  numFmt?: string;
}

export interface ExcelCellSnapshot {
  sheetName: string;
  address: string;
  row: number;
  col: number;
  colLetter: string;
  headerName: string;
  rawValue: unknown;
  displayValue: string;
  numericValue?: number;
  dateIso?: string;
  formula?: string;
  formulaError?: string;
  dataType: ExcelCellSemanticType;
  isMerged: boolean;
  mergeRange?: string;
  style: ExcelCellStyleSnapshot;
}

export interface ExcelColumnProfile {
  colIndex: number;
  colLetter: string;
  headerName: string;
  semanticRole:
    | 'DATA'
    | 'VALOR_MONETARIO'
    | 'PERCENTUAL'
    | 'QUANTIDADE'
    | 'CATEGORIA'
    | 'DESCRICAO'
    | 'STATUS_PAGAMENTO'
    | 'CLIENTE'
    | 'REFERENCIA'
    | 'MES_COMPETENCIA'
    | 'TEXTO';
  detectedNumFmt?: string;
  nonEmptyCount: number;
  emptyCount: number;
  formulaCount: number;
  currentWidth?: number;
}

export interface ExcelFormulaReference {
  sheetName: string;
  address: string;
  headerName: string;
  formula: string;
  evaluatedDisplay: string;
  evaluatedNumber?: number;
  hasError: boolean;
  referencedSheets: string[];
  referencedAddresses: string[];
}

export interface ExcelRelationshipLink {
  fromSheet: string;
  fromAddress: string;
  toSheet: string;
  toAddress?: string;
  relationKind: 'FORMULA_CROSS_SHEET' | 'REFERENCIA_CLIENTE' | 'REFERENCIA_FATURA' | 'CONCILIACAO';
  detail: string;
}

export interface ExcelInterpretedRecord {
  id: string;
  sheetName: string;
  sheetPurpose: ExcelSheetPurpose;
  rowNumber: number;
  dateIso?: string;
  dateDisplay?: string;
  competenceYm?: string;
  amount?: number;
  percentage?: number;
  quantity?: number;
  category?: string;
  description?: string;
  paymentStatus?: string;
  clientName?: string;
  referenceId?: string;
  hasFormula: boolean;
  fields: Record<string, string>;
}

export interface ExcelSheetSnapshot {
  index: number;
  name: string;
  knownSheetMatch?: KnownWorkbookSheetName;
  purpose: ExcelSheetPurpose;
  purposeSummary: string;
  headerRowNumber: number;
  headers: string[];
  columnProfiles: ExcelColumnProfile[];
  usedRangeA1: string;
  rowCount: number;
  dataRowCount: number;
  colCount: number;
  mergedRanges: string[];
  hasAutoFilter: boolean;
  autoFilterRange?: string;
  frozenRowCount: number;
  frozenColCount: number;
  cells: ExcelCellSnapshot[];
  rowsMatrix: string[][];
  formulas: ExcelFormulaReference[];
  interpretedRecords: ExcelInterpretedRecord[];
  categoriesDetected: string[];
  totalsNumericCount: number;
  formattingSummary: {
    styledCellsCount: number;
    currencyFormattedCount: number;
    dateFormattedCount: number;
    percentFormattedCount: number;
    distinctFills: string[];
    distinctFonts: string[];
    borderedCellsCount: number;
  };
}

export interface ExcelBackupSnapshot {
  fileName: string;
  backupFileName: string;
  createdAtIso: string;
  byteLength: number;
  sheetCount: number;
  formulaCount: number;
  totalDataRows: number;
  originalBytes: Uint8Array;
}

export interface ExcelWorkbookSession {
  id: string;
  fileName: string;
  fileExtension: 'xlsx' | 'xls';
  importedAtIso: string;
  sourceFormatNote?: string;
  backup: ExcelBackupSnapshot;
  sheets: ExcelSheetSnapshot[];
  recognizedKnownSheets: KnownWorkbookSheetName[];
  missingKnownSheets: KnownWorkbookSheetName[];
  relationships: ExcelRelationshipLink[];
  totalRecordsCount: number;
  totalFormulasCount: number;
  allCategories: string[];
  executedReadCommands: ExcelReadCommand[];
}

export type ExcelAuditSeverity =
  | 'ERRO_CONFIRMADO'
  | 'POSSIVEL_INCONSISTENCIA'
  | 'INFORMACAO_AUSENTE'
  | 'SUGESTAO_MELHORIA';

export interface ExcelAuditFinding {
  id: string;
  command: ExcelAuditCommand;
  severity: ExcelAuditSeverity;
  sheetName: string;
  cellOrRange: string;
  title: string;
  detail: string;
  suggestedAction: string;
}

export interface ExcelAuditSummary {
  totalFindings: number;
  confirmedErrors: number;
  possibleInconsistencies: number;
  missingInformation: number;
  improvementSuggestions: number;
}

export interface ExcelAuditReport {
  generatedAtIso: string;
  fileName: string;
  executedCommands: ExcelAuditCommand[];
  summary: ExcelAuditSummary;
  findings: ExcelAuditFinding[];
  totalsComparison: Array<{
    label: string;
    expectedSheet: string;
    expectedValue: number;
    comparedSheet: string;
    comparedValue: number;
    difference: number;
    status: 'OK' | 'DIVERGENTE';
  }>;
}

export interface ExcelVisualProposal {
  id: string;
  command: ExcelEditCommand;
  title: string;
  description: string;
  targetSheet: string;
  targetRange: string;
  affectedCellsEstimate: number;
  preservesFormulas: true;
  preservesFinancialValues: true;
  approved: boolean;
}

export interface ExcelPostEditValidation {
  valid: boolean;
  checkedAtIso: string;
  sheetCountMatch: boolean;
  preservedSheetNames: string[];
  originalFormulaCount: number;
  editedFormulaCount: number;
  lostFormulas: Array<{ sheetName: string; address: string; formula: string }>;
  modifiedFinancialCells: Array<{
    sheetName: string;
    address: string;
    before: string;
    after: string;
  }>;
  errors: string[];
}

export interface ExcelEditedExportResult {
  ok: boolean;
  outputFileName: string;
  backupFileName: string;
  appliedCommands: ExcelEditCommand[];
  appliedProposalsCount: number;
  editedBytes: Uint8Array;
  validation: ExcelPostEditValidation;
}

export interface ExcelNaturalQueryAnswer {
  question: string;
  intent: string;
  answer: string;
  periodConsulted: string;
  sourceSheets: string[];
  matchedRowsCount: number;
  highlights: Array<{ label: string; value: string; sheetName: string; rowNumber?: number }>;
  usedAiEnhancement: boolean;
}
