import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Eye,
  LayoutGrid,
  Palette,
  PanelRightOpen,
  Plus,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Undo2,
  Wallet,
  X,
} from 'lucide-react';
import {
  buildCssVariablesMap,
  createDefaultVisualState,
  evaluateThemeAccessibility,
  inferPolarityFromBackground,
  isValidHexColor,
  normalizeHexColor,
  PREDEFINED_VISUAL_THEMES,
  readVisualRestorePoint,
  saveVisualRestorePoint,
  type ButtonHeightPreset,
  type ButtonShapePreset,
  type ShadowIntensity,
  type ThemePolarity,
  type UserVisualCustomizationState,
  type VisualComponentSettings,
  type VisualThemeColors,
  type VisualThemePreset,
} from '../utils/visualTheme';

export interface VisualCustomizationPanelProps {
  savedState: UserVisualCustomizationState;
  userUid?: string | null;
  onPreviewTheme: (draft: UserVisualCustomizationState) => void;
  onSaveTheme: (
    nextState: UserVisualCustomizationState
  ) => Promise<{ ok: boolean; syncedCloud?: boolean; error?: string }>;
  onCancelPreview: () => void;
  variant?: 'embedded' | 'drawer';
  onClose?: () => void;
  onOpenDrawerMode?: () => void;
  onMarkAppliedPreview?: () => void;
}

type EditorSection = 'all' | 'themes' | 'colors' | 'components';

const PRIMARY_COLOR_FIELDS: ReadonlyArray<{
  key: keyof VisualThemeColors;
  label: string;
  hint: string;
}> = [
  { key: 'primary', label: 'Cor principal', hint: 'Menu lateral, topo e cartões de destaque' },
  { key: 'secondary', label: 'Cor secundária', hint: 'Gradientes e superfícies institucionais' },
  { key: 'accent', label: 'Cor de destaque', hint: 'Realces, marcadores e indicadores especiais' },
  { key: 'background', label: 'Fundo geral', hint: 'Fundo principal da aplicação' },
  { key: 'cardBackground', label: 'Cor dos cards', hint: 'Cartões, painéis e formulários' },
  { key: 'border', label: 'Bordas', hint: 'Contornos dos cards, inputs e divisórias' },
];

const SEMANTIC_COLOR_FIELDS: ReadonlyArray<{
  key: keyof VisualThemeColors;
  label: string;
  hint: string;
}> = [
  { key: 'textPrimary', label: 'Textos principais', hint: 'Títulos, valores monetários e rótulos' },
  { key: 'textSecondary', label: 'Textos secundários', hint: 'Subtítulos, datas e descrições' },
  { key: 'button', label: 'Botões', hint: 'Botões de ação primária do sistema' },
  { key: 'icon', label: 'Ícones', hint: 'Ícones em badges e ações principais' },
  { key: 'positive', label: 'Indicadores positivos', hint: 'Receitas, entradas e variações favoráveis' },
  { key: 'negative', label: 'Indicadores negativos', hint: 'Despesas, débitos e alertas críticos' },
];

const ALL_COLOR_FIELDS = [...PRIMARY_COLOR_FIELDS, ...SEMANTIC_COLOR_FIELDS];

const SHADOW_STEPS: ReadonlyArray<{ value: ShadowIntensity; label: string }> = [
  { value: 'none', label: 'Sem sombra' },
  { value: 'subtle', label: 'Leve' },
  { value: 'medium', label: 'Média' },
  { value: 'strong', label: 'Forte' },
];

const BUTTON_HEIGHT_OPTIONS: ReadonlyArray<{ value: ButtonHeightPreset; label: string; px: string }> = [
  { value: 'compact', label: 'Compacto', px: '36px' },
  { value: 'standard', label: 'Padrão', px: '42px' },
  { value: 'comfortable', label: 'Confortável', px: '48px' },
];

const BUTTON_SHAPE_OPTIONS: ReadonlyArray<{ value: ButtonShapePreset; label: string }> = [
  { value: 'square', label: 'Quadrado' },
  { value: 'rounded', label: 'Arredondado' },
  { value: 'pill', label: 'Pill' },
];

function cloneVisualState(state: UserVisualCustomizationState): UserVisualCustomizationState {
  return {
    activeThemeId: state.activeThemeId,
    mode: state.mode,
    colors: { ...state.colors },
    components: { ...state.components },
    customThemes: state.customThemes.map((t) => ({
      ...t,
      colors: { ...t.colors },
      components: { ...t.components },
    })),
    updatedAt: state.updatedAt,
  };
}

function getTypographyScaleLabel(size: number): string {
  if (size <= 13) return `${size}px · Compacta`;
  if (size <= 15) return `${size}px · Normal`;
  if (size <= 17) return `${size}px · Ampla`;
  return `${size}px · Grande`;
}

export const VisualCustomizationPanel: React.FC<VisualCustomizationPanelProps> = ({
  savedState,
  userUid,
  onPreviewTheme,
  onSaveTheme,
  onCancelPreview,
  variant = 'embedded',
  onClose,
  onOpenDrawerMode,
  onMarkAppliedPreview,
}) => {
  const isDrawer = variant === 'drawer';

  const [draft, setDraft] = useState<UserVisualCustomizationState>(() => cloneVisualState(savedState));
  const [hexInputs, setHexInputs] = useState<VisualThemeColors>(() => ({ ...savedState.colors }));
  const [activeSection, setActiveSection] = useState<EditorSection>('all');
  const [customThemeName, setCustomThemeName] = useState('');
  const [showNewThemeForm, setShowNewThemeForm] = useState(false);
  const [showAllDrawerColors, setShowAllDrawerColors] = useState(true);
  const [liveSyncOnEdit, setLiveSyncOnEdit] = useState(isDrawer);
  const [saving, setSaving] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [globalPreviewApplied, setGlobalPreviewApplied] = useState(false);

  const restorePointAvailable = useMemo(
    () => Boolean(readVisualRestorePoint(userUid, savedState.mode)),
    [userUid, savedState.mode, savedState.updatedAt]
  );

  useEffect(() => {
    setDraft(cloneVisualState(savedState));
    setHexInputs({ ...savedState.colors });
    setGlobalPreviewApplied(false);
  }, [savedState]);

  const hasUnsavedChanges = useMemo(() => {
    return (
      JSON.stringify({
        activeThemeId: draft.activeThemeId,
        mode: draft.mode,
        colors: draft.colors,
        components: draft.components,
        customThemes: draft.customThemes,
      }) !==
      JSON.stringify({
        activeThemeId: savedState.activeThemeId,
        mode: savedState.mode,
        colors: savedState.colors,
        components: savedState.components,
        customThemes: savedState.customThemes,
      })
    );
  }, [draft, savedState]);

  const previewCssVars = useMemo(() => buildCssVariablesMap(draft), [draft]);
  const contrastAudit = useMemo(() => evaluateThemeAccessibility(draft.colors), [draft.colors]);
  const failedAuditCount = useMemo(
    () => contrastAudit.filter((item) => !item.passesAALarge).length,
    [contrastAudit]
  );

  const commitDraft = (
    updater:
      | UserVisualCustomizationState
      | ((prev: UserVisualCustomizationState) => UserVisualCustomizationState)
  ) => {
    setDraft((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (isDrawer || liveSyncOnEdit) {
        onPreviewTheme(next);
      }
      return next;
    });
  };

  const selectPreset = (preset: VisualThemePreset) => {
    setFeedbackMsg('');
    setErrorMsg('');
    const next: UserVisualCustomizationState = {
      ...draft,
      activeThemeId: preset.id,
      mode: preset.mode,
      colors: { ...preset.colors },
      components: { ...preset.components },
      updatedAt: new Date().toISOString(),
    };
    setHexInputs({ ...preset.colors });
    commitDraft(next);
  };

  const updateColor = (key: keyof VisualThemeColors, rawValue: string, syncFromPicker = false) => {
    setErrorMsg('');
    setHexInputs((prev) => ({ ...prev, [key]: rawValue.toUpperCase() }));

    const isCompleteHex = isValidHexColor(rawValue);
    if (!syncFromPicker && !isCompleteHex) return;

    const normalized = normalizeHexColor(rawValue, draft.colors[key]);
    commitDraft((prev) => {
      const nextColors: VisualThemeColors = { ...prev.colors, [key]: normalized };
      const nextMode: ThemePolarity =
        key === 'background' ? inferPolarityFromBackground(normalized) : prev.mode;
      const nextComponents: VisualComponentSettings =
        key === 'border' ? { ...prev.components, borderColor: normalized } : prev.components;

      return {
        ...prev,
        mode: nextMode,
        colors: nextColors,
        components: nextComponents,
        updatedAt: new Date().toISOString(),
      };
    });
    if (syncFromPicker) {
      setHexInputs((prev) => ({ ...prev, [key]: normalized }));
    }
  };

  const handleHexBlur = (key: keyof VisualThemeColors) => {
    const normalized = normalizeHexColor(hexInputs[key], draft.colors[key]);
    setHexInputs((prev) => ({ ...prev, [key]: normalized }));
    updateColor(key, normalized, true);
  };

  const updateComponent = <K extends keyof VisualComponentSettings>(
    key: K,
    value: VisualComponentSettings[K]
  ) => {
    setErrorMsg('');
    commitDraft((prev) => {
      const nextComponents: VisualComponentSettings = {
        ...prev.components,
        [key]: value,
      };
      const nextColors: VisualThemeColors =
        key === 'borderColor' && typeof value === 'string'
          ? { ...prev.colors, border: normalizeHexColor(value, prev.colors.border) }
          : prev.colors;

      return {
        ...prev,
        colors: nextColors,
        components: nextComponents,
        updatedAt: new Date().toISOString(),
      };
    });
    if (key === 'borderColor' && typeof value === 'string') {
      const norm = normalizeHexColor(value, draft.colors.border);
      setHexInputs((prev) => ({ ...prev, border: norm }));
    }
  };

  const handleCreateOrDuplicateTheme = (sourceName?: string) => {
    const trimmed = (customThemeName || sourceName || '').trim();
    const baseName = trimmed || `Meu Tema ${draft.customThemes.length + 1}`;
    if (draft.customThemes.length >= 20) {
      setErrorMsg('Limite de 20 temas personalizados atingido. Exclua um tema antigo antes de criar outro.');
      return;
    }
    const id = `custom-${Date.now().toString(36)}`;
    const newPreset: VisualThemePreset = {
      id,
      name: baseName.slice(0, 80),
      description: 'Tema personalizado salvo pelo usuário',
      isBuiltIn: false,
      mode: draft.mode,
      colors: { ...draft.colors },
      components: { ...draft.components },
      updatedAt: new Date().toISOString(),
    };

    const next: UserVisualCustomizationState = {
      ...draft,
      activeThemeId: id,
      customThemes: [...draft.customThemes, newPreset],
      updatedAt: new Date().toISOString(),
    };
    commitDraft(next);
    setCustomThemeName('');
    setShowNewThemeForm(false);
    setErrorMsg('');
    setFeedbackMsg(
      `Tema "${newPreset.name}" adicionado ao gerenciador. Clique em "Salvar personalização" para persistir.`
    );
  };

  const handleDuplicateCurrentTheme = () => {
    const activeBuiltIn = PREDEFINED_VISUAL_THEMES.find((t) => t.id === draft.activeThemeId);
    const activeCustom = draft.customThemes.find((t) => t.id === draft.activeThemeId);
    const originName = activeCustom?.name || activeBuiltIn?.name || 'Personalizado';
    handleCreateOrDuplicateTheme(`${originName} (Cópia)`);
  };

  const handleDeleteCustomTheme = (themeId: string) => {
    commitDraft((prev) => {
      const filtered = prev.customThemes.filter((t) => t.id !== themeId);
      const deletingActive = prev.activeThemeId === themeId;
      const fallbackPreset = PREDEFINED_VISUAL_THEMES[0];
      if (deletingActive) {
        setHexInputs({ ...fallbackPreset.colors });
      }
      return {
        ...prev,
        activeThemeId: deletingActive ? fallbackPreset.id : prev.activeThemeId,
        mode: deletingActive ? fallbackPreset.mode : prev.mode,
        colors: deletingActive ? { ...fallbackPreset.colors } : prev.colors,
        components: deletingActive ? { ...fallbackPreset.components } : prev.components,
        customThemes: filtered,
        updatedAt: new Date().toISOString(),
      };
    });
    setFeedbackMsg('Tema personalizado removido do rascunho.');
  };

  const handleApplyGlobalPreview = () => {
    setErrorMsg('');
    onPreviewTheme(draft);
    onMarkAppliedPreview?.();
    setGlobalPreviewApplied(true);
    setFeedbackMsg(
      'Pré-visualização aplicada em todo o sistema. Clique em "Salvar personalização" para manter ou "Cancelar alterações" para reverter.'
    );
  };

  const handleSave = async () => {
    setSaving(true);
    setErrorMsg('');
    setFeedbackMsg('');
    try {
      saveVisualRestorePoint(savedState, userUid);

      const syncedCustomThemes = draft.customThemes.map((t) =>
        t.id === draft.activeThemeId
          ? {
              ...t,
              mode: draft.mode,
              colors: { ...draft.colors },
              components: { ...draft.components },
              updatedAt: new Date().toISOString(),
            }
          : t
      );

      const payload: UserVisualCustomizationState = {
        ...draft,
        customThemes: syncedCustomThemes,
        updatedAt: new Date().toISOString(),
      };

      const res = await onSaveTheme(payload);
      if (!res.ok) {
        setErrorMsg(res.error || 'Não foi possível salvar a personalização visual.');
        return;
      }
      setGlobalPreviewApplied(false);
      onMarkAppliedPreview?.();
      setFeedbackMsg(
        res.syncedCloud
          ? 'Personalização salva e sincronizada com a nuvem para todos os seus dispositivos.'
          : 'Personalização salva neste dispositivo (ponto de restauração anterior preservado).'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCancelChanges = () => {
    setErrorMsg('');
    setDraft(cloneVisualState(savedState));
    setHexInputs({ ...savedState.colors });
    setGlobalPreviewApplied(false);
    onCancelPreview();
    setFeedbackMsg('Alterações descartadas. O tema salvo anteriormente foi restaurado.');
  };

  const handleRestoreDefault = () => {
    setErrorMsg('');
    const factory = createDefaultVisualState('light');
    const next: UserVisualCustomizationState = {
      ...factory,
      customThemes: draft.customThemes,
      updatedAt: new Date().toISOString(),
    };
    setDraft(next);
    setHexInputs({ ...next.colors });
    onPreviewTheme(next);
    onMarkAppliedPreview?.();
    setGlobalPreviewApplied(true);
    setFeedbackMsg(
      'Padrão original (Verde FinTech) carregado na pré-visualização. Clique em "Salvar personalização" para confirmar.'
    );
  };

  const handleRestorePreviousPoint = () => {
    const point = readVisualRestorePoint(userUid, savedState.mode);
    if (!point) return;
    setErrorMsg('');
    setDraft(point);
    setHexInputs({ ...point.colors });
    onPreviewTheme(point);
    onMarkAppliedPreview?.();
    setGlobalPreviewApplied(true);
    setFeedbackMsg(
      'Ponto de restauração carregado na pré-visualização. Clique em "Salvar personalização" para confirmar.'
    );
  };

  const activeThemeDisplayName = useMemo(() => {
    const builtIn = PREDEFINED_VISUAL_THEMES.find((t) => t.id === draft.activeThemeId);
    if (builtIn) return builtIn.name;
    const custom = draft.customThemes.find((t) => t.id === draft.activeThemeId);
    return custom ? custom.name : 'Personalizado';
  }, [draft.activeThemeId, draft.customThemes]);

  const shadowIndex = Math.max(
    0,
    SHADOW_STEPS.findIndex((s) => s.value === draft.components.shadowIntensity)
  );
  const currentShadowLabel = SHADOW_STEPS[shadowIndex]?.label ?? 'Leve';

  const showThemes = isDrawer || activeSection === 'all' || activeSection === 'themes';
  const showColors = isDrawer || activeSection === 'all' || activeSection === 'colors';
  const showComponents = isDrawer || activeSection === 'all' || activeSection === 'components';

  const renderColorRow = (
    field: (typeof ALL_COLOR_FIELDS)[number],
    compact = false
  ) => {
    const hexValue = draft.colors[field.key];
    const inputValue = hexInputs[field.key] || hexValue;
    const inputInvalid = !isValidHexColor(inputValue);

    return (
      <div
        key={field.key}
        className={`flex items-center justify-between gap-2.5 ${
          compact
            ? 'py-1.5'
            : 'p-3 rounded-xl border border-[var(--sf-border)] bg-[var(--sf-card-bg)]'
        }`}
      >
        <div className="min-w-0 flex-1">
          <label
            htmlFor={`color-hex-${variant}-${field.key}`}
            className="text-xs font-semibold text-[var(--sf-text)] block truncate"
          >
            {field.label}
          </label>
          {!compact && (
            <p className="text-[10px] text-[var(--sf-muted)] leading-tight truncate mt-0.5">
              {field.hint}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            aria-hidden="true"
            className="sf-theme-swatch w-7 h-7 rounded-lg border border-black/15 dark:border-white/20 shrink-0 shadow-2xs"
            style={{ backgroundColor: hexValue }}
          />
          <input
            id={`color-hex-${variant}-${field.key}`}
            type="text"
            value={inputValue}
            maxLength={7}
            aria-label={`Código HEX de ${field.label}`}
            onChange={(e) => updateColor(field.key, e.target.value, false)}
            onBlur={() => handleHexBlur(field.key)}
            className={`w-[86px] px-2 py-1 min-h-8 rounded-lg border text-[11px] font-mono font-semibold uppercase bg-[var(--sf-card-bg)] text-[var(--sf-text)] outline-none ${
              inputInvalid ? 'border-red-500' : 'border-[var(--sf-border)]'
            }`}
          />
          <label
            title={`Escolher ${field.label} no seletor de cores`}
            className="relative w-7 h-7 rounded-full grid place-items-center cursor-pointer shrink-0 overflow-hidden border border-[var(--sf-border)] hover:scale-105 transition-transform"
            style={{
              background:
                'conic-gradient(#EF4444, #F59E0B, #10B981, #3B82F6, #8B5CF6, #EC4899, #EF4444)',
            }}
          >
            <span className="w-3 h-3 rounded-full bg-[var(--sf-card-bg)] border border-black/10 pointer-events-none" />
            <input
              type="color"
              aria-label={`Seletor visual de ${field.label}`}
              value={hexValue}
              onChange={(e) => updateColor(field.key, e.target.value, true)}
              className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
            />
          </label>
        </div>
      </div>
    );
  };

  const renderLivePreviewBox = () => (
    <div
      data-testid="visual-live-preview"
      style={{
        ...(previewCssVars as React.CSSProperties),
        backgroundColor: 'var(--sf-background)',
        color: 'var(--sf-text)',
        fontSize: 'var(--sf-font-size)',
        borderColor: 'var(--sf-border)',
        borderWidth: 'var(--sf-border-width)',
        borderRadius: 'var(--sf-grouped-radius)',
        boxShadow: 'var(--sf-card-shadow)',
      }}
      className="sf-preview-isolated overflow-hidden border"
    >
      {/* Preview Primary Header Bar */}
      <div
        style={{
          background: 'linear-gradient(135deg, var(--sf-primary) 0%, var(--sf-secondary) 100%)',
          color: 'var(--sf-primary-text)',
          padding: isDrawer ? '11px 14px' : '14px 16px',
        }}
        className="flex items-center justify-between gap-2"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            style={{
              backgroundColor: 'var(--sf-icon-bg)',
              color: 'var(--sf-accent)',
            }}
            className="w-8 h-8 rounded-lg grid place-items-center shrink-0"
          >
            <Wallet size={16} />
          </div>
          <div className="min-w-0">
            <div className="font-display font-bold text-xs sm:text-sm truncate">
              Sávio Finanças IA 5
            </div>
            <div className="text-[10px] opacity-80 truncate">Visão Executiva Consolidada</div>
          </div>
        </div>
        <span
          style={{
            backgroundColor: 'var(--sf-accent)',
            color: '#0F172A',
          }}
          className="px-2 py-0.5 rounded text-[10px] font-extrabold shrink-0"
        >
          DESTAQUE
        </span>
      </div>

      {/* Preview Body */}
      <div
        style={{
          padding: isDrawer ? '12px' : 'var(--sf-card-pad)',
          display: 'flex',
          flexDirection: 'column',
          gap: isDrawer ? '10px' : 'var(--sf-gap)',
        }}
      >
        <div className="grid grid-cols-2 gap-2.5">
          <div
            style={{
              backgroundColor: 'var(--sf-card-bg)',
              borderColor: 'var(--sf-border)',
              borderWidth: 'var(--sf-border-width)',
              borderStyle: 'solid',
              borderRadius: 'var(--sf-card-radius)',
              boxShadow: 'var(--sf-card-shadow)',
              padding: isDrawer ? '10px 12px' : 'var(--sf-card-pad)',
            }}
            className="space-y-1 min-w-0"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span style={{ color: 'var(--sf-muted)' }} className="text-[11px] font-semibold truncate">
                Entradas
              </span>
              <span
                style={{
                  backgroundColor: 'var(--sf-icon-bg)',
                  color: 'var(--sf-icon)',
                }}
                className="w-6 h-6 rounded-md grid place-items-center shrink-0"
              >
                <TrendingUp size={13} />
              </span>
            </div>
            <div
              style={{ color: 'var(--sf-positive)' }}
              className="font-money font-extrabold text-sm sm:text-base truncate"
            >
              +R$ 18.450,00
            </div>
          </div>

          <div
            style={{
              backgroundColor: 'var(--sf-card-bg)',
              borderColor: 'var(--sf-border)',
              borderWidth: 'var(--sf-border-width)',
              borderStyle: 'solid',
              borderRadius: 'var(--sf-card-radius)',
              boxShadow: 'var(--sf-card-shadow)',
              padding: isDrawer ? '10px 12px' : 'var(--sf-card-pad)',
            }}
            className="space-y-1 min-w-0"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span style={{ color: 'var(--sf-muted)' }} className="text-[11px] font-semibold truncate">
                Saídas
              </span>
              <span
                style={{
                  backgroundColor: 'var(--sf-negative-bg)',
                  color: 'var(--sf-negative)',
                }}
                className="w-6 h-6 rounded-md grid place-items-center shrink-0"
              >
                <TrendingDown size={13} />
              </span>
            </div>
            <div
              style={{ color: 'var(--sf-negative)' }}
              className="font-money font-extrabold text-sm sm:text-base truncate"
            >
              -R$ 6.120,00
            </div>
          </div>
        </div>

        {/* Mockup-aligned Preview Sample Card */}
        <div
          style={{
            backgroundColor: 'var(--sf-card-bg)',
            borderColor: 'var(--sf-border)',
            borderWidth: 'var(--sf-border-width)',
            borderStyle: 'solid',
            borderRadius: 'var(--sf-card-radius)',
            boxShadow: 'var(--sf-card-shadow)',
            padding: isDrawer ? '12px' : 'var(--sf-card-pad)',
          }}
          className="space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                style={{
                  backgroundColor: 'var(--sf-icon-bg)',
                  color: 'var(--sf-icon)',
                }}
                className="w-8 h-8 rounded-full grid place-items-center shrink-0"
              >
                <Wallet size={15} />
              </span>
              <div className="min-w-0">
                <div
                  style={{ color: 'var(--sf-text)' }}
                  className="font-display font-bold text-xs sm:text-sm truncate"
                >
                  Exemplo de Fonte
                </div>
                <div style={{ color: 'var(--sf-muted)' }} className="text-[11px] truncate">
                  Tipografia {draft.components.typographySize}px · Raio {draft.components.cardRadius}px
                </div>
              </div>
            </div>
            <span
              style={{ color: 'var(--sf-positive)' }}
              className="font-money font-extrabold text-sm shrink-0"
            >
              R$ 12.330,00
            </span>
          </div>

          <div
            style={{
              backgroundColor: 'var(--background-input)',
              borderColor: 'var(--border-highlight)',
              borderWidth: 'var(--sf-border-width)',
              borderStyle: 'solid',
              color: 'var(--text-secondary)',
            }}
            className="px-3 py-1.5 rounded-lg flex items-center justify-between gap-2 text-[11px]"
          >
            <span className="truncate">Superfície elevada &amp; campo de busca</span>
            <span style={{ color: 'var(--color-info)' }} className="font-bold shrink-0">
              CDI 100%
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              tabIndex={-1}
              style={{
                backgroundColor: 'var(--sf-button-bg)',
                color: 'var(--sf-button-text)',
                minHeight: 'var(--sf-btn-height)',
                borderRadius: 'var(--sf-btn-radius)',
              }}
              className="px-4 text-xs font-bold flex-1 cursor-default"
            >
              Botão Principal
            </button>
            <button
              type="button"
              tabIndex={-1}
              style={{
                backgroundColor: 'var(--background-elevated)',
                color: 'var(--sf-text)',
                borderColor: 'var(--border-highlight)',
                borderWidth: 'var(--sf-border-width)',
                borderStyle: 'solid',
                minHeight: 'var(--sf-btn-height)',
                borderRadius: 'var(--sf-btn-radius)',
              }}
              className="px-3.5 text-xs font-semibold cursor-default"
            >
              Secundário
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div
      className={
        isDrawer
          ? 'flex flex-col h-full min-h-0 bg-[var(--sf-card-bg)] text-[var(--sf-text)]'
          : 'pt-5 border-t border-[var(--sf-border)] space-y-5'
      }
    >
      {/* Header */}
      {isDrawer ? (
        <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--sf-border)] flex items-start justify-between gap-3 shrink-0 bg-[var(--sf-card-bg)]">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="sf-icon-badge shrink-0">
              <Palette className="w-4 h-4 sm:w-5 sm:h-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="font-display text-sm sm:text-base font-bold text-[var(--sf-text)] truncate">
                  Personalização do Design
                </h3>
                {hasUnsavedChanges && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-700">
                    Editando
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[var(--sf-muted)] truncate">
                Deixe o Sávio Finanças do seu jeito!
              </p>
            </div>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar painel de personalização"
              className="w-9 h-9 rounded-xl grid place-items-center text-[var(--sf-muted)] hover:text-[var(--sf-text)] hover:bg-[var(--sf-surface-muted)] cursor-pointer shrink-0"
            >
              <X size={18} />
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="sf-icon-badge shrink-0">
              <Palette className="w-5 h-5" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="font-display text-sm sm:text-base font-bold text-[var(--sf-text)]">
                  Estúdio de Personalização Visual
                </h4>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[var(--sf-surface-muted)] text-[var(--sf-text)] border border-[var(--sf-border)]">
                  Ativo: {activeThemeDisplayName}
                </span>
                {(hasUnsavedChanges || globalPreviewApplied) && (
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-700">
                    Alterações não salvas
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--sf-muted)] mt-0.5">
                Personalize temas, paleta de cores, bordas, sombras, espaçamento e tipografia com pré-visualização em tempo real sem alterar nenhum dado financeiro.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenDrawerMode && (
              <button
                type="button"
                onClick={onOpenDrawerMode}
                className="px-3 min-h-9 rounded-xl border border-[var(--sf-border)] bg-[var(--sf-card-bg)] hover:bg-[var(--sf-surface-muted)] text-xs font-bold text-[var(--sf-text)] flex items-center gap-1.5 cursor-pointer"
              >
                <PanelRightOpen size={14} className="text-[var(--sf-icon)]" />
                <span>Abrir painel rápido</span>
              </button>
            )}

            <div
              role="tablist"
              aria-label="Seções do gerenciador visual"
              className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--sf-border)]"
            >
              {(
                [
                  { id: 'all', label: 'Tudo', icon: LayoutGrid },
                  { id: 'themes', label: 'Temas', icon: Sparkles },
                  { id: 'colors', label: 'Cores', icon: Palette },
                  { id: 'components', label: 'Estilo', icon: Sliders },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const selected = activeSection === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setActiveSection(tab.id)}
                    className={`px-2.5 min-h-8 rounded-lg text-xs font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[var(--sf-primary)] text-[var(--sf-primary-text)] shadow-xs'
                        : 'text-[var(--sf-muted)] hover:text-[var(--sf-text)]'
                    }`}
                  >
                    <Icon size={13} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Scrollable Body (Drawer scrolls inside; Embedded flows naturally) */}
      <div className={isDrawer ? 'flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-5' : 'space-y-5'}>
        {/* Feedback / Error Banners */}
        {feedbackMsg && (
          <div
            role="status"
            className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center gap-2"
          >
            <CheckCircle2 size={15} className="shrink-0" />
            <span>{feedbackMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-2"
          >
            <ShieldAlert size={15} className="shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {!isDrawer && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--sf-border)] text-xs">
            <span className="font-medium text-[var(--sf-muted)]">
              Pré-visualização automática na tela ao editar controles
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={liveSyncOnEdit}
              onClick={() => {
                const next = !liveSyncOnEdit;
                setLiveSyncOnEdit(next);
                if (next) onPreviewTheme(draft);
              }}
              className={`px-3 min-h-8 rounded-lg font-bold text-[11px] border cursor-pointer transition-colors ${
                liveSyncOnEdit
                  ? 'bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] border-[var(--sf-button-bg)]'
                  : 'bg-[var(--sf-card-bg)] text-[var(--sf-text)] border-[var(--sf-border)]'
              }`}
            >
              {liveSyncOnEdit ? 'Tempo real na página: ATIVO' : 'Ativar tempo real na página'}
            </button>
          </div>
        )}

        {/* Main Split Grid in Embedded, Stacked in Drawer */}
        <div
          className={
            isDrawer
              ? 'space-y-5'
              : 'grid grid-cols-1 xl:grid-cols-[1.25fr_0.95fr] gap-5 items-start'
          }
        >
          {/* Controls Column */}
          <div className="space-y-5 min-w-0">
            {/* 1. TEMAS PRONTOS & PERSONALIZADOS */}
            {showThemes && (
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h5 className="text-xs font-bold text-[var(--sf-text)]">
                    Temas prontos
                  </h5>
                  <button
                    type="button"
                    onClick={() => setShowNewThemeForm((prev) => !prev)}
                    className="px-2.5 min-h-8 rounded-lg border border-[var(--sf-border)] bg-[var(--sf-card-bg)] hover:bg-[var(--sf-surface-muted)] text-[11px] font-bold text-[var(--sf-text)] flex items-center gap-1 cursor-pointer"
                  >
                    <Plus size={13} /> Criar tema personalizado
                  </button>
                </div>

                {showNewThemeForm && (
                  <div className="p-3 rounded-xl bg-[var(--sf-surface-muted)] border border-[var(--sf-border)] flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={customThemeName}
                      onChange={(e) => setCustomThemeName(e.target.value)}
                      placeholder="Nome do tema (ex: Executivo Ouro)"
                      maxLength={80}
                      className="flex-1 px-3 py-1.5 min-h-9 rounded-lg border border-[var(--sf-border)] bg-[var(--sf-card-bg)] text-xs text-[var(--sf-text)] outline-none"
                    />
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCreateOrDuplicateTheme()}
                        className="px-3 min-h-9 rounded-lg bg-[var(--sf-button-bg)] text-[var(--sf-button-text)] text-xs font-bold cursor-pointer"
                      >
                        Criar tema
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowNewThemeForm(false)}
                        aria-label="Fechar criação de tema"
                        className="px-2.5 min-h-9 rounded-lg border border-[var(--sf-border)] bg-[var(--sf-card-bg)] text-[var(--sf-muted)] cursor-pointer"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>
                )}

                {/* 2-Column Preset Grid (matches mockup pills cleanly, adapts up to 3 cols on wide embedded) */}
                <div
                  className={
                    isDrawer
                      ? 'grid grid-cols-2 gap-2'
                      : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5'
                  }
                >
                  {PREDEFINED_VISUAL_THEMES.map((preset) => {
                    const isSelected = draft.activeThemeId === preset.id;
                    const dotColor =
                      preset.mode === 'dark'
                        ? preset.colors.cardBackground
                        : preset.colors.button;
                    const ringBorder =
                      preset.mode === 'dark'
                        ? preset.colors.icon
                        : preset.colors.border;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => selectPreset(preset)}
                        className={`px-3 py-2.5 rounded-xl border text-left transition-all duration-[180ms] cursor-pointer flex items-center justify-between gap-2 min-w-0 ${
                          isSelected
                            ? 'border-[var(--icon-primary)] bg-[var(--background-selected)] ring-1 ring-[var(--icon-primary)]'
                            : 'border-[var(--border-default)] bg-[var(--background-card)] hover:border-[var(--border-highlight)]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            aria-hidden="true"
                            className="sf-theme-swatch w-4 h-4 rounded-full shrink-0 border"
                            style={{ backgroundColor: dotColor, borderColor: ringBorder }}
                          />
                          <div className="min-w-0">
                            <span className="text-xs font-bold text-[var(--text-primary)] block truncate">
                              {preset.name}
                            </span>
                            {!isDrawer && (
                              <span className="text-[10px] text-[var(--text-muted)] block truncate">
                                {preset.mode === 'dark' ? 'Modo escuro' : 'Modo claro'}
                              </span>
                            )}
                          </div>
                        </div>

                        {isSelected && (
                          <span className="w-5 h-5 rounded-full bg-[var(--icon-primary)] text-white grid place-items-center shrink-0">
                            <Check size={11} strokeWidth={2.5} />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Custom Themes List */}
                {draft.customThemes.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <div className="text-[11px] font-bold text-[var(--sf-muted)] uppercase tracking-wider">
                      Temas Personalizados ({draft.customThemes.length}/20)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {draft.customThemes.map((custom) => {
                        const isSelected = draft.activeThemeId === custom.id;
                        return (
                          <div
                            key={custom.id}
                            className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2 ${
                              isSelected
                                ? 'border-[var(--sf-icon)] bg-[var(--sf-icon-bg)]'
                                : 'border-[var(--sf-border)] bg-[var(--sf-card-bg)]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => selectPreset(custom)}
                              className="flex-1 min-w-0 text-left cursor-pointer flex items-center gap-2"
                            >
                              <span
                                aria-hidden="true"
                                className="sf-theme-swatch w-3.5 h-3.5 rounded-full border border-black/15 shrink-0"
                                style={{ backgroundColor: custom.colors.button }}
                              />
                              <span className="text-xs font-bold text-[var(--sf-text)] truncate">
                                {custom.name}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteCustomTheme(custom.id)}
                              aria-label={`Excluir tema ${custom.name}`}
                              className="p-1.5 rounded-lg text-[var(--sf-muted)] hover:text-red-600 cursor-pointer shrink-0"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* 2. CORES PERSONALIZADAS */}
            {showColors && (
              <section className="space-y-3 pt-2 border-t border-[var(--sf-border)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h5 className="text-xs font-bold text-[var(--sf-text)]">
                    Cores personalizadas
                  </h5>
                  <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--sf-surface-muted)] border border-[var(--sf-border)]">
                    {(['light', 'dark'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() =>
                          commitDraft((prev) => ({
                            ...prev,
                            mode: m,
                            updatedAt: new Date().toISOString(),
                          }))
                        }
                        className={`px-2 min-h-6 rounded text-[10px] font-bold cursor-pointer ${
                          draft.mode === m
                            ? 'bg-[var(--sf-primary)] text-[var(--sf-primary-text)]'
                            : 'text-[var(--sf-muted)]'
                        }`}
                      >
                        {m === 'light' ? 'Base Clara' : 'Base Escura'}
                      </button>
                    ))}
                  </div>
                </div>

                {isDrawer ? (
                  <div className="space-y-1">
                    <div className="divide-y divide-[var(--sf-border)]/60">
                      {PRIMARY_COLOR_FIELDS.map((field) => renderColorRow(field, true))}
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowAllDrawerColors((v) => !v)}
                      className="w-full py-1.5 text-[11px] font-bold text-[var(--sf-icon)] hover:underline text-left cursor-pointer"
                    >
                      {showAllDrawerColors
                        ? 'Ocultar textos, botões e indicadores (−)'
                        : 'Mais cores: textos, botões, ícones e indicadores (+)'}
                    </button>

                    {showAllDrawerColors && (
                      <div className="divide-y divide-[var(--sf-border)]/60 pt-1">
                        {SEMANTIC_COLOR_FIELDS.map((field) => renderColorRow(field, true))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {ALL_COLOR_FIELDS.map((field) => renderColorRow(field, false))}
                  </div>
                )}

                {/* WCAG Contrast Audit */}
                <div className="p-3 rounded-xl border border-[var(--sf-border)] bg-[var(--sf-surface-muted)] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] font-bold text-[var(--sf-text)] flex items-center gap-1.5">
                      {failedAuditCount === 0 ? (
                        <ShieldCheck size={14} className="text-emerald-600" />
                      ) : (
                        <ShieldAlert size={14} className="text-amber-600" />
                      )}
                      <span>Contraste WCAG AA</span>
                    </div>
                    <span className="text-[11px] font-semibold text-[var(--sf-muted)]">
                      {failedAuditCount === 0
                        ? 'Legibilidade aprovada'
                        : `${failedAuditCount} combinação(ões) com baixo contraste`}
                    </span>
                  </div>
                  {!isDrawer && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                      {contrastAudit.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--sf-card-bg)] border border-[var(--sf-border)]"
                        >
                          <span className="truncate text-[var(--sf-muted)]">{item.label}</span>
                          <span
                            className={`font-mono font-bold shrink-0 ${
                              item.passesAA
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : item.passesAALarge
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-red-600 dark:text-red-400'
                            }`}
                          >
                            {item.ratio.toFixed(1)}:1{' '}
                            {item.passesAA ? 'AA' : item.passesAALarge ? 'AA+' : 'Baixo'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* 3. ESTILO DOS COMPONENTES */}
            {showComponents && (
              <section className="space-y-3.5 pt-2 border-t border-[var(--sf-border)]">
                <h5 className="text-xs font-bold text-[var(--sf-text)]">
                  Estilo dos componentes
                </h5>

                {/* Mockup-aligned clean slider rows */}
                <div className={isDrawer ? 'space-y-3' : 'grid grid-cols-1 sm:grid-cols-2 gap-3'}>
                  {/* Card Radius */}
                  <div className={isDrawer ? 'space-y-1' : 'p-3.5 rounded-xl border border-[var(--sf-border)] bg-[var(--sf-card-bg)] space-y-2'}>
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor={`comp-card-radius-${variant}`} className="font-semibold text-[var(--sf-text)]">
                        Raio das bordas
                      </label>
                      <span className="font-mono text-[11px] font-bold text-[var(--sf-muted)]">
                        {draft.components.cardRadius}px
                      </span>
                    </div>
                    <input
                      id={`comp-card-radius-${variant}`}
                      type="range"
                      min={0}
                      max={28}
                      step={2}
                      value={draft.components.cardRadius}
                      onChange={(e) => updateComponent('cardRadius', Number(e.target.value))}
                      className="w-full accent-[var(--sf-button-bg)] cursor-pointer"
                    />
                  </div>

                  {/* Card Shadow */}
                  <div className={isDrawer ? 'space-y-1' : 'p-3.5 rounded-xl border border-[var(--sf-border)] bg-[var(--sf-card-bg)] space-y-2'}>
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor={`comp-shadow-${variant}`} className="font-semibold text-[var(--sf-text)]">
                        Sombra dos cards
                      </label>
                      <span className="text-[11px] font-bold text-[var(--sf-muted)]">
                        {currentShadowLabel}
                      </span>
                    </div>
                    <input
                      id={`comp-shadow-${variant}`}
                      type="range"
                      min={0}
                      max={3}
                      step={1}
                      value={shadowIndex}
                      onChange={(e) => {
                        const chosen = SHADOW_STEPS[Number(e.target.value)]?.value ?? 'subtle';
                        updateComponent('shadowIntensity', chosen);
                      }}
                      className="w-full accent-[var(--sf-button-bg)] cursor-pointer"
                    />
                  </div>

                  {/* Typography Size */}
                  <div className={isDrawer ? 'space-y-1' : 'p-3.5 rounded-xl border border-[var(--sf-border)] bg-[var(--sf-card-bg)] space-y-2'}>
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor={`comp-font-size-${variant}`} className="font-semibold text-[var(--sf-text)]">
                        Tamanho da tipografia
                      </label>
                      <span className="font-mono text-[11px] font-bold text-[var(--sf-muted)]">
                        {getTypographyScaleLabel(draft.components.typographySize)}
                      </span>
                    </div>
                    <input
                      id={`comp-font-size-${variant}`}
                      type="range"
                      min={12}
                      max={20}
                      step={1}
                      value={draft.components.typographySize}
                      onChange={(e) => updateComponent('typographySize', Number(e.target.value))}
                      className="w-full accent-[var(--sf-button-bg)] cursor-pointer"
                    />
                  </div>

                  {/* Border Width & Color */}
                  <div className={isDrawer ? 'space-y-1.5' : 'p-3.5 rounded-xl border border-[var(--sf-border)] bg-[var(--sf-card-bg)] space-y-2'}>
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor={`comp-border-width-${variant}`} className="font-semibold text-[var(--sf-text)]">
                        Espessura e cor das bordas
                      </label>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] font-bold text-[var(--sf-muted)]">
                          {draft.components.borderWidth}px
                        </span>
                        <input
                          type="color"
                          aria-label="Cor das bordas dos componentes"
                          value={draft.components.borderColor}
                          onChange={(e) => updateComponent('borderColor', e.target.value)}
                          className="w-6 h-5 rounded border border-[var(--sf-border)] cursor-pointer p-0"
                        />
                      </div>
                    </div>
                    <input
                      id={`comp-border-width-${variant}`}
                      type="range"
                      min={0}
                      max={4}
                      step={1}
                      value={draft.components.borderWidth}
                      onChange={(e) => updateComponent('borderWidth', Number(e.target.value))}
                      className="w-full accent-[var(--sf-button-bg)] cursor-pointer"
                    />
                  </div>

                  {/* Inner Padding */}
                  <div className={isDrawer ? 'space-y-1' : 'p-3.5 rounded-xl border border-[var(--sf-border)] bg-[var(--sf-card-bg)] space-y-2'}>
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor={`comp-inner-pad-${variant}`} className="font-semibold text-[var(--sf-text)]">
                        Espaçamento interno
                      </label>
                      <span className="font-mono text-[11px] font-bold text-[var(--sf-muted)]">
                        {draft.components.innerPadding}px
                      </span>
                    </div>
                    <input
                      id={`comp-inner-pad-${variant}`}
                      type="range"
                      min={10}
                      max={32}
                      step={2}
                      value={draft.components.innerPadding}
                      onChange={(e) => updateComponent('innerPadding', Number(e.target.value))}
                      className="w-full accent-[var(--sf-button-bg)] cursor-pointer"
                    />
                  </div>

                  {/* Component Gap */}
                  <div className={isDrawer ? 'space-y-1' : 'p-3.5 rounded-xl border border-[var(--sf-border)] bg-[var(--sf-card-bg)] space-y-2'}>
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor={`comp-gap-${variant}`} className="font-semibold text-[var(--sf-text)]">
                        Espaçamento entre componentes
                      </label>
                      <span className="font-mono text-[11px] font-bold text-[var(--sf-muted)]">
                        {draft.components.componentGap}px
                      </span>
                    </div>
                    <input
                      id={`comp-gap-${variant}`}
                      type="range"
                      min={8}
                      max={36}
                      step={2}
                      value={draft.components.componentGap}
                      onChange={(e) => updateComponent('componentGap', Number(e.target.value))}
                      className="w-full accent-[var(--sf-button-bg)] cursor-pointer"
                    />
                  </div>

                  {/* Button Height */}
                  <div className={isDrawer ? 'space-y-1.5' : 'p-3.5 rounded-xl border border-[var(--sf-border)] bg-[var(--sf-card-bg)] space-y-2'}>
                    <span className="block text-xs font-semibold text-[var(--sf-text)]">
                      Altura dos botões
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {BUTTON_HEIGHT_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => updateComponent('buttonHeight', opt.value)}
                          className={`px-2 min-h-8 rounded-lg border text-[11px] font-bold cursor-pointer ${
                            draft.components.buttonHeight === opt.value
                              ? 'bg-[var(--sf-primary)] text-[var(--sf-primary-text)] border-[var(--sf-primary)]'
                              : 'bg-[var(--sf-surface-muted)] text-[var(--sf-text)] border-[var(--sf-border)]'
                          }`}
                        >
                          {opt.label} ({opt.px})
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Button Shape */}
                  <div className={isDrawer ? 'space-y-1.5' : 'p-3.5 rounded-xl border border-[var(--sf-border)] bg-[var(--sf-card-bg)] space-y-2'}>
                    <span className="block text-xs font-semibold text-[var(--sf-text)]">
                      Formato dos botões
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {BUTTON_SHAPE_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => updateComponent('buttonShape', opt.value)}
                          className={`px-2 min-h-8 rounded-lg border text-[11px] font-bold cursor-pointer ${
                            draft.components.buttonShape === opt.value
                              ? 'bg-[var(--sf-primary)] text-[var(--sf-primary-text)] border-[var(--sf-primary)]'
                              : 'bg-[var(--sf-surface-muted)] text-[var(--sf-text)] border-[var(--sf-border)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </section>
            )}
          </div>

          {/* Isolated Live Preview Column */}
          <div className={isDrawer ? 'space-y-2 pt-2 border-t border-[var(--sf-border)]' : 'space-y-2.5 xl:sticky xl:top-20'}>
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-[var(--sf-text)] flex items-center gap-1.5">
                <Eye size={14} className="text-[var(--sf-icon)]" />
                Pré-visualização em Tempo Real
              </span>
              <span className="text-[11px] text-[var(--sf-muted)]">
                {activeThemeDisplayName} · {draft.mode === 'dark' ? 'Escuro' : 'Claro'}
              </span>
            </div>
            {renderLivePreviewBox()}
          </div>
        </div>
      </div>

      {/* Action Buttons Footer */}
      <div
        className={
          isDrawer
            ? 'px-4 sm:px-5 py-3 border-t border-[var(--sf-border)] bg-[var(--sf-surface-muted)] space-y-2 shrink-0 pb-[calc(12px+env(safe-area-inset-bottom))]'
            : 'pt-4 border-t border-[var(--sf-border)] flex flex-wrap items-center justify-between gap-2.5'
        }
      >
        <div className={isDrawer ? 'grid grid-cols-2 gap-2' : 'flex flex-wrap gap-2'}>
          <button
            type="button"
            onClick={handleApplyGlobalPreview}
            className="px-3 min-h-10 rounded-xl border border-[var(--sf-border)] bg-[var(--sf-card-bg)] hover:bg-[var(--sf-surface-muted)] text-[var(--sf-text)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Eye size={14} className="text-[var(--sf-icon)]" /> Aplicar tema
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="px-3.5 sf-btn-primary text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Save size={14} /> {saving ? 'Salvando...' : 'Salvar personalização'}
          </button>

          {!isDrawer && (
            <button
              type="button"
              disabled={!hasUnsavedChanges && !globalPreviewApplied}
              onClick={handleCancelChanges}
              className="px-3.5 min-h-10 rounded-xl border border-[var(--sf-border)] bg-[var(--sf-card-bg)] hover:bg-[var(--sf-surface-muted)] text-[var(--sf-muted)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Undo2 size={14} /> Cancelar alterações
            </button>
          )}
        </div>

        <div className={isDrawer ? 'flex flex-wrap items-center gap-1.5' : 'flex flex-wrap gap-2'}>
          {isDrawer && (
            <button
              type="button"
              disabled={!hasUnsavedChanges && !globalPreviewApplied}
              onClick={handleCancelChanges}
              className="flex-1 min-h-9 px-2.5 rounded-xl border border-[var(--sf-border)] bg-[var(--sf-card-bg)] text-[var(--sf-muted)] text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Undo2 size={13} /> Cancelar alterações
            </button>
          )}

          <button
            type="button"
            onClick={handleDuplicateCurrentTheme}
            className={`${isDrawer ? 'flex-1 min-h-9 px-2.5 text-[11px]' : 'px-3.5 min-h-10 text-xs'} rounded-xl border border-[var(--sf-border)] bg-[var(--sf-card-bg)] hover:bg-[var(--sf-surface-muted)] text-[var(--sf-text)] font-bold flex items-center justify-center gap-1.5 cursor-pointer`}
          >
            <Copy size={13} /> Duplicar tema
          </button>

          {restorePointAvailable && (
            <button
              type="button"
              onClick={handleRestorePreviousPoint}
              className={`${isDrawer ? 'min-h-9 px-2.5 text-[11px]' : 'px-3.5 min-h-10 text-xs'} rounded-xl border border-[var(--sf-border)] bg-[var(--sf-card-bg)] hover:bg-[var(--sf-surface-muted)] text-[var(--sf-text)] font-bold flex items-center justify-center gap-1.5 cursor-pointer`}
            >
              <RotateCcw size={13} /> Versão anterior
            </button>
          )}

          <button
            type="button"
            onClick={handleRestoreDefault}
            className={`${isDrawer ? 'flex-1 min-h-9 px-2.5 text-[11px]' : 'px-3.5 min-h-10 text-xs'} rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 text-amber-900 dark:text-amber-200 font-bold flex items-center justify-center gap-1.5 cursor-pointer`}
          >
            <RotateCcw size={13} /> Restaurar padrão
          </button>
        </div>
      </div>
    </div>
  );
};
