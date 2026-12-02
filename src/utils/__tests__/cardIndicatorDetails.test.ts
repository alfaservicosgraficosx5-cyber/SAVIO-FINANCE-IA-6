import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { CardInvoice, CreditCard, Transaction } from '../../types';
import { toCents } from '../../domain/money/money';
import { calculateCardAnalytics } from '../../domain/cards/CardAnalyticsService';
import {
  buildCashPurchasesDetail,
  buildCurrentInvoiceDetail,
  buildInstallmentPlansDetail,
  buildNextInvoiceForecastDetail,
} from '../../domain/cards/CardIndicatorDetailsService';
import {
  buildCardRouteUrl,
  CARD_INDICATOR_ROUTES,
  CARD_INDICATOR_TITLES,
  loadPersistedActiveCardId,
  parseCardRouteFromLocation,
  persistActiveCardId,
  type CardIndicatorSlug,
} from '../../domain/cards/cardRoutes';
import { FinanceSummaryCard } from '../../components/finance/FinanceSummaryCard';
import { CreditCardAnalytics } from '../../components/finance/CreditCardAnalytics';
import { CardIndicatorDetailView } from '../../components/cards/CardIndicatorDetailView';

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

const otherCard: CreditCard = {
  id: 'card-inter-4411',
  entityId: 'CNPJ',
  institutionName: 'Banco Inter',
  cardName: 'Inter Black PJ',
  last4: '4411',
  limit: 12000,
  closingDay: 10,
  dueDay: 17,
  currentInvoiceAmount: 0,
  status: 'OPEN',
};

const recargaInvoice: CardInvoice = {
  id: 'inv-recarga-2026-11',
  cardId: recargaCard.id,
  cycleYm: '2026-11',
  periodStart: '2026-10-25',
  closingDate: '2026-11-24',
  dueDate: '2026-12-01',
  nextClosingDate: '2026-12-25',
  totalAmount: 1713.04,
  totalAmountCents: toCents(1713.04),
  paidAmount: 0,
  paidAmountCents: toCents(0),
  creditLimit: 3132.52,
  usedLimit: 2543.08,
  status: 'OPEN',
};

function buildRecargaScenarioTransactions(): Transaction[] {
  const txs: Transaction[] = [];

  // Pagamento da fatura anterior (+ R$ 2.055,07 em 03/11/2026) — NÃO é compra
  txs.push({
    id: 'tx-payment-prev',
    description: 'Pagamento Da Fatura',
    amount: 2055.07,
    direction: 'INCOME',
    category: 'Cartão de Crédito',
    account: recargaCard.cardName,
    accountId: recargaCard.id,
    creditCardId: recargaCard.id,
    entityId: 'CPF',
    date: '2026-11-03',
    postingDate: '2026-11-03',
    billingCycleYm: '2026-11',
    cardEntryKind: 'PAYMENT',
    status: 'CONFIRMED',
    origin: 'IMPORT',
  });

  // 25 compras à vista totalizando R$ 971,58 (24 x 30,00 + 251,58)
  for (let i = 1; i <= 24; i += 1) {
    const day = String(((i - 1) % 20) + 1).padStart(2, '0');
    txs.push({
      id: `tx-cash-${i}`,
      description: `Compra Avista ${i}`,
      amount: 30,
      direction: 'EXPENSE',
      category: i % 2 === 0 ? 'Alimentação' : 'Transporte',
      account: recargaCard.cardName,
      accountId: recargaCard.id,
      creditCardId: recargaCard.id,
      entityId: 'CPF',
      date: `2026-11-${day}`,
      postingDate: `2026-11-${day}`,
      billingCycleYm: '2026-11',
      cardEntryKind: 'PURCHASE',
      status: 'CONFIRMED',
      origin: 'IMPORT',
    });
  }
  txs.push({
    id: 'tx-cash-25',
    description: 'Supermercado Principal',
    amount: 251.58,
    direction: 'EXPENSE',
    category: 'Alimentação',
    account: recargaCard.cardName,
    accountId: recargaCard.id,
    creditCardId: recargaCard.id,
    entityId: 'CPF',
    date: '2026-11-21',
    postingDate: '2026-11-21',
    billingCycleYm: '2026-11',
    cardEntryKind: 'PURCHASE',
    status: 'CONFIRMED',
    origin: 'IMPORT',
  });

  // 11 parcelas na fatura atual totalizando R$ 741,46 (10 x 65,00 + 91,46)
  for (let i = 1; i <= 10; i += 1) {
    const day = String(((i - 1) % 15) + 2).padStart(2, '0');
    txs.push({
      id: `tx-inst-${i}`,
      description: `Loja Parcelada ${i} (02/06)`,
      amount: 65,
      direction: 'EXPENSE',
      category: 'Compras',
      account: recargaCard.cardName,
      accountId: recargaCard.id,
      creditCardId: recargaCard.id,
      entityId: 'CPF',
      date: `2026-11-${day}`,
      purchaseDate: `2026-10-${day}`,
      postingDate: `2026-11-${day}`,
      billingCycleYm: '2026-11',
      cardEntryKind: 'INSTALLMENT',
      installmentGroupId: `grp-loja-${i}`,
      installmentCurrent: 2,
      installmentTotal: 6,
      status: 'CONFIRMED',
      origin: 'IMPORT',
    });
  }
  txs.push({
    id: 'tx-inst-11',
    description: 'Eletro Magazine 03/05',
    amount: 91.46,
    direction: 'EXPENSE',
    category: 'Eletrônicos',
    account: recargaCard.cardName,
    accountId: recargaCard.id,
    creditCardId: recargaCard.id,
    entityId: 'CPF',
    date: '2026-11-18',
    purchaseDate: '2026-09-18',
    postingDate: '2026-11-18',
    billingCycleYm: '2026-11',
    cardEntryKind: 'INSTALLMENT',
    installmentGroupId: 'grp-eletro',
    installmentCurrent: 3,
    installmentTotal: 5,
    status: 'CONFIRMED',
    origin: 'IMPORT',
  });

  // 8 parcelas futuras já contratadas para 2026-12 totalizando R$ 580,35 (7 x 70,00 + 90,35)
  for (let i = 1; i <= 7; i += 1) {
    txs.push({
      id: `tx-next-inst-${i}`,
      description: `Loja Parcelada ${i} (03/06)`,
      amount: 70,
      direction: 'EXPENSE',
      category: 'Compras',
      account: recargaCard.cardName,
      accountId: recargaCard.id,
      creditCardId: recargaCard.id,
      entityId: 'CPF',
      date: '2026-12-10',
      purchaseDate: `2026-10-0${i}`,
      postingDate: '2026-12-10',
      billingCycleYm: '2026-12',
      billingDueDate: '2027-01-01',
      cardEntryKind: 'INSTALLMENT',
      installmentGroupId: `grp-loja-${i}`,
      installmentCurrent: 3,
      installmentTotal: 6,
      status: i <= 2 ? 'PENDING' : 'PLANNED',
      origin: 'IMPORT',
    });
  }
  txs.push({
    id: 'tx-next-inst-8',
    description: 'Eletro Magazine 04/05',
    amount: 90.35,
    direction: 'EXPENSE',
    category: 'Eletrônicos',
    account: recargaCard.cardName,
    accountId: recargaCard.id,
    creditCardId: recargaCard.id,
    entityId: 'CPF',
    date: '2026-12-18',
    purchaseDate: '2026-09-18',
    postingDate: '2026-12-18',
    billingCycleYm: '2026-12',
    billingDueDate: '2027-01-01',
    cardEntryKind: 'INSTALLMENT',
    installmentGroupId: 'grp-eletro',
    installmentCurrent: 4,
    installmentTotal: 5,
    status: 'PENDING',
    origin: 'IMPORT',
  });

  // Transação de outro cartão (não deve contaminar RecargaPay)
  txs.push({
    id: 'tx-other-card-1',
    description: 'Fornecedor Inter',
    amount: 999.99,
    direction: 'EXPENSE',
    category: 'Serviços',
    account: otherCard.cardName,
    accountId: otherCard.id,
    creditCardId: otherCard.id,
    entityId: 'CNPJ',
    date: '2026-11-12',
    postingDate: '2026-11-12',
    billingCycleYm: '2026-11',
    cardEntryKind: 'PURCHASE',
    status: 'CONFIRMED',
    origin: 'MANUAL',
  });

  return txs;
}

describe('Indicadores Interativos e Detalhamento dos Cartões', () => {
  it('1. rotas e persistência de URL/cartão funcionam no acesso direto e recarregamento de página', () => {
    expect(CARD_INDICATOR_ROUTES['fatura-atual']).toBe('/cartoes/fatura-atual');
    expect(CARD_INDICATOR_ROUTES['proxima-fatura']).toBe('/cartoes/proxima-fatura');
    expect(CARD_INDICATOR_ROUTES['compras-a-vista']).toBe('/cartoes/compras-a-vista');
    expect(CARD_INDICATOR_ROUTES['compras-parceladas']).toBe('/cartoes/compras-parceladas');

    const url = buildCardRouteUrl({
      indicator: 'compras-parceladas',
      cardId: recargaCard.id,
      cycleYm: '2026-12',
      filters: {
        category: 'Eletrônicos',
        search: 'Eletro',
        startDate: '2026-11-01',
        endDate: '2026-11-30',
      },
    });
    expect(url).toContain('/cartoes/compras-parceladas?');

    const [path, qs] = url.split('?');
    const parsed = parseCardRouteFromLocation(path, `?${qs}`);
    expect(parsed).toEqual({
      tab: 'cards',
      indicator: 'compras-parceladas',
      cardId: recargaCard.id,
      cycleYm: '2026-12',
      filters: {
        category: 'Eletrônicos',
        search: 'Eletro',
        startDate: '2026-11-01',
        endDate: '2026-11-30',
      },
    });

    // Rota inválida retorna null
    expect(parseCardRouteFromLocation('/outra-rota', '')).toBeNull();

    // Persistência localStorage simulada para recarregamento sem querystring
    const mockStorage = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => mockStorage.get(k) ?? null,
        setItem: (k: string, v: string) => {
          mockStorage.set(k, v);
        },
        removeItem: (k: string) => {
          mockStorage.delete(k);
        },
      },
    });
    persistActiveCardId(recargaCard.id);
    expect(loadPersistedActiveCardId()).toBe(recargaCard.id);
    persistActiveCardId(null);
    expect(loadPersistedActiveCardId()).toBeNull();
    vi.unstubAllGlobals();
  });

  it('2. conciliação matemática 100% exata entre os 4 KPIs do painel e as 4 telas de detalhamento (caso RecargaPay 8623)', () => {
    const txs = buildRecargaScenarioTransactions();
    const kpi = calculateCardAnalytics(
      recargaCard,
      txs,
      {},
      [recargaInvoice],
      '2026-11-20'
    );

    const faturaDetail = buildCurrentInvoiceDetail({
      card: recargaCard,
      transactions: txs,
      invoices: [recargaInvoice],
      referenceDate: '2026-11-20',
    });
    const nextDetail = buildNextInvoiceForecastDetail({
      card: recargaCard,
      transactions: txs,
      invoices: [recargaInvoice],
      referenceDate: '2026-11-20',
    });
    const cashDetail = buildCashPurchasesDetail({
      card: recargaCard,
      transactions: txs,
      invoices: [recargaInvoice],
      referenceDate: '2026-11-20',
    });
    const instDetail = buildInstallmentPlansDetail({
      card: recargaCard,
      transactions: txs,
      invoices: [recargaInvoice],
      referenceDate: '2026-11-20',
    });

    // KPIs principais
    expect(kpi.currentBillAmount).toBe(1713.04);
    expect(kpi.nextBillEstimate).toBe(580.35);
    expect(kpi.cashPurchasesTotal).toBe(971.58);
    expect(kpi.installmentPurchasesTotal).toBe(741.46);
    expect(kpi.installmentCount).toBe(11);

    // 1. Fatura atual = Compras à vista + Parceladas na fatura
    expect(faturaDetail.invoiceTotalAmount).toBe(kpi.currentBillAmount);
    expect(faturaDetail.cashPurchasesAmount).toBe(971.58);
    expect(faturaDetail.installmentsTotalAmount).toBe(741.46);
    expect(faturaDetail.purchasesTotalAmount).toBe(1713.04);
    expect(faturaDetail.items).toHaveLength(36);
    expect(faturaDetail.filteredNetAmount).toBe(1713.04);

    // Pagamento identificado fica separado e não entra nas compras
    expect(faturaDetail.identifiedPayments).toHaveLength(1);
    expect(faturaDetail.identifiedPaymentsTotalAmount).toBe(2055.07);

    // 2. Próxima fatura = Previsão próxima fatura
    expect(nextDetail.targetCycleYm).toBe('2026-12');
    expect(nextDetail.expectedTotalAmount).toBe(kpi.nextBillEstimate);
    expect(nextDetail.installmentsAmount).toBe(580.35);
    expect(nextDetail.items).toHaveLength(8);
    // Todas as 8 parcelas futuras estão em PENDING/PLANNED (R$ 580,35)
    expect(nextDetail.confirmedByBankAmount).toBe(0);
    expect(nextDetail.plannedOrPendingAmount).toBe(580.35);

    // 3. Compras à vista = estritamente compras à vista sem parceladas/pagamento/outro cartão
    expect(cashDetail.totalAmount).toBe(kpi.cashPurchasesTotal);
    expect(cashDetail.count).toBe(25);
    expect(cashDetail.averageAmount).toBe(Number((971.58 / 25).toFixed(2)));
    expect(cashDetail.items.every((i) => i.kind === 'PURCHASE')).toBe(true);

    // 4. Compras parceladas = total do período reconciliado + planos agrupados
    expect(instDetail.filteredInstallmentsTotalAmount).toBe(kpi.installmentPurchasesTotal);
    expect(instDetail.filteredInstallmentItemsCount).toBe(11);
    expect(instDetail.plans).toHaveLength(11);

    // Conferir plano Eletro Magazine (3/5 atual = 91,46 e 4/5 prevista = 90,35)
    const eletro = instDetail.plans.find((p) => p.establishment.includes('Eletro'));
    expect(eletro).toBeDefined();
    expect(eletro!.currentInstallment).toBe(3);
    expect(eletro!.totalInstallments).toBe(5);
    expect(eletro!.remainingInstallments).toBe(2);
    expect(eletro!.schedule).toHaveLength(5);
    expect(eletro!.nextBillingCycleYm).toBe('2026-12');
    expect(eletro!.planStatusLabel).toBe('Em andamento');
  });

  it('3. separa tarifas/encargos (FEE), estornos e transferências internas de Compras à vista mantendo conciliação', () => {
    const txs: Transaction[] = [
      {
        id: 'tx-cash-only',
        description: 'Padaria Central',
        amount: 50,
        direction: 'EXPENSE',
        category: 'Alimentação',
        account: recargaCard.cardName,
        accountId: recargaCard.id,
        creditCardId: recargaCard.id,
        entityId: 'CPF',
        date: '2026-11-05',
        postingDate: '2026-11-05',
        billingCycleYm: '2026-11',
        cardEntryKind: 'PURCHASE',
        status: 'CONFIRMED',
        origin: 'MANUAL',
      },
      {
        id: 'tx-iof-fee',
        description: 'IOF Despesa Internacional',
        amount: 12.4,
        direction: 'EXPENSE',
        category: 'Impostos / DAS',
        account: recargaCard.cardName,
        accountId: recargaCard.id,
        creditCardId: recargaCard.id,
        entityId: 'CPF',
        date: '2026-11-06',
        postingDate: '2026-11-06',
        billingCycleYm: '2026-11',
        cardEntryKind: 'FEE',
        status: 'CONFIRMED',
        origin: 'IMPORT',
      },
      {
        id: 'tx-reversal',
        description: 'Estorno Parcial',
        amount: 10,
        direction: 'INCOME',
        category: 'Outros',
        account: recargaCard.cardName,
        accountId: recargaCard.id,
        creditCardId: recargaCard.id,
        entityId: 'CPF',
        date: '2026-11-07',
        postingDate: '2026-11-07',
        billingCycleYm: '2026-11',
        cardEntryKind: 'REVERSAL',
        status: 'CONFIRMED',
        origin: 'IMPORT',
      },
      {
        id: 'tx-internal',
        description: 'Transferência interna ignorada',
        amount: 300,
        direction: 'EXPENSE',
        category: 'Transferência',
        account: recargaCard.cardName,
        accountId: recargaCard.id,
        creditCardId: recargaCard.id,
        entityId: 'CPF',
        date: '2026-11-08',
        postingDate: '2026-11-08',
        billingCycleYm: '2026-11',
        isInternalTransfer: true,
        status: 'CONFIRMED',
        origin: 'MANUAL',
      },
    ];

    const kpi = calculateCardAnalytics(recargaCard, txs, {}, [recargaInvoice], '2026-11-20');
    const cashDetail = buildCashPurchasesDetail({
      card: recargaCard,
      transactions: txs,
      invoices: [recargaInvoice],
      referenceDate: '2026-11-20',
    });
    const invoiceDetail = buildCurrentInvoiceDetail({
      card: recargaCard,
      transactions: txs,
      invoices: [recargaInvoice],
      referenceDate: '2026-11-20',
    });

    // Compras à vista exclui IOF (FEE), Estorno e Transferência Interna
    expect(kpi.cashPurchasesTotal).toBe(50);
    expect(cashDetail.totalAmount).toBe(50);
    expect(cashDetail.items).toHaveLength(1);

    // Fatura atual = 50,00 (compra) + 12,40 (IOF) - 10,00 (estorno) = 52,40
    expect(kpi.currentBillAmount).toBe(52.4);
    expect(invoiceDetail.invoiceTotalAmount).toBe(52.4);
    expect(invoiceDetail.feesTotalAmount).toBe(12.4);
    expect(invoiceDetail.reversalsTotalAmount).toBe(10);
  });

  it('4. aplica filtros dinâmicos, busca, categoria ALL e evita duplicação por ID repetido', () => {
    const baseTxs = buildRecargaScenarioTransactions();
    // Inserir duplicata com mesmo ID para validar proteção contra dupla contagem
    const withDuplicate = [...baseTxs, { ...baseTxs[1] }];

    const fullCash = buildCashPurchasesDetail({
      card: recargaCard,
      transactions: withDuplicate,
      invoices: [recargaInvoice],
      filters: { category: 'ALL' },
      referenceDate: '2026-11-20',
    });
    expect(fullCash.count).toBe(25);
    expect(fullCash.totalAmount).toBe(971.58);

    const searchedCash = buildCashPurchasesDetail({
      card: recargaCard,
      transactions: withDuplicate,
      invoices: [recargaInvoice],
      filters: { search: 'Supermercado' },
      referenceDate: '2026-11-20',
    });
    expect(searchedCash.count).toBe(1);
    expect(searchedCash.totalAmount).toBe(251.58);

    const filteredInvoice = buildCurrentInvoiceDetail({
      card: recargaCard,
      transactions: withDuplicate,
      invoices: [recargaInvoice],
      filters: { kind: 'INSTALLMENT', category: 'Eletrônicos' },
      referenceDate: '2026-11-20',
    });
    expect(filteredInvoice.items).toHaveLength(1);
    expect(filteredInvoice.filteredNetAmount).toBe(91.46);
  });

  it('5. suporta navegação mês a mês, separação Confirmadas vs Previstas e filtros na Previsão da Próxima Fatura', () => {
    const txs = buildRecargaScenarioTransactions();
    // Simular compra pós-fechamento confirmada pelo banco entrando em 2026-12
    txs.push({
      id: 'tx-dec-2026-confirmed',
      description: 'Farmácia Pós-Fechamento',
      amount: 85,
      direction: 'EXPENSE',
      category: 'Saúde',
      account: recargaCard.cardName,
      accountId: recargaCard.id,
      creditCardId: recargaCard.id,
      entityId: 'CPF',
      date: '2026-11-26',
      purchaseDate: '2026-11-26',
      postingDate: '2026-11-26',
      billingCycleYm: '2026-12',
      cardEntryKind: 'PURCHASE',
      status: 'CONFIRMED',
      origin: 'IMPORT',
    });
    txs.push({
      id: 'tx-jan-2027-post',
      description: 'Assinatura Anual Pós-Fechamento',
      amount: 120,
      direction: 'EXPENSE',
      category: 'Serviços',
      account: recargaCard.cardName,
      accountId: recargaCard.id,
      creditCardId: recargaCard.id,
      entityId: 'CPF',
      date: '2027-01-05',
      postingDate: '2027-01-05',
      billingCycleYm: '2027-01',
      cardEntryKind: 'PURCHASE',
      status: 'PLANNED',
      origin: 'MANUAL',
    });

    const decDetail = buildNextInvoiceForecastDetail({
      card: recargaCard,
      transactions: txs,
      invoices: [recargaInvoice],
      targetCycleYm: '2026-12',
      referenceDate: '2026-11-20',
    });
    expect(decDetail.targetCycleYm).toBe('2026-12');
    expect(decDetail.postClosingPurchasesAmount).toBe(85);
    expect(decDetail.installmentsAmount).toBe(580.35);
    expect(decDetail.expectedTotalAmount).toBe(665.35);
    expect(decDetail.confirmedByBankAmount).toBe(85);
    expect(decDetail.plannedOrPendingAmount).toBe(580.35);

    const janDetail = buildNextInvoiceForecastDetail({
      card: recargaCard,
      transactions: txs,
      invoices: [recargaInvoice],
      targetCycleYm: '2027-01',
      referenceDate: '2026-11-20',
    });
    expect(janDetail.targetCycleYm).toBe('2027-01');
    expect(janDetail.postClosingPurchasesAmount).toBe(120);
    expect(janDetail.expectedTotalAmount).toBe(120);
    expect(janDetail.availableFutureCycles.map((c) => c.ym)).toContain('2026-12');
    expect(janDetail.availableFutureCycles.map((c) => c.ym)).toContain('2027-01');
  });

  it('6. renderiza os 4 cartões clicáveis no painel e todas as 4 telas de detalhamento com responsividade', () => {
    const txs = buildRecargaScenarioTransactions();

    // Renderizar FinanceSummaryCard e confirmar botão interativo e ícone com pointer-events-none
    const summaryHtml = renderToStaticMarkup(
      React.createElement(FinanceSummaryCard, {
        title: 'Fatura atual',
        value: 1713.04,
        subtitle: 'Vencimento 01/12/2026',
        icon: React.createElement('span', null, 'icon'),
        onClick: () => {},
        hintText: 'Detalhar',
        ariaLabel: 'Abrir detalhamento de Fatura atual',
      })
    );
    expect(summaryHtml).toContain('<button type="button"');
    expect(summaryHtml).toContain('aria-label="Abrir detalhamento de Fatura atual"');
    expect(summaryHtml).toContain('pointer-events-none');
    expect(summaryHtml).toContain('Detalhar');

    const analyticsHtml = renderToStaticMarkup(
      React.createElement(CreditCardAnalytics, {
        card: recargaCard,
        transactions: txs,
        cardInvoices: [recargaInvoice],
        onBack: () => {},
        onPayInvoice: () => {},
        onOpenIndicator: () => {},
      })
    );
    expect(analyticsHtml).toContain('Abrir detalhamento de Fatura atual de Cartão RecargaPay');
    expect(analyticsHtml).toContain('Abrir previsão da próxima fatura de Cartão RecargaPay');
    expect(analyticsHtml).toContain('Abrir detalhamento de Compras à vista de Cartão RecargaPay');
    expect(analyticsHtml).toContain('Abrir detalhamento de Compras parceladas de Cartão RecargaPay');
    expect(analyticsHtml).toContain('pointer-events-none');

    // Renderizar as 4 telas exclusivas
    const slugs: CardIndicatorSlug[] = [
      'fatura-atual',
      'proxima-fatura',
      'compras-a-vista',
      'compras-parceladas',
    ];
    for (const slug of slugs) {
      const detailHtml = renderToStaticMarkup(
        React.createElement(CardIndicatorDetailView, {
          indicator: slug,
          card: recargaCard,
          cards: [recargaCard, otherCard],
          transactions: txs,
          cardInvoices: [recargaInvoice],
          onSelectCard: () => {},
          onSelectIndicator: () => {},
          onBackToPanel: () => {},
        })
      );
      expect(detailHtml).toContain(CARD_INDICATOR_TITLES[slug]);
      expect(detailHtml).toContain('Voltar ao painel');
      expect(detailHtml).toMatch(/hidden md:(block|grid)/);
      expect(detailHtml).toContain('md:hidden');
      expect(detailHtml).toContain('font-money');
    }

    // Verificar seções específicas obrigatórias de Fatura Atual e Compras Parceladas
    const faturaHtml = renderToStaticMarkup(
      React.createElement(CardIndicatorDetailView, {
        indicator: 'fatura-atual',
        card: recargaCard,
        cards: [recargaCard],
        transactions: txs,
        cardInvoices: [recargaInvoice],
        onSelectCard: () => {},
        onSelectIndicator: () => {},
        onBackToPanel: () => {},
      })
    );
    expect(faturaHtml).toContain('Pagamentos identificados na fatura');
    expect(faturaHtml).toContain('Pagamento Da Fatura');
    expect(faturaHtml).toContain('Estabelecimento');

    const parceladasHtml = renderToStaticMarkup(
      React.createElement(CardIndicatorDetailView, {
        indicator: 'compras-parceladas',
        card: recargaCard,
        cards: [recargaCard],
        transactions: txs,
        cardInvoices: [recargaInvoice],
        onSelectCard: () => {},
        onSelectIndicator: () => {},
        onBackToPanel: () => {},
      })
    );
    expect(parceladasHtml).toContain('cronograma completo de parcelas');
    expect(parceladasHtml).toContain('Parcelas filtradas');
    expect(parceladasHtml).toContain('Eletro Magazine');
  });
});
