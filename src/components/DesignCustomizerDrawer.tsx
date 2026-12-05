import React, { useEffect, useRef } from 'react';
import { useLockBodyScroll } from '../hooks/useLockBodyScroll';
import type { UserVisualCustomizationState } from '../utils/visualTheme';
import { VisualCustomizationPanel } from './VisualCustomizationPanel';

interface DesignCustomizerDrawerProps {
  open: boolean;
  onClose: () => void;
  savedState: UserVisualCustomizationState;
  userUid?: string | null;
  onPreviewTheme: (draft: UserVisualCustomizationState) => void;
  onSaveTheme: (
    nextState: UserVisualCustomizationState
  ) => Promise<{ ok: boolean; syncedCloud?: boolean; error?: string }>;
  onCancelPreview: () => void;
}

export const DesignCustomizerDrawer: React.FC<DesignCustomizerDrawerProps> = ({
  open,
  onClose,
  savedState,
  userUid,
  onPreviewTheme,
  onSaveTheme,
  onCancelPreview,
}) => {
  const keptAppliedRef = useRef(false);

  useLockBodyScroll(open);

  useEffect(() => {
    if (open) {
      keptAppliedRef.current = false;
    }
  }, [open]);

  const handleClose = () => {
    if (!keptAppliedRef.current) {
      onCancelPreview();
    }
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end items-end md:items-stretch">
      <button
        type="button"
        aria-label="Fechar painel de personalização"
        onClick={handleClose}
        className="absolute inset-0 bg-slate-950/25 md:bg-slate-950/15 transition-opacity"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Personalização do Design"
        className="relative z-10 w-full md:max-w-[430px] h-[92dvh] md:h-dvh rounded-t-3xl md:rounded-none md:rounded-l-2xl overflow-hidden border-t md:border-t-0 md:border-l border-[var(--sf-border)] bg-[var(--sf-card-bg)] shadow-2xl flex flex-col animate-fadeIn"
      >
        <VisualCustomizationPanel
          variant="drawer"
          savedState={savedState}
          userUid={userUid}
          onPreviewTheme={onPreviewTheme}
          onSaveTheme={async (nextState) => {
            const res = await onSaveTheme(nextState);
            if (res.ok) keptAppliedRef.current = true;
            return res;
          }}
          onCancelPreview={() => {
            keptAppliedRef.current = false;
            onCancelPreview();
          }}
          onMarkAppliedPreview={() => {
            keptAppliedRef.current = true;
          }}
          onClose={handleClose}
        />
      </aside>
    </div>
  );
};
