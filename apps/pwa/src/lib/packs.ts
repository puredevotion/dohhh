import { PACK_HASHES, type ContentPack, type Locale } from '@dohhh/engine';
import { useEffect, useState } from 'react';

const LOADERS: Readonly<Record<Locale, () => Promise<ContentPack>>> = {
  en: async () => (await import('@dohhh/engine/content/en')).SEED_PACK,
  nl: async () => (await import('@dohhh/engine/content/nl')).SEED_PACK_NL,
};

export const loadPack = (locale: Locale): Promise<ContentPack> => LOADERS[locale]();

/** The language a game is played in, from its pack hash or the prefix a ticket carries. */
export function localeForHash(hash: string): Locale | undefined {
  if (hash === '') return undefined;
  return (Object.keys(PACK_HASHES) as Locale[]).find((locale) => PACK_HASHES[locale].startsWith(hash));
}

/**
 * A built-in pack in the language this player reads, or undefined until it has loaded.
 *
 * Display only. The game itself keeps the pack it was created with, and both
 * packs hold the same questions with the options in the same order (a test holds
 * them to that), so players in one game can each read their own language.
 * While a switch is loading, the previous language stays up.
 */
export function usePack(locale: Locale | undefined): ContentPack | undefined {
  const [pack, setPack] = useState<ContentPack>();
  useEffect(() => {
    if (locale === undefined) return;
    let live = true;
    loadPack(locale).then(
      (loaded) => live && setPack(loaded),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [locale]);
  return pack;
}
