import { canonicalJson, sha256Hex } from './canonical.js';
import { randomHex } from './ids.js';
import { DIFFICULTY_ORDER } from './rules.js';
import type { Question } from './types.js';

/**
 * A set of questions somebody wrote. Unlike the built-in packs it may hold
 * unfinished questions, which are kept but never asked.
 */
export interface QuestionSet {
  /** Format version, so typed answers or media can be added later. */
  readonly v: 1;
  readonly id: string;
  readonly name: string;
  readonly categories: readonly SetCategory[];
  readonly questions: readonly Question[];
}

export interface SetCategory {
  readonly id: string;
  readonly name: string;
}

export const SET_LIMITS = {
  name: 60,
  categories: 60,
  questions: 500,
  prompt: 500,
  option: 200,
  explanation: 1_000,
} as const;

const newId = (prefix: string): string => `${prefix}_${randomHex(8)}`;

export const newCategory = (name: string): SetCategory => ({ id: newId('cat'), name });

export function newQuestionSet(name: string, categoryName: string): QuestionSet {
  return { v: 1, id: newId('set'), name, categories: [newCategory(categoryName)], questions: [] };
}

/** The same content under a new identity, so the two no longer replace each other. */
export const copyOfSet = (set: QuestionSet, name: string): QuestionSet => ({
  ...set,
  id: newId('set'),
  name: name.slice(0, SET_LIMITS.name),
});

export const newQuestion = (category: string): Question => ({
  id: newId('q'),
  category,
  difficulty: 'bscba',
  prompt: '',
  options: ['', '', '', ''],
  answer: 0,
  explanation: '',
});

/** Finished enough to ask: a question and four different options. */
export function isPlayable(question: Question): boolean {
  const options = question.options.map((option) => option.trim().toLowerCase());
  return (
    question.prompt.trim() !== '' && options.every((option) => option !== '') && new Set(options).size === 4
  );
}

/**
 * Covers everything in the set, unlike `packHash`, which leaves out explanations
 * and category names. This is what a phone checks a received set against.
 */
export const setHash = (set: QuestionSet): string => sha256Hex(canonicalJson(set));

/**
 * The one way in for a set from a file or another phone. Rebuilds it from the
 * fields it knows, or returns null when anything has the wrong type or size.
 */
export function parseQuestionSet(input: unknown): QuestionSet | null {
  const set = record(input);
  if (set === null || set.v !== 1 || !isId(set.id) || !isText(set.name, SET_LIMITS.name)) return null;
  if (!Array.isArray(set.categories) || !Array.isArray(set.questions)) return null;
  if (set.categories.length < 1 || set.categories.length > SET_LIMITS.categories) return null;
  if (set.questions.length > SET_LIMITS.questions) return null;

  const categories: SetCategory[] = [];
  for (const entry of set.categories as unknown[]) {
    const category = record(entry);
    if (category === null || !isId(category.id) || !isText(category.name, SET_LIMITS.name)) return null;
    categories.push({ id: category.id, name: category.name });
  }
  const categoryIds = new Set(categories.map((category) => category.id));
  if (categoryIds.size !== categories.length) return null;

  const questions: Question[] = [];
  for (const entry of set.questions as unknown[]) {
    const q = record(entry);
    if (
      q === null ||
      !isId(q.id) ||
      typeof q.category !== 'string' ||
      !categoryIds.has(q.category) ||
      !(DIFFICULTY_ORDER as readonly unknown[]).includes(q.difficulty) ||
      !isText(q.prompt, SET_LIMITS.prompt) ||
      !isText(q.explanation, SET_LIMITS.explanation) ||
      !Array.isArray(q.options) ||
      q.options.length !== 4 ||
      !q.options.every((option) => isText(option, SET_LIMITS.option)) ||
      ![0, 1, 2, 3].includes(q.answer as number)
    ) {
      return null;
    }
    questions.push({
      id: q.id,
      category: q.category,
      difficulty: q.difficulty as Question['difficulty'],
      prompt: q.prompt,
      options: [...q.options] as unknown as Question['options'],
      answer: q.answer as Question['answer'],
      explanation: q.explanation,
    });
  }
  if (new Set(questions.map((q) => q.id)).size !== questions.length) return null;
  return { v: 1, id: set.id, name: set.name, categories, questions };
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

const isId = (value: unknown): value is string => typeof value === 'string' && /^[a-z]+_[0-9a-f]{16}$/.test(value);

const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max;
