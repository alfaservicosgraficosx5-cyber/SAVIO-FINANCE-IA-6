import React from 'react';
import { Sheet } from './Sheet';
import { AlertTriangle, Trash2 } from 'lucide-react';

interface ConfirmDeleteSheetProps {
  open: boolean;
  title: string;
  itemLabel: string;
  description?: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDeleteSheet: React.FC<ConfirmDeleteSheetProps> = ({
  open,
  title,
  itemLabel,
  description,
  confirmLabel = 'Excluir registro',
  onConfirm,
  onCancel,
}) => {
  return (
    <Sheet
      open={open}
      onClose={onCancel}
      title={title}
      subtitle="Ação destrutiva — revise antes de confirmar"
      headerVariant="danger"
    >
      <div className="space-y-4">
        <div className="p-3.5 rounded-xl bg-[var(--sf-negative-bg)] border border-[var(--sf-negative)]/35 flex items-start gap-2.5 text-xs text-[var(--sf-text)]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--sf-negative)]" />
          <div className="space-y-1">
            <div className="font-bold text-sm">{itemLabel}</div>
            {description && <p className="opacity-90 leading-relaxed">{description}</p>}
          </div>
        </div>

        <div className="flex gap-3 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="sf-btn-secondary flex-1 px-4 text-sm cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="flex-[1.4] min-h-[var(--sf-btn-height)] bg-[var(--sf-negative)] hover:opacity-90 text-white rounded-[var(--sf-btn-radius)] text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Trash2 size={16} /> {confirmLabel}
          </button>
        </div>
      </div>
    </Sheet>
  );
};
