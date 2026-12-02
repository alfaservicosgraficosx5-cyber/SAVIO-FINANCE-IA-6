import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Account, Boleto, CardInvoice, CreditCard, Transaction } from '../../types';
import { toCents } from '../../domain/money/money';
import { CollapsibleSection } from '../../components/ui/CollapsibleSection';
import { FinanceSummaryCard } from '../../components/finance/FinanceSummaryCard';
import { CreditCardAnalytics } from '../../components/finance/CreditCardAnalytics';
import { CardIndicatorDetailView } from '../../components/cards/CardIndicatorDetailView';
import { CardSpreadsheetViews } from '../../components/cards/CardSpreadsheetViews';
import { TransactionList } from '../../components/finance/TransactionList';
import { MobileBottomNav } from '../../components/MobileBottomNav';
import { CpfView } from '../../components/CpfView';
import { CnpjView } from '../../components/CnpjView';
import { ReportsView } from '../../components/ReportsView';
import { InvestmentSummary } from '../../components/investments/InvestmentSummary';

function installViewportMock(isMobileViewport: boolean, initialStorage: Record<string, string> = {}) {
  const storage = new Map<string, string>(Object.entries(initialStorage));
  vi.stubGlobal('window', {
    innerWidth: isMobileViewport ? 390 : 1280,
    matchMedia: (query: string) => ({
      matches: query.includes('max-width: 767px')
        ? isMobileViewport
        : query.includes('min-width: 768px')
          ? !isMobileViewport
          : false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
    localStorage: {
      getItem: (key: string) => (storage.has(key) ? storage.get(key)! : null),
      setItem: (key: string, val: string) => {
        storage.set(key, String(val));
      },
      removeItem: (key: string) => {
        storage.delete(key);
      },
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  });
  return storage;
}

const sampleCard: CreditCard = {
  id: 'card-mobile-1',
  entityId: 'CPF',
  institutionName: 'RecargaPay',
  cardName: 'Cartão RecargaPay',
  last4: '8623',
  limit: 3500,
  closingDay: 24,
  dueDay: 1,
  currentInvoiceAmount: 0,
  status: 'OPEN',
};

const sampleInvoice: CardInvoice = {
  id: 'inv-mobile-1',
  cardId: sampleCard.id,
  cycleYm: '2026-11',
  periodStart: '2026-10-25',
  closingDate: '2026-11-24',
  dueDate: '2026-12-01',
  nextClosingDate: '2026-12-25',
  totalAmount: 550,
  totalAmountCents: toCents(550),
  paidAmount: 0,
  paidAmountCents: toCents(0),
  creditLimit: 3500,
  usedLimit: 550,
  status: 'OPEN',
};

const sampleAccounts: Account[] = [
  {
    id: 'acc-cpf-1',
    entityId: 'CPF',
    institutionName: 'Nubank',
    accountName: 'Conta Pessoal',
    accountType: 'checking',
    openingBalance: 2000,
    openingBalanceCents: toCents(2000),
    balance: 2000,
    balanceCents: toCents(2000),
    archived: false,
  },
  {
    id: 'acc-cnpj-1',
    entityId: 'CNPJ',
    institutionName: 'Banco Inter',
    accountName: 'Conta PJ',
    accountType: 'business',
    openingBalance: 5000,
    openingBalanceCents: toCents(5000),
    balance: 5000,
    balanceCents: toCents(5000),
    archived: false,
  },
];

const sampleTransactions: Transaction[] = [
  {
    id: 'tx-card-cash-1',
    description: 'Supermercado Central',
    amount: 250,
    amountCents: toCents(250),
    direction: 'EXPENSE',
    category: 'Alimentação',
    account: sampleCard.cardName,
    accountId: sampleCard.id,
    creditCardId: sampleCard.id,
    entityId: 'CPF',
    date: '2026-11-10',
    purchaseDate: '2026-11-10',
    postingDate: '2026-11-10',
    billingCycleYm: '2026-11',
    cardEntryKind: 'PURCHASE',
    status: 'CONFIRMED',
    origin: 'IMPORT',
  },
  {
    id: 'tx-card-inst-1',
    description: 'Loja Tech 01/03',
    amount: 300,
    amountCents: toCents(300),
    direction: 'EXPENSE',
    category: 'Eletrônicos',
    account: sampleCard.cardName,
    accountId: sampleCard.id,
    creditCardId: sampleCard.id,
    entityId: 'CPF',
    date: '2026-11-12',
    purchaseDate: '2026-11-12',
    postingDate: '2026-11-12',
    billingCycleYm: '2026-11',
    cardEntryKind: 'INSTALLMENT',
    installmentGroupId: 'grp-tech-1',
    installmentCurrent: 1,
    installmentTotal: 3,
    status: 'CONFIRMED',
    origin: 'IMPORT',
  },
  {
    id: 'tx-cpf-income-1',
    description: 'Salário Mensal',
    amount: 4200,
    amountCents: toCents(4200),
    direction: 'INCOME',
    category: 'Salário',
    account: 'Conta Pessoal',
    accountId: 'acc-cpf-1',
    entityId: 'CPF',
    date: '2026-11-05',
    status: 'CONFIRMED',
    origin: 'MANUAL',
  },
  {
    id: 'tx-cnpj-income-1',
    description: 'Serviço Gráfica Alfa',
    amount: 3100,
    amountCents: toCents(3100),
    direction: 'INCOME',
    category: 'Receita PJ',
    account: 'Conta PJ',
    accountId: 'acc-cnpj-1',
    entityId: 'CNPJ',
    date: '2026-11-08',
    status: 'CONFIRMED',
    origin: 'MANUAL',
  },
];

const sampleBoletos: Boleto[] = [
  {
    id: 'bol-cnpj-1',
    entityId: 'CNPJ',
    beneficiario: 'DAS MEI',
    pagador: 'Alfa Gráfica',
    instituicao: 'Banco Inter',
    linhaDigitavel: '001',
    vencimento: '2026-11-20',
    valorOriginal: 75,
    descricao: 'DAS MEI Novembro',
    status: 'PENDING',
    category: 'Impostos',
  },
];

describe('Otimização Mobile-First e Interface Compacta', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('1. CollapsibleSection respeita viewport mobile, persistência sf_collapse_v1:* e títulos curtos', () => {
    installViewportMock(true);

    const mobileCollapsedHtml = renderToStaticMarkup(
      React.createElement(CollapsibleSection, {
        storageKey: 'test_filters',
        title: 'Filtros analíticos completos',
        mobileTitle: 'Filtros',
        defaultCollapsedOnMobile: true,
        children: React.createElement('div', { 'data-testid': 'inner-content' }, 'Conteúdo interno'),
      })
    );
    expect(mobileCollapsedHtml).toContain('aria-expanded="false"');
    expect(mobileCollapsedHtml).toContain('Filtros analíticos completos');
    expect(mobileCollapsedHtml).toContain('Filtros');
    expect(mobileCollapsedHtml).not.toContain('Conteúdo interno');

    // Estado persistido manualmente como aberto ('0') deve prevalecer mesmo no mobile
    installViewportMock(true, { 'sf_collapse_v1:test_filters': '0' });
    const mobilePersistedOpenHtml = renderToStaticMarkup(
      React.createElement(CollapsibleSection, {
        storageKey: 'test_filters',
        title: 'Filtros analíticos completos',
        mobileTitle: 'Filtros',
        defaultCollapsedOnMobile: true,
        children: React.createElement('div', null, 'Conteúdo interno'),
      })
    );
    expect(mobilePersistedOpenHtml).toContain('aria-expanded="true"');
    expect(mobilePersistedOpenHtml).toContain('Conteúdo interno');

    // No desktop com defaultCollapsedOnMobile=true e sem override, deve iniciar expandido
    installViewportMock(false);
    const desktopHtml = renderToStaticMarkup(
      React.createElement(CollapsibleSection, {
        storageKey: 'test_filters',
        title: 'Filtros analíticos completos',
        mobileTitle: 'Filtros',
        defaultCollapsedOnMobile: true,
        children: React.createElement('div', null, 'Conteúdo interno'),
      })
    );
    expect(desktopHtml).toContain('aria-expanded="true"');
    expect(desktopHtml).toContain('Conteúdo interno');
  });

  it('2. FinanceSummaryCard e CreditCardAnalytics exibem grid 2 colunas, nomes curtos e seções recolhíveis', () => {
    installViewportMock(true);

    const cardHtml = renderToStaticMarkup(
      React.createElement(FinanceSummaryCard, {
        title: 'Compras à vista',
        mobileTitle: 'À vista',
        value: 971.58,
        subtitle: 'No período filtrado',
        mobileSubtitle: 'No período',
        onClick: () => {},
      })
    );
    expect(cardHtml).toContain('À vista');
    expect(cardHtml).toContain('Compras à vista');
    expect(cardHtml).toContain('No período');
    expect(cardHtml).toContain('min-h-[44px]');

    const analyticsHtml = renderToStaticMarkup(
      React.createElement(CreditCardAnalytics, {
        card: sampleCard,
        transactions: sampleTransactions,
        cardInvoices: [sampleInvoice],
        onBack: () => {},
        onPayInvoice: () => {},
        onOpenIndicator: () => {},
      })
    );

    // 2 colunas no mobile
    expect(analyticsHtml).toContain('grid-cols-2 lg:grid-cols-4');
    // Textos reduzidos obrigatórios Desktop -> Mobile
    expect(analyticsHtml).toContain('Próxima fatura');
    expect(analyticsHtml).toContain('À vista');
    expect(analyticsHtml).toContain('Parceladas');
    expect(analyticsHtml).toContain('Tipos');
    expect(analyticsHtml).toContain('Gastos mensais');
    expect(analyticsHtml).toContain('Categorias');
    // No mobile, gráficos e filtros começam recolhidos (aria-expanded="false")
    expect(analyticsHtml).toContain('aria-expanded="false"');
  });

  it('3. CardIndicatorDetailView e CardSpreadsheetViews convertem tabelas em cartões compactos no mobile mantendo a tabela desktop', () => {
    installViewportMock(true);

    const detailHtml = renderToStaticMarkup(
      React.createElement(CardIndicatorDetailView, {
        indicator: 'fatura-atual',
        card: sampleCard,
        cards: [sampleCard],
        transactions: sampleTransactions,
        cardInvoices: [sampleInvoice],
        onSelectCard: () => {},
        onSelectIndicator: () => {},
        onBackToPanel: () => {},
      })
    );
    expect(detailHtml).toContain('md:hidden divide-y');
    expect(detailHtml).toContain('hidden md:block overflow-x-auto');
    expect(detailHtml).toContain('Supermercado Central');
    // Label curto de filtro "Estabelecimento" vs "Estabelecimento comercial" quando expandido
    installViewportMock(true, { 'sf_collapse_v1:card_detail_filters_fatura-atual': '0' });
    const detailFiltersOpenHtml = renderToStaticMarkup(
      React.createElement(CardIndicatorDetailView, {
        indicator: 'fatura-atual',
        card: sampleCard,
        cards: [sampleCard],
        transactions: sampleTransactions,
        cardInvoices: [sampleInvoice],
        onSelectCard: () => {},
        onSelectIndicator: () => {},
        onBackToPanel: () => {},
      })
    );
    expect(detailFiltersOpenHtml).toContain('Estabelecimento');

    const sheetHtml = renderToStaticMarkup(
      React.createElement(CardSpreadsheetViews, {
        mode: 'TABLE',
        card: sampleCard,
        transactions: sampleTransactions,
        year: 2026,
        selectedDate: '2026-11-10',
        onSelectDate: () => {},
        onChangeYear: () => {},
        onDrillToMonth: () => {},
        onAddEntryForDate: () => {},
        onEditEntry: () => {},
        onDeleteEntry: () => {},
      })
    );
    expect(sheetHtml).toContain('Filtros e ordem');
    expect(sheetHtml).toContain('sm:hidden sf-card divide-y');
    expect(sheetHtml).toContain('hidden sm:block sf-card overflow-hidden');
  });

  it('4. TransactionList, CpfView e CnpjView mantêm cartões expansíveis no mobile e filtros recolhíveis', () => {
    installViewportMock(true);

    const txListHtml = renderToStaticMarkup(
      React.createElement(TransactionList, {
        transactions: sampleTransactions,
        accounts: sampleAccounts,
        onEditTransaction: () => {},
      })
    );
    expect(txListHtml).toContain('md:hidden divide-y');
    expect(txListHtml).toContain('hidden md:block overflow-x-auto');
    expect(txListHtml).toContain('aria-expanded="false"');

    const cpfHtml = renderToStaticMarkup(
      React.createElement(CpfView, {
        transactions: sampleTransactions,
        accounts: sampleAccounts,
        period: '2026-11',
        onAddTransaction: () => {},
        onEditTransaction: () => {},
        onDeleteTransaction: () => {},
      })
    );
    expect(cpfHtml).toContain('Entradas CPF');
    expect(cpfHtml).toContain('Saídas CPF');
    expect(cpfHtml).toContain('Resultado CPF');
    expect(cpfHtml).toContain('min-h-[44px]');
    expect(cpfHtml).toContain('aria-expanded="false"');
    expect(cpfHtml).toContain('Salário Mensal');

    const cnpjHtml = renderToStaticMarkup(
      React.createElement(CnpjView, {
        transactions: sampleTransactions,
        accounts: sampleAccounts,
        boletos: sampleBoletos,
        period: '2026-11',
        onAddTransaction: () => {},
        onEditTransaction: () => {},
        onDeleteTransaction: () => {},
        onNavigate: () => {},
      })
    );
    expect(cnpjHtml).toContain('Receita PJ');
    expect(cnpjHtml).toContain('Despesas PJ');
    expect(cnpjHtml).toContain('Resultado PJ');
    expect(cnpjHtml).toContain('Boletos PJ');
    expect(cnpjHtml).toContain('Receitas PJ');
    expect(cnpjHtml).toContain('Serviço Gráfica Alfa');
  });

  it('5. MobileBottomNav simplificada exibe 5 destinos principais e drawer de módulos sem duplicação', () => {
    installViewportMock(true);

    const closedHtml = renderToStaticMarkup(
      React.createElement(MobileBottomNav, {
        currentTab: 'dashboard',
        setCurrentTab: () => {},
        scope: 'CONSOLIDATED',
        onOpenNew: () => {},
        moreOpen: false,
      })
    );
    expect(closedHtml).toContain('Início');
    expect(closedHtml).toContain('Cartões');
    expect(closedHtml).toContain('Extratos');
    expect(closedHtml).toContain('Investimentos');
    expect(closedHtml).toContain('Relatórios');
    expect(closedHtml).toContain('aria-current="page"');

    const drawerHtml = renderToStaticMarkup(
      React.createElement(MobileBottomNav, {
        currentTab: 'dashboard',
        setCurrentTab: () => {},
        scope: 'CONSOLIDATED',
        onOpenNew: () => {},
        moreOpen: true,
      })
    );
    expect(drawerHtml).toContain('Novo lançamento');
    expect(drawerHtml).toContain('Pessoal · CPF');
    expect(drawerHtml).toContain('Empresa · CNPJ');
    expect(drawerHtml).toContain('Contas bancárias');
    expect(drawerHtml).toContain('Boletos e contas');
    expect(drawerHtml).toContain('Configurações');
  });

  it('6. ReportsView e InvestmentSummary usam grid compacto 2 colunas e painéis minimizáveis no mobile', () => {
    installViewportMock(true);

    const reportsHtml = renderToStaticMarkup(
      React.createElement(ReportsView, {
        transactions: sampleTransactions,
        accounts: sampleAccounts,
        boletos: sampleBoletos,
        debts: [],
        assets: [],
        creditCards: [sampleCard],
        scope: 'CONSOLIDATED',
        period: '2026-11',
      })
    );
    expect(reportsHtml).toContain('grid-cols-2 lg:grid-cols-4');
    expect(reportsHtml).toContain('Fluxo mensal');
    expect(reportsHtml).toContain('Origens de receita');
    expect(reportsHtml).toContain('CPF vs CNPJ');

    const invHtml = renderToStaticMarkup(
      React.createElement(InvestmentSummary, {
        summary: {
          initialAmount: 10000,
          totalContributions: 0,
          investedValue: 10000,
          grossValue: 11200,
          grossProfit: 1200,
          netValue: 10990,
          netProfit: 990,
          cdi100GrossValue: 11050,
          cdi100GrossProfit: 1050,
          differenceVsCdiGross: 150,
          cumulativeYieldPct: 9.9,
          tax: {
            days: 365,
            irRate: 0.175,
            irAmount: 210,
            iofRate: 0,
            iofAmount: 0,
            totalTax: 210,
            taxExempt: false,
            netProfit: 990,
            note: 'IR regressivo estimado.',
          },
          timeline: [],
        },
        assets: [],
        isProjection: false,
        cdiPercentage: 115,
        productLabel: 'CDB',
        theme: 'light',
        onGoToSimulator: () => {},
        onGoToComparator: () => {},
      })
    );
    expect(invHtml).toContain('grid-cols-2 md:grid-cols-4');
    expect(invHtml).toContain('Composição');
    expect(invHtml).toContain('Comparativo CDI');
  });
});
