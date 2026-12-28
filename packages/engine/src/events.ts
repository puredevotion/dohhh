import { canonicalJson, sha256Hex } from './canonical.js';
import type { Identity } from './identity.js';
import { playerIdFromPublicKey, sign, verify } from './identity.js';
import { newGameId } from './ids.js';
import { isValidJoinCode } from './joincode.js';
import type { QuizEventBody } from './quiz.js';
import type { RulesConfig } from './rules.js';
import type { CategoryId, Difficulty, GameId, GameMode, PlayerId, TeamId, TurnPhase } from './types.js';

/**
 * Wire format version. Peers refuse to play across a mismatch rather than
 * discovering the incompatibility on turn nine (R-11).
 *
 * Bumped to 6 when one designated player got to pick the category, `turn/timeout`
 * gained `phase`, and `game/rematch` was added.
 */
export const PROTOCOL_VERSION = 6;

export type GameEventBody =
  | QuizEventBody
  | {
      readonly type: 'game/created';
      readonly name: string;
      readonly joinCode: string;
      /** The game id is a hash of host, join code and this, so nobody else can claim to be the host. */
      readonly salt: string;
      readonly mode: GameMode;
      readonly rules: RulesConfig;
      /** Content-pack hash. A peer with a different pack is refused at the door. */
      readonly packHash: string;
    }
  | { readonly type: 'player/joined'; readonly username: string }
  | { readonly type: 'team/created'; readonly teamId: TeamId; readonly name: string }
  | { readonly type: 'team/joined'; readonly teamId: TeamId }
  | { readonly type: 'team/left'; readonly teamId: TeamId }
  | { readonly type: 'game/started' }
  /** Published by the drawer, never by the answering team. See R-10. */
  | { readonly type: 'turn/drawn'; readonly turnIndex: number; readonly nonce: string }
  /**
   * The dealing side's pick among the categoryOptions turn/drawn offered.
   * Same "not the acting team" restriction as turn/drawn - it is still the
   * opposing side revealing the category, just from a choice of three now.
   */
  | {
      readonly type: 'turn/category';
      readonly turnIndex: number;
      readonly categoryId: CategoryId;
    }
  | {
      readonly type: 'turn/difficulty';
      readonly turnIndex: number;
      readonly difficulty: Difficulty;
    }
  | {
      readonly type: 'turn/answered';
      readonly turnIndex: number;
      /** Index into the presented (shuffled) option order. */
      readonly chosenIndex: number;
    }
  /**
   * Proposable by any peer, so one locked phone cannot stall the game (R-3).
   *
   * `phase` says which clock ran out. Without it, a timeout for a slow category
   * pick that crosses the pick itself on the wire would land in the next phase
   * and cost the acting team points.
   */
  | { readonly type: 'turn/timeout'; readonly turnIndex: number; readonly phase: TurnPhase }
  /** Points everyone at the follow-up game. The first one after the finish counts. */
  | { readonly type: 'game/rematch'; readonly gameId: GameId; readonly joinCode: string }
  /**
   * Host-only. Blocks brand-new `player/joined` announcements while set -
   * an already-known player (one already in `state.players`, e.g.
   * reconnecting) is never blocked by this, only a stranger nobody has
   * seen yet. The join code alone is otherwise the only access control
   * this game has (see the join-code-is-a-shared-secret design in the
   * README) - this is the host's way to close the door once everyone
   * expected has arrived.
   */
  | { readonly type: 'room/locked'; readonly locked: boolean }
  /**
   * Host-only. Bans `targetId`: every future event that player ever
   * authors (including a re-announcement) is refused from here on (see the
   * banned check at the top of `apply()` in reducer.ts), and they're
   * removed from any team and the spectator list immediately. Their past
   * history (turns already resolved, scores already applied) is not
   * undone - this stops future participation, it does not retroactively
   * erase what already happened, which every peer's log already agrees on.
   */
  | { readonly type: 'player/kicked'; readonly targetId: PlayerId };

/**
 * An event as it travels between peers.
 *
 * `pub` rides along on every event so verification is stateless: a peer can
 * check a signature from a player whose `player/joined` it has not received
 * yet, which is routine when a backfill arrives out of order.
 */
export interface SignedEvent {
  readonly v: number;
  readonly gameId: GameId;
  readonly author: PlayerId;
  /** Hex Ed25519 public key of the author. */
  readonly pub: string;
  /** Per-author monotonic counter, starting at 1. Gaps mean missing events. */
  readonly seq: number;
  /** Lamport clock, for a total order that respects causality. */
  readonly lamport: number;
  /**
   * Author's wall clock, milliseconds. For display only. The reducer must never
   * branch on this: clocks are not synchronised and a lying peer is free.
   */
  readonly at: number;
  readonly body: GameEventBody;
  readonly id: string;
  readonly sig: string;
}

export type UnsignedEvent = Omit<SignedEvent, 'id' | 'sig'>;

export function signingPayload(event: UnsignedEvent): string {
  return canonicalJson({
    v: event.v,
    gameId: event.gameId,
    author: event.author,
    pub: event.pub,
    seq: event.seq,
    lamport: event.lamport,
    at: event.at,
    body: event.body,
  });
}

export interface CreateEventOptions {
  readonly identity: Identity;
  readonly gameId: GameId;
  readonly seq: number;
  readonly lamport: number;
  readonly body: GameEventBody;
  /** Injectable so tests are not at the mercy of the clock. */
  readonly now?: number;
}

export function createEvent(options: CreateEventOptions): SignedEvent {
  const unsigned: UnsignedEvent = {
    v: PROTOCOL_VERSION,
    gameId: options.gameId,
    author: options.identity.id,
    pub: options.identity.publicKey,
    seq: options.seq,
    lamport: options.lamport,
    at: options.now ?? Date.now(),
    body: options.body,
  };
  const payload = signingPayload(unsigned);
  return {
    ...unsigned,
    id: sha256Hex(payload),
    sig: sign(payload, options.identity.secretKey),
  };
}

export type EventRejection =
  | 'malformed'
  | 'wrong-protocol'
  | 'wrong-game'
  | 'bad-id'
  | 'impersonation'
  | 'bad-signature';

/**
 * Full cryptographic check of an event received from the network. Returns the
 * reason for refusal, or `null` when the event is sound.
 *
 * `impersonation` is the interesting one: because a player id is a hash of the
 * public key, an event claiming to be from someone else fails without anyone
 * having to consult a registry.
 */
export function checkEvent(event: SignedEvent, expectedGameId?: GameId): EventRejection | null {
  if (
    typeof event !== 'object' ||
    event === null ||
    typeof event.id !== 'string' ||
    typeof event.sig !== 'string' ||
    typeof event.pub !== 'string' ||
    !/^[0-9a-f]{64}$/.test(event.pub) ||
    typeof event.author !== 'string' ||
    typeof event.gameId !== 'string' ||
    !Number.isSafeInteger(event.seq) ||
    event.seq < 1 ||
    !Number.isSafeInteger(event.lamport) ||
    event.lamport < 0 ||
    typeof event.body !== 'object' ||
    event.body === null ||
    typeof event.body.type !== 'string'
  ) {
    return 'malformed';
  }
  if (event.v !== PROTOCOL_VERSION) return 'wrong-protocol';
  if (expectedGameId !== undefined && event.gameId !== expectedGameId) return 'wrong-game';
  if (!hasValidFields(event.body)) return 'malformed';

  let payload: string;
  try {
    payload = signingPayload(event);
  } catch {
    // canonicalJson refuses to recurse past a sane depth (a guard against a
    // future event type nesting attacker-influenced JSON) - that is a
    // reason to reject the event, not a reason for the fold to crash.
    return 'malformed';
  }
  if (sha256Hex(payload) !== event.id) return 'bad-id';
  if (playerIdFromPublicKey(event.pub) !== event.author) return 'impersonation';
  if (
    event.body.type === 'game/created' &&
    newGameId(event.author, event.body.joinCode, event.body.salt) !== event.gameId
  ) {
    return 'impersonation';
  }
  if (!verify(event.sig, payload, event.pub)) return 'bad-signature';
  return null;
}

/** Longest string any event legitimately carries: a 64-character hash. */
const MAX_FIELD_LENGTH = 64;
/** Most questions a quiz master can report having looked at. */
export const MAX_SEEN = 1_000;

/**
 * The types only describe honest peers. A field of the wrong type would be
 * stored, gossiped and then crash every screen that renders it, on every reload.
 */
function hasValidFields(body: GameEventBody): boolean {
  const text = (value: unknown): boolean =>
    typeof value === 'string' && value.length <= MAX_FIELD_LENGTH;
  const teamId = (value: unknown): boolean =>
    typeof value === 'string' && /^team_[a-z2-7]{6}$/.test(value);
  const count = (value: unknown): boolean => Number.isSafeInteger(value) && (value as number) >= 0;
  const option = (value: unknown): boolean => count(value) && (value as number) <= 3;
  switch (body.type) {
    case 'game/created':
      return (
        text(body.name) &&
        text(body.joinCode) &&
        text(body.salt) &&
        text(body.packHash) &&
        (body.mode === 'dohhh' || body.mode === 'quiz') &&
        typeof body.rules === 'object' &&
        body.rules !== null
      );
    case 'player/joined':
      return text(body.username);
    case 'team/created':
      return teamId(body.teamId) && text(body.name);
    case 'team/joined':
    case 'team/left':
      return teamId(body.teamId);
    case 'game/started':
      return true;
    case 'turn/drawn':
      return Number.isSafeInteger(body.turnIndex) && text(body.nonce);
    case 'turn/category':
      return Number.isSafeInteger(body.turnIndex) && text(body.categoryId);
    case 'turn/difficulty':
      return Number.isSafeInteger(body.turnIndex) && text(body.difficulty);
    case 'turn/answered':
      return Number.isSafeInteger(body.turnIndex) && Number.isSafeInteger(body.chosenIndex);
    case 'turn/timeout':
      return (
        Number.isSafeInteger(body.turnIndex) &&
        (body.phase === 'category' || body.phase === 'difficulty' || body.phase === 'answer')
      );
    case 'game/rematch':
      return text(body.gameId) && /^game_[a-z2-7]{10}$/.test(body.gameId) && text(body.joinCode) && isValidJoinCode(body.joinCode);
    case 'room/locked':
      return typeof body.locked === 'boolean';
    case 'player/kicked':
      return text(body.targetId);
    case 'quiz/set':
      return text(body.setHash) && text(body.name);
    case 'quiz/asked':
      return (
        count(body.index) &&
        text(body.questionId) &&
        text(body.category) &&
        text(body.difficulty) &&
        text(body.nonce) &&
        typeof body.deciding === 'boolean'
      );
    case 'quiz/opened':
      return count(body.index);
    case 'quiz/answered':
      return count(body.index) && option(body.chosenIndex);
    case 'quiz/closed':
      return (
        count(body.index) &&
        typeof body.answers === 'object' &&
        body.answers !== null &&
        Object.entries(body.answers).every(([id, chosen]) => teamId(id) && option(chosen))
      );
    case 'quiz/revealed':
      return count(body.index) && option(body.correctIndex);
    case 'quiz/master':
      return (
        text(body.targetId) &&
        Array.isArray(body.seen) &&
        body.seen.length <= MAX_SEEN &&
        body.seen.every(text)
      );
    case 'quiz/finished':
      return true;
    default:
      return false;
  }
}

/**
 * Total order over events: Lamport clock first (so causality is respected),
 * then author id and sequence to break ties deterministically. Every peer
 * sorts identically, which is the whole reason the reducer can be pure.
 */
export function compareEvents(a: SignedEvent, b: SignedEvent): number {
  if (a.lamport !== b.lamport) return a.lamport - b.lamport;
  if (a.author !== b.author) return a.author < b.author ? -1 : 1;
  if (a.seq !== b.seq) return a.seq - b.seq;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
