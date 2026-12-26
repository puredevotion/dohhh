import type { GameEventBody } from './events.js';
import type { GameState } from './reducer.js';
import { DIFFICULTY_TIERS } from './rules.js';
import type { Difficulty, PlayerId, QuestionId, TeamId } from './types.js';

/**
 * Pub quiz: one player, the quiz master, asks and everybody else answers at once.
 *
 * Scores are a function of these events alone, never of the question set. A phone
 * that is still downloading the set therefore has the right scores.
 */
export interface QuizQuestion {
  readonly index: number;
  readonly setHash: string;
  readonly questionId: QuestionId;
  readonly category: string;
  readonly difficulty: Difficulty;
  /** Seeds the option order, so an answer index means the same on every phone. */
  readonly nonce: string;
  readonly stage: 'announced' | 'open' | 'closed' | 'revealed';
  /** The tied teams when this question decides the quiz, otherwise null for everyone. */
  readonly onlyTeams: readonly TeamId[] | null;
  /** Presented option index per team. The last tap counts until the question closes. */
  readonly answers: Readonly<Record<TeamId, number>>;
  /** Set by the reveal, together with what each team won or lost. */
  readonly correctIndex: number | null;
  readonly deltas: Readonly<Record<TeamId, number>>;
}

export interface QuizState {
  readonly masterId: PlayerId;
  readonly previousMasterId: PlayerId | null;
  /** The team a quiz master goes back to. */
  readonly homeTeams: Readonly<Record<PlayerId, TeamId>>;
  /** The set in use. Empty until one is chosen. */
  readonly setHash: string;
  readonly setName: string;
  /** Questions an earlier quiz master has looked at, so may know the answer to. */
  readonly seen: readonly QuestionId[];
  /** The latest question, kept after its reveal until the next one. */
  readonly current: QuizQuestion | null;
  readonly nextIndex: number;
  /** Revealed questions, oldest first. */
  readonly history: readonly QuizQuestion[];
}

export type QuizEventBody =
  /** Choose the question set. Every phone starts fetching it. */
  | { readonly type: 'quiz/set'; readonly setHash: string; readonly name: string }
  /** Announce category and level. The question itself stays hidden until `quiz/opened`. */
  | {
      readonly type: 'quiz/asked';
      readonly index: number;
      readonly questionId: QuestionId;
      readonly category: string;
      readonly difficulty: Difficulty;
      readonly nonce: string;
      /** A tie-breaker: only the leading teams answer. */
      readonly deciding: boolean;
    }
  | { readonly type: 'quiz/opened'; readonly index: number }
  | { readonly type: 'quiz/answered'; readonly index: number; readonly chosenIndex: number }
  /**
   * Freezes the answers by listing them. Without the list, an answer that arrives
   * late or is backdated after the reveal would still change the score.
   */
  | {
      readonly type: 'quiz/closed';
      readonly index: number;
      readonly answers: Readonly<Record<TeamId, number>>;
    }
  | { readonly type: 'quiz/revealed'; readonly index: number; readonly correctIndex: number }
  /** From the quiz master, the host, or a player appointing themselves when the quiz master is gone. */
  | {
      readonly type: 'quiz/master';
      readonly targetId: PlayerId;
      readonly seen: readonly QuestionId[];
    }
  | { readonly type: 'quiz/finished' };

export const isQuizEvent = (body: GameEventBody): body is QuizEventBody => body.type.startsWith('quiz/');

export function createQuiz(hostId: PlayerId): QuizState {
  return {
    masterId: hostId,
    previousMasterId: null,
    homeTeams: {},
    setHash: '',
    setName: '',
    seen: [],
    current: null,
    nextIndex: 0,
    history: [],
  };
}

/** True while teams are answering or waiting for the reveal: teams, set and quiz master must hold still. */
export function questionPending(quiz: QuizState): boolean {
  return quiz.current?.stage === 'open' || quiz.current?.stage === 'closed';
}

/** An announced question is only a plan, so anything that changes the plan drops it. */
const withoutPlan = (quiz: QuizState): QuizQuestion | null =>
  quiz.current?.stage === 'revealed' ? quiz.current : null;

/** A team that first gets a player after the start begins at zero. */
export function enterContest(state: GameState, teamId: TeamId): GameState {
  if (state.phase !== 'playing' || state.scores[teamId] !== undefined) return state;
  return {
    ...state,
    scores: { ...state.scores, [teamId]: 0 },
    // After a tie only the tied teams can still win.
    turnOrder: state.suddenDeath ? state.turnOrder : [...state.turnOrder, teamId],
  };
}

/** The teams in first place, among those still in contention. */
export function leadingTeams(state: GameState): TeamId[] {
  const best = Math.max(...state.turnOrder.map((id) => state.scores[id] ?? 0));
  return state.turnOrder.filter((id) => (state.scores[id] ?? 0) === best);
}

/** The teams the current question counts for. A team whose only player is quiz master sits out. */
export function answeringTeams(state: GameState): TeamId[] {
  const only = state.quiz?.current?.onlyTeams ?? null;
  return state.turnOrder.filter(
    (id) =>
      (only === null || only.includes(id)) &&
      (state.teams.find((team) => team.id === id)?.memberIds.length ?? 0) > 0,
  );
}

/** Returns the next state, or a rejection reason. */
export function applyQuiz(
  state: GameState,
  quiz: QuizState,
  author: PlayerId,
  body: QuizEventBody,
): GameState | string {
  if (state.players[author] === undefined) return 'unknown player';
  if (state.phase === 'finished') return 'the quiz is over';

  if (body.type === 'quiz/master') {
    if (state.players[body.targetId] === undefined) return 'unknown player';
    if (state.bannedIds.includes(body.targetId)) return 'that player was removed';
    if (body.targetId === quiz.masterId) return 'already the quiz master';
    // Whether the quiz master is really gone cannot be checked here: the log has
    // no clock to trust. The app only offers a takeover after a while.
    const allowed = author === quiz.masterId || author === state.hostId || author === body.targetId;
    if (!allowed) return 'only the quiz master or the host may appoint';
    if (author === quiz.masterId && questionPending(quiz)) return 'finish this question first';
    return appointMaster(state, quiz, body.targetId, body.seen);
  }

  const { current } = quiz;
  const withCurrent = (next: Partial<QuizQuestion>): GameState => ({
    ...state,
    quiz: { ...quiz, current: { ...(current as QuizQuestion), ...next } },
  });

  if (body.type === 'quiz/answered') {
    if (current?.stage !== 'open' || current.index !== body.index) return 'not open for answers';
    const teamId = answeringTeams(state).find((id) =>
      state.teams.some((team) => team.id === id && team.memberIds.includes(author)),
    );
    if (teamId === undefined) return 'not on a team that may answer';
    return withCurrent({ answers: { ...current.answers, [teamId]: body.chosenIndex } });
  }

  if (author !== quiz.masterId) return 'only the quiz master may do that';

  if (body.type === 'quiz/set') {
    if (questionPending(quiz)) return 'finish this question first';
    return {
      ...state,
      quiz: { ...quiz, setHash: body.setHash, setName: body.name, current: withoutPlan(quiz) },
    };
  }

  if (state.phase !== 'playing') return 'the quiz has not started';

  switch (body.type) {
    case 'quiz/asked': {
      if (questionPending(quiz)) return 'finish this question first';
      if (quiz.setHash === '') return 'no question set chosen';
      if (body.index !== quiz.nextIndex) return 'stale question number';
      if (DIFFICULTY_TIERS[body.difficulty] === undefined) return 'unknown difficulty';
      const leaders = leadingTeams(state);
      if (body.deciding && leaders.length < 2) return 'there is no tie to decide';
      if (state.suddenDeath && !body.deciding) return 'only a deciding question can follow a tie';
      return {
        ...state,
        // Teams outside the tie are out of contention, even if both leaders now lose points.
        ...(body.deciding ? { suddenDeath: true, turnOrder: leaders } : {}),
        quiz: {
          ...quiz,
          nextIndex: quiz.nextIndex + 1,
          current: {
            index: body.index,
            setHash: quiz.setHash,
            questionId: body.questionId,
            category: body.category,
            difficulty: body.difficulty,
            nonce: body.nonce,
            stage: 'announced',
            onlyTeams: body.deciding ? leaders : null,
            answers: {},
            correctIndex: null,
            deltas: {},
          },
        },
      };
    }

    case 'quiz/opened':
      if (current?.stage !== 'announced' || current.index !== body.index) return 'nothing to open';
      return withCurrent({ stage: 'open' });

    case 'quiz/closed':
      if (current?.stage !== 'open' || current.index !== body.index) return 'nothing to close';
      return withCurrent({ stage: 'closed', answers: { ...body.answers } });

    case 'quiz/revealed': {
      if (current?.stage !== 'closed' || current.index !== body.index) return 'nothing to reveal';
      const tier = DIFFICULTY_TIERS[current.difficulty];
      const floor = state.rules.scoreFloor;
      const scores: Record<TeamId, number> = { ...state.scores };
      const deltas: Record<TeamId, number> = {};
      for (const id of answeringTeams(state)) {
        const delta = current.answers[id] === body.correctIndex ? tier.award : tier.penalty;
        const raw = (scores[id] ?? 0) + delta;
        scores[id] = floor === null ? raw : Math.max(floor, raw);
        deltas[id] = delta;
      }
      const revealed: QuizQuestion = {
        ...current,
        stage: 'revealed',
        correctIndex: body.correctIndex,
        deltas,
      };
      return {
        ...state,
        scores,
        quiz: { ...quiz, current: revealed, history: [...quiz.history, revealed] },
      };
    }

    case 'quiz/finished': {
      if (questionPending(quiz)) return 'finish this question first';
      const leaders = leadingTeams(state);
      return {
        ...state,
        phase: 'finished',
        // Null when first place is shared, see `leadingTeams`.
        winnerTeamId: leaders.length === 1 ? (leaders[0] as TeamId) : null,
      };
    }
  }
}

/**
 * Hand over the role: the new quiz master leaves their team, the old one goes back
 * to theirs. A question still on the table is dropped without points, because the
 * new quiz master was on a team that may have answered it.
 */
export function appointMaster(
  state: GameState,
  quiz: QuizState,
  targetId: PlayerId,
  seen: readonly QuestionId[] = [],
): GameState {
  const previous = quiz.masterId;
  const homeTeams: Record<PlayerId, TeamId> = { ...quiz.homeTeams };
  const back = state.bannedIds.includes(previous) ? undefined : homeTeams[previous];
  delete homeTeams[previous];

  const teams = state.teams.map((team) => {
    let memberIds = team.memberIds;
    if (memberIds.includes(targetId)) {
      homeTeams[targetId] = team.id;
      memberIds = memberIds.filter((id) => id !== targetId);
    }
    return team.id === back ? { ...team, memberIds: [...memberIds, previous] } : { ...team, memberIds };
  });
  const spectatorIds = state.spectatorIds.filter((id) => id !== targetId);
  if (back === undefined && !state.bannedIds.includes(previous)) spectatorIds.push(previous);

  const next: GameState = {
    ...state,
    teams,
    spectatorIds,
    quiz: {
      ...quiz,
      masterId: targetId,
      previousMasterId: previous,
      homeTeams,
      seen: [...new Set([...quiz.seen, ...seen])],
      current: withoutPlan(quiz),
    },
  };
  return back === undefined ? next : enterContest(next, back);
}
