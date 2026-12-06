import React, { useEffect, useMemo, useRef, useState } from 'react';
import { EntityScope, Boleto, Account } from '../types';
import { calculateCountdown } from '../utils/countdown';
import { PeriodOption } from '../utils/dateUtils';
import { PWAInstallButton } from './PWAInstallButton';
import SavioFinancasLogo from './SavioFinancasLogo';
import {
  Bell,
  ShieldCheck,
  UserCheck,
  Building,
  Sun,
  Moon,
  Plus,
  X,
  Cloud,
  CloudOff,
  RefreshCw,
  AlertTriangle,
  Share2,
  Eye,
  EyeOff,
  PanelLeftClose,
  PanelLeftOpen,
  Filter,
  Camera,
  FolderOpen,
  Building2,
  ChevronRight,
  SlidersHorizontal,
  FileSpreadsheet,
  Menu,
  Palette,
} from 'lucide-react';
import type { SyncStatus } from '../services/cloudSyncService';
import { usePrivacy } from '../contexts/PrivacyContext';
import { formatarValor } from '../utils/formatters';

interface HeaderProps {
  currentTab: string;
  scope: EntityScope;
  setScope: (scope: EntityScope) => void;
  period: string;
  setPeriod: (period: string) => void;
  periodOptions: PeriodOption[];
  onOpenNewTransaction: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  boletos: Boleto[];
  accounts?: Account[];
  onNavigate: (tab: string) => void;
  syncStatus?: SyncStatus;
  pendingSyncCount?: number;
  onOpenShare?: () => void;
  onOpenCloudSheet?: () => void;
  hideValues?: boolean;
  onToggleHideValues?: () => void;
  onOpenMobileMenu?: () => void;
  onOpenDesignCustomizer?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentTab,
  scope,
  setScope,
  period,
  setPeriod,
  periodOptions,
  onOpenNewTransaction,
  theme,
  onToggleTheme,
  boletos,
  accounts = [],
  onNavigate,
  syncStatus = 'IDLE',
  pendingSyncCount = 0,
  onOpenShare,
  onOpenCloudSheet,
  hideValues: propHideValues,
  onToggleHideValues: propToggleHideValues,
  onOpenMobileMenu,
  onOpenDesignCustomizer,
}) => {
  const [notifOpen, setNotifOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef<HTMLDivElement>(null);

  const {
    isPrivacyMode: ctxPrivacyMode,
    togglePrivacyMode: ctxTogglePrivacyMode,
    hideValues: ctxHideValues,
    toggleHideValues: ctxToggleHideValues,
    showScopeBar,
    toggleScopeBar,
    sidebarOpen,
    toggleSidebar,
  } = usePrivacy();

  const hideValues = propHideValues ?? ctxPrivacyMode ?? ctxHideValues;
  const onToggleHideValues = propToggleHideValues ?? ctxTogglePrivacyMode ?? ctxToggleHideValues;

  const scopedAccounts = useMemo(
    () => accounts.filter((a) => (scope === 'CONSOLIDATED' ? true : a.entityId === scope)),
    [accounts, scope]
  );

  const mobileStripRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!notifOpen && !filterOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (notifOpen && notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
      if (
        filterOpen &&
        filterRef.current &&
        !filterRef.current.contains(target) &&
        (!mobileStripRef.current || !mobileStripRef.current.contains(target))
      ) {
        setFilterOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setFilterOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [notifOpen, filterOpen]);

  const tabTitles: Record<string, string> = {
    dashboard: 'Visão geral',
    cpf: 'Finanças pessoais · CPF',
    cnpj: 'Empresa · CNPJ / MEI',
    salary: 'Salários e Renda',
    accounts: 'Contas bancárias',
    cards: 'Cartões de crédito',
    boletos: 'Boletos e contas',
    debts: 'Dívidas e compromissos',
    planning: 'Planejamento 50/30/20',
    investments: 'Investimentos · CDI',
    assets: 'Patrimônio e ativos',
    documents: 'Documentos & Leitor',
    imports: 'Extrações Financeiras',
    extractions: 'Extrações Financeiras',
    'sheets-hub': 'Central de Planilhas Google',
    notifications: 'Notificações Bancárias',
    ai: 'Inteligência Artificial',
    reports: 'Relatórios gerenciais',
    settings: 'Configurações',
  };

  const alertBoletos = boletos.filter((b) => {
    if (b.status === 'PAID') return false;
    const c = calculateCountdown(b.vencimento, false);
    return c.status === 'OVERDUE' || c.status === 'DUE_TODAY' || c.status === 'UPCOMING';
  });

  const renderSyncIcon = () => (
    <>
      {syncStatus === 'SYNCING' && (
        <RefreshCw size={16} strokeWidth={1.75} className="text-[var(--sf-icon)] animate-spin" />
      )}
      {syncStatus === 'SYNCED' && (
        <Cloud size={16} strokeWidth={1.75} className="text-[var(--sf-positive)]" />
      )}
      {(syncStatus === 'PENDING_OFFLINE' || syncStatus === 'IDLE') && (
        <CloudOff size={16} strokeWidth={1.75} className="text-[var(--sf-accent)]" />
      )}
      {(syncStatus === 'CONFLICT' || syncStatus === 'UNVERIFIED_EMAIL' || syncStatus === 'ERROR') && (
        <AlertTriangle size={16} strokeWidth={1.75} className="text-[var(--sf-negative)]" />
      )}
      {pendingSyncCount > 0 && (
        <span className="text-[11px] font-bold text-[var(--sf-accent)]">
          {pendingSyncCount}
        </span>
      )}
    </>
  );

  const handleSelectScope = (nextScope: EntityScope, targetTab: string) => {
    setScope(nextScope);
    onNavigate(targetTab);
  };

  return (
    <>
      {/* Sticky Top App Bar: Single compact 52px bar on mobile; full toolbar on tablet/desktop */}
      <header
        ref={filterRef}
        className="sticky top-0 z-30 bg-[var(--sf-header-bg)] backdrop-blur-md border-b border-[var(--sf-border)] shadow-[0_1px_3px_rgba(15,23,42,0.04)] px-3 sm:px-4 lg:px-6 xl:px-8 select-none"
      >
        <div className="min-h-[52px] md:min-h-14 py-1.5 flex items-center justify-between gap-1.5 sm:gap-2">
          {/* Left: Mobile Menu / Sidebar Toggle (md+) + Logo + Single-line Title */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
            {onOpenMobileMenu && (
              <button
                type="button"
                onClick={onOpenMobileMenu}
                aria-label="Abrir menu de módulos"
                className="md:hidden min-w-10 min-h-10 grid place-items-center rounded-xl hover:bg-[var(--sf-surface-muted)] text-[var(--sf-text)] transition-colors cursor-pointer shrink-0 -ml-1"
              >
                <Menu size={19} strokeWidth={1.85} />
              </button>
            )}

            <button
              type="button"
              onClick={toggleSidebar}
              aria-label={sidebarOpen ? 'Minimizar menu lateral' : 'Expandir menu lateral'}
              title={sidebarOpen ? 'Minimizar menu lateral' : 'Expandir menu lateral'}
              className="hidden md:grid min-w-9 min-h-9 place-items-center rounded-xl hover:bg-[var(--sf-surface-muted)] text-[var(--sf-text)] transition-colors cursor-pointer shrink-0"
            >
              {sidebarOpen ? (
                <PanelLeftClose size={18} strokeWidth={1.75} />
              ) : (
                <PanelLeftOpen size={18} strokeWidth={1.75} />
              )}
            </button>

            <div className="shrink-0">
              <SavioFinancasLogo size={24} showName={false} />
            </div>

            <div className="min-w-0 flex-1">
              {currentTab === 'dashboard' ? (
                <span className="font-display text-[13px] sm:text-base font-bold text-[var(--sf-text)] tracking-tight block truncate">
                  Sávio Finanças
                </span>
              ) : (
                <>
                  <span className="hidden md:block font-sans text-[10px] uppercase tracking-wider text-[var(--sf-muted)] dark:text-[var(--sf-accent)] font-semibold truncate">
                    Sávio Finanças
                  </span>
                  <h2 className="font-display text-[13px] sm:text-base font-bold text-[var(--sf-text)] truncate">
                    {tabTitles[currentTab] || 'Visão geral'}
                  </h2>
                </>
              )}
            </div>
          </div>

          {/* Right: Compact Period + Novo (mobile), Toolbar (md+), Single Global Eye Toggle, Bell */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {/* Mobile-only compact period selector inside sticky top bar */}
            <select
              aria-label="Período de referência"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              className="md:hidden sf-compact-select h-9 pl-2 pr-1 rounded-full border border-[var(--sf-border)] bg-[var(--sf-surface-muted)] text-[11px] font-semibold text-[var(--sf-text)] outline-none focus:border-[var(--sf-icon)] cursor-pointer max-w-[82px] truncate"
            >
              {periodOptions.map((opt) => (
                <option
                  key={opt.value}
                  value={opt.value}
                  className="bg-[var(--sf-card-bg)] text-[var(--sf-text)]"
                >
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={onOpenNewTransaction}
              aria-label="Novo lançamento"
              title="Novo lançamento"
              className="md:hidden min-w-10 min-h-10 grid place-items-center rounded-full bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] transition-colors cursor-pointer shrink-0"
            >
              <Plus size={17} strokeWidth={2.2} />
            </button>

            {/* Tablet & Desktop toolbar items */}
            <div className="hidden md:flex items-center gap-1 lg:gap-1.5">
              <div className="flex items-center gap-1 bg-[var(--sf-surface-muted)] border border-[var(--sf-border)] rounded-full p-0.5 lg:p-1">
                <select
                  aria-label="Período de referência"
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                  className="sf-compact-select bg-transparent pl-2.5 lg:pl-3 pr-1.5 lg:pr-2 py-1 rounded-full text-xs lg:text-sm font-semibold text-[var(--sf-text)] outline-none cursor-pointer h-8 max-w-[120px] lg:max-w-none"
                >
                  {periodOptions.map((opt) => (
                    <option
                      key={opt.value}
                      value={opt.value}
                      className="bg-[var(--sf-card-bg)] text-[var(--sf-text)]"
                    >
                      {opt.label}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen(false);
                    setFilterOpen((o) => !o);
                  }}
                  aria-expanded={filterOpen}
                  aria-label="Filtros avançados e resumo por instituição"
                  title="Filtros avançados, ações e contas"
                  className={`w-8 h-8 rounded-full grid place-items-center transition-colors cursor-pointer shrink-0 ${
                    filterOpen
                      ? 'bg-[var(--sf-button-bg)] text-[var(--sf-button-text)]'
                      : 'hover:bg-[var(--sf-card-bg)] text-[var(--sf-text)]'
                  }`}
                >
                  <Filter size={15} strokeWidth={1.75} />
                </button>
              </div>

              <div className="hidden lg:block">
                <PWAInstallButton compact />
              </div>

              <button
                type="button"
                onClick={() => onNavigate('settings')}
                title="Ver status de sincronização e backup"
                aria-label="Status da sincronização com a nuvem"
                className="min-w-9 min-h-9 px-1.5 rounded-full hover:bg-[var(--sf-surface-muted)] flex items-center gap-1 text-xs font-medium cursor-pointer"
              >
                {renderSyncIcon()}
              </button>

              <button
                type="button"
                onClick={onOpenNewTransaction}
                className="flex items-center gap-1.5 bg-[var(--sf-button-bg)] hover:bg-[var(--sf-button-hover)] text-[var(--sf-button-text)] px-2.5 lg:px-3.5 min-h-9 rounded-[var(--sf-btn-radius)] text-xs lg:text-sm font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Plus size={15} strokeWidth={2} />
                <span className="hidden xl:inline">Novo lançamento</span>
                <span className="xl:hidden">Novo</span>
              </button>

              {onOpenShare && (
                <button
                  type="button"
                  onClick={onOpenShare}
                  aria-label="Compartilhar ou abrir no celular"
                  title="Compartilhar link e QR Code para celular"
                  className="hidden md:grid min-w-9 min-h-9 place-items-center rounded-full hover:bg-[var(--sf-surface-muted)] text-[var(--sf-text)] transition-colors cursor-pointer"
                >
                  <Share2 size={17} strokeWidth={1.75} />
                </button>
              )}

              {onOpenCloudSheet && (
                <button
                  type="button"
                  onClick={onOpenCloudSheet}
                  aria-label="Planilha Google na Nuvem & Backup Drive"
                  title="Planilha Google na Nuvem & Backup Drive"
                  className="hidden md:grid min-w-9 min-h-9 place-items-center rounded-full hover:bg-[var(--sf-surface-muted)] text-[var(--sf-icon)] transition-colors cursor-pointer"
                >
                  <FileSpreadsheet size={17} strokeWidth={1.75} />
                </button>
              )}
            </div>

            {/* Single Global Privacy Control (Mobile, Tablet & Desktop) */}
            <button
              type="button"
              onClick={onToggleHideValues}
              aria-label={hideValues ? 'Mostrar valores monetários' : 'Ocultar valores monetários'}
              title={hideValues ? 'Valores ocultos (Clique para exibir)' : 'Ocultar valores (Modo privacidade)'}
              className={`min-w-10 min-h-10 sm:min-w-9 sm:min-h-9 grid place-items-center rounded-full transition-colors cursor-pointer shrink-0 ${
                hideValues
                  ? 'bg-amber-50 dark:bg-amber-500/20 text-amber-600 dark:text-amber-300 border border-amber-200 dark:border-amber-400/30'
                  : 'hover:bg-[var(--sf-surface-muted)] text-[var(--sf-text)]'
              }`}
            >
              {hideValues ? <EyeOff size={17} strokeWidth={1.75} /> : <Eye size={17} strokeWidth={1.75} />}
            </button>

            {onOpenDesignCustomizer && (
              <button
                type="button"
                onClick={onOpenDesignCustomizer}
                aria-label="Personalização do Design"
                title="Personalização do Design"
                className="hidden md:grid min-w-9 min-h-9 place-items-center rounded-full hover:bg-[var(--sf-surface-muted)] text-[var(--sf-icon)] transition-colors cursor-pointer shrink-0"
              >
                <Palette size={17} strokeWidth={1.85} />
              </button>
            )}

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro'}
              title={theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
              className="hidden md:grid min-w-9 min-h-9 place-items-center rounded-full hover:bg-[var(--sf-surface-muted)] text-[var(--sf-text)] transition-colors cursor-pointer shrink-0"
            >
              {theme === 'dark' ? (
                <Sun size={17} strokeWidth={1.75} className="text-[var(--sf-accent)]" />
              ) : (
                <Moon size={17} strokeWidth={1.75} />
              )}
            </button>

            <div className="relative shrink-0" ref={notifRef}>
              <button
                type="button"
                onClick={() => {
                  setFilterOpen(false);
                  setNotifOpen((o) => !o);
                }}
                aria-label="Notificações de vencimentos"
                aria-expanded={notifOpen}
                className="min-w-9 min-h-10 sm:min-w-9 sm:min-h-9 grid place-items-center rounded-full hover:bg-[var(--sf-surface-muted)] text-[var(--sf-text)] transition-colors cursor-pointer relative shrink-0"
              >
                <Bell size={17} strokeWidth={1.75} />
                {alertBoletos.length > 0 && (
                  <span className="absolute top-2 right-1.5 w-2 h-2 rounded-full bg-[var(--sf-negative)] ring-2 ring-[var(--sf-card-bg)]" />
                )}
              </button>

              {notifOpen && (
                <div className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-14 sm:top-auto sm:mt-2 sm:w-80 bg-[var(--background-modal)] border border-[var(--border-highlight)] rounded-[var(--sf-grouped-radius)] shadow-[0_14px_38px_rgba(3,6,28,0.42)] p-4 z-50">
                  <div className="flex items-center justify-between mb-3 pb-2 border-b border-[var(--border-default)]">
                    <span className="font-display text-sm font-bold text-[var(--text-primary)]">
                      Alertas de vencimento ({alertBoletos.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      aria-label="Fechar notificações"
                      className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <X size={16} strokeWidth={1.75} />
                    </button>
                  </div>

                  {alertBoletos.length === 0 ? (
                    <p className="text-xs text-[var(--text-secondary)] py-3">
                      Nenhum boleto vencido ou próximo do vencimento.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                      {alertBoletos.map((b) => {
                        const c = calculateCountdown(b.vencimento, false);
                        return (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => {
                              setNotifOpen(false);
                              onNavigate('boletos');
                            }}
                            className="w-full text-left p-2.5 rounded-xl bg-[var(--background-elevated)] hover:bg-[var(--background-selected)] border border-[var(--border-default)] transition-colors cursor-pointer"
                          >
                            <div className="flex justify-between items-start gap-2">
                              <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                                {b.beneficiario}
                              </span>
                              <span className="font-money text-xs font-bold text-[var(--text-primary)] shrink-0">
                                {formatarValor(b.valorOriginal, hideValues)}
                              </span>
                            </div>
                            <span className={`inline-block mt-1 px-2 py-0.5 rounded text-[11px] font-semibold border ${c.badgeColor}`}>
                              {c.shortLabel}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Desktop & Tablet Scope Bar inside Sticky Header */}
        {showScopeBar && (
          <div className="hidden md:flex pb-2.5 pt-0.5 items-center justify-between gap-2">
            <div
              className="bg-[var(--background-input)] p-1 rounded-full inline-flex items-center gap-1 border border-[var(--border-default)]"
              role="group"
              aria-label="Seletor de titularidade e visão"
            >
              <button
                type="button"
                aria-pressed={scope === 'CONSOLIDATED' && currentTab === 'dashboard'}
                onClick={() => handleSelectScope('CONSOLIDATED', 'dashboard')}
                className={`min-h-8 px-3.5 py-1 rounded-full text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-all duration-[180ms] cursor-pointer whitespace-nowrap shrink-0 ${
                  scope === 'CONSOLIDATED' && currentTab === 'dashboard'
                    ? 'bg-[var(--sf-card-bg)] dark:bg-[var(--background-selected)] text-[var(--text-primary)] shadow-[0_1px_3px_rgba(15,23,42,0.08)] border border-[var(--border-default)] dark:border-[var(--border-highlight)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                }`}
              >
                <ShieldCheck size={14} strokeWidth={1.75} className="text-[var(--icon-primary)] shrink-0" />
                <span>Consolidado</span>
              </button>

              <button
                type="button"
                aria-pressed={scope === 'CPF' && currentTab === 'cpf'}
                onClick={() => handleSelectScope('CPF', 'cpf')}
                className={`min-h-8 px-3.5 py-1 rounded-full text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-all duration-[180ms] cursor-pointer whitespace-nowrap shrink-0 ${
                  scope === 'CPF' && currentTab === 'cpf'
                    ? 'bg-[var(--sf-card-bg)] dark:bg-[var(--background-selected)] text-[var(--text-primary)] shadow-[0_1px_3px_rgba(15,23,42,0.08)] border border-[var(--border-default)] dark:border-[var(--border-highlight)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                }`}
              >
                <UserCheck size={14} strokeWidth={1.75} className="text-[var(--icon-primary)] shrink-0" />
                <span>CPF</span>
              </button>

              <button
                type="button"
                aria-pressed={scope === 'CNPJ' && currentTab === 'cnpj'}
                onClick={() => handleSelectScope('CNPJ', 'cnpj')}
                className={`min-h-8 px-3.5 py-1 rounded-full text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-all duration-[180ms] cursor-pointer whitespace-nowrap shrink-0 ${
                  scope === 'CNPJ' && currentTab === 'cnpj'
                    ? 'bg-[var(--sf-card-bg)] dark:bg-[var(--background-selected)] text-[var(--text-primary)] shadow-[0_1px_3px_rgba(15,23,42,0.08)] border border-[var(--border-default)] dark:border-[var(--border-highlight)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                }`}
              >
                <Building size={14} strokeWidth={1.75} className="text-[var(--color-warning)] shrink-0" />
                <span>CNPJ</span>
              </button>
            </div>
          </div>
        )}

        {/* Compact Funnel Filter & Institution Summary Popover */}
        {filterOpen && (
          <div className="relative">
            <div className="fixed md:absolute left-3 right-3 md:left-auto md:right-0 top-14 md:top-auto md:mt-1 md:w-96 bg-[var(--background-modal)] border border-[var(--border-highlight)] rounded-[var(--sf-grouped-radius)] shadow-[0_16px_42px_rgba(3,6,28,0.48)] p-4 z-50 space-y-4">
              <div className="flex items-center justify-between pb-2.5 border-b border-[var(--border-default)]">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal size={16} strokeWidth={1.75} className="text-[var(--icon-primary)]" />
                  <span className="font-display text-sm font-bold text-[var(--text-primary)]">
                    Filtros e Ações Rápidas
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setFilterOpen(false)}
                  aria-label="Fechar filtros"
                  className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X size={16} strokeWidth={1.75} />
                </button>
              </div>

              {/* Scope preference */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="font-semibold text-[var(--text-secondary)]">
                    Escopo: <strong className="text-[var(--text-primary)]">{scope}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={toggleScopeBar}
                    className="text-xs font-semibold text-[var(--icon-primary)] hover:underline cursor-pointer"
                  >
                    {showScopeBar ? 'Ocultar barra de escopo' : 'Mostrar barra de escopo'}
                  </button>
                </div>
              </div>

              {/* Quick Data Actions */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setFilterOpen(false);
                    onNavigate('documents');
                  }}
                  className="min-h-10 px-3 py-2 rounded-[var(--sf-btn-radius)] bg-[var(--background-elevated)] border border-[var(--border-default)] text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-highlight)] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Camera size={15} strokeWidth={1.75} className="text-[var(--icon-primary)]" />
                  Scanner & Docs
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFilterOpen(false);
                    onNavigate('imports');
                  }}
                  className="min-h-10 px-3 py-2 rounded-[var(--sf-btn-radius)] bg-[var(--sf-button-bg)] hover:bg-[var(--sf-button-hover)] text-[var(--sf-button-text)] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <FolderOpen size={15} strokeWidth={1.75} />
                  Importar Extrato
                </button>
              </div>

              {/* Institutions Summary */}
              <div className="space-y-2 pt-2 border-t border-[var(--border-default)]">
                <div className="flex items-center justify-between">
                  <span className="font-display text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                    <Building2 size={14} strokeWidth={1.75} className="text-[var(--icon-primary)]" />
                    Instituições ({scopedAccounts.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setFilterOpen(false);
                      onNavigate('accounts');
                    }}
                    className="text-[11px] font-semibold text-[var(--icon-primary)] flex items-center gap-0.5 hover:underline cursor-pointer"
                  >
                    Gerenciar <ChevronRight size={13} strokeWidth={1.75} />
                  </button>
                </div>

                {scopedAccounts.length === 0 ? (
                  <p className="text-xs text-[var(--text-secondary)]">
                    Nenhuma conta cadastrada neste escopo.
                  </p>
                ) : (
                  <div className="sf-grouped-card sf-grouped-divider max-h-44 overflow-y-auto">
                    {scopedAccounts.map((acc) => (
                      <div
                        key={acc.id}
                        className="flex justify-between items-center px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 pr-2">
                          <div className="font-display font-bold text-[var(--text-primary)] truncate">
                            {acc.institutionName}
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)] truncate">
                            {acc.accountName}
                          </div>
                        </div>
                        <div className="font-money font-bold text-[var(--color-success)] shrink-0">
                          {formatarValor(acc.balance, hideValues)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Non-sticky Mobile Sub-bar: Scrollable Scope Switcher + Quick Institutional/Sync/Share Triggers */}
      <div
        ref={mobileStripRef}
        className="md:hidden bg-[var(--background-header)] border-b border-[var(--border-default)] px-3 py-2 flex items-center justify-between gap-2 select-none"
      >
        {showScopeBar ? (
          <div
            className="bg-[var(--sf-surface-muted)] p-0.5 rounded-full grid grid-cols-3 items-center gap-0.5 border border-[var(--sf-border)] flex-1 min-w-0"
            role="group"
            aria-label="Seletor de titularidade e visão"
          >
            <button
              type="button"
              aria-pressed={scope === 'CONSOLIDATED' && currentTab === 'dashboard'}
              onClick={() => handleSelectScope('CONSOLIDATED', 'dashboard')}
              className={`min-h-8 px-1.5 rounded-full text-[11px] font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer truncate ${
                scope === 'CONSOLIDATED' && currentTab === 'dashboard'
                  ? 'bg-[var(--sf-card-bg)] text-[var(--sf-text)] shadow-[0_1px_2px_rgba(15,23,42,0.08)] border border-[var(--sf-border)]'
                  : 'text-[var(--sf-muted)] border border-transparent'
              }`}
            >
              <ShieldCheck size={12} strokeWidth={1.75} className="hidden min-[390px]:inline text-[var(--sf-icon)] shrink-0" />
              <span className="truncate">Consolidado</span>
            </button>

            <button
              type="button"
              aria-pressed={scope === 'CPF' && currentTab === 'cpf'}
              onClick={() => handleSelectScope('CPF', 'cpf')}
              className={`min-h-8 px-1.5 rounded-full text-[11px] font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                scope === 'CPF' && currentTab === 'cpf'
                  ? 'bg-[var(--sf-card-bg)] text-[var(--sf-text)] shadow-[0_1px_2px_rgba(15,23,42,0.08)] border border-[var(--sf-border)]'
                  : 'text-[var(--sf-muted)] border border-transparent'
              }`}
            >
              <UserCheck size={12} strokeWidth={1.75} className="hidden min-[390px]:inline text-[var(--sf-icon)] shrink-0" />
              <span>CPF</span>
            </button>

            <button
              type="button"
              aria-pressed={scope === 'CNPJ' && currentTab === 'cnpj'}
              onClick={() => handleSelectScope('CNPJ', 'cnpj')}
              className={`min-h-8 px-1.5 rounded-full text-[11px] font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                scope === 'CNPJ' && currentTab === 'cnpj'
                  ? 'bg-[var(--sf-card-bg)] text-[var(--sf-text)] shadow-[0_1px_2px_rgba(15,23,42,0.08)] border border-[var(--sf-border)]'
                  : 'text-[var(--sf-muted)] border border-transparent'
              }`}
            >
              <Building size={12} strokeWidth={1.75} className="hidden min-[390px]:inline text-[var(--sf-accent)] shrink-0" />
              <span>CNPJ</span>
            </button>
          </div>
        ) : (
          <span className="text-xs font-semibold text-[var(--sf-muted)] truncate">
            {tabTitles[currentTab] || 'Visão geral'}
          </span>
        )}

        <div className="flex items-center gap-1 shrink-0">
          <PWAInstallButton compact />

          <button
            type="button"
            onClick={() => {
              setNotifOpen(false);
              setFilterOpen((o) => !o);
            }}
            aria-expanded={filterOpen}
            aria-label="Filtros avançados e resumo por instituição"
            className={`w-9 h-9 rounded-full border grid place-items-center transition-colors cursor-pointer shrink-0 ${
              filterOpen
                ? 'bg-[var(--sf-button-bg)] border-[var(--sf-button-bg)] text-[var(--sf-button-text)]'
                : 'bg-[var(--sf-surface-muted)] border-[var(--sf-border)] text-[var(--sf-text)]'
            }`}
          >
            <Filter size={14} strokeWidth={1.75} />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('settings')}
            title="Ver status de sincronização e backup"
            aria-label="Status da sincronização com a nuvem"
            className="w-9 h-9 rounded-full hover:bg-[var(--sf-surface-muted)] flex items-center justify-center gap-0.5 text-xs font-semibold cursor-pointer shrink-0"
          >
            {renderSyncIcon()}
          </button>

          {onOpenDesignCustomizer && (
            <button
              type="button"
              onClick={onOpenDesignCustomizer}
              aria-label="Personalização do Design"
              title="Personalização do Design"
              className="w-9 h-9 grid place-items-center rounded-full hover:bg-[var(--sf-surface-muted)] text-[var(--sf-icon)] transition-colors cursor-pointer shrink-0"
            >
              <Palette size={15} strokeWidth={1.85} />
            </button>
          )}

          {onOpenShare && (
            <button
              type="button"
              onClick={onOpenShare}
              aria-label="Compartilhar ou abrir no celular"
              title="Compartilhar link e QR Code para celular"
              className="w-9 h-9 grid place-items-center rounded-full hover:bg-[var(--sf-surface-muted)] text-[var(--sf-text)] transition-colors cursor-pointer shrink-0"
            >
              <Share2 size={15} strokeWidth={1.75} />
            </button>
          )}
        </div>
      </div>
    </>
  );
};
