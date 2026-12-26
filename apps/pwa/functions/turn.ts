/**
 * `GET /turn`: the relay logins, as a Cloudflare Pages Function.
 *
 * Two independent providers, so a browser can use either when the other is down:
 * UDP through one and TLS on port 443 through the other, for networks that block
 * one of the two. One url each, because Firefox slows down at five.
 *
 * The logins live in Pages secrets, which keeps them out of git. They are not
 * hidden from players: a browser needs them to connect.
 */
interface Env {
  readonly TURN_USERNAME?: string;
  readonly TURN_PASSWORD?: string;
  readonly METERED_TURN_USERNAME?: string;
  readonly METERED_TURN_PASSWORD?: string;
}

export function onRequestGet({ env, request }: { env: Env; request: Request }): Response {
  // Stops other sites from using this in a browser. A script can fake the header.
  const site = request.headers.get('Sec-Fetch-Site');
  if (site !== null && site !== 'same-origin') return new Response(null, { status: 403 });

  const servers = [
    {
      urls: 'turn:free.expressturn.com:3478',
      username: env.TURN_USERNAME,
      credential: env.TURN_PASSWORD,
    },
    {
      urls: 'turns:global.relay.metered.ca:443?transport=tcp',
      username: env.METERED_TURN_USERNAME,
      credential: env.METERED_TURN_PASSWORD,
    },
  ].filter((server) => server.username && server.credential);

  if (servers.length === 0) return new Response(null, { status: 503 });
  return Response.json(servers, { headers: { 'Cache-Control': 'no-store' } });
}
