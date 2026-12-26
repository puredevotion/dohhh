/**
 * `GET /turn`: short-lived TURN credentials, as a Cloudflare Pages Function.
 *
 * The one thing the static app cannot do itself is keep a secret. The key stays
 * here; a browser only ever sees credentials that expire. No game data passes
 * through this, and without the two secrets it answers 503 and the app plays on
 * with direct connections only.
 */
interface Env {
  readonly TURN_KEY_ID?: string;
  readonly TURN_KEY_API_TOKEN?: string;
}

interface IceServer {
  readonly urls: string[];
  readonly username?: string;
  readonly credential?: string;
}

/** Longer than a quiz night: a page keeps using what it fetched when its game opened. */
const TTL_SECONDS = 12 * 60 * 60;

export async function onRequestGet({ env, request }: { env: Env; request: Request }): Promise<Response> {
  // Stops other sites from using this in a browser. A script can still fake the
  // header, which is why the credentials expire.
  const site = request.headers.get('Sec-Fetch-Site');
  if (site !== null && site !== 'same-origin') return new Response(null, { status: 403 });
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return new Response(null, { status: 503 });

  const answer = await fetch(
    `https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ttl: TTL_SECONDS }),
    },
  );
  if (!answer.ok) return new Response(null, { status: 502 });

  const { iceServers } = (await answer.json()) as { iceServers: IceServer[] };
  // One UDP path and one that looks like HTTPS for strict networks. The full
  // list is long enough to slow down Firefox.
  const servers = iceServers
    .filter((server) => server.credential !== undefined)
    .map((server) => ({
      ...server,
      urls: server.urls.filter((url) => /^turn:.*:3478\?transport=udp$|^turns:.*:443\?/.test(url)),
    }));
  return Response.json(servers, { headers: { 'Cache-Control': 'no-store' } });
}
