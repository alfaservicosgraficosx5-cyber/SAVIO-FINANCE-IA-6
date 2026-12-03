import { TABLE_GRID_OPTIONS, useTableGrid } from '../utils/tableGrid';

interface TableGridSelectorProps {
  /** compact: botões pequenos para barras de ferramentas; full: com rótulo para Configurações */
  variant?: 'compact' | 'full';
}

export default function TableGridSelector({ variant = 'compact' }: TableGridSelectorProps) {
  const [mode, setMode] = useTableGrid();

  return (
    <div
      role="radiogroup"
      aria-label="Grade das tabelas"
      className="inline-flex flex-wrap items-center gap-0.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 p-1"
    >
      {TABLE_GRID_OPTIONS.map((opt) => {
        const active = mode === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            title={opt.hint}
            onClick={() => setMode(opt.value)}
            className={`min-h-9 rounded-lg px-2.5 text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
              active
                ? 'bg-[#061E3E] text-white dark:bg-[#059669]'
                : 'text-[#64748B] dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
            } ${variant === 'full' ? 'px-3' : ''}`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
