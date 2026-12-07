import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  GitBranch,
  Info,
  Loader2,
  Paintbrush,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  KNOWN_WORKBOOK_SHEETS,
  type ExcelAuditReport,
  type ExcelAuditSeverity,
  type ExcelEditedExportResult,
  type ExcelNaturalQueryAnswer,
  type ExcelReadCommand,
  type ExcelVisualProposal,
  type ExcelWorkbookSession,
} from '../../types-sub/excelIntel';
import {
  executeExcelReadCommand,
  openAndInspectExcelWorkbook,
} from '../../domain/excel/ExcelReaderInterpreterService';
import { generateWorkbookAuditReport } from '../../domain/excel/ExcelAuditService';
import {
  buildVisualImprovementProposals,
  executeAuthorizedVisualEdits,
} from '../../domain/excel/ExcelSafeEditorService';
import { askExcelAssistantWithOptionalAi } from '../../domain/excel/ExcelNaturalQueryService';

type WorkspaceTab = 'ABAS' | 'INTERPRETACAO' | 'AUDITORIA' | 'EDICAO' | 'CONSULTAS';

const BENCHMARK_QUESTIONS = [
  'Quanto recebi neste mês?',
  'Quanto gastei neste ano?',
  'Quais clientes possuem pagamentos pendentes?',
  'Quais boletos estão sem data de vencimento?',
  'Quais são minhas receitas por mês?',
  'Quais são minhas despesas por categoria?',
  'Quanto recebi do Boticário?',
  'Quais faturas de cartão estão pendentes?',
  'Existem lançamentos duplicados?',
  'Quais informações precisam ser corrigidas?',
] as const;

const READ_COMMANDS: ExcelReadCommand[] = [
  'ABRIR_EXCEL',
  'LER_ABAS',
  'LER_CABECALHOS',
  'LER_LINHAS',
  'LER_CELULAS',
  'LER_FORMULAS',
  'LER_FORMATACAO',
  'LER_DATAS',
  'LER_VALORES',
  'LER_CATEGORIAS',
  'MAPEAR_RELACIONAMENTOS',
];

const SEVERITY_LABEL: Record<ExcelAuditSeverity, string> = {
  ERRO_CONFIRMADO: 'Erro confirmado',
  POSSIVEL_INCONSISTENCIA: 'Possível inconsistência',
  INFORMACAO_AUSENTE: 'Informação ausente',
  SUGESTAO_MELHORIA: 'Sugestão de melhoria',
};

const PURPOSE_LABEL: Record<string, string> = {
  DOCUMENTACAO: 'Documentação e instruções',
  PAINEL_INDICADORES: 'Painel de indicadores',
  RESUMO_MENSAL: 'Resumo mensal consolidado',
  RECEITAS: 'Lançamentos de receitas',
  DESPESAS: 'Lançamentos de despesas',
  FATURAS_CARTAO: 'Faturas de cartão',
  BOLETOS: 'Controle de boletos',
  BOLETOS_SEM_DATA: 'Boletos sem vencimento',
  RECEBIMENTOS_PARCEIRO: 'Recebimentos Boticário',
  CLIENTES: 'Cadastro e cobrança de clientes',
  CONCILIACAO: 'Conciliação financeira',
  PENDENCIAS: 'Pendências financeiras',
  DICIONARIO_DADOS: 'Dicionário de dados',
  DESCONHECIDA: 'Aba personalizada',
};

function downloadBytesAsFile(bytes: Uint8Array, fileName: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const copy = new Uint8Array(bytes);
  const blob = new Blob([copy], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export const ExcelInteligentePanel: React.FC = () => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [session, setSession] = useState<ExcelWorkbookSession | null>(null);
  const [auditReport, setAuditReport] = useState<ExcelAuditReport | null>(null);
  const [proposals, setProposals] = useState<ExcelVisualProposal[]>([]);
  const [userAuthorizedEdit, setUserAuthorizedEdit] = useState(false);
  const [exportResult, setExportResult] = useState<ExcelEditedExportResult | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('ABAS');
  const [selectedSheetName, setSelectedSheetName] = useState<string>('');
  const [selectedReadCommand, setSelectedReadCommand] = useState<ExcelReadCommand>('LER_ABAS');
  const [auditSeverityFilter, setAuditSeverityFilter] = useState<ExcelAuditSeverity | 'TODAS'>('TODAS');

  const [progressPct, setProgressPct] = useState<number>(0);
  const [progressStage, setProgressStage] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [questionInput, setQuestionInput] = useState<string>('');
  const [queryLoading, setQueryLoading] = useState<boolean>(false);
  const [queryAnswers, setQueryAnswers] = useState<ExcelNaturalQueryAnswer[]>([]);

  const selectedSheet = useMemo(() => {
    if (!session) return null;
    return session.sheets.find((s) => s.name === selectedSheetName) || session.sheets[0] || null;
  }, [session, selectedSheetName]);

  const activeCommandPreview = useMemo(() => {
    if (!session) return null;
    return executeExcelReadCommand(
      session,
      selectedReadCommand,
      selectedSheet?.name
    );
  }, [session, selectedReadCommand, selectedSheet]);

  const filteredFindings = useMemo(() => {
    if (!auditReport) return [];
    if (auditSeverityFilter === 'TODAS') return auditReport.findings;
    return auditReport.findings.filter((f) => f.severity === auditSeverityFilter);
  }, [auditReport, auditSeverityFilter]);

  const handleTriggerImport = () => {
    setErrorMessage(null);
    fileInputRef.current?.click();
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.xlsx') && !lower.endsWith('.xls')) {
      setErrorMessage('Formato inválido. Selecione uma planilha Excel (.xlsx ou .xls).');
      return;
    }

    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    setExportResult(null);
    setUserAuthorizedEdit(false);
    setQueryAnswers([]);
    setProgressPct(5);
    setProgressStage(`Carregando "${file.name}"...`);

    try {
      const arrayBuf = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuf);
      const loadedSession = await openAndInspectExcelWorkbook({
        bytes,
        fileName: file.name,
        onProgress: (pct, stage) => {
          setProgressPct(pct);
          setProgressStage(stage);
        },
      });
      const report = generateWorkbookAuditReport(loadedSession);
      const suggested = buildVisualImprovementProposals(loadedSession);

      setSession(loadedSession);
      setAuditReport(report);
      setProposals(suggested);
      setSelectedSheetName(loadedSession.sheets[0]?.name || '');
      setActiveTab('ABAS');
      setStatusMessage(
        `Planilha "${file.name}" lida com sucesso (${loadedSession.sheets.length} aba(s), ${loadedSession.totalRecordsCount} registro(s), backup em memória criado).`
      );
    } catch (err) {
      setProgressPct(0);
      setProgressStage('');
      setErrorMessage(
        err instanceof Error
          ? `Não foi possível ler o arquivo Excel: ${err.message}`
          : 'Erro inesperado ao abrir a planilha Excel.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleReadWorkbook = async () => {
    if (!session) {
      setErrorMessage('Importe uma planilha Excel (.xlsx ou .xls) primeiro.');
      return;
    }
    setBusy(true);
    setErrorMessage(null);
    try {
      const refreshed = await openAndInspectExcelWorkbook({
        bytes: session.backup.originalBytes,
        fileName: session.fileName,
        onProgress: (pct, stage) => {
          setProgressPct(pct);
          setProgressStage(stage);
        },
      });
      setSession(refreshed);
      setActiveTab('ABAS');
      setStatusMessage(
        `Leitura completa executada: ${refreshed.sheets.length} abas e ${refreshed.totalFormulasCount} fórmulas preservadas.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Falha na leitura completa da planilha.');
    } finally {
      setBusy(false);
    }
  };

  const handleInterpretData = () => {
    if (!session) {
      setErrorMessage('Importe uma planilha Excel antes de interpretar os dados.');
      return;
    }
    setErrorMessage(null);
    setActiveTab('INTERPRETACAO');
    setStatusMessage(
      `Dados interpretados contextualmente em ${session.sheets.length} aba(s) e ${session.relationships.length} relacionamento(s) cruzado(s).`
    );
  };

  const handleAuditWorkbook = () => {
    if (!session) {
      setErrorMessage('Importe uma planilha Excel antes de auditar.');
      return;
    }
    setErrorMessage(null);
    setProgressPct(100);
    setProgressStage('Auditoria financeira e estrutural concluída.');
    const freshAudit = generateWorkbookAuditReport(session);
    setAuditReport(freshAudit);
    setActiveTab('AUDITORIA');
    setStatusMessage(
      `Auditoria concluída: ${freshAudit.summary.confirmedErrors} erro(s), ${freshAudit.summary.possibleInconsistencies} inconsistência(s) e ${freshAudit.summary.missingInformation} campo(s) ausente(s).`
    );
  };

  const handleSuggestImprovements = () => {
    if (!session) {
      setErrorMessage('Importe uma planilha Excel antes de gerar sugestões.');
      return;
    }
    setErrorMessage(null);
    const freshProposals = buildVisualImprovementProposals(session);
    setProposals(freshProposals);
    setUserAuthorizedEdit(false);
    setActiveTab('EDICAO');
    setStatusMessage(
      `${freshProposals.length} melhoria(s) visual(is) proposta(s). Selecione o que deseja aprovar e autorize antes de editar.`
    );
  };

  const handleExecuteVisualEdit = async () => {
    if (!session) {
      setErrorMessage('Importe uma planilha Excel antes de editar a formatação.');
      return;
    }
    setActiveTab('EDICAO');
    if (!userAuthorizedEdit) {
      setErrorMessage(
        'Marque a caixa de autorização explícita antes de aplicar melhorias visuais na cópia da planilha.'
      );
      return;
    }
    setBusy(true);
    setErrorMessage(null);
    setProgressPct(45);
    setProgressStage('Aplicando formatação segura na cópia da planilha e validando fórmulas...');

    try {
      const result = await executeAuthorizedVisualEdits({
        session,
        proposals,
        userAuthorized: userAuthorizedEdit,
      });
      setExportResult(result);
      setProgressPct(100);
      setProgressStage('Cópia editada gerada e validada sem perda de dados ou fórmulas.');
      setStatusMessage(
        `Formatação aplicada com segurança em "${result.outputFileName}". Todas as ${result.validation.editedFormulaCount} fórmula(s) e valores financeiros permanecem intactos.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Erro ao editar formatação da planilha.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportExcel = async () => {
    if (!session) {
      setErrorMessage('Importe uma planilha Excel antes de exportar.');
      return;
    }
    setErrorMessage(null);

    if (exportResult) {
      downloadBytesAsFile(exportResult.editedBytes, exportResult.outputFileName);
      setStatusMessage(`Arquivo "${exportResult.outputFileName}" exportado sem sobrescrever o original.`);
      return;
    }

    // Export clean copy or approved copy if user authorized
    const hasApproved = proposals.some((p) => p.approved);
    if (hasApproved && userAuthorizedEdit) {
      setBusy(true);
      try {
        const res = await executeAuthorizedVisualEdits({
          session,
          proposals,
          userAuthorized: true,
        });
        setExportResult(res);
        downloadBytesAsFile(res.editedBytes, res.outputFileName);
        setStatusMessage(`Cópia editada "${res.outputFileName}" exportada e validada.`);
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Erro ao exportar planilha.');
      } finally {
        setBusy(false);
      }
      return;
    }

    downloadBytesAsFile(session.backup.originalBytes, session.backup.backupFileName);
    setStatusMessage(
      `Cópia preservada "${session.backup.backupFileName}" exportada (original preservado).`
    );
  };

  const handleAskQuestion = async (rawQuestion: string) => {
    const clean = rawQuestion.trim();
    if (!clean || !session || !auditReport) return;

    setQueryLoading(true);
    setErrorMessage(null);
    try {
      const answer = await askExcelAssistantWithOptionalAi(session, auditReport, clean);
      setQueryAnswers((prev) => [answer, ...prev]);
      setQuestionInput('');
      setActiveTab('CONSULTAS');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Não foi possível consultar os dados.');
    } finally {
      setQueryLoading(false);
    }
  };

  const approvedCount = proposals.filter((p) => p.approved).length;
  const errorsFoundCount = auditReport
    ? auditReport.summary.confirmedErrors +
      auditReport.summary.possibleInconsistencies +
      auditReport.summary.missingInformation
    : 0;

  return (
    <div className="space-y-4 min-w-0">
      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls"
        onChange={handleFileSelected}
        className="hidden"
        aria-label="Selecionar arquivo Excel (.xlsx ou .xls)"
      />

      {/* Header & Main 7 Action Controls */}
      <section className="sf-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-display text-base sm:text-lg font-extrabold text-[var(--text-primary)]">
              Leitor e Editor Inteligente de Planilhas Excel
            </h3>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-0.5">
              Importa arquivos .xlsx e .xls, interpreta abas e fórmulas, audita inconsistências e organiza visualmente uma cópia sem alterar seus lançamentos.
            </p>
          </div>
          {session && (
            <div className="text-xs text-[var(--text-secondary)] shrink-0">
              <strong className="text-[var(--text-primary)]">{session.fileName}</strong>
              {' · '}
              <span>{session.recognizedKnownSheets.length}/13 abas padrão</span>
            </div>
          )}
        </div>

        {/* Exact 7 Requested Touch-Friendly Buttons */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          <button
            type="button"
            onClick={handleTriggerImport}
            disabled={busy}
            className="min-h-[44px] px-3 py-2 rounded-[var(--sf-btn-radius,10px)] bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <Upload size={14} className="shrink-0" />
            <span>IMPORTAR EXCEL</span>
          </button>

          <button
            type="button"
            onClick={handleReadWorkbook}
            disabled={!session || busy}
            className="min-h-[44px] px-3 py-2 rounded-[var(--sf-btn-radius,10px)] border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-[var(--text-primary)] text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45"
          >
            <Eye size={14} className="shrink-0" />
            <span>LER PLANILHA</span>
          </button>

          <button
            type="button"
            onClick={handleInterpretData}
            disabled={!session || busy}
            className="min-h-[44px] px-3 py-2 rounded-[var(--sf-btn-radius,10px)] border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-[var(--text-primary)] text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45"
          >
            <Sparkles size={14} className="shrink-0" />
            <span>INTERPRETAR DADOS</span>
          </button>

          <button
            type="button"
            onClick={handleAuditWorkbook}
            disabled={!session || busy}
            className="min-h-[44px] px-3 py-2 rounded-[var(--sf-btn-radius,10px)] border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-[var(--text-primary)] text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45"
          >
            <ShieldCheck size={14} className="shrink-0" />
            <span>AUDITAR PLANILHA</span>
          </button>

          <button
            type="button"
            onClick={handleSuggestImprovements}
            disabled={!session || busy}
            className="min-h-[44px] px-3 py-2 rounded-[var(--sf-btn-radius,10px)] border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-[var(--text-primary)] text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45"
          >
            <Paintbrush size={14} className="shrink-0" />
            <span>SUGERIR MELHORIAS</span>
          </button>

          <button
            type="button"
            onClick={handleExecuteVisualEdit}
            disabled={!session || busy}
            className="min-h-[44px] px-3 py-2 rounded-[var(--sf-btn-radius,10px)] border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-[var(--text-primary)] text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45"
          >
            <FileSpreadsheet size={14} className="shrink-0" />
            <span>EDITAR FORMATAÇÃO</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={!session || busy}
            className="min-h-[44px] px-3 py-2 rounded-[var(--sf-btn-radius,10px)] bg-emerald-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45"
          >
            <Download size={14} className="shrink-0" />
            <span>EXPORTAR EXCEL</span>
          </button>
        </div>

        {/* Progress Bar */}
        {(busy || progressPct > 0) && (
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span className="truncate">{progressStage || 'Pronto'}</span>
              <span className="font-bold tabular-nums text-[var(--text-primary)]">{progressPct}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-[var(--sf-surface-muted)] overflow-hidden">
              <div
                className="h-full bg-[var(--sf-button-bg)] transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(0, progressPct))}%` }}
              />
            </div>
          </div>
        )}

        {/* Counters */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--border-default)]">
            <span className="text-[11px] font-semibold text-[var(--text-secondary)] block">
              Abas identificadas
            </span>
            <strong className="text-lg font-extrabold tabular-nums text-[var(--text-primary)]">
              {session ? `${session.sheets.length}` : '0'}
            </strong>
            <span className="text-[11px] text-[var(--text-muted)] block">
              {session ? `${session.recognizedKnownSheets.length} de 13 esperadas` : 'Aguardando arquivo'}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--border-default)]">
            <span className="text-[11px] font-semibold text-[var(--text-secondary)] block">
              Registros processados
            </span>
            <strong className="text-lg font-extrabold tabular-nums text-[var(--text-primary)]">
              {session ? session.totalRecordsCount.toLocaleString('pt-BR') : '0'}
            </strong>
            <span className="text-[11px] text-[var(--text-muted)] block">
              {session ? `${session.totalFormulasCount} fórmula(s)` : 'Preservação total'}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--border-default)]">
            <span className="text-[11px] font-semibold text-[var(--text-secondary)] block">
              Erros encontrados
            </span>
            <strong className="text-lg font-extrabold tabular-nums text-[var(--text-primary)]">
              {errorsFoundCount.toLocaleString('pt-BR')}
            </strong>
            <span className="text-[11px] text-[var(--text-muted)] block">
              {auditReport
                ? `${auditReport.summary.confirmedErrors} erro(s) · ${auditReport.summary.missingInformation} ausente(s)`
                : 'Auditoria automática'}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--border-default)]">
            <span className="text-[11px] font-semibold text-[var(--text-secondary)] block">
              Sugestões disponíveis
            </span>
            <strong className="text-lg font-extrabold tabular-nums text-[var(--text-primary)]">
              {proposals.length.toLocaleString('pt-BR')}
            </strong>
            <span className="text-[11px] text-[var(--text-muted)] block">
              {approvedCount > 0 ? `${approvedCount} selecionada(s)` : 'Requer autorização'}
            </span>
          </div>
        </div>

        {/* Feedback Alerts */}
        {statusMessage && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
            <CheckCircle2 size={15} className="shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-800 dark:text-rose-200 flex items-center gap-2">
            <AlertCircle size={15} className="shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}
      </section>

      {/* Empty State Prompt Before Import */}
      {!session && (
        <section className="sf-card p-5 sm:p-6 space-y-3">
          <div className="flex items-start gap-3">
            <FileSpreadsheet size={20} className="text-[var(--icon-primary)] shrink-0 mt-0.5" />
            <div className="space-y-1.5">
              <h4 className="font-display text-sm sm:text-base font-bold text-[var(--text-primary)]">
                Pronto para ler sua planilha financeira (.xlsx ou .xls)
              </h4>
              <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                Toque em <strong>IMPORTAR EXCEL</strong> para abrir arquivos como{' '}
                <code className="font-mono text-xs">Gestão_Financeira_2026_Organizada.xlsx</code>. Uma cópia de segurança original é criada em memória antes de qualquer análise, e nenhuma aba, fórmula ou número é alterado automaticamente.
              </p>
              <div className="text-xs text-[var(--text-secondary)] pt-1">
                Abas esperadas reconhecidas nativamente:{' '}
                <span className="text-[var(--text-primary)] font-medium">
                  {KNOWN_WORKBOOK_SHEETS.join(' · ')}
                </span>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Loaded Workbook Workspace */}
      {session && (
        <section className="sf-card p-4 sm:p-5 space-y-4">
          {/* Backup Guarantee Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--border-default)] text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <ShieldCheck size={15} className="text-[var(--sf-positive)] shrink-0" />
              <span className="text-[var(--text-secondary)] truncate">
                Cópia de segurança original preservada:{' '}
                <strong className="text-[var(--text-primary)]">{session.backup.backupFileName}</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => downloadBytesAsFile(session.backup.originalBytes, session.backup.backupFileName)}
              className="min-h-9 px-3 rounded-lg border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-xs font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download size={13} />
              Baixar backup original
            </button>
          </div>

          {/* Internal Sub-Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1" role="tablist">
            {(
              [
                { id: 'ABAS', label: `Estrutura (${session.sheets.length} abas)` },
                { id: 'INTERPRETACAO', label: 'Leitura & Relacionamentos' },
                { id: 'AUDITORIA', label: `Auditoria (${errorsFoundCount})` },
                { id: 'EDICAO', label: `Edição Visual Segura (${proposals.length})` },
                { id: 'CONSULTAS', label: 'Consultas IA' },
              ] as Array<{ id: WorkspaceTab; label: string }>
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={activeTab === t.id}
                onClick={() => setActiveTab(t.id)}
                className={`min-h-[44px] px-3.5 py-2 rounded-[var(--sf-btn-radius,10px)] text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                  activeTab === t.id
                    ? 'bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] border-transparent'
                    : 'bg-[var(--sf-card-bg)] text-[var(--text-secondary)] border-[var(--border-default)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* TAB 1: ABAS & PREVIEW */}
          {activeTab === 'ABAS' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-4 space-y-2 max-h-[520px] overflow-y-auto pr-1">
                {session.sheets.map((sheet) => {
                  const active = selectedSheet?.name === sheet.name;
                  return (
                    <button
                      key={sheet.name}
                      type="button"
                      onClick={() => setSelectedSheetName(sheet.name)}
                      className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--sf-surface-muted)] border-[var(--sf-button-bg)]'
                          : 'bg-[var(--sf-card-bg)] border-[var(--border-default)] hover:bg-[var(--sf-surface-muted)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-xs sm:text-sm text-[var(--text-primary)] truncate">
                          {sheet.name}
                        </strong>
                        <span className="text-[11px] font-semibold tabular-nums text-[var(--text-secondary)] shrink-0">
                          {sheet.dataRowCount} reg.
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                        {PURPOSE_LABEL[sheet.purpose] || sheet.purpose}
                      </p>
                      <div className="text-[11px] text-[var(--text-muted)] mt-1">
                        {sheet.usedRangeA1} · {sheet.formulas.length} fórmula(s)
                        {sheet.knownSheetMatch ? ' · Aba padrão reconhecida' : ''}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="lg:col-span-8 space-y-3 min-w-0">
                {selectedSheet && (
                  <>
                    <div className="p-3.5 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--border-default)] space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="font-display text-sm font-bold text-[var(--text-primary)]">
                          {selectedSheet.name} — {PURPOSE_LABEL[selectedSheet.purpose]}
                        </h4>
                        <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                          Cabeçalho linha {selectedSheet.headerRowNumber} · {selectedSheet.colCount} colunas
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text-secondary)]">{selectedSheet.purposeSummary}</p>
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        Formatação atual: {selectedSheet.formattingSummary.currencyFormattedCount} moeda ·{' '}
                        {selectedSheet.formattingSummary.dateFormattedCount} data(s) ·{' '}
                        {selectedSheet.hasAutoFilter ? 'Com AutoFiltro' : 'Sem AutoFiltro'} ·{' '}
                        {selectedSheet.frozenRowCount > 0 ? 'Cabeçalho congelado' : 'Sem congelamento'}
                      </div>
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-[var(--border-default)]">
                      <table className="min-w-full text-xs">
                        <thead className="bg-[var(--sf-surface-muted)]">
                          <tr>
                            <th className="px-2.5 py-2 text-left font-bold text-[var(--text-secondary)]">#</th>
                            {selectedSheet.headers.map((h, i) => (
                              <th
                                key={`${h}-${i}`}
                                className="px-2.5 py-2 text-left font-bold text-[var(--text-primary)] whitespace-nowrap"
                              >
                                {h}
                                <span className="block text-[10px] font-normal text-[var(--text-muted)]">
                                  {selectedSheet.columnProfiles[i]?.semanticRole}
                                </span>
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {selectedSheet.interpretedRecords.slice(0, 25).map((rec) => (
                            <tr
                              key={rec.id}
                              className="border-t border-[var(--border-default)] hover:bg-[var(--sf-surface-muted)]/60"
                            >
                              <td className="px-2.5 py-2 tabular-nums text-[var(--text-muted)]">
                                {rec.rowNumber}
                              </td>
                              {selectedSheet.headers.map((h, i) => (
                                <td
                                  key={`${rec.id}-${i}`}
                                  className="px-2.5 py-2 text-[var(--text-primary)] whitespace-nowrap"
                                >
                                  {rec.fields[h] || '—'}
                                </td>
                              ))}
                            </tr>
                          ))}
                          {selectedSheet.interpretedRecords.length === 0 && (
                            <tr>
                              <td
                                colSpan={selectedSheet.headers.length + 1}
                                className="px-3 py-6 text-center text-[var(--text-secondary)]"
                              >
                                Nenhum registro de dados encontrado abaixo do cabeçalho nesta aba.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: INTERPRETAÇÃO, FÓRMULAS & RELACIONAMENTOS */}
          {activeTab === 'INTERPRETACAO' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-display text-sm font-bold text-[var(--text-primary)]">
                    Inspeção dos 11 Comandos de Leitura e Mapeamento entre Abas
                  </h4>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Selecione um comando para visualizar os metadados extraídos da aba{' '}
                    <strong>{selectedSheet?.name}</strong> ou da pasta completa.
                  </p>
                </div>
                <select
                  aria-label="Selecionar comando de leitura"
                  value={selectedReadCommand}
                  onChange={(e) => setSelectedReadCommand(e.target.value as ExcelReadCommand)}
                  className="min-h-[44px] px-3 rounded-xl border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-xs font-bold text-[var(--text-primary)]"
                >
                  {READ_COMMANDS.map((cmd) => (
                    <option key={cmd} value={cmd}>
                      {cmd}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="p-3.5 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--border-default)] space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
                    <GitBranch size={14} />
                    <span>Relacionamentos entre abas ({session.relationships.length})</span>
                  </div>
                  <div className="space-y-2 max-h-[280px] overflow-y-auto">
                    {session.relationships.map((rel, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-lg bg-[var(--sf-card-bg)] border border-[var(--border-default)] text-xs"
                      >
                        <div className="font-bold text-[var(--text-primary)]">
                          {rel.fromSheet} ({rel.fromAddress}) → {rel.toSheet}
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">{rel.detail}</div>
                      </div>
                    ))}
                    {session.relationships.length === 0 && (
                      <p className="text-xs text-[var(--text-secondary)]">
                        Nenhuma referência cruzada detectada nesta pasta de trabalho.
                      </p>
                    )}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--border-default)] space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs font-bold text-[var(--text-primary)]">
                    <span>Saída do comando: {selectedReadCommand}</span>
                    {selectedSheet && (
                      <span className="text-[11px] font-normal text-[var(--text-secondary)]">
                        Aba: {selectedSheet.name}
                      </span>
                    )}
                  </div>
                  <pre className="p-3 rounded-lg bg-[var(--sf-card-bg)] border border-[var(--border-default)] text-[11px] text-[var(--text-primary)] overflow-x-auto max-h-[280px] whitespace-pre-wrap">
                    {JSON.stringify(
                      Array.isArray(activeCommandPreview)
                        ? activeCommandPreview.slice(0, 12)
                        : activeCommandPreview,
                      null,
                      2
                    )}
                  </pre>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: AUDITORIA */}
          {activeTab === 'AUDITORIA' && auditReport && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      'TODAS',
                      'ERRO_CONFIRMADO',
                      'POSSIVEL_INCONSISTENCIA',
                      'INFORMACAO_AUSENTE',
                      'SUGESTAO_MELHORIA',
                    ] as const
                  ).map((sev) => (
                    <button
                      key={sev}
                      type="button"
                      onClick={() => setAuditSeverityFilter(sev)}
                      className={`min-h-9 px-3 rounded-lg text-xs font-bold cursor-pointer border ${
                        auditSeverityFilter === sev
                          ? 'bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] border-transparent'
                          : 'bg-[var(--sf-card-bg)] text-[var(--text-secondary)] border-[var(--border-default)]'
                      }`}
                    >
                      {sev === 'TODAS' ? `Todas (${auditReport.findings.length})` : SEVERITY_LABEL[sev]}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] text-[var(--text-secondary)]">
                  Nenhuma divergência é alterada automaticamente.
                </span>
              </div>

              {auditReport.totalsComparison.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {auditReport.totalsComparison.map((cmp) => (
                    <div
                      key={cmp.label}
                      className="p-3 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--border-default)] text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-[var(--text-primary)]">{cmp.label}</strong>
                        <span
                          className={`font-bold ${
                            cmp.status === 'OK' ? 'text-[var(--sf-positive)]' : 'text-amber-600'
                          }`}
                        >
                          {cmp.status}
                        </span>
                      </div>
                      <div className="text-[var(--text-secondary)] tabular-nums">
                        {cmp.expectedSheet}: R$ {cmp.expectedValue.toFixed(2)} · {cmp.comparedSheet}: R${' '}
                        {cmp.comparedValue.toFixed(2)} · Diferença: R$ {cmp.difference.toFixed(2)}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2 max-h-[420px] overflow-y-auto">
                {filteredFindings.map((item) => (
                  <div
                    key={item.id}
                    className="p-3 rounded-xl border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-xs space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-bold text-[var(--text-primary)]">
                        {item.severity === 'ERRO_CONFIRMADO' && (
                          <AlertCircle size={14} className="text-rose-600 shrink-0" />
                        )}
                        {item.severity === 'POSSIVEL_INCONSISTENCIA' && (
                          <AlertTriangle size={14} className="text-amber-600 shrink-0" />
                        )}
                        {(item.severity === 'INFORMACAO_AUSENTE' ||
                          item.severity === 'SUGESTAO_MELHORIA') && (
                          <Info size={14} className="text-sky-600 shrink-0" />
                        )}
                        <span>{item.title}</span>
                      </div>
                      <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                        {SEVERITY_LABEL[item.severity]} · {item.sheetName} · {item.cellOrRange}
                      </span>
                    </div>
                    <p className="text-[var(--text-secondary)]">{item.detail}</p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Recomendação: {item.suggestedAction}
                    </p>
                  </div>
                ))}
                {filteredFindings.length === 0 && (
                  <div className="p-5 text-center text-xs text-[var(--text-secondary)]">
                    Nenhuma ocorrência encontrada para o filtro selecionado.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: EDIÇÃO VISUAL SEGURA */}
          {activeTab === 'EDICAO' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-display text-sm font-bold text-[var(--text-primary)]">
                    Propostas de Organização Visual (Somente Formatação)
                  </h4>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Todas as edições são aplicadas em uma cópia a partir do backup, preservando 100% das fórmulas, datas, textos e valores numéricos.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setProposals((prev) => prev.map((p) => ({ ...p, approved: true })))
                    }
                    className="min-h-9 px-3 rounded-lg border border-[var(--border-default)] text-xs font-bold text-[var(--text-primary)] cursor-pointer"
                  >
                    Selecionar todas
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setProposals((prev) => prev.map((p) => ({ ...p, approved: false })))
                    }
                    className="min-h-9 px-3 rounded-lg border border-[var(--border-default)] text-xs font-semibold text-[var(--text-secondary)] cursor-pointer"
                  >
                    Limpar seleção
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {proposals.map((prop) => (
                  <label
                    key={prop.id}
                    className={`p-3 rounded-xl border cursor-pointer flex items-start gap-2.5 text-xs ${
                      prop.approved
                        ? 'bg-[var(--sf-surface-muted)] border-[var(--sf-button-bg)]'
                        : 'bg-[var(--sf-card-bg)] border-[var(--border-default)]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={prop.approved}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setProposals((prev) =>
                          prev.map((item) =>
                            item.id === prop.id ? { ...item, approved: checked } : item
                          )
                        );
                      }}
                      className="mt-0.5 accent-emerald-600"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-bold text-[var(--text-primary)]">
                        {prop.title}{' '}
                        <span className="font-mono text-[10px] text-[var(--text-muted)]">
                          ({prop.command})
                        </span>
                      </div>
                      <p className="text-[var(--text-secondary)]">{prop.description}</p>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">
                        Escopo: {prop.targetSheet}
                      </div>
                    </div>
                  </label>
                ))}
              </div>

              {/* Mandatory User Authorization Step */}
              <div className="p-3.5 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--border-default)] space-y-3">
                <label className="flex items-start gap-2.5 text-xs text-[var(--text-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={userAuthorizedEdit}
                    onChange={(e) => setUserAuthorizedEdit(e.target.checked)}
                    className="mt-0.5 accent-emerald-600"
                  />
                  <span>
                    <strong>Autorização obrigatória:</strong> autorizo aplicar apenas os comandos de formatação selecionados acima ({approvedCount}) em uma cópia do arquivo, preservando integralmente fórmulas, históricos e lançamentos originais.
                  </span>
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExecuteVisualEdit}
                    disabled={busy || !userAuthorizedEdit || approvedCount === 0}
                    className="min-h-[44px] px-4 rounded-[var(--sf-btn-radius,10px)] bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-45"
                  >
                    {busy ? <Loader2 size={14} className="animate-spin" /> : <Paintbrush size={14} />}
                    Aplicar formatação autorizada e validar arquivo
                  </button>

                  {exportResult && (
                    <button
                      type="button"
                      onClick={handleExportExcel}
                      className="min-h-[44px] px-4 rounded-[var(--sf-btn-radius,10px)] bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Download size={14} />
                      Baixar {exportResult.outputFileName}
                    </button>
                  )}
                </div>

                {exportResult && (
                  <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
                    <div className="font-bold">
                      Validação pós-edição aprovada ({exportResult.appliedCommands.length} comandos executados)
                    </div>
                    <div className="tabular-nums">
                      Abas preservadas: {exportResult.validation.preservedSheetNames.length}/
                      {session.sheets.length} · Fórmulas preservadas:{' '}
                      {exportResult.validation.editedFormulaCount}/
                      {exportResult.validation.originalFormulaCount} · Valores financeiros alterados:{' '}
                      {exportResult.validation.modifiedFinancialCells.length}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 5: CONSULTAS EM LINGUAGEM NATURAL */}
          {activeTab === 'CONSULTAS' && (
            <div className="space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleAskQuestion(questionInput);
                }}
                className="flex flex-col sm:flex-row gap-2"
              >
                <div className="relative flex-1">
                  <Search
                    size={15}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                  />
                  <input
                    type="text"
                    value={questionInput}
                    onChange={(e) => setQuestionInput(e.target.value)}
                    placeholder="Pergunte sobre receitas, despesas, Boticário, boletos sem data, faturas..."
                    className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-[var(--border-default)] bg-[var(--sf-card-bg)] text-sm text-[var(--text-primary)]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={queryLoading || !questionInput.trim()}
                  className="min-h-[44px] px-4 rounded-xl bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap"
                >
                  {queryLoading ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                  Consultar planilha
                </button>
              </form>

              <div className="flex flex-wrap gap-1.5">
                {BENCHMARK_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void handleAskQuestion(q)}
                    disabled={queryLoading}
                    className="min-h-9 px-3 py-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--sf-surface-muted)] text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--sf-button-bg)] cursor-pointer text-left"
                  >
                    {q}
                  </button>
                ))}
              </div>

              <div className="space-y-3">
                {queryAnswers.map((ans, idx) => (
                  <div
                    key={`${ans.intent}-${idx}`}
                    className="p-3.5 rounded-xl border border-[var(--border-default)] bg-[var(--sf-card-bg)] space-y-2 text-xs"
                  >
                    <div className="font-bold text-[var(--text-primary)]">{ans.question}</div>
                    <p className="text-sm text-[var(--text-primary)] leading-relaxed">{ans.answer}</p>
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      Período consultado: <strong>{ans.periodConsulted}</strong> · Abas:{' '}
                      <strong>{ans.sourceSheets.join(', ') || 'Geral'}</strong> · Registros:{' '}
                      <strong className="tabular-nums">{ans.matchedRowsCount}</strong>
                    </div>
                    {ans.highlights.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                        {ans.highlights.map((h, hIdx) => (
                          <div
                            key={hIdx}
                            className="p-2 rounded-lg bg-[var(--sf-surface-muted)] border border-[var(--border-default)] flex items-center justify-between gap-2"
                          >
                            <span className="truncate text-[var(--text-secondary)]">{h.label}</span>
                            <strong className="tabular-nums text-[var(--text-primary)] shrink-0">
                              {h.value}
                            </strong>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
