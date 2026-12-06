import * as XLSX from 'xlsx';
import type {
  Account,
  Asset,
  Boleto,
  CategoryBudget,
  CreditCard,
  Debt,
  EntityScope,
  Transaction,
} from '../types';
import type { SalaryDataset } from '../types-sub/salary';
import { sanitizeCellForSheet } from '../utils/sheetGuard';
import { todayLocal } from '../utils/dateLocal';
import { fromCents, getTransactionAmountCents } from '../domain/money/money';
import {
  createNewSpreadsheet,
  LoadedSheetRangeData,
} from './googleSheetsEditorService';
import type { FinancialSheetModuleKey } from './sheetsSyncStorage';

export interface FinancialDatasetForSheets {
  accounts: readonly Account[];
  transactions: readonly Transaction[];
  creditCards: readonly CreditCard[];
  boletos: readonly Boleto[];
  debts: readonly Debt[];
  assets: readonly Asset[];
  salaries?: SalaryDataset;
  budgets?: readonly CategoryBudget[];
}

export interface SheetModuleTemplateMeta {
  key: FinancialSheetModuleKey;
  label: string;
  description: string;
  defaultTabName: string;
  headers: string[];
}

export const SHEET_MODULE_TEMPLATES: SheetModuleTemplateMeta[] = [
  {
    key: 'TRANSACOES',
    label: 'Transações',
    description: 'Lançamentos completos compatíveis com sincronização bidirecional.',
    defaultTabName: 'Transacoes',
    headers: [
      'ID',
      'Data',
      'Descrição',
      'Categoria',
      'Valor',
      'ID_Cartao',
      'ID_Conta',
      'Status',
      'Atualizado_Em',
      'Titularidade',
      'Direcao',
    ],
  },
  {
    key: 'CONTAS',
    label: 'Contas bancárias',
    description: 'Saldos, bancos e instituições com separação CPF/CNPJ.',
    defaultTabName: 'Contas',
    headers: ['ID', 'Titularidade', 'Banco', 'Código', 'Conta', 'Tipo', 'Saldo Atual', 'Saldo Inicial'],
  },
  {
    key: 'CARTOES',
    label: 'Cartões de crédito',
    description: 'Cartões cadastrados, limites, fechamento e vencimento.',
    defaultTabName: 'Cartoes',
    headers: ['ID', 'Titularidade', 'Banco', 'Cartão', 'Final', 'Limite', 'Fechamento', 'Vencimento', 'Status'],
  },
  {
    key: 'FATURAS',
    label: 'Faturas e lançamentos de cartão',
    description: 'Compras à vista, parcelas, encargos e pagamentos de fatura.',
    defaultTabName: 'Faturas',
    headers: ['ID', 'Titularidade', 'Cartão', 'Compra', 'Lançamento', 'Ciclo', 'Descrição', 'Categoria', 'Valor', 'Status'],
  },
  {
    key: 'SALARIOS',
    label: 'Salários e Rendas',
    description: 'Fontes pagadoras, competências e valores recebidos.',
    defaultTabName: 'Salarios',
    headers: ['ID', 'Competência', 'Fonte', 'Bruto', 'Líquido', 'Recebido em', 'Status'],
  },
  {
    key: 'RECEITAS',
    label: 'Receitas',
    description: 'Entradas confirmadas e previstas filtradas por titularidade.',
    defaultTabName: 'Receitas',
    headers: ['ID', 'Titularidade', 'Data', 'Descrição', 'Categoria', 'Conta', 'Valor', 'Status'],
  },
  {
    key: 'DESPESAS',
    label: 'Despesas',
    description: 'Saídas confirmadas e previstas filtradas por titularidade.',
    defaultTabName: 'Despesas',
    headers: ['ID', 'Titularidade', 'Data', 'Descrição', 'Categoria', 'Conta', 'Valor', 'Status'],
  },
  {
    key: 'BOLETOS',
    label: 'Boletos e contas',
    description: 'Contas a pagar, beneficiários, vencimentos e situação.',
    defaultTabName: 'Boletos',
    headers: ['ID', 'Titularidade', 'Beneficiário', 'Vencimento', 'Valor', 'Categoria', 'Status', 'Pago em'],
  },
  {
    key: 'DIVIDAS',
    label: 'Dívidas e compromissos',
    description: 'Saldos devedores, credores e parcelas.',
    defaultTabName: 'Dividas',
    headers: ['ID', 'Titularidade', 'Credor', 'Descrição', 'Valor Original', 'Saldo Devedor', 'Status'],
  },
  {
    key: 'INVESTIMENTOS',
    label: 'Investimentos e Patrimônio',
    description: 'Ativos, reservas e aplicações por titularidade.',
    defaultTabName: 'Investimentos',
    headers: ['ID', 'Titularidade', 'Tipo', 'Instituição', 'Descrição', 'Valor Atual', 'Data Avaliação'],
  },
  {
    key: 'PLANEJAMENTO',
    label: 'Planejamento 50/30/20',
    description: 'Metas e limites por categoria de gasto.',
    defaultTabName: 'Planejamento',
    headers: ['ID', 'Escopo', 'Categoria', 'Limite (R$)', 'Atualizado Em'],
  },
  {
    key: 'RELATORIOS',
    label: 'Relatórios consolidados',
    description: 'Resumo gerencial CPF vs CNPJ de receitas, despesas e saldo.',
    defaultTabName: 'Relatorios',
    headers: ['Escopo', 'Receitas Confirmadas', 'Despesas Confirmadas', 'Saldo Líquido', 'Qtd Lançamentos'],
  },
];

function filterByEntity<T extends { entityId: 'CPF' | 'CNPJ' }>(
  items: readonly T[],
  entityFilter: EntityScope
): T[] {
  if (entityFilter === 'CONSOLIDATED') return [...items];
  return items.filter((item) => item.entityId === entityFilter);
}

export function buildModuleMatrix(
  moduleKey: FinancialSheetModuleKey,
  dataset: FinancialDatasetForSheets,
  entityFilter: EntityScope = 'CONSOLIDATED'
): { tabTitle: string; headers: string[]; rows: (string | number)[][] } {
  const tpl =
    SHEET_MODULE_TEMPLATES.find((t) => t.key === moduleKey) || SHEET_MODULE_TEMPLATES[0];

  const scopedTx = filterByEntity(dataset.transactions, entityFilter);
  const scopedAcc = filterByEntity(dataset.accounts, entityFilter);
  const scopedCards = filterByEntity(dataset.creditCards, entityFilter);
  const scopedBoletos = filterByEntity(dataset.boletos, entityFilter);
  const scopedDebts = filterByEntity(dataset.debts, entityFilter);
  const scopedAssets = filterByEntity(dataset.assets, entityFilter);

  let rows: (string | number)[][] = [];

  switch (moduleKey) {
    case 'TRANSACOES':
      rows = scopedTx.map((t) => [
        t.id,
        t.date,
        t.description,
        t.category,
        Number((t.direction === 'EXPENSE' ? t.amount : -t.amount).toFixed(2)),
        t.creditCardId || '',
        t.accountId || '',
        t.status === 'CONFIRMED' ? 'paid' : t.status === 'PENDING' ? 'pending' : 'scheduled',
        t.purchaseDate || t.date,
        t.entityId,
        t.direction,
      ]);
      break;
    case 'CONTAS':
      rows = scopedAcc.map((a) => [
        a.id,
        a.entityId,
        a.institutionName,
        a.bankCode || '',
        a.accountName,
        a.accountType,
        a.balance,
        a.openingBalance,
      ]);
      break;
    case 'CARTOES':
      rows = scopedCards.map((c) => [
        c.id,
        c.entityId,
        c.institutionName,
        c.cardName,
        c.last4,
        c.limit,
        c.closingDay,
        c.dueDay,
        c.status,
      ]);
      break;
    case 'FATURAS': {
      const cardNames = new Map(dataset.creditCards.map((c) => [c.id, c.cardName]));
      rows = scopedTx
        .filter((t) => Boolean(t.creditCardId))
        .map((t) => [
          t.id,
          t.entityId,
          cardNames.get(t.creditCardId!) || t.account,
          t.purchaseDate || t.date,
          t.postingDate || t.date,
          t.billingCycleYm || t.date.slice(0, 7),
          t.description,
          t.category,
          fromCents(getTransactionAmountCents(t)),
          t.status,
        ]);
      break;
    }
    case 'SALARIOS': {
      const sources = new Map(
        (dataset.salaries?.sources || []).map((s) => [s.id, s.name])
      );
      rows = (dataset.salaries?.records || []).map((r) => [
        r.id,
        r.referenceMonth || `${r.year}-${String(r.month).padStart(2, '0')}`,
        sources.get(r.sourceId) || r.sourceId,
        r.grossAmountCents != null ? fromCents(r.grossAmountCents) : (r.grossAmount ?? 0),
        r.amountCents != null ? fromCents(r.amountCents) : (r.amount ?? 0),
        r.paymentDate || '',
        r.status,
      ]);
      break;
    }
    case 'RECEITAS':
      rows = scopedTx
        .filter((t) => t.direction === 'INCOME')
        .map((t) => [
          t.id,
          t.entityId,
          t.date,
          t.description,
          t.category,
          t.account,
          fromCents(getTransactionAmountCents(t)),
          t.status,
        ]);
      break;
    case 'DESPESAS':
      rows = scopedTx
        .filter((t) => t.direction === 'EXPENSE')
        .map((t) => [
          t.id,
          t.entityId,
          t.date,
          t.description,
          t.category,
          t.account,
          fromCents(getTransactionAmountCents(t)),
          t.status,
        ]);
      break;
    case 'BOLETOS':
      rows = scopedBoletos.map((b) => [
        b.id,
        b.entityId,
        b.beneficiario,
        b.vencimento,
        b.valorOriginal,
        b.category,
        b.status,
        b.paidAt || '',
      ]);
      break;
    case 'DIVIDAS':
      rows = scopedDebts.map((d) => [
        d.id,
        d.entityId,
        d.creditorName,
        d.description,
        d.originalAmount,
        d.outstandingAmount,
        d.status,
      ]);
      break;
    case 'INVESTIMENTOS':
      rows = scopedAssets.map((a) => [
        a.id,
        a.entityId,
        a.assetType,
        a.institutionName,
        a.description,
        a.currentValue,
        a.valuationDate,
      ]);
      break;
    case 'PLANEJAMENTO':
      rows = (dataset.budgets || [])
        .filter((b) =>
          entityFilter === 'CONSOLIDATED' ? true : b.entityScope === entityFilter
        )
        .map((b) => [b.id, b.entityScope, b.category, b.limitAmount, b.updatedAt]);
      break;
    case 'RELATORIOS': {
      const scopes: Array<'CPF' | 'CNPJ'> =
        entityFilter === 'CONSOLIDATED' ? ['CPF', 'CNPJ'] : [entityFilter];
      rows = scopes.map((sc) => {
        const list = dataset.transactions.filter(
          (t) => t.entityId === sc && t.status === 'CONFIRMED' && !t.isInternalTransfer && !t.isCardBillPayment
        );
        const inc = list
          .filter((t) => t.direction === 'INCOME')
          .reduce((acc, t) => acc + fromCents(getTransactionAmountCents(t)), 0);
        const exp = list
          .filter((t) => t.direction === 'EXPENSE')
          .reduce((acc, t) => acc + fromCents(getTransactionAmountCents(t)), 0);
        return [
          sc,
          Number(inc.toFixed(2)),
          Number(exp.toFixed(2)),
          Number((inc - exp).toFixed(2)),
          list.length,
        ];
      });
      break;
    }
  }

  return {
    tabTitle: tpl.defaultTabName,
    headers: tpl.headers.map((h) => String(sanitizeCellForSheet(h))),
    rows: rows.map((row) => row.map((cell) => sanitizeCellForSheet(cell))),
  };
}

export function exportModuleToXlsxBytes(
  moduleKey: FinancialSheetModuleKey,
  dataset: FinancialDatasetForSheets,
  entityFilter: EntityScope = 'CONSOLIDATED'
): { bytes: Uint8Array; fileName: string; rowCount: number } {
  const { tabTitle, headers, rows } = buildModuleMatrix(
    moduleKey,
    dataset,
    entityFilter
  );
  const aoa = [headers, ...rows];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, tabTitle.slice(0, 31));
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return {
    bytes: new Uint8Array(out),
    fileName: `SavioFinancas_${tabTitle}_${entityFilter}_${todayLocal()}.xlsx`,
    rowCount: rows.length,
  };
}

export async function createPopulatedModuleSpreadsheet(
  token: string,
  params: {
    moduleKey: FinancialSheetModuleKey;
    dataset: FinancialDatasetForSheets;
    entityFilter: EntityScope;
    title?: string;
    folderId?: string;
  }
): Promise<{ spreadsheetId: string; spreadsheetUrl: string; rowCount: number }> {
  const { tabTitle, headers, rows } = buildModuleMatrix(
    params.moduleKey,
    params.dataset,
    params.entityFilter
  );
  const created = await createNewSpreadsheet(token, {
    title:
      params.title?.trim() ||
      `Sávio Finanças · ${tabTitle} (${params.entityFilter}) · ${todayLocal()}`,
    tabs: [{ title: tabTitle, headers }],
    folderId: params.folderId,
  });

  if (rows.length > 0) {
    const { batchUpdateSheetRanges } = await import('./googleSheetsEditorService');
    await batchUpdateSheetRanges(token, {
      spreadsheetId: created.spreadsheetId,
      updates: [
        {
          tabTitle,
          rangeA1: `A2`,
          values: rows,
        },
      ],
    });
  }

  return {
    spreadsheetId: created.spreadsheetId,
    spreadsheetUrl: created.spreadsheetUrl,
    rowCount: rows.length,
  };
}

export interface SheetIntegrityAuditReport {
  checkedAt: string;
  totalSheetRows: number;
  formulaSecurityAlerts: string[];
  duplicateIdsInSheet: string[];
  entityScopeWarnings: string[];
  invalidValueCells: string[];
  appTransactionCount: number;
  appConfirmedNetAmount: number;
  sheetNumericSum: number;
  passed: boolean;
}

export function runSheetIntegrityAudit(params: {
  dataset: FinancialDatasetForSheets;
  loadedRange: LoadedSheetRangeData | null;
  entityFilter: EntityScope;
}): SheetIntegrityAuditReport {
  const formulaSecurityAlerts: string[] = [];
  const duplicateIdsInSheet: string[] = [];
  const entityScopeWarnings: string[] = [];
  const invalidValueCells: string[] = [];
  const seenIds = new Set<string>();
  let sheetNumericSum = 0;

  if (params.loadedRange) {
    formulaSecurityAlerts.push(...params.loadedRange.warnings);

    // Inspect data rows (skipping header row index 0)
    params.loadedRange.rows.slice(1).forEach((row) => {
      const idCell = row.cells[0]?.displayValue.trim();
      if (idCell) {
        if (seenIds.has(idCell)) {
          duplicateIdsInSheet.push(idCell);
        }
        seenIds.add(idCell);
      }

      row.cells.forEach((cell) => {
        if (cell.securityWarning) {
          formulaSecurityAlerts.push(`${cell.a1Ref}: ${cell.securityWarning}`);
        }
        const upperVal = cell.displayValue.trim().toUpperCase();
        if (
          params.entityFilter !== 'CONSOLIDATED' &&
          (upperVal === 'CPF' || upperVal === 'CNPJ') &&
          upperVal !== params.entityFilter
        ) {
          entityScopeWarnings.push(
            `Linha ${row.rowNumber1Based}: titularidade ${upperVal} diverge do filtro ${params.entityFilter}.`
          );
        }
        if (cell.col1Based === 5 && cell.displayValue.trim()) {
          const parsed = Number(
            cell.displayValue
              .replace(/R\$/gi, '')
              .replace(/\s+/g, '')
              .replace(/\./g, '')
              .replace(',', '.')
          );
          if (!Number.isFinite(parsed)) {
            invalidValueCells.push(`${cell.a1Ref}: valor "${cell.displayValue}" não numérico`);
          } else {
            sheetNumericSum += parsed;
          }
        }
      });
    });
  }

  const scopedConfirmed = filterByEntity(params.dataset.transactions, params.entityFilter).filter(
    (t) => t.status === 'CONFIRMED' && !t.isInternalTransfer && !t.isCardBillPayment
  );

  const appConfirmedNetAmount = scopedConfirmed.reduce((acc, t) => {
    const val = fromCents(getTransactionAmountCents(t));
    return acc + (t.direction === 'INCOME' ? val : -val);
  }, 0);

  return {
    checkedAt: new Date().toISOString(),
    totalSheetRows: Math.max(0, (params.loadedRange?.rows.length || 0) - 1),
    formulaSecurityAlerts: Array.from(new Set(formulaSecurityAlerts)),
    duplicateIdsInSheet: Array.from(new Set(duplicateIdsInSheet)),
    entityScopeWarnings,
    invalidValueCells,
    appTransactionCount: scopedConfirmed.length,
    appConfirmedNetAmount: Number(appConfirmedNetAmount.toFixed(2)),
    sheetNumericSum: Number(sheetNumericSum.toFixed(2)),
    passed:
      formulaSecurityAlerts.length === 0 &&
      duplicateIdsInSheet.length === 0 &&
      entityScopeWarnings.length === 0 &&
      invalidValueCells.length === 0,
  };
}
