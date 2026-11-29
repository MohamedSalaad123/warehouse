import { Moon, Sun } from 'lucide-react';
import React from 'react';
import type { ThemeMode } from '../hooks/useTheme';
import { t } from '../i18n/translations';
import type { LanguageCode } from '../types/wms';

export function ThemeToggle({
  theme,
  onToggle,
  lang,
  showLabel = false,
}: {
  theme: ThemeMode;
  onToggle: () => void;
  lang: LanguageCode;
  showLabel?: boolean;
}) {
  const isDark = theme === 'dark';
  const label = isDark ? t(lang, 'lightMode') : t(lang, 'darkMode');

  return (
    <button
      type="button"
      onClick={onToggle}
      title={label}
      aria-label={label}
      className={`inline-flex items-center justify-center gap-1.5 h-[30px] ${
        showLabel ? 'px-2.5' : 'px-2'
      } text-xs font-medium text-slate-600 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0`}
    >
      {isDark ? (
        <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
      ) : (
        <Moon className="w-3.5 h-3.5 text-slate-600 shrink-0" />
      )}
      {showLabel && <span>{label}</span>}
    </button>
  );
}
