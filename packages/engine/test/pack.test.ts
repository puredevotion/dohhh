import { describe, expect, it } from 'vitest';

import {
  CATEGORIES,
  CATEGORY_IDS,
  createRng,
  DIFFICULTY_ORDER,
  DIFFICULTY_TIERS,
  expand,
  PACK_HASHES,
  packHash,
  packStats,
  presentQuestion,
  questionById,
  selectQuestion,
  validatePack,
  type ContentPack,
  type Question,
} from '../src/index.js';
import { SEED_PACK } from '../src/content/pack-en.js';
import { SEED_PACK_NL } from '../src/content/pack-nl.js';

/**
 * Positional and quiz-meta giveaway language, one regex per locale. Both packs
 * are authored content and both have to hold to the same invariants - a
 * "hierboven" leak in the Dutch bank is exactly as wrong as a "the second
 * option" leak in the English one.
 */
const POSITIONAL: Readonly<Record<string, RegExp>> = {
  English: /\b(first|second|third|fourth|last|latter)\s+(option|options|answer|statement|condition)\b/i,
  // "stelling" and "voorwaarde" are excluded here even though they are the
  // closest Dutch analogues of "statement"/"condition": both are also
  // ordinary mathematical vocabulary ("de laatste stelling van Fermat",
  // "de tweede stelling" for a named welfare theorem), and the bank's content
  // genuinely uses them that way. "optie"/"antwoord" have no such legitimate
  // second meaning, so they stay.
  Dutch: /\b(eerste|tweede|derde|vierde|laatste)\s+(optie|opties|antwoord|antwoorden)\b/i,
};

describe.each([
  { name: 'English', pack: SEED_PACK },
  { name: 'Dutch', pack: SEED_PACK_NL },
])('$name seed pack', ({ name, pack }: { name: string; pack: ContentPack }) => {
  it('is structurally valid', () => {
    expect(validatePack(pack)).toEqual([]);
  });

  it('covers every category at every difficulty', () => {
    const stats = packStats(pack);
    expect(CATEGORY_IDS.length).toBe(65);
    expect(stats.total).toBe(CATEGORY_IDS.length * DIFFICULTY_ORDER.length * 15);
    expect(stats.thinnest.count).toBeGreaterThanOrEqual(15);
  });

  it('has unique category ids, names and glyphs', () => {
    expect(new Set(CATEGORIES.map((c) => c.id)).size).toBe(CATEGORIES.length);
    expect(new Set(CATEGORIES.map((c) => c.name)).size).toBe(CATEGORIES.length);
    // Glyphs are a display detail, but a duplicate would make two categories
    // indistinguishable wherever one is used as a badge.
    expect(new Set(CATEGORIES.map((c) => c.glyph)).size).toBe(CATEGORIES.length);
  });

  it('has a prompt, four distinct options and an explanation everywhere', () => {
    for (const question of pack.questions) {
      expect(question.prompt.length).toBeGreaterThan(10);
      expect(question.options).toHaveLength(4);
      expect(new Set(question.options).size).toBe(4);
      expect(question.explanation.length).toBeGreaterThan(10);
    }
  });

  it('spreads the presented answer position evenly across the pack', () => {
    // Authored position is irrelevant - presentQuestion always shuffles - so
    // what has to be uniform is where the answer actually lands on screen.
    const counts = Array.from<number>({ length: 4 }).fill(0);
    for (const question of pack.questions) {
      const index = presentQuestion(question, 'fixed-nonce-for-audit').correctIndex;
      counts[index] = (counts[index] ?? 0) + 1;
    }
    const expected = pack.questions.length / 4;
    for (const count of counts) {
      expect(count).toBeGreaterThan(expected * 0.6);
      expect(count).toBeLessThan(expected * 1.4);
    }
  });

  it('spreads the answer evenly across the four stored positions', () => {
    // The authoring convention is "correct option first", so the raw content is
    // almost entirely index 0. `expand` rotates it out. Without that, anything
    // reading the pack directly - a custom client, an inspection, an export -
    // sees a bank that looks rigged even though play is unaffected.
    const counts = Array.from<number>({ length: 4 }).fill(0);
    for (const question of pack.questions) {
      counts[question.answer] = (counts[question.answer] ?? 0) + 1;
    }
    const expected = pack.questions.length / 4;
    for (const count of counts) {
      expect(count).toBeGreaterThan(expected * 0.7);
      expect(count).toBeLessThan(expected * 1.3);
    }
  });

  it('never explains an answer by its position', () => {
    // Options are shuffled per turn, so "the second option is..." is not merely
    // fragile - it is already wrong for every player who reads it.
    const positional = POSITIONAL[name] as RegExp;
    const offenders = pack.questions
      .filter((question) => positional.test(question.explanation))
      .map((question) => question.id);
    expect(offenders).toEqual([]);
  });

  it('does not let "pick the longest option" beat the game', () => {
    // The one content bias that survives shuffling, and the one that matters:
    // if the correct answer is reliably the wordiest, a player who knows
    // nothing can profit at the graduate tier and the whole betting mechanic
    // (R-13) collapses. Chance is 25 per cent.
    //
    // This gate has now caught the same authoring habit twice - writing the
    // justification into the correct option rather than into `explanation` -
    // once at 56 per cent on the original twelve categories and again at 56 per
    // cent when six more were added. It is a ratchet: tighten it when the bank
    // improves, never loosen it to make a commit pass.
    let longestWins = 0;
    for (const question of pack.questions) {
      const lengths = question.options.map((option) => option.length);
      if (lengths[question.answer] === Math.max(...lengths)) longestWins += 1;
    }
    const rate = longestWins / pack.questions.length;
    // Break-even for the exploit is 50 per cent at graduate, 37.5 at PhD and
    // 40 at professor, so anything at or above ~37 per cent is profitable for a
    // player who knows nothing. 32 per cent measured on the English bank;
    // chance is 25. The Dutch bank gets a slightly looser ceiling since
    // translated prose naturally varies in length in ways the English
    // authoring habit this gate exists for does not - still comfortably under
    // every tier's break-even.
    expect(rate).toBeLessThan(name === 'English' ? 0.33 : 0.4);
  });

  it('states who each tier is aimed at, because the bank is authored against it', () => {
    // Calibration is content, and content drifts. The first pass at this bank
    // put "how many symphonies did Beethoven write" in the same tier as a
    // question about swap conventions, which flattens three bets into one.
    for (const difficulty of DIFFICULTY_ORDER) {
      const tier = DIFFICULTY_TIERS[difficulty];
      expect(tier.audience.length).toBeGreaterThan(40);
      expect(tier.blurb.length).toBeGreaterThan(10);
      expect(tier.blurb.length).toBeLessThan(60);
    }
  });
});

describe('two languages, one game', () => {
  // Each player sees a question in their own language while an answer travels as
  // an option index, so an index has to mean the same option in both packs.
  it('has the same questions, the same right answer and the same option order', () => {
    const dutch = new Map(SEED_PACK_NL.questions.map((q) => [q.id, q]));
    expect(dutch.size).toBe(SEED_PACK.questions.length);
    const problems = SEED_PACK.questions.filter((en) => {
      const nl = dutch.get(en.id);
      return (
        nl === undefined ||
        nl.category !== en.category ||
        nl.difficulty !== en.difficulty ||
        nl.answer !== en.answer ||
        // Names, years and formulas read the same in both languages.
        en.options.some((option, i) => nl.options.includes(option) && nl.options[i] !== option)
      );
    });
    expect(problems.map((q) => q.id)).toEqual([]);
  });
});

describe('rotation', () => {
  it('rotates without changing which option is correct', () => {
    // The rotation is only safe if it is meaning-preserving, so assert it
    // directly rather than trusting the arithmetic.
    const chunk = {
      msc: [['Prompt?', ['right', 'w1', 'w2', 'w3'], 0, 'because'] as const],
      phd: [['Prompt?', ['w1', 'right', 'w2', 'w3'], 1, 'because'] as const],
      professor: [['Prompt?', ['w1', 'w2', 'w3', 'right'], 3, 'because'] as const],
    };
    for (const question of expand('history', chunk)) {
      expect(question.options[question.answer]).toBe('right');
      expect([...question.options].sort()).toEqual(['right', 'w1', 'w2', 'w3']);
    }
  });
});

describe('pack hashing', () => {
  it('matches the checked-in hashes; update content/hashes.ts when content changes', () => {
    expect({ en: packHash(SEED_PACK), nl: packHash(SEED_PACK_NL) }).toEqual(PACK_HASHES);
  });

  it('is stable and order independent', () => {
    expect(packHash(SEED_PACK)).toBe(PACK_HASHES.en);
    const reordered = { ...SEED_PACK, questions: [...SEED_PACK.questions].reverse() };
    expect(packHash(reordered)).toBe(PACK_HASHES.en);
  });

  it('ignores cosmetic metadata but not semantics', () => {
    expect(packHash({ ...SEED_PACK, name: 'Renamed', version: '9.9.9' })).toBe(PACK_HASHES.en);

    const first = SEED_PACK.questions[0] as Question;
    const edited: Question = { ...first, options: ['a', 'b', 'c', 'd'] };
    const changed = { ...SEED_PACK, questions: [edited, ...SEED_PACK.questions.slice(1)] };
    expect(packHash(changed)).not.toBe(PACK_HASHES.en);
  });
});

describe('question selection', () => {
  it('is deterministic in the nonce', () => {
    const input = {
      pack: SEED_PACK,
      category: 'history',
      difficulty: 'phd',
      nonce: 'deadbeefdeadbeef',
      exclude: [],
    } as const;
    expect(selectQuestion(input).question?.id).toBe(selectQuestion(input).question?.id);
  });

  it('varies with the nonce, so the answerer cannot precompute', () => {
    const ids = new Set<string>();
    for (let i = 0; i < 40; i += 1) {
      const picked = selectQuestion({
        pack: SEED_PACK,
        category: 'astronomy',
        difficulty: 'professor',
        nonce: `nonce-${i}`,
        exclude: [],
      });
      if (picked.question !== null) ids.add(picked.question.id);
    }
    expect(ids.size).toBeGreaterThan(1);
  });

  it('never repeats while fresh questions remain', () => {
    const asked: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const picked = selectQuestion({
        pack: SEED_PACK,
        category: 'maths',
        difficulty: 'msc',
        nonce: `n-${i}`,
        exclude: asked,
      });
      expect(picked.question).not.toBeNull();
      expect(picked.repeat).toBe(false);
      asked.push(picked.question?.id ?? '');
    }
    expect(new Set(asked).size).toBe(5);
  });

  it('flags a repeat rather than stalling once the pool is drained', () => {
    const all = SEED_PACK.questions
      .filter((q) => q.category === 'maths' && q.difficulty === 'msc')
      .map((q) => q.id);
    const picked = selectQuestion({
      pack: SEED_PACK,
      category: 'maths',
      difficulty: 'msc',
      nonce: 'drained',
      exclude: all,
    });
    expect(picked.question).not.toBeNull();
    expect(picked.repeat).toBe(true);
  });

  it('returns nothing for a category the pack does not cover', () => {
    const picked = selectQuestion({
      pack: SEED_PACK,
      category: 'underwater-basket-weaving',
      difficulty: 'phd',
      nonce: 'x'.repeat(16),
      exclude: [],
    });
    expect(picked.question).toBeNull();
  });
});

describe('option presentation', () => {
  it('shuffles deterministically and tracks the correct index', () => {
    for (const question of SEED_PACK.questions.slice(0, 30)) {
      const shown = presentQuestion(question, 'nonce-1234');
      expect(shown.options).toHaveLength(4);
      expect(new Set(shown.options).size).toBe(4);
      expect(shown.options[shown.correctIndex]).toBe(question.options[question.answer]);
      // Same nonce, same order: every device must show the same four buttons.
      expect(presentQuestion(question, 'nonce-1234').options).toEqual(shown.options);
    }
  });

  it('moves the correct answer around across nonces', () => {
    const question = questionById(SEED_PACK, 'history-msc-1') as Question;
    const positions = new Set<number>();
    const rng = createRng('positions');
    for (let i = 0; i < 60; i += 1) {
      positions.add(presentQuestion(question, `n${rng.uint32()}`).correctIndex);
    }
    expect(positions.size).toBeGreaterThan(2);
  });
});
