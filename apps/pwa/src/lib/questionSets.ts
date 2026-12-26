import { parseQuestionSet, setHash, type QuestionSet } from '@dohhh/engine';
import { create } from 'zustand';

/**
 * The question sets on this device, in IndexedDB: localStorage stops at about
 * 5 MB for the whole app, and the browser can be asked not to clear this.
 */
const STORE = 'sets';

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('dohhh', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore(STORE, { keyPath: 'id' });
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const transaction = db.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      // Wait for the commit, not the request: only then is the set really saved.
      transaction.oncomplete = () => {
        db.close();
        resolve(request.result);
      };
      transaction.onabort = () => {
        db.close();
        reject(transaction.error);
      };
    };
  });
}

interface SetsState {
  readonly sets: readonly QuestionSet[];
  readonly loaded: boolean;
  /** Whether the browser promised not to clear these on its own. Null while unknown. */
  readonly persisted: boolean | null;
  /** True when the last save or load failed. What is on screen is then not on disk. */
  readonly failed: boolean;
  load: () => Promise<void>;
  save: (set: QuestionSet) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

const byName = (a: QuestionSet, b: QuestionSet): number => a.name.localeCompare(b.name);

export const useSets = create<SetsState>((set, get) => ({
  sets: [],
  loaded: false,
  persisted: null,
  failed: false,

  load: async () => {
    if (get().loaded) return;
    try {
      const stored = await run<unknown[]>('readonly', (store) => store.getAll());
      const sets = stored.map(parseQuestionSet).filter((s) => s !== null);
      // Anything saved while this was loading is newer.
      const newer = get().sets;
      const older = sets.filter((s) => !newer.some((n) => n.id === s.id));
      set({ sets: [...older, ...newer].sort(byName), loaded: true });
    } catch {
      set({ loaded: true, failed: true });
    }
    set({ persisted: (await navigator.storage?.persisted?.().catch(() => false)) ?? false });
  },

  save: async (saved) => {
    set({ sets: [...get().sets.filter((s) => s.id !== saved.id), saved].sort(byName) });
    try {
      await run('readwrite', (store) => store.put(saved));
      set({ failed: false });
    } catch {
      set({ failed: true });
    }
    if (get().persisted !== true) {
      set({ persisted: (await navigator.storage?.persist?.().catch(() => false)) ?? false });
    }
  },

  remove: async (id) => {
    try {
      await run('readwrite', (store) => store.delete(id));
      set({ sets: get().sets.filter((s) => s.id !== id) });
    } catch {
      set({ failed: true });
    }
  },
}));

export async function findOwnSet(hash: string): Promise<QuestionSet | undefined> {
  await useSets.getState().load();
  return useSets.getState().sets.find((s) => setHash(s) === hash);
}

/**
 * Hand the set to the phone's share menu, or download it. A text file, because
 * phones refuse to share .json files.
 */
export async function exportSet(set: QuestionSet): Promise<void> {
  const name = `${set.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'questions'}.dohhh.txt`;
  const file = new File([JSON.stringify(set, null, 1)], name, { type: 'text/plain' });
  if (navigator.canShare?.({ files: [file] }) === true) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
    }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

const MAX_FILE_BYTES = 10_000_000;

export async function readSetFile(file: File): Promise<QuestionSet | null> {
  if (file.size > MAX_FILE_BYTES) return null;
  try {
    return parseQuestionSet(JSON.parse(await file.text()));
  } catch {
    return null;
  }
}
