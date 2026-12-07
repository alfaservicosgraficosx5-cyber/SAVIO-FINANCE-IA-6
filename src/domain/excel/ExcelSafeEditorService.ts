import type * as ExcelJSTypes from 'exceljs';
import type {
  ExcelEditCommand,
  ExcelEditedExportResult,
  ExcelPostEditValidation,
  ExcelSheetSnapshot,
  ExcelVisualProposal,
  ExcelWorkbookSession,
} from '../../types-sub/excelIntel';
import { loadWorkbookInstance, writeWorkbookToBytes } from './excelEngine';
import {
  columnNumberToLetter,
  openAndInspectExcelWorkbook,
} from './ExcelReaderInterpreterService';

function getProposalScopeRange(sheet: ExcelSheetSnapshot): string {
  const endCol = columnNumberToLetter(Math.max(1, sheet.colCount));
  const endRow = Math.max(sheet.headerRowNumber, sheet.rowCount);
  return `${sheet.name}!A${sheet.headerRowNumber}:${endCol}${endRow}`;
}

/**
 * SUGERIR_MELHORIAS: identifica abas e intervalos candidatos e propõe melhorias visuais
 * sem executar nenhuma alteração até autorização explícita do usuário.
 */
export function buildVisualImprovementProposals(
  session: ExcelWorkbookSession
): ExcelVisualProposal[] {
  const proposals: ExcelVisualProposal[] = [];

  const dataSheets = session.sheets.filter(
    (s) => s.purpose !== 'DOCUMENTACAO' && s.purpose !== 'DICIONARIO_DADOS'
  );
  const painelSheet = session.sheets.find((s) => s.purpose === 'PAINEL_INDICADORES');

  if (dataSheets.length > 0) {
    proposals.push({
      id: 'prop-format-headers',
      command: 'FORMATAR_CABECALHOS',
      title: 'Padronizar cabeçalhos e títulos',
      description: `Aplicar tipografia em negrito, alinhamento centralizado e preenchimento institucional nas linhas de cabeçalho de ${dataSheets.length} aba(s).`,
      targetSheet: 'Todas as abas operacionais',
      targetRange: dataSheets.map((s) => `${s.name}!Linha ${s.headerRowNumber}`).join(', '),
      affectedCellsEstimate: dataSheets.reduce((acc, s) => acc + s.colCount, 0),
      preservesFormulas: true,
      preservesFinancialValues: true,
      approved: false,
    });

    proposals.push({
      id: 'prop-adjust-columns',
      command: 'AJUSTAR_COLUNAS',
      title: 'Ajustar largura das colunas ao conteúdo',
      description: 'Calcular largura confortável por coluna para evitar textos cortados e células exibindo "###".',
      targetSheet: 'Todas as abas',
      targetRange: session.sheets.map((s) => `${s.name}!A:${columnNumberToLetter(s.colCount)}`).join(', '),
      affectedCellsEstimate: session.sheets.reduce((acc, s) => acc + s.colCount, 0),
      preservesFormulas: true,
      preservesFinancialValues: true,
      approved: false,
    });
  }

  const currencySheets = dataSheets.filter((s) =>
    s.columnProfiles.some((c) => c.semanticRole === 'VALOR_MONETARIO')
  );
  if (currencySheets.length > 0) {
    proposals.push({
      id: 'prop-format-currency',
      command: 'FORMATAR_MOEDA',
      title: 'Aplicar formato monetário brasileiro (R$)',
      description: 'Definir máscara numérica "R$ #,##0.00" nas colunas financeiras sem alterar valores ou fórmulas existentes.',
      targetSheet: currencySheets.map((s) => s.name).join(', '),
      targetRange: currencySheets
        .map((s) => {
          const cols = s.columnProfiles
            .filter((c) => c.semanticRole === 'VALOR_MONETARIO')
            .map((c) => c.colLetter)
            .join('/');
          return `${s.name}!${cols}`;
        })
        .join(', '),
      affectedCellsEstimate: currencySheets.reduce(
        (acc, s) =>
          acc +
          s.columnProfiles
            .filter((c) => c.semanticRole === 'VALOR_MONETARIO')
            .reduce((cSum, c) => cSum + c.nonEmptyCount, 0),
        0
      ),
      preservesFormulas: true,
      preservesFinancialValues: true,
      approved: false,
    });
  }

  const dateSheets = dataSheets.filter((s) =>
    s.columnProfiles.some((c) => c.semanticRole === 'DATA')
  );
  if (dateSheets.length > 0) {
    proposals.push({
      id: 'prop-format-dates',
      command: 'FORMATAR_DATAS',
      title: 'Padronizar formato de datas (DD/MM/AAAA)',
      description: 'Aplicar máscara de exibição "dd/mm/yyyy" e centralização nas colunas de data.',
      targetSheet: dateSheets.map((s) => s.name).join(', '),
      targetRange: dateSheets.map((s) => getProposalScopeRange(s)).join(', '),
      affectedCellsEstimate: dateSheets.reduce(
        (acc, s) =>
          acc +
          s.columnProfiles
            .filter((c) => c.semanticRole === 'DATA')
            .reduce((cSum, c) => cSum + c.nonEmptyCount, 0),
        0
      ),
      preservesFormulas: true,
      preservesFinancialValues: true,
      approved: false,
    });
  }

  const percentSheets = dataSheets.filter((s) =>
    s.columnProfiles.some((c) => c.semanticRole === 'PERCENTUAL')
  );
  if (percentSheets.length > 0) {
    proposals.push({
      id: 'prop-format-percent',
      command: 'FORMATAR_PERCENTUAIS',
      title: 'Aplicar formato percentual (0,00%)',
      description: 'Aplicar máscara percentual padronizada nas colunas de taxas, comissões e percentuais.',
      targetSheet: percentSheets.map((s) => s.name).join(', '),
      targetRange: percentSheets.map((s) => getProposalScopeRange(s)).join(', '),
      affectedCellsEstimate: percentSheets.reduce(
        (acc, s) =>
          acc +
          s.columnProfiles
            .filter((c) => c.semanticRole === 'PERCENTUAL')
            .reduce((cSum, c) => cSum + c.nonEmptyCount, 0),
        0
      ),
      preservesFormulas: true,
      preservesFinancialValues: true,
      approved: false,
    });
  }

  const filterTargets = dataSheets.filter(
    (s) => s.purpose !== 'PAINEL_INDICADORES' && s.dataRowCount > 0
  );
  if (filterTargets.length > 0) {
    proposals.push({
      id: 'prop-apply-filters',
      command: 'APLICAR_FILTROS',
      title: 'Ativar AutoFiltro nas tabelas de lançamento',
      description: 'Habilitar filtros na linha de cabeçalho para pesquisar datas, categorias, clientes e status.',
      targetSheet: filterTargets.map((s) => s.name).join(', '),
      targetRange: filterTargets.map((s) => getProposalScopeRange(s)).join(', '),
      affectedCellsEstimate: filterTargets.length,
      preservesFormulas: true,
      preservesFinancialValues: true,
      approved: false,
    });

    proposals.push({
      id: 'prop-freeze-headers',
      command: 'CONGELAR_CABECALHOS',
      title: 'Congelar linha de cabeçalho',
      description: 'Fixar o cabeçalho superior durante a rolagem para facilitar conferência de grandes listas.',
      targetSheet: filterTargets.map((s) => s.name).join(', '),
      targetRange: filterTargets.map((s) => `${s.name}!1:${s.headerRowNumber}`).join(', '),
      affectedCellsEstimate: filterTargets.length,
      preservesFormulas: true,
      preservesFinancialValues: true,
      approved: false,
    });

    proposals.push({
      id: 'prop-organize-tables',
      command: 'ORGANIZAR_TABELAS',
      title: 'Organizar tabelas (bordas, alinhamento e zebra)',
      description: 'Aplicar bordas finas, alinhamento numérico à direita e linhas alternadas suaves.',
      targetSheet: filterTargets.map((s) => s.name).join(', '),
      targetRange: filterTargets.map((s) => getProposalScopeRange(s)).join(', '),
      affectedCellsEstimate: filterTargets.reduce((acc, s) => acc + s.rowCount * s.colCount, 0),
      preservesFormulas: true,
      preservesFinancialValues: true,
      approved: false,
    });

    proposals.push({
      id: 'prop-apply-colors',
      command: 'APLICAR_CORES',
      title: 'Padronizar paleta de cores semântica',
      description: 'Destacar cabeçalhos e colunas de situação com paleta sóbria de alta legibilidade.',
      targetSheet: filterTargets.map((s) => s.name).join(', '),
      targetRange: filterTargets.map((s) => getProposalScopeRange(s)).join(', '),
      affectedCellsEstimate: filterTargets.reduce((acc, s) => acc + s.colCount, 0),
      preservesFormulas: true,
      preservesFinancialValues: true,
      approved: false,
    });

    proposals.push({
      id: 'prop-conditional-formatting',
      command: 'CRIAR_FORMATACAO_CONDICIONAL',
      title: 'Criar formatação condicional de pendências e vencidos',
      description: 'Adicionar regras condicionais visuais para destacar "Pendente", "Atrasado" ou "Pago".',
      targetSheet: filterTargets.map((s) => s.name).join(', '),
      targetRange: filterTargets.map((s) => getProposalScopeRange(s)).join(', '),
      affectedCellsEstimate: filterTargets.reduce((acc, s) => acc + s.dataRowCount, 0),
      preservesFormulas: true,
      preservesFinancialValues: true,
      approved: false,
    });
  }

  if (painelSheet) {
    proposals.push({
      id: 'prop-improve-painel',
      command: 'MELHORAR_PAINEL',
      title: 'Aprimorar apresentação visual do Painel',
      description: 'Melhorar alinhamento, bordas de cartões, altura de linhas e destaque dos indicadores sem tocar em nenhuma fórmula.',
      targetSheet: painelSheet.name,
      targetRange: getProposalScopeRange(painelSheet),
      affectedCellsEstimate: painelSheet.rowCount * painelSheet.colCount,
      preservesFormulas: true,
      preservesFinancialValues: true,
      approved: false,
    });
  }

  proposals.push({
    id: 'prop-organize-workbook',
    command: 'ORGANIZAR_PLANILHA',
    title: 'Padronização visual geral do arquivo',
    description: 'Garantir fonte consistente, linhas de grade visíveis e altura de leitura confortável em todas as abas.',
    targetSheet: 'Pasta de trabalho completa',
    targetRange: session.sheets.map((s) => s.name).join(', '),
    affectedCellsEstimate: session.sheets.reduce((acc, s) => acc + s.rowCount, 0),
    preservesFormulas: true,
    preservesFinancialValues: true,
    approved: false,
  });

  return proposals;
}

function getCellTextLength(cell: ExcelJSTypes.Cell): number {
  const val = cell.value;
  if (val === null || val === undefined) return 0;
  if (typeof val === 'object' && !(val instanceof Date)) {
    const obj = val as unknown as Record<string, unknown>;
    if ('result' in obj && obj.result !== undefined && obj.result !== null) {
      return String(obj.result).length + 3;
    }
    if ('richText' in obj && Array.isArray(obj.richText)) {
      return obj.richText.map((r: { text?: string }) => r.text || '').join('').length;
    }
  }
  return String(val).length;
}

function applySafeFormattingCommands(
  wb: ExcelJSTypes.Workbook,
  session: ExcelWorkbookSession,
  commands: Set<ExcelEditCommand>
): void {
  const thinBorder: Partial<ExcelJSTypes.Borders> = {
    top: { style: 'thin', color: { argb: 'FFD6DEE8' } },
    left: { style: 'thin', color: { argb: 'FFD6DEE8' } },
    bottom: { style: 'thin', color: { argb: 'FFD6DEE8' } },
    right: { style: 'thin', color: { argb: 'FFD6DEE8' } },
  };

  session.sheets.forEach((snap) => {
    const ws = wb.getWorksheet(snap.name);
    if (!ws) return;

    const isDoc = snap.purpose === 'DOCUMENTACAO' || snap.purpose === 'DICIONARIO_DADOS';
    const isPainel = snap.purpose === 'PAINEL_INDICADORES';

    if (commands.has('ORGANIZAR_PLANILHA')) {
      ws.views = ws.views && ws.views.length > 0 ? ws.views : [{ showGridLines: true }];
    }

    // 1. FORMATAR_CABECALHOS & APLICAR_CORES
    if ((commands.has('FORMATAR_CABECALHOS') || commands.has('APLICAR_CORES')) && !isDoc) {
      const headerRow = ws.getRow(snap.headerRowNumber);
      headerRow.height = Math.max(headerRow.height || 0, 24);
      for (let c = 1; c <= snap.colCount; c += 1) {
        const cell = headerRow.getCell(c);
        cell.font = {
          ...(cell.font || {}),
          name: cell.font?.name || 'Calibri',
          size: cell.font?.size || 11,
          bold: true,
          color: { argb: 'FFFFFFFF' },
        };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: isPainel ? 'FF0F3B78' : 'FF082B5C' },
        };
        cell.alignment = {
          ...(cell.alignment || {}),
          vertical: 'middle',
          horizontal: 'center',
          wrapText: true,
        };
        cell.border = thinBorder;
      }
    }

    // 2. CONGELAR_CABECALHOS
    if (commands.has('CONGELAR_CABECALHOS') && !isDoc && !isPainel && snap.dataRowCount > 0) {
      ws.views = [
        {
          state: 'frozen',
          ySplit: snap.headerRowNumber,
          showGridLines: true,
        },
      ];
    }

    // 3. APLICAR_FILTROS
    if (commands.has('APLICAR_FILTROS') && !isDoc && !isPainel && snap.dataRowCount > 0) {
      ws.autoFilter = {
        from: { row: snap.headerRowNumber, column: 1 },
        to: { row: snap.headerRowNumber, column: Math.max(1, snap.colCount) },
      };
    }

    // 4. FORMATAR_MOEDA / FORMATAR_DATAS / FORMATAR_PERCENTUAIS / ORGANIZAR_TABELAS
    if (
      commands.has('FORMATAR_MOEDA') ||
      commands.has('FORMATAR_DATAS') ||
      commands.has('FORMATAR_PERCENTUAIS') ||
      commands.has('ORGANIZAR_TABELAS')
    ) {
      for (let r = snap.headerRowNumber + 1; r <= snap.rowCount; r += 1) {
        const row = ws.getRow(r);
        if (commands.has('ORGANIZAR_TABELAS')) {
          row.height = Math.max(row.height || 0, 20);
        }
        const isEvenDataRow = (r - snap.headerRowNumber) % 2 === 0;

        for (let c = 1; c <= snap.colCount; c += 1) {
          const cell = row.getCell(c);
          const colProfile = snap.columnProfiles[c - 1];

          if (commands.has('FORMATAR_MOEDA') && colProfile?.semanticRole === 'VALOR_MONETARIO') {
            cell.numFmt = 'R$ #,##0.00;[Red]-R$ #,##0.00';
            cell.alignment = { ...(cell.alignment || {}), horizontal: 'right', vertical: 'middle' };
          }
          if (commands.has('FORMATAR_DATAS') && colProfile?.semanticRole === 'DATA') {
            cell.numFmt = 'dd/mm/yyyy';
            cell.alignment = { ...(cell.alignment || {}), horizontal: 'center', vertical: 'middle' };
          }
          if (commands.has('FORMATAR_PERCENTUAIS') && colProfile?.semanticRole === 'PERCENTUAL') {
            cell.numFmt = '0.00%';
            cell.alignment = { ...(cell.alignment || {}), horizontal: 'right', vertical: 'middle' };
          }

          if (commands.has('ORGANIZAR_TABELAS') && !isDoc) {
            cell.border = thinBorder;
            if (!cell.alignment?.horizontal) {
              cell.alignment = {
                ...(cell.alignment || {}),
                vertical: 'middle',
                horizontal:
                  colProfile?.semanticRole === 'VALOR_MONETARIO' ||
                  colProfile?.semanticRole === 'PERCENTUAL' ||
                  colProfile?.semanticRole === 'QUANTIDADE'
                    ? 'right'
                    : colProfile?.semanticRole === 'DATA' ||
                        colProfile?.semanticRole === 'STATUS_PAGAMENTO'
                      ? 'center'
                      : 'left',
              };
            }
            if (isEvenDataRow && (!cell.fill || cell.fill.type !== 'pattern')) {
              cell.fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: 'FFF8FAFC' },
              };
            }
          }
        }
      }
    }

    // 5. CRIAR_FORMATACAO_CONDICIONAL (for status columns)
    if (commands.has('CRIAR_FORMATACAO_CONDICIONAL') && !isDoc && !isPainel && snap.dataRowCount > 0) {
      const statusCol = snap.columnProfiles.find((c) => c.semanticRole === 'STATUS_PAGAMENTO');
      if (statusCol) {
        const ref = `${statusCol.colLetter}${snap.headerRowNumber + 1}:${statusCol.colLetter}${snap.rowCount}`;
        ws.addConditionalFormatting({
          ref,
          rules: [
            {
              type: 'containsText',
              operator: 'containsText',
              text: 'Pendente',
              priority: 1,
              style: {
                fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFEF3C7' } },
                font: { bold: true, color: { argb: 'FF92400E' } },
              },
            },
            {
              type: 'containsText',
              operator: 'containsText',
              text: 'Pago',
              priority: 2,
              style: {
                fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFD1FAE5' } },
                font: { bold: true, color: { argb: 'FF065F46' } },
              },
            },
          ],
        });
      }
    }

    // 6. MELHORAR_PAINEL
    if (commands.has('MELHORAR_PAINEL') && isPainel) {
      for (let r = 1; r <= snap.rowCount; r += 1) {
        const row = ws.getRow(r);
        row.height = Math.max(row.height || 0, 24);
        for (let c = 1; c <= snap.colCount; c += 1) {
          const cell = row.getCell(c);
          if (cell.value !== null && cell.value !== undefined) {
            cell.border = thinBorder;
            cell.font = {
              ...(cell.font || {}),
              name: cell.font?.name || 'Calibri',
              bold: r === 1 || r === snap.headerRowNumber || Boolean(cell.font?.bold),
            };
          }
        }
      }
    }

    // 7. AJUSTAR_COLUNAS
    if (commands.has('AJUSTAR_COLUNAS')) {
      for (let c = 1; c <= snap.colCount; c += 1) {
        const col = ws.getColumn(c);
        let maxLen = (snap.headers[c - 1] || '').length + 4;
        for (let r = 1; r <= Math.min(snap.rowCount, 300); r += 1) {
          const len = getCellTextLength(ws.getRow(r).getCell(c));
          if (len > maxLen) maxLen = len;
        }
        col.width = Math.min(48, Math.max(12, maxLen + 3));
      }
    }
  });
}

/**
 * Reabre o arquivo exportado e garante que:
 * 1) Todas as abas originais existem com os mesmos nomes;
 * 2) Nenhuma fórmula foi removida ou substituída por valor fixo;
 * 3) Nenhum valor financeiro ou data original foi modificado.
 */
export async function validateEditedWorkbookIntegrity(
  originalSession: ExcelWorkbookSession,
  editedBytes: Uint8Array,
  outputFileName: string
): Promise<ExcelPostEditValidation> {
  const reopened = await openAndInspectExcelWorkbook({
    bytes: editedBytes,
    fileName: outputFileName,
  });

  const origNames = originalSession.sheets.map((s) => s.name);
  const nextNames = reopened.sheets.map((s) => s.name);
  const sheetCountMatch =
    origNames.length === nextNames.length &&
    origNames.every((name, idx) => nextNames[idx] === name);

  const lostFormulas: ExcelPostEditValidation['lostFormulas'] = [];
  const modifiedFinancialCells: ExcelPostEditValidation['modifiedFinancialCells'] = [];
  const errors: string[] = [];

  if (!sheetCountMatch) {
    errors.push(
      `Divergência nas abas após edição: esperado [${origNames.join(', ')}], obtido [${nextNames.join(', ')}].`
    );
  }

  for (const origSheet of originalSession.sheets) {
    const nextSheet = reopened.sheets.find((s) => s.name === origSheet.name);
    if (!nextSheet) {
      errors.push(`Aba "${origSheet.name}" ausente após a edição.`);
      continue;
    }

    const nextFormulasByAddr = new Map(
      nextSheet.formulas.map((f) => [f.address, f.formula])
    );
    for (const origFormula of origSheet.formulas) {
      const nextF = nextFormulasByAddr.get(origFormula.address);
      if (!nextF) {
        lostFormulas.push({
          sheetName: origSheet.name,
          address: origFormula.address,
          formula: origFormula.formula,
        });
      }
    }

    const nextCellByAddr = new Map(nextSheet.cells.map((c) => [c.address, c]));
    for (const origCell of origSheet.cells) {
      if (origCell.formula) continue;
      if (
        origCell.dataType === 'currency' ||
        origCell.dataType === 'number' ||
        origCell.dataType === 'percentage' ||
        origCell.dataType === 'quantity'
      ) {
        const nextCell = nextCellByAddr.get(origCell.address);
        if (
          !nextCell ||
          nextCell.numericValue === undefined ||
          Math.abs((origCell.numericValue ?? 0) - nextCell.numericValue) > 0.0001
        ) {
          modifiedFinancialCells.push({
            sheetName: origSheet.name,
            address: origCell.address,
            before: origCell.displayValue,
            after: nextCell?.displayValue || '(vazio)',
          });
        }
      } else if (origCell.dataType === 'date' && origCell.dateIso) {
        const nextCell = nextCellByAddr.get(origCell.address);
        if (!nextCell || nextCell.dateIso !== origCell.dateIso) {
          modifiedFinancialCells.push({
            sheetName: origSheet.name,
            address: origCell.address,
            before: origCell.dateIso,
            after: nextCell?.dateIso || nextCell?.displayValue || '(vazio)',
          });
        }
      }
    }
  }

  if (lostFormulas.length > 0) {
    errors.push(`${lostFormulas.length} fórmula(s) original(is) foi(ram) perdida(s) na exportação.`);
  }
  if (modifiedFinancialCells.length > 0) {
    errors.push(
      `${modifiedFinancialCells.length} célula(s) de valor/data sofreu(ram) alteração inesperada.`
    );
  }

  return {
    valid: errors.length === 0,
    checkedAtIso: new Date().toISOString(),
    sheetCountMatch,
    preservedSheetNames: nextNames,
    originalFormulaCount: originalSession.totalFormulasCount,
    editedFormulaCount: reopened.totalFormulasCount,
    lostFormulas,
    modifiedFinancialCells,
    errors,
  };
}

/**
 * Regra 7: Executa SOMENTE as propostas explicitamente autorizadas em uma CÓPIA do backup original,
 * nunca sobrescreve o arquivo original e revalida integridade antes de liberar o download.
 */
export async function executeAuthorizedVisualEdits(params: {
  session: ExcelWorkbookSession;
  proposals: ExcelVisualProposal[];
  userAuthorized: boolean;
}): Promise<ExcelEditedExportResult> {
  const { session, proposals, userAuthorized } = params;

  if (!userAuthorized) {
    throw new Error(
      'Edição bloqueada: é obrigatória a autorização explícita do usuário antes de alterar a formatação da planilha.'
    );
  }

  const approved = proposals.filter((p) => p.approved);
  if (approved.length === 0) {
    throw new Error('Selecione e autorize ao menos uma melhoria visual antes de gerar a cópia editada.');
  }

  // Always clone from immutable backup bytes — NEVER mutate original buffer
  const wb = await loadWorkbookInstance(session.backup.originalBytes);

  const commands = new Set<ExcelEditCommand>(approved.map((p) => p.command));
  applySafeFormattingCommands(wb, session, commands);

  const editedBytes = await writeWorkbookToBytes(wb);
  const baseName = session.fileName.replace(/\.(xlsx|xls)$/i, '');
  const outputFileName = `${baseName}_Organizada_Editada.xlsx`;

  const validation = await validateEditedWorkbookIntegrity(
    session,
    editedBytes,
    outputFileName
  );
  if (!validation.valid) {
    throw new Error(
      `Falha na validação pós-edição: ${validation.errors.join(' ')}`
    );
  }

  return {
    ok: true,
    outputFileName,
    backupFileName: session.backup.backupFileName,
    appliedCommands: Array.from(commands),
    appliedProposalsCount: approved.length,
    editedBytes,
    validation,
  };
}
