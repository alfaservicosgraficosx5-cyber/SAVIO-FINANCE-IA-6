import React from 'react';
import SavioFinancasLogo from './SavioFinancasLogo';
import {
  LayoutDashboard,
  User,
  Building2,
  Wallet,
  CreditCard,
  FileText,
  Receipt,
  PieChart,
  TrendingUp,
  ArrowUpRight,
  FileSearch,
  Bot,
  Settings,
  FolderOpen,
  LineChart,
  Banknote,
  BellRing,
  LogOut,
  FileSpreadsheet,
} from 'lucide-react';
import type { AuthUserSummary } from '../services/authService';

interface SidebarProps {
  currentTab: string;
  setCurrentTab: (tab: string) => void;
  pendingBankNotificationsCount?: number;
  currentUser?: AuthUserSummary | null;
  onSignOut?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentTab,
  setCurrentTab,
  pendingBankNotificationsCount = 0,
  currentUser,
  onSignOut,
}) => {
  const menuItems = [
    { id: 'dashboard', label: 'Visão geral', icon: LayoutDashboard, section: 'GESTÃO' },
    { id: 'cpf', label: 'Pessoal · CPF', icon: User, section: 'FINANÇAS' },
    { id: 'cnpj', label: 'Empresa · CNPJ', icon: Building2, section: 'FINANÇAS' },
    { id: 'salary', label: 'Salários e Rendas', icon: Banknote, section: 'FINANÇAS' },
    { id: 'accounts', label: 'Contas bancárias', icon: Wallet, section: 'FINANÇAS' },
    { id: 'cards', label: 'Cartões de crédito', icon: CreditCard, section: 'FINANÇAS' },
    { id: 'boletos', label: 'Boletos e contas', icon: Receipt, section: 'FINANÇAS' },
    { id: 'debts', label: 'Dívidas e compromissos', icon: ArrowUpRight, section: 'FINANÇAS' },
    { id: 'planning', label: 'Planejamento 50/30/20', icon: PieChart, section: 'FINANÇAS' },
    { id: 'investments', label: 'Investimentos · CDI', icon: LineChart, section: 'FINANÇAS' },
    { id: 'assets', label: 'Patrimônio e ativos', icon: TrendingUp, section: 'FINANÇAS' },
    { id: 'documents', label: 'Leitor & Scanner IA', icon: FileSearch, section: 'INTELIGÊNCIA' },
    { id: 'imports', label: 'Extrações Financeiras', icon: FolderOpen, section: 'INTELIGÊNCIA' },
    { id: 'sheets-hub', label: 'Central de Planilhas', icon: FileSpreadsheet, section: 'INTELIGÊNCIA' },
    { id: 'notifications', label: 'Notificações · Banco', icon: BellRing, section: 'INTELIGÊNCIA' },
    { id: 'ai', label: 'IA Financeira', icon: Bot, section: 'INTELIGÊNCIA' },
    { id: 'reports', label: 'Relatórios gerenciais', icon: FileText, section: 'INTELIGÊNCIA' },
    { id: 'settings', label: 'Configurações', icon: Settings, section: 'SISTEMA' },
  ];

  let lastSection = '';

  return (
    <aside className="w-56 lg:w-64 bg-[var(--background-sidebar)] text-[var(--sf-primary-text)] p-4 lg:p-5 flex flex-col flex-shrink-0 select-none border-r border-[var(--border-default)] dark:border-[var(--border-default)] font-sans transition-colors duration-[180ms]">
      <div className="px-1 py-1 mb-2">
        <SavioFinancasLogo size={40} subtitle />
      </div>

      <div className="my-3 px-3 py-3 bg-[var(--sf-sidebar-surface)] rounded-xl flex items-center gap-3 border border-white/10 dark:border-[var(--border-default)]">
        <div className="w-9 h-9 rounded-full bg-[var(--sf-icon-bg)] text-[var(--sf-accent)] grid place-items-center font-display font-bold text-sm shrink-0 border border-white/15">
          {(currentUser?.displayName || 'SF').slice(0, 2).toUpperCase()}
        </div>
        <div className="overflow-hidden flex-1 min-w-0">
          <p className="font-display text-xs font-bold text-[var(--sf-primary-text)] truncate">
            {currentUser?.displayName || 'Titular CPF & CNPJ'}
          </p>
          <small className="block text-[11px] opacity-75 truncate">
            {currentUser?.email || 'Gestão consolidada'}
          </small>
        </div>
        {onSignOut && (
          <button
            type="button"
            onClick={onSignOut}
            title="Sair da conta"
            aria-label="Sair da conta"
            className="p-1.5 rounded-lg opacity-75 hover:opacity-100 hover:bg-white/10 cursor-pointer shrink-0 transition-colors duration-[180ms]"
          >
            <LogOut size={14} strokeWidth={1.75} />
          </button>
        )}
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto pr-1">
        {menuItems.map((item, idx) => {
          const showSectionHeader = item.section !== lastSection;
          lastSection = item.section;
          const Icon = item.icon;
          const isActive = currentTab === item.id;

          return (
            <React.Fragment key={item.id}>
              {showSectionHeader && (
                <div
                  className={`text-[10px] tracking-widest px-3 pb-1 font-semibold uppercase text-white/55 dark:text-[var(--text-muted)] ${
                    idx > 0 ? 'mt-3 pt-3 border-t border-white/10 dark:border-[var(--border-default)]/60' : 'pt-2'
                  }`}
                >
                  {item.section}
                </div>
              )}
              <button
                type="button"
                onClick={() => setCurrentTab(item.id)}
                className={`relative w-full flex items-center gap-3 px-3 py-2.5 rounded-[var(--sf-btn-radius)] text-xs font-medium transition-all duration-[180ms] cursor-pointer ${
                  isActive
                    ? 'bg-[var(--sf-button-bg)] dark:bg-[var(--background-selected)] text-[var(--sf-button-text)] dark:text-white font-semibold border border-transparent dark:border-[var(--border-highlight)] shadow-2xs'
                    : 'text-white/80 dark:text-[var(--text-secondary)] hover:text-white hover:bg-white/10 dark:hover:bg-[var(--background-elevated)]'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="hidden dark:block w-1 h-4 rounded-full bg-[var(--icon-primary)] shrink-0"
                  />
                )}
                <Icon
                  strokeWidth={1.75}
                  className={`w-4 h-4 shrink-0 ${
                    isActive
                      ? 'text-current dark:text-[var(--icon-primary)]'
                      : 'text-white/75 dark:text-[var(--icon-secondary)]'
                  }`}
                />
                <span className="truncate flex-1 text-left">{item.label}</span>
                {item.id === 'notifications' && pendingBankNotificationsCount > 0 && (
                  <span className="font-money text-[11px] font-bold text-[var(--sf-accent)]">
                    {pendingBankNotificationsCount}
                  </span>
                )}
              </button>
            </React.Fragment>
          );
        })}
      </nav>

      <div className="mt-4 pt-3 border-t border-white/10 dark:border-[var(--border-default)] text-[11px] text-white/70 dark:text-[var(--text-muted)] flex items-center justify-between">
        <span className="font-medium">Sávio Finanças Pro</span>
        <span className="font-mono text-[10px] opacity-80">IA 5</span>
      </div>
    </aside>
  );
};
