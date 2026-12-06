import React, { useEffect, useState } from 'react';
import { useLockBodyScroll } from '../hooks/useLockBodyScroll';
import {
  Home,
  CreditCard,
  FolderOpen,
  TrendingUp,
  ChartNoAxesCombined,
  Plus,
  Receipt,
  X,
  Wallet,
  Landmark,
  FileText,
  Brain,
  Settings,
  Package,
  CalendarDays,
  Banknote,
  BellRing,
  ChevronRight,
  Building2,
  UserCheck,
  Sun,
  Moon,
  FileSpreadsheet,
  Share2,
  Palette,
} from 'lucide-react';

import { EntityScope } from '../types';

interface MobileBottomNavProps {
  currentTab: string;
  setCurrentTab: (tab: string) => void;
  scope: EntityScope;
  onOpenNew: () => void;
  moreOpen?: boolean;
  onMoreOpenChange?: (open: boolean) => void;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onOpenShare?: () => void;
  onOpenCloudSheet?: () => void;
  onOpenDesignCustomizer?: () => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  currentTab,
  setCurrentTab,
  scope,
  onOpenNew,
  moreOpen: controlledMoreOpen,
  onMoreOpenChange,
  theme = 'light',
  onToggleTheme,
  onOpenShare,
  onOpenCloudSheet,
  onOpenDesignCustomizer,
}) => {
  const [internalMoreOpen, setInternalMoreOpen] = useState(false);
  const moreOpen = controlledMoreOpen !== undefined ? controlledMoreOpen : internalMoreOpen;

  const setMoreOpen = (next: boolean) => {
    if (onMoreOpenChange) onMoreOpenChange(next);
    else setInternalMoreOpen(next);
  };

  useLockBodyScroll(moreOpen);

  useEffect(() => {
    if (!moreOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [moreOpen]);

  const moduleGroups = [
    {
      title: 'Finanças & Contas',
      items: [
        { id: 'cpf', label: 'Pessoal · CPF', icon: UserCheck },
        { id: 'cnpj', label: 'Empresa · CNPJ', icon: Building2 },
        { id: 'accounts', label: 'Contas bancárias', icon: Landmark },
        { id: 'boletos', label: 'Boletos e contas', icon: Receipt },
        { id: 'salary', label: 'Salários e Rendas', icon: Banknote },
        { id: 'debts', label: 'Dívidas e compromissos', icon: Wallet },
      ],
    },
    {
      title: 'Patrimônio & Planejamento',
      items: [
        { id: 'planning', label: 'Planejamento 50/30/20', icon: CalendarDays },
        { id: 'assets', label: 'Patrimônio e ativos', icon: Package },
      ],
    },
    {
      title: 'Inteligência & Sistema',
      items: [
        { id: 'sheets-hub', label: 'Central de Planilhas Google', icon: FileSpreadsheet },
        { id: 'documents', label: 'Documentos e Scanner', icon: FileText },
        { id: 'notifications', label: 'Notificações · Banco', icon: BellRing },
        { id: 'ai', label: 'Inteligência Artificial', icon: Brain },
        { id: 'settings', label: 'Configurações', icon: Settings },
      ],
    },
  ];

  const navigate = (tab: string) => {
    setCurrentTab(tab);
    setMoreOpen(false);
  };

  const primaryTabs = [
    {
      id: 'dashboard',
      label: 'Início',
      icon: Home,
      isActive: currentTab === 'dashboard',
    },
    {
      id: 'cards',
      label: 'Cartões',
      icon: CreditCard,
      isActive: currentTab === 'cards',
    },
    {
      id: 'imports',
      label: 'Extratos',
      icon: FolderOpen,
      isActive: currentTab === 'imports' || currentTab === 'extractions',
    },
    {
      id: 'investments',
      label: 'Investimentos',
      icon: TrendingUp,
      isActive: currentTab === 'investments',
    },
    {
      id: 'reports',
      label: 'Relatórios',
      icon: ChartNoAxesCombined,
      isActive: currentTab === 'reports',
    },
  ];

  return (
    <>
      <nav
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[var(--sf-header-bg)] backdrop-blur-md border-t border-[var(--sf-border)] grid grid-cols-5 items-center px-1 pt-1.5 pb-[calc(6px+env(safe-area-inset-bottom))] shadow-[0_-2px_10px_rgba(15,23,42,0.05)] select-none"
        aria-label="Navegação principal"
      >
        {primaryTabs.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate(item.id)}
              aria-current={item.isActive ? 'page' : undefined}
              className={`min-h-[46px] px-0.5 flex flex-col items-center justify-center gap-0.5 cursor-pointer rounded-lg transition-colors ${
                item.isActive
                  ? 'text-[var(--sf-icon)] font-semibold'
                  : 'text-[var(--sf-muted)]'
              }`}
            >
              <Icon size={19} strokeWidth={item.isActive ? 2.1 : 1.75} />
              <span className="font-sans text-[10.5px] leading-tight tracking-tight truncate max-w-full">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>

      {moreOpen && (
        <div className="md:hidden fixed inset-0 z-50">
          <button
            type="button"
            className="absolute inset-0 bg-slate-950/70 backdrop-blur-xs"
            onClick={() => setMoreOpen(false)}
            aria-label="Fechar menu"
          />

          <section
            className="absolute bottom-0 inset-x-0 bg-[var(--background-modal)] rounded-t-3xl p-4 sm:p-5 pb-[calc(24px+env(safe-area-inset-bottom))] max-h-[86dvh] overflow-y-auto overscroll-contain shadow-2xl border-t border-[var(--border-highlight)]"
            role="dialog"
            aria-modal="true"
            aria-label="Módulos e ações rápidas"
          >
            <div className="flex justify-between items-center mb-4">
              <div>
                <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                  Módulos e ferramentas
                </h2>
                <p className="font-sans text-xs text-[var(--text-secondary)]">
                  Escopo atual: {scope === 'CONSOLIDATED' ? 'Consolidado' : scope}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="min-w-10 min-h-10 grid place-items-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--background-elevated)] cursor-pointer"
                aria-label="Fechar"
              >
                <X size={20} strokeWidth={1.75} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 mb-4">
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onOpenNew();
                }}
                className="col-span-2 min-h-[var(--sf-btn-height)] px-4 rounded-[var(--sf-btn-radius)] bg-[var(--sf-button-bg)] hover:bg-[var(--sf-button-hover)] text-[var(--sf-button-text)] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Plus size={16} strokeWidth={2.2} />
                Novo lançamento
              </button>

              {onToggleTheme && (
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="min-h-[var(--sf-btn-height)] px-3 rounded-[var(--sf-btn-radius)] border border-[var(--border-default)] bg-[var(--background-elevated)] text-xs font-semibold text-[var(--text-primary)] flex items-center justify-center gap-2 cursor-pointer"
                >
                  {theme === 'dark' ? <Sun size={15} className="text-[var(--color-warning)]" /> : <Moon size={15} />}
                  <span>{theme === 'dark' ? 'Tema claro' : 'Tema escuro'}</span>
                </button>
              )}

              {onOpenCloudSheet && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    onOpenCloudSheet();
                  }}
                  className="min-h-[var(--sf-btn-height)] px-3 rounded-[var(--sf-btn-radius)] border border-[var(--border-default)] bg-[var(--background-elevated)] text-xs font-semibold text-[var(--text-primary)] flex items-center justify-center gap-2 cursor-pointer"
                >
                  <FileSpreadsheet size={15} className="text-[var(--icon-primary)]" />
                  <span>Planilha</span>
                </button>
              )}

              {onOpenDesignCustomizer && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    onOpenDesignCustomizer();
                  }}
                  className="col-span-2 min-h-[var(--sf-btn-height)] px-3 rounded-[var(--sf-btn-radius)] border border-[var(--border-default)] bg-[var(--background-elevated)] text-xs font-semibold text-[var(--text-primary)] flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Palette size={15} className="text-[var(--icon-primary)]" />
                  <span>Personalização do Design</span>
                </button>
              )}

              {onOpenShare && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    onOpenShare();
                  }}
                  className="col-span-2 min-h-[var(--sf-btn-height)] px-3 rounded-[var(--sf-btn-radius)] border border-[var(--border-default)] bg-[var(--background-elevated)] text-xs font-semibold text-[var(--text-primary)] flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Share2 size={15} />
                  <span>Compartilhar acesso mobile</span>
                </button>
              )}
            </div>

            <div className="space-y-4">
              {moduleGroups.map((group) => (
                <div key={group.title}>
                  <h3 className="font-sans text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] px-1 mb-1.5">
                    {group.title}
                  </h3>
                  <div className="sf-grouped-card sf-grouped-divider">
                    {group.items.map((module) => {
                      const Icon = module.icon;
                      const active = currentTab === module.id;
                      return (
                        <button
                          key={module.id}
                          type="button"
                          onClick={() => navigate(module.id)}
                          className={`w-full min-h-[48px] px-3.5 py-2 flex items-center justify-between gap-3 text-left transition-colors hover:bg-[var(--background-elevated)] cursor-pointer ${
                            active ? 'bg-[var(--background-selected)]' : ''
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="sf-icon-badge !w-8 !h-8">
                              <Icon size={16} strokeWidth={1.75} />
                            </span>
                            <span className="font-sans text-sm font-semibold text-[var(--text-primary)] truncate">
                              {module.label}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <ChevronRight
                              size={16}
                              strokeWidth={1.75}
                              className={active ? 'text-[var(--icon-primary)]' : 'text-[var(--text-muted)]'}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </>
  );
};
