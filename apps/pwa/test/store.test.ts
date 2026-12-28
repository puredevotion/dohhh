import {
  createGame,
  createIdentity,
  EventLog,
  makeEvent,
  newQuestionSet,
  PACK_HASHES,
  setHash,
  type ContentPack,
  type Locale,
} from '@dohhh/engine';
import { SEED_PACK } from '@dohhh/engine/content/en';
import { SEED_PACK_NL } from '@dohhh/engine/content/nl';
import * as realNet from '@dohhh/net';
import { beforeEach, expect, it, vi } from 'vitest';

import { FakeMesh } from '../../../packages/net/test/mesh.js';

/**
 * Joining and resuming, through the real store and the real sync protocol. Only
 * the browser and the network are fake.
 */
let mesh: FakeMesh;

vi.mock('@dohhh/net', async (original) => {
  const net = await original<typeof realNet>();
  return {
    ...net,
    GameSession: class extends net.GameSession {
      constructor(options: ConstructorParameters<typeof net.GameSession>[0]) {
        super({ makeTransport: mesh.transportFactory, ...options });
      }
    },
    discoverGame: (options: Parameters<typeof net.discoverGame>[0]) =>
      net.discoverGame({ ...options, makeTransport: mesh.transportFactory }),
  };
});

const PACKS: Readonly<Record<Locale, ContentPack>> = { en: SEED_PACK, nl: SEED_PACK_NL };

function hostedGame(locale: Locale = 'en') {
  const identity = createIdentity('Host');
  let log: EventLog | undefined;
  const game = createGame({
    identity,
    name: 'Quiz',
    packHash: PACK_HASHES[locale],
    makeLog: (id) => (log = new EventLog(id)),
  });
  const ticket = realNet.buildTicket({ ...game, packHash: PACK_HASHES[locale] });
  const open = () =>
    new realNet.GameSession({
      ...game,
      identity,
      pack: PACKS[locale],
      seed: log?.events ?? [],
      makeTransport: mesh.transportFactory,
    });
  return { game, ticket, open };
}

/** A freshly loaded page: new store, same storage. */
async function loadApp() {
  vi.resetModules();
  const { useApp } = await import('../src/lib/store.js');
  if (useApp.getState().identity === null) useApp.getState().signUp('Guest');
  return useApp;
}

/** From here on, `loadApp` opens the app on a phone that has never seen it. */
function newPhone() {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    key: (index: number) => [...data.keys()][index] ?? null,
    get length() {
      return data.size;
    },
  });
}

/** Let timers and queued network messages run. */
async function pass(ms: number) {
  for (let elapsed = 0; elapsed < ms; elapsed += 100) {
    await vi.advanceTimersByTimeAsync(100);
    mesh.settle();
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  mesh = new FakeMesh();
  newPhone();
  const location = { hash: '', replace: (hash: string) => void (location.hash = hash) };
  vi.stubGlobal('location', location);
  vi.stubGlobal('fetch', async () => new Response(null, { status: 503 }));
  return () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };
});

it('becomes a player however long the host takes to appear', async () => {
  const { ticket, open } = hostedGame();
  const app = await loadApp();
  await app.getState().joinByTicket(ticket);
  await pass(30_000);
  expect(app.getState().snapshot?.state).toBeNull();

  open();
  await pass(6_000);
  expect(app.getState().snapshot?.state?.players[app.getState().identity!.id]?.username).toBe('Guest');
});

it('becomes a player after reloading before the game had arrived', async () => {
  const { ticket, open } = hostedGame();
  await (await loadApp()).getState().joinByTicket(ticket);

  const app = await loadApp();
  expect(await app.getState().resume()).toBe(true);
  open();
  await pass(6_000);
  expect(app.getState().snapshot?.state?.players[app.getState().identity!.id]).toBeDefined();
});

it("joins and resumes in the game's language, not the phone's", async () => {
  const { ticket, open } = hostedGame('nl');
  open();
  const before = await loadApp();
  await before.getState().joinByTicket(ticket);
  await pass(6_000);
  expect(before.getState().session?.packHash).toBe(PACK_HASHES.nl);
  await before.getState().session?.leave();

  const app = await loadApp();
  expect(app.getState().locale).toBe('en');
  const resumed = app.getState().resume();
  await pass(2_000);
  await resumed;
  await pass(6_000);
  expect(app.getState().session?.packHash).toBe(PACK_HASHES.nl);
  expect(app.getState().snapshot?.peerVersionMismatch).toBe(false);
});

it('does not let a cancelled search replace the game started after it', async () => {
  const { game, open } = hostedGame();
  const app = await loadApp();
  void app.getState().joinByCode(game.joinCode);
  await pass(1_000);
  app.getState().cancelJoin();
  expect(app.getState().busy).toBeNull();

  const hosting = app.getState().host('Mine', {});
  await pass(2_000);
  await hosting;
  open();
  await pass(40_000);
  expect(app.getState().snapshot?.state?.name).toBe('Mine');
});

it('joins by four words', async () => {
  const { game, open } = hostedGame();
  open();
  const app = await loadApp();
  void app.getState().joinByCode(game.joinCode);
  await pass(10_000);
  expect(app.getState().snapshot?.state?.gameId).toBe(game.gameId);
});

it('starts and resumes a solo game', async () => {
  await (await loadApp()).getState().hostSolo({});
  const app = await loadApp();
  expect(await app.getState().resume()).toBe(true);
  expect(app.getState().snapshot?.state).toMatchObject({ phase: 'playing', turnIndex: 0 });
});

it('gives every phone the question set the quiz master picks', async () => {
  const host = await loadApp();
  await host.getState().host('Quiz', {}, 'quiz');
  const { state } = host.getState().snapshot!;
  const guest = createIdentity('Guest');
  const phone = new realNet.GameSession({
    gameId: state!.gameId,
    joinCode: state!.joinCode,
    identity: guest,
    pack: SEED_PACK,
    makeTransport: mesh.transportFactory,
  });
  const app = host.getState();
  const set = newQuestionSet('Mine', 'Round 1');
  app.chooseOwnSet(set);
  // The guest's own app would ask for it on seeing `quiz.setHash`.
  await pass(6_000);
  expect(phone.state?.quiz?.setHash).toBe(setHash(set));
  phone.wantSet(setHash(set));
  await pass(6_000);
  expect(phone.getSet(setHash(set))).toEqual(set);
});

it('fetches the set when joining a quiz that already uses one', async () => {
  const identity = createIdentity('Host');
  let log: EventLog | undefined;
  const game = createGame({
    identity,
    name: 'Quiz',
    packHash: PACK_HASHES.en,
    mode: 'quiz',
    makeLog: (id) => (log = new EventLog(id)),
  });
  const session = new realNet.GameSession({
    ...game,
    identity,
    pack: SEED_PACK,
    seed: log?.events ?? [],
    makeTransport: mesh.transportFactory,
  });
  const set = newQuestionSet('Mine', 'Round 1');
  session.commit(makeEvent(session.log, identity, { type: 'quiz/set', setHash: session.addSet(set), name: set.name }));

  const app = await loadApp();
  await app.getState().joinByTicket(realNet.buildTicket({ ...game, packHash: PACK_HASHES.en }));
  await pass(12_000);
  expect(app.getState().session?.getSet(setHash(set))).toEqual(set);
});

const stateOf = (app: Awaited<ReturnType<typeof loadApp>>) => app.getState().snapshot!.state!;
const ticketFor = (app: Awaited<ReturnType<typeof loadApp>>) => realNet.buildTicket(stateOf(app));

it('keeps the invitation while a new player picks a name', async () => {
  location.hash = '#/join?t=ticket';
  await loadApp();
  expect(location.hash).toBe('#/join?t=ticket');

  newPhone();
  location.hash = '#/play';
  await loadApp();
  expect(location.hash).toBe('#/');
});

it('puts whoever makes a team in it, but does not move them off the one they have', async () => {
  const app = await loadApp();
  await app.getState().host('Game', {});
  const me = app.getState().identity!.id;
  app.getState().addTeam('Reds');
  app.getState().addTeam('Blues');
  expect(stateOf(app).teams.map((team) => [team.name, team.memberIds])).toEqual([
    ['Reds', [me]],
    ['Blues', []],
  ]);
});

it('lets someone in by itself once the host opens the room again', async () => {
  const host = await loadApp();
  await host.getState().host('Game', {});
  host.getState().setRoomLocked(true);
  newPhone();
  const guest = await loadApp();
  await guest.getState().joinByTicket(ticketFor(host));
  await pass(6_000);
  const me = guest.getState().identity!.id;
  expect(stateOf(guest).players[me]).toBeUndefined();
  guest.getState().addTeam('Blues');
  expect(guest.getState().error).toMatch(/closed the room/);

  host.getState().setRoomLocked(false);
  await pass(6_000);
  expect(stateOf(host).players[me]).toBeDefined();
});

it('can go back to a game after leaving it', async () => {
  const host = await loadApp();
  await host.getState().host('Game', {});
  newPhone();
  const guest = await loadApp();
  await guest.getState().joinByTicket(ticketFor(host));
  await pass(6_000);
  guest.getState().leave();
  await pass(1_000);
  const resumed = guest.getState().resume();
  await pass(2_000);
  expect(await resumed).toBe(true);
  expect(stateOf(guest).name).toBe('Game');
});

it('plays again with the same teams, without anyone scanning', async () => {
  const host = await loadApp();
  await host.getState().host('Game', { targetScore: 1 });
  host.getState().addTeam('Reds');
  newPhone();
  const guest = await loadApp();
  await guest.getState().joinByTicket(ticketFor(host));
  await pass(6_000);
  guest.getState().addTeam('Blues');
  await pass(1_000);
  host.getState().begin();
  await pass(1_000);

  // Reds answer until they are right.
  for (let i = 0; i < 40 && stateOf(host).phase === 'playing'; i += 1) {
    const [picker, player] = stateOf(host).cursor === 0 ? [guest, host] : [host, guest];
    picker.getState().deal();
    picker.getState().pickCategory(stateOf(picker).active!.categoryOptions[0]!);
    await pass(500);
    player.getState().bet('msc');
    player.getState().answer(i % 4);
    await pass(500);
  }
  expect(stateOf(guest).phase).toBe('finished');
  const first = stateOf(host).gameId;

  const opening = host.getState().playAgain();
  await pass(3_000);
  await opening;
  expect(stateOf(guest).rematch?.by).toBe(host.getState().identity!.id);
  const following = guest.getState().playAgain();
  await pass(8_000);
  await following;
  const again = stateOf(guest);
  expect(again.gameId).not.toBe(first);
  expect(again).toMatchObject({ phase: 'lobby', name: 'Game', rules: { targetScore: 1 } });
  expect(again.teams.map((team) => [team.name, team.memberIds])).toEqual([
    ['Reds', [host.getState().identity!.id]],
    ['Blues', [guest.getState().identity!.id]],
  ]);
  expect(stateOf(host).teams).toEqual(again.teams);
});
