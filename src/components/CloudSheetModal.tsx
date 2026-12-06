import React, { useState } from 'react';
import {
  authorizeGoogleSheets,
  createMasterSpreadsheet,
  extractSpreadsheetId,
  pullFromGoogleSheetDetailed,
  pushBackupToGoogleSheet,
  SheetConflictError,
  SheetSyncOutcome,
  SheetTransactionRow,
} from '../services/googleSheetsSyncService';
import { openGoogleDrivePicker } from '../services/googleWorkspace';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  FilePlus,
  FileSpreadsheet,
  FolderOpen,
  Loader2,
  RefreshCw,
  UploadCloud,
  X,
} from 'lucide-react';

export interface CloudSheetModalProps {
  isOpen?: boolean;
  onClose?: () => void;
  spreadsheetId?: string; // Ex: "1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms"
  onSaveSpreadsheetId?: (id: string) => void;
  onOpenFullHub?: () => void;
  currentTransactions: SheetTransactionRow[];
  onSyncTransactions: (updatedRows: SheetTransactionRow[]) => Promise<SheetSyncOutcome | void>;
}

export function CloudSheetModal({
  isOpen = true,
  onClose,
  spreadsheetId: initialSpreadsheetId = '',
  onSaveSpreadsheetId,
  onOpenFullHub,
  currentTransactions,
  onSyncTransactions,
}: CloudSheetModalProps) {
  const [spreadsheetInput, setSpreadsheetInput] = useState(initialSpreadsheetId);
  const [activeSpreadsheetId, setActiveSpreadsheetId] = useState(
    extractSpreadsheetId(initialSpreadsheetId)
  );
  const [loading, setLoading] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(
    null
  );

  if (!isOpen) return null;

  const linkSpreadsheet = (id: string, message: string) => {
    setSpreadsheetInput(id);
    setActiveSpreadsheetId(id);
    onSaveSpreadsheetId?.(id);
    setConflict(false);
    setStatusMsg({ text: message, type: 'success' });
  };

  // Cria a Planilha Mestre no Drive do usuário (abas: Colar_Extrato, Transacoes, LEIA-ME)
  const handleCreateMaster = async () => {
    setLoading(true);
    setStatusMsg({ text: 'Criando a planilha mestre no seu Google Drive...', type: 'info' });
    try {
      const created = await createMasterSpreadsheet();
      linkSpreadsheet(
        created.spreadsheetId,
        'Planilha mestre criada e vinculada. Clique em "Salvar no Drive" para enviar seus lançamentos.'
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao criar a planilha.';
      setStatusMsg({ text: `Erro: ${msg}`, type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  // Escolher uma planilha existente pelo Google Picker (libera o acesso do app a esse arquivo)
  const handleChooseFromDrive = async () => {
    setLoading(true);
    setStatusMsg({ text: 'Abrindo o seletor do Google Drive...', type: 'info' });
    try {
      const token = await authorizeGoogleSheets();
      const picked = await openGoogleDrivePicker(token);
      if (!picked) {
        setStatusMsg(null);
        return;
      }
      if (picked.mimeType !== 'application/vnd.google-apps.spreadsheet') {
        setStatusMsg({
          text: 'Escolha uma Planilha Google. Se for um arquivo .xlsx, abra no Drive e use "Salvar como Planilha Google".',
          type: 'error',
        });
        return;
      }
      linkSpreadsheet(picked.id, `Planilha "${picked.name}" vinculada com sucesso.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao abrir o Google Drive.';
      setStatusMsg({ text: `Erro: ${msg}`, type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const handleApplySpreadsheetId = () => {
    const clean = extractSpreadsheetId(spreadsheetInput);
    if (!clean) {
      setStatusMsg({ text: 'Informe um ID ou link válido de planilha Google.', type: 'error' });
      return;
    }
    linkSpreadsheet(clean, `Planilha vinculada (ID: ${clean}). Se der erro de permissão, use "Escolher no Drive".`);
  };

  // Atualiza o sistema com o que você alterou na planilha
  const handlePullUpdates = async () => {
    const targetId = activeSpreadsheetId || extractSpreadsheetId(spreadsheetInput);
    if (!targetId) {
      setStatusMsg({ text: 'Informe a planilha do Google antes de sincronizar.', type: 'error' });
      return;
    }

    setLoading(true);
    setConflict(false);
    setStatusMsg({ text: 'Lendo alterações da planilha...', type: 'info' });
    try {
      const { rows, rejected } = await pullFromGoogleSheetDetailed(targetId);
      const outcome = await onSyncTransactions(rows);
      const summary = outcome
        ? `${outcome.updatedCount} atualizado(s), ${outcome.createdCount} novo(s), ${outcome.duplicatesCount} duplicado(s) ignorado(s)`
        : `${rows.length} linha(s) lida(s)`;
      const rejectedText =
        rejected.length > 0
          ? ` ${rejected.length} linha(s) ignorada(s): ${rejected
              .slice(0, 3)
              .map((r) => `linha ${r.rowNumber} (${r.reason})`)
              .join('; ')}${rejected.length > 3 ? '…' : ''}.`
          : '';
      setStatusMsg({
        text: `Sincronizado! ${summary}.${rejectedText}`,
        type: rejected.length > 0 ? 'info' : 'success',
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao sincronizar planilha.';
      setStatusMsg({ text: `Erro: ${msg}`, type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  // Salva os lançamentos do sistema na planilha do Google Drive
  const handleBackupToDrive = async (force = false) => {
    const targetId = activeSpreadsheetId || extractSpreadsheetId(spreadsheetInput);
    if (!targetId) {
      setStatusMsg({ text: 'Informe a planilha do Google antes de enviar.', type: 'error' });
      return;
    }

    setLoading(true);
    setStatusMsg({ text: 'Enviando para o Google Drive...', type: 'info' });
    try {
      await pushBackupToGoogleSheet(targetId, currentTransactions, undefined, { force });
      setConflict(false);
      setStatusMsg({
        text: `${currentTransactions.length} lançamentos salvos com sucesso no Google Sheets!`,
        type: 'success',
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao enviar para o Drive.';
      setConflict(err instanceof SheetConflictError);
      setStatusMsg({ text: `Erro: ${msg}`, type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Planilha na Nuvem & Backup Google Drive"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-900/60 backdrop-blur-sm animate-fadeIn"
    >
      <div className="flex flex-col w-full max-w-4xl max-h-[92vh] bg-[var(--background-modal)] dark:bg-slate-900 rounded-2xl border border-[var(--border-highlight)] dark:border-slate-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 grid place-items-center">
              <FileSpreadsheet size={22} />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                Planilha na Nuvem &amp; Backup Google Drive
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Edite na nuvem, puxe alterações para o sistema ou salve backups com 1 toque
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onOpenFullHub && (
              <button
                type="button"
                onClick={onOpenFullHub}
                className="px-3 min-h-9 rounded-lg bg-[var(--sf-button-bg)] hover:bg-[var(--sf-button-hover)] text-[var(--sf-button-text)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span>Abrir na Central Completa</span>
                <ArrowRight size={14} />
              </button>
            )}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="w-9 h-9 rounded-lg grid place-items-center text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                aria-label="Fechar"
              >
                <X size={18} />
              </button>
            )}
          </div>
        </div>

        {/* Controls & Configuration Bar */}
        <div className="p-4 sm:p-5 space-y-3 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
            <div className="flex-1 flex gap-2">
              <input
                type="text"
                value={spreadsheetInput}
                onChange={(e) => setSpreadsheetInput(e.target.value)}
                placeholder="Cole o Link ou ID da Planilha Google (ex: 1BxiMVs0XRA5...)"
                className="flex-1 px-3.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <button
                type="button"
                onClick={handleApplySpreadsheetId}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-lg cursor-pointer whitespace-nowrap transition-colors"
              >
                Vincular
              </button>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => void handleCreateMaster()}
                disabled={loading}
                className="flex-1 sm:flex-none px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <FilePlus size={14} />
                Criar planilha mestre
              </button>

              <button
                type="button"
                onClick={() => void handleChooseFromDrive()}
                disabled={loading}
                className="flex-1 sm:flex-none px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <FolderOpen size={14} />
                Escolher no Drive
              </button>

              <button
                type="button"
                onClick={handlePullUpdates}
                disabled={loading || !activeSpreadsheetId}
                className="flex-1 sm:flex-none px-3.5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50 flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-sm"
              >
                {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                Atualizar Sistema (Puxar)
              </button>

              <button
                type="button"
                onClick={() => void handleBackupToDrive(false)}
                disabled={loading || !activeSpreadsheetId}
                className="flex-1 sm:flex-none px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <UploadCloud size={14} />
                Salvar no Drive (Enviar)
              </button>

              {activeSpreadsheetId && (
                <a
                  href={`https://docs.google.com/spreadsheets/d/${activeSpreadsheetId}/edit`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-2 text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 rounded-lg border border-slate-200 dark:border-slate-700 grid place-items-center transition-colors"
                  title="Abrir no Google Sheets em nova aba"
                >
                  <ExternalLink size={15} />
                </a>
              )}
            </div>
          </div>

          {statusMsg && (
            <div
              className={`flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium rounded-lg border ${
                statusMsg.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800'
                  : statusMsg.type === 'error'
                    ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-800'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
              }`}
            >
              {statusMsg.type === 'success' ? (
                <CheckCircle2 size={15} className="shrink-0 text-emerald-600" />
              ) : statusMsg.type === 'error' ? (
                <AlertCircle size={15} className="shrink-0 text-rose-600" />
              ) : (
                <RefreshCw size={15} className="shrink-0 text-slate-500 animate-spin" />
              )}
              <span>{statusMsg.text}</span>
            </div>
          )}

          {conflict && (
            <button
              type="button"
              onClick={() => void handleBackupToDrive(true)}
              disabled={loading}
              className="text-xs font-semibold text-rose-700 dark:text-rose-300 underline underline-offset-2 disabled:opacity-50 cursor-pointer"
            >
              Enviar mesmo assim (sobrescreve a planilha)
            </button>
          )}
        </div>

        {/* Embedded Google Sheet or Empty State */}
        <div className="flex-1 p-4 sm:p-5 overflow-auto bg-slate-100/50 dark:bg-slate-950/40 min-h-[350px]">
          {activeSpreadsheetId ? (
            <div className="w-full h-[520px] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-inner">
              <iframe
                src={`https://docs.google.com/spreadsheets/d/${activeSpreadsheetId}/edit?rm=minimal`}
                className="w-full h-full border-0"
                title="Planilha Google Sheets Finance IA"
                allow="clipboard-read; clipboard-write"
              />
            </div>
          ) : (
            <div className="h-64 flex flex-col items-center justify-center text-center p-6 bg-white dark:bg-slate-900 rounded-xl border border-dashed border-slate-300 dark:border-slate-700">
              <FileSpreadsheet size={40} className="text-slate-300 dark:text-slate-600 mb-2" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                Nenhuma planilha vinculada no momento
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md">
                Clique em <strong>Criar planilha mestre</strong> para o app criar a planilha no seu
                Drive, ou em <strong>Escolher no Drive</strong> para usar uma que você já tem.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
