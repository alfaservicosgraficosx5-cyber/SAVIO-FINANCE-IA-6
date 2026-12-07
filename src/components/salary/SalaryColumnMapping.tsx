import React, { useMemo } from 'react';
import {
  CheckCircle2,
  GitCompare,
  Save,
  SlidersHorizontal,
} from 'lucide-react';
import {
  MONTHS_PT_SHORT,
  SALARY_CATEGORY_LABELS,
  SALARY_STATUS_LABELS,
  type SalaryCategory,
  type SalaryRecordStatus,
} from '../../types-sub/salary';
import type {
  ParsedSalaryGridResult,
  SalarySheetColumnMapping,
  SalarySheetFormat,
} from '../../types-sub/salarySheet';
import { indexToColumnLetters, validateSalaryColumnMapping } from '../../domain/salary/SalarySpreadsheetValidator';
import { formatarValor } from '../../utils/formatters';

interface SalaryColumnMappingProps {
  headerCells: string[];
  colCount: number;
  rowCount: number;
  mapping: SalarySheetColumnMapping;
  parsed: ParsedSalaryGridResult;
  saving?: boolean;
  onChangeMapping: (updater: (prev: SalarySheetColumnMapping) => SalarySheetColumnMapping) => void;
  onSaveConfig: () => void;
  onCheckAndCompareNow?: () => void;
}

export const SalaryColumnMapping: React.FC<SalaryColumnMappingProps> = ({
  headerCells,
  colCount,
  rowCount,
  mapping,
  parsed,
  saving = false,
  onChangeMapping,
  onSaveConfig,
  onCheckAndCompareNow,
}) => {
  const columnOptions = useMemo(
    () =>
      Array.from({ length: Math.max(colCount, 1) }).map((_, idx) => ({
        idx,
        label: `${indexToColumnLetters(idx)}${headerCells[idx] ? ` — ${headerCells[idx]}` : ''}`,
      })),
    [colCount, headerCells]
  );

  const validation = useMemo(() => validateSalaryColumnMapping(mapping), [mapping]);
  const nonNullPreviewRows = useMemo(
    () => parsed.parsedRows.filter((r) => r.amount !== null).slice(0, 6),
    [parsed.parsedRows]
  );

  return (
    <div className="sf-card p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h4 className="font-display text-sm sm:text-base font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
            <SlidersHorizontal size={16} className="text-blue-600 dark:text-blue-300" />
            Mapeamento de Colunas e Estrutura
          </h4>
          <p className="text-xs text-[#64748B] dark:text-slate-300">
            Ajuste manualmente caso a planilha tenha layout diferente. O mapeamento salvo será reutilizado nas próximas verificações.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-[#E2E8F0] dark:border-slate-700 p-1 bg-[#F8FAFC] dark:bg-slate-900 shrink-0">
          {(['horizontal', 'vertical'] as SalarySheetFormat[]).map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => onChangeMapping((prev) => ({ ...prev, format: fmt }))}
              className={`min-h-9 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                mapping.format === fmt
                  ? 'bg-[#061E3E] dark:bg-blue-600 text-white'
                  : 'text-[#64748B] dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              {fmt === 'horizontal' ? 'Horizontal (Meses A..Z)' : 'Vertical (Mês + Valor)'}
            </button>
          ))}
        </div>
      </div>

      {/* Intervalo de linhas e cabeçalho */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div>
          <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-300 mb-1">
            Linha cabeçalho (1+)
          </label>
          <input
            type="number"
            min={1}
            max={Math.max(1, rowCount)}
            value={mapping.headerRowIndex + 1}
            onChange={(e) => {
              const hr = Math.max(0, Number(e.target.value) - 1);
              onChangeMapping((prev) => ({
                ...prev,
                headerRowIndex: hr,
                startRowIndex: Math.max(prev.startRowIndex, hr + 1),
              }));
            }}
            className="w-full min-h-10 px-3 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 text-xs font-semibold text-[#0F172A] dark:text-white"
          />
        </div>

        <div>
          <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-300 mb-1">
            Linha inicial dados
          </label>
          <input
            type="number"
            min={1}
            max={Math.max(1, rowCount)}
            value={mapping.startRowIndex + 1}
            onChange={(e) =>
              onChangeMapping((prev) => ({
                ...prev,
                startRowIndex: Math.max(0, Number(e.target.value) - 1),
              }))
            }
            className="w-full min-h-10 px-3 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 text-xs font-semibold text-[#0F172A] dark:text-white"
          />
        </div>

        <div>
          <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-300 mb-1">
            Linha final (opcional)
          </label>
          <input
            type="number"
            min={1}
            max={Math.max(1, rowCount)}
            value={mapping.endRowIndex !== undefined ? mapping.endRowIndex + 1 : ''}
            placeholder={String(rowCount)}
            onChange={(e) =>
              onChangeMapping((prev) => ({
                ...prev,
                endRowIndex: e.target.value ? Math.max(0, Number(e.target.value) - 1) : undefined,
              }))
            }
            className="w-full min-h-10 px-3 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 text-xs font-semibold text-[#0F172A] dark:text-white"
          />
        </div>

        <label className="flex items-center gap-2 pt-5 text-xs font-semibold text-[#0F172A] dark:text-white cursor-pointer">
          <input
            type="checkbox"
            checked={mapping.ignoreTotalRows}
            onChange={(e) =>
              onChangeMapping((prev) => ({ ...prev, ignoreTotalRows: e.target.checked }))
            }
            className="rounded"
          />
          Excluir linhas de total/média
        </label>
      </div>

      {/* Campos principais */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-300 mb-1">
            Fonte de renda / Descrição *
          </label>
          <select
            value={mapping.sourceNameCol}
            onChange={(e) =>
              onChangeMapping((prev) => ({ ...prev, sourceNameCol: Number(e.target.value) }))
            }
            className="w-full min-h-10 px-3 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 text-xs font-semibold text-[#0F172A] dark:text-white"
          >
            <option value={-1}>Não usar</option>
            {columnOptions.map((c) => (
              <option key={c.idx} value={c.idx}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-300 mb-1">
            Instituição (opcional)
          </label>
          <select
            value={mapping.institutionCol}
            onChange={(e) =>
              onChangeMapping((prev) => ({ ...prev, institutionCol: Number(e.target.value) }))
            }
            className="w-full min-h-10 px-3 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 text-xs font-semibold text-[#0F172A] dark:text-white"
          >
            <option value={-1}>Mesma da Fonte de renda</option>
            {columnOptions.map((c) => (
              <option key={c.idx} value={c.idx}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-300 mb-1">
            Coluna de Ano
          </label>
          <select
            value={mapping.yearCol}
            onChange={(e) =>
              onChangeMapping((prev) => ({ ...prev, yearCol: Number(e.target.value) }))
            }
            className="w-full min-h-10 px-3 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 text-xs font-semibold text-[#0F172A] dark:text-white"
          >
            <option value={-1}>Usar ano fixo</option>
            {columnOptions.map((c) => (
              <option key={c.idx} value={c.idx}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        {mapping.yearCol < 0 ? (
          <div>
            <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-300 mb-1">
              Ano fixo de referência
            </label>
            <input
              type="number"
              min={2000}
              max={2100}
              value={mapping.fixedYear || new Date().getFullYear()}
              onChange={(e) =>
                onChangeMapping((prev) => ({
                  ...prev,
                  fixedYear: Number(e.target.value) || new Date().getFullYear(),
                }))
              }
              className="w-full min-h-10 px-3 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 text-xs font-semibold text-[#0F172A] dark:text-white"
            />
          </div>
        ) : (
          <div>
            <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-300 mb-1">
              Categoria (coluna ou padrão)
            </label>
            <select
              value={mapping.categoryCol}
              onChange={(e) =>
                onChangeMapping((prev) => ({ ...prev, categoryCol: Number(e.target.value) }))
              }
              className="w-full min-h-10 px-3 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 text-xs font-semibold text-[#0F172A] dark:text-white"
            >
              <option value={-1}>Classificar automático / padrão</option>
              {columnOptions.map((c) => (
                <option key={c.idx} value={c.idx}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Campos opcionais: categoria padrão, situação, observações */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-300 mb-1">
            Categoria padrão (fallback)
          </label>
          <select
            value={mapping.defaultCategory || ''}
            onChange={(e) =>
              onChangeMapping((prev) => ({
                ...prev,
                defaultCategory: (e.target.value || undefined) as SalaryCategory | undefined,
              }))
            }
            className="w-full min-h-10 px-3 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 text-xs font-semibold text-[#0F172A] dark:text-white"
          >
            <option value="">Classificação inteligente pelo nome</option>
            {Object.entries(SALARY_CATEGORY_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-300 mb-1">
            Situação padrão / Coluna
          </label>
          <div className="flex gap-2">
            <select
              value={mapping.statusCol}
              onChange={(e) =>
                onChangeMapping((prev) => ({ ...prev, statusCol: Number(e.target.value) }))
              }
              className="flex-1 min-h-10 px-2.5 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 text-xs font-semibold text-[#0F172A] dark:text-white"
            >
              <option value={-1}>Padrão:</option>
              {columnOptions.map((c) => (
                <option key={c.idx} value={c.idx}>
                  {c.label}
                </option>
              ))}
            </select>
            <select
              value={mapping.defaultStatus}
              onChange={(e) =>
                onChangeMapping((prev) => ({
                  ...prev,
                  defaultStatus: e.target.value as SalaryRecordStatus,
                }))
              }
              className="flex-1 min-h-10 px-2.5 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 text-xs font-semibold text-[#0F172A] dark:text-white"
            >
              {Object.entries(SALARY_STATUS_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>
                  {lbl}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-300 mb-1">
            Observações (opcional)
          </label>
          <select
            value={mapping.notesCol}
            onChange={(e) =>
              onChangeMapping((prev) => ({ ...prev, notesCol: Number(e.target.value) }))
            }
            className="w-full min-h-10 px-3 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 text-xs font-semibold text-[#0F172A] dark:text-white"
          >
            <option value={-1}>Sem coluna de observações</option>
            {columnOptions.map((c) => (
              <option key={c.idx} value={c.idx}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Horizontal month mapping OR Vertical month+value */}
      {mapping.format === 'horizontal' ? (
        <div className="space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wide text-[#64748B] dark:text-slate-300">
            Mapeamento dos 12 meses (Janeiro a Dezembro)
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
            {MONTHS_PT_SHORT.map((mLabel, idx) => {
              const monthNum = idx + 1;
              const selectedCol = mapping.monthCols[monthNum] ?? -1;
              return (
                <div key={mLabel}>
                  <label className="block text-[10px] font-bold text-[#64748B] dark:text-slate-300 mb-0.5">
                    {mLabel}
                  </label>
                  <select
                    value={selectedCol}
                    onChange={(e) => {
                      const colVal = Number(e.target.value);
                      onChangeMapping((prev) => {
                        const nextMonthCols = { ...prev.monthCols };
                        if (colVal < 0) delete nextMonthCols[monthNum];
                        else nextMonthCols[monthNum] = colVal;
                        return { ...prev, monthCols: nextMonthCols };
                      });
                    }}
                    className="w-full min-h-9 px-2 py-1 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 text-[11px] font-semibold text-[#0F172A] dark:text-white"
                  >
                    <option value={-1}>—</option>
                    {columnOptions.map((c) => (
                      <option key={c.idx} value={c.idx}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-300 mb-1">
              Coluna de Mês *
            </label>
            <select
              value={mapping.monthCol}
              onChange={(e) =>
                onChangeMapping((prev) => ({ ...prev, monthCol: Number(e.target.value) }))
              }
              className="w-full min-h-10 px-3 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 text-xs font-semibold text-[#0F172A] dark:text-white"
            >
              <option value={-1}>Selecione...</option>
              {columnOptions.map((c) => (
                <option key={c.idx} value={c.idx}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-300 mb-1">
              Coluna de Valor *
            </label>
            <select
              value={mapping.valueCol}
              onChange={(e) =>
                onChangeMapping((prev) => ({ ...prev, valueCol: Number(e.target.value) }))
              }
              className="w-full min-h-10 px-3 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 text-xs font-semibold text-[#0F172A] dark:text-white"
            >
              <option value={-1}>Selecione...</option>
              {columnOptions.map((c) => (
                <option key={c.idx} value={c.idx}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Prévia rápida dos valores interpretados */}
      {nonNullPreviewRows.length > 0 && (
        <div className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-slate-900/70 border border-[#E2E8F0] dark:border-slate-700 space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wide text-[#64748B] dark:text-slate-300">
            Amostra interpretada com este mapeamento
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {nonNullPreviewRows.map((row, idx) => (
              <div
                key={`${row.stableKey}-${idx}`}
                className="p-2.5 rounded-lg bg-white dark:bg-[#111B50] border border-[#E2E8F0] dark:border-slate-700 text-xs"
              >
                <p className="font-bold text-[#0F172A] dark:text-white truncate">
                  {row.sourceName}
                </p>
                <div className="flex items-center justify-between text-[11px] text-[#64748B] dark:text-slate-300 mt-1">
                  <span>
                    {MONTHS_PT_SHORT[row.month - 1]}/{row.year} · {SALARY_CATEGORY_LABELS[row.category]}
                  </span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-300 tabular-nums">
                    {formatarValor(row.amount ?? 0, false)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {!validation.valid && (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-200 space-y-1">
          {validation.errors.map((err, i) => (
            <p key={i}>• {err}</p>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onSaveConfig}
          disabled={!validation.valid || saving}
          className="min-h-10 px-4 py-2 rounded-xl bg-[#059669] hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <Save size={14} />
          Salvar configuração da planilha
        </button>

        {onCheckAndCompareNow && (
          <button
            type="button"
            onClick={onCheckAndCompareNow}
            disabled={!validation.valid || saving}
            className="min-h-10 px-4 py-2 rounded-xl bg-[#061E3E] dark:bg-blue-600 hover:opacity-90 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <GitCompare size={14} />
            Comparar e gerar prévia de alterações
          </button>
        )}

        {validation.valid && (
          <span className="text-[11px] text-emerald-600 dark:text-emerald-300 font-semibold flex items-center gap-1">
            <CheckCircle2 size={13} /> Mapeamento válido
          </span>
        )}
      </div>
    </div>
  );
};
