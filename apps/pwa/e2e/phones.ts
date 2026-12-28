import type { Browser, Page, WebSocketRoute } from '@playwright/test';

/**
 * Several phones at one table, without the outside world: the phones find each
 * other through a relay inside the test, and then talk over real WebRTC on the
 * loopback interface. Everything but the public relays is what ships.
 */

interface Filter {
  readonly kinds?: readonly number[];
  readonly since?: number;
  readonly '#x'?: readonly string[];
}
interface NostrEvent {
  readonly id: string;
  readonly kind: number;
  readonly created_at: number;
  readonly tags: readonly (readonly string[])[];
}

/** The part of a Nostr relay that peer discovery uses: pass each event on to whoever subscribed to it. */
export class Relay {
  private subscriptions: { ws: WebSocketRoute; id: string; filters: readonly Filter[] }[] = [];

  readonly attach = (ws: WebSocketRoute): void => {
    ws.onMessage((raw) => {
      const [type, ...rest] = JSON.parse(String(raw)) as [string, ...unknown[]];
      if (type === 'REQ') {
        const [id, ...filters] = rest as [string, ...Filter[]];
        this.drop(ws, id);
        this.subscriptions.push({ ws, id, filters });
        ws.send(JSON.stringify(['EOSE', id]));
      } else if (type === 'CLOSE') {
        this.drop(ws, rest[0] as string);
      } else if (type === 'EVENT') {
        const event = rest[0] as NostrEvent;
        ws.send(JSON.stringify(['OK', event.id, true, '']));
        for (const { ws: to, id, filters } of this.subscriptions) {
          if (filters.some((filter) => matches(filter, event))) to.send(JSON.stringify(['EVENT', id, event]));
        }
      }
    });
    ws.onClose(() => this.drop(ws));
  };

  private drop(ws: WebSocketRoute, id?: string): void {
    this.subscriptions = this.subscriptions.filter((s) => s.ws !== ws || (id !== undefined && s.id !== id));
  }
}

function matches(filter: Filter, event: NostrEvent): boolean {
  if (filter.kinds !== undefined && !filter.kinds.includes(event.kind)) return false;
  if (filter.since !== undefined && event.created_at < filter.since) return false;
  const topics = filter['#x'];
  return topics === undefined || event.tags.some(([name, value]) => name === 'x' && topics.includes(value ?? ''));
}

/** A phone that has never opened the app, on `path`. */
export async function newPhone(browser: Browser, relay: Relay, path = '/'): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    // A service worker would open its own connections, past the relay above.
    serviceWorkers: 'block',
  });
  await context.routeWebSocket(/^wss:/, relay.attach);
  const page = await context.newPage();
  await page.goto(path);
  return page;
}

export const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });

/** What the QR code on the host's screen says. */
export async function inviteLink(host: Page): Promise<string> {
  const last = JSON.parse((await host.evaluate(() => localStorage.getItem('dohhh.lastGame.v1'))) ?? '{}');
  const protocol = await host.evaluate((id) => {
    const log = JSON.parse(localStorage.getItem(`dohhh.game.${id}.v1`) ?? '[]') as { v: number }[];
    return log[0]?.v;
  }, last.gameId as string);
  return `/#/join?t=dh1.${last.gameId}.${last.joinCode}.${last.packHash.slice(0, 16)}.p${protocol}`;
}
