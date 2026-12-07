import type {
  ExcelAuditReport,
  ExcelInterpretedRecord,
  ExcelNaturalQueryAnswer,
  ExcelSheetSnapshot,
  ExcelWorkbookSession,
} from '../../types-sub/excelIntel';
import { runDuplicateAudit } from './ExcelAuditService';

function normalizeQ(text: string): string {
  return (text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function formatBrl(value: number): string {
  return `R$ ${value.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function isSummaryRow(rec: ExcelInterpretedRecord): boolean {
  const txt = normalizeQ(
    `${rec.description || ''} ${rec.category || ''} ${Object.values(rec.fields).join(' ')}`
  );
  return /\b(total|subtotal|consolidado|saldo geral|soma)\b/.test(txt);
}

function isPendingStatus(status: string | undefined): boolean {
  const norm = normalizeQ(status || '');
  if (!norm) return false;
  return (
    norm.includes('pend') ||
    norm.includes('aberto') ||
    norm.includes('atras') ||
    norm.includes('vencid') ||
    norm.includes('nao pago') ||
    norm.includes('aguard')
  );
}

function resolveTargetMonthYm(
  records: ExcelInterpretedRecord[],
  question: string
): { ym: string; note: string } {
  const normQ = normalizeQ(question);
  const explicitYm = normQ.match(/\b(20\d{2})[\/\-](\d{1,2})\b/);
  if (explicitYm) {
    const ym = `${explicitYm[1]}-${String(Number(explicitYm[2])).padStart(2, '0')}`;
    return { ym, note: `Mês informado na pergunta (${ym})` };
  }

  const explicitMy = normQ.match(/\b(\d{1,2})[\/\-](20\d{2})\b/);
  if (explicitMy) {
    const ym = `${explicitMy[2]}-${String(Number(explicitMy[1])).padStart(2, '0')}`;
    return { ym, note: `Mês informado na pergunta (${ym})` };
  }

  const now = new Date();
  const currentYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const availableMonths = Array.from(
    new Set(records.map((r) => r.competenceYm).filter((m): m is string => Boolean(m)))
  ).sort();

  if (availableMonths.includes(currentYm)) {
    return { ym: currentYm, note: `Mês corrente (${currentYm})` };
  }

  if (availableMonths.length > 0) {
    const latest = availableMonths[availableMonths.length - 1];
    return {
      ym: latest,
      note: `Mês mais recente identificado na planilha (${latest}; nenhum lançamento encontrado em ${currentYm})`,
    };
  }

  return { ym: currentYm, note: `Mês corrente (${currentYm})` };
}

function resolveTargetYear(records: ExcelInterpretedRecord[], question: string): {
  year: string;
  note: string;
} {
  const normQ = normalizeQ(question);
  const explicitYear = normQ.match(/\b(20\d{2})\b/);
  if (explicitYear) {
    return { year: explicitYear[1], note: `Ano informado (${explicitYear[1]})` };
  }

  const years = Array.from(
    new Set(
      records
        .map((r) => r.dateIso?.slice(0, 4) || r.competenceYm?.slice(0, 4))
        .filter((y): y is string => Boolean(y))
    )
  ).sort();

  const currentYear = String(new Date().getFullYear());
  if (years.includes(currentYear)) {
    return { year: currentYear, note: `Ano corrente (${currentYear})` };
  }
  if (years.length > 0) {
    const latest = years[years.length - 1];
    return { year: latest, note: `Ano predominante na planilha (${latest})` };
  }
  return { year: currentYear, note: `Ano corrente (${currentYear})` };
}

function findSheetByPurpose(
  session: ExcelWorkbookSession,
  purpose: ExcelSheetSnapshot['purpose']
): ExcelSheetSnapshot | undefined {
  return session.sheets.find((s) => s.purpose === purpose);
}

export function answerExcelNaturalQuery(
  session: ExcelWorkbookSession,
  auditReport: ExcelAuditReport,
  question: string
): ExcelNaturalQueryAnswer {
  const normQ = normalizeQ(question);
  const receitasSheet = findSheetByPurpose(session, 'RECEITAS');
  const despesasSheet = findSheetByPurpose(session, 'DESPESAS');
  const faturasSheet = findSheetByPurpose(session, 'FATURAS_CARTAO');
  const boletosSheet = findSheetByPurpose(session, 'BOLETOS');
  const boletosSemDataSheet = findSheetByPurpose(session, 'BOLETOS_SEM_DATA');
  const boticarioSheet = findSheetByPurpose(session, 'RECEBIMENTOS_PARCEIRO');
  const clientesSheet = findSheetByPurpose(session, 'CLIENTES');
  const pendenciasSheet = findSheetByPurpose(session, 'PENDENCIAS');
  const resumoSheet = findSheetByPurpose(session, 'RESUMO_MENSAL');

  // 1. Boticário
  if (normQ.includes('boticario')) {
    const sourceSheets: string[] = [];
    const matched: ExcelInterpretedRecord[] = [];
    if (boticarioSheet) {
      sourceSheets.push(boticarioSheet.name);
      matched.push(...boticarioSheet.interpretedRecords.filter((r) => !isSummaryRow(r)));
    }
    if (receitasSheet) {
      const fromReceitas = receitasSheet.interpretedRecords.filter(
        (r) =>
          !isSummaryRow(r) &&
          normalizeQ(`${r.description || ''} ${r.category || ''} ${r.clientName || ''}`).includes('boticario')
      );
      if (fromReceitas.length > 0) {
        sourceSheets.push(receitasSheet.name);
        matched.push(...fromReceitas);
      }
    }
    const total = matched.reduce((acc, r) => acc + (r.amount || 0), 0);
    return {
      question,
      intent: 'BOTICARIO_RECEBIMENTOS',
      answer:
        matched.length > 0
          ? `Recebimentos do Boticário somam ${formatBrl(total)} em ${matched.length} registro(s) localizado(s) na(s) aba(s) ${sourceSheets.join(', ')}.`
          : 'Não foram encontrados recebimentos identificados como Boticário nas abas da planilha.',
      periodConsulted: 'Todo o período disponível na aba',
      sourceSheets: sourceSheets.length > 0 ? sourceSheets : ['Boticario_Recebimentos'],
      matchedRowsCount: matched.length,
      highlights: matched.slice(0, 8).map((r) => ({
        label: `${r.dateDisplay || r.competenceYm || 'Sem data'} · ${r.description || r.clientName || 'Recebimento Boticário'}`,
        value: formatBrl(r.amount || 0),
        sheetName: r.sheetName,
        rowNumber: r.rowNumber,
      })),
      usedAiEnhancement: false,
    };
  }

  // 2. Duplicados
  if (normQ.includes('duplic')) {
    const dups =
      auditReport.findings.filter((f) => f.command === 'IDENTIFICAR_DUPLICIDADES').length > 0
        ? auditReport.findings.filter((f) => f.command === 'IDENTIFICAR_DUPLICIDADES')
        : runDuplicateAudit(session);
    return {
      question,
      intent: 'LANCAMENTOS_DUPLICADOS',
      answer:
        dups.length > 0
          ? `Foram identificados ${dups.length} possível(is) lançamento(s) duplicado(s): ${dups
              .slice(0, 4)
              .map((d) => `${d.sheetName} (${d.cellOrRange})`)
              .join('; ')}.`
          : 'Nenhum lançamento duplicado foi identificado nas abas analisadas.',
      periodConsulted: 'Toda a pasta de trabalho',
      sourceSheets: Array.from(new Set(dups.map((d) => d.sheetName))),
      matchedRowsCount: dups.length,
      highlights: dups.slice(0, 8).map((d) => ({
        label: d.title,
        value: d.cellOrRange,
        sheetName: d.sheetName,
      })),
      usedAiEnhancement: false,
    };
  }

  // 3. O que precisa ser corrigido
  if (
    normQ.includes('corrig') ||
    normQ.includes('erro') ||
    normQ.includes('problema') ||
    normQ.includes('inconsisten')
  ) {
    const actionables = auditReport.findings.filter((f) => f.severity !== 'SUGESTAO_MELHORIA');
    return {
      question,
      intent: 'O_QUE_CORRIGIR',
      answer:
        actionables.length > 0
          ? `A auditoria encontrou ${auditReport.summary.confirmedErrors} erro(s) confirmado(s), ${auditReport.summary.possibleInconsistencies} possível(is) inconsistência(s) e ${auditReport.summary.missingInformation} informação(ões) ausente(s) que exigem revisão manual.`
          : 'Nenhum erro estrutural, fórmula quebrada ou inconsistência crítica foi detectada.',
      periodConsulted: 'Auditoria completa da planilha',
      sourceSheets: Array.from(new Set(actionables.map((a) => a.sheetName))),
      matchedRowsCount: actionables.length,
      highlights: actionables.slice(0, 10).map((f) => ({
        label: `[${f.severity}] ${f.title}`,
        value: `${f.sheetName} · ${f.cellOrRange}`,
        sheetName: f.sheetName,
      })),
      usedAiEnhancement: false,
    };
  }

  // 4. Boletos sem data de vencimento
  if (normQ.includes('boleto') && (normQ.includes('sem data') || normQ.includes('vencimento'))) {
    const items: ExcelInterpretedRecord[] = [];
    const sheetsUsed: string[] = [];
    if (boletosSemDataSheet) {
      sheetsUsed.push(boletosSemDataSheet.name);
      items.push(...boletosSemDataSheet.interpretedRecords.filter((r) => !isSummaryRow(r)));
    }
    if (boletosSheet) {
      const missingInBoletos = boletosSheet.interpretedRecords.filter(
        (r) => !isSummaryRow(r) && !r.dateIso
      );
      if (missingInBoletos.length > 0) {
        sheetsUsed.push(boletosSheet.name);
        items.push(...missingInBoletos);
      }
    }
    const totalVal = items.reduce((acc, r) => acc + (r.amount || 0), 0);
    return {
      question,
      intent: 'BOLETOS_SEM_DATA',
      answer:
        items.length > 0
          ? `Foram identificados ${items.length} boleto(s) sem data de vencimento válida (soma: ${formatBrl(totalVal)}), distribuídos em ${sheetsUsed.join(', ')}.`
          : 'Não há boletos sem data de vencimento na planilha.',
      periodConsulted: 'Registros atuais de boletos',
      sourceSheets: sheetsUsed.length > 0 ? sheetsUsed : ['Boletos_Sem_Data'],
      matchedRowsCount: items.length,
      highlights: items.slice(0, 10).map((r) => ({
        label: r.description || r.clientName || `Linha ${r.rowNumber}`,
        value: r.amount !== undefined ? formatBrl(r.amount) : 'Sem valor',
        sheetName: r.sheetName,
        rowNumber: r.rowNumber,
      })),
      usedAiEnhancement: false,
    };
  }

  // 5. Clientes pendentes
  if (normQ.includes('cliente') && (normQ.includes('pendent') || normQ.includes('aberto') || normQ.includes('dev'))) {
    const pendingRows: ExcelInterpretedRecord[] = [];
    const sheetsUsed = new Set<string>();
    for (const s of [clientesSheet, pendenciasSheet, boletosSheet, receitasSheet]) {
      if (!s) continue;
      for (const r of s.interpretedRecords) {
        if (isSummaryRow(r)) continue;
        const hasClient = Boolean(r.clientName || s.purpose === 'CLIENTES');
        if (hasClient && (isPendingStatus(r.paymentStatus) || s.purpose === 'PENDENCIAS')) {
          pendingRows.push(r);
          sheetsUsed.add(s.name);
        }
      }
    }
    const totalPending = pendingRows.reduce((acc, r) => acc + (r.amount || 0), 0);
    return {
      question,
      intent: 'CLIENTES_PENDENTES',
      answer:
        pendingRows.length > 0
          ? `Foram encontrados ${pendingRows.length} registro(s) pendente(s) envolvendo clientes (total pendente apurado: ${formatBrl(totalPending)}).`
          : 'Nenhum cliente com pagamento pendente foi localizado nas abas Clientes/Pendências.',
      periodConsulted: 'Situação atual nas abas cadastrais e de pendências',
      sourceSheets: Array.from(sheetsUsed),
      matchedRowsCount: pendingRows.length,
      highlights: pendingRows.slice(0, 10).map((r) => ({
        label: `${r.clientName || r.description || `Linha ${r.rowNumber}`} (${r.paymentStatus || 'Pendente'})`,
        value: r.amount !== undefined ? formatBrl(r.amount) : 'Sem valor',
        sheetName: r.sheetName,
        rowNumber: r.rowNumber,
      })),
      usedAiEnhancement: false,
    };
  }

  // 6. Faturas de cartão pendentes
  if (normQ.includes('fatura') || normQ.includes('cartao')) {
    const rows = (faturasSheet?.interpretedRecords || []).filter(
      (r) => !isSummaryRow(r) && (!normQ.includes('pendent') || isPendingStatus(r.paymentStatus))
    );
    const total = rows.reduce((acc, r) => acc + (r.amount || 0), 0);
    return {
      question,
      intent: 'FATURAS_CARTAO_PENDENTES',
      answer:
        rows.length > 0
          ? `Foram localizadas ${rows.length} fatura(s) de cartão ${
              normQ.includes('pendent') ? 'pendente(s) ' : ''
            }somando ${formatBrl(total)} na aba ${faturasSheet?.name || 'Faturas_Cartao'}.`
          : 'Nenhuma fatura de cartão pendente foi encontrada na aba Faturas_Cartao.',
      periodConsulted: 'Registros da aba Faturas_Cartao',
      sourceSheets: faturasSheet ? [faturasSheet.name] : ['Faturas_Cartao'],
      matchedRowsCount: rows.length,
      highlights: rows.slice(0, 10).map((r) => ({
        label: `${r.description || 'Cartão'} · Venc. ${r.dateDisplay || 'n/d'} (${r.paymentStatus || 'n/d'})`,
        value: formatBrl(r.amount || 0),
        sheetName: r.sheetName,
        rowNumber: r.rowNumber,
      })),
      usedAiEnhancement: false,
    };
  }

  // 7. Receitas por mês
  if (normQ.includes('receita') && (normQ.includes('por mes') || normQ.includes('mensal') || normQ.includes('cada mes'))) {
    const byMonth = new Map<string, number>();
    const rows = (receitasSheet?.interpretedRecords || []).filter((r) => !isSummaryRow(r) && r.amount !== undefined);
    rows.forEach((r) => {
      const key = r.competenceYm || 'Sem mês';
      byMonth.set(key, (byMonth.get(key) || 0) + (r.amount || 0));
    });
    const sorted = Array.from(byMonth.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    const grandTotal = sorted.reduce((acc, [, v]) => acc + v, 0);
    return {
      question,
      intent: 'RECEITAS_POR_MES',
      answer:
        sorted.length > 0
          ? `Receitas agrupadas por mês em "${receitasSheet?.name || 'Receitas'}": ${sorted
              .map(([m, v]) => `${m}: ${formatBrl(v)}`)
              .join(' | ')} (Total: ${formatBrl(grandTotal)}).`
          : 'Não há receitas com valores numéricos disponíveis para agrupamento mensal.',
      periodConsulted: sorted.map(([m]) => m).join(', ') || 'Não identificado',
      sourceSheets: receitasSheet ? [receitasSheet.name] : resumoSheet ? [resumoSheet.name] : [],
      matchedRowsCount: rows.length,
      highlights: sorted.map(([m, v]) => ({
        label: `Competência ${m}`,
        value: formatBrl(v),
        sheetName: receitasSheet?.name || 'Receitas',
      })),
      usedAiEnhancement: false,
    };
  }

  // 8. Despesas por categoria
  if (normQ.includes('despesa') && normQ.includes('categoria')) {
    const byCat = new Map<string, number>();
    const rows = (despesasSheet?.interpretedRecords || []).filter((r) => !isSummaryRow(r) && r.amount !== undefined);
    rows.forEach((r) => {
      const key = r.category || 'Sem categoria';
      byCat.set(key, (byCat.get(key) || 0) + Math.abs(r.amount || 0));
    });
    const sorted = Array.from(byCat.entries()).sort((a, b) => b[1] - a[1]);
    const grandTotal = sorted.reduce((acc, [, v]) => acc + v, 0);
    return {
      question,
      intent: 'DESPESAS_POR_CATEGORIA',
      answer:
        sorted.length > 0
          ? `Despesas por categoria em "${despesasSheet?.name || 'Despesas'}" (Total: ${formatBrl(
              grandTotal
            )}): ${sorted.slice(0, 6).map(([c, v]) => `${c}: ${formatBrl(v)}`).join(' · ')}.`
          : 'Não há despesas categorizadas disponíveis para agrupamento.',
      periodConsulted: 'Todo o período da aba Despesas',
      sourceSheets: despesasSheet ? [despesasSheet.name] : [],
      matchedRowsCount: rows.length,
      highlights: sorted.map(([cat, total]) => ({
        label: cat,
        value: formatBrl(total),
        sheetName: despesasSheet?.name || 'Despesas',
      })),
      usedAiEnhancement: false,
    };
  }

  // 9. Receitas neste mês ("Quanto recebi neste mês?")
  if (
    (normQ.includes('receb') || normQ.includes('receita') || normQ.includes('entrad')) &&
    (normQ.includes('mes') || /\b20\d{2}\b/.test(normQ))
  ) {
    const allIncomeRows = [
      ...(receitasSheet?.interpretedRecords || []),
      ...(boticarioSheet?.interpretedRecords || []),
    ].filter((r) => !isSummaryRow(r) && r.amount !== undefined);

    const { ym, note } = resolveTargetMonthYm(allIncomeRows, question);
    const monthRows = allIncomeRows.filter((r) => r.competenceYm === ym);
    const total = monthRows.reduce((acc, r) => acc + (r.amount || 0), 0);
    const sources = Array.from(new Set(monthRows.map((r) => r.sheetName)));
    return {
      question,
      intent: 'RECEITAS_MES',
      answer:
        monthRows.length > 0
          ? `Para ${note}, as receitas somam ${formatBrl(total)} em ${monthRows.length} lançamento(s) (${sources.join(' + ')}).`
          : `Não foram encontrados recebimentos registrados para ${note}.`,
      periodConsulted: note,
      sourceSheets: sources.length > 0 ? sources : receitasSheet ? [receitasSheet.name] : [],
      matchedRowsCount: monthRows.length,
      highlights: monthRows.slice(0, 10).map((r) => ({
        label: `${r.dateDisplay || r.competenceYm || ''} · ${r.description || r.clientName || 'Receita'}`,
        value: formatBrl(r.amount || 0),
        sheetName: r.sheetName,
        rowNumber: r.rowNumber,
      })),
      usedAiEnhancement: false,
    };
  }

  // 10. Despesas neste ano ("Quanto gastei neste ano?")
  if (normQ.includes('gast') || normQ.includes('despes') || normQ.includes('ano')) {
    const allExpenseRows = (despesasSheet?.interpretedRecords || []).filter(
      (r) => !isSummaryRow(r) && r.amount !== undefined
    );
    const { year, note } = resolveTargetYear(allExpenseRows, question);
    const yearRows = allExpenseRows.filter(
      (r) => (r.dateIso?.startsWith(year) || r.competenceYm?.startsWith(year) || !r.dateIso)
    );
    const totalExpenses = yearRows.reduce((acc, r) => acc + Math.abs(r.amount || 0), 0);

    const cardRows = (faturasSheet?.interpretedRecords || []).filter(
      (r) => !isSummaryRow(r) && r.amount !== undefined && (!r.dateIso || r.dateIso.startsWith(year))
    );
    const cardTotal = cardRows.reduce((acc, r) => acc + Math.abs(r.amount || 0), 0);

    const sources = [despesasSheet?.name, cardRows.length > 0 ? faturasSheet?.name : undefined].filter(
      (x): x is string => Boolean(x)
    );
    return {
      question,
      intent: 'DESPESAS_ANO',
      answer:
        `No recorte ${note}, a aba ${despesasSheet?.name || 'Despesas'} registra ${formatBrl(
          totalExpenses
        )} em ${yearRows.length} lançamento(s)${
          cardTotal > 0
            ? `, além de ${formatBrl(cardTotal)} listado(s) em ${faturasSheet?.name || 'Faturas_Cartao'}.`
            : '.'
        }`,
      periodConsulted: note,
      sourceSheets: sources,
      matchedRowsCount: yearRows.length + cardRows.length,
      highlights: [
        {
          label: `Total em ${despesasSheet?.name || 'Despesas'} (${year})`,
          value: formatBrl(totalExpenses),
          sheetName: despesasSheet?.name || 'Despesas',
        },
        ...(cardTotal > 0
          ? [
              {
                label: `Total em ${faturasSheet?.name || 'Faturas_Cartao'} (${year})`,
                value: formatBrl(cardTotal),
                sheetName: faturasSheet?.name || 'Faturas_Cartao',
              },
            ]
          : []),
      ],
      usedAiEnhancement: false,
    };
  }

  // Fallback contextual search across all interpreted records
  const tokens = normQ.split(' ').filter((w) => w.length >= 3);
  const hits: ExcelInterpretedRecord[] = [];
  for (const s of session.sheets) {
    for (const r of s.interpretedRecords) {
      const hay = normalizeQ(
        `${s.name} ${r.description || ''} ${r.category || ''} ${r.clientName || ''} ${r.paymentStatus || ''}`
      );
      if (tokens.some((t) => hay.includes(t))) {
        hits.push(r);
      }
    }
  }

  if (hits.length > 0) {
    const sum = hits.reduce((acc, r) => acc + (r.amount || 0), 0);
    const sheets = Array.from(new Set(hits.map((h) => h.sheetName)));
    return {
      question,
      intent: 'BUSCA_CONTEXTUAL',
      answer: `Encontrados ${hits.length} registro(s) relacionados à sua consulta nas abas ${sheets.join(
        ', '
      )} (soma dos valores encontrados: ${formatBrl(sum)}).`,
      periodConsulted: 'Toda a pasta de trabalho',
      sourceSheets: sheets,
      matchedRowsCount: hits.length,
      highlights: hits.slice(0, 8).map((r) => ({
        label: `${r.sheetName} · ${r.description || r.clientName || r.category || `Linha ${r.rowNumber}`}`,
        value:
          r.amount !== undefined
            ? formatBrl(r.amount)
            : r.paymentStatus || r.dateDisplay || '-',
        sheetName: r.sheetName,
        rowNumber: r.rowNumber,
      })),
      usedAiEnhancement: false,
    };
  }

  return {
    question,
    intent: 'RESUMO_GERAL',
    answer: `A planilha "${session.fileName}" possui ${session.sheets.length} aba(s), ${session.totalRecordsCount} registro(s) interpretado(s) e ${session.totalFormulasCount} fórmula(s). Faça uma pergunta específica sobre receitas, despesas, clientes, boletos, faturas ou auditoria.`,
    periodConsulted: 'Estrutura geral do arquivo',
    sourceSheets: session.sheets.map((s) => s.name),
    matchedRowsCount: session.totalRecordsCount,
    highlights: [],
    usedAiEnhancement: false,
  };
}

export function buildCompactWorkbookContextForAi(
  session: ExcelWorkbookSession,
  auditReport: ExcelAuditReport
): Record<string, unknown> {
  const receitas = findSheetByPurpose(session, 'RECEITAS');
  const despesas = findSheetByPurpose(session, 'DESPESAS');
  const sumAmount = (s?: ExcelSheetSnapshot) =>
    (s?.interpretedRecords || [])
      .filter((r) => !isSummaryRow(r) && r.amount !== undefined)
      .reduce((acc, r) => acc + (r.amount || 0), 0);

  return {
    fileName: session.fileName,
    sheetCount: session.sheets.length,
    recognizedKnownSheets: session.recognizedKnownSheets,
    totalRecordsCount: session.totalRecordsCount,
    totalFormulasCount: session.totalFormulasCount,
    sheetsOverview: session.sheets.map((s) => ({
      name: s.name,
      purpose: s.purpose,
      headers: s.headers.slice(0, 12),
      dataRowCount: s.dataRowCount,
      formulasCount: s.formulas.length,
    })),
    receitasTotalDetected: Number(sumAmount(receitas).toFixed(2)),
    despesasTotalDetected: Number(sumAmount(despesas).toFixed(2)),
    auditSummary: auditReport.summary,
    topFindings: auditReport.findings.slice(0, 12).map((f) => ({
      severity: f.severity,
      sheetName: f.sheetName,
      cellOrRange: f.cellOrRange,
      title: f.title,
    })),
  };
}

export async function askExcelAssistantWithOptionalAi(
  session: ExcelWorkbookSession,
  auditReport: ExcelAuditReport,
  question: string
): Promise<ExcelNaturalQueryAnswer> {
  const deterministic = answerExcelNaturalQuery(session, auditReport, question);

  if (typeof fetch !== 'function') {
    return deterministic;
  }

  try {
    const resp = await fetch('/api/ai/excel-query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question,
        deterministicAnswer: deterministic.answer,
        periodConsulted: deterministic.periodConsulted,
        sourceSheets: deterministic.sourceSheets,
        highlights: deterministic.highlights.slice(0, 10),
        workbookContext: buildCompactWorkbookContextForAi(session, auditReport),
      }),
    });
    if (!resp.ok) {
      return deterministic;
    }
    const data = (await resp.json()) as { reply?: string };
    if (data.reply && data.reply.trim()) {
      return {
        ...deterministic,
        answer: data.reply.trim(),
        usedAiEnhancement: true,
      };
    }
  } catch {
    // Graceful fallback to strictly grounded deterministic answer
  }
  return deterministic;
}
