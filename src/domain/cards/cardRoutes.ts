import type { FinanceFilters } from '../finance/FinanceConsolidationService';

export type CardIndicatorSlug =
  | 'fatura-atual'
  | 'proxima-fatura'
  | 'compras-a-vista'
  | 'compras-parceladas';

export const CARD_INDICATOR_ROUTES: Record<CardIndicatorSlug, string> = {
  'fatura-atual': '/cartoes/fatura-atual',
  'proxima-fatura': '/cartoes/proxima-fatura',
  'compras-a-vista': '/cartoes/compras-a-vista',
  'compras-parceladas': '/cartoes/compras-parceladas',
};

export const CARD_INDICATOR_TITLES: Record<CardIndicatorSlug, string> = {
  'fatura-atual': 'FATURA ATUAL — DETALHAMENTO',
  'proxima-fatura': 'PREVISÃO DA PRÓXIMA FATURA',
  'compras-a-vista': 'COMPRAS À VISTA — DETALHAMENTO',
  'compras-parceladas': 'COMPRAS PARCELADAS — DETALHAMENTO',
};

export interface CardUrlRouteState {
  tab: 'cards';
  indicator?: CardIndicatorSlug;
  view?: 'portfolio' | 'analytics';
  cardId?: string;
  cycleYm?: string;
  filters?: FinanceFilters;
}

const SLUG_BY_PATH: Record<string, CardIndicatorSlug> = {
  '/cartoes/fatura-atual': 'fatura-atual',
  '/cartoes/proxima-fatura': 'proxima-fatura',
  '/cartoes/compras-a-vista': 'compras-a-vista',
  '/cartoes/compras-parceladas': 'compras-parceladas',
};

function normalizePath(pathname: string): string {
  const trimmed = (pathname || '/').replace(/\/+$/, '');
  return trimmed || '/';
}

export function isCardIndicatorSlug(val: string | null | undefined): val is CardIndicatorSlug {
  return Boolean(val && val in CARD_INDICATOR_ROUTES);
}

export function parseCardRouteFromLocation(
  pathname: string,
  search = ''
): CardUrlRouteState | null {
  const cleanPath = normalizePath(pathname);
  const indicator = SLUG_BY_PATH[cleanPath];
  const isCardsRoot = cleanPath === '/cartoes';

  if (!indicator && !isCardsRoot) {
    return null;
  }

  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const cardId = params.get('cardId')?.trim() || undefined;
  const cycleYm = params.get('cycle')?.trim() || undefined;
  const viewParam = params.get('view')?.trim();
  const view =
    viewParam === 'analytics'
      ? 'analytics'
      : viewParam === 'portfolio'
        ? 'portfolio'
        : undefined;

  const filters: FinanceFilters = {};
  const startDate = params.get('startDate')?.trim();
  const endDate = params.get('endDate')?.trim();
  const category = params.get('category')?.trim();
  const searchTerm = params.get('search')?.trim();
  const installmentOnly = params.get('installmentOnly') === '1';

  if (startDate) filters.startDate = startDate;
  if (endDate) filters.endDate = endDate;
  if (category) filters.category = category;
  if (searchTerm) filters.search = searchTerm;
  if (installmentOnly) filters.installmentOnly = true;

  return {
    tab: 'cards',
    ...(indicator ? { indicator } : {}),
    ...(view ? { view } : {}),
    ...(cardId ? { cardId } : {}),
    ...(cycleYm && /^\d{4}-\d{2}$/.test(cycleYm) ? { cycleYm } : {}),
    ...(Object.keys(filters).length > 0 ? { filters } : {}),
  };
}

export function buildCardRouteUrl(params: {
  indicator?: CardIndicatorSlug | null;
  cardId?: string | null;
  view?: 'portfolio' | 'analytics';
  cycleYm?: string | null;
  filters?: FinanceFilters;
}): string {
  const path = params.indicator ? CARD_INDICATOR_ROUTES[params.indicator] : '/cartoes';
  const search = new URLSearchParams();

  if (params.cardId) {
    search.set('cardId', params.cardId);
  }
  if (!params.indicator && params.view) {
    search.set('view', params.view);
  }
  if (params.cycleYm && /^\d{4}-\d{2}$/.test(params.cycleYm)) {
    search.set('cycle', params.cycleYm);
  }
  if (params.filters?.startDate) {
    search.set('startDate', params.filters.startDate);
  }
  if (params.filters?.endDate) {
    search.set('endDate', params.filters.endDate);
  }
  if (params.filters?.category) {
    search.set('category', params.filters.category);
  }
  if (params.filters?.search) {
    search.set('search', params.filters.search);
  }
  if (params.filters?.installmentOnly) {
    search.set('installmentOnly', '1');
  }

  const qs = search.toString();
  return qs ? `${path}?${qs}` : path;
}

export const ACTIVE_CARD_STORAGE_KEY = 'savio_financas_active_card_id';

export function persistActiveCardId(cardId: string | null): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (cardId) {
      window.localStorage.setItem(ACTIVE_CARD_STORAGE_KEY, cardId);
    } else {
      window.localStorage.removeItem(ACTIVE_CARD_STORAGE_KEY);
    }
  } catch {
    // Ignore storage restriction
  }
}

export function loadPersistedActiveCardId(): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(ACTIVE_CARD_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}
