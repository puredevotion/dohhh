import {
  CATEGORY_IDS,
  categoryName,
  type Locale,
  type Question,
  type QuizQuestion,
} from '@dohhh/engine';
import { useMemo } from 'react';

import { localeForHash, usePack } from './packs.js';
import { useApp } from './store.js';

/** Where a pub quiz takes its questions from: a built-in pack or somebody's own set. */
export interface QuizSource {
  readonly categories: readonly { readonly id: string; readonly name: string }[];
  readonly questions: readonly Question[];
}

/**
 * The quiz's current question set, or undefined while it is still on its way.
 * The built-in questions come in this player's language, somebody's own set only
 * in the language it was written in.
 */
export function useQuizSource(hash: string): QuizSource | undefined {
  const builtIn = localeForHash(hash) !== undefined;
  const locale = useApp((s) => s.locale);
  const custom = useApp((s) => (s.snapshot === null ? undefined : s.session?.getSet(hash)));
  const pack = usePack(builtIn ? locale : undefined);

  return useMemo(() => {
    if (!builtIn) return custom;
    if (pack === undefined) return undefined;
    return {
      categories: pack.categories.map(({ id }) => ({ id, name: categoryName(id, locale) })),
      questions: pack.questions,
    };
  }, [builtIn, locale, custom, pack]);
}

/** The event carries the category name in the quiz master's language; show it in this player's. */
export function quizCategoryName(question: QuizQuestion, locale: Locale): string {
  if (localeForHash(question.setHash) === undefined) return question.category;
  const id = CATEGORY_IDS.find((c) => question.questionId.startsWith(`${c}-${question.difficulty}-`));
  return id === undefined ? question.category : categoryName(id, locale);
}
