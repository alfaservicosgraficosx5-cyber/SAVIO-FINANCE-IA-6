import React, { useMemo, useState } from 'react';
import { ChevronDown, Pencil } from 'lucide-react';
import type { Account, Transaction } from '../../types';
import { usePrivacy } from '../../contexts/PrivacyContext';
import { formatarValor } from '../../utils/formatters';
import { fromCents, getTransactionAmountCents } from '../../domain/money/money';
import { formatDateBR } from '../../utils/dateUtils';
import { isCardBillPaymentTransaction } from '../../domain/accounts/BalanceCalculator';
import { BankLogo } from '../BankLogo';

interface TransactionListProps {
  transactions: readonly Transaction[];
  accounts?: readonly Account[];
  title?: string;
  emptyMessage?: string;
  maxItems?: number;
  onEditTransaction?: (tx: Transaction) => void;
  action?: React.ReactNode;
}

export const TransactionList: React.FC<TransactionListProps> = ({
  transactions,
  accounts = [],
  title = 'Lançamentos',
  emptyMessage = 'Nenhuma movimentação encontrada para os filtros atuais.',
  maxItems,
  onEditTransaction,
  action,
}) => {
  const { hideValues } = usePrivacy();
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const visible = typeof maxItems === 'number' ? transactions.slice(0, maxItems) : transactions;
  const accountById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts]
  );

  const toggleRow = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="sf-card overflow-hidden">
      <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-[#E2E8F0] dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-sm sm:text-base font-bold text-[#0F172A] dark:text-white">
            {title}
          </h3>
          <p className="text-xs text-[#64748B] dark:text-slate-300">
            {transactions.length} registro{transactions.length !== 1 ? 's' : ''}
          </p>
        </div>
        {action}
      </div>

      {visible.length === 0 ? (
        <p className="p-6 text-center text-xs sm:text-sm text-[#64748B] dark:text-slate-300">
          {emptyMessage}
        </p>
      ) : (
        <>
          {/* Mobile View: Compact tap-to-expand cards */}
          <div className="md:hidden divide-y divide-[#F1F5F9] dark:divide-white/10">
            {visible.map((t) => {
              const val = fromCents(getTransactionAmountCents(t));
              const isBillPay = isCardBillPaymentTransaction(t);
              const acc = accountById.get(t.accountId);
              const bankName = acc?.institutionName || t.account.split('·')[0]?.trim() || 'Banco';
              const isExpanded = Boolean(expandedIds[t.id]);
              const statusLabel =
                t.status === 'CONFIRMED'
                  ? 'Confirmado'
                  : t.status === 'PENDING'
                    ? 'Pendente'
                    : t.status === 'PLANNED'
                      ? 'Planejado'
                      : 'Cancelado';
              return (
                <div key={t.id} className="min-w-0">
                  <button
                    type="button"
                    onClick={() => toggleRow(t.id)}
                    aria-expanded={isExpanded}
                    className="w-full min-h-[52px] text-left px-3.5 py-2.5 flex items-center justify-between gap-2.5 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors cursor-pointer"
                  >
                    <BankLogo
                      bankName={bankName}
                      bankCode={acc?.bankCode}
                      logoUrl={acc?.logoUrl}
                      size={32}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-[#0F172A] dark:text-white truncate">
                        {t.description}
                      </div>
                      <div className="text-[11px] text-[#64748B] dark:text-slate-300 mt-0.5 truncate">
                        {formatDateBR(t.date)} · {t.entityId}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`font-money text-sm font-bold ${
                          t.direction === 'INCOME'
                            ? 'text-[#059669] dark:text-[#10B981]'
                            : 'text-[#DC3545] dark:text-red-400'
                        }`}
                      >
                        {hideValues
                          ? formatarValor(val, true)
                          : `${t.direction === 'INCOME' ? '+ ' : '− '}${formatarValor(val, false)}`}
                      </span>
                      <ChevronDown
                        size={14}
                        strokeWidth={1.75}
                        className={`text-[#94A3B8] transition-transform duration-150 ${
                          isExpanded ? 'rotate-180' : ''
                        }`}
                      />
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="px-3.5 pb-3 pt-1.5 bg-[#F8FAFC] dark:bg-white/[0.03] border-t border-[#F1F5F9] dark:border-white/10 text-xs space-y-2">
                      <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                        <div>
                          <span className="text-[10px] uppercase tracking-wide text-[#64748B] dark:text-slate-400 block">
                            Categoria
                          </span>
                          <span className="font-semibold text-[#0F172A] dark:text-white">
                            {t.category}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase tracking-wide text-[#64748B] dark:text-slate-400 block">
                            Situação
                          </span>
                          <span className="font-semibold text-[#0F172A] dark:text-white">
                            {statusLabel}
                          </span>
                        </div>
                        <div className="col-span-2">
                          <span className="text-[10px] uppercase tracking-wide text-[#64748B] dark:text-slate-400 block">
                            Conta / Origem
                          </span>
                          <span className="font-medium text-[#0F172A] dark:text-slate-200">
                            {acc ? `${acc.institutionName} · ${acc.accountName}` : t.account} · {t.entityId}
                            {t.isInternalTransfer ? ' · Transferência interna' : ''}
                            {isBillPay ? ' · Pagamento de fatura' : ''}
                          </span>
                        </div>
                      </div>
                      {onEditTransaction && (
                        <button
                          type="button"
                          onClick={() => onEditTransaction(t)}
                          className="w-full min-h-[40px] px-3 rounded-xl border border-[#CBD5E1] dark:border-white/15 bg-white dark:bg-[#0B1252] text-xs font-semibold text-[#0F172A] dark:text-white flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Pencil size={13} /> Editar lançamento
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="bg-[#F8FAFC] dark:bg-white/5 text-[#64748B] dark:text-slate-300 border-b border-[#E2E8F0] dark:border-white/10">
                  <th className="py-3 px-5 font-semibold">Data</th>
                  <th className="py-3 px-5 font-semibold">Descrição</th>
                  <th className="py-3 px-5 font-semibold">Categoria</th>
                  <th className="py-3 px-5 font-semibold">Situação</th>
                  <th className="py-3 px-5 font-semibold text-right">Valor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9] dark:divide-white/10">
                {visible.map((t) => {
                  const val = fromCents(getTransactionAmountCents(t));
                  const isBillPay = isCardBillPaymentTransaction(t);
                  const acc = accountById.get(t.accountId);
                  const bankName = acc?.institutionName || t.account.split('·')[0]?.trim() || 'Banco';
                  const statusLabel =
                    t.status === 'CONFIRMED'
                      ? 'Confirmado'
                      : t.status === 'PENDING'
                        ? 'Pendente'
                        : t.status === 'PLANNED'
                          ? 'Planejado'
                          : 'Cancelado';
                  return (
                    <tr
                      key={t.id}
                      onClick={() => onEditTransaction?.(t)}
                      className={
                        onEditTransaction
                          ? 'hover:bg-slate-50 dark:hover:bg-white/5 transition-colors cursor-pointer'
                          : ''
                      }
                    >
                      <td className="py-3 px-5 text-[#64748B] dark:text-slate-300 whitespace-nowrap">
                        {formatDateBR(t.date)}
                      </td>
                      <td className="py-3 px-5 font-medium text-[#0F172A] dark:text-white">
                        <div className="flex items-center gap-2.5">
                          <BankLogo
                            bankName={bankName}
                            bankCode={acc?.bankCode}
                            logoUrl={acc?.logoUrl}
                            size={28}
                          />
                          <div className="min-w-0">
                            <div className="truncate">{t.description}</div>
                            <div className="text-[11px] text-[#64748B] dark:text-slate-300">
                              {acc ? `${acc.institutionName} · ${acc.accountName}` : t.account} · {t.entityId}
                              {t.isInternalTransfer ? ' · Transferência interna' : ''}
                              {isBillPay ? ' · Pagamento de fatura' : ''}
                              {t.reviewRequired ? ' · Revisar classificação' : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-5 text-[#0F172A] dark:text-slate-200">{t.category}</td>
                      <td className="py-3 px-5 text-[#64748B] dark:text-slate-300">{statusLabel}</td>
                      <td
                        className={`font-money py-3 px-5 text-right font-bold whitespace-nowrap ${
                          t.direction === 'INCOME'
                            ? 'text-[#059669] dark:text-[#10B981]'
                            : 'text-[#DC3545] dark:text-red-400'
                        }`}
                      >
                        {hideValues
                          ? formatarValor(val, true)
                          : `${t.direction === 'INCOME' ? '+ ' : '− '}${formatarValor(val, false)}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
