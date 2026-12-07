import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as XLSX from 'xlsx';
import {
  KNOWN_WORKBOOK_SHEETS,
  type ExcelAuditCommand,
  type ExcelReadCommand,
} from '../../../types-sub/excelIntel';
import { createExcelWorkbook, writeWorkbookToBytes } from '../excelEngine';
import {
  executeExcelReadCommand,
  openAndInspectExcelWorkbook,
} from '../ExcelReaderInterpreterService';
import {
  executeExcelAuditCommand,
  generateWorkbookAuditReport,
} from '../ExcelAuditService';
import {
  buildVisualImprovementProposals,
  executeAuthorizedVisualEdits,
} from '../ExcelSafeEditorService';
import { answerExcelNaturalQuery } from '../ExcelNaturalQueryService';
import { ExcelInteligentePanel } from '../../../components/sheets/ExcelInteligentePanel';

async function buildGestaoFinanceira2026OrganizadaBytes(): Promise<Uint8Array> {
  const wb = createExcelWorkbook();

  // 1. LEIAME
  const wsLeiame = wb.addWorksheet('LEIAME');
  wsLeiame.addRow(['Guia de Uso - Sávio Finanças 2026']);
  wsLeiame.addRow(['Esta pasta consolida receitas, despesas, boletos, cartões e conciliação.']);

  // 2. Painel
  const wsPainel = wb.addWorksheet('Painel');
  wsPainel.addRow(['Indicador', 'Referência', 'Valor']);
  wsPainel.addRow([
    'Receita Consolidada',
    'Resumo_Mensal',
    { formula: 'SUM(Resumo_Mensal!B2:B3)', result: 13500 },
  ]);
  wsPainel.addRow([
    'Despesa Consolidada',
    'Resumo_Mensal',
    { formula: 'SUM(Resumo_Mensal!C2:C3)', result: 4200 },
  ]);

  // 3. Resumo_Mensal
  const wsResumo = wb.addWorksheet('Resumo_Mensal');
  wsResumo.addRow(['Competência', 'Receitas', 'Despesas', 'Saldo']);
  wsResumo.addRow([
    '01/2026',
    { formula: 'SUM(Receitas!E3:E4)', result: 8500 },
    { formula: 'SUM(Despesas!E2:E3)', result: 2600 },
    { formula: 'B2-C2', result: 5900 },
  ]);
  wsResumo.addRow([
    '02/2026',
    { formula: 'SUM(Receitas!E5:E5)', result: 5000 },
    { formula: 'SUM(Despesas!E4:E4)', result: 1600 },
    { formula: 'B3-C3', result: 3400 },
  ]);

  // 4. Receitas (merged title row at row 1, headers at row 2, 1 duplicate intentional)
  const wsReceitas = wb.addWorksheet('Receitas');
  wsReceitas.addRow(['Controle de Receitas 2026', '', '', '', '', '']);
  wsReceitas.mergeCells('A1:F1');
  wsReceitas.addRow(['Data', 'Cliente', 'Descrição', 'Categoria', 'Valor', 'Status']);
  wsReceitas.addRow([
    new Date('2026-01-10T00:00:00Z'),
    'Cliente Alpha',
    'Consultoria Mensal Janeiro',
    'Serviços',
    5500,
    'Pago',
  ]);
  wsReceitas.addRow(['20/01/2026', 'Cliente Beta', 'Projeto Web', 'Vendas', 3000, 'Pago']);
  wsReceitas.addRow(['05/02/2026', 'Cliente Alpha', 'Consultoria Mensal Fevereiro', 'Serviços', 5000, 'Pago']);
  // Intentional duplicate of row 5 for IDENTIFICAR_DUPLICIDADES
  wsReceitas.addRow(['05/02/2026', 'Cliente Alpha', 'Consultoria Mensal Fevereiro', 'Serviços', 5000, 'Pago']);
  wsReceitas.getColumn(5).numFmt = 'R$ #,##0.00';

  // 5. Despesas
  const wsDespesas = wb.addWorksheet('Despesas');
  wsDespesas.addRow(['Data', 'Descrição', 'Categoria', 'Fornecedor', 'Valor', 'Status']);
  wsDespesas.addRow(['08/01/2026', 'Energia Elétrica Loja', 'Utilidades', 'Equatorial', 950, 'Pago']);
  wsDespesas.addRow(['15/01/2026', 'Aluguel Comercial', 'Infraestrutura', 'Imobiliária Central', 1650, 'Pago']);
  wsDespesas.addRow(['12/02/2026', 'Compra Estoque Embalagens', 'Operacional', 'Fornecedor Sul', 1600, 'Pago']);

  // 6. Faturas_Cartao
  const wsFaturas = wb.addWorksheet('Faturas_Cartao');
  wsFaturas.addRow(['Vencimento', 'Cartão', 'Descrição', 'Valor', 'Status']);
  wsFaturas.addRow(['17/02/2026', 'Nubank Ultravioleta', 'Fatura Fevereiro', 2450.75, 'Pendente']);
  wsFaturas.addRow(['17/01/2026', 'Nubank Ultravioleta', 'Fatura Janeiro', 1890.0, 'Pago']);

  // 7. Boletos
  const wsBoletos = wb.addWorksheet('Boletos');
  wsBoletos.addRow(['Vencimento', 'Beneficiário', 'Descrição', 'Valor', 'Status']);
  wsBoletos.addRow(['20/02/2026', 'Receita Federal', 'Guia DAS MEI', 75.9, 'Pendente']);

  // 8. Boletos_Sem_Data
  const wsBoletosSemData = wb.addWorksheet('Boletos_Sem_Data');
  wsBoletosSemData.addRow(['Vencimento', 'Beneficiário', 'Descrição', 'Valor', 'Status']);
  wsBoletosSemData.addRow(['', 'Distribuidora XYZ', 'Boleto Reposição #91', 640.0, 'Pendente']);
  wsBoletosSemData.addRow(['', 'Gráfica Express', 'Boleto Panfletos #12', 310.0, 'Aberto']);

  // 9. Boticario_Recebimentos
  const wsBoticario = wb.addWorksheet('Boticario_Recebimentos');
  wsBoticario.addRow(['Data', 'Descrição', 'Comissão %', 'Valor', 'Status']);
  wsBoticario.addRow(['07/01/2026', 'Ciclo 01 Boticário', 0.15, 1850.5, 'Pago']);
  wsBoticario.addRow(['14/02/2026', 'Ciclo 02 Boticário', 0.15, 2240.0, 'Pago']);
  wsBoticario.getColumn(3).numFmt = '0.00%';

  // 10. Clientes
  const wsClientes = wb.addWorksheet('Clientes');
  wsClientes.addRow(['Cliente', 'Documento', 'Valor', 'Status', 'Observação']);
  wsClientes.addRow(['Cliente Alpha', '111.111.111-11', 5000, 'Pago', 'Em dia']);
  wsClientes.addRow(['Cliente Beta', '222.222.222-22', 3000, 'Pago', 'Em dia']);
  wsClientes.addRow(['Cliente Gama', '333.333.333-33', 1420.5, 'Pendente', 'Aguardando retorno']);

  // 11. Conciliacao
  const wsConciliacao = wb.addWorksheet('Conciliacao');
  wsConciliacao.addRow(['Data', 'Descrição', 'Valor', 'Status']);
  wsConciliacao.addRow(['10/01/2026', 'Lançamento Conferido Nubank', 5500, 'Conciliado']);

  // 12. Pendencias (contains intentional broken formula & invalid date for auditor)
  const wsPendencias = wb.addWorksheet('Pendencias');
  wsPendencias.addRow(['Data', 'Cliente', 'Descrição', 'Valor', 'Status']);
  wsPendencias.addRow(['31/02/2026', 'Cliente Delta', 'Parcela em atraso', 890, 'Pendente']);
  wsPendencias.addRow([
    '10/02/2026',
    'Cliente Gama',
    'Cálculo taxa atraso',
    { formula: '100/0', result: { error: '#DIV/0!' } },
    'Pendente',
  ]);

  // 13. Dicionario
  const wsDicionario = wb.addWorksheet('Dicionario');
  wsDicionario.addRow(['Campo', 'Descrição']);
  wsDicionario.addRow(['Competência', 'Mês de referência no formato MM/AAAA']);
  wsDicionario.addRow(['Status', 'Situação financeira (Pago, Pendente, Aberto)']);

  return writeWorkbookToBytes(wb);
}

describe('SAVIO FINANCE IA — Leitor e Editor Inteligente de Planilhas Excel', () => {
  it('1. Reconhece todas as 13 abas e executa os 11 comandos de leitura sem perder fórmulas nem dados', async () => {
    const bytes = await buildGestaoFinanceira2026OrganizadaBytes();
    const session = await openAndInspectExcelWorkbook({
      bytes,
      fileName: 'Gestão_Financeira_2026_Organizada.xlsx',
    });

    expect(session.sheets).toHaveLength(13);
    expect(session.recognizedKnownSheets).toHaveLength(KNOWN_WORKBOOK_SHEETS.length);
    expect(session.missingKnownSheets).toHaveLength(0);
    expect(session.backup.sheetCount).toBe(13);
    expect(session.backup.originalBytes.byteLength).toBe(bytes.byteLength);

    // Execute every single read command
    const commands: ExcelReadCommand[] = [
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
    ];
    for (const cmd of commands) {
      const output = executeExcelReadCommand(session, cmd);
      expect(output).toBeDefined();
    }

    // Verify smart header detection on Receitas (row 1 is merged title, row 2 is real headers)
    const receitas = session.sheets.find((s) => s.name === 'Receitas');
    expect(receitas?.headerRowNumber).toBe(2);
    expect(receitas?.mergedRanges).toContain('A1:F1');
    expect(receitas?.categoriesDetected).toContain('Serviços');

    // Verify cross-sheet formula mapping (Painel -> Resumo_Mensal -> Receitas/Despesas)
    expect(
      session.relationships.some(
        (r) =>
          r.fromSheet === 'Painel' &&
          r.toSheet === 'Resumo_Mensal' &&
          r.relationKind === 'FORMULA_CROSS_SHEET'
      )
    ).toBe(true);
    expect(
      session.relationships.some(
        (r) =>
          r.fromSheet === 'Resumo_Mensal' &&
          r.toSheet === 'Receitas' &&
          r.relationKind === 'FORMULA_CROSS_SHEET'
      )
    ).toBe(true);
  });

  it('2. Executa os 9 comandos de auditoria, classifica as 4 severidades e detecta erros sem alterar dados', async () => {
    const bytes = await buildGestaoFinanceira2026OrganizadaBytes();
    const session = await openAndInspectExcelWorkbook({
      bytes,
      fileName: 'Gestão_Financeira_2026_Organizada.xlsx',
    });

    const report = generateWorkbookAuditReport(session);
    expect(report.executedCommands).toHaveLength(9);

    // Confirmed errors: invalid date 31/02/2026 and formula #DIV/0! in Pendencias
    expect(report.summary.confirmedErrors).toBeGreaterThanOrEqual(2);
    // Possible inconsistency: duplicate row in Receitas, unregistered Cliente Delta, totals mismatch
    expect(report.summary.possibleInconsistencies).toBeGreaterThanOrEqual(2);
    // Missing info: Boletos_Sem_Data empty vencimento dates
    expect(report.summary.missingInformation).toBeGreaterThanOrEqual(2);
    // Suggestions: freeze headers / autoFilter
    expect(report.summary.improvementSuggestions).toBeGreaterThanOrEqual(1);

    const auditCommands: ExcelAuditCommand[] = [
      'AUDITAR_PLANILHA',
      'IDENTIFICAR_DUPLICIDADES',
      'IDENTIFICAR_CAMPOS_VAZIOS',
      'VALIDAR_DATAS',
      'VALIDAR_VALORES',
      'AUDITAR_FORMULAS',
      'CONFERIR_TOTAIS',
      'IDENTIFICAR_INCONSISTENCIAS',
      'GERAR_RELATORIO',
    ];
    for (const cmd of auditCommands) {
      const res = executeExcelAuditCommand(session, cmd);
      expect(res).toBeDefined();
    }

    // Verify original backup bytes were untouched
    expect(session.backup.originalBytes).toEqual(bytes);
  });

  it('3. Bloqueia edição visual sem autorização, aplica as 12 melhorias em cópia e valida integridade ao reabrir', async () => {
    const bytes = await buildGestaoFinanceira2026OrganizadaBytes();
    const session = await openAndInspectExcelWorkbook({
      bytes,
      fileName: 'Gestão_Financeira_2026_Organizada.xlsx',
    });

    const proposals = buildVisualImprovementProposals(session);
    // All 12 edit commands are represented
    expect(proposals.length).toBeGreaterThanOrEqual(12);

    // 1) Must block execution when userAuthorized = false
    await expect(
      executeAuthorizedVisualEdits({
        session,
        proposals: proposals.map((p) => ({ ...p, approved: true })),
        userAuthorized: false,
      })
    ).rejects.toThrow(/autorização explícita/i);

    // 2) Approve all and execute safely on copy
    const approvedProposals = proposals.map((p) => ({ ...p, approved: true }));
    const edited = await executeAuthorizedVisualEdits({
      session,
      proposals: approvedProposals,
      userAuthorized: true,
    });

    expect(edited.ok).toBe(true);
    expect(edited.outputFileName).toBe('Gestão_Financeira_2026_Organizada_Organizada_Editada.xlsx');
    expect(edited.validation.valid).toBe(true);
    expect(edited.validation.sheetCountMatch).toBe(true);
    expect(edited.validation.lostFormulas).toHaveLength(0);
    expect(edited.validation.modifiedFinancialCells).toHaveLength(0);
    expect(edited.validation.editedFormulaCount).toBe(edited.validation.originalFormulaCount);

    // Reopen exported file and confirm visual improvements + formulas + values
    const reopened = await openAndInspectExcelWorkbook({
      bytes: edited.editedBytes,
      fileName: edited.outputFileName,
    });
    const receitasAfter = reopened.sheets.find((s) => s.name === 'Receitas');
    const resumoAfter = reopened.sheets.find((s) => s.name === 'Resumo_Mensal');
    expect(receitasAfter?.frozenRowCount).toBe(2);
    expect(receitasAfter?.hasAutoFilter).toBe(true);
    expect(receitasAfter?.formattingSummary.currencyFormattedCount).toBeGreaterThan(0);
    expect(resumoAfter?.formulas.length).toBeGreaterThanOrEqual(6);
  });

  it('4. Responde às 10 perguntas em linguagem natural com base exclusiva nos dados reais das abas', async () => {
    const bytes = await buildGestaoFinanceira2026OrganizadaBytes();
    const session = await openAndInspectExcelWorkbook({
      bytes,
      fileName: 'Gestão_Financeira_2026_Organizada.xlsx',
    });
    const audit = generateWorkbookAuditReport(session);

    const q1 = answerExcelNaturalQuery(session, audit, 'Quanto recebi neste mês?');
    expect(q1.sourceSheets.length).toBeGreaterThan(0);
    expect(q1.periodConsulted).toBeTruthy();

    const q2 = answerExcelNaturalQuery(session, audit, 'Quanto gastei neste ano?');
    expect(q2.answer).toContain('4.200,00');
    expect(q2.sourceSheets).toContain('Despesas');

    const q3 = answerExcelNaturalQuery(session, audit, 'Quais clientes possuem pagamentos pendentes?');
    expect(q3.matchedRowsCount).toBeGreaterThanOrEqual(2);
    expect(q3.answer).toMatch(/pendente/i);

    const q4 = answerExcelNaturalQuery(session, audit, 'Quais boletos estão sem data de vencimento?');
    expect(q4.matchedRowsCount).toBe(2);
    expect(q4.sourceSheets).toContain('Boletos_Sem_Data');

    const q5 = answerExcelNaturalQuery(session, audit, 'Quais são minhas receitas por mês?');
    expect(q5.answer).toContain('2026-01');
    expect(q5.answer).toContain('2026-02');

    const q6 = answerExcelNaturalQuery(session, audit, 'Quais são minhas despesas por categoria?');
    expect(q6.answer).toContain('Infraestrutura');
    expect(q6.answer).toContain('Operacional');

    const q7 = answerExcelNaturalQuery(session, audit, 'Quanto recebi do Boticário?');
    expect(q7.answer).toContain('4.090,50');
    expect(q7.sourceSheets).toContain('Boticario_Recebimentos');

    const q8 = answerExcelNaturalQuery(session, audit, 'Quais faturas de cartão estão pendentes?');
    expect(q8.answer).toContain('2.450,75');
    expect(q8.sourceSheets).toContain('Faturas_Cartao');

    const q9 = answerExcelNaturalQuery(session, audit, 'Existem lançamentos duplicados?');
    expect(q9.matchedRowsCount).toBeGreaterThanOrEqual(1);
    expect(q9.sourceSheets).toContain('Receitas');

    const q10 = answerExcelNaturalQuery(session, audit, 'Quais informações precisam ser corrigidas?');
    expect(q10.matchedRowsCount).toBeGreaterThanOrEqual(4);
  });

  it('5. Importa arquivos legados .xls via conversão segura para backup .xlsx e renderiza UI sem falhas', async () => {
    const legacyWb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['Data', 'Descrição', 'Valor', 'Status'],
      ['10/03/2026', 'Venda Balcão', 1200, 'Pago'],
    ]);
    XLSX.utils.book_append_sheet(legacyWb, ws, 'Receitas');
    const xlsBytes = XLSX.write(legacyWb, { type: 'array', bookType: 'xls' }) as ArrayBuffer;

    const session = await openAndInspectExcelWorkbook({
      bytes: new Uint8Array(xlsBytes),
      fileName: 'controle_antigo.xls',
    });

    expect(session.fileExtension).toBe('xls');
    expect(session.sourceFormatNote).toContain('.xls');
    expect(session.sheets[0]?.name).toBe('Receitas');
    expect(session.sheets[0]?.interpretedRecords[0]?.amount).toBe(1200);

    // SSR smoke check for ExcelInteligentePanel
    const html = renderToStaticMarkup(React.createElement(ExcelInteligentePanel));
    expect(html).toContain('IMPORTAR EXCEL');
    expect(html).toContain('LER PLANILHA');
    expect(html).toContain('INTERPRETAR DADOS');
    expect(html).toContain('AUDITAR PLANILHA');
    expect(html).toContain('SUGERIR MELHORIAS');
    expect(html).toContain('EDITAR FORMATAÇÃO');
    expect(html).toContain('EXPORTAR EXCEL');
  });
});
