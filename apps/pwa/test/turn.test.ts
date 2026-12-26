import { afterEach, expect, it, vi } from 'vitest';

import { onRequestGet } from '../functions/turn.js';

const setTurnServers = vi.hoisted(() => vi.fn());
vi.mock('@dohhh/net', () => ({ setTurnServers }));

const env = {
  TURN_USERNAME: 'eu',
  TURN_PASSWORD: 'ep',
  METERED_TURN_USERNAME: 'mu',
  METERED_TURN_PASSWORD: 'mp',
};
const request = (site = 'same-origin') => new Request('https://x/turn', { headers: { 'Sec-Fetch-Site': site } });

afterEach(() => vi.unstubAllGlobals());

it('offers both providers, so either can stand in for the other', async () => {
  const servers = (await onRequestGet({ env, request: request() }).json()) as { urls: string }[];
  expect(servers).toEqual([
    { urls: 'turn:free.expressturn.com:3478', username: 'eu', credential: 'ep' },
    { urls: 'turns:global.relay.metered.ca:443?transport=tcp', username: 'mu', credential: 'mp' },
  ]);
});

it('still offers one when the other is not set up, and says so when neither is', async () => {
  const one = onRequestGet({ env: { TURN_USERNAME: 'eu', TURN_PASSWORD: 'ep' }, request: request() });
  expect(await one.json()).toHaveLength(1);
  expect(onRequestGet({ env: {}, request: request() }).status).toBe(503);
  expect(onRequestGet({ env, request: request('cross-site') }).status).toBe(403);
});

it('reuses the last logins when the request fails', async () => {
  const { loadTurnServers } = await import('../src/lib/turn.js');
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  });
  const servers = [{ urls: 'turn:x', username: 'u', credential: 'c' }];
  vi.stubGlobal('fetch', async () => Response.json(servers));
  await loadTurnServers();
  vi.stubGlobal('fetch', async () => new Response(null, { status: 500 }));
  await loadTurnServers();
  expect(setTurnServers).toHaveBeenCalledTimes(2);
  expect(setTurnServers).toHaveBeenLastCalledWith(servers);
});
