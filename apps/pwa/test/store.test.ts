import { createGame, createIdentity, EventLog, PACK_HASHES, type ContentPack, type Locale } from '@dohhh/engine';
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
  vi.stubGlobal('location', { hash: '' });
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
