import { useCallback, useState } from 'react';

const STORAGE_PREFIX = 'sf_collapse_v1:';

function readInitialCollapsed(
  storageKey: string,
  defaultCollapsedOnMobile: boolean,
  defaultCollapsed: boolean
): boolean {
  if (typeof window === 'undefined') {
    return defaultCollapsed;
  }

  try {
    const saved = window.localStorage?.getItem(`${STORAGE_PREFIX}${storageKey}`);
    if (saved === '1') return true;
    if (saved === '0') return false;
  } catch {
    // Storage unavailable (private mode / restricted sandbox)
  }

  if (defaultCollapsed) return true;

  if (defaultCollapsedOnMobile) {
    try {
      if (typeof window.matchMedia === 'function') {
        return window.matchMedia('(max-width: 767px)').matches;
      }
      if (typeof window.innerWidth === 'number' && window.innerWidth > 0) {
        return window.innerWidth < 768;
      }
    } catch {
      return false;
    }
  }

  return false;
}

export function usePersistedCollapse(
  storageKey: string,
  options?: {
    defaultCollapsedOnMobile?: boolean;
    defaultCollapsed?: boolean;
  }
): {
  isCollapsed: boolean;
  isExpanded: boolean;
  toggle: () => void;
  setCollapsed: (next: boolean) => void;
} {
  const defaultCollapsedOnMobile = options?.defaultCollapsedOnMobile ?? false;
  const defaultCollapsed = options?.defaultCollapsed ?? false;

  const [isCollapsed, setIsCollapsedState] = useState<boolean>(() =>
    readInitialCollapsed(storageKey, defaultCollapsedOnMobile, defaultCollapsed)
  );

  const setCollapsed = useCallback(
    (next: boolean) => {
      setIsCollapsedState(next);
      if (typeof window !== 'undefined') {
        try {
          window.localStorage?.setItem(`${STORAGE_PREFIX}${storageKey}`, next ? '1' : '0');
        } catch {
          // Ignore storage quota errors
        }
      }
    },
    [storageKey]
  );

  const toggle = useCallback(() => {
    setIsCollapsedState((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        try {
          window.localStorage?.setItem(`${STORAGE_PREFIX}${storageKey}`, next ? '1' : '0');
        } catch {
          // Ignore storage quota errors
        }
      }
      return next;
    });
  }, [storageKey]);

  return {
    isCollapsed,
    isExpanded: !isCollapsed,
    toggle,
    setCollapsed,
  };
}
