import { useCallback, useEffect, useState } from 'react';

/**
 * Grade das tabelas do sistema. Espelha o menu "Bordas" do Excel:
 * - inner:      Bordas Internas (todas as linhas internas; contorno vem do cartão) [padrão]
 * - all:        Todas as Bordas (internas + contorno da própria tabela)
 * - horizontal: Borda Horizontal Interna
 * - vertical:   Borda Vertical Interna
 * - outer:      Bordas Externas
 * - none:       Sem Borda
 */
export type TableGridMode = 'inner' | 'all' | 'horizontal' | 'vertical' | 'outer' | 'none';

export const TABLE_GRID_STORAGE_KEY = 'sf.tableGrid';
export const TABLE_GRID_DEFAULT: TableGridMode = 'inner';

export const TABLE_GRID_OPTIONS: ReadonlyArray<{ value: TableGridMode; label: string; hint: string }> = [
  { value: 'inner', label: 'Internas', hint: 'Todas as linhas internas (padrão)' },
  { value: 'all', label: 'Todas', hint: 'Linhas internas e contorno da tabela' },
  { value: 'horizontal', label: 'Horizontal', hint: 'Somente linhas entre as linhas' },
  { value: 'vertical', label: 'Vertical', hint: 'Somente linhas entre as colunas' },
  { value: 'outer', label: 'Externas', hint: 'Somente o contorno' },
  { value: 'none', label: 'Sem grade', hint: 'Sem linhas' },
];

const VALID = new Set<string>(TABLE_GRID_OPTIONS.map((o) => o.value));
const EVENT_NAME = 'sf:table-grid-change';

export function isTableGridMode(value: unknown): value is TableGridMode {
  return typeof value === 'string' && VALID.has(value);
}

export function readTableGrid(): TableGridMode {
  try {
    const raw = window.localStorage.getItem(TABLE_GRID_STORAGE_KEY);
    return isTableGridMode(raw) ? raw : TABLE_GRID_DEFAULT;
  } catch {
    return TABLE_GRID_DEFAULT;
  }
}

/** Aplica o modo no <html data-table-grid="..."> (o CSS .sf-table lê esse atributo). */
export function applyTableGrid(mode: TableGridMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-table-grid', mode);
}

export function saveTableGrid(mode: TableGridMode): void {
  try {
    window.localStorage.setItem(TABLE_GRID_STORAGE_KEY, mode);
  } catch {
    /* armazenamento indisponível: a escolha vale só nesta sessão */
  }
  applyTableGrid(mode);
  window.dispatchEvent(new CustomEvent<TableGridMode>(EVENT_NAME, { detail: mode }));
}

/** Chame uma vez na inicialização do app (ex.: no App.tsx) para aplicar a preferência salva. */
export function initTableGrid(): void {
  applyTableGrid(readTableGrid());
}

/** Hook: [modo atual, trocar modo]. Todos os seletores abertos ficam sincronizados. */
export function useTableGrid(): [TableGridMode, (mode: TableGridMode) => void] {
  const [mode, setMode] = useState<TableGridMode>(() => readTableGrid());

  useEffect(() => {
    const onChange = (ev: Event) => {
      const next = (ev as CustomEvent<TableGridMode>).detail;
      if (isTableGridMode(next)) setMode(next);
    };
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === TABLE_GRID_STORAGE_KEY && isTableGridMode(ev.newValue)) {
        setMode(ev.newValue);
        applyTableGrid(ev.newValue);
      }
    };
    window.addEventListener(EVENT_NAME, onChange);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(EVENT_NAME, onChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const update = useCallback((next: TableGridMode) => {
    setMode(next);
    saveTableGrid(next);
  }, []);

  return [mode, update];
}
