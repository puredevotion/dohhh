import { PACK_HASHES, type ContentPack, type Locale } from '@dohhh/engine';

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
