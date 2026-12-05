import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyVisualThemeToElement,
  buildCssVariablesMap,
  clearUserVisualCustomizationCache,
  createDefaultVisualState,
  evaluateThemeAccessibility,
  getContrastRatio,
  inferPolarityFromBackground,
  isValidHexColor,
  normalizeHexColor,
  pickAccessibleTextColor,
  PREDEFINED_VISUAL_THEMES,
  readUserVisualCustomization,
  readVisualRestorePoint,
  sanitizeVisualState,
  saveUserVisualCustomization,
  saveVisualRestorePoint,
  serializeVisualStateForCloud,
  type UserVisualCustomizationState,
} from '../visualTheme';
import { VisualCustomizationPanel } from '../../components/VisualCustomizationPanel';
import { DesignCustomizerDrawer } from '../../components/DesignCustomizerDrawer';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, 'window', {
    value: {
      localStorage: mockStorage,
      dispatchEvent: () => true,
      CustomEvent: class CustomEventPolyfill {
        detail: unknown;
        type: string;
        constructor(type: string, init?: { detail?: unknown }) {
          this.type = type;
          this.detail = init?.detail;
        }
      },
    },
    writable: true,
    configurable: true,
  });
}

describe('Sistema de Personalização Visual — Sávio Finanças IA 5', () => {
  beforeEach(() => {
    installMemoryLocalStorage();
  });

  it('define todos os 8 temas predefinidos (incluindo Dark Finance Blue, Dark Black e Dark Blue) com HEX válidos e contraste WCAG AA', () => {
    const expectedNames = [
      'Verde FinTech',
      'Azul Executivo',
      'Roxo Premium',
      'Ocean Blue',
      'Grafite',
      'Dark Finance Blue',
      'Dark Black',
      'Dark Blue',
    ];

    expect(PREDEFINED_VISUAL_THEMES.map((t) => t.name)).toEqual(expectedNames);

    const dfb = PREDEFINED_VISUAL_THEMES.find((t) => t.id === 'dark-finance-blue')!;
    expect(dfb.colors.background).toBe('#080D35');
    expect(dfb.colors.cardBackground).toBe('#111B50');
    expect(dfb.colors.border).toBe('#303D78');
    expect(dfb.colors.textPrimary).toBe('#FFFFFF');
    expect(dfb.colors.textSecondary).toBe('#B8C4E3');
    expect(dfb.colors.positive).toBe('#10B981');
    expect(dfb.colors.negative).toBe('#F87171');
    expect(dfb.colors.accent).toBe('#FBBF24');
    expect(dfb.colors.icon).toBe('#60A5FA');

    for (const preset of PREDEFINED_VISUAL_THEMES) {
      for (const hex of Object.values(preset.colors)) {
        expect(isValidHexColor(hex), `HEX inválido em ${preset.name}: ${hex}`).toBe(true);
      }
      expect(isValidHexColor(preset.components.borderColor)).toBe(true);

      const audit = evaluateThemeAccessibility(preset.colors);
      const textOnBg = audit.find((a) => a.id === 'text-on-bg');
      const textOnCard = audit.find((a) => a.id === 'text-on-card');
      const mutedOnCard = audit.find((a) => a.id === 'muted-on-card');
      const btnContrast = audit.find((a) => a.id === 'btn-contrast');

      expect(textOnBg?.passesAA, `text-on-bg falhou em ${preset.name}`).toBe(true);
      expect(textOnCard?.passesAA, `text-on-card falhou em ${preset.name}`).toBe(true);
      expect(mutedOnCard?.passesAA, `muted-on-card falhou em ${preset.name}`).toBe(true);
      expect(btnContrast?.passesAA, `btn-contrast falhou em ${preset.name}`).toBe(true);
    }
  });

  it('normaliza cores HEX e calcula contraste e polaridade corretamente', () => {
    expect(normalizeHexColor('#abc')).toBe('#AABBCC');
    expect(normalizeHexColor('059669')).toBe('#059669');
    expect(normalizeHexColor('invalido', '#112233')).toBe('#112233');
    expect(getContrastRatio('#000000', '#FFFFFF')).toBe(21);
    expect(pickAccessibleTextColor('#061E3E')).toBe('#FFFFFF');
    expect(pickAccessibleTextColor('#F8FAFC')).toBe('#0F172A');
    expect(inferPolarityFromBackground('#080D35')).toBe('dark');
    expect(inferPolarityFromBackground('#F8FAFC')).toBe('light');
  });

  it('isola preferências visuais e pontos de restauração estritamente por usuário (uid) e migra legado dark-finance', () => {
    const userAState: UserVisualCustomizationState = {
      ...createDefaultVisualState('dark'),
      activeThemeId: 'dark-finance-blue',
      updatedAt: '2026-12-03T10:00:00.000Z',
    };
    const userBState: UserVisualCustomizationState = {
      ...createDefaultVisualState('light'),
      activeThemeId: 'roxo-premium',
      colors: { ...PREDEFINED_VISUAL_THEMES[2].colors },
      components: { ...PREDEFINED_VISUAL_THEMES[2].components },
      updatedAt: '2026-12-03T10:05:00.000Z',
    };

    saveUserVisualCustomization(userAState, 'uid-user-a');
    saveVisualRestorePoint(userAState, 'uid-user-a');
    saveUserVisualCustomization(userBState, 'uid-user-b');

    const loadedA = readUserVisualCustomization('uid-user-a');
    const loadedB = readUserVisualCustomization('uid-user-b');
    const loadedGuest = readUserVisualCustomization(null, 'light');

    expect(loadedA.activeThemeId).toBe('dark-finance-blue');
    expect(loadedA.mode).toBe('dark');
    expect(loadedB.activeThemeId).toBe('roxo-premium');
    expect(loadedB.mode).toBe('light');
    expect(loadedGuest.activeThemeId).toBe('verde-fintech');

    expect(readVisualRestorePoint('uid-user-a')?.activeThemeId).toBe('dark-finance-blue');
    expect(readVisualRestorePoint('uid-user-b')).toBeNull();

    // Legacy 'dark-finance' automatically transitions to official Dark Finance Blue
    const legacyMigrated = sanitizeVisualState({
      activeThemeId: 'dark-finance',
      mode: 'dark',
    });
    expect(legacyMigrated.activeThemeId).toBe('dark-finance-blue');
    expect(legacyMigrated.colors.background).toBe('#080D35');
    expect(legacyMigrated.colors.cardBackground).toBe('#111B50');

    clearUserVisualCustomizationCache('uid-user-a');
    expect(readUserVisualCustomization('uid-user-a').activeThemeId).toBe('verde-fintech');
    expect(readUserVisualCustomization('uid-user-b').activeThemeId).toBe('roxo-premium');
  });

  it('gera todas as CSS variables centralizadas, tokens oficiais Dark Finance Blue e serializa payload para Firestore', () => {
    const ocean = PREDEFINED_VISUAL_THEMES.find((t) => t.id === 'ocean-blue')!;
    const state: UserVisualCustomizationState = {
      activeThemeId: ocean.id,
      mode: ocean.mode,
      colors: { ...ocean.colors },
      components: {
        ...ocean.components,
        borderWidth: 2,
        cardRadius: 20,
        shadowIntensity: 'strong',
        innerPadding: 24,
        componentGap: 28,
        buttonHeight: 'comfortable',
        buttonShape: 'pill',
        typographySize: 16,
      },
      customThemes: [
        {
          ...ocean,
          id: 'custom-1',
          name: 'Oceano Custom',
          isBuiltIn: false,
          updatedAt: '2026-12-03T12:00:00.000Z',
        },
      ],
      updatedAt: '2026-12-03T12:00:00.000Z',
    };

    const vars = buildCssVariablesMap(state);
    expect(vars['--sf-primary']).toBe(ocean.colors.primary);
    expect(vars['--sf-button-bg']).toBe(ocean.colors.button);
    expect(vars['--sf-icon']).toBe(ocean.colors.icon);
    expect(vars['--sf-positive']).toBe(ocean.colors.positive);
    expect(vars['--sf-negative']).toBe(ocean.colors.negative);
    expect(vars['--sf-border-width']).toBe('2px');
    expect(vars['--sf-card-radius']).toBe('20px');
    expect(vars['--sf-card-pad']).toBe('24px');
    expect(vars['--sf-gap']).toBe('28px');
    expect(vars['--sf-btn-height']).toBe('48px');
    expect(vars['--sf-btn-radius']).toBe('9999px');
    expect(vars['--sf-font-size']).toBe('16px');

    const attrs = new Map<string, string>();
    const classes = new Set<string>(['dark']);
    const styleProps = new Map<string, string>();
    const fakeEl = {
      style: {
        setProperty: (k: string, v: string) => styleProps.set(k, v),
      },
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      classList: {
        add: (c: string) => classes.add(c),
        remove: (c: string) => classes.delete(c),
      },
    } as unknown as HTMLElement;

    applyVisualThemeToElement(fakeEl, state, { syncHtmlDarkClass: true });
    expect(attrs.get('data-sf-theme')).toBe('ocean-blue');
    expect(attrs.get('data-sf-mode')).toBe('light');
    expect(attrs.get('data-sf-btn-shape')).toBe('pill');
    expect(attrs.get('data-sf-theme-active')).toBe('true');
    expect(classes.has('dark')).toBe(false);
    expect(styleProps.get('--sf-primary')).toBe(ocean.colors.primary);

    const darkFinanceBlue = PREDEFINED_VISUAL_THEMES.find((t) => t.id === 'dark-finance-blue')!;
    const dfbVars = buildCssVariablesMap(darkFinanceBlue);
    expect(dfbVars['--background-primary']).toBe('#080D35');
    expect(dfbVars['--background-sidebar']).toBe('#050A29');
    expect(dfbVars['--background-header']).toBe('#0B1240');
    expect(dfbVars['--background-modal']).toBe('#111B50');
    expect(dfbVars['--background-card']).toBe('#111B50');
    expect(dfbVars['--background-elevated']).toBe('#17245F');
    expect(dfbVars['--background-input']).toBe('#0D1746');
    expect(dfbVars['--background-selected']).toBe('#1C2B69');
    expect(dfbVars['--border-default']).toBe('#303D78');
    expect(dfbVars['--border-highlight']).toBe('#46558F');
    expect(dfbVars['--text-primary']).toBe('#FFFFFF');
    expect(dfbVars['--text-secondary']).toBe('#B8C4E3');
    expect(dfbVars['--text-muted']).toBe('#8492B9');
    expect(dfbVars['--text-disabled']).toBe('#657397');
    expect(dfbVars['--color-success']).toBe('#10B981');
    expect(dfbVars['--color-danger']).toBe('#F87171');
    expect(dfbVars['--color-warning']).toBe('#FBBF24');
    expect(dfbVars['--color-info']).toBe('#60A5FA');
    expect(dfbVars['--color-purple']).toBe('#A78BFA');
    expect(dfbVars['--icon-primary']).toBe('#60A5FA');
    expect(dfbVars['--icon-secondary']).toBe('#B8C4E3');

    applyVisualThemeToElement(fakeEl, darkFinanceBlue, { syncHtmlDarkClass: true });
    expect(classes.has('dark')).toBe(true);
    expect(attrs.get('data-sf-mode')).toBe('dark');
    expect(attrs.get('data-sf-theme')).toBe('dark-finance-blue');

    const cloudPayload = serializeVisualStateForCloud(state);
    expect(cloudPayload.activeThemeId).toBe('ocean-blue');
    expect(Array.isArray(cloudPayload.customThemes)).toBe(true);
    expect((cloudPayload.customThemes as Array<Record<string, unknown>>)[0]).not.toHaveProperty(
      'isBuiltIn'
    );

    const sanitized = sanitizeVisualState({
      activeThemeId: 'teste',
      mode: 'dark',
      colors: { primary: '#123', button: 'invalido' },
      components: { borderWidth: 99, cardRadius: -5, typographySize: 30 },
    });
    expect(sanitized.colors.primary).toBe('#112233');
    expect(sanitized.components.borderWidth).toBe(4);
    expect(sanitized.components.cardRadius).toBe(0);
    expect(sanitized.components.typographySize).toBe(20);
  });

  it('renderiza VisualCustomizationPanel completo com todos os 8 temas, 12 seletores de cores, componentes, preview e botões de ação', () => {
    const html = renderToStaticMarkup(
      React.createElement(VisualCustomizationPanel, {
        variant: 'embedded',
        savedState: createDefaultVisualState('light'),
        userUid: 'uid-render-test',
        onPreviewTheme: () => {},
        onSaveTheme: async () => ({ ok: true }),
        onCancelPreview: () => {},
      })
    );

    for (const theme of PREDEFINED_VISUAL_THEMES) {
      expect(html).toContain(theme.name);
    }

    const expectedColorLabels = [
      'Cor principal',
      'Cor secundária',
      'Cor de destaque',
      'Fundo geral',
      'Cor dos cards',
      'Bordas',
      'Textos principais',
      'Textos secundários',
      'Botões',
      'Ícones',
      'Indicadores positivos',
      'Indicadores negativos',
    ];
    for (const label of expectedColorLabels) {
      expect(html).toContain(label);
    }

    const expectedComponentLabels = [
      'Raio das bordas',
      'Sombra dos cards',
      'Tamanho da tipografia',
      'Espessura e cor das bordas',
      'Espaçamento interno',
      'Espaçamento entre componentes',
      'Altura dos botões',
      'Formato dos botões',
    ];
    for (const label of expectedComponentLabels) {
      expect(html).toContain(label);
    }

    expect(html).toContain('Pré-visualização em Tempo Real');
    expect(html).toContain('Aplicar tema');
    expect(html).toContain('Salvar personalização');
    expect(html).toContain('Cancelar alterações');
    expect(html).toContain('Restaurar padrão');
    expect(html).toContain('Duplicar tema');
  });

  it('renderiza DesignCustomizerDrawer no modo painel flutuante com todos os controles e botões', () => {
    const html = renderToStaticMarkup(
      React.createElement(DesignCustomizerDrawer, {
        open: true,
        onClose: () => {},
        savedState: createDefaultVisualState('light'),
        userUid: 'uid-drawer-test',
        onPreviewTheme: () => {},
        onSaveTheme: async () => ({ ok: true }),
        onCancelPreview: () => {},
      })
    );

    expect(html).toContain('Personalização do Design');
    expect(html).toContain('Temas prontos');
    expect(html).toContain('Cores personalizadas');
    expect(html).toContain('Estilo dos componentes');
    expect(html).toContain('Aplicar tema');
    expect(html).toContain('Salvar personalização');
    expect(html).toContain('Cancelar alterações');
    expect(html).toContain('Restaurar padrão');
    expect(html).toContain('Duplicar tema');
  });
});
