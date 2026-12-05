import { useCallback, useEffect, useState } from 'react';

export type ThemePolarity = 'light' | 'dark';
export type ShadowIntensity = 'none' | 'subtle' | 'medium' | 'strong';
export type ButtonHeightPreset = 'compact' | 'standard' | 'comfortable';
export type ButtonShapePreset = 'square' | 'rounded' | 'pill';

export interface VisualThemeColors {
  primary: string;
  secondary: string;
  accent: string;
  background: string;
  cardBackground: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  button: string;
  icon: string;
  positive: string;
  negative: string;
}

export interface VisualComponentSettings {
  borderWidth: number; // 0..4 px
  borderColor: string; // #RRGGBB
  cardRadius: number; // 0..28 px
  shadowIntensity: ShadowIntensity;
  innerPadding: number; // 10..32 px
  componentGap: number; // 8..36 px
  buttonHeight: ButtonHeightPreset;
  buttonShape: ButtonShapePreset;
  typographySize: number; // 12..20 px
}

export interface VisualThemePreset {
  id: string;
  name: string;
  description: string;
  isBuiltIn: boolean;
  mode: ThemePolarity;
  colors: VisualThemeColors;
  components: VisualComponentSettings;
  updatedAt?: string;
}

export interface UserVisualCustomizationState {
  activeThemeId: string;
  mode: ThemePolarity;
  colors: VisualThemeColors;
  components: VisualComponentSettings;
  customThemes: VisualThemePreset[];
  updatedAt: string;
}

export interface ThemeContrastAuditItem {
  id: string;
  label: string;
  foreground: string;
  background: string;
  ratio: number;
  passesAA: boolean;
  passesAALarge: boolean;
}

export const DEFAULT_COMPONENT_SETTINGS: VisualComponentSettings = {
  borderWidth: 1,
  borderColor: '#E2E8F0',
  cardRadius: 12,
  shadowIntensity: 'subtle',
  innerPadding: 20,
  componentGap: 24,
  buttonHeight: 'standard',
  buttonShape: 'rounded',
  typographySize: 14,
};

export const PREDEFINED_VISUAL_THEMES: ReadonlyArray<VisualThemePreset> = [
  {
    id: 'verde-fintech',
    name: 'Verde FinTech',
    description: 'Identidade padrão Sávio Finanças com contraste executivo e esmeralda.',
    isBuiltIn: true,
    mode: 'light',
    colors: {
      primary: '#061E3E',
      secondary: '#0F172A',
      accent: '#F5B719',
      background: '#F8FAFC',
      cardBackground: '#FFFFFF',
      border: '#E2E8F0',
      textPrimary: '#0F172A',
      textSecondary: '#475569',
      button: '#047857',
      icon: '#059669',
      positive: '#047857',
      negative: '#DC2626',
    },
    components: { ...DEFAULT_COMPONENT_SETTINGS, borderColor: '#E2E8F0' },
  },
  {
    id: 'azul-executivo',
    name: 'Azul Executivo',
    description: 'Sobriedade corporativa em azul marinho e cobalto de alta legibilidade.',
    isBuiltIn: true,
    mode: 'light',
    colors: {
      primary: '#0F294A',
      secondary: '#1E3A5F',
      accent: '#D97706',
      background: '#F1F5F9',
      cardBackground: '#FFFFFF',
      border: '#CBD5E1',
      textPrimary: '#0F172A',
      textSecondary: '#475569',
      button: '#1D4ED8',
      icon: '#1D4ED8',
      positive: '#047857',
      negative: '#B91C1C',
    },
    components: {
      ...DEFAULT_COMPONENT_SETTINGS,
      borderColor: '#CBD5E1',
      cardRadius: 10,
      shadowIntensity: 'subtle',
    },
  },
  {
    id: 'roxo-premium',
    name: 'Roxo Premium',
    description: 'Estética sofisticada em violeta profundo com superfícies claras.',
    isBuiltIn: true,
    mode: 'light',
    colors: {
      primary: '#2E1065',
      secondary: '#4C1D95',
      accent: '#CA8A04',
      background: '#F5F3FF',
      cardBackground: '#FFFFFF',
      border: '#DDD6FE',
      textPrimary: '#1E1B4B',
      textSecondary: '#4C4775',
      button: '#6D28D9',
      icon: '#6D28D9',
      positive: '#047857',
      negative: '#BE123C',
    },
    components: {
      ...DEFAULT_COMPONENT_SETTINGS,
      borderColor: '#DDD6FE',
      cardRadius: 14,
      shadowIntensity: 'medium',
    },
  },
  {
    id: 'ocean-blue',
    name: 'Ocean Blue',
    description: 'Paleta oceânica limpa com tons ciano e contraste cristalino.',
    isBuiltIn: true,
    mode: 'light',
    colors: {
      primary: '#083344',
      secondary: '#155E75',
      accent: '#0284C7',
      background: '#ECFEFF',
      cardBackground: '#FFFFFF',
      border: '#BAE6FD',
      textPrimary: '#0C4A6E',
      textSecondary: '#335C73',
      button: '#0369A1',
      icon: '#0284C7',
      positive: '#047857',
      negative: '#DC2626',
    },
    components: {
      ...DEFAULT_COMPONENT_SETTINGS,
      borderColor: '#BAE6FD',
      cardRadius: 14,
      shadowIntensity: 'subtle',
    },
  },
  {
    id: 'grafite',
    name: 'Grafite',
    description: 'Minimalismo neutro em carvão e grafite com foco nos indicadores.',
    isBuiltIn: true,
    mode: 'light',
    colors: {
      primary: '#18181B',
      secondary: '#27272A',
      accent: '#D97706',
      background: '#F4F4F5',
      cardBackground: '#FFFFFF',
      border: '#D4D4D8',
      textPrimary: '#18181B',
      textSecondary: '#52525B',
      button: '#27272A',
      icon: '#3F3F46',
      positive: '#15803D',
      negative: '#B91C1C',
    },
    components: {
      ...DEFAULT_COMPONENT_SETTINGS,
      borderColor: '#D4D4D8',
      cardRadius: 8,
      buttonShape: 'square',
      shadowIntensity: 'none',
    },
  },
  {
    id: 'dark-finance-blue',
    name: 'Dark Finance Blue',
    description: 'Azul-marinho executivo em múltiplos níveis de superfície, contraste elevado e leitura confortável.',
    isBuiltIn: true,
    mode: 'dark',
    colors: {
      primary: '#0B1240',
      secondary: '#17245F',
      accent: '#FBBF24',
      background: '#080D35',
      cardBackground: '#111B50',
      border: '#303D78',
      textPrimary: '#FFFFFF',
      textSecondary: '#B8C4E3',
      button: '#047857',
      icon: '#60A5FA',
      positive: '#10B981',
      negative: '#F87171',
    },
    components: {
      ...DEFAULT_COMPONENT_SETTINGS,
      borderColor: '#303D78',
      cardRadius: 12,
      shadowIntensity: 'medium',
    },
  },
  {
    id: 'dark-black',
    name: 'Dark Black',
    description: 'Tema escuro minimalista em grafite carbono com alto contraste para uso noturno prolongado.',
    isBuiltIn: true,
    mode: 'dark',
    colors: {
      primary: '#090A0F',
      secondary: '#1B1D24',
      accent: '#FBBF24',
      background: '#09090B',
      cardBackground: '#121318',
      border: '#27272A',
      textPrimary: '#FFFFFF',
      textSecondary: '#B4B4BE',
      button: '#047857',
      icon: '#60A5FA',
      positive: '#10B981',
      negative: '#F87171',
    },
    components: {
      ...DEFAULT_COMPONENT_SETTINGS,
      borderColor: '#27272A',
      cardRadius: 12,
      shadowIntensity: 'medium',
    },
  },
  {
    id: 'dark-blue',
    name: 'Dark Blue',
    description: 'Azul cobalto noturno com realce institucional e hierarquia de profundidade clara.',
    isBuiltIn: true,
    mode: 'dark',
    colors: {
      primary: '#061529',
      secondary: '#162D50',
      accent: '#FBBF24',
      background: '#071324',
      cardBackground: '#0F213B',
      border: '#25416D',
      textPrimary: '#FFFFFF',
      textSecondary: '#B3C7E6',
      button: '#1D4ED8',
      icon: '#60A5FA',
      positive: '#10B981',
      negative: '#F87171',
    },
    components: {
      ...DEFAULT_COMPONENT_SETTINGS,
      borderColor: '#25416D',
      cardRadius: 12,
      shadowIntensity: 'medium',
    },
  },
];

export const DEFAULT_LIGHT_THEME_ID = 'verde-fintech';
export const DEFAULT_DARK_THEME_ID = 'dark-finance-blue';

interface ExtendedSurfacePalette {
  sidebar: string;
  sidebarSurface: string;
  header: string;
  modal: string;
  elevated: string;
  input: string;
  selected: string;
  borderHighlight: string;
  textMuted: string;
  textDisabled: string;
  info: string;
  purple: string;
  iconSecondary: string;
  rowAlt: string;
}

const EXTENDED_SURFACE_BY_THEME_ID: Record<string, ExtendedSurfacePalette> = {
  'dark-finance-blue': {
    sidebar: '#050A29',
    sidebarSurface: '#111B50',
    header: '#0B1240',
    modal: '#111B50',
    elevated: '#17245F',
    input: '#0D1746',
    selected: '#1C2B69',
    borderHighlight: '#46558F',
    textMuted: '#8492B9',
    textDisabled: '#657397',
    info: '#60A5FA',
    purple: '#A78BFA',
    iconSecondary: '#B8C4E3',
    rowAlt: 'rgba(23, 36, 95, 0.35)',
  },
  'dark-black': {
    sidebar: '#050507',
    sidebarSurface: '#181920',
    header: '#0D0E12',
    modal: '#121318',
    elevated: '#1B1D24',
    input: '#0B0C10',
    selected: '#232632',
    borderHighlight: '#3F3F46',
    textMuted: '#8E8E99',
    textDisabled: '#62626E',
    info: '#60A5FA',
    purple: '#A78BFA',
    iconSecondary: '#B4B4BE',
    rowAlt: 'rgba(27, 29, 36, 0.42)',
  },
  'dark-blue': {
    sidebar: '#040C18',
    sidebarSurface: '#132847',
    header: '#0A1A30',
    modal: '#0F213B',
    elevated: '#162D50',
    input: '#0B182C',
    selected: '#1D3A66',
    borderHighlight: '#3B629D',
    textMuted: '#83A1CC',
    textDisabled: '#5E7AA6',
    info: '#60A5FA',
    purple: '#A78BFA',
    iconSecondary: '#B3C7E6',
    rowAlt: 'rgba(22, 45, 80, 0.38)',
  },
};

const LEGACY_THEME_ALIASES: Record<string, string> = {
  'dark-finance': 'dark-finance-blue',
};

const STORAGE_PREFIX = 'savio_financas_visual_theme_v1';
const RESTORE_POINT_PREFIX = 'savio_financas_visual_restore_v1';
const VISUAL_THEME_EVENT = 'sf:visual-theme-change';
const HEX6_RE = /^#[0-9A-Fa-f]{6}$/;

export function normalizeHexColor(input: string, fallback = '#0F172A'): string {
  const safeFallback = HEX6_RE.test(fallback) ? fallback.toUpperCase() : '#0F172A';
  if (typeof input !== 'string') return safeFallback;
  const trimmed = input.trim();
  if (HEX6_RE.test(trimmed)) return trimmed.toUpperCase();
  const shortMatch = trimmed.match(/^#([0-9A-Fa-f]{3})$/);
  if (shortMatch) {
    const [r, g, b] = shortMatch[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  const bareHex6 = trimmed.match(/^[0-9A-Fa-f]{6}$/);
  if (bareHex6) {
    return `#${trimmed.toUpperCase()}`;
  }
  return safeFallback;
}

export function isValidHexColor(input: unknown): input is string {
  return typeof input === 'string' && HEX6_RE.test(input.trim());
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const norm = normalizeHexColor(hex, '#0F172A');
  const num = Number.parseInt(norm.slice(1), 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function hexToRgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  const clamped = Math.min(1, Math.max(0, alpha));
  return `rgba(${r}, ${g}, ${b}, ${clamped})`;
}

export function mixHexColors(hexA: string, hexB: string, weightB: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const t = Math.min(1, Math.max(0, weightB));
  const r = Math.round(a.r * (1 - t) + b.r * t);
  const g = Math.round(a.g * (1 - t) + b.g * t);
  const bl = Math.round(a.b * (1 - t) + b.b * t);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bl
    .toString(16)
    .padStart(2, '0')}`.toUpperCase();
}

export function getRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const convert = (channel: number) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * convert(r) + 0.7152 * convert(g) + 0.0722 * convert(b);
}

export function getContrastRatio(hexA: string, hexB: string): number {
  const lumA = getRelativeLuminance(hexA);
  const lumB = getRelativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

export function pickAccessibleTextColor(bgHex: string): '#FFFFFF' | '#0F172A' {
  const contrastWhite = getContrastRatio(bgHex, '#FFFFFF');
  const contrastDark = getContrastRatio(bgHex, '#0F172A');
  return contrastWhite >= contrastDark ? '#FFFFFF' : '#0F172A';
}

export function inferPolarityFromBackground(bgHex: string): ThemePolarity {
  return getRelativeLuminance(bgHex) < 0.25 ? 'dark' : 'light';
}

export function evaluateThemeAccessibility(colors: VisualThemeColors): ThemeContrastAuditItem[] {
  const buttonText = pickAccessibleTextColor(colors.button);
  const primaryText = pickAccessibleTextColor(colors.primary);
  const checks: Array<{
    id: string;
    label: string;
    foreground: string;
    background: string;
  }> = [
    {
      id: 'text-on-bg',
      label: 'Texto principal sobre fundo geral',
      foreground: colors.textPrimary,
      background: colors.background,
    },
    {
      id: 'text-on-card',
      label: 'Texto principal sobre cards',
      foreground: colors.textPrimary,
      background: colors.cardBackground,
    },
    {
      id: 'muted-on-card',
      label: 'Texto secundário sobre cards',
      foreground: colors.textSecondary,
      background: colors.cardBackground,
    },
    {
      id: 'btn-contrast',
      label: 'Texto sobre botões principais',
      foreground: buttonText,
      background: colors.button,
    },
    {
      id: 'primary-contrast',
      label: 'Texto sobre barra/cor primária',
      foreground: primaryText,
      background: colors.primary,
    },
    {
      id: 'positive-on-card',
      label: 'Indicador positivo sobre cards',
      foreground: colors.positive,
      background: colors.cardBackground,
    },
    {
      id: 'negative-on-card',
      label: 'Indicador negativo sobre cards',
      foreground: colors.negative,
      background: colors.cardBackground,
    },
  ];

  return checks.map((item) => {
    const ratio = getContrastRatio(item.foreground, item.background);
    return {
      ...item,
      ratio,
      passesAA: ratio >= 4.5,
      passesAALarge: ratio >= 3.0,
    };
  });
}

export function getPredefinedThemeById(themeId: string): VisualThemePreset {
  const normalizedId = LEGACY_THEME_ALIASES[themeId] || themeId;
  return (
    PREDEFINED_VISUAL_THEMES.find((t) => t.id === normalizedId) || PREDEFINED_VISUAL_THEMES[0]
  );
}

export function createDefaultVisualState(mode: ThemePolarity = 'light'): UserVisualCustomizationState {
  const preset = getPredefinedThemeById(
    mode === 'dark' ? DEFAULT_DARK_THEME_ID : DEFAULT_LIGHT_THEME_ID
  );
  return {
    activeThemeId: preset.id,
    mode: preset.mode,
    colors: { ...preset.colors },
    components: { ...preset.components },
    customThemes: [],
    updatedAt: new Date(0).toISOString(),
  };
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, Math.round(val)));
}

export function sanitizeVisualColors(
  raw: Partial<VisualThemeColors> | undefined,
  fallback: VisualThemeColors
): VisualThemeColors {
  return {
    primary: normalizeHexColor(raw?.primary ?? fallback.primary, fallback.primary),
    secondary: normalizeHexColor(raw?.secondary ?? fallback.secondary, fallback.secondary),
    accent: normalizeHexColor(raw?.accent ?? fallback.accent, fallback.accent),
    background: normalizeHexColor(raw?.background ?? fallback.background, fallback.background),
    cardBackground: normalizeHexColor(
      raw?.cardBackground ?? fallback.cardBackground,
      fallback.cardBackground
    ),
    border: normalizeHexColor(raw?.border ?? fallback.border, fallback.border),
    textPrimary: normalizeHexColor(raw?.textPrimary ?? fallback.textPrimary, fallback.textPrimary),
    textSecondary: normalizeHexColor(
      raw?.textSecondary ?? fallback.textSecondary,
      fallback.textSecondary
    ),
    button: normalizeHexColor(raw?.button ?? fallback.button, fallback.button),
    icon: normalizeHexColor(raw?.icon ?? fallback.icon, fallback.icon),
    positive: normalizeHexColor(raw?.positive ?? fallback.positive, fallback.positive),
    negative: normalizeHexColor(raw?.negative ?? fallback.negative, fallback.negative),
  };
}

const VALID_SHADOWS = new Set<ShadowIntensity>(['none', 'subtle', 'medium', 'strong']);
const VALID_BTN_HEIGHTS = new Set<ButtonHeightPreset>(['compact', 'standard', 'comfortable']);
const VALID_BTN_SHAPES = new Set<ButtonShapePreset>(['square', 'rounded', 'pill']);

export function sanitizeVisualComponents(
  raw: Partial<VisualComponentSettings> | undefined,
  fallback: VisualComponentSettings
): VisualComponentSettings {
  return {
    borderWidth: clampInt(raw?.borderWidth, 0, 4, fallback.borderWidth),
    borderColor: normalizeHexColor(raw?.borderColor ?? fallback.borderColor, fallback.borderColor),
    cardRadius: clampInt(raw?.cardRadius, 0, 28, fallback.cardRadius),
    shadowIntensity:
      raw?.shadowIntensity && VALID_SHADOWS.has(raw.shadowIntensity)
        ? raw.shadowIntensity
        : fallback.shadowIntensity,
    innerPadding: clampInt(raw?.innerPadding, 10, 32, fallback.innerPadding),
    componentGap: clampInt(raw?.componentGap, 8, 36, fallback.componentGap),
    buttonHeight:
      raw?.buttonHeight && VALID_BTN_HEIGHTS.has(raw.buttonHeight)
        ? raw.buttonHeight
        : fallback.buttonHeight,
    buttonShape:
      raw?.buttonShape && VALID_BTN_SHAPES.has(raw.buttonShape)
        ? raw.buttonShape
        : fallback.buttonShape,
    typographySize: clampInt(raw?.typographySize, 12, 20, fallback.typographySize),
  };
}

export function sanitizeCustomThemePreset(
  raw: unknown,
  idx: number
): VisualThemePreset | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const mode: ThemePolarity = obj.mode === 'dark' ? 'dark' : 'light';
  const base = getPredefinedThemeById(
    mode === 'dark' ? DEFAULT_DARK_THEME_ID : DEFAULT_LIGHT_THEME_ID
  );
  const rawId =
    typeof obj.id === 'string' && obj.id.trim().length > 0
      ? obj.id.trim().slice(0, 80)
      : `custom-${idx + 1}`;
  const rawName =
    typeof obj.name === 'string' && obj.name.trim().length > 0
      ? obj.name.trim().slice(0, 80)
      : `Tema Personalizado ${idx + 1}`;
  const colors = sanitizeVisualColors(
    (obj.colors as Partial<VisualThemeColors>) || undefined,
    base.colors
  );
  const components = sanitizeVisualComponents(
    (obj.components as Partial<VisualComponentSettings>) || undefined,
    { ...base.components, borderColor: colors.border }
  );

  return {
    id: rawId,
    name: rawName,
    description:
      typeof obj.description === 'string' && obj.description.trim()
        ? obj.description.trim().slice(0, 160)
        : 'Tema personalizado do usuário',
    isBuiltIn: false,
    mode,
    colors,
    components,
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.length >= 10
        ? obj.updatedAt.slice(0, 64)
        : new Date().toISOString(),
  };
}

export function sanitizeVisualState(
  raw: unknown,
  fallbackMode: ThemePolarity = 'light'
): UserVisualCustomizationState {
  const fallback = createDefaultVisualState(fallbackMode);
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Record<string, unknown>;
  const mode: ThemePolarity = obj.mode === 'dark' ? 'dark' : 'light';
  const basePreset = getPredefinedThemeById(
    mode === 'dark' ? DEFAULT_DARK_THEME_ID : DEFAULT_LIGHT_THEME_ID
  );

  const customThemes = Array.isArray(obj.customThemes)
    ? obj.customThemes
        .slice(0, 20)
        .map((t, i) => sanitizeCustomThemePreset(t, i))
        .filter((t): t is VisualThemePreset => Boolean(t))
    : [];

  const rawActiveId =
    typeof obj.activeThemeId === 'string' && obj.activeThemeId.trim().length > 0
      ? obj.activeThemeId.trim().slice(0, 80)
      : basePreset.id;
  const activeThemeId = LEGACY_THEME_ALIASES[rawActiveId] || rawActiveId;

  const isMigratedLegacyDark = rawActiveId === 'dark-finance';
  const colors = isMigratedLegacyDark
    ? { ...basePreset.colors }
    : sanitizeVisualColors((obj.colors as Partial<VisualThemeColors>) || undefined, basePreset.colors);
  const components = isMigratedLegacyDark
    ? { ...basePreset.components }
    : sanitizeVisualComponents(
        (obj.components as Partial<VisualComponentSettings>) || undefined,
        { ...basePreset.components, borderColor: colors.border }
      );

  return {
    activeThemeId,
    mode,
    colors,
    components,
    customThemes,
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.length >= 10
        ? obj.updatedAt.slice(0, 64)
        : new Date().toISOString(),
  };
}

function getUserStorageKey(prefix: string, uid?: string | null): string {
  const safeUid = uid && uid.trim() ? uid.trim().replace(/[^a-zA-Z0-9_-]/g, '_') : 'guest';
  return `${prefix}:${safeUid}`;
}

export function readUserVisualCustomization(
  uid?: string | null,
  fallbackMode: ThemePolarity = 'light'
): UserVisualCustomizationState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createDefaultVisualState(fallbackMode);
  }
  try {
    const raw = window.localStorage.getItem(getUserStorageKey(STORAGE_PREFIX, uid));
    if (!raw) return createDefaultVisualState(fallbackMode);
    return sanitizeVisualState(JSON.parse(raw), fallbackMode);
  } catch {
    return createDefaultVisualState(fallbackMode);
  }
}

export function saveUserVisualCustomization(
  state: UserVisualCustomizationState,
  uid?: string | null
): UserVisualCustomizationState {
  const normalized = sanitizeVisualState(
    { ...state, updatedAt: state.updatedAt || new Date().toISOString() },
    state.mode
  );
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(
        getUserStorageKey(STORAGE_PREFIX, uid),
        JSON.stringify(normalized)
      );
    } catch {
      // Non-fatal if storage quota exceeded
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<{ uid: string | null; state: UserVisualCustomizationState }>(
        VISUAL_THEME_EVENT,
        { detail: { uid: uid ?? null, state: normalized } }
      )
    );
  }
  return normalized;
}

export function clearUserVisualCustomizationCache(uid?: string | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(getUserStorageKey(STORAGE_PREFIX, uid));
    window.localStorage.removeItem(getUserStorageKey(RESTORE_POINT_PREFIX, uid));
  } catch {
    // Ignore storage removal errors
  }
}

export function saveVisualRestorePoint(
  state: UserVisualCustomizationState,
  uid?: string | null
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const key = getUserStorageKey(RESTORE_POINT_PREFIX, uid);
    window.localStorage.setItem(key, JSON.stringify(sanitizeVisualState(state, state.mode)));
  } catch {
    // Non-fatal
  }
}

export function readVisualRestorePoint(
  uid?: string | null,
  fallbackMode: ThemePolarity = 'light'
): UserVisualCustomizationState | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(getUserStorageKey(RESTORE_POINT_PREFIX, uid));
    if (!raw) return null;
    return sanitizeVisualState(JSON.parse(raw), fallbackMode);
  } catch {
    return null;
  }
}

function resolveExtendedSurfacePalette(state: {
  activeThemeId?: string;
  id?: string;
  mode: ThemePolarity;
  colors: VisualThemeColors;
  effectiveBorder: string;
}): ExtendedSurfacePalette {
  const candidateId = state.activeThemeId ?? state.id;
  const resolvedId = candidateId
    ? LEGACY_THEME_ALIASES[candidateId] || candidateId
    : '';
  const presetMatch = resolvedId ? EXTENDED_SURFACE_BY_THEME_ID[resolvedId] : undefined;
  if (presetMatch) {
    return {
      ...presetMatch,
      modal: state.colors.cardBackground,
    };
  }

  const isDark = state.mode === 'dark';
  if (isDark) {
    return {
      sidebar: mixHexColors(state.colors.background, '#000000', 0.25),
      sidebarSurface: state.colors.cardBackground,
      header: state.colors.primary,
      modal: state.colors.cardBackground,
      elevated: mixHexColors(state.colors.cardBackground, '#FFFFFF', 0.08),
      input: mixHexColors(state.colors.background, state.colors.cardBackground, 0.45),
      selected: mixHexColors(state.colors.cardBackground, state.colors.icon, 0.16),
      borderHighlight: mixHexColors(state.effectiveBorder, '#FFFFFF', 0.22),
      textMuted: mixHexColors(state.colors.textSecondary, state.colors.cardBackground, 0.35),
      textDisabled: mixHexColors(state.colors.textSecondary, state.colors.cardBackground, 0.52),
      info: '#60A5FA',
      purple: '#A78BFA',
      iconSecondary: state.colors.textSecondary,
      rowAlt: hexToRgba(mixHexColors(state.colors.cardBackground, '#FFFFFF', 0.06), 0.42),
    };
  }

  return {
    sidebar: state.colors.primary,
    sidebarSurface: mixHexColors(state.colors.primary, '#FFFFFF', 0.08),
    header: state.colors.cardBackground,
    modal: state.colors.cardBackground,
    elevated: mixHexColors(state.colors.background, '#FFFFFF', 0.65),
    input: state.colors.cardBackground,
    selected: hexToRgba(state.colors.button, 0.1),
    borderHighlight: mixHexColors(state.effectiveBorder, '#0F172A', 0.18),
    textMuted: mixHexColors(state.colors.textSecondary, state.colors.cardBackground, 0.28),
    textDisabled: mixHexColors(state.colors.textSecondary, state.colors.cardBackground, 0.48),
    info: '#2563EB',
    purple: '#7C3AED',
    iconSecondary: state.colors.textSecondary,
    rowAlt: hexToRgba(state.colors.background, 0.68),
  };
}

export function buildCssVariablesMap(state: {
  activeThemeId?: string;
  id?: string;
  mode: ThemePolarity;
  colors: VisualThemeColors;
  components: VisualComponentSettings;
}): Record<string, string> {
  const { mode, colors, components } = state;
  const isDark = mode === 'dark';
  const effectiveBorder = normalizeHexColor(
    components.borderColor || colors.border,
    colors.border
  );

  const ext = resolveExtendedSurfacePalette({
    activeThemeId: state.activeThemeId,
    id: state.id,
    mode,
    colors,
    effectiveBorder,
  });

  const shadowByLevel: Record<ShadowIntensity, { base: string; hover: string }> = {
    none: {
      base: 'none',
      hover: 'none',
    },
    subtle: {
      base: isDark
        ? '0 4px 16px rgba(3, 6, 26, 0.42)'
        : '0 2px 8px rgba(15, 23, 42, 0.05)',
      hover: isDark
        ? '0 10px 26px rgba(3, 6, 26, 0.56)'
        : '0 8px 20px rgba(15, 23, 42, 0.09)',
    },
    medium: {
      base: isDark
        ? '0 10px 28px rgba(3, 6, 28, 0.52)'
        : '0 6px 18px rgba(15, 23, 42, 0.09)',
      hover: isDark
        ? '0 16px 36px rgba(3, 6, 28, 0.68)'
        : '0 12px 28px rgba(15, 23, 42, 0.14)',
    },
    strong: {
      base: isDark
        ? '0 16px 38px rgba(2, 5, 24, 0.68)'
        : '0 12px 28px rgba(15, 23, 42, 0.15)',
      hover: isDark
        ? '0 22px 48px rgba(2, 5, 24, 0.8)'
        : '0 18px 38px rgba(15, 23, 42, 0.22)',
    },
  };

  const btnHeightPx: Record<ButtonHeightPreset, string> = {
    compact: '36px',
    standard: '42px',
    comfortable: '48px',
  };

  const btnRadiusPx: Record<ButtonShapePreset, string> = {
    square: '6px',
    rounded: '12px',
    pill: '9999px',
  };

  const shadows = shadowByLevel[components.shadowIntensity] || shadowByLevel.subtle;
  const buttonText = pickAccessibleTextColor(colors.button);
  const primaryText = pickAccessibleTextColor(colors.primary);
  const buttonHover = isDark
    ? mixHexColors(colors.button, '#FFFFFF', 0.12)
    : mixHexColors(colors.button, '#0F172A', 0.14);
  const primaryHover = isDark
    ? mixHexColors(colors.primary, '#FFFFFF', 0.1)
    : mixHexColors(colors.primary, '#000000', 0.14);

  const surfaceMuted = isDark
    ? ext.elevated
    : mixHexColors(colors.background, '#0F172A', 0.03);
  const borderHover = ext.borderHighlight;

  const gridLine = isDark ? hexToRgba(effectiveBorder, 0.72) : effectiveBorder;
  const gridStrong = isDark ? hexToRgba(borderHover, 0.88) : borderHover;

  return {
    // Standardized semantic tokens (Prompt Dark Finance Blue specification)
    '--background-primary': colors.background,
    '--background-sidebar': ext.sidebar,
    '--background-header': ext.header,
    '--background-modal': ext.modal,
    '--background-card': colors.cardBackground,
    '--background-elevated': ext.elevated,
    '--background-input': ext.input,
    '--background-selected': ext.selected,
    '--border-default': effectiveBorder,
    '--border-highlight': ext.borderHighlight,
    '--text-primary': colors.textPrimary,
    '--text-secondary': colors.textSecondary,
    '--text-muted': ext.textMuted,
    '--text-disabled': ext.textDisabled,
    '--color-success': colors.positive,
    '--color-danger': colors.negative,
    '--color-warning': colors.accent,
    '--color-info': ext.info,
    '--color-purple': ext.purple,
    '--icon-primary': colors.icon,
    '--icon-secondary': ext.iconSecondary,

    // Legacy & Design System --sf-* tokens mapped seamlessly
    '--sf-navy': colors.primary,
    '--sf-deep': colors.primary,
    '--sf-primary': colors.primary,
    '--sf-primary-hover': primaryHover,
    '--sf-primary-text': primaryText,
    '--sf-secondary': colors.secondary,
    '--sf-accent': colors.accent,
    '--sf-gold': colors.accent,
    '--sf-background': colors.background,
    '--sf-card-bg': colors.cardBackground,
    '--sf-white': colors.cardBackground,
    '--sf-elevated-bg': ext.elevated,
    '--sf-modal-bg': ext.modal,
    '--sf-input-bg': ext.input,
    '--sf-selected-bg': ext.selected,
    '--sf-surface-muted': surfaceMuted,
    '--sf-row-alt': ext.rowAlt,
    '--sf-border': effectiveBorder,
    '--sf-border-hover': borderHover,
    '--sf-border-highlight': ext.borderHighlight,
    '--sf-text': colors.textPrimary,
    '--sf-muted': colors.textSecondary,
    '--sf-text-muted': ext.textMuted,
    '--sf-text-disabled': ext.textDisabled,
    '--sf-button-bg': colors.button,
    '--sf-button-hover': buttonHover,
    '--sf-button-text': buttonText,
    '--sf-icon': colors.icon,
    '--sf-icon-secondary': ext.iconSecondary,
    '--sf-icon-bg': hexToRgba(colors.icon, isDark ? 0.16 : 0.12),
    '--sf-green': colors.positive,
    '--sf-emerald': colors.positive,
    '--sf-positive': colors.positive,
    '--sf-positive-bg': hexToRgba(colors.positive, isDark ? 0.16 : 0.12),
    '--sf-income': colors.positive,
    '--sf-expense': colors.negative,
    '--sf-negative': colors.negative,
    '--sf-negative-bg': hexToRgba(colors.negative, isDark ? 0.16 : 0.11),
    '--sf-warning': colors.accent,
    '--sf-info': ext.info,
    '--sf-purple': ext.purple,
    '--sf-grid': gridLine,
    '--sf-grid-strong': gridStrong,
    '--sf-border-width': `${components.borderWidth}px`,
    '--sf-card-radius': `${components.cardRadius}px`,
    '--sf-grouped-radius': `${Math.min(32, components.cardRadius + 4)}px`,
    '--sf-card-shadow': shadows.base,
    '--sf-card-shadow-hover': shadows.hover,
    '--sf-card-pad': `${components.innerPadding}px`,
    '--sf-gap': `${components.componentGap}px`,
    '--sf-btn-height': btnHeightPx[components.buttonHeight],
    '--sf-btn-radius': btnRadiusPx[components.buttonShape],
    '--sf-font-size': `${components.typographySize}px`,
    '--sf-font-scale': `${(components.typographySize / 14).toFixed(3)}`,
    '--sf-header-bg': isDark ? hexToRgba(ext.header, 0.96) : hexToRgba(colors.cardBackground, 0.94),
    '--sf-sidebar-bg': ext.sidebar,
    '--sf-sidebar-surface': ext.sidebarSurface,
  };
}

export function applyVisualThemeToElement(
  target: HTMLElement,
  state: {
    activeThemeId?: string;
    id?: string;
    mode: ThemePolarity;
    colors: VisualThemeColors;
    components: VisualComponentSettings;
  },
  options?: { syncHtmlDarkClass?: boolean }
): void {
  const vars = buildCssVariablesMap(state);
  for (const [key, value] of Object.entries(vars)) {
    target.style.setProperty(key, value);
  }
  target.setAttribute('data-sf-theme', state.activeThemeId || state.id || 'custom');
  target.setAttribute('data-sf-mode', state.mode);
  target.setAttribute('data-sf-btn-shape', state.components.buttonShape);
  target.setAttribute('data-sf-theme-active', 'true');

  if (options?.syncHtmlDarkClass) {
    if (state.mode === 'dark') {
      target.classList.add('dark');
    } else {
      target.classList.remove('dark');
    }
  }
}

export function applyVisualThemeToDocument(
  state: UserVisualCustomizationState | {
    activeThemeId?: string;
    id?: string;
    mode: ThemePolarity;
    colors: VisualThemeColors;
    components: VisualComponentSettings;
  },
  syncDarkClass = true
): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  applyVisualThemeToElement(document.documentElement, state, {
    syncHtmlDarkClass: syncDarkClass,
  });
}

export function initVisualTheme(uid?: string | null, fallbackMode: ThemePolarity = 'light'): UserVisualCustomizationState {
  const state = readUserVisualCustomization(uid, fallbackMode);
  applyVisualThemeToDocument(state, false);
  return state;
}

export function serializeVisualStateForCloud(
  state: UserVisualCustomizationState
): Record<string, unknown> {
  const normalized = sanitizeVisualState(state, state.mode);
  return {
    activeThemeId: normalized.activeThemeId.slice(0, 80),
    mode: normalized.mode,
    colors: { ...normalized.colors },
    components: { ...normalized.components },
    customThemes: normalized.customThemes.slice(0, 20).map((t) => ({
      id: t.id.slice(0, 80),
      name: t.name.slice(0, 80),
      description: t.description.slice(0, 160),
      mode: t.mode,
      colors: { ...t.colors },
      components: { ...t.components },
      updatedAt: (t.updatedAt || normalized.updatedAt).slice(0, 64),
    })),
    updatedAt: normalized.updatedAt.slice(0, 64),
  };
}

export function useVisualThemeSync(uid?: string | null): UserVisualCustomizationState {
  const [state, setState] = useState<UserVisualCustomizationState>(() =>
    readUserVisualCustomization(uid)
  );

  useEffect(() => {
    setState(readUserVisualCustomization(uid));
  }, [uid]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onCustomEvent = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{ uid: string | null; state: UserVisualCustomizationState }>
      ).detail;
      if ((detail?.uid ?? null) === (uid ?? null) && detail?.state) {
        setState(detail.state);
      }
    };
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === getUserStorageKey(STORAGE_PREFIX, uid) && ev.newValue) {
        try {
          const parsed = sanitizeVisualState(JSON.parse(ev.newValue));
          setState(parsed);
          applyVisualThemeToDocument(parsed, true);
        } catch {
          // ignore invalid external payload
        }
      }
    };
    window.addEventListener(VISUAL_THEME_EVENT, onCustomEvent);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(VISUAL_THEME_EVENT, onCustomEvent);
      window.removeEventListener('storage', onStorage);
    };
  }, [uid]);

  return state;
}
