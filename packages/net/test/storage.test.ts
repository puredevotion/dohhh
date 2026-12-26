import { describe, expect, it } from 'vitest';

import { forgetOtherGames, loadEvents, memoryStore, saveEvents, webStore } from '../src/storage.js';

describe('storage', () => {
  it('reads back a write that did not fit, not the older stored value', () => {
    const data = new Map([['k', 'old']]);
    let full = true;
    const store = webStore({
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => {
        if (full) throw new Error('quota');
        data.set(key, value);
      },
      removeItem: (key) => void data.delete(key),
      key: (index) => [...data.keys()][index] ?? null,
      length: 1,
    });
    store.set('k', 'new');
    expect(store.get('k')).toBe('new');

    full = false;
    store.set('k', 'newer');
    expect(store.get('k')).toBe('newer');
    expect(data.get('k')).toBe('newer');
  });

  it('forgets every game but the one being played', () => {
    const store = memoryStore();
    store.set('dohhh.identity.v1', 'me');
    saveEvents(store, 'game_old', []);
    saveEvents(store, 'game_now', []);
    forgetOtherGames(store, 'game_now');
    expect(store.keys().sort()).toEqual(['dohhh.game.game_now.v1', 'dohhh.identity.v1']);
    expect(loadEvents(store, 'game_old')).toEqual([]);
  });
});
