import type { GameId, Identity, SignedEvent } from '@dohhh/engine';

/**
 * Persistence, abstracted so tests need no browser. Everything stored is local to the device - there is nowhere else for
 * it to go.
 */
export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
  keys(): string[];
}

const IDENTITY_KEY = 'dohhh.identity.v1';
const GAME_PREFIX = 'dohhh.game.';
const gameKey = (gameId: GameId): string => `${GAME_PREFIX}${gameId}.v1`;

// Ed25519 keys are 32 raw bytes, hex-encoded; the player id is `dh_` plus 12
// lowercase base32 characters (see identity.ts). Checking `typeof === 'string'`
// alone lets a truncated or corrupted secretKey through the one boundary
// meant to catch it - it would then reach signing code deep in the engine,
// where the failure is a confusing crash instead of a clean "reset your
// identity."
const HEX_64 = /^[0-9a-f]{64}$/;
const PLAYER_ID = /^dh_[a-z2-7]{12}$/;

export function loadIdentity(store: KeyValueStore): Identity | null {
  const raw = store.get(IDENTITY_KEY);
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<Identity>;
    if (
      typeof parsed.id !== 'string' ||
      typeof parsed.username !== 'string' ||
      typeof parsed.publicKey !== 'string' ||
      typeof parsed.secretKey !== 'string' ||
      !PLAYER_ID.test(parsed.id) ||
      !HEX_64.test(parsed.publicKey) ||
      !HEX_64.test(parsed.secretKey)
    ) {
      return null;
    }
    return parsed as Identity;
  } catch {
    return null;
  }
}

export function saveIdentity(store: KeyValueStore, identity: Identity): void {
  store.set(IDENTITY_KEY, JSON.stringify(identity));
}

/**
 * A game is its log, so saving the log is saving the game. Reloading the tab
 * mid-round rejoins where it left off, and the peers backfill anything missed.
 */
export function loadEvents(store: KeyValueStore, gameId: GameId): SignedEvent[] {
  const raw = store.get(gameKey(gameId));
  if (raw === null) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as SignedEvent[]) : [];
  } catch {
    return [];
  }
}

export function saveEvents(store: KeyValueStore, gameId: GameId, events: readonly SignedEvent[]): void {
  store.set(gameKey(gameId), JSON.stringify(events));
}

/** Only the last game can be resumed, and browsers cap storage at about 5 MB. */
export function forgetOtherGames(store: KeyValueStore, keep: GameId): void {
  for (const key of store.keys()) {
    if (key.startsWith(GAME_PREFIX) && key !== gameKey(keep)) store.remove(key);
  }
}

/** In-memory store, for tests and for a browser with storage blocked. */
export function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    get: (key) => map.get(key) ?? null,
    set: (key, value) => {
      map.set(key, value);
    },
    remove: (key) => {
      map.delete(key);
    },
    keys: () => [...map.keys()],
  };
}

/**
 * Wraps a Storage-like object so a browser in private mode - where every write
 * throws - degrades to memory instead of crashing on startup.
 *
 * `onDegraded` fires the first time any operation actually falls back to the
 * in-memory store. Without it, this degradation is a one-way trapdoor no
 * caller can observe: nothing you do survives a reload from that point on,
 * and nothing ever told the player that. It fires once per store instance
 * rather than on every single fallback - a UI banner that re-renders on
 * every keystroke because a warning keeps re-firing is its own bug.
 */
export function webStore(
  storage: {
    getItem(k: string): string | null;
    setItem(k: string, v: string): void;
    removeItem(k: string): void;
    key(index: number): string | null;
    readonly length: number;
  },
  onDegraded?: () => void,
): KeyValueStore {
  const fallback = memoryStore();
  let warned = false;
  const degrade = (): void => {
    if (warned) return;
    warned = true;
    onDegraded?.();
  };
  return {
    get: (key) => {
      // A write that did not fit is newer than whatever storage still holds.
      const unsaved = fallback.get(key);
      if (unsaved !== null) return unsaved;
      try {
        return storage.getItem(key);
      } catch {
        degrade();
        return null;
      }
    },
    set: (key, value) => {
      try {
        storage.setItem(key, value);
        fallback.remove(key);
      } catch {
        degrade();
        fallback.set(key, value);
      }
    },
    remove: (key) => {
      fallback.remove(key);
      try {
        storage.removeItem(key);
      } catch {
        degrade();
      }
    },
    keys: () => {
      try {
        return Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? '');
      } catch {
        return [];
      }
    },
  };
}
