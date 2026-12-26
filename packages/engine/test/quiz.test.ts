import { describe, expect, it } from 'vitest';

import {
  answeringTeams,
  checkEvent,
  copyOfSet,
  createEvent,
  EventLog,
  isPlayable,
  kickPlayer,
  joinTeam,
  leadingTeams,
  makeEvent,
  newQuestion,
  newQuestionSet,
  openTeam,
  parseQuestionSet,
  PROTOCOL_VERSION,
  reduce,
  scoreboard,
  setHash,
  type Difficulty,
  type GameState,
  type QuizEventBody,
  type RulesConfig,
  type TeamId,
} from '../src/index.js';
import { SEED_PACK } from '../src/content/pack-en.js';
import { Table } from './table.js';

/** Hana hosts and asks; Ada and Bob are team A, Cleo is team B. */
class Quiz extends Table {
  readonly a: TeamId;
  readonly b: TeamId;

  constructor(rules?: Partial<RulesConfig>) {
    super(['Hana', 'Ada', 'Bob', 'Cleo'], rules, 'quiz');
    this.a = this.team('A', [1, 2]);
    this.b = this.team('B', [3]);
    this.start();
    this.say(0, { type: 'quiz/set', setHash: 'x', name: 'Set' });
  }

  say(player: number, body: QuizEventBody): GameState {
    this.push(makeEvent(this.log, this.player(player), body));
    return this.state();
  }

  get quiz() {
    const { quiz } = this.state();
    if (quiz === null) throw new Error('not a quiz');
    return quiz;
  }

  ask(difficulty: Difficulty = 'msc', by = 0, deciding = false): number {
    const index = this.quiz.nextIndex;
    this.say(by, { type: 'quiz/asked', index, questionId: `q${index}`, category: 'C', difficulty, nonce: 'n'.repeat(8), deciding });
    this.say(by, { type: 'quiz/opened', index });
    return index;
  }

  /** Close with these answers and reveal that option 0 was right. */
  settle(index: number, answers: Record<TeamId, number>, by = 0): GameState {
    this.say(by, { type: 'quiz/closed', index, answers });
    return this.say(by, { type: 'quiz/revealed', index, correctIndex: 0 });
  }

  master(by: number, target: number, seen: string[] = []): GameState {
    return this.say(by, { type: 'quiz/master', targetId: this.player(target).id, seen });
  }

  lastReason(): string | undefined {
    return this.state().rejected.at(-1)?.reason;
  }
}

describe('scoring a pub quiz', () => {
  it.each([
    ['bscba', 1, -1],
    ['msc', 2, -1],
    ['phd', 5, -3],
    ['professor', 15, -10],
  ] as const)('%s wins %i and costs %i', (difficulty, award, penalty) => {
    const q = new Quiz();
    const state = q.settle(q.ask(difficulty), { [q.a]: 0, [q.b]: 1 });
    expect(state.scores).toEqual({ [q.a]: award, [q.b]: penalty });
  });

  it('counts no answer as wrong, and honours the floor', () => {
    const q = new Quiz();
    expect(q.settle(q.ask('professor'), {}).scores[q.b]).toBe(-10);
    const floored = new Quiz({ scoreFloor: 0 });
    expect(floored.settle(floored.ask('professor'), {}).scores[floored.b]).toBe(0);
  });

  it('lets a team change its mind until the question closes, and not after', () => {
    const q = new Quiz();
    const index = q.ask();
    q.say(1, { type: 'quiz/answered', index, chosenIndex: 3 });
    q.say(2, { type: 'quiz/answered', index, chosenIndex: 0 });
    expect(q.quiz.current?.answers).toEqual({ [q.a]: 0 });
    q.say(0, { type: 'quiz/closed', index, answers: { [q.a]: 0 } });
    q.say(3, { type: 'quiz/answered', index, chosenIndex: 0 });
    expect(q.lastReason()).toBe('not open for answers');
    expect(q.say(0, { type: 'quiz/revealed', index, correctIndex: 0 }).scores).toEqual({ [q.a]: 2, [q.b]: -1 });
  });

  it('ignores an answer backdated to before the close', () => {
    const q = new Quiz();
    const index = q.ask();
    const { lamport } = q.log.events.at(-1)!;
    q.settle(index, {});
    q.push(
      createEvent({
        identity: q.player(3),
        gameId: q.log.gameId,
        seq: q.log.nextSeq(q.player(3).id),
        lamport: lamport + 1,
        body: { type: 'quiz/answered', index, chosenIndex: 0 },
      }),
    );
    expect(q.state().scores[q.b]).toBe(-1);
  });

  it('comes out the same whatever order events arrive in', () => {
    const q = new Quiz();
    q.settle(q.ask(), { [q.a]: 0 });
    q.master(0, 1);
    q.settle(q.ask('phd', 1), { [q.b]: 0 }, 1);
    const shuffled = new EventLog(q.log.gameId, [...q.log.events].reverse());
    expect(reduce(shuffled.events, { pack: SEED_PACK })).toEqual(q.state());
  });
});

describe('who may do what', () => {
  it('refuses the quiz master’s actions from anyone else, and turns altogether', () => {
    const q = new Quiz();
    const index = q.ask();
    q.say(1, { type: 'quiz/closed', index, answers: {} });
    expect(q.lastReason()).toBe('only the quiz master may do that');
    q.push(makeEvent(q.log, q.player(1), { type: 'turn/drawn', turnIndex: 0, nonce: 'n'.repeat(8) }));
    expect(q.lastReason()).toBe('a pub quiz has no turns');
  });

  it('keeps the quiz master off teams', () => {
    const q = new Quiz();
    q.push(joinTeam(q.log, q.player(0), q.a));
    expect(q.lastReason()).toBe('the quiz master is not on a team');
    expect(q.state().spectatorIds).toEqual([]);
  });

  it('lets latecomers in between questions, from zero', () => {
    const q = new Quiz();
    const index = q.ask();
    const event = openTeam(q.log, q.player(2), 'Late');
    q.push(event);
    const teamId = event.body.type === 'team/created' ? event.body.teamId : '';
    q.push(joinTeam(q.log, q.player(2), teamId));
    expect(q.lastReason()).toBe('wait for the next question');
    q.settle(index, {});
    q.push(joinTeam(q.log, q.player(2), teamId));
    expect(q.state().scores[teamId]).toBe(0);
    expect(answeringTeams(q.state())).toContain(teamId);
  });
});

describe('changing quiz master', () => {
  it('takes the new one off their team and puts the old one back', () => {
    const q = new Quiz();
    q.master(0, 3, ['q9']);
    expect(q.quiz).toMatchObject({ masterId: q.player(3).id, previousMasterId: q.player(0).id, seen: ['q9'] });
    // B is empty now: it keeps its score and is not punished for silence.
    expect(q.settle(q.ask('msc', 3), { [q.a]: 0 }, 3).scores).toEqual({ [q.a]: 2, [q.b]: 0 });

    const state = q.master(3, 0);
    expect(state.teams.find((team) => team.id === q.b)?.memberIds).toEqual([q.player(3).id]);
    expect(state.spectatorIds).toEqual([]);
  });

  it('only happens between questions, unless the quiz master is gone', () => {
    const q = new Quiz();
    q.ask();
    q.master(0, 1);
    expect(q.lastReason()).toBe('finish this question first');
    q.master(2, 1);
    expect(q.lastReason()).toBe('only the quiz master or the host may appoint');
    const state = q.master(1, 1);
    expect(state.quiz).toMatchObject({ masterId: q.player(1).id, current: null });
    expect(state.scores).toEqual({ [q.a]: 0, [q.b]: 0 });
  });

  it('falls back to the host when the quiz master is kicked', () => {
    const q = new Quiz();
    q.master(0, 3);
    q.push(kickPlayer(q.log, q.player(0), q.player(3).id));
    expect(q.quiz.masterId).toBe(q.player(0).id);
    expect(q.state().teams.flatMap((team) => team.memberIds)).not.toContain(q.player(3).id);
  });

  it('counts a team whose only player was quiz master at the start', () => {
    const q = new Table(['Hana', 'Ada', 'Bob', 'Cleo'], undefined, 'quiz');
    const teams = [q.team('A', [1]), q.team('B', [2]), q.team('C', [3])];
    const appoint = (by: number, to: number) =>
      q.push(makeEvent(q.log, q.player(by), { type: 'quiz/master', targetId: q.player(to).id, seen: [] }));
    appoint(0, 3);
    q.start();
    appoint(3, 0);
    expect(Object.keys(q.state().scores).sort()).toEqual([...teams].sort());
  });
});

describe('finishing', () => {
  it('names the winner', () => {
    const q = new Quiz();
    q.settle(q.ask(), { [q.b]: 0 });
    expect(q.say(0, { type: 'quiz/finished' })).toMatchObject({ phase: 'finished', winnerTeamId: q.b });
  });

  it('shares first place, or decides it among the tied teams only', () => {
    const shared = new Quiz();
    const state = shared.say(0, { type: 'quiz/finished' });
    expect(state.winnerTeamId).toBeNull();
    expect(leadingTeams(state)).toHaveLength(2);

    const q = new Quiz();
    q.push(openTeam(q.log, q.player(2), 'Third'));
    const third = q.state().teams.at(-1)!.id;
    q.push(joinTeam(q.log, q.player(2), third));
    q.settle(q.ask('bscba'), { [q.a]: 0, [q.b]: 0 });
    const index = q.ask('professor', 0, true);
    expect(answeringTeams(q.state())).toEqual([q.a, q.b]);
    // Both leaders drop below the third team, which still cannot win.
    q.settle(index, {});
    expect(scoreboard(q.state()).at(-1)?.team.id).toBe(third);
    q.ask('msc');
    expect(q.state().rejected.some((r) => r.reason === 'only a deciding question can follow a tie')).toBe(true);
    q.settle(q.ask('msc', 0, true), { [q.a]: 0 });
    expect(q.say(0, { type: 'quiz/finished' }).winnerTeamId).toBe(q.a);
  });
});

describe('question sets', () => {
  const set = () => {
    const empty = newQuestionSet('Music', 'Round 1');
    const question = {
      ...newQuestion(empty.categories[0]!.id),
      prompt: 'Who?',
      options: ['a', 'b', 'c', 'd'] as [string, string, string, string],
    };
    return { ...empty, questions: [question] };
  };

  it('survive a round trip unchanged, dropping fields nobody knows', () => {
    const original = set();
    const parsed = parseQuestionSet(JSON.parse(JSON.stringify({ ...original, evil: '<script>' })));
    expect(parsed).toEqual(original);
    expect(setHash(parsed!)).toBe(setHash(original));
    expect(setHash(copyOfSet(original, 'Music 2'))).not.toBe(setHash(original));
  });

  it('notice a change in anything, explanations included', () => {
    const original = set();
    const edited = { ...original, questions: [{ ...original.questions[0]!, explanation: 'Because.' }] };
    expect(setHash(edited)).not.toBe(setHash(original));
  });

  it('are refused when a field is wrong', () => {
    const good = set();
    const q = good.questions[0]!;
    const bad: unknown[] = [
      null,
      { ...good, v: 2 },
      { ...good, name: 5 },
      { ...good, categories: [] },
      { ...good, questions: [q, q] },
      { ...good, questions: [{ ...q, prompt: {} }] },
      { ...good, questions: [{ ...q, prompt: 'x'.repeat(501) }] },
      { ...good, questions: [{ ...q, options: ['a', 'b', 'c'] }] },
      { ...good, questions: [{ ...q, answer: 4 }] },
      { ...good, questions: [{ ...q, category: 'cat_nowhere' }] },
      { ...good, questions: [{ ...q, difficulty: 'toString' }] },
    ];
    for (const input of bad) expect(parseQuestionSet(input)).toBeNull();
  });

  it('only offer finished questions', () => {
    const q = set().questions[0]!;
    expect(isPlayable(q)).toBe(true);
    expect(isPlayable({ ...q, prompt: ' ' })).toBe(false);
    expect(isPlayable({ ...q, options: ['a', 'A', 'c', 'd'] })).toBe(false);
  });
});

it('refuses malformed quiz events', () => {
  const q = new Quiz();
  const bodies = [
    { type: 'quiz/closed', index: 0, answers: { nope: 1 } },
    { type: 'quiz/closed', index: 0, answers: { [q.a]: 4 } },
    { type: 'quiz/answered', index: 0, chosenIndex: 0.5 },
    { type: 'quiz/master', targetId: 'x', seen: [{}] },
    { type: 'quiz/asked', index: 0, questionId: 'q', category: {}, difficulty: 'msc', nonce: 'n', deciding: false },
  ];
  for (const body of bodies) {
    const event = createEvent({ identity: q.player(0), gameId: q.log.gameId, seq: 99, lamport: 99, body: body as never });
    expect(event.v).toBe(PROTOCOL_VERSION);
    expect(checkEvent(event, q.log.gameId)).toBe('malformed');
  }
});
