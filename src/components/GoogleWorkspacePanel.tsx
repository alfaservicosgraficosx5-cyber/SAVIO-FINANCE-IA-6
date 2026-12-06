import React, { useState, useEffect } from 'react';
import type { Account, Transaction, Boleto } from '../types';
import { FullBackupPayload } from '../utils/backup';
import {
  signInWithGoogleWorkspace,
  clearWorkspaceToken,
  getWorkspaceAccessToken,
  subscribeWorkspaceAuthChange,
  exportToGoogleSheets,
  syncBoletoToCalendar,
  backupToGoogleDrive,
} from '../services/googleWorkspace';
import {
  FileSpreadsheet,
  Calendar,
  HardDrive,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  RefreshCw,
  LogOut,
  ArrowRight,
} from 'lucide-react';
import { Sheet } from './Sheet';
import { GoogleSignInButton } from './GoogleSignInButton';

interface GoogleWorkspacePanelProps {
  transactions: Transaction[];
  accounts?: Account[];
  boletos: Boleto[];
  fullBackup: FullBackupPayload;
  onOpenSheetsHub?: () => void;
}

type PendingWorkspaceConfirm =
  | { type: 'CALENDAR'; boleto: Boleto }
  | { type: 'EXPORT_SHEETS' }
  | { type: 'DRIVE_BACKUP' };

export const GoogleWorkspacePanel: React.FC<GoogleWorkspacePanelProps> = ({
  transactions,
  accounts = [],
  boletos,
  fullBackup,
  onOpenSheetsHub,
}) => {
  const [token, setToken] = useState<string | null>(() => getWorkspaceAccessToken());
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [sheetUrl, setSheetUrl] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingWorkspaceConfirm | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeWorkspaceAuthChange((snap) => {
      setToken(snap.hasToken ? getWorkspaceAccessToken() : null);
    });
    return unsubscribe;
  }, []);

  const handleLogin = async () => {
    setLoading(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      const res = await signInWithGoogleWorkspace();
      setToken(res.accessToken);
      setStatusMessage('Autenticado com sucesso no Google Workspace (token apenas em memória)!');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro desconhecido';
      setErrorMessage(`Erro na autenticação com Google Workspace: ${msg}`);
    } finally {
      setLoading(false);
    }
  };

  const handleDisconnect = () => {
    clearWorkspaceToken();
    setToken(null);
    setStatusMessage('Sessão Google Workspace encerrada com segurança.');
    setErrorMessage('');
  };

  const requestExportSheets = () => {
    if (!token) {
      setErrorMessage('Faça login com Google Workspace primeiro.');
      return;
    }
    setPendingConfirm({ type: 'EXPORT_SHEETS' });
  };

  const confirmExportSheets = async () => {
    if (!token) return;
    setPendingConfirm(null);
    setLoading(true);
    setErrorMessage('');
    setSheetUrl(null);
    try {
      const url = await exportToGoogleSheets(token, transactions, accounts);
      setSheetUrl(url);
      setStatusMessage('Planilha criada com sucesso no Google Sheets com banco e conta identificados.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha na exportação.';
      if (msg.toLowerCase().includes('expirad') || msg.includes('401')) {
        setToken(null);
      }
      setErrorMessage(`Erro ao exportar para o Google Sheets: ${msg}`);
    } finally {
      setLoading(false);
    }
  };

  const requestSyncCalendar = (boleto: Boleto) => {
    if (!token) {
      setErrorMessage('Faça login com Google Workspace primeiro.');
      return;
    }
    setPendingConfirm({ type: 'CALENDAR', boleto });
  };

  const confirmSyncCalendar = async (boleto: Boleto) => {
    if (!token) return;
    setPendingConfirm(null);
    setLoading(true);
    setErrorMessage('');
    try {
      await syncBoletoToCalendar(token, boleto);
      setStatusMessage(`Vencimento de ${boleto.beneficiario} adicionado ao Google Calendar!`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao sincronizar.';
      if (msg.toLowerCase().includes('expirad') || msg.includes('401')) {
        setToken(null);
      }
      setErrorMessage(`Erro ao sincronizar com Google Calendar: ${msg}`);
    } finally {
      setLoading(false);
    }
  };

  const requestDriveBackup = () => {
    if (!token) {
      setErrorMessage('Faça login com Google Workspace primeiro.');
      return;
    }
    setPendingConfirm({ type: 'DRIVE_BACKUP' });
  };

  const confirmDriveBackup = async () => {
    if (!token) return;
    setPendingConfirm(null);
    setLoading(true);
    setErrorMessage('');
    try {
      await backupToGoogleDrive(token, fullBackup);
      setStatusMessage('Backup completo salvo com sucesso no Google Drive!');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha no backup.';
      if (msg.toLowerCase().includes('expirad') || msg.includes('401')) {
        setToken(null);
      }
      setErrorMessage(`Erro ao salvar backup no Google Drive: ${msg}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="sf-card p-5 sm:p-6 space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="px-2 py-0.5 bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300 rounded-md text-[10px] font-bold">
              GOOGLE WORKSPACE
            </span>
            <h3 className="font-display text-base sm:text-lg font-extrabold text-[var(--text-primary)]">
              Integração Gmail, Drive, Sheets &amp; Calendar
            </h3>
          </div>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
            Leia extratos do Gmail em Extrações, gerencie planilhas na Central de Planilhas, agende vencimentos e salve backups no Drive.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenSheetsHub && (
            <button
              type="button"
              onClick={onOpenSheetsHub}
              className="px-3.5 min-h-[42px] rounded-xl bg-[var(--sf-button-bg)] hover:bg-[var(--sf-button-hover)] text-[var(--sf-button-text)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Central de Planilhas</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}

          {!token ? (
            <GoogleSignInButton
              onClick={handleLogin}
              disabled={loading}
              label="Conectar com Google"
            />
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-3.5 py-2 rounded-xl text-xs text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Conectado</span>
              </div>
              <button
                type="button"
                onClick={handleLogin}
                disabled={loading}
                title="Renovar autorização OAuth"
                className="px-3 min-h-9 rounded-xl border border-[var(--border-default)] text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--background-elevated)] flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Reconectar
              </button>
              <button
                type="button"
                onClick={handleDisconnect}
                disabled={loading}
                title="Desconectar sessão Google Workspace"
                className="px-3 min-h-9 rounded-xl border border-[var(--border-default)] text-xs font-semibold text-red-600 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" /> Sair
              </button>
            </div>
          )}
        </div>
      </div>

      {statusMessage && (
        <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs sm:text-sm font-semibold text-emerald-800 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{statusMessage}</span>
          </div>
          {sheetUrl && (
            <a
              href={sheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 underline font-bold"
            >
              Abrir planilha <ExternalLink size={14} />
            </a>
          )}
        </div>
      )}

      {errorMessage && (
        <div className="p-3.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-xl text-xs sm:text-sm font-semibold text-red-700 dark:text-red-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {token && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-[var(--border-default)]">
          <div className="bg-[var(--background-elevated)] border border-[var(--border-default)] p-4 rounded-2xl flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center gap-2 font-bold text-[var(--text-primary)] text-xs mb-1">
                <FileSpreadsheet className="w-4 h-4 text-emerald-500" /> Google Sheets
              </div>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Exportar lançamentos para nova planilha segura no Google Sheets.
              </p>
            </div>
            <button
              type="button"
              onClick={requestExportSheets}
              disabled={loading}
              className="w-full min-h-11 bg-[var(--sf-button-bg)] hover:bg-[var(--sf-button-hover)] text-[var(--sf-button-text)] rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              Exportar para Sheets
            </button>
          </div>

          <div className="bg-[var(--background-elevated)] border border-[var(--border-default)] p-4 rounded-2xl flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center gap-2 font-bold text-[var(--text-primary)] text-xs mb-1">
                <HardDrive className="w-4 h-4 text-blue-500" /> Google Drive
              </div>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Salvar backup JSON na pasta dedicada no seu Google Drive.
              </p>
            </div>
            <button
              type="button"
              onClick={requestDriveBackup}
              disabled={loading}
              className="w-full min-h-11 bg-[var(--sf-button-bg)] hover:bg-[var(--sf-button-hover)] text-[var(--sf-button-text)] rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              Fazer Backup no Drive
            </button>
          </div>

          <div className="bg-[var(--background-elevated)] border border-[var(--border-default)] p-4 rounded-2xl flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center gap-2 font-bold text-[var(--text-primary)] text-xs mb-1">
                <Calendar className="w-4 h-4 text-amber-500" /> Google Calendar
              </div>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Agendar vencimentos de boletos pendentes.
              </p>
            </div>
            <div className="space-y-1.5 max-h-28 overflow-y-auto">
              {boletos.filter((b) => b.status === 'PENDING').slice(0, 3).map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => requestSyncCalendar(b)}
                  className="w-full text-left px-2.5 min-h-9 bg-[var(--background-card)] hover:bg-[var(--background-selected)] border border-[var(--border-default)] rounded-lg text-[11px] truncate text-[var(--text-primary)] cursor-pointer"
                >
                  Agendar: {b.beneficiario} ({b.vencimento})
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <Sheet
        open={Boolean(pendingConfirm)}
        onClose={() => setPendingConfirm(null)}
        title={
          pendingConfirm?.type === 'CALENDAR'
            ? 'Agendar no Google Calendar'
            : pendingConfirm?.type === 'EXPORT_SHEETS'
              ? 'Confirmar criação no Google Sheets'
              : 'Confirmar backup no Google Drive'
        }
        subtitle={pendingConfirm?.type === 'CALENDAR' ? pendingConfirm.boleto.beneficiario : undefined}
      >
        {pendingConfirm && (
          <div className="space-y-4">
            {pendingConfirm.type === 'CALENDAR' && (
              <p className="text-sm text-[var(--text-primary)]">
                Deseja criar um lembrete de vencimento para <strong>{pendingConfirm.boleto.beneficiario}</strong> na data{' '}
                <strong>{pendingConfirm.boleto.vencimento.split('-').reverse().join('/')}</strong>?
              </p>
            )}
            {pendingConfirm.type === 'EXPORT_SHEETS' && (
              <p className="text-sm text-[var(--text-primary)]">
                Será criada uma nova planilha no Google Sheets contendo{' '}
                <strong>{transactions.length} lançamento(s)</strong> (com proteção contra fórmulas maliciosas). Deseja prosseguir?
              </p>
            )}
            {pendingConfirm.type === 'DRIVE_BACKUP' && (
              <p className="text-sm text-[var(--text-primary)]">
                Um arquivo JSON de backup completo será enviado para sua pasta no Google Drive. Deseja confirmar?
              </p>
            )}
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="flex-1 min-h-12 border border-[var(--border-default)] rounded-xl text-sm font-semibold text-[var(--text-primary)] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  if (pendingConfirm.type === 'CALENDAR') {
                    void confirmSyncCalendar(pendingConfirm.boleto);
                  } else if (pendingConfirm.type === 'EXPORT_SHEETS') {
                    void confirmExportSheets();
                  } else {
                    void confirmDriveBackup();
                  }
                }}
                className="flex-[1.5] min-h-12 bg-[var(--sf-button-bg)] hover:bg-[var(--sf-button-hover)] text-[var(--sf-button-text)] rounded-xl text-sm font-bold cursor-pointer"
              >
                Confirmar ação
              </button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
};
