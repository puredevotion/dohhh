import {
  EventLog,
  packHash,
  PROTOCOL_VERSION,
  reduce,
  roomIdFromJoinCode,
  setHash,
  type ContentPack,
  type GameId,
  type GameState,
  type Identity,
  type InsertResult,
  type PlayerId,
  type QuestionSet,
  type SignedEvent,
  type VersionVector,
} from '@dohhh/engine';

import { isSetMessage, SetCollector, splitSet, type SetMessage } from './sets.js';
import type { ConnectionStatus, Transport } from './transport.js';
import { CONFIG_ERROR_PREFIX, createTransport } from './transport.js';

/**
 * The sync protocol.
 *
 * There is no authority, so the protocol is anti-entropy rather than
 * replication: peers tell each other what they have, ask for what they lack,
 * and gossip what is new. A message that arrives late, twice or out of order
 * costs nothing, because the log sorts and the reducer is pure.
 */
export type SyncMessage =
  /**
   * "Here is everything I have." Sent on join and on a timer. Also doubles as
   * the version handshake: protocol and packHash ride along so a stale peer
   * is a readable refusal at the door (R-11) rather than a desync mid-game -
   * this is the only message a newcomer sees before deciding whether to stay.
   */
  | {
      readonly t: 'have';
      readonly gameId: GameId;
      readonly vector: VersionVector;
      readonly digest: string;
      readonly protocol: number;
      readonly packHash: string;
      /** Who is on this phone. A claim, not proof: only good for "is anyone still there". */
      readonly player: PlayerId;
      /** Hashes of the question sets this phone holds. */
      readonly sets: readonly string[];
      /** Players this phone is directly connected to. Not every pair of phones manages that. */
      readonly sees: readonly PlayerId[];
    }
  /** "Send me what I am missing." */
  | { readonly t: 'want'; readonly gameId: GameId; readonly vector: VersionVector }
  /** New or backfilled events. */
  | { readonly t: 'events'; readonly gameId: GameId; readonly events: readonly SignedEvent[] }
  /** A pub quiz's question set, see sets.ts. */
  | (SetMessage & { readonly gameId: GameId });

export interface PeerInfo {
  readonly player: PlayerId;
  readonly sets: readonly string[];
  readonly sees: readonly PlayerId[];
}

export interface SessionSnapshot {
  readonly state: GameState | null;
  readonly status: ConnectionStatus;
  readonly peerCount: number;
  /** The connected phones that have introduced themselves. */
  readonly peers: readonly PeerInfo[];
  /** True when a peer reported a log digest we cannot reconcile. */
  readonly diverged: boolean;
  /** True when a peer in the room is speaking a different protocol version or pack. */
  readonly peerVersionMismatch: boolean;
  /**
   * True once any peer has ever joined this session. Distinguishes "alone,
   * still waiting for the first joiner" (the ordinary pre-game state) from
   * "alone, because someone who was here just dropped" - the two look
   * identical from `status` alone, but a UI has every reason to say
   * something different for each.
   */
  readonly everConnected: boolean;
  readonly logSize: number;
}

export type SessionListener = (snapshot: SessionSnapshot) => void;

export interface SessionOptions {
  readonly identity: Identity;
  readonly pack: ContentPack;
  readonly gameId: GameId;
  readonly joinCode: string;
  /** Existing events, e.g. restored from local storage or created by the host. */
  readonly seed?: readonly SignedEvent[];
  /** Milliseconds between unsolicited "have" broadcasts. */
  readonly gossipIntervalMs?: number;
  /** Swappable so tests can run without a network. */
  readonly makeTransport?: typeof createTransport;
}

/** Batch size for backfill, so one peer joining late cannot blow a datachannel. */
const BACKFILL_CHUNK = 40;
/**
 * A hard ceiling on one message's JSON size, on top of the count-based
 * BACKFILL_CHUNK above. Count alone assumes every event is small, which is
 * true for today's event bodies but not guaranteed forever, and practical
 * WebRTC data-channel message-size limits vary by browser (historically as
 * low as the tens of kilobytes on older engines). Splitting further when a
 * chunk actually is large costs nothing when it isn't.
 */
const BACKFILL_MAX_BYTES = 48_000;

/**
 * One game, one mesh, one log.
 *
 * The session owns nothing about presentation and makes no rule decisions: it
 * moves events between peers and hands the reduced state to a listener. Every
 * rule lives in the engine.
 */
export class GameSession {
  readonly log: EventLog;
  /**
   * Null only for the instant during construction before the factory returns.
   * The transport reports its status synchronously as it connects, so a handler
   * can fire before this field is assigned - which it does, on every start.
   */
  private transport: Transport | null = null;
  private readonly listeners = new Set<SessionListener>();
  /** The pack this game is played with, which need not be the one for the app's current language. */
  readonly pack: ContentPack;
  readonly packHash: string;
  private readonly identity: Identity;
  private status: ConnectionStatus = 'connecting';
  private diverged = false;
  /** Connected peers on another protocol version or pack. */
  private readonly mismatchedPeers = new Set<string>();
  /** Highest number of our own events any peer says it has. */
  private ownEventsSeenByPeers = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly peers = new Map<string, PeerInfo>();
  private readonly sets = new Map<string, QuestionSet>();
  /** The set being fetched, and from whom. */
  private wanted: { hash: string; from: string | null; stale: boolean; collector: SetCollector } | null = null;
  private cachedState: GameState | null = null;
  private cachedAt = -1;
  private readonly makeTransport: typeof createTransport;
  private readonly roomId: string;
  private readonly joinCode: string;
  private hadPeer = false;
  private leaving = false;
  /** Teardown of a transport being replaced; see `scheduleReconnect`. */
  private closing: Promise<void> = Promise.resolve();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;

  constructor(options: SessionOptions) {
    this.identity = options.identity;
    this.pack = options.pack;
    this.packHash = packHash(options.pack);
    this.log = new EventLog(options.gameId, options.seed ?? []);
    this.makeTransport = options.makeTransport ?? createTransport;
    this.roomId = roomIdFromJoinCode(options.joinCode);
    this.joinCode = options.joinCode;

    this.transport = this.openTransport();

    const interval = options.gossipIntervalMs ?? 5_000;
    if (interval > 0) {
      this.timer = setInterval(() => {
        this.post(this.have());
        this.retrySet();
      }, interval);
    }
  }

  private openTransport(): Transport {
    return this.makeTransport({
      roomId: this.roomId,
      // The join code is already a shared secret between the players, so using
      // it as the channel password is free confidentiality.
      password: this.joinCode,
      handlers: {
        onMessage: (payload, peerId) => this.receive(decodeMessage(payload), peerId),
        onPeerJoin: (peerId) => {
          this.hadPeer = true;
          this.cancelReconnect();
          // Introduce ourselves immediately: the newcomer needs the backlog and
          // we may need theirs.
          this.post(this.have(), peerId);
          this.emit();
        },
        // Losing some peers but not all needs nothing from us. The device that
        // dropped finds itself alone and rejoins, and until then events still
        // reach it through whoever it can see. Rebuilding here would disconnect
        // the healthy peers too, and they would answer by doing the same.
        onPeerLeave: (peerId) => {
          this.mismatchedPeers.delete(peerId);
          this.peers.delete(peerId);
          if (this.wanted?.from === peerId) this.askForSet();
          this.emit();
        },
        onStatus: (status, detail) => {
          this.status = status;
          this.emit();
          // A config-level failure (bad appId/roomId) throws the same way on
          // every attempt - retrying it is pure waste, never a fix.
          if (status === 'failed' && detail?.startsWith(CONFIG_ERROR_PREFIX) === true) return;
          // 'alone' is the ordinary state while a host waits for the first
          // joiner - only a drop *after* we've had a live peer, or a hard
          // signaling failure, is worth fighting. Trystero itself does not
          // retry a dead peer connection or a lost relay session on its own
          // (see https://github.com/dmotz/trystero/issues/29), so without
          // this a "bleeped out" mid-game connection just sits dead until a
          // human notices and manually rejoins.
          if (status === 'failed' || (status === 'alone' && this.hadPeer)) {
            this.scheduleReconnect();
          }
        },
      },
    });
  }

  private cancelReconnect(): void {
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.reconnectAttempt = 0;
  }

  private scheduleReconnect(): void {
    if (this.leaving || this.reconnectTimer !== null) return;
    // Capped exponential backoff: fast enough to catch a brief blip, slow
    // enough not to hammer a genuinely dead relay or TURN server.
    const delayMs = Math.min(30_000, 1_000 * 2 ** this.reconnectAttempt);
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.leaving) return;
      // trystero caches one Room per (appId, roomId) and only evicts it once
      // its own leave() resolves (a leave message round-trip plus a fixed
      // ~100ms grace wait). Calling joinRoom again before that lands hands
      // back the exact same cached Room object rather than a fresh one -
      // silently turning this into a no-op that never actually
      // renegotiates anything. Awaiting first is what makes this a real
      // reconnect rather than a relabeled do-nothing.
      const dying = this.transport;
      this.transport = null;
      this.mismatchedPeers.clear();
      this.peers.clear();
      if (this.wanted !== null) this.wanted.from = null;
      this.closing = Promise.resolve(dying?.leave()).catch(() => undefined);
      void this.closing.then(() => {
        if (this.leaving) return;
        this.transport = this.openTransport();
      });
    }, delayMs);
  }

  subscribe(listener: SessionListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => this.listeners.delete(listener);
  }

  get state(): GameState | null {
    if (this.cachedAt !== this.log.size) {
      this.cachedState = reduce(this.log.events, { pack: this.pack });
      this.cachedAt = this.log.size;
    }
    return this.cachedState;
  }

  /**
   * True once this device may sign new events: the game itself has arrived, and
   * so has everything we signed before. Signing earlier would reuse a sequence
   * number, or sort before `game/created` and be rejected for good.
   */
  get readyToSign(): boolean {
    return (
      this.state !== null && (this.log.vector[this.identity.id] ?? 0) >= this.ownEventsSeenByPeers
    );
  }

  snapshot(): SessionSnapshot {
    return {
      state: this.state,
      status: this.status,
      peerCount: this.transport?.peerIds().length ?? 0,
      peers: [...this.peers.values()],
      diverged: this.diverged,
      peerVersionMismatch: this.mismatchedPeers.size > 0,
      everConnected: this.hadPeer,
      logSize: this.log.size,
    };
  }

  /**
   * Apply a locally produced event and tell everyone. Returns the log's own
   * {@link InsertResult} rather than a bare boolean - a rejection here means
   * a bug on this device rather than a hostile peer, and a caller that wants
   * to tell a player *why* their tap didn't do anything needs the reason,
   * not just a yes/no.
   */
  commit(event: SignedEvent): InsertResult {
    const result = this.log.insert(event);
    if (!result.accepted) return result;
    this.post({ t: 'events', gameId: this.log.gameId, events: [event] });
    this.emit();
    return result;
  }

  /** Everything this peer holds, for anti-entropy. */
  private have(): SyncMessage {
    return {
      t: 'have',
      gameId: this.log.gameId,
      vector: this.log.vector,
      digest: this.log.digest(),
      protocol: PROTOCOL_VERSION,
      packHash: this.packHash,
      player: this.identity.id,
      sets: [...this.sets.keys()],
      sees: [...this.peers.values()].map((peer) => peer.player),
    };
  }

  /** Hold a set, so other phones can fetch it from this one. */
  addSet(set: QuestionSet): string {
    const hash = setHash(set);
    if (this.sets.has(hash)) return hash;
    this.sets.set(hash, set);
    if (this.wanted?.hash === hash) this.wanted = null;
    this.post(this.have());
    this.emit();
    return hash;
  }

  getSet(hash: string): QuestionSet | undefined {
    return this.sets.get(hash);
  }

  /** Fetch a set from whichever phone has it. Keeps trying until it arrives. */
  wantSet(hash: string): void {
    if (this.sets.has(hash) || this.wanted?.hash === hash) return;
    this.wanted = { hash, from: null, stale: false, collector: new SetCollector() };
    this.askForSet();
  }

  /** One phone at a time, moving on to the next when one leaves, stalls or sends rubbish. */
  private askForSet(): void {
    const { wanted } = this;
    if (wanted === null) return;
    const holders = [...this.peers].filter(([, peer]) => peer.sets.includes(wanted.hash)).map(([id]) => id);
    const next = holders[(holders.indexOf(wanted.from ?? '') + 1) % holders.length];
    this.wanted = { hash: wanted.hash, from: next ?? null, stale: false, collector: new SetCollector() };
    if (next !== undefined) this.post({ t: 'set-want', gameId: this.log.gameId, hash: wanted.hash }, next);
  }

  /** Runs on the gossip timer: nothing received since the last run means the sender stalled. */
  private retrySet(): void {
    if (this.wanted === null) return;
    if (this.wanted.stale || this.wanted.from === null) this.askForSet();
    else this.wanted.stale = true;
  }

  private receiveSetPart(part: Extract<SetMessage, { t: 'set-part' }>, from: string): void {
    const { wanted } = this;
    if (wanted === null || wanted.hash !== part.hash || wanted.from !== from) return;
    wanted.stale = false;
    const set = wanted.collector.add(part);
    // Left for the timer: asking again at once would loop with a phone that keeps lying.
    if (set === 'broken') wanted.stale = true;
    else if (set !== null) this.addSet(set);
  }

  private post(message: SyncMessage, target?: string): void {
    this.transport?.send(JSON.stringify(message), target);
  }

  private receive(message: SyncMessage | null, from: string): void {
    // A peer in the same relay room but a different game is not an error worth
    // surfacing; it just is not ours. Neither is unparseable traffic: the room
    // id is public, so anything at all can turn up on the channel.
    if (message === null || message.gameId !== this.log.gameId) return;

    switch (message.t) {
      case 'have': {
        // A version-skewed peer (reconnecting after a mid-session deploy, or
        // just a bug) got past the join-time ticket check by definition -
        // that check only runs once, before the mesh forms. Exchanging
        // events with one anyway would surface only as a later, unexplained
        // digest mismatch; refusing to sync with it here instead makes the
        // cause visible immediately.
        if (message.protocol !== PROTOCOL_VERSION || message.packHash !== this.packHash) {
          this.mismatchedPeers.add(from);
          this.emit();
          return;
        }
        this.mismatchedPeers.delete(from);
        this.peers.set(from, { player: message.player, sets: message.sets, sees: message.sees });
        if (this.wanted !== null && this.wanted.from === null) this.askForSet();
        this.ownEventsSeenByPeers = Math.max(
          this.ownEventsSeenByPeers,
          message.vector[this.identity.id] ?? 0,
        );
        const missingForThem = this.log.eventsMissingFrom(message.vector);
        if (missingForThem.length > 0) this.sendEvents(missingForThem);
        const weMayBeBehind = this.isBehind(message.vector);
        if (weMayBeBehind) {
          this.post({ t: 'want', gameId: this.log.gameId, vector: this.log.vector });
        }
        // Same vector but a different digest means genuine divergence, which no
        // amount of backfill fixes. Surface it rather than playing on.
        this.diverged = !weMayBeBehind && missingForThem.length === 0 && message.digest !== this.log.digest();
        this.emit();
        return;
      }
      case 'want': {
        const missing = this.log.eventsMissingFrom(message.vector);
        if (missing.length > 0) this.sendEvents(missing);
        return;
      }
      case 'events': {
        if (!Array.isArray(message.events)) return;
        const { accepted } = this.log.insertMany(message.events);
        if (accepted > 0) {
          this.diverged = false;
          this.emit();
        }
        // Receiving seq 5 while seq 3 is still missing means an earlier
        // broadcast was lost. Ask now rather than waiting for the next gossip
        // tick: the reducer is working from an incomplete story until it lands.
        if (this.log.hasGaps) {
          this.post({ t: 'want', gameId: this.log.gameId, vector: this.log.vector });
        }
        return;
      }
      case 'set-want': {
        const set = this.sets.get(message.hash);
        if (set === undefined) return;
        for (const part of splitSet(set)) this.post({ ...part, gameId: this.log.gameId }, from);
        return;
      }
      case 'set-part':
        this.receiveSetPart(message, from);
        return;
      default:
        return;
    }
  }

  private sendEvents(events: readonly SignedEvent[]): void {
    for (let i = 0; i < events.length; i += BACKFILL_CHUNK) {
      for (const batch of splitByByteSize(events.slice(i, i + BACKFILL_CHUNK), BACKFILL_MAX_BYTES)) {
        this.post({ t: 'events', gameId: this.log.gameId, events: batch });
      }
    }
  }

  private isBehind(theirs: VersionVector): boolean {
    const mine = this.log.vector;
    for (const [author, seq] of Object.entries(theirs)) {
      if ((mine[author] ?? 0) < seq) return true;
    }
    return false;
  }

  private emit(): void {
    const snapshot = this.snapshot();
    for (const listener of this.listeners) listener(snapshot);
  }

  /** Resolves once the room is really gone; joining the same room sooner hands back the dying one. */
  async leave(): Promise<void> {
    this.leaving = true;
    this.cancelReconnect();
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.listeners.clear();
    await Promise.all([this.closing, this.transport?.leave()]).catch(() => undefined);
  }
}

/** Regroups `events` into batches whose JSON size stays under `maxBytes`, splitting single oversized events into their own batch rather than dropping them. */
function splitByByteSize(events: readonly SignedEvent[], maxBytes: number): SignedEvent[][] {
  const batches: SignedEvent[][] = [];
  let current: SignedEvent[] = [];
  let currentSize = 2; // '[' + ']'
  for (const event of events) {
    const size = JSON.stringify(event).length + 1; // +1 for the joining comma
    if (current.length > 0 && currentSize + size > maxBytes) {
      batches.push(current);
      current = [];
      currentSize = 2;
    }
    current.push(event);
    currentSize += size;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

function decodeMessage(payload: string): SyncMessage | null {
  try {
    const parsed = JSON.parse(payload) as Partial<SyncMessage>;
    if (typeof parsed !== 'object' || parsed === null) return null;
    if (typeof parsed.gameId !== 'string') return null;
    if (isSetMessage(parsed)) return parsed as SyncMessage;
    if (parsed.t !== 'have' && parsed.t !== 'want' && parsed.t !== 'events') return null;
    const { vector, player, sets, sees } = parsed as Record<string, unknown>;
    const strings = (value: unknown): string[] =>
      Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
    if (parsed.t !== 'events' && (typeof vector !== 'object' || vector === null)) return null;
    // Builds before protocol 5 do not send the last three. Fill them in, so such a peer
    // still reaches the version check and is reported.
    if (parsed.t === 'have') {
      return {
        ...parsed,
        player: typeof player === 'string' ? player : '',
        sets: strings(sets),
        sees: strings(sees),
      } as SyncMessage;
    }
    return parsed as SyncMessage;
  } catch {
    return null;
  }
}
