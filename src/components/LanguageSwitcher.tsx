import React, { useState, useRef, useEffect, useId } from 'react';
import { Globe, Check, ChevronDown } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { SupportedLocale } from '../types/i18n';
import { languageSwitcherText } from '../i18n/text/LanguageSwitcher';

interface LanguageSwitcherProps {
  className?: string;
  variant?: 'compact' | 'full';
}

/** A menu button: arrow keys move between languages, Esc closes it and returns focus to the button. */
export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({
  className = '',
  variant = 'compact',
}) => {
  const { locale, setLocale, languages } = useLanguage();
  const text = languageSwitcherText(locale);
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? []);

  // Opening moves focus to the current language.
  useEffect(() => {
    if (!isOpen) return;
    const list = items();
    (list.find(item => item.getAttribute('aria-checked') === 'true') ?? list[0])?.focus();
  }, [isOpen]);

  const currentLang = languages.find((l) => l.code === locale) || languages[0];

  const close = (returnFocus: boolean) => {
    setIsOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  };

  const handleSelect = (code: SupportedLocale) => {
    setLocale(code);
    close(true);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape' && isOpen) { event.preventDefault(); close(true); return; }
    if (event.key === 'Tab' && isOpen) { setIsOpen(false); return; }
    if (!isOpen || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const list = items();
    const index = list.indexOf(document.activeElement as HTMLElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
    list[next]?.focus();
  };

  return (
    <div onKeyDown={onKeyDown} className={`relative inline-block text-left ${className}`} ref={containerRef}>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        aria-label={text.switchLanguage(currentLang.nativeName)}
        title={text.switchLanguage(currentLang.nativeName)}
        onClick={() => setIsOpen(!isOpen)}
        onKeyDown={event => { if (event.key === 'ArrowDown' && !isOpen) { event.preventDefault(); setIsOpen(true); } }}
        className="flex h-9 items-center gap-1.5 px-2.5 rounded-lg text-xs font-medium text-zinc-700 hover:text-zinc-950 bg-zinc-100/80 hover:bg-zinc-200/80 border border-zinc-200 dark:text-zinc-300 dark:hover:text-white dark:bg-zinc-900/80 dark:hover:bg-zinc-800 dark:border-zinc-800 transition-colors cursor-pointer"
      >
        <Globe className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        <span>{variant === 'compact' ? text.shortName : currentLang.nativeName}</span>
        <ChevronDown
          aria-hidden="true"
          className={`w-3 h-3 text-zinc-500 transition-transform ${isOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {isOpen && (
        <div ref={menuRef} id={menuId} role="menu" aria-label={text.language} className="absolute right-0 mt-1.5 w-36 rounded-xl bg-white border border-zinc-200 shadow-xl dark:bg-zinc-900 dark:border-zinc-800 dark:shadow-2xl p-1.5 z-50 backdrop-blur-xl">
          <div aria-hidden="true" className="text-[10px] uppercase tracking-wider text-zinc-500 px-2 py-1 mb-1 border-b border-zinc-200 dark:border-zinc-800/80">
            {text.language}
          </div>
          {languages.map((lang) => {
            const isSelected = lang.code === locale;
            return (
              <button
                key={lang.code}
                type="button"
                role="menuitemradio"
                aria-checked={isSelected}
                lang={lang.code === 'zh' ? 'zh-CN' : 'en'}
                tabIndex={-1}
                onClick={() => handleSelect(lang.code)}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors text-left cursor-pointer ${
                  isSelected
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-semibold'
                    : 'text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white'
                }`}
              >
                <span>{lang.nativeName}</span>
                {isSelected && <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
