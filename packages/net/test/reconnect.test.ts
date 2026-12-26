import { createGame, createIdentity, EventLog, PACK_HASHES, type Identity } from '@dohhh/engine';
import { SEED_PACK } from '@dohhh/engine/content/en';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GameSession } from '../src/session.js';

import { FakeMesh } from './mesh.js';

const seed = (n: number): string => n.toString(16).padStart(2, '0').repeat(32);

/**
 * Losing one of several peers must not make the others tear down their healthy
 * connections: each rebuild looks like a new drop to everyone else, and they
 * would keep each other disconnected for the rest of the game.
 */
describe('reconnecting', () => {
  let mesh: FakeMesh;
  let host: Identity;
  let guestA: Identity;
  let guestB: Identity;
  let makeTransport: ReturnType<typeof vi.fn>;
  let hostSession: GameSession;
  let guestASession: GameSession;
  let guestBSession: GameSession;

  beforeEach(() => {
    vi.useFakeTimers();
    mesh = new FakeMesh();
    host = createIdentity('Ada', seed(1));
    guestA = createIdentity('Grace', seed(2));
    guestB = createIdentity('Alan', seed(3));
    makeTransport = vi.fn(mesh.transportFactory);

    let hostLog: EventLog | undefined;
    const game = createGame({
      identity: host,
      name: 'Pub quiz',
      packHash: PACK_HASHES.en,
      makeLog: (gameId) => {
        hostLog = new EventLog(gameId);
        return hostLog;
      },
      now: 1,
    });

    hostSession = new GameSession({
      identity: host,
      pack: SEED_PACK,
      gameId: game.gameId,
      joinCode: game.joinCode,
      seed: hostLog?.events ?? [],
      gossipIntervalMs: 0,
      makeTransport,
    });
    guestASession = new GameSession({
      identity: guestA,
      pack: SEED_PACK,
      gameId: game.gameId,
      joinCode: game.joinCode,
      gossipIntervalMs: 0,
      makeTransport: mesh.transportFactory,
    });
    guestBSession = new GameSession({
      identity: guestB,
      pack: SEED_PACK,
      gameId: game.gameId,
      joinCode: game.joinCode,
      gossipIntervalMs: 0,
      makeTransport: mesh.transportFactory,
    });
    mesh.settle();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('never reconnects while the mesh is fully intact', async () => {
    // Sanity check on the fixture itself before testing the failure path.
    expect(hostSession.snapshot().peerCount).toBe(2);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(makeTransport).toHaveBeenCalledTimes(1);
  });

  it('leaves the others connected when one of several peers goes home', async () => {
    await guestBSession.leave();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(makeTransport).toHaveBeenCalledTimes(1);
    expect(hostSession.snapshot()).toMatchObject({ status: 'connected', peerCount: 1 });
  });

  it('reconnects once every peer is gone, and stops when one comes back', async () => {
    await guestBSession.leave();
    await guestASession.leave();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(makeTransport).toHaveBeenCalledTimes(2);

    new GameSession({
      identity: guestB,
      pack: SEED_PACK,
      gameId: hostSession.state?.gameId ?? '',
      joinCode: hostSession.state?.joinCode ?? '',
      gossipIntervalMs: 0,
      makeTransport: mesh.transportFactory,
    });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(makeTransport).toHaveBeenCalledTimes(2);
    expect(hostSession.snapshot().peerCount).toBe(1);
  });
});
