import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  classifySalaryGridCells,
  extractWorkbookTabsFromBuffer,
  parsePortugueseMonth,
  parseSalaryCellAmount,
  parseSalarySpreadsheetGrid,
  parseSalaryYear,
} from '../SalarySpreadsheetParser';
import { validateSalaryColumnMapping, validateSalarySheetTarget } from '../SalarySpreadsheetValidator';
import type { SalarySheetColumnMapping } from '../../../types-sub/salarySheet';

describe('SalarySpreadsheetParser — leitura inteligente de planilhas salariais', () => {
  it('interpreta leitura horizontal com meses em português, ano, moeda brasileira R$ 1.234,56, valores numéricos e células vazias !== 0', () => {
    const rows: string[][] = [
      ['Instituição', 'Ano', 'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Total'],
      ['Câmara Municipal', '2026', 'R$ 3.992,00', 'R$ 4.150,50', '', '0,00', 'R$ 8.142,50'],
      ['UNIP Docência', '2026', '1234.56', 'R$ 1.234,56', '1.500,00', '', 'R$ 3.969,12'],
      ['Total Geral', '', 'R$ 5.226,56', 'R$ 5.385,06', 'R$ 1.500,00', 'R$ 0,00', 'R$ 12.111,62'],
    ];

    const parsed = parseSalarySpreadsheetGrid({
      rows,
      sheetName: 'Salários 2026',
    });

    expect(parsed.detectedFormat).toBe('horizontal');
    // Coluna "Total" (col 6) ignorada automaticamente; linha "Total Geral" excluída
    expect(parsed.suggestedMapping.ignoredCols).toContain(6);

    const camaraJan = parsed.parsedRows.find(
      (r) => r.sourceName === 'Câmara Municipal' && r.month === 1
    );
    const camaraFev = parsed.parsedRows.find(
      (r) => r.sourceName === 'Câmara Municipal' && r.month === 2
    );
    const camaraMar = parsed.parsedRows.find(
      (r) => r.sourceName === 'Câmara Municipal' && r.month === 3
    );
    const camaraAbr = parsed.parsedRows.find(
      (r) => r.sourceName === 'Câmara Municipal' && r.month === 4
    );

    expect(camaraJan?.year).toBe(2026);
    expect(camaraJan?.amount).toBeCloseTo(3992, 2);
    expect(camaraFev?.amount).toBeCloseTo(4150.5, 2);
    // Célula vazia deve permanecer null e NUNCA virar 0
    expect(camaraMar?.amount).toBeNull();
    // Zero explícito preserva 0
    expect(camaraAbr?.amount).toBe(0);

    const unipJan = parsed.parsedRows.find(
      (r) => r.sourceName === 'UNIP Docência' && r.month === 1
    );
    expect(unipJan?.amount).toBeCloseTo(1234.56, 2);

    // Linha de Total Geral ignorada
    expect(parsed.parsedRows.some((r) => /Total Geral/i.test(r.sourceName))).toBe(false);
  });

  it('interpreta leitura vertical (Instituição | Ano | Mês | Valor | Categoria)', () => {
    const rows: string[][] = [
      ['Instituição', 'Ano', 'Mês', 'Valor', 'Categoria', 'Observações'],
      ['SENAR Pará', '2026', 'Janeiro', 'R$ 1.850,00', 'Serviço extra', 'Turma 1'],
      ['SENAR Pará', '2026', 'Fev', 'R$ 2.100,00', 'Serviço extra', ''],
      ['CEI Educação', '2026', 'Março/2026', '950.25', 'Docência', 'Aulas'],
    ];

    const parsed = parseSalarySpreadsheetGrid({
      rows,
      sheetName: 'Extrato Mensal',
    });

    expect(parsed.detectedFormat).toBe('vertical');
    expect(parsed.parsedRows).toHaveLength(3);
    expect(parsed.parsedRows[0]).toMatchObject({
      sourceName: 'SENAR Pará',
      year: 2026,
      month: 1,
      amount: 1850,
      category: 'occasional',
      notes: 'Turma 1',
    });
    expect(parsed.parsedRows[1]).toMatchObject({
      month: 2,
      amount: 2100,
    });
    expect(parsed.parsedRows[2]).toMatchObject({
      sourceName: 'CEI Educação',
      month: 3,
      amount: 950.25,
      category: 'teaching',
    });
  });

  it('reconhece meses em português, anos e moeda brasileira com variações', () => {
    expect(parsePortugueseMonth('Janeiro')).toEqual({ month: 1, inferredYear: undefined });
    expect(parsePortugueseMonth('Março/2025')).toEqual({ month: 3, inferredYear: 2025 });
    expect(parsePortugueseMonth('dez de 2026')).toEqual({ month: 12, inferredYear: 2026 });
    expect(parsePortugueseMonth('04/2026')).toEqual({ month: 4, inferredYear: 2026 });

    expect(parseSalaryYear('Ano base 2025')).toBe(2025);
    expect(parseSalaryYear(2026)).toBe(2026);

    expect(parseSalaryCellAmount('R$ 1.234,56').amount).toBeCloseTo(1234.56, 2);
    expect(parseSalaryCellAmount('3924.87').amount).toBeCloseTo(3924.87, 2);
    expect(parseSalaryCellAmount('').amount).toBeNull();
    expect(parseSalaryCellAmount('-').amount).toBeNull();
  });

  it('identifica fórmulas e erros de fórmula (#DIV/0!, #REF!) sem quebrar a importação', () => {
    const displayRows = [
      ['Fonte', 'Ano', 'Jan', 'Fev'],
      ['Fonte A', '2026', 'R$ 3.500,00', '#DIV/0!'],
    ];
    const formulaRows = [
      ['', '', '', ''],
      ['', '', '=SUM(C5:C6)', '=C2/0'],
    ];

    const cells = classifySalaryGridCells(displayRows, formulaRows);
    expect(cells[1][2].kind).toBe('formula');
    expect(cells[1][2].rawFormula).toBe('=SUM(C5:C6)');
    expect(cells[1][3].kind).toBe('error');
    expect(cells[1][3].errorToken).toBe('#DIV/0!');

    const parsed = parseSalarySpreadsheetGrid({
      rows: displayRows,
      formulaRows,
      sheetName: 'Holerites 2026',
    });

    expect(parsed.parsedRows).toHaveLength(1);
    expect(parsed.parsedRows[0].amount).toBe(3500);
    expect(parsed.parsedRows[0].rawFormula).toBe('=SUM(C5:C6)');
    expect(parsed.warnings.some((w) => w.includes('#DIV/0!'))).toBe(true);
  });

  it('suporta abas com nomes diferentes, intervalos personalizados e mapeamento salvo', () => {
    // Grid com título deslocado e coluna A vazia (intervalo útil B2:F4)
    const fullRows: string[][] = [
      ['Título irrelevante', '', '', '', '', ''],
      ['', 'Empresa', 'Ano', 'Janeiro', 'Fevereiro', 'Notas'],
      ['', 'Prefeitura X', '2026', 'R$ 4.200,00', 'R$ 4.300,00', 'Efetivo'],
      ['', 'Prefeitura X', '2026', 'R$ 4.200,00', 'R$ 4.300,00', 'Linha duplicada teste'],
    ];

    const customMapping: SalarySheetColumnMapping = {
      format: 'horizontal',
      sheetName: 'Folha Oficial 2026',
      rangeA1: 'B2:F4',
      headerRowIndex: 0,
      startRowIndex: 1,
      institutionCol: 0,
      sourceNameCol: 0,
      categoryCol: -1,
      defaultCategory: 'salary',
      yearCol: 1,
      monthCol: -1,
      valueCol: -1,
      monthCols: { 1: 2, 2: 3 },
      statusCol: -1,
      defaultStatus: 'received',
      notesCol: 4,
      ignoredCols: [],
      excludedRowIndexes: [],
      ignoreTotalRows: true,
    };

    expect(validateSalaryColumnMapping(customMapping).valid).toBe(true);
    expect(
      validateSalarySheetTarget({
        spreadsheetId: '1y8oyS9Bdk9qD-JapGSrN9IwZtGTH1DpzT4Qdd_lSixs',
        sheetName: 'Folha Oficial 2026',
        rangeA1: 'B2:F4',
      }).ok
    ).toBe(true);

    const parsed = parseSalarySpreadsheetGrid({
      rows: fullRows,
      sheetName: 'Folha Oficial 2026',
      customMapping,
      rowsAlreadySliced: false,
    });

    expect(parsed.parsedRows.some((r) => r.sourceName === 'Prefeitura X' && r.month === 1)).toBe(
      true
    );
    expect(parsed.warnings.some((w) => /duplicado/i.test(w))).toBe(true);
  });

  it('lê corretamente planilhas XLSX do Google Drive com múltiplas abas nomeadas livremente', () => {
    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.aoa_to_sheet([
      ['Instituição', 'Ano', 'Janeiro', 'Fevereiro'],
      ['UNIGRANDE', 2026, 2100.5, 2200.75],
    ]);
    const ws2 = XLSX.utils.aoa_to_sheet([
      ['Instituição', 'Ano', 'Mês', 'Valor'],
      ['Projeto Extra', 2026, 'Abril', 800],
    ]);
    XLSX.utils.book_append_sheet(wb, ws1, 'Rendimentos Fixos');
    XLSX.utils.book_append_sheet(wb, ws2, 'Extras 2026');

    const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const tabs = extractWorkbookTabsFromBuffer(bytes, 'rendimentos.xlsx');
    expect(tabs.map((t) => t.sheetName)).toEqual(['Rendimentos Fixos', 'Extras 2026']);

    const p2 = parseSalarySpreadsheetGrid({
      rows: tabs[1].rows,
      sheetName: tabs[1].sheetName,
    });
    expect(p2.detectedFormat).toBe('vertical');
    expect(p2.parsedRows[0].amount).toBe(800);
    expect(p2.parsedRows[0].month).toBe(4);
  });
});
