import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useLanguage } from '../i18n/LanguageContext';
import { themeToggleText } from '../i18n/text/ThemeToggle';

/**
 * Both icons are rendered and Tailwind `dark:` classes pick one, so the prerendered markup is the
 * same for every visitor and hydration never depends on the stored theme.
 */
export const ThemeToggle: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { toggleTheme } = useTheme();
  const { locale } = useLanguage();
  const label = themeToggleText(locale).toggleTheme;

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
      className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-100/80 text-zinc-700 transition-colors hover:bg-zinc-200/80 hover:text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900/80 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white cursor-pointer ${className}`}
    >
      <Sun aria-hidden="true" className="hidden h-4 w-4 text-amber-400 dark:block" />
      <Moon aria-hidden="true" className="block h-4 w-4 text-zinc-700 dark:hidden" />
    </button>
  );
};
