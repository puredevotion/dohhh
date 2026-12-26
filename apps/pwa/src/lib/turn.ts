import { setTurnServers, type IceServer } from '@dohhh/net';

/**
 * Fetch relay credentials before connecting (see functions/turn.ts). Never
 * fails: without them the game still works wherever a direct connection does.
 */
export async function loadTurnServers(): Promise<void> {
  try {
    const answer = await fetch('./turn', { signal: AbortSignal.timeout(3_000) });
    if (answer.ok) setTurnServers((await answer.json()) as IceServer[]);
  } catch {
    /* offline, or a host without the function */
  }
}
