import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Columns,
  FileSpreadsheet,
  Filter,
  MousePointerClick,
  RefreshCw,
  Rows,
  Sparkles,
} from 'lucide-react';
import type {
  ParsedSalaryGridResult,
  SalarySheetColumnMapping,
} from '../../types-sub/salarySheet';
import { indexToColumnLetters } from '../../domain/salary/SalarySpreadsheetValidator';

interface SalarySheetPreviewProps {
  title: string;
  spreadsheetUrl: string;
  tabs: Array<{ sheetId?: number; title: string; rowCount?: number; columnCount?: number }>;
  selectedTabName: string;
  rangeInput: string;
  rawRows: string[][];
  parsed: ParsedSalaryGridResult;
  mapping: SalarySheetColumnMapping;
  loading?: boolean;
  onChangeTab: (tabName: string) => void;
  onChangeRangeInput: (nextRange: string) => void;
  onApplyRangeReload: () => void;
  onUpdateMapping: (updater: (prev: SalarySheetColumnMapping) => SalarySheetColumnMapping) => void;
}

export const SalarySheetPreview: React.FC<SalarySheetPreviewProps> = ({
  title,
  spreadsheetUrl,
  tabs,
  selectedTabName,
  rangeInput,
  rawRows,
  parsed,
  mapping,
  loading = false,
  onChangeTab,
  onChangeRangeInput,
  onApplyRangeReload,
  onUpdateMapping,
}) => {
  const [rangeClickStart, setRangeClickStart] = useState<{ r: number; c: number } | null>(null);
  const [maxPreviewRows, setMaxPreviewRows] = useState(28);

  const visibleRows = useMemo(
    () => parsed.cellMetaGrid.slice(0, maxPreviewRows),
    [parsed.cellMetaGrid, maxPreviewRows]
  );

  const maxCols = useMemo(
    () => Math.min(20, Math.max(parsed.colCount, 1)),
    [parsed.colCount]
  );

  const ignoredSet = useMemo(() => new Set(mapping.ignoredCols || []), [mapping.ignoredCols]);
  const excludedRowSet = useMemo(
    () => new Set(mapping.excludedRowIndexes || []),
    [mapping.excludedRowIndexes]
  );

  const handleCellSelectRange = (r: number, c: number) => {
    if (!rangeClickStart) {
      setRangeClickStart({ r, c });
      return;
    }
    const r1 = Math.min(rangeClickStart.r, r) + 1;
    const r2 = Math.max(rangeClickStart.r, r) + 1;
    const c1 = indexToColumnLetters(Math.min(rangeClickStart.c, c));
    const c2 = indexToColumnLetters(Math.max(rangeClickStart.c, c));
    const newA1 = `${c1}${r1}:${c2}${r2}`;
    onChangeRangeInput(newA1);
    onUpdateMapping((prev) => ({
      ...prev,
      rangeA1: newA1,
    }));
    setRangeClickStart(null);
  };

  const toggleIgnoreCol = (colIdx: number) => {
    onUpdateMapping((prev) => {
      const exists = prev.ignoredCols.includes(colIdx);
      return {
        ...prev,
        ignoredCols: exists
          ? prev.ignoredCols.filter((c) => c !== colIdx)
          : [...prev.ignoredCols, colIdx],
      };
    });
  };

  const toggleExcludeRow = (rowIdx: number) => {
    onUpdateMapping((prev) => {
      const exists = prev.excludedRowIndexes.includes(rowIdx);
      return {
        ...prev,
        excludedRowIndexes: exists
          ? prev.excludedRowIndexes.filter((r) => r !== rowIdx)
          : [...prev.excludedRowIndexes, rowIdx],
      };
    });
  };

  return (
    <div className="sf-card p-4 sm:p-5 space-y-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <FileSpreadsheet size={18} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
            <h4 className="font-display text-sm sm:text-base font-bold text-[#0F172A] dark:text-white truncate">
              {title}
            </h4>
            <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-200 border border-blue-200 dark:border-blue-800">
              {parsed.detectedFormat === 'horizontal' ? 'Formato Horizontal (Jan–Dez)' : 'Formato Vertical'}
            </span>
          </div>
          <p className="text-xs text-[#64748B] dark:text-slate-300 mt-0.5">
            {rawRows.length} linha(s) × {parsed.colCount} coluna(s) lidas · Clique em 2 células para selecionar intervalo visualmente ou edite abaixo.
          </p>
        </div>

        <a
          href={spreadsheetUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-semibold text-blue-600 dark:text-blue-300 hover:underline self-start md:self-center shrink-0"
        >
          Abrir original no Drive
        </a>
      </div>

      {/* Aba + Intervalo A1 + Linhas */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wide text-[#64748B] dark:text-slate-300 mb-1">
            Aba da planilha
          </label>
          <select
            aria-label="Selecionar aba da planilha"
            value={selectedTabName}
            onChange={(e) => onChangeTab(e.target.value)}
            disabled={loading}
            className="w-full min-h-10 px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 text-xs font-semibold text-[#0F172A] dark:text-white"
          >
            {tabs.map((tab) => (
              <option key={tab.title} value={tab.title}>
                {tab.title}
                {tab.rowCount ? ` (${tab.rowCount} linhas)` : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2">
          <label className="block text-[11px] font-bold uppercase tracking-wide text-[#64748B] dark:text-slate-300 mb-1">
            Intervalo A1 (opcional — vazio lê toda a área preenchida)
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={rangeInput}
              onChange={(e) => onChangeRangeInput(e.target.value)}
              placeholder="Ex.: A1:O24"
              className="flex-1 min-h-10 px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 text-xs font-semibold text-[#0F172A] dark:text-white"
            />
            <button
              type="button"
              onClick={onApplyRangeReload}
              disabled={loading}
              className="min-h-10 px-3.5 py-2 rounded-xl bg-[#061E3E] dark:bg-blue-600 hover:opacity-90 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              Ler intervalo
            </button>
          </div>
        </div>

        <div className="flex items-end gap-2">
          <button
            type="button"
            onClick={() => {
              setRangeClickStart(null);
              onChangeRangeInput('');
              onUpdateMapping((prev) => ({ ...prev, rangeA1: '' }));
            }}
            className="w-full min-h-10 px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-[#0F172A] dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Ler aba inteira
          </button>
        </div>
      </div>

      {/* Legenda de reconhecimento */}
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#64748B] dark:text-slate-300">
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800">
          <Sparkles size={12} /> Moeda/Número
        </span>
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800">
          fx Fórmula
        </span>
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-200 border border-red-200 dark:border-red-800">
          <AlertTriangle size={12} /> Erro de fórmula
        </span>
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
          Vazio (não vira R$ 0,00)
        </span>
        {rangeClickStart && (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-200 font-bold">
            <MousePointerClick size={12} />
            Início em {indexToColumnLetters(rangeClickStart.c)}
            {rangeClickStart.r + 1}: clique na célula final...
          </span>
        )}
      </div>

      {/* Tabela responsiva da prévia */}
      <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-700 overflow-x-auto max-h-[420px]">
        <table className="w-full border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-900">
            <tr>
              <th className="p-2 border-b border-r border-[#E2E8F0] dark:border-slate-700 text-left text-[11px] font-bold text-[#64748B] dark:text-slate-300 whitespace-nowrap">
                Linha
              </th>
              {Array.from({ length: maxCols }).map((_, cIdx) => {
                const colLetter = indexToColumnLetters(cIdx);
                const isIgnored = ignoredSet.has(cIdx);
                return (
                  <th
                    key={cIdx}
                    className={`p-1.5 border-b border-r border-[#E2E8F0] dark:border-slate-700 text-left whitespace-nowrap ${
                      isIgnored
                        ? 'bg-slate-200/80 dark:bg-slate-800/80 text-slate-400 line-through'
                        : 'text-[#0F172A] dark:text-white'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleIgnoreCol(cIdx)}
                      title={
                        isIgnored
                          ? `Coluna ${colLetter} ignorada (clique para incluir)`
                          : `Clique para ignorar coluna ${colLetter}`
                      }
                      className="flex items-center gap-1 font-bold hover:text-blue-600 dark:hover:text-blue-300 cursor-pointer"
                    >
                      <Columns size={11} />
                      <span>{colLetter}</span>
                      {isIgnored && <span className="text-[10px]">(ign.)</span>}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((rowCells, rIdx) => {
              const isHeader = mapping.headerRowIndex === rIdx;
              const isExcluded = excludedRowSet.has(rIdx);
              const isBeforeData = rIdx < mapping.startRowIndex && !isHeader;
              const isAfterEnd =
                mapping.endRowIndex !== undefined && rIdx > mapping.endRowIndex;

              return (
                <tr
                  key={rIdx}
                  className={
                    isHeader
                      ? 'bg-blue-50/80 dark:bg-blue-950/40 font-bold'
                      : isExcluded || isBeforeData || isAfterEnd
                        ? 'bg-slate-100/70 dark:bg-slate-900/60 opacity-60'
                        : 'bg-white dark:bg-[#0B1240]/40 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }
                >
                  <td className="p-1.5 border-b border-r border-[#E2E8F0] dark:border-slate-700 whitespace-nowrap">
                    <div className="flex items-center gap-1">
                      <span className="font-mono text-[11px] text-[#64748B] dark:text-slate-300 w-5">
                        {rIdx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateMapping((prev) => ({
                            ...prev,
                            headerRowIndex: rIdx,
                            startRowIndex: Math.max(prev.startRowIndex, rIdx + 1),
                          }))
                        }
                        title="Definir como linha do cabeçalho"
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                          isHeader
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-blue-100 dark:hover:bg-blue-900'
                        }`}
                      >
                        Cab.
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleExcludeRow(rIdx)}
                        title={isExcluded ? 'Incluir linha' : 'Excluir linha (ex.: total)'}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                          isExcluded
                            ? 'bg-red-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:bg-red-100 dark:hover:bg-red-900'
                        }`}
                      >
                        {isExcluded ? 'Excl.' : '×'}
                      </button>
                    </div>
                  </td>
                  {Array.from({ length: maxCols }).map((_, cIdx) => {
                    const cell = rowCells[cIdx];
                    const isIgnored = ignoredSet.has(cIdx);
                    const isAnchor =
                      rangeClickStart?.r === rIdx && rangeClickStart?.c === cIdx;

                    let cellTone = 'text-[#0F172A] dark:text-white';
                    if (cell?.kind === 'error') {
                      cellTone = 'text-red-700 dark:text-red-300 bg-red-50/70 dark:bg-red-950/50 font-bold';
                    } else if (cell?.kind === 'formula') {
                      cellTone = 'text-indigo-700 dark:text-indigo-200';
                    } else if (cell?.kind === 'currency' || cell?.kind === 'number') {
                      cellTone = 'text-emerald-700 dark:text-emerald-300 font-semibold tabular-nums';
                    } else if (!cell || cell.kind === 'empty') {
                      cellTone = 'text-slate-400 dark:text-slate-500 italic';
                    }

                    return (
                      <td
                        key={cIdx}
                        onClick={() => handleCellSelectRange(rIdx, cIdx)}
                        title={
                          cell?.rawFormula
                            ? `Fórmula: ${cell.rawFormula}`
                            : cell?.displayValue || 'Célula vazia'
                        }
                        className={`p-1.5 border-b border-r border-[#E2E8F0] dark:border-slate-700 whitespace-nowrap max-w-[180px] truncate cursor-pointer ${cellTone} ${
                          isIgnored ? 'opacity-35 line-through' : ''
                        } ${isAnchor ? 'ring-2 ring-amber-500 bg-amber-50 dark:bg-amber-950/40' : ''}`}
                      >
                        {cell?.displayValue ? (
                          <span>
                            {cell.rawFormula ? <span className="mr-1 text-[10px] opacity-75">fx</span> : null}
                            {cell.displayValue}
                          </span>
                        ) : (
                          <span className="text-[10px]">—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {parsed.cellMetaGrid.length > maxPreviewRows && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setMaxPreviewRows((n) => n + 25)}
            className="min-h-9 px-4 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 text-xs font-semibold text-[#0F172A] dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer flex items-center gap-1.5"
          >
            <Rows size={13} />
            Mostrar mais linhas ({maxPreviewRows} de {parsed.cellMetaGrid.length})
          </button>
        </div>
      )}

      {/* Avisos de parsing */}
      {parsed.warnings.length > 0 && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 space-y-1">
          <p className="text-xs font-bold text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
            <Filter size={13} /> Observações da leitura ({parsed.warnings.length})
          </p>
          <ul className="text-[11px] text-amber-700 dark:text-amber-300 space-y-0.5 max-h-24 overflow-y-auto">
            {parsed.warnings.slice(0, 6).map((w, i) => (
              <li key={i}>• {w}</li>
            ))}
          </ul>
        </div>
      )}

      {parsed.parsedRows.length > 0 && (
        <div className="flex items-center justify-between text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
          <span className="flex items-center gap-1.5">
            <Check size={14} />
            {parsed.parsedRows.filter((r) => r.amount !== null).length} lançamento(s) numérico(s) reconhecido(s) ·{' '}
            {parsed.parsedRows.filter((r) => r.amount === null).length} célula(s) vazia(s) preservada(s) como ausente.
          </span>
        </div>
      )}
    </div>
  );
};
