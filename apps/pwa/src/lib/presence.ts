import type { PlayerId } from '@dohhh/engine';
import type { SessionSnapshot } from '@dohhh/net';

/**
 * Whether a player's phone is in touch, directly or through another phone:
 * events travel that way too. Good for telling people what is going on, never
 * for deciding a rule - phones can disagree about it.
 */
export function isConnected(snapshot: SessionSnapshot, me: PlayerId, player: PlayerId): boolean {
  return (
    player === me ||
    snapshot.peers.some((peer) => peer.player === player || peer.sees.includes(player))
  );
}
