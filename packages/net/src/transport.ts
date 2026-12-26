import { joinRoom, selfId } from 'trystero/nostr';
import type { Room } from 'trystero/nostr';

/**
 * The honest version of "no central server".
 *
 * WebRTC cannot introduce two strangers without something in the middle. What
 * this design actually promises is: no server *we* run, no account, and no game
 * state anywhere except on the players' devices. Peer discovery rides public
 * Nostr relays, used only to swap ICE candidates; once the mesh is up, every
 * byte of game traffic is a direct peer connection.
 *
 * The limits of that, stated rather than buried (R-15, R-19):
 *  - STUN-only would leave symmetric NAT and most carrier networks unable to
 *    connect at all, so a TURN relay is used as a fallback path
 *    for exactly that case - the in-the-room, shared-Wi-Fi case still
 *    connects directly and never touches it.
 *  - The mesh is O(n^2). Tested to 8 devices. Above ~10 the lobby warns.
 */

export const APP_ID = 'dohhh-mesh-v1';

/**
 * How devices find a path to each other. STUN alone covers a shared network;
 * TURN relays the rest (symmetric NAT, most mobile carriers), and WebRTC only
 * uses it when a direct path fails.
 *
 * TURN needs credentials, and anything in this bundle is public. So they are
 * short-lived and fetched before connecting, see `setTurnServers`.
 *
 * Passed as `rtcConfig.iceServers` rather than trystero's `turnConfig`, which
 * always adds four STUN servers of its own: Firefox slows down at five urls.
 */
const STUN_SERVER: IceServer = { urls: 'stun:stun.cloudflare.com:3478' };
let iceServers: readonly IceServer[] = [STUN_SERVER];

export interface IceServer {
  readonly urls: string | readonly string[];
  readonly username?: string;
  readonly credential?: string;
}

/** Used by every connection opened from now on. */
export function setTurnServers(servers: readonly IceServer[]): void {
  iceServers = [STUN_SERVER, ...servers];
}

/**
 * Trystero derives a "random" 5-relay subset from APP_ID, but that derivation
 * is deterministic - every game this app ever hosts gets the exact same five
 * relays. One of the ones it picked, relay.angor.io, serves a broken
 * self-signed certificate (verified independently of this app), so it's
 * permanently dead weight in that subset. Pin a known-good set explicitly
 * rather than gambling on whatever the hash lands on.
 */
const RELAY_URLS = [
  'wss://relay.damus.io',
  'wss://nos.lol',
  'wss://purplerelay.com',
  'wss://relay02.lnfi.network',
];

export type ConnectionStatus = 'connecting' | 'connected' | 'alone' | 'failed';

/** Prefix on a 'failed' status detail meaning "config-level, never worth retrying." */
export const CONFIG_ERROR_PREFIX = 'config-error: ';

export interface TransportEvents {
  readonly onMessage: (payload: string, fromPeerId: string) => void;
  readonly onPeerJoin: (peerId: string) => void;
  readonly onPeerLeave: (peerId: string) => void;
  readonly onStatus: (status: ConnectionStatus, detail?: string) => void;
}

export interface Transport {
  readonly selfPeerId: string;
  peerIds(): string[];
  /** Broadcast, or send to one peer when `target` is given. */
  send(payload: string, target?: string): void;
  /**
   * Resolves once trystero has actually torn the room down (it sends a
   * leave message and waits ~100ms before evicting its own room-id cache
   * entry). A caller that wants to immediately rejoin the same roomId - as
   * the reconnect logic in GameSession does - must await this first: firing
   * `joinRoom` again before this resolves hands back the exact same cached
   * Room object instead of a fresh one, silently turning "reconnect" into a
   * no-op.
   */
  leave(): Promise<void>;
}

export interface TransportOptions {
  /** Derived from the join code, never the code itself (R-8). */
  readonly roomId: string;
  /**
   * Encrypts the datachannel payloads. The join code is the shared secret the
   * players already exchanged, so it costs nothing to use it.
   */
  readonly password?: string;
  readonly handlers: TransportEvents;
}

/**
 * Join the mesh for one game. Synchronous by design: trystero connects in the
 * background and the caller renders "connecting" until a peer shows up.
 */
export function createTransport(options: TransportOptions): Transport {
  const { handlers } = options;
  let room: Room;
  try {
    room = joinRoom(
      {
        appId: APP_ID,
        relayConfig: { urls: RELAY_URLS },
        rtcConfig: { iceServers: iceServers as RTCIceServer[] },
        ...(options.password === undefined ? {} : { password: options.password }),
      },
      options.roomId,
      {
        onJoinError: (details) => handlers.onStatus('failed', details.error),
      },
    );
  } catch (error) {
    // Unlike onJoinError below (a relay/handshake-level failure, plausibly
    // transient), joinRoom throwing synchronously means the config itself is
    // bad - the same input fails every time. The CONFIG_ERROR_PREFIX marker
    // lets a caller (GameSession's reconnect logic) recognize this and stop
    // retrying instead of hammering a call that can never succeed.
    const message = error instanceof Error ? error.message : String(error);
    handlers.onStatus('failed', `${CONFIG_ERROR_PREFIX}${message}`);
    return offlineTransport(handlers);
  }

  // Payloads are JSON strings rather than structured objects: one encoding
  // decision, in one place, and message size stays something we can reason
  // about when a datachannel starts complaining.
  const action = room.makeAction<string>('dh', {
    onMessage: (data, context) => handlers.onMessage(data, context.peerId),
  });

  room.onPeerJoin = (peerId) => {
    handlers.onPeerJoin(peerId);
    handlers.onStatus('connected');
  };
  room.onPeerLeave = (peerId) => {
    handlers.onPeerLeave(peerId);
    handlers.onStatus(Object.keys(room.getPeers()).length > 0 ? 'connected' : 'alone');
  };

  handlers.onStatus('connecting');

  return {
    selfPeerId: selfId,
    peerIds: () => Object.keys(room.getPeers()),
    send: (payload, target) => {
      // Fire and forget: a failed send is recovered by the next vector
      // exchange, so there is nothing useful to do with the rejection here.
      void action.send(payload, target === undefined ? undefined : { target }).catch(() => {
        /* the sync loop retries */
      });
    },
    leave: () => room.leave(),
  };
}

/** Stand-in used when the relay cannot be reached, so callers need no null checks. */
function offlineTransport(handlers: TransportEvents): Transport {
  return {
    selfPeerId: selfId,
    peerIds: () => [],
    send: () => {
      handlers.onStatus('failed', 'not connected');
    },
    leave: () => Promise.resolve(),
  };
}

/**
 * No network at all, by design rather than by failure - for a solo game,
 * where the only "peer" is a local, unteamed auto-dealer sharing this same
 * device and log. Reports 'connected' immediately and stays there: unlike
 * {@link offlineTransport} (a relay that couldn't be reached), there is
 * nothing wrong here to recover from, so nothing about status or send
 * should ever look like an error.
 */
export function createLocalTransport(options: TransportOptions): Transport {
  options.handlers.onStatus('connected');
  return {
    selfPeerId: selfId,
    peerIds: () => [],
    send: () => undefined,
    leave: () => Promise.resolve(),
  };
}
