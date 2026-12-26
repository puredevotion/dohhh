import { afterEach, expect, it, vi } from 'vitest';

import { onRequestGet } from '../functions/turn.js';

const env = { TURN_KEY_ID: 'id', TURN_KEY_API_TOKEN: 'secret' };
const request = (site?: string) =>
  new Request('https://x/turn', site === undefined ? {} : { headers: { 'Sec-Fetch-Site': site } });

afterEach(() => vi.unstubAllGlobals());

it('hands out short-lived credentials and never the key', async () => {
  const turn = 'turn.cloudflare.com';
  vi.stubGlobal('fetch', async () =>
    Response.json({
      iceServers: [
        { urls: ['stun:stun.cloudflare.com:3478'] },
        {
          urls: [`turn:${turn}:3478?transport=udp`, `turn:${turn}:80?transport=tcp`, `turns:${turn}:443?transport=tcp`],
          username: 'u',
          credential: 'c',
        },
      ],
    }),
  );
  const answer = await onRequestGet({ env, request: request('same-origin') });
  expect(await answer.json()).toEqual([
    { urls: [`turn:${turn}:3478?transport=udp`, `turns:${turn}:443?transport=tcp`], username: 'u', credential: 'c' },
  ]);
});

it('refuses other sites, and says so when it is not set up', async () => {
  expect((await onRequestGet({ env, request: request('cross-site') })).status).toBe(403);
  expect((await onRequestGet({ env: {}, request: request() })).status).toBe(503);
});
