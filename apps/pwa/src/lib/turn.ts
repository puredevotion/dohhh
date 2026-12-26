import { setTurnServers, type IceServer } from '@dohhh/net';

const CACHE_KEY = 'dohhh.turn.v1';

/**
 * Get the relay logins before connecting (see functions/turn.ts). Falls back to
 * the last ones that arrived, so one failed request does not cost the relay.
 */
export async function loadTurnServers(): Promise<void> {
  try {
    const answer = await fetch('./turn', { signal: AbortSignal.timeout(3_000) });
    if (!answer.ok) throw new Error(`/turn answered ${answer.status}`);
    const servers = (await answer.json()) as IceServer[];
    setTurnServers(servers);
    globalThis.localStorage?.setItem(CACHE_KEY, JSON.stringify(servers));
  } catch {
    try {
      const cached = globalThis.localStorage?.getItem(CACHE_KEY);
      if (cached) setTurnServers(JSON.parse(cached) as IceServer[]);
    } catch {
      /* storage blocked: direct connections still work */
    }
  }
}
