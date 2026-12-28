import type { Locale } from '@dohhh/engine';
import { Button } from '@heroui/react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { useApp } from '../lib/store.js';

const LOCALES = ['nl', 'en'] as const satisfies readonly Locale[];

/**
 * Two flags, the language in use lit up. Works in the middle of a game: it only
 * changes what this phone shows, questions included, and nobody else's phone.
 */
export function LanguageFlags(): ReactNode {
  const { t } = useTranslation('common');
  const current = useApp((s) => s.locale);
  const setLocale = useApp((s) => s.setLocale);
  return (
    <div className="-m-1 flex shrink-0" role="group" aria-label={t('language.label')}>
      {LOCALES.map((locale) => (
        <button
          key={locale}
          type="button"
          lang={locale}
          aria-label={t(`language.${locale}`)}
          aria-pressed={current === locale}
          title={t(`language.${locale}`)}
          onClick={() => setLocale(locale)}
          className={`no-select p-2 transition ${current === locale ? '' : 'opacity-40 hover:opacity-80'}`}
        >
          <span
            className={`block overflow-hidden rounded-[3px] ring-2 ${
              current === locale ? 'ring-accent' : 'ring-transparent'
            }`}
          >
            <Flag locale={locale} />
          </span>
        </button>
      ))}
    </div>
  );
}

/** Drawn rather than an emoji: Windows shows flag emoji as two letters. */
export function Flag({ locale }: { locale: Locale }): ReactNode {
  return (
    <svg viewBox="0 0 60 40" width="24" height="16" aria-hidden className="block">
      {locale === 'nl' ? (
        <>
          <rect width="60" height="40" fill="#fff" />
          <rect width="60" height="13.33" fill="#AE1C28" />
          <rect y="26.67" width="60" height="13.33" fill="#21468B" />
        </>
      ) : (
        <>
          <rect width="60" height="40" fill="#012169" />
          <path d="M0 0 60 40M60 0 0 40" stroke="#fff" strokeWidth="8" />
          <path d="M0 0 60 40M60 0 0 40" stroke="#C8102E" strokeWidth="3" />
          <path d="M30 0V40M0 20H60" stroke="#fff" strokeWidth="13" />
          <path d="M30 0V40M0 20H60" stroke="#C8102E" strokeWidth="8" />
        </>
      )}
    </svg>
  );
}

/** The same choice with the names spelled out, for the screens a player starts on. */
export function LanguageButtons(): ReactNode {
  const { t } = useTranslation('common');
  const current = useApp((s) => s.locale);
  const setLocale = useApp((s) => s.setLocale);
  return (
    <div className="flex justify-center gap-2" role="group" aria-label={t('language.label')}>
      {LOCALES.map((locale) => (
        <Button
          key={locale}
          variant={current === locale ? 'primary' : 'ghost'}
          size="sm"
          aria-pressed={current === locale}
          onPress={() => setLocale(locale)}
        >
          <Flag locale={locale} />
          {t(`language.${locale}`)}
        </Button>
      ))}
    </div>
  );
}
