import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import type { CardInvoice, CreditCard, Transaction } from '../../types';
import {
  cleanEstablishmentName,
  computeAuditedCardMetrics,
  extractInvoiceHeaderMetadata,
  mapAuditedInvoiceToCardRows,
  sanitizeAuditedInvoiceResult,
  auditCardCsvContent,
} from '../../domain/cards/CardInvoiceAuditorService';
import { calculateCardAnalytics } from '../../domain/cards/CardAnalyticsService';
import { deriveCardWithDynamicInvoice, upsertCardInvoiceRecord } from '../../domain/cards/CardInvoiceService';
import { isCardBillPaymentText } from '../../domain/accounts/BalanceCalculator';
import { computeCardImportHash } from '../../domain/cards/cardImportHash';
import {
  buildCardTransactionsFromMappedRows,
  computeBillingCycleDates,
  mapSpreadsheetRowsForCard,
} from '../../domain/cards/CardLedgerService';
import {
  autoDetectSpreadsheetColumns,
  parseSpreadsheetBuffer,
} from '../../domain/imports/SpreadsheetImportService';
import {
  importCardStatement,
  parseBrazilianCardInvoicePdfText,
} from '../../services/statementImporter';
import { cents } from '../../domain/money/money';

const recargaCard: CreditCard = {
  id: 'card-recarga-8623',
  entityId: 'CPF',
  institutionName: 'RecargaPay',
  cardName: 'Cartão RecargaPay',
  last4: '8623',
  limit: 3132.52,
  closingDay: 24,
  dueDay: 1,
  currentInvoiceAmount: 0,
  status: 'OPEN',
};

describe('Caso Real — Fatura RecargaPay 8623 (Validação Completa Etapas 1-4)', () => {
  it('1. reconhece variações de pagamento de fatura ("Pagamento Da Fatura", de/da/do, pgto, crédito de pagamento)', () => {
    expect(isCardBillPaymentText('Pagamento Da Fatura')).toBe(true);
    expect(isCardBillPaymentText('PAGAMENTO DA FATURA')).toBe(true);
    expect(isCardBillPaymentText('pagamento de fatura')).toBe(true);
    expect(isCardBillPaymentText('pagamento do cartão')).toBe(false);
    expect(isCardBillPaymentText('pgto fatura')).toBe(true);
    expect(isCardBillPaymentText('Pagamento recebido')).toBe(true);
    expect(isCardBillPaymentText('Pagamento efetuado')).toBe(true);
    expect(isCardBillPaymentText('Crédito de pagamento recebido')).toBe(true);
    expect(isCardBillPaymentText('Estorno Loja Americanas')).toBe(false);
    expect(isCardBillPaymentText('Supermercado Dia')).toBe(false);
  });

  it('2. ignora "+ R$ 2.055,07 Pagamento Da Fatura" na leitura de PDF e CSV sem afetar fatura, à vista ou estornos', () => {
    const pdfText = [
      'RecargaPay Cartão Final 8623',
      'Período: 24/10/2026 a 24/11/2026',
      'Vencimento: 01/12/2026',
      'Próximo fechamento: 25/12/2026',
      'Total da fatura: R$ 1.713,04',
      '03/11/2026 Pagamento Da Fatura + R$ 2.055,07',
      '05/11/2026 SUPERMERCADO MODELO R$ 971,58',
      '10/11/2026 LOJA ELETRONICA 02/05 R$ 741,46',
    ].join('\n');

    const parsedPdf = parseBrazilianCardInvoicePdfText(pdfText, 'recarga_8623.pdf');
    expect(parsedPdf.ignoredAccountingLinesCount).toBe(1);
    expect(parsedPdf.items).toHaveLength(2);
    expect(
      parsedPdf.items.some((i) => i.description.toLowerCase().includes('pagamento'))
    ).toBe(false);

    const csv = [
      'Data;Estabelecimento;Valor',
      '03/11/2026;Pagamento Da Fatura;-2055,07',
      '05/11/2026;Supermercado Compra 1;971,58',
      '10/11/2026;Loja Parcelada 02/05;741,46',
    ].join('\n');

    const audited = sanitizeAuditedInvoiceResult(auditCardCsvContent(csv, 'recarga_pay.csv'));
    expect(audited.transacoes).toHaveLength(2);
    const kpis = computeAuditedCardMetrics(audited);
    expect(kpis.estornosCents).toBe(0);
    expect(kpis.comprasAVistaCents).toBe(97158);
    expect(kpis.comprasParceladasAtualCents).toBe(74146);
    expect(kpis.faturaAtualCents).toBe(171304);
  });

  it('3. soma exatamente 36 lançamentos da fatura RecargaPay em R$ 1.713,04 (R$ 971,58 à vista + R$ 741,46 em 11 parcelados)', () => {
    const csvLines: string[] = ['Data;Estabelecimento;Valor'];
    // 25 à vista = 24 * 30,00 (720,00) + 1 * 251,58 = 971,58
    for (let i = 1; i <= 24; i += 1) {
      const day = String(((i - 1) % 20) + 1).padStart(2, '0');
      csvLines.push(`${day}/11/2026;Compra Avista ${i};30,00`);
    }
    csvLines.push('21/11/2026;Supermercado Principal;251,58');

    // 11 parceladas = 10 * 65,00 (650,00) + 1 * 91,46 = 741,46
    for (let i = 1; i <= 10; i += 1) {
      const day = String(((i - 1) % 15) + 2).padStart(2, '0');
      csvLines.push(`${day}/11/2026;Loja Parcelada ${i} 02/06;65,00`);
    }
    csvLines.push('18/11/2026;Eletro Magazine 03/05;91,46');
    csvLines.push('03/11/2026;Pagamento Da Fatura;-2055,07');

    const audited = sanitizeAuditedInvoiceResult(
      auditCardCsvContent(csvLines.join('\n'), 'fatura_36.csv')
    );
    expect(audited.transacoes).toHaveLength(36);

    const kpis = computeAuditedCardMetrics(audited);
    expect(kpis.comprasAVistaCents).toBe(97158);
    expect(kpis.comprasParceladasAtualCents).toBe(74146);
    expect(kpis.comprasParceladasCount).toBe(11);
    expect(kpis.faturaAtualCents).toBe(171304);
  });

  it('4. preserva duas parcelas distintas (2/4 e 3/4) no mesmo dia e sinaliza possível duplicata à vista sem bloquear importação', async () => {
    const csv = [
      'Data;Descrição;Valor',
      '10/11/2026;LOJA TESTE 2/4;120,00',
      '10/11/2026;LOJA TESTE 3/4;120,00',
      '12/11/2026;CAFETERIA EXPRESS;18,50',
      '12/11/2026;CAFETERIA EXPRESS;18,50',
    ].join('\n');

    const buffer = new TextEncoder().encode(csv).buffer;
    const preview = await importCardStatement({
      fileName: 'duplicidade_revisao.csv',
      mimeType: 'text/csv',
      buffer,
      card: recargaCard,
      existingTransactions: [],
      classificationRules: [],
      allowAiFallback: false,
    });

    expect(preview.rows).toHaveLength(4);
    // Parcelas 2/4 e 3/4 distintas na mesma data NÃO podem ser colapsadas nem marcadas como duplicata
    expect(preview.rows[0].alreadyImported).toBe(false);
    expect(preview.rows[1].alreadyImported).toBe(false);
    expect(preview.rows[0].import_hash).not.toBe(preview.rows[1].import_hash);

    // Duas compras idênticas à vista no mesmo dia: 1ª normal, 2ª warning non-blocking (selected: true)
    expect(preview.rows[2].isPossibleDuplicate).toBeFalsy();
    expect(preview.rows[3].isPossibleDuplicate).toBe(true);
    expect(preview.rows[3].alreadyImported).toBe(false);
    expect(preview.rows[3].selected).toBe(true);

    // Also verify Auditor mapper keeps non-blocking warning
    const auditedRows = mapAuditedInvoiceToCardRows({
      audited: sanitizeAuditedInvoiceResult(auditCardCsvContent(csv, 'dup.csv')),
      targetCard: recargaCard,
      existingTransactions: [],
    });
    expect(auditedRows[0].isPossibleDuplicate).toBe(false);
    expect(auditedRows[1].isPossibleDuplicate).toBe(false);
    expect(auditedRows[3].isPossibleDuplicate).toBe(true);
    expect(auditedRows[3].selected).toBe(true);
  });

  it('5. mapeia planilha com colunas Parcela, Tipo e Situação ("Prevista" -> PLANNED) separando 8 futuras (R$ 580,35) da fatura atual (R$ 1.713,04)', () => {
    const grid: string[][] = [
      ['Data da Compra', 'Descrição', 'Tipo', 'Parcela', 'Categoria', 'Valor (R$)', 'Situação'],
      ['03/11/2026', 'Pagamento Da Fatura', 'Pagamento fatura', '—', 'Cartão', '2055,07', 'CONFIRMED'],
      ['05/11/2026', 'Supermercado Dia', 'Compra à vista', '—', 'Alimentação', '971,58', 'Confirmada'],
      ['10/11/2026', 'Loja Eletrônica', 'Parcelada', '02/05', 'Compras', '741,46', 'Confirmada'],
    ];
    // 8 future installments in next cycle (10/12/2026 -> 2026-12): 7 * 70,00 + 90,35 = 580,35
    for (let i = 1; i <= 7; i += 1) {
      grid.push([
        `0${i}/12/2026`,
        `Parcela Futura ${i}`,
        'Parcelada',
        '03/05',
        'Compras',
        '70,00',
        'Prevista',
      ]);
    }
    grid.push(['08/12/2026', 'Parcela Futura 8', 'Parcelada', '04/05', 'Compras', '90,35', 'Prevista']);

    const ws = XLSX.utils.aoa_to_sheet(grid);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Planilha Cartão');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const parsed = parseSpreadsheetBuffer(buf, 'recargapay_planilha.xlsx');
    const mapping = autoDetectSpreadsheetColumns(parsed.sheets[0].rows);
    expect(mapping.installmentCol).toBe(3);
    expect(mapping.statusCol).toBe(6);

    const mapped = mapSpreadsheetRowsForCard({
      rows: parsed.sheets[0].rows,
      mapping,
      targetCard: recargaCard,
      existingTransactions: [],
    });

    const built = buildCardTransactionsFromMappedRows({
      rows: mapped,
      targetCard: recargaCard,
      importBatchId: 'batch-recarga-sheet',
    }).map((item, idx) => ({ ...item, id: `tx-sheet-${idx}` }) as Transaction);

    const plannedFuture = built.filter((t) => t.status === 'PLANNED');
    expect(plannedFuture).toHaveLength(8);
    expect(plannedFuture.every((t) => t.billingCycleYm === '2026-12')).toBe(true);

    const invoice: CardInvoice = {
      id: 'inv-recarga-2026-11',
      cardId: recargaCard.id,
      cycleYm: '2026-11',
      periodStart: '2026-10-24',
      closingDate: '2026-11-24',
      dueDate: '2026-12-01',
      nextClosingDate: '2026-12-25',
      totalAmount: 1713.04,
      totalAmountCents: cents(171304),
      creditLimit: 3132.52,
      usedLimit: 2543.08,
      paidAmount: 0,
      paidAmountCents: cents(0),
      status: 'OPEN',
    };

    const analytics = calculateCardAnalytics(
      recargaCard,
      built,
      {},
      [invoice],
      '2026-12-01'
    );
    expect(analytics.currentBillAmount).toBe(1713.04);
    expect(analytics.cashPurchasesTotal).toBe(971.58);
    expect(analytics.installmentPurchasesTotal).toBe(741.46);
    expect(analytics.nextBillEstimate).toBe(580.35);
  });

  it('6. fechamento inclusivo (24/11 -> 2026-11, 25/11 -> 2026-12) e previsão em 01/12/2026 aponta para 2026-12 (não Jan/27)', () => {
    const cyc24 = computeBillingCycleDates('2026-11-24', recargaCard.closingDay, recargaCard.dueDay);
    const cyc25 = computeBillingCycleDates('2026-11-25', recargaCard.closingDay, recargaCard.dueDay);

    expect(cyc24.cycleYm).toBe('2026-11');
    expect(cyc24.closingDate).toBe('2026-11-24');
    expect(cyc24.dueDate).toBe('2026-12-01');

    expect(cyc25.cycleYm).toBe('2026-12');
    expect(cyc25.closingDate).toBe('2026-12-24');
    expect(cyc25.dueDate).toBe('2027-01-01');

    // On referenceDate = 2026-12-01 (due date of 2026-11 open invoice), nextBillEstimate must target 2026-12!
    const txs: Transaction[] = [
      {
        id: 'tx-open-1',
        entityId: 'CPF',
        accountId: recargaCard.id,
        creditCardId: recargaCard.id,
        date: '2026-11-20',
        billingCycleYm: '2026-11',
        cardEntryKind: 'PURCHASE',
        description: 'Compra Ciclo Nov',
        category: 'Compras',
        account: 'RecargaPay',
        amount: 1713.04,
        amountCents: cents(171304),
        direction: 'EXPENSE',
        status: 'CONFIRMED',
        origin: 'IMPORT',
      },
      {
        id: 'tx-next-dec',
        entityId: 'CPF',
        accountId: recargaCard.id,
        creditCardId: recargaCard.id,
        date: '2026-12-10',
        billingCycleYm: '2026-12',
        cardEntryKind: 'INSTALLMENT',
        installmentCurrent: 3,
        installmentTotal: 5,
        description: 'Parcela Dezembro (3/5)',
        category: 'Compras',
        account: 'RecargaPay',
        amount: 580.35,
        amountCents: cents(58035),
        direction: 'EXPENSE',
        status: 'PLANNED',
        origin: 'IMPORT',
      },
    ];

    const openInvoice: CardInvoice = {
      id: 'inv-2026-11',
      cardId: recargaCard.id,
      cycleYm: '2026-11',
      closingDate: '2026-11-24',
      dueDate: '2026-12-01',
      nextClosingDate: '2026-12-25',
      totalAmount: 1713.04,
      totalAmountCents: cents(171304),
      paidAmount: 0,
      paidAmountCents: cents(0),
      status: 'OPEN',
    };

    const analytics = calculateCardAnalytics(
      recargaCard,
      txs,
      {},
      [openInvoice],
      '2026-12-01'
    );
    expect(analytics.openCycleYm).toBe('2026-11');
    expect(analytics.nextBillEstimate).toBe(580.35);
  });

  it('7. respeita CardInvoice de limite (R$ 3.132,52 / utilizado R$ 2.543,08 = 81,2%) e agrupa monthlySeries por billingCycleYm sem meses fantasma', () => {
    const invoice = upsertCardInvoiceRecord([], {
      cardId: recargaCard.id,
      cycleYm: '2026-11',
      periodStart: '2026-10-24',
      closingDate: '2026-11-24',
      dueDate: '2026-12-01',
      nextClosingDate: '2026-12-25',
      totalAmount: 1713.04,
      totalAmountCents: cents(171304),
      creditLimit: 3132.52,
      usedLimit: 2543.08,
      paidAmount: 0,
      paidAmountCents: cents(0),
      status: 'OPEN',
    });

    // Old purchaseDate (Dec/25, Aug/26, Sep/26) for ongoing installments billed in 2026-11 must NOT create ghost months!
    const txs: Transaction[] = [
      {
        id: 'tx-inst-old-purchase',
        entityId: 'CPF',
        accountId: recargaCard.id,
        creditCardId: recargaCard.id,
        date: '2025-12-10',
        purchaseDate: '2025-12-10',
        postingDate: '2026-11-10',
        billingCycleYm: '2026-11',
        cardEntryKind: 'INSTALLMENT',
        installmentCurrent: 11,
        installmentTotal: 12,
        description: 'Compra Dez/25 (11/12)',
        category: 'Compras',
        account: 'RecargaPay',
        amount: 741.46,
        amountCents: cents(74146),
        direction: 'EXPENSE',
        status: 'CONFIRMED',
        origin: 'IMPORT',
      },
      {
        id: 'tx-cash-aug',
        entityId: 'CPF',
        accountId: recargaCard.id,
        creditCardId: recargaCard.id,
        date: '2026-08-15',
        purchaseDate: '2026-08-15',
        postingDate: '2026-11-12',
        billingCycleYm: '2026-11',
        cardEntryKind: 'PURCHASE',
        description: 'Compra Lançada Ciclo Nov',
        category: 'Alimentação',
        account: 'RecargaPay',
        amount: 971.58,
        amountCents: cents(97158),
        direction: 'EXPENSE',
        status: 'CONFIRMED',
        origin: 'IMPORT',
      },
      {
        id: 'tx-future-dec',
        entityId: 'CPF',
        accountId: recargaCard.id,
        creditCardId: recargaCard.id,
        date: '2026-12-10',
        billingCycleYm: '2026-12',
        cardEntryKind: 'INSTALLMENT',
        installmentCurrent: 12,
        installmentTotal: 12,
        description: 'Compra Dez/25 (12/12)',
        category: 'Compras',
        account: 'RecargaPay',
        amount: 580.35,
        amountCents: cents(58035),
        direction: 'EXPENSE',
        status: 'PLANNED',
        origin: 'IMPORT',
      },
    ];

    const derived = deriveCardWithDynamicInvoice(
      { ...recargaCard, limit: 8000 },
      txs,
      invoice,
      '2026-12-01'
    );
    expect(derived.limit).toBe(3132.52);
    expect(derived.currentInvoiceAmount).toBe(1713.04);

    const analytics = calculateCardAnalytics(
      derived,
      txs,
      {},
      invoice,
      '2026-12-01'
    );
    expect(analytics.limitAnalysis.totalLimit).toBe(3132.52);
    expect(analytics.limitAnalysis.usedLimit).toBe(2543.08);
    expect(analytics.limitAnalysis.usagePercentage).toBe(81.2);
    expect(analytics.limitAnalysis.availableLimit).toBe(589.44);
    expect(analytics.monthlySeries.map((p) => p.ym)).toEqual(['2026-11', '2026-12']);
  });

  it('8. remove sufixo de cidade colado (PARAGOMINASBRA), extrai metadados completos do PDF e detecta divergência real', () => {
    expect(cleanEstablishmentName('ATACADAO PARAGOMINASBRA')).toBe('ATACADAO');
    expect(cleanEstablishmentName('FARMACIA DROGASIL PARAGOMINAS BR')).toBe('FARMACIA DROGASIL');

    const h1 = computeCardImportHash({
      cardId: recargaCard.id,
      date: '2026-11-10',
      amountCents: 15000,
      cleanDescription: 'SUPERMERCADO PARAGOMINASBRA',
      direction: 'EXPENSE',
    });
    const h2 = computeCardImportHash({
      cardId: recargaCard.id,
      date: '2026-11-10',
      amountCents: 15000,
      cleanDescription: 'SUPERMERCADO',
      direction: 'EXPENSE',
    });
    expect(h1).toBe(h2);

    const pdfHeaderSample = [
      'RecargaPay · Cartão final 8623',
      'Período: 24/10/2026 a 24/11/2026',
      'Vencimento: 01/12/2026',
      'Próximo fechamento: 25/12/2026',
      'Total da fatura: R$ 1.713,04',
      'Pagamento mínimo: R$ 256,95',
      'Limite total: R$ 3.132,52',
      'Limite utilizado: R$ 2.543,08',
      '03/11/2026 Pagamento Da Fatura + R$ 2.055,07',
      '05/11/2026 SUPERMERCADO PARAGOMINASBRA R$ 1.500,00',
    ].join('\n');

    const meta = extractInvoiceHeaderMetadata(pdfHeaderSample);
    expect(meta.periodStart).toBe('2026-10-24');
    expect(meta.closingDate).toBe('2026-11-24');
    expect(meta.dueDate).toBe('2026-12-01');
    expect(meta.nextClosingDate).toBe('2026-12-25');
    expect(meta.reportedTotal).toBe(1713.04);
    expect(meta.minimumPayment).toBe(256.95);
    expect(meta.creditLimit).toBe(3132.52);
    expect(meta.usedLimit).toBe(2543.08);

    const parsedPdf = parseBrazilianCardInvoicePdfText(pdfHeaderSample, 'recarga_meta.pdf');
    expect(parsedPdf.creditLimit).toBe(3132.52);
    expect(parsedPdf.usedLimit).toBe(2543.08);
    expect(cleanEstablishmentName(parsedPdf.items[0].description)).toBe('SUPERMERCADO');
    // Divergence between reported total (1713.04) and extracted item sum (1500.00)
    const divergenceCents = Math.abs(
      (cents(Math.round(parsedPdf.reportedTotal * 100)) as number) -
        (cents(Math.round(parsedPdf.items[0].amount * 100)) as number)
    );
    expect(divergenceCents).toBe(21304);
  });
});
