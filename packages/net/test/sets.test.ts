import {
  createGame,
  createIdentity,
  EventLog,
  newQuestion,
  newQuestionSet,
  setHash,
  type QuestionSet,
} from '@dohhh/engine';
import { SEED_PACK } from '@dohhh/engine/content/en';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchSharedSet, shareSet, splitSet } from '../src/sets.js';
import { GameSession } from '../src/session.js';
import type { TransportOptions } from '../src/transport.js';
import { FakeMesh } from './mesh.js';

/** Big enough to need several messages. */
function bigSet(): QuestionSet {
  const empty = newQuestionSet('Big', 'Round 1');
  return {
    ...empty,
    questions: Array.from({ length: 200 }, (_, i) => ({
      ...newQuestion(empty.categories[0]!.id),
      prompt: `Question ${i} ${'é'.repeat(400)}`,
      options: ['a', 'b', 'c', 'd'] as [string, string, string, string],
    })),
  };
}

let mesh: FakeMesh;
const set = bigSet();
const hash = setHash(set);

beforeEach(() => {
  mesh = new FakeMesh();
});

describe('fetching a set during a quiz', () => {
  const host = createIdentity('Host');
  let log: EventLog | undefined;
  const game = createGame({ identity: host, name: 'Q', packHash: 'x', mode: 'quiz', makeLog: (id) => (log = new EventLog(id)) });
  const phone = (name = 'Guest', makeTransport = mesh.transportFactory) =>
    new GameSession({
      ...game,
      identity: createIdentity(name),
      pack: SEED_PACK,
      seed: log?.events ?? [],
      gossipIntervalMs: 0,
      makeTransport,
    });

  it('arrives whole, and can then be fetched from the receiver too', async () => {
    expect(splitSet(set).length).toBeGreaterThan(1);
    const quizMaster = phone('Master');
    const first = phone('First');
    mesh.settle();
    first.wantSet(hash);
    quizMaster.addSet(set);
    mesh.settle();
    expect(first.getSet(hash)).toEqual(set);
    expect(quizMaster.snapshot().peers[0]?.sets).toEqual([hash]);

    await quizMaster.leave();
    const late = phone('Late');
    late.wantSet(hash);
    mesh.settle();
    expect(late.getSet(hash)).toEqual(set);
  });

  it('asks another phone when the sender leaves halfway', async () => {
    const [one, two] = [phone('One'), phone('Two')];
    one.addSet(set);
    two.addSet(set);
    const guest = phone();
    mesh.settle();
    guest.wantSet(hash);
    mesh.drop();
    await one.leave();
    mesh.settle();
    expect(guest.getSet(hash)).toEqual(set);
  });

  it('does not accept something else in its place', () => {
    const liar = phone('Liar');
    liar.addSet(set);
    const guest = phone('Guest', (options: TransportOptions) =>
      mesh.transportFactory({
        ...options,
        handlers: {
          ...options.handlers,
          onMessage: (payload, from) => options.handlers.onMessage(payload.replace('Question 0', 'Question X'), from),
        },
      }),
    );
    mesh.settle();
    guest.wantSet(hash);
    expect(mesh.settle()).toBeLessThan(10);
    expect(guest.getSet(hash)).toBeUndefined();
  });
});

it('tells phones who the others can see', async () => {
  const [a, b, c] = ['A', 'B', 'C'].map((name) => createIdentity(name));
  const game = createGame({ identity: a!, name: 'Q', packHash: 'x', mode: 'quiz', makeLog: (id) => new EventLog(id) });
  const [first, second, third] = [a!, b!, c!].map(
    (identity) => new GameSession({ ...game, identity, pack: SEED_PACK, gossipIntervalMs: 0, makeTransport: mesh.transportFactory }),
  );
  // Each says hello in turn: with the timer off, that is what makes a phone known.
  second!.addSet(set);
  mesh.settle();
  first!.addSet(set);
  mesh.settle();
  const seenBy = third!.snapshot().peers.find((peer) => peer.player === a!.id)?.sees;
  expect(seenBy).toContain(b!.id);
  await third!.leave();
});

describe('sharing a set outside a quiz', () => {
  const settle = async () => {
    for (let i = 0; i < 5; i += 1) {
      await Promise.resolve();
      mesh.settle();
    }
  };

  it('sends it to whoever has the code', async () => {
    const onReceived = vi.fn();
    const shared = shareSet({ set, onReceived, makeTransport: mesh.transportFactory });
    const fetched = fetchSharedSet({ code: shared.code, makeTransport: mesh.transportFactory });
    await settle();
    expect(await fetched).toEqual(set);
    expect(onReceived).toHaveBeenCalledTimes(1);
    await shared.stop();
  });

  it('gives up when cancelled', async () => {
    const abort = new AbortController();
    const fetched = fetchSharedSet({
      code: 'navy-laws-hind-dame',
      signal: abort.signal,
      makeTransport: mesh.transportFactory,
    });
    abort.abort();
    expect(await fetched).toBeNull();
  });
});
