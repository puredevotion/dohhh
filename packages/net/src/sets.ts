import {
  parseQuestionSet,
  randomJoinCode,
  roomIdFromJoinCode,
  setHash,
  type QuestionSet,
} from '@dohhh/engine';

import { createTransport, type Transport } from './transport.js';

/**
 * Moving a question set between phones: in parts, because a full set is too big
 * for one message, and checked against its hash, because anyone can send anything.
 */
export type SetMessage =
  | { readonly t: 'set-want'; readonly hash: string }
  | {
      readonly t: 'set-part';
      readonly hash: string;
      readonly index: number;
      readonly total: number;
      readonly data: string;
    };

const PART_LENGTH = 40_000;
/** 4 million characters: well above a full set of 500 long questions. */
const MAX_PARTS = 100;

export function splitSet(set: QuestionSet): SetMessage[] {
  const text = JSON.stringify(set);
  const hash = setHash(set);
  const total = Math.ceil(text.length / PART_LENGTH);
  return Array.from({ length: total }, (_, index) => ({
    t: 'set-part',
    hash,
    index,
    total,
    data: text.slice(index * PART_LENGTH, (index + 1) * PART_LENGTH),
  }));
}

export function isSetMessage(value: unknown): value is SetMessage {
  if (typeof value !== 'object' || value === null) return false;
  const m = value as Record<string, unknown>;
  if (typeof m.hash !== 'string') return false;
  if (m.t === 'set-want') return true;
  return (
    m.t === 'set-part' &&
    Number.isInteger(m.index) &&
    Number.isInteger(m.total) &&
    (m.total as number) >= 1 &&
    (m.total as number) <= MAX_PARTS &&
    (m.index as number) >= 0 &&
    (m.index as number) < (m.total as number) &&
    typeof m.data === 'string' &&
    m.data.length <= PART_LENGTH
  );
}

/** Puts the parts of one set back together, from one sender. */
export class SetCollector {
  private parts = new Map<number, string>();

  /** The finished set, `'broken'` when what arrived is not a valid set, or null while parts are missing. */
  add(part: Extract<SetMessage, { t: 'set-part' }>): QuestionSet | 'broken' | null {
    this.parts.set(part.index, part.data);
    if (this.parts.size < part.total) return null;
    const text = Array.from({ length: part.total }, (_, i) => this.parts.get(i) ?? '').join('');
    this.parts = new Map();
    try {
      const set = parseQuestionSet(JSON.parse(text));
      return set !== null && setHash(set) === part.hash ? set : 'broken';
    } catch {
      return 'broken';
    }
  }
}

export interface SharedSet {
  /** Four words the other phone needs. */
  readonly code: string;
  readonly stop: () => Promise<void>;
}

/** Offer a set to whoever enters the code, until `stop`. */
export function shareSet(options: {
  readonly set: QuestionSet;
  /** Called each time a phone confirms it has the whole set. */
  readonly onReceived?: () => void;
  readonly onFailed?: () => void;
  readonly makeTransport?: typeof createTransport;
}): SharedSet {
  const code = randomJoinCode();
  const parts = splitSet(options.set).map((part) => JSON.stringify(part));
  const hash = setHash(options.set);
  const transport: Transport = (options.makeTransport ?? createTransport)({
    roomId: roomIdFromJoinCode(code),
    password: code,
    handlers: {
      onMessage: (payload, from) => {
        const message = parse(payload);
        if (message?.t !== 'set-want') return;
        // An empty hash asks for the set; its real hash says it arrived.
        if (message.hash === '') for (const part of parts) transport.send(part, from);
        else if (message.hash === hash) options.onReceived?.();
      },
      onPeerJoin: () => undefined,
      onPeerLeave: () => undefined,
      onStatus: (status) => {
        if (status === 'failed') options.onFailed?.();
      },
    },
  });
  return { code, stop: () => transport.leave() };
}

/** Fetch the set somebody is sharing. Null when nobody answers, or on abort. */
export function fetchSharedSet(options: {
  readonly code: string;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly makeTransport?: typeof createTransport;
}): Promise<QuestionSet | null> {
  return new Promise((resolve) => {
    const collectors = new Map<string, SetCollector>();
    let settled = false;
    let transport: Transport | null = null;
    const finish = (set: QuestionSet | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
      void Promise.resolve(transport?.leave())
        .catch(() => undefined)
        .then(() => resolve(set));
    };
    const onAbort = (): void => finish(null);
    const timer = setTimeout(onAbort, options.timeoutMs ?? 60_000);
    const send = (hash: string, to: string): void =>
      transport?.send(JSON.stringify({ t: 'set-want', hash } satisfies SetMessage), to);

    transport = (options.makeTransport ?? createTransport)({
      roomId: roomIdFromJoinCode(options.code),
      password: options.code,
      handlers: {
        onMessage: (payload, from) => {
          const message = parse(payload);
          if (settled || message?.t !== 'set-part') return;
          const collector = collectors.get(from) ?? new SetCollector();
          collectors.set(from, collector);
          const set = collector.add(message);
          if (set === null) return;
          if (set === 'broken') return finish(null);
          send(message.hash, from);
          finish(set);
        },
        // Deferred: a peer can join before `transport` is assigned.
        onPeerJoin: (peerId) => queueMicrotask(() => send('', peerId)),
        onPeerLeave: (peerId) => void collectors.delete(peerId),
        onStatus: (status) => {
          if (status === 'failed') finish(null);
        },
      },
    });
    if (settled) void transport.leave();
    options.signal?.addEventListener('abort', onAbort);
    if (options.signal?.aborted) onAbort();
  });
}

function parse(payload: string): SetMessage | null {
  try {
    const value: unknown = JSON.parse(payload);
    return isSetMessage(value) ? value : null;
  } catch {
    return null;
  }
}
