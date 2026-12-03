import React from 'react';
import { ChevronRight } from 'lucide-react';

interface SalaryKpiCardProps {
  /** Texto lido por leitores de tela, ex.: "Abrir histórico mensal de Jul" */
  ariaLabel?: string;
  /** Sem onClick, o cartão é só informativo (sem cursor de clique) */
  onClick?: () => void;
  /** Classes do contêiner (padding, espaçamento) */
  className?: string;
  children: React.ReactNode;
}

/**
 * Cartão do painel de salários. Com onClick vira atalho acessível
 * (teclado Enter/Espaço, foco visível, seta indicando destino).
 */
export function SalaryKpiCard({ ariaLabel, onClick, className = '', children }: SalaryKpiCardProps) {
  if (!onClick) {
    return <div className={`sf-card ${className}`}>{children}</div>;
  }

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={ariaLabel}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      className={`sf-card-interactive group relative cursor-pointer touch-manipulation text-left outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${className}`}
    >
      {children}
      <ChevronRight
        size={16}
        aria-hidden="true"
        className="absolute bottom-3 right-3 text-[#94A3B8] opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
      />
    </div>
  );
}
