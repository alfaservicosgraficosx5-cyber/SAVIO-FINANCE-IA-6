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
      className="inline-flex flex-wrap items-center gap-0.5 rounded-[var(--sf-card-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface-muted)] p-1"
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
            className={`min-h-9 rounded-[var(--sf-btn-radius)] px-2.5 text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
              active
                ? 'bg-[var(--sf-button-bg)] text-[var(--sf-button-text)]'
                : 'text-[var(--sf-muted)] hover:text-[var(--sf-text)]'
            } ${variant === 'full' ? 'px-3' : ''}`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
