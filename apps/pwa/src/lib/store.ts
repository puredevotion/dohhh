import {
  announce,
  announceRematch,
  answerTurn,
  callTimeout,
  chooseCategory,
  chooseDifficulty,
  createGame,
  createIdentity,
  drawTurn,
  EventLog,
  joinTeam as joinTeamEvent,
  kickPlayer as kickPlayerEvent,
  leaveTeam as leaveTeamEvent,
  makeEvent,
  MAX_SEEN,
  openTeam,
  PACK_HASHES,
  setRoomLocked as setRoomLockedEvent,
  startGame,
  teamOf,
  turnPhase,
  withUsername,
  type CategoryId,
  type ContentPack,
  type Difficulty,
  type GameId,
  type GameMode,
  type GameState,
  type Identity,
  type Locale,
  type PlayerId,
  type QuestionId,
  type QuestionSet,
  type QuizEventBody,
  type RulesConfig,
  type SignedEvent,
  type Team,
  type TeamId,
} from '@dohhh/engine';
import {
  buildTicket,
  checkTicket,
  createLocalTransport,
  discoverGame,
  forgetOtherGames,
  GameSession,
  loadEvents,
  loadIdentity,
  saveEvents,
  saveIdentity,
  TICKET_VERSION,
  webStore,
  type JoinTicket,
  type SessionSnapshot,
} from '@dohhh/net';
import { create } from 'zustand';

import { i18n } from './i18n.js';
import { loadPack, localeForHash } from './packs.js';
import { findOwnSet } from './questionSets.js';
import { enterGame, navigate } from './router.js';
import { loadTurnServers } from './turn.js';

const LAST_GAME_KEY = 'dohhh.lastGame.v1';
const LOCALE_KEY = 'dohhh.locale.v1';

/**
 * A legible stand-in for "do these two phones have the same build" - the
 * actual match is still enforced by the join protocol's full pack hash
 * (PACK_HASHES), which refuses a peer on a different question pack anyway.
 * A hash prefix answered the same question but wasn't eyeballable; a build
 * timestamp is both comparable at a glance and sorts the way you'd expect.
 * YYMDHHii, e.g. 268242022 for 2026-08-24 20:22 - fixed to UTC (not the
 * device's local zone) so two phones in different timezones still show the
 * identical string for the identical build. Month is unpadded by design.
 */
export function buildVersionLabel(): string {
  const d = new Date(__BUILD_TIME__);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  return [
    pad2(d.getUTCFullYear() % 100),
    String(d.getUTCMonth() + 1),
    pad2(d.getUTCDate()),
    pad2(d.getUTCHours()),
    pad2(d.getUTCMinutes()),
  ].join('');
}
/** How long the solo dealer waits before dealing the next question - exported so Play.tsx's countdown matches it exactly. */
export const SOLO_DEAL_DELAY_MS = 20_000;
/**
 * Purely local, purely cosmetic: a label for *this device*, distinct from
 * the player's username. The hash (identity.id) is what every signature and
 * team membership actually resolves to and never changes - this just gives
 * a human something friendlier to look at than a hash when they own more
 * than one device. Never touches the engine, never leaves this device,
 * never rides in an event.
 */
const DEVICE_LABEL_KEY = 'dohhh.deviceLabel.v1';

interface LastGame {
  readonly gameId: GameId;
  readonly joinCode: string;
  /** True for a solo game, so a resume knows to skip the network entirely. */
  readonly solo?: boolean;
  /** Which question pack the game uses. Absent in games saved by older builds. */
  readonly packHash?: string;
  /** When it was last opened. Absent in games saved by older builds. */
  readonly at?: number;
}

const DAY_MS = 86_400_000;

/**
 * Whether there is a game to go back to, without connecting: `recent` is one
 * from the last day, so most likely the one being played right now.
 *
 * Does not require a cached event log. That is only written once a connection
 * has delivered real state, which a joiner may never have reached if it dropped
 * early, and `resume()` reconnects regardless.
 */
export function savedGame(): 'recent' | 'old' | null {
  try {
    const raw = globalThis.localStorage?.getItem(LAST_GAME_KEY);
    if (raw == null) return null;
    const last = JSON.parse(raw) as Partial<LastGame>;
    if (typeof last.gameId !== 'string') return null;
    return Date.now() - (last.at ?? 0) < DAY_MS ? 'recent' : 'old';
  } catch {
    return null;
  }
}

/**
 * The teams a rematch starts with. Both sides of the hand-over compute this from
 * the same finished game, so a position in it means the same team on every phone.
 */
const teamsForRematch = (state: GameState): Team[] =>
  state.teams.filter((team) => state.scores[team.id] !== undefined && team.memberIds.length > 0);

export interface AppState {
  readonly identity: Identity | null;
  readonly session: GameSession | null;
  readonly snapshot: SessionSnapshot | null;
  /** Non-null while a network operation is in flight, with a message to show. */
  readonly busy: string | null;
  readonly error: string | null;
  /** A friendly stand-in for the device hash, set locally, shown nowhere else. */
  readonly deviceLabel: string | null;
  /** True once persistent storage has failed and silently degraded to memory-only. */
  readonly storageDegraded: boolean;
  /**
   * The language this player reads, questions included. A new game is created with
   * this language's pack; what others read is up to their own setting.
   */
  readonly locale: Locale;

  signUp: (username: string) => void;
  rename: (username: string) => void;
  renameDevice: (label: string) => void;
  setLocale: (locale: Locale) => void;
  host: (name: string, rules: Partial<RulesConfig>, mode?: GameMode) => Promise<void>;
  /**
   * A solo game against a local auto-dealer: no network, no lobby, no
   * second human. The "opponent" is an unteamed, ephemeral identity that
   * deals and reveals categories the instant it's asked to - it never joins
   * a team and never answers, so the human always bets and answers alone.
   */
  hostSolo: (rules: Partial<RulesConfig>) => Promise<void>;
  /** Skips the dealer's between-turns wait and deals the next question immediately. A no-op outside a solo game's dealing pause. */
  continueSolo: () => void;
  joinByCode: (code: string) => Promise<void>;
  joinByTicket: (ticket: JoinTicket) => Promise<void>;
  /** Give up on a join in progress, so a late answer cannot replace whatever comes next. */
  cancelJoin: () => void;
  resume: () => Promise<boolean>;
  /** Out of the game, and back to the home screen. An unfinished game can still be resumed. */
  leave: () => void;
  /** After a finished game: open the next one with the same teams, or join the one already open. */
  playAgain: () => Promise<void>;
  dismissError: () => void;

  /** Open a team, and sit in it when not on a team yet. */
  addTeam: (name: string) => void;
  sitWith: (teamId: TeamId) => void;
  leaveCurrentTeam: (teamId: TeamId) => void;
  setRoomLocked: (locked: boolean) => void;
  kickPlayer: (targetId: PlayerId) => void;
  begin: () => void;
  deal: () => void;
  pickCategory: (categoryId: CategoryId) => void;
  bet: (difficulty: Difficulty) => void;
  answer: (chosenIndex: number) => void;
  callTime: () => void;

  /** Any pub quiz step, see quiz.ts in the engine. */
  quiz: (body: QuizEventBody) => void;
  /** Use one of this phone's own sets in the quiz. */
  chooseOwnSet: (set: QuestionSet) => void;
  /** Hand the quiz master role to someone, or take it. */
  appointQuizMaster: (targetId: PlayerId) => void;
  /** Remember that this quiz master looked at a question, to warn the next one. */
  lookAt: (questionId: QuestionId) => void;
}

/**
 * One store, and it is deliberately thin: it owns the identity, the session and
 * nothing else. Every rule question ("may I answer?", "who deals?") is answered
 * by an engine selector against the reduced state, never by a flag kept here -
 * two sources of truth in a system with no server is how peers start
 * disagreeing.
 */
export const useApp = create<AppState>((set, get) => {
  const store = webStore(
    globalThis.localStorage ?? {
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
      key: () => null,
      length: 0,
    },
    () => set({ storageDegraded: true }),
  );

  /**
   * Become a player as soon as that is possible, and take the seat kept from the
   * previous game, if any.
   *
   * An announcement signed before `game/created` has arrived can sort ahead of
   * it, and the reducer then rejects it for good: it folds the log once, top to
   * bottom. So wait for the game, however long that takes. The same goes for a
   * locked room: announce again once the host has opened it.
   */
  const enter = (session: GameSession, identity: Identity, seat?: number): void => {
    let mayAnnounce = true;
    let keptSeat = seat;
    session.subscribe(({ state }) => {
      if (state === null || !session.readyToSign) return;
      if (state.players[identity.id] === undefined) {
        if (state.locked) mayAnnounce = true;
        else if (mayAnnounce) {
          mayAnnounce = false;
          session.commit(announce(session.log, identity));
        }
        return;
      }
      if (keptSeat === undefined) return;
      const team = state.teams[keptSeat];
      keptSeat = undefined;
      if (team !== undefined && state.phase === 'lobby' && teamOf(state, identity.id) === undefined) {
        session.commit(joinTeamEvent(session.log, identity, team.id));
      }
    });
  };

  const attach = (session: GameSession, last: LastGame): void => {
    // The reducer already records *why* it dropped an event (`state.rejected`)
    // - nothing ever read it, which is exactly how a silently-dropped
    // team/created event went unnoticed until someone hit it live. Logging
    // each newly-seen rejection is cheap and turns "the team never showed up"
    // into a console line naming the event and the reason.
    const loggedRejections = new Set<string>();
    let savedSize = -1;
    let setHash = '';
    lookedAt.clear();
    forgetOtherGames(store, last.gameId);
    session.subscribe((snapshot) => {
      set({ snapshot });
      for (const { id, reason } of snapshot.state?.rejected ?? []) {
        if (loggedRejections.has(id)) continue;
        loggedRejections.add(id);
        console.warn(`[dohhh] event ${id} rejected: ${reason}`);
      }
      // A game is its log, so persisting the log is persisting the game:
      // reloading the tab mid-round rejoins and the peers backfill the rest.
      if (snapshot.state !== null && snapshot.logSize !== savedSize) {
        savedSize = snapshot.logSize;
        saveEvents(store, last.gameId, session.log.events);
      }
      // Fetch the quiz's questions as soon as they are chosen, before the first
      // one is asked. This phone may be where they came from, before a reload.
      const chosen = snapshot.state?.quiz?.setHash ?? '';
      if (chosen !== setHash) {
        setHash = chosen;
        if (chosen !== '' && localeForHash(chosen) === undefined) {
          void findOwnSet(chosen).then((own) => {
            if (own !== undefined) session.addSet(own);
            else session.wantSet(chosen);
          });
        }
      }
    });
    store.set(LAST_GAME_KEY, JSON.stringify({ ...last, at: Date.now() }));
    set({ session, snapshot: session.snapshot(), busy: null, error: null });
  };

  /**
   * The solo "opponent": an unteamed identity that deals and reveals a
   * category, so a solo player is never left waiting on a peer who doesn't
   * exist. It never joins a team and never answers - the reducer's existing
   * "the acting team cannot draw or choose its own question" check (R-10)
   * already keeps it that way; nothing here has to re-implement that rule,
   * only decide when to act.
   *
   * Dealing the *next* question is deliberately delayed rather than
   * committed the instant it's possible. Without the delay, the very first
   * version of this dealt immediately: a commit's `session.emit()` calls
   * every subscriber again synchronously, including this one, so resolving
   * a turn and dealing the next one both happened inside one synchronous
   * call stack - React never got a render in between, so the "you were
   * right/wrong" outcome card (only shown while `active === null`, between
   * turns) was skipped entirely. `SOLO_DEAL_DELAY_MS` is long enough to
   * actually read that card (Play.tsx shows a matching countdown), and
   * `soloDealNow` - set here, called by the `continueSolo` action - lets a
   * player skip the wait instead of being stuck reading at the game's
   * pace. Revealing a category, by contrast, stays instant: there's no
   * card to skip past on that step, only a fast "which of three" moment
   * that dwelling on adds nothing to.
   */
  let soloDealNow: (() => void) | null = null;
  const attachSoloBot = (session: GameSession, bot: Identity): void => {
    let dealTimer: ReturnType<typeof setTimeout> | null = null;
    let scheduledForTurn: number | null = null;
    session.subscribe((snapshot) => {
      const s = snapshot.state;
      if (s === null || s.phase !== 'playing') {
        if (dealTimer !== null) clearTimeout(dealTimer);
        dealTimer = null;
        soloDealNow = null;
        return;
      }
      if (s.active === null) {
        if (scheduledForTurn === s.turnIndex) return;
        scheduledForTurn = s.turnIndex;
        // Nothing to catch up on before the very first question - that
        // delay exists purely to let a *resolved* turn's outcome be seen.
        if (s.history.length === 0) {
          session.commit(drawTurn(session.log, bot, s.turnIndex));
          return;
        }
        const dealNow = (): void => {
          if (dealTimer !== null) clearTimeout(dealTimer);
          dealTimer = null;
          soloDealNow = null;
          if (session.state?.phase === 'playing' && session.state.active === null) {
            session.commit(drawTurn(session.log, bot, s.turnIndex));
          }
        };
        soloDealNow = dealNow;
        dealTimer = setTimeout(dealNow, SOLO_DEAL_DELAY_MS);
        return;
      }
      if (s.active.categoryId === null) {
        const options = s.active.categoryOptions;
        const pick = options[Math.floor(Math.random() * options.length)];
        if (pick !== undefined) {
          session.commit(chooseCategory(session.log, bot, s.active.turnIndex, pick));
        }
      }
    });
  };

  const lookedAt = new Set<QuestionId>();

  /** Counts attempts to open a game; an attempt that is no longer the latest gives up. */
  let attempt = 0;
  let search: AbortController | null = null;
  /** Rooms still closing. Joining the same room before that hands back the dying one. */
  let closing: Promise<unknown> = Promise.resolve();

  const begin = (): number => {
    search?.abort();
    search = null;
    attempt += 1;
    return attempt;
  };

  const teardown = async (): Promise<void> => {
    closing = Promise.all([closing, get().session?.leave()]);
    set({ session: null, snapshot: null });
    // Normally about 100ms. A dead connection must not hold up the next game.
    await Promise.race([closing, new Promise((resolve) => setTimeout(resolve, 1_000))]);
  };

  const preload = (locale: Locale): void => void loadPack(locale).catch(() => undefined);
  preload((store.get(LOCALE_KEY) as Locale | null) ?? 'en');

  const loadPackOrExplain = async (locale: Locale): Promise<ContentPack | null> => {
    try {
      return await loadPack(locale);
    } catch {
      set({ busy: null, error: i18n.t('common:errors.pack_load') });
      return null;
    }
  };

  /** Replace whatever session is running. `null` when a newer attempt took over meanwhile. */
  const open = async (
    mine: number,
    identity: Identity,
    pack: ContentPack,
    last: LastGame,
    seed: readonly SignedEvent[],
  ): Promise<GameSession | null> => {
    if (last.solo !== true) await loadTurnServers();
    if (mine !== attempt) return null;
    await teardown();
    if (mine !== attempt) return null;
    const session = new GameSession({
      identity,
      pack,
      gameId: last.gameId,
      joinCode: last.joinCode,
      seed,
      ...(last.solo === true ? { makeTransport: createLocalTransport } : {}),
    });
    attach(session, last);
    return session;
  };

  const create = async (
    name: string,
    rules: Partial<RulesConfig>,
    solo: boolean,
    mode: GameMode = 'dohhh',
    locale: Locale = get().locale,
    /** Runs once the new game exists, while the current session is still up. */
    beforeOpen?: (next: { gameId: GameId; joinCode: string }) => Promise<void>,
  ): Promise<{ session: GameSession; identity: Identity } | null> => {
    const { identity } = get();
    if (identity === null) return null;
    const mine = begin();
    const pack = await loadPackOrExplain(locale);
    if (pack === null) return null;
    let log: EventLog | undefined;
    const packHash = PACK_HASHES[locale];
    const { gameId, joinCode } = createGame({
      identity,
      name,
      rules,
      packHash,
      mode,
      makeLog: (id) => (log = new EventLog(id)),
    });
    await beforeOpen?.({ gameId, joinCode });
    const last = { gameId, joinCode, packHash, ...(solo ? { solo } : {}) };
    const session = await open(mine, identity, pack, last, log?.events ?? []);
    return session === null ? null : { session, identity };
  };

  const join = async (mine: number, ticket: JoinTicket, seat?: number): Promise<void> => {
    const identity = get().identity;
    if (identity === null) return;
    set({ busy: i18n.t('join:joining'), error: null });
    // Play with the game's pack, whatever language this phone shows it in. Refuse at the
    // door, with a readable reason, rather than desyncing on turn nine (R-11).
    const locale = localeForHash(ticket.packHash) ?? get().locale;
    const packHash = PACK_HASHES[locale];
    const refusal = checkTicket(ticket, { packHash });
    if (refusal !== null) {
      set({ busy: null, error: i18n.t(`join:refusal.${refusal}`) });
      return;
    }
    const pack = await loadPackOrExplain(locale);
    if (pack === null) return;
    const { gameId, joinCode } = ticket;
    const session = await open(mine, identity, pack, { gameId, joinCode, packHash }, loadEvents(store, gameId));
    if (session === null) return;
    enter(session, identity, seat);
    enterGame();
  };

  return {
    identity: loadIdentity(store),
    session: null,
    snapshot: null,
    busy: null,
    error: null,
    deviceLabel: store.get(DEVICE_LABEL_KEY),
    storageDegraded: false,
    locale: (store.get(LOCALE_KEY) as Locale | null) ?? 'en',

    signUp: (username) => {
      const identity = createIdentity(username);
      saveIdentity(store, identity);
      set({ identity });
      // Whoever came in on a link gets to where it leads, not to the home screen
      // with the invitation gone.
      if (!/^#\/(join|sets)\b/.test(globalThis.location.hash)) navigate('/');
    },

    rename: (username) => {
      const current = get().identity;
      if (current === null) return;
      const identity = withUsername(current, username);
      saveIdentity(store, identity);
      set({ identity });
    },

    renameDevice: (label) => {
      const trimmed = label.trim().slice(0, 24);
      if (trimmed.length === 0) {
        store.remove(DEVICE_LABEL_KEY);
        set({ deviceLabel: null });
        return;
      }
      store.set(DEVICE_LABEL_KEY, trimmed);
      set({ deviceLabel: trimmed });
    },

    setLocale: (locale) => {
      store.set(LOCALE_KEY, locale);
      set({ locale });
      preload(locale);
      void i18n.changeLanguage(locale);
    },

    host: async (name, rules, mode) => {
      if ((await create(name, rules, false, mode)) !== null) enterGame();
    },

    hostSolo: async (rules) => {
      // minTeams: 1 is the one thing that makes this a solo game to the
      // engine - everything else about the rules is whatever the player
      // picked, same as a hosted one.
      const name = i18n.t('solo:game_name', { username: get().identity?.username });
      const made = await create(name, { ...rules, minTeams: 1 }, true);
      if (made === null) return;
      const { session, identity } = made;
      const bot = createIdentity('The House');
      attachSoloBot(session, bot);

      // There is nobody to wait for, so there is no lobby: create a team,
      // join it, announce the bot, start - all local and synchronous, and
      // by the time this returns the first category is already dealt (see
      // attachSoloBot's cascade through the same synchronous commit chain).
      const teamEvent = openTeam(session.log, identity, identity.username);
      session.commit(teamEvent);
      if (teamEvent.body.type === 'team/created') {
        session.commit(joinTeamEvent(session.log, identity, teamEvent.body.teamId));
      }
      session.commit(announce(session.log, bot));
      session.commit(startGame(session.log, identity));
      enterGame();
    },

    continueSolo: () => soloDealNow?.(),

    joinByCode: async (code) => {
      if (get().identity === null) return;
      const mine = begin();
      set({ busy: i18n.t('join:looking'), error: null });
      await loadTurnServers();
      await closing;
      if (mine !== attempt) return;
      search = new AbortController();
      const looking = discoverGame({ joinCode: code, signal: search.signal });
      closing = Promise.all([closing, looking]);
      const found = await looking;
      // discoverGame just left the room it was probing; rejoining immediately
      // races that teardown on some relays and the real connection never
      // completes its handshake. A short settle window avoids it.
      await new Promise((resolve) => setTimeout(resolve, 500));
      if (mine !== attempt) return;
      if (found === null) {
        set({ busy: null, error: i18n.t('join:nobody_answered') });
        return;
      }
      await join(mine, { v: TICKET_VERSION, joinCode: code, ...found });
    },

    joinByTicket: (ticket) => join(begin(), ticket),

    cancelJoin: () => {
      begin();
      set({ busy: null });
    },

    resume: async () => {
      const identity = get().identity;
      const raw = store.get(LAST_GAME_KEY);
      if (identity === null || raw === null) return false;
      try {
        const last = JSON.parse(raw) as LastGame;
        // No local cache yet is fine: a joiner whose connection dropped before
        // backfill landed has nothing saved, and simply backfills now.
        const events = loadEvents(store, last.gameId);
        const created = events.find((event) => event.body.type === 'game/created')?.body;
        const packHash = last.packHash ?? (created?.type === 'game/created' ? created.packHash : '');
        const mine = begin();
        const pack = await loadPackOrExplain(localeForHash(packHash) ?? get().locale);
        if (pack === null) return false;
        const session = await open(mine, identity, pack, last, events);
        if (session === null) return false;
        if (last.solo === true) {
          // Saved by an older protocol version: unreadable, and nobody to ask.
          if (session.state === null) {
            get().leave();
            return false;
          }
          // The bot's identity is never persisted - nothing needs it to be
          // the *same* keypair turn to turn, only to be someone other than
          // the human's team, so a reload just mints a fresh one and carries
          // on exactly where the log left off.
          attachSoloBot(session, createIdentity('The House'));
        } else {
          enter(session, identity);
        }
        return true;
      } catch {
        return false;
      }
    },

    leave: () => {
      const { session, identity } = get();
      const state = session?.state ?? null;
      begin();
      void teardown();
      // Keep the way back while there is still something to go back to.
      const over =
        state === null || state.phase === 'finished' || state.bannedIds.includes(identity?.id ?? '');
      if (over) store.remove(LAST_GAME_KEY);
      navigate('/');
    },

    playAgain: async () => {
      const { session, identity } = get();
      const state = session?.state ?? null;
      if (session === null || state === null || identity === null || state.phase !== 'finished') return;
      if (state.rules.minTeams === 1) return get().hostSolo(state.rules);
      set({ busy: i18n.t('join:joining'), error: null });
      const teams = teamsForRematch(state);
      const mySeat = teams.findIndex((team) => team.memberIds.includes(identity.id));
      const seat = mySeat === -1 ? undefined : mySeat;
      if (state.rematch !== null) {
        const { packHash } = state;
        return join(begin(), buildTicket({ ...state.rematch, packHash }), seat);
      }

      const mode = state.quiz === null ? 'dohhh' : 'quiz';
      const made = await create(
        state.name,
        state.rules,
        false,
        mode,
        localeForHash(state.packHash),
        async (next) => {
          session.commit(announceRematch(session.log, identity, next));
          // Sent at once, but closing the connection right behind it can lose it.
          await new Promise((resolve) => setTimeout(resolve, 500));
        },
      );
      if (made === null) return;
      for (const team of teams) made.session.commit(openTeam(made.session.log, identity, team.name));
      // Whoever opens a pub quiz is its quiz master, who is not on a team.
      if (mode === 'dohhh') enter(made.session, identity, seat);
      enterGame();
    },

    dismissError: () => set({ error: null }),

    addTeam: (name) => {
      const { session, identity } = get();
      if (session === null || identity === null) return;
      const opened = openTeam(session.log, identity, name);
      commit(() => opened);
      const { state } = session;
      if (opened.body.type !== 'team/created' || state === null) return;
      const { teamId } = opened.body;
      const seated = teamOf(state, identity.id) !== undefined || state.quiz?.masterId === identity.id;
      if (!seated && state.teams.some((team) => team.id === teamId)) get().sitWith(teamId);
    },
    sitWith: (teamId) => commit((session, identity) => joinTeamEvent(session.log, identity, teamId)),
    leaveCurrentTeam: (teamId) =>
      commit((session, identity) => leaveTeamEvent(session.log, identity, teamId)),
    setRoomLocked: (locked) =>
      commit((session, identity) => setRoomLockedEvent(session.log, identity, locked)),
    kickPlayer: (targetId) =>
      commit((session, identity) => kickPlayerEvent(session.log, identity, targetId)),

    begin: () => commit((session, identity) => startGame(session.log, identity)),
    // Dealing is the one turn-scoped action that happens *between* turns -
    // there is no active turn yet, so it reads the game-level counter
    // instead of an active turn's.
    deal: () =>
      commitTurnIndex(
        (session) => session.state?.turnIndex,
        (session, identity, turnIndex) => drawTurn(session.log, identity, turnIndex),
        true,
      ),
    pickCategory: (categoryId) =>
      commitActiveTurn((session, identity, turnIndex) =>
        chooseCategory(session.log, identity, turnIndex, categoryId),
      ),
    bet: (difficulty) =>
      commitActiveTurn((session, identity, turnIndex) =>
        chooseDifficulty(session.log, identity, turnIndex, difficulty),
      ),
    answer: (chosenIndex) =>
      commitActiveTurn((session, identity, turnIndex) =>
        answerTurn(session.log, identity, turnIndex, chosenIndex),
      ),
    callTime: () =>
      commitActiveTurn(
        (session, identity, turnIndex) =>
          callTimeout(
            session.log,
            identity,
            turnIndex,
            (session.state === null ? null : turnPhase(session.state)) ?? 'answer',
          ),
        true,
      ),

    quiz: (body) => commit((session, identity) => makeEvent(session.log, identity, body)),
    chooseOwnSet: (set) => {
      const setHash = get().session?.addSet(set);
      if (setHash !== undefined) get().quiz({ type: 'quiz/set', setHash, name: set.name });
    },
    appointQuizMaster: (targetId) => {
      const quiz = get().session?.state?.quiz;
      const asked = new Set(quiz?.history.map((q) => q.questionId));
      // Someone taking over has not looked at anything as quiz master.
      const seen = quiz?.masterId === get().identity?.id ? [...lookedAt].filter((id) => !asked.has(id)) : [];
      get().quiz({ type: 'quiz/master', targetId, seen: seen.slice(-MAX_SEEN) });
      lookedAt.clear();
    },
    lookAt: (questionId) => void lookedAt.add(questionId),
  };

  /** A locally built event the log refused: a full log, or a bug on this device. */
  function reportRejection(reason: string | undefined): void {
    set({ error: i18n.t(reason === 'log-full' ? 'common:errors.log_full' : 'common:errors.not_accepted') });
  }

  /**
   * Every write goes through here: builds the event, commits it, and turns a
   * rejection into something the player actually sees instead of a tap that
   * silently did nothing. `session.commit` rejecting a *locally built* event
   * means a bug on this device (a stale turnIndex, a duplicate), not a
   * hostile peer - worth surfacing, not worth pretending didn't happen.
   */
  function commit(build: (session: GameSession, identity: Identity) => SignedEvent): void {
    const { session, identity } = get();
    if (session === null || identity === null) return;
    send(session, identity, build(session, identity));
  }

  /**
   * `quiet` is for what the app does by itself, on several phones at once: all but
   * the first are refused, and that is not news to anyone.
   */
  function send(session: GameSession, identity: Identity, event: SignedEvent, quiet = false): void {
    const result = session.commit(event);
    if (!result.accepted) {
      reportRejection(result.reason);
      return;
    }
    const { state } = session;
    if (quiet || state === null || !state.rejected.some(({ id }) => id === event.id)) return;
    const outside = state.players[identity.id] === undefined && state.locked;
    set({ error: i18n.t(outside ? 'common:errors.room_locked' : 'common:errors.too_late') });
  }

  /**
   * Every turn-scoped action needs "the turn this action is about," read
   * from whichever field is actually valid for that phase - `pick` names
   * which one. If it comes back undefined (state hasn't arrived yet, or
   * there's no active turn when one is required), refuse outright rather
   * than falling back to `turnIndex: 0` and shipping a signed event that
   * either mutates the wrong turn or gets silently rejected downstream.
   */
  function commitTurnIndex(
    pick: (session: GameSession) => number | undefined,
    build: (session: GameSession, identity: Identity, turnIndex: number) => SignedEvent,
    quiet = false,
  ): void {
    const { session, identity } = get();
    if (session === null || identity === null) return;
    const turnIndex = pick(session);
    if (turnIndex === undefined) {
      set({ error: i18n.t('common:errors.not_caught_up') });
      return;
    }
    send(session, identity, build(session, identity, turnIndex), quiet);
  }

  /** The turn-scoped actions that require an already-active turn (everything past dealing). */
  function commitActiveTurn(
    build: (session: GameSession, identity: Identity, turnIndex: number) => SignedEvent,
    quiet = false,
  ): void {
    commitTurnIndex((session) => session.state?.active?.turnIndex, build, quiet);
  }
});
