import type {
  ExcelAuditCommand,
  ExcelAuditFinding,
  ExcelAuditReport,
  ExcelInterpretedRecord,
  ExcelSheetSnapshot,
  ExcelWorkbookSession,
} from '../../types-sub/excelIntel';
import { parseBrazilianOrIsoDate, parseFlexibleLocaleNumber } from './ExcelReaderInterpreterService';

function normalizeText(value: string | undefined): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function isSummaryOrTotalRow(rec: ExcelInterpretedRecord): boolean {
  const txt = normalizeText(`${rec.description || ''} ${rec.category || ''} ${Object.values(rec.fields).join(' ')}`);
  return /\b(total|subtotal|consolidado|saldo geral|soma)\b/.test(txt);
}

function isNonTransactionSheet(sheet: ExcelSheetSnapshot): boolean {
  return (
    sheet.purpose === 'DOCUMENTACAO' ||
    sheet.purpose === 'DICIONARIO_DADOS'
  );
}

export function runDuplicateAudit(session: ExcelWorkbookSession): ExcelAuditFinding[] {
  const findings: ExcelAuditFinding[] = [];
  for (const sheet of session.sheets) {
    if (
      isNonTransactionSheet(sheet) ||
      sheet.purpose === 'PAINEL_INDICADORES' ||
      sheet.purpose === 'RESUMO_MENSAL'
    ) {
      continue;
    }

    const seen = new Map<string, number>();
    for (const rec of sheet.interpretedRecords) {
      if (isSummaryOrTotalRow(rec)) continue;
      if (rec.amount === undefined && !rec.description) continue;

      const key = [
        rec.dateIso || rec.competenceYm || '',
        normalizeText(rec.description || rec.clientName || ''),
        rec.amount !== undefined ? rec.amount.toFixed(2) : '',
      ].join('::');

      if (!key.replace(/:/g, '')) continue;
      const firstRow = seen.get(key);
      if (firstRow !== undefined) {
        findings.push({
          id: `dup-${sheet.name}-${rec.rowNumber}`,
          command: 'IDENTIFICAR_DUPLICIDADES',
          severity: 'POSSIVEL_INCONSISTENCIA',
          sheetName: sheet.name,
          cellOrRange: `Linha ${rec.rowNumber} (igual à Linha ${firstRow})`,
          title: `Possível lançamento duplicado em "${sheet.name}"`,
          detail: `Registro "${rec.description || rec.clientName || 'Sem descrição'}" (${
            rec.dateDisplay || rec.competenceYm || 'sem data'
          }, R$ ${(rec.amount ?? 0).toFixed(2)}) repete a Linha ${firstRow}.`,
          suggestedAction: 'Confirmar se são lançamentos distintos antes de remover manualmente.',
        });
      } else {
        seen.set(key, rec.rowNumber);
      }
    }
  }
  return findings;
}

export function runEmptyFieldsAudit(session: ExcelWorkbookSession): ExcelAuditFinding[] {
  const findings: ExcelAuditFinding[] = [];
  for (const sheet of session.sheets) {
    if (isNonTransactionSheet(sheet)) continue;

    // Check missing due date on Boletos / Boletos_Sem_Data
    if (sheet.purpose === 'BOLETOS_SEM_DATA' || sheet.purpose === 'BOLETOS') {
      const dateCol = sheet.columnProfiles.find((c) => c.semanticRole === 'DATA');
      for (const rec of sheet.interpretedRecords) {
        if (isSummaryOrTotalRow(rec)) continue;
        if (!rec.dateIso && (rec.amount !== undefined || rec.description || rec.clientName)) {
          findings.push({
            id: `empty-date-${sheet.name}-${rec.rowNumber}`,
            command: 'IDENTIFICAR_CAMPOS_VAZIOS',
            severity: 'INFORMACAO_AUSENTE',
            sheetName: sheet.name,
            cellOrRange: `${dateCol?.colLetter || 'Data'}${rec.rowNumber}`,
            title: `Boleto sem data de vencimento em "${sheet.name}"`,
            detail: `O boleto "${rec.description || rec.clientName || `Linha ${rec.rowNumber}`}" está sem data de vencimento válida.`,
            suggestedAction: 'Preencher a data de vencimento real na planilha original.',
          });
        }
      }
    }

    // Check empty mandatory fields in Receitas / Despesas / Faturas_Cartao / Boticario
    if (
      sheet.purpose === 'RECEITAS' ||
      sheet.purpose === 'DESPESAS' ||
      sheet.purpose === 'FATURAS_CARTAO' ||
      sheet.purpose === 'RECEBIMENTOS_PARCEIRO'
    ) {
      const hasCategoryCol = sheet.columnProfiles.some((c) => c.semanticRole === 'CATEGORIA');
      const hasStatusCol = sheet.columnProfiles.some((c) => c.semanticRole === 'STATUS_PAGAMENTO');
      for (const rec of sheet.interpretedRecords) {
        if (isSummaryOrTotalRow(rec)) continue;
        if (rec.amount === undefined) {
          findings.push({
            id: `empty-val-${sheet.name}-${rec.rowNumber}`,
            command: 'IDENTIFICAR_CAMPOS_VAZIOS',
            severity: 'INFORMACAO_AUSENTE',
            sheetName: sheet.name,
            cellOrRange: `Linha ${rec.rowNumber}`,
            title: `Valor financeiro ausente em "${sheet.name}"`,
            detail: `A linha ${rec.rowNumber} ("${rec.description || 'sem descrição'}") não possui valor numérico preenchido.`,
            suggestedAction: 'Revisar e informar o valor correto ou confirmar se a linha é apenas observação.',
          });
        }
        if (hasCategoryCol && !rec.category && rec.amount !== undefined) {
          findings.push({
            id: `empty-cat-${sheet.name}-${rec.rowNumber}`,
            command: 'IDENTIFICAR_CAMPOS_VAZIOS',
            severity: 'INFORMACAO_AUSENTE',
            sheetName: sheet.name,
            cellOrRange: `Linha ${rec.rowNumber}`,
            title: `Categoria financeira vazia em "${sheet.name}"`,
            detail: `Lançamento "${rec.description || `Linha ${rec.rowNumber}`}" sem categoria atribuída.`,
            suggestedAction: 'Atribuir categoria compatível com o Dicionário da planilha.',
          });
        }
        if (hasStatusCol && !rec.paymentStatus && rec.amount !== undefined) {
          findings.push({
            id: `empty-status-${sheet.name}-${rec.rowNumber}`,
            command: 'IDENTIFICAR_CAMPOS_VAZIOS',
            severity: 'INFORMACAO_AUSENTE',
            sheetName: sheet.name,
            cellOrRange: `Linha ${rec.rowNumber}`,
            title: `Situação de pagamento vazia em "${sheet.name}"`,
            detail: `Registro "${rec.description || `Linha ${rec.rowNumber}`}" sem status (Pago/Pendente).`,
            suggestedAction: 'Informar a situação de pagamento para conciliação correta.',
          });
        }
      }
    }
  }
  return findings;
}

export function runDateValidationAudit(session: ExcelWorkbookSession): ExcelAuditFinding[] {
  const findings: ExcelAuditFinding[] = [];
  for (const sheet of session.sheets) {
    if (isNonTransactionSheet(sheet)) continue;
    const dateCols = new Set(
      sheet.columnProfiles.filter((c) => c.semanticRole === 'DATA').map((c) => c.colIndex)
    );
    if (dateCols.size === 0) continue;

    for (const cell of sheet.cells) {
      if (cell.row <= sheet.headerRowNumber) continue;
      if (!dateCols.has(cell.col)) continue;
      if (cell.rawValue === null || cell.rawValue === undefined || String(cell.rawValue).trim() === '') {
        continue;
      }
      const parsed = parseBrazilianOrIsoDate(cell.rawValue);
      if (!parsed.iso) {
        findings.push({
          id: `invalid-date-${sheet.name}-${cell.address}`,
          command: 'VALIDAR_DATAS',
          severity: 'ERRO_CONFIRMADO',
          sheetName: sheet.name,
          cellOrRange: cell.address,
          title: `Data inválida em ${sheet.name}!${cell.address}`,
          detail: `Conteúdo "${String(cell.rawValue)}" na coluna "${cell.headerName}" não representa uma data válida.`,
          suggestedAction: 'Corrigir a data manualmente para o padrão DD/MM/AAAA.',
        });
      }
    }
  }
  return findings;
}

export function runValueValidationAudit(session: ExcelWorkbookSession): ExcelAuditFinding[] {
  const findings: ExcelAuditFinding[] = [];
  for (const sheet of session.sheets) {
    if (isNonTransactionSheet(sheet)) continue;
    const valueCols = new Set(
      sheet.columnProfiles
        .filter((c) => c.semanticRole === 'VALOR_MONETARIO' || c.semanticRole === 'PERCENTUAL')
        .map((c) => c.colIndex)
    );
    if (valueCols.size === 0) continue;

    for (const cell of sheet.cells) {
      if (cell.row <= sheet.headerRowNumber) continue;
      if (!valueCols.has(cell.col)) continue;
      if (cell.formulaError) continue; // caught by AUDITAR_FORMULAS
      if (cell.rawValue === null || cell.rawValue === undefined || String(cell.rawValue).trim() === '') {
        continue;
      }
      const num = parseFlexibleLocaleNumber(cell.rawValue);
      if (num === undefined) {
        findings.push({
          id: `invalid-val-${sheet.name}-${cell.address}`,
          command: 'VALIDAR_VALORES',
          severity: 'ERRO_CONFIRMADO',
          sheetName: sheet.name,
          cellOrRange: cell.address,
          title: `Valor não numérico em ${sheet.name}!${cell.address}`,
          detail: `A célula "${cell.headerName}" contém "${String(cell.rawValue)}", incompatível com cálculo financeiro.`,
          suggestedAction: 'Revisar o texto na célula e ajustar para valor numérico/monetário.',
        });
      } else if (
        num < 0 &&
        (sheet.purpose === 'RECEITAS' || sheet.purpose === 'BOLETOS' || sheet.purpose === 'RECEBIMENTOS_PARCEIRO')
      ) {
        findings.push({
          id: `neg-val-${sheet.name}-${cell.address}`,
          command: 'VALIDAR_VALORES',
          severity: 'POSSIVEL_INCONSISTENCIA',
          sheetName: sheet.name,
          cellOrRange: cell.address,
          title: `Valor negativo em aba de entrada/cobrança (${sheet.name}!${cell.address})`,
          detail: `Valor R$ ${num.toFixed(2)} encontrado na coluna "${cell.headerName}".`,
          suggestedAction: 'Confirmar se trata de estorno/desconto ou erro de digitação de sinal.',
        });
      }
    }
  }
  return findings;
}

export function runFormulaAudit(session: ExcelWorkbookSession): ExcelAuditFinding[] {
  const findings: ExcelAuditFinding[] = [];
  const validSheetNames = new Set(session.sheets.map((s) => s.name));

  for (const sheet of session.sheets) {
    for (const f of sheet.formulas) {
      if (f.hasError) {
        findings.push({
          id: `formula-err-${sheet.name}-${f.address}`,
          command: 'AUDITAR_FORMULAS',
          severity: 'ERRO_CONFIRMADO',
          sheetName: sheet.name,
          cellOrRange: f.address,
          title: `Fórmula com erro (${f.evaluatedDisplay}) em ${sheet.name}!${f.address}`,
          detail: `A fórmula "=${f.formula}" resultou em erro "${f.evaluatedDisplay}".`,
          suggestedAction: 'Corrigir referência/divisor da fórmula sem convertê-la em valor fixo.',
        });
      }

      for (const refSheet of f.referencedSheets) {
        if (!validSheetNames.has(refSheet)) {
          findings.push({
            id: `formula-missing-sheet-${sheet.name}-${f.address}-${refSheet}`,
            command: 'AUDITAR_FORMULAS',
            severity: 'ERRO_CONFIRMADO',
            sheetName: sheet.name,
            cellOrRange: f.address,
            title: `Fórmula referencia aba inexistente "${refSheet}"`,
            detail: `Em ${sheet.name}!${f.address}, a fórmula "=${f.formula}" aponta para "${refSheet}", não encontrada na pasta de trabalho.`,
            suggestedAction: 'Ajustar referência da aba na fórmula mantendo o cálculo dinâmico.',
          });
        }
      }
    }

    // Detect hardcoded numeric totals in columns that predominantly use formulas (>= 2 formula cells)
    for (const colProfile of sheet.columnProfiles) {
      if (colProfile.formulaCount < 2) continue;
      const hardcodedInFormulaCol = sheet.cells.filter(
        (c) =>
          c.row > sheet.headerRowNumber &&
          c.col === colProfile.colIndex &&
          !c.formula &&
          c.numericValue !== undefined
      );
      hardcodedInFormulaCol.forEach((cell) => {
        findings.push({
          id: `formula-hardcoded-${sheet.name}-${cell.address}`,
          command: 'AUDITAR_FORMULAS',
          severity: 'POSSIVEL_INCONSISTENCIA',
          sheetName: sheet.name,
          cellOrRange: cell.address,
          title: `Possível fórmula sobrescrita por valor fixo em ${sheet.name}!${cell.address}`,
          detail: `A coluna "${colProfile.headerName}" usa fórmulas na maioria das linhas, mas ${cell.address} contém valor fixo (${cell.displayValue}).`,
          suggestedAction: 'Verificar se a célula deveria preservar uma fórmula de cálculo.',
        });
      });
    }
  }
  return findings;
}

export function runTotalsComparisonAudit(session: ExcelWorkbookSession): {
  findings: ExcelAuditFinding[];
  comparisons: ExcelAuditReport['totalsComparison'];
} {
  const findings: ExcelAuditFinding[] = [];
  const comparisons: ExcelAuditReport['totalsComparison'] = [];

  const sumSheetAmounts = (sheet: ExcelSheetSnapshot | undefined): number => {
    if (!sheet) return 0;
    return sheet.interpretedRecords
      .filter((r) => !isSummaryOrTotalRow(r) && r.amount !== undefined)
      .reduce((acc, r) => acc + (r.amount || 0), 0);
  };

  const receitasSheet = session.sheets.find((s) => s.purpose === 'RECEITAS');
  const despesasSheet = session.sheets.find((s) => s.purpose === 'DESPESAS');
  const resumoSheet = session.sheets.find((s) => s.purpose === 'RESUMO_MENSAL');

  if (receitasSheet && resumoSheet) {
    const receitasCol = resumoSheet.columnProfiles.find((c) =>
      normalizeText(c.headerName).includes('receita')
    );
    if (receitasCol) {
      const resumoTotal = resumoSheet.interpretedRecords
        .filter((r) => !isSummaryOrTotalRow(r))
        .reduce((acc, r) => {
          const raw = r.fields[receitasCol.headerName];
          const val = parseFlexibleLocaleNumber(raw);
          return acc + (val ?? 0);
        }, 0);
      const baseTotal = sumSheetAmounts(receitasSheet);
      const diff = Number((baseTotal - resumoTotal).toFixed(2));
      const divergent = Math.abs(diff) > 0.05;
      comparisons.push({
        label: 'Total de Receitas (Detalhamento vs Resumo_Mensal)',
        expectedSheet: receitasSheet.name,
        expectedValue: Number(baseTotal.toFixed(2)),
        comparedSheet: resumoSheet.name,
        comparedValue: Number(resumoTotal.toFixed(2)),
        difference: diff,
        status: divergent ? 'DIVERGENTE' : 'OK',
      });
      if (divergent) {
        findings.push({
          id: 'total-mismatch-receitas',
          command: 'CONFERIR_TOTAIS',
          severity: 'POSSIVEL_INCONSISTENCIA',
          sheetName: resumoSheet.name,
          cellOrRange: receitasCol.colLetter,
          title: 'Divergência entre soma de Receitas e Resumo_Mensal',
          detail: `Receitas soma R$ ${baseTotal.toFixed(2)}, enquanto Resumo_Mensal totaliza R$ ${resumoTotal.toFixed(2)} (diferença de R$ ${diff.toFixed(2)}).`,
          suggestedAction: 'Conferir intervalo das fórmulas de soma em Resumo_Mensal.',
        });
      }
    }
  }

  if (despesasSheet && resumoSheet) {
    const despesasCol = resumoSheet.columnProfiles.find((c) =>
      normalizeText(c.headerName).includes('despesa')
    );
    if (despesasCol) {
      const resumoTotal = resumoSheet.interpretedRecords
        .filter((r) => !isSummaryOrTotalRow(r))
        .reduce((acc, r) => {
          const raw = r.fields[despesasCol.headerName];
          const val = parseFlexibleLocaleNumber(raw);
          return acc + (val ?? 0);
        }, 0);
      const baseTotal = sumSheetAmounts(despesasSheet);
      const diff = Number((baseTotal - resumoTotal).toFixed(2));
      const divergent = Math.abs(diff) > 0.05;
      comparisons.push({
        label: 'Total de Despesas (Detalhamento vs Resumo_Mensal)',
        expectedSheet: despesasSheet.name,
        expectedValue: Number(baseTotal.toFixed(2)),
        comparedSheet: resumoSheet.name,
        comparedValue: Number(resumoTotal.toFixed(2)),
        difference: diff,
        status: divergent ? 'DIVERGENTE' : 'OK',
      });
      if (divergent) {
        findings.push({
          id: 'total-mismatch-despesas',
          command: 'CONFERIR_TOTAIS',
          severity: 'POSSIVEL_INCONSISTENCIA',
          sheetName: resumoSheet.name,
          cellOrRange: despesasCol.colLetter,
          title: 'Divergência entre soma de Despesas e Resumo_Mensal',
          detail: `Despesas soma R$ ${baseTotal.toFixed(2)}, enquanto Resumo_Mensal totaliza R$ ${resumoTotal.toFixed(2)} (diferença de R$ ${diff.toFixed(2)}).`,
          suggestedAction: 'Conferir filtros/intervalos usados no Resumo_Mensal.',
        });
      }
    }
  }

  return { findings, comparisons };
}

export function runCrossSheetInconsistencyAudit(
  session: ExcelWorkbookSession
): ExcelAuditFinding[] {
  const findings: ExcelAuditFinding[] = [];
  const clientesSheet = session.sheets.find((s) => s.purpose === 'CLIENTES');
  const knownClientNames = new Set(
    (clientesSheet?.interpretedRecords || [])
      .map((r) => normalizeText(r.clientName || r.description))
      .filter((n) => n.length >= 2)
  );

  // Check client names appearing in Pendencias or Receitas/Boletos not registered in Clientes
  if (clientesSheet && knownClientNames.size > 0) {
    for (const sheet of session.sheets) {
      if (
        sheet.name === clientesSheet.name ||
        isNonTransactionSheet(sheet) ||
        sheet.purpose === 'PAINEL_INDICADORES' ||
        sheet.purpose === 'RESUMO_MENSAL'
      ) {
        continue;
      }
      for (const rec of sheet.interpretedRecords) {
        if (isSummaryOrTotalRow(rec)) continue;
        if (!rec.clientName) continue;
        const normClient = normalizeText(rec.clientName);
        if (normClient && !knownClientNames.has(normClient)) {
          findings.push({
            id: `unregistered-client-${sheet.name}-${rec.rowNumber}`,
            command: 'IDENTIFICAR_INCONSISTENCIAS',
            severity: 'POSSIVEL_INCONSISTENCIA',
            sheetName: sheet.name,
            cellOrRange: `Linha ${rec.rowNumber}`,
            title: `Cliente "${rec.clientName}" ausente na aba Clientes`,
            detail: `O registro em ${sheet.name} (Linha ${rec.rowNumber}) cita "${rec.clientName}", que não consta no cadastro da aba "${clientesSheet.name}".`,
            suggestedAction: 'Padronizar a grafia do cliente ou verificar se precisa ser cadastrado em Clientes.',
          });
        }
      }
    }
  }

  return findings;
}

export function runStructuralAndVisualAudit(
  session: ExcelWorkbookSession
): ExcelAuditFinding[] {
  const findings: ExcelAuditFinding[] = [];

  if (session.missingKnownSheets.length > 0 && session.recognizedKnownSheets.length > 0) {
    findings.push({
      id: 'missing-known-sheets',
      command: 'AUDITAR_PLANILHA',
      severity: 'INFORMACAO_AUSENTE',
      sheetName: 'Pasta de trabalho',
      cellOrRange: 'Abas',
      title: `${session.missingKnownSheets.length} aba(s) esperada(s) não localizada(s)`,
      detail: `Abas ausentes nesta versão: ${session.missingKnownSheets.join(', ')}.`,
      suggestedAction: 'Nenhuma aba foi criada ou renomeada automaticamente.',
    });
  }

  for (const sheet of session.sheets) {
    if (sheet.dataRowCount === 0 && !isNonTransactionSheet(sheet)) {
      findings.push({
        id: `empty-sheet-${sheet.name}`,
        command: 'AUDITAR_PLANILHA',
        severity: 'INFORMACAO_AUSENTE',
        sheetName: sheet.name,
        cellOrRange: sheet.usedRangeA1,
        title: `Aba "${sheet.name}" sem registros de dados`,
        detail: `Apenas cabeçalho ou estrutura vazia detectada em "${sheet.name}".`,
        suggestedAction: 'Preencher caso haja movimentações pendentes para esta categoria.',
      });
    }

    if (sheet.dataRowCount > 0 && sheet.frozenRowCount === 0) {
      findings.push({
        id: `freeze-suggestion-${sheet.name}`,
        command: 'AUDITAR_PLANILHA',
        severity: 'SUGESTAO_MELHORIA',
        sheetName: sheet.name,
        cellOrRange: `Linha ${sheet.headerRowNumber}`,
        title: `Cabeçalho não congelado em "${sheet.name}"`,
        detail: `Congelar a linha ${sheet.headerRowNumber} facilita a leitura ao rolar registros.`,
        suggestedAction: 'Autorizar CONGELAR_CABECALHOS na etapa de organização visual.',
      });
    }

    if (sheet.dataRowCount > 1 && !sheet.hasAutoFilter && !isNonTransactionSheet(sheet) && sheet.purpose !== 'PAINEL_INDICADORES') {
      findings.push({
        id: `filter-suggestion-${sheet.name}`,
        command: 'AUDITAR_PLANILHA',
        severity: 'SUGESTAO_MELHORIA',
        sheetName: sheet.name,
        cellOrRange: sheet.usedRangeA1,
        title: `AutoFiltro ausente em "${sheet.name}"`,
        detail: `Aplicar filtro na linha de cabeçalho permite filtrar por data, categoria, status e cliente.`,
        suggestedAction: 'Autorizar APLICAR_FILTROS na etapa de edição segura.',
      });
    }
  }

  return findings;
}

/**
 * GERAR_RELATORIO / AUDITAR_PLANILHA: executa todos os comandos de auditoria sem alterar nenhum dado.
 */
export function generateWorkbookAuditReport(session: ExcelWorkbookSession): ExcelAuditReport {
  const duplicates = runDuplicateAudit(session);
  const emptyFields = runEmptyFieldsAudit(session);
  const invalidDates = runDateValidationAudit(session);
  const invalidValues = runValueValidationAudit(session);
  const formulaFindings = runFormulaAudit(session);
  const totalsAudit = runTotalsComparisonAudit(session);
  const crossInconsistencies = runCrossSheetInconsistencyAudit(session);
  const structural = runStructuralAndVisualAudit(session);

  const findings = [
    ...formulaFindings,
    ...invalidDates,
    ...invalidValues,
    ...totalsAudit.findings,
    ...duplicates,
    ...emptyFields,
    ...crossInconsistencies,
    ...structural,
  ];

  const executedCommands: ExcelAuditCommand[] = [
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

  return {
    generatedAtIso: new Date().toISOString(),
    fileName: session.fileName,
    executedCommands,
    summary: {
      totalFindings: findings.length,
      confirmedErrors: findings.filter((f) => f.severity === 'ERRO_CONFIRMADO').length,
      possibleInconsistencies: findings.filter(
        (f) => f.severity === 'POSSIVEL_INCONSISTENCIA'
      ).length,
      missingInformation: findings.filter((f) => f.severity === 'INFORMACAO_AUSENTE').length,
      improvementSuggestions: findings.filter((f) => f.severity === 'SUGESTAO_MELHORIA').length,
    },
    findings,
    totalsComparison: totalsAudit.comparisons,
  };
}

export function executeExcelAuditCommand(
  session: ExcelWorkbookSession,
  command: ExcelAuditCommand
): ExcelAuditFinding[] | ExcelAuditReport {
  switch (command) {
    case 'IDENTIFICAR_DUPLICIDADES':
      return runDuplicateAudit(session);
    case 'IDENTIFICAR_CAMPOS_VAZIOS':
      return runEmptyFieldsAudit(session);
    case 'VALIDAR_DATAS':
      return runDateValidationAudit(session);
    case 'VALIDAR_VALORES':
      return runValueValidationAudit(session);
    case 'AUDITAR_FORMULAS':
      return runFormulaAudit(session);
    case 'CONFERIR_TOTAIS':
      return runTotalsComparisonAudit(session).findings;
    case 'IDENTIFICAR_INCONSISTENCIAS':
      return runCrossSheetInconsistencyAudit(session);
    case 'AUDITAR_PLANILHA':
      return runStructuralAndVisualAudit(session);
    case 'GERAR_RELATORIO':
      return generateWorkbookAuditReport(session);
  }
}
