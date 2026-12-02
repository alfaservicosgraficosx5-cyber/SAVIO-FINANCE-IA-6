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
        <RefreshCw size={16} strokeWidth={1.75} className="text-sky-600 dark:text-sky-400 animate-spin" />
      )}
      {syncStatus === 'SYNCED' && (
        <Cloud size={16} strokeWidth={1.75} className="text-[#059669] dark:text-[#10B981]" />
      )}
      {(syncStatus === 'PENDING_OFFLINE' || syncStatus === 'IDLE') && (
        <CloudOff size={16} strokeWidth={1.75} className="text-amber-600 dark:text-amber-400" />
      )}
      {(syncStatus === 'CONFLICT' || syncStatus === 'UNVERIFIED_EMAIL' || syncStatus === 'ERROR') && (
        <AlertTriangle size={16} strokeWidth={1.75} className="text-[#DC3545] dark:text-red-400" />
      )}
      {pendingSyncCount > 0 && (
        <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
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
        className="sticky top-0 z-30 bg-white/95 dark:bg-[#0B1252]/95 backdrop-blur-md border-b border-[#E2E8F0] dark:border-white/10 shadow-[0_1px_3px_rgba(15,23,42,0.04)] px-3 sm:px-4 lg:px-6 xl:px-8 select-none"
      >
        <div className="min-h-[52px] md:min-h-14 py-1.5 flex items-center justify-between gap-1.5 sm:gap-2">
          {/* Left: Mobile Menu / Sidebar Toggle (md+) + Logo + Single-line Title */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
            {onOpenMobileMenu && (
              <button
                type="button"
                onClick={onOpenMobileMenu}
                aria-label="Abrir menu de módulos"
                className="md:hidden min-w-10 min-h-10 grid place-items-center rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 text-[#0F172A] dark:text-white transition-colors cursor-pointer shrink-0 -ml-1"
              >
                <Menu size={19} strokeWidth={1.85} />
              </button>
            )}

            <button
              type="button"
              onClick={toggleSidebar}
              aria-label={sidebarOpen ? 'Minimizar menu lateral' : 'Expandir menu lateral'}
              title={sidebarOpen ? 'Minimizar menu lateral' : 'Expandir menu lateral'}
              className="hidden md:grid min-w-9 min-h-9 place-items-center rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 text-[#0F172A] dark:text-white transition-colors cursor-pointer shrink-0"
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
                <span className="font-display text-[13px] sm:text-base font-bold text-[#0F172A] dark:text-white tracking-tight block truncate">
                  Sávio Finanças
                </span>
              ) : (
                <>
                  <span className="hidden md:block font-sans text-[10px] uppercase tracking-wider text-[#64748B] dark:text-[#F5B719] font-semibold truncate">
                    Sávio Finanças
                  </span>
                  <h2 className="font-display text-[13px] sm:text-base font-bold text-[#0F172A] dark:text-white truncate">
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
              className="md:hidden sf-compact-select h-9 pl-2 pr-1 rounded-full border border-[#E2E8F0] dark:border-white/15 bg-[#F8FAFC] dark:bg-[#11185A] text-[11px] font-semibold text-[#0F172A] dark:text-white outline-none focus:border-[#059669] cursor-pointer max-w-[82px] truncate"
            >
              {periodOptions.map((opt) => (
                <option
                  key={opt.value}
                  value={opt.value}
                  className="bg-white text-[#0F172A] dark:bg-[#11185A] dark:text-white"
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
              className="md:hidden min-w-10 min-h-10 grid place-items-center rounded-full bg-[#061E3E] dark:bg-[#059669] text-white transition-colors cursor-pointer shrink-0"
            >
              <Plus size={17} strokeWidth={2.2} />
            </button>

            {/* Tablet & Desktop toolbar items */}
            <div className="hidden md:flex items-center gap-1 lg:gap-1.5">
              <div className="flex items-center gap-1 bg-[#F8FAFC] dark:bg-[#11185A] border border-[#E2E8F0] dark:border-white/15 rounded-full p-0.5 lg:p-1">
                <select
                  aria-label="Período de referência"
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                  className="sf-compact-select bg-transparent pl-2.5 lg:pl-3 pr-1.5 lg:pr-2 py-1 rounded-full text-xs lg:text-sm font-semibold text-[#0F172A] dark:text-white outline-none cursor-pointer h-8 max-w-[120px] lg:max-w-none"
                >
                  {periodOptions.map((opt) => (
                    <option
                      key={opt.value}
                      value={opt.value}
                      className="bg-white text-[#0F172A] dark:bg-[#11185A] dark:text-white"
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
                      ? 'bg-[#059669] text-white'
                      : 'hover:bg-slate-200/70 dark:hover:bg-white/10 text-[#0F172A] dark:text-white'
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
                className="min-w-9 min-h-9 px-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-white/10 flex items-center gap-1 text-xs font-medium cursor-pointer"
              >
                {renderSyncIcon()}
              </button>

              <button
                type="button"
                onClick={onOpenNewTransaction}
                className="flex items-center gap-1.5 bg-[#061E3E] hover:bg-[#0F172A] dark:bg-[#059669] dark:hover:bg-emerald-600 text-white px-2.5 lg:px-3.5 min-h-9 rounded-full text-xs lg:text-sm font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap"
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
                  className="hidden md:grid min-w-9 min-h-9 place-items-center rounded-full hover:bg-slate-100 dark:hover:bg-white/10 text-[#0F172A] dark:text-white transition-colors cursor-pointer"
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
                  className="hidden md:grid min-w-9 min-h-9 place-items-center rounded-full hover:bg-emerald-50 dark:hover:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 transition-colors cursor-pointer"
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
                  : 'hover:bg-slate-100 dark:hover:bg-white/10 text-[#0F172A] dark:text-white'
              }`}
            >
              {hideValues ? <EyeOff size={17} strokeWidth={1.75} /> : <Eye size={17} strokeWidth={1.75} />}
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro'}
              title={theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
              className="hidden md:grid min-w-9 min-h-9 place-items-center rounded-full hover:bg-slate-100 dark:hover:bg-white/10 text-[#0F172A] dark:text-white transition-colors cursor-pointer shrink-0"
            >
              {theme === 'dark' ? (
                <Sun size={17} strokeWidth={1.75} className="text-[#F5B719]" />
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
                className="min-w-9 min-h-10 sm:min-w-9 sm:min-h-9 grid place-items-center rounded-full hover:bg-slate-100 dark:hover:bg-white/10 text-[#0F172A] dark:text-white transition-colors cursor-pointer relative shrink-0"
              >
                <Bell size={17} strokeWidth={1.75} />
                {alertBoletos.length > 0 && (
                  <span className="absolute top-2 right-1.5 w-2 h-2 rounded-full bg-[#DC3545] ring-2 ring-white dark:ring-[#0B1252]" />
                )}
              </button>

              {notifOpen && (
                <div className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-14 sm:top-auto sm:mt-2 sm:w-80 bg-white dark:bg-[#11185A] border border-[#E2E8F0] dark:border-white/15 rounded-2xl shadow-[0_12px_32px_rgba(15,23,42,0.18)] p-4 z-50">
                  <div className="flex items-center justify-between mb-3 pb-2 border-b border-[#F1F5F9] dark:border-white/10">
                    <span className="font-display text-sm font-bold text-[#0F172A] dark:text-white">
                      Alertas de vencimento ({alertBoletos.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      aria-label="Fechar notificações"
                      className="p-1 text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                    >
                      <X size={16} strokeWidth={1.75} />
                    </button>
                  </div>

                  {alertBoletos.length === 0 ? (
                    <p className="text-xs text-[#64748B] dark:text-slate-300 py-3">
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
                            className="w-full text-left p-2.5 rounded-xl bg-[#F8FAFC] dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
                          >
                            <div className="flex justify-between items-start gap-2">
                              <span className="text-xs font-semibold text-[#0F172A] dark:text-white truncate">
                                {b.beneficiario}
                              </span>
                              <span className="font-money text-xs font-bold text-[#0F172A] dark:text-white shrink-0">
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
              className="bg-[#F1F5F9] dark:bg-[#050B42] p-1 rounded-full inline-flex items-center gap-1 border border-[#E2E8F0] dark:border-white/10"
              role="group"
              aria-label="Seletor de titularidade e visão"
            >
              <button
                type="button"
                aria-pressed={scope === 'CONSOLIDATED' && currentTab === 'dashboard'}
                onClick={() => handleSelectScope('CONSOLIDATED', 'dashboard')}
                className={`min-h-8 px-3.5 py-1 rounded-full text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  scope === 'CONSOLIDATED' && currentTab === 'dashboard'
                    ? 'bg-white dark:bg-[#11185A] text-[#0F172A] dark:text-white shadow-[0_1px_3px_rgba(15,23,42,0.08)] border border-[#E2E8F0] dark:border-white/15'
                    : 'text-[#64748B] dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white border border-transparent'
                }`}
              >
                <ShieldCheck size={14} strokeWidth={1.75} className="text-[#059669] dark:text-[#10B981] shrink-0" />
                <span>Consolidado</span>
              </button>

              <button
                type="button"
                aria-pressed={scope === 'CPF' && currentTab === 'cpf'}
                onClick={() => handleSelectScope('CPF', 'cpf')}
                className={`min-h-8 px-3.5 py-1 rounded-full text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  scope === 'CPF' && currentTab === 'cpf'
                    ? 'bg-white dark:bg-[#11185A] text-[#0F172A] dark:text-white shadow-[0_1px_3px_rgba(15,23,42,0.08)] border border-[#E2E8F0] dark:border-white/15'
                    : 'text-[#64748B] dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white border border-transparent'
                }`}
              >
                <UserCheck size={14} strokeWidth={1.75} className="text-[#059669] dark:text-[#10B981] shrink-0" />
                <span>CPF</span>
              </button>

              <button
                type="button"
                aria-pressed={scope === 'CNPJ' && currentTab === 'cnpj'}
                onClick={() => handleSelectScope('CNPJ', 'cnpj')}
                className={`min-h-8 px-3.5 py-1 rounded-full text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  scope === 'CNPJ' && currentTab === 'cnpj'
                    ? 'bg-white dark:bg-[#11185A] text-[#0F172A] dark:text-white shadow-[0_1px_3px_rgba(15,23,42,0.08)] border border-[#E2E8F0] dark:border-white/15'
                    : 'text-[#64748B] dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white border border-transparent'
                }`}
              >
                <Building size={14} strokeWidth={1.75} className="text-[#F5B719] shrink-0" />
                <span>CNPJ</span>
              </button>
            </div>
          </div>
        )}

        {/* Compact Funnel Filter & Institution Summary Popover */}
        {filterOpen && (
          <div className="relative">
            <div className="fixed md:absolute left-3 right-3 md:left-auto md:right-0 top-14 md:top-auto md:mt-1 md:w-96 bg-white dark:bg-[#11185A] border border-[#E2E8F0] dark:border-white/15 rounded-2xl shadow-[0_14px_36px_rgba(15,23,42,0.22)] p-4 z-50 space-y-4">
              <div className="flex items-center justify-between pb-2.5 border-b border-[#F1F5F9] dark:border-white/10">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal size={16} strokeWidth={1.75} className="text-[#059669] dark:text-[#10B981]" />
                  <span className="font-display text-sm font-bold text-[#0F172A] dark:text-white">
                    Filtros e Ações Rápidas
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setFilterOpen(false)}
                  aria-label="Fechar filtros"
                  className="p-1 text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                >
                  <X size={16} strokeWidth={1.75} />
                </button>
              </div>

              {/* Scope preference */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="font-semibold text-[#64748B] dark:text-slate-300">
                    Escopo: <strong className="text-[#0F172A] dark:text-white">{scope}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={toggleScopeBar}
                    className="text-xs font-semibold text-[#059669] dark:text-[#10B981] hover:underline cursor-pointer"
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
                  className="min-h-10 px-3 py-2 rounded-xl bg-[#F8FAFC] dark:bg-white/5 border border-[#E2E8F0] dark:border-white/10 text-xs font-semibold text-[#0F172A] dark:text-white hover:border-[#CBD5E1] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Camera size={15} strokeWidth={1.75} className="text-[#059669] dark:text-[#10B981]" />
                  Scanner & Docs
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFilterOpen(false);
                    onNavigate('imports');
                  }}
                  className="min-h-10 px-3 py-2 rounded-xl bg-[#059669] hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <FolderOpen size={15} strokeWidth={1.75} />
                  Importar Extrato
                </button>
              </div>

              {/* Institutions Summary */}
              <div className="space-y-2 pt-2 border-t border-[#F1F5F9] dark:border-white/10">
                <div className="flex items-center justify-between">
                  <span className="font-display text-xs font-bold text-[#0F172A] dark:text-white flex items-center gap-1.5">
                    <Building2 size={14} strokeWidth={1.75} className="text-[#059669] dark:text-[#10B981]" />
                    Instituições ({scopedAccounts.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setFilterOpen(false);
                      onNavigate('accounts');
                    }}
                    className="text-[11px] font-semibold text-[#059669] dark:text-[#10B981] flex items-center gap-0.5 hover:underline cursor-pointer"
                  >
                    Gerenciar <ChevronRight size={13} strokeWidth={1.75} />
                  </button>
                </div>

                {scopedAccounts.length === 0 ? (
                  <p className="text-xs text-[#64748B] dark:text-slate-400">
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
                          <div className="font-display font-bold text-[#0F172A] dark:text-white truncate">
                            {acc.institutionName}
                          </div>
                          <div className="text-[11px] text-[#64748B] dark:text-slate-300 truncate">
                            {acc.accountName}
                          </div>
                        </div>
                        <div className="font-money font-bold text-[#059669] dark:text-white shrink-0">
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
        className="md:hidden bg-white dark:bg-[#0B1252] border-b border-[#E2E8F0] dark:border-white/10 px-3 py-2 flex items-center justify-between gap-2 select-none"
      >
        {showScopeBar ? (
          <div
            className="bg-[#F1F5F9] dark:bg-[#050B42] p-0.5 rounded-full grid grid-cols-3 items-center gap-0.5 border border-[#E2E8F0] dark:border-white/10 flex-1 min-w-0"
            role="group"
            aria-label="Seletor de titularidade e visão"
          >
            <button
              type="button"
              aria-pressed={scope === 'CONSOLIDATED' && currentTab === 'dashboard'}
              onClick={() => handleSelectScope('CONSOLIDATED', 'dashboard')}
              className={`min-h-8 px-1.5 rounded-full text-[11px] font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer truncate ${
                scope === 'CONSOLIDATED' && currentTab === 'dashboard'
                  ? 'bg-white dark:bg-[#11185A] text-[#0F172A] dark:text-white shadow-[0_1px_2px_rgba(15,23,42,0.08)] border border-[#E2E8F0] dark:border-white/15'
                  : 'text-[#64748B] dark:text-slate-300 border border-transparent'
              }`}
            >
              <ShieldCheck size={12} strokeWidth={1.75} className="hidden min-[390px]:inline text-[#059669] dark:text-[#10B981] shrink-0" />
              <span className="truncate">Consolidado</span>
            </button>

            <button
              type="button"
              aria-pressed={scope === 'CPF' && currentTab === 'cpf'}
              onClick={() => handleSelectScope('CPF', 'cpf')}
              className={`min-h-8 px-1.5 rounded-full text-[11px] font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                scope === 'CPF' && currentTab === 'cpf'
                  ? 'bg-white dark:bg-[#11185A] text-[#0F172A] dark:text-white shadow-[0_1px_2px_rgba(15,23,42,0.08)] border border-[#E2E8F0] dark:border-white/15'
                  : 'text-[#64748B] dark:text-slate-300 border border-transparent'
              }`}
            >
              <UserCheck size={12} strokeWidth={1.75} className="hidden min-[390px]:inline text-[#059669] dark:text-[#10B981] shrink-0" />
              <span>CPF</span>
            </button>

            <button
              type="button"
              aria-pressed={scope === 'CNPJ' && currentTab === 'cnpj'}
              onClick={() => handleSelectScope('CNPJ', 'cnpj')}
              className={`min-h-8 px-1.5 rounded-full text-[11px] font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                scope === 'CNPJ' && currentTab === 'cnpj'
                  ? 'bg-white dark:bg-[#11185A] text-[#0F172A] dark:text-white shadow-[0_1px_2px_rgba(15,23,42,0.08)] border border-[#E2E8F0] dark:border-white/15'
                  : 'text-[#64748B] dark:text-slate-300 border border-transparent'
              }`}
            >
              <Building size={12} strokeWidth={1.75} className="hidden min-[390px]:inline text-[#F5B719] shrink-0" />
              <span>CNPJ</span>
            </button>
          </div>
        ) : (
          <span className="text-xs font-semibold text-[#64748B] dark:text-slate-300 truncate">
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
                ? 'bg-[#059669] border-[#059669] text-white'
                : 'bg-[#F8FAFC] dark:bg-[#11185A] border-[#E2E8F0] dark:border-white/15 text-[#0F172A] dark:text-white'
            }`}
          >
            <Filter size={14} strokeWidth={1.75} />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('settings')}
            title="Ver status de sincronização e backup"
            aria-label="Status da sincronização com a nuvem"
            className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-white/10 flex items-center justify-center gap-0.5 text-xs font-semibold cursor-pointer shrink-0"
          >
            {renderSyncIcon()}
          </button>

          {onOpenShare && (
            <button
              type="button"
              onClick={onOpenShare}
              aria-label="Compartilhar ou abrir no celular"
              title="Compartilhar link e QR Code para celular"
              className="w-9 h-9 grid place-items-center rounded-full hover:bg-slate-100 dark:hover:bg-white/10 text-[#0F172A] dark:text-white transition-colors cursor-pointer shrink-0"
            >
              <Share2 size={15} strokeWidth={1.75} />
            </button>
          )}
        </div>
      </div>
    </>
  );
};
