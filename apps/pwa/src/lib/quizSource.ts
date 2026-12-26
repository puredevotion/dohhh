import { categoryName, type ContentPack, type Locale, type Question } from '@dohhh/engine';
import { useEffect, useMemo, useState } from 'react';

import { loadPack, localeForHash } from './packs.js';
import { useApp } from './store.js';

/** Where a pub quiz takes its questions from: a built-in pack or somebody's own set. */
export interface QuizSource {
  readonly categories: readonly { readonly id: string; readonly name: string }[];
  readonly questions: readonly Question[];
}

/** The quiz's current question set, or undefined while it is still on its way. */
export function useQuizSource(hash: string): QuizSource | undefined {
  const locale = localeForHash(hash);
  const custom = useApp((s) => (s.snapshot === null ? undefined : s.session?.getSet(hash)));
  const [pack, setPack] = useState<{ locale: Locale; pack: ContentPack } | null>(null);

  useEffect(() => {
    if (locale === undefined) return;
    let live = true;
    loadPack(locale).then(
      (loaded) => live && setPack({ locale, pack: loaded }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [locale]);

  return useMemo(() => {
    if (locale === undefined) return custom;
    if (pack?.locale !== locale) return undefined;
    return {
      categories: pack.pack.categories.map(({ id }) => ({ id, name: categoryName(id, locale) })),
      questions: pack.pack.questions,
    };
  }, [locale, custom, pack]);
}
