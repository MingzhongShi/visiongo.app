import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

export type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'visiongo_theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

function systemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'dark';
  return window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light';
}

function hasSavedTheme(): boolean {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved === 'light' || saved === 'dark';
  } catch {
    return false; // Storage unavailable (private browsing).
  }
}

/**
 * The theme public/theme-init.js applied to <html> before first paint. Server rendering has no
 * document and answers 'dark'. Markup that is hydrated must therefore never depend on `theme`:
 * theme-specific output uses Tailwind `dark:` classes (see ThemeToggle).
 */
function documentTheme(): ResolvedTheme {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

function applyToDocument(theme: ResolvedTheme): void {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  document.documentElement.style.colorScheme = theme;
}

interface ThemeContextValue {
  theme: ResolvedTheme;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({ theme: 'dark', toggleTheme: () => undefined });

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setTheme] = useState<ResolvedTheme>(documentTheme);

  // Without a saved choice the page follows the operating system, also while it is open.
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(DARK_QUERY);
    const onChange = () => {
      if (hasSavedTheme()) return;
      const next = media.matches ? 'dark' : 'light';
      setTheme(next);
      applyToDocument(next);
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  /**
   * Switches theme. Switching to the theme the system already uses forgets the saved choice,
   * so the page follows the system again.
   */
  const toggleTheme = useCallback(() => {
    const next: ResolvedTheme = documentTheme() === 'dark' ? 'light' : 'dark';
    setTheme(next);
    applyToDocument(next);
    try {
      if (next === systemTheme()) window.localStorage.removeItem(STORAGE_KEY);
      else window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage write errors.
    }
  }, []);

  return <ThemeContext.Provider value={{ theme, toggleTheme }}>{children}</ThemeContext.Provider>;
};

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
