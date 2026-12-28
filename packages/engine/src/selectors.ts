import { usernamesConfusable } from './identity.js';
import type { PresentedQuestion } from './pack.js';
import { presentQuestion, questionById } from './pack.js';
import type { GameState } from './reducer.js';
import { currentTeamId, mayDeal, mayPickCategory, turnPhaseOf } from './reducer.js';
import type { ContentPack, PlayerId, Team, TeamId, TurnPhase } from './types.js';

/**
 * Read-only views over {@link GameState}. Kept here rather than in a component
 * so every screen answers "whose turn is it" the same way.
 */

export function teamOf(state: GameState, playerId: PlayerId): Team | undefined {
  return state.teams.find((team) => team.memberIds.includes(playerId));
}

export function teamById(state: GameState, teamId: TeamId): Team | undefined {
  return state.teams.find((team) => team.id === teamId);
}

export function actingTeam(state: GameState): Team | undefined {
  const id = currentTeamId(state);
  return id === null ? undefined : teamById(state, id);
}

/** True when this device's player is on the team currently up. */
export function isActingPlayer(state: GameState, playerId: PlayerId): boolean {
  const id = currentTeamId(state);
  return id !== null && (teamById(state, id)?.memberIds.includes(playerId) ?? false);
}

/** True once the host has kicked this player - every future event from them is refused. */
export function isBanned(state: GameState, playerId: PlayerId): boolean {
  return state.bannedIds.includes(playerId);
}

export interface ConfusablePair {
  readonly a: PlayerId;
  readonly b: PlayerId;
}

/**
 * Every pair of currently-known players whose names would look the same at
 * a glance ("who actually said that" - see {@link usernamesConfusable}), or
 * are the same, which is usually one person who came back as a new player.
 * Usernames are decoration, not identity (R-17), so this is advisory only:
 * nothing here blocks anything, it just gives a host something to react to
 * that a byte-for-byte string comparison would silently miss.
 */
export function confusablePlayerPairs(state: GameState): ConfusablePair[] {
  const ids = Object.keys(state.players).filter((id) => !isBanned(state, id));
  const pairs: ConfusablePair[] = [];
  for (let i = 0; i < ids.length; i += 1) {
    for (let j = i + 1; j < ids.length; j += 1) {
      const a = ids[i] as PlayerId;
      const b = ids[j] as PlayerId;
      const nameA = state.players[a]?.username ?? '';
      const nameB = state.players[b]?.username ?? '';
      if (nameA === nameB || usernamesConfusable(nameA, nameB)) {
        pairs.push({ a, b });
      }
    }
  }
  return pairs;
}

/**
 * True when this device may deal the next question: the turn is undrawn and the
 * player is on another team (R-10). Any of them may deal, so a missing opponent
 * cannot stall the round; who picks the category does not depend on who deals.
 */
export function canDraw(state: GameState, playerId: PlayerId): boolean {
  return state.phase === 'playing' && state.active === null && mayDeal(state, playerId);
}

/**
 * True when this device may pick one of the dealt category options: only the
 * turn's designated picker, who is never on the acting team (R-10).
 */
export function canChooseCategory(state: GameState, playerId: PlayerId): boolean {
  const active = state.active;
  if (state.phase !== 'playing' || active === null || active.categoryId !== null) return false;
  return mayPickCategory(state, active, playerId);
}

/** What the live turn is waiting for, or null between turns. */
export function turnPhase(state: GameState): TurnPhase | null {
  return state.phase === 'playing' && state.active !== null ? turnPhaseOf(state.active) : null;
}

/** True when this player may still join one of the teams in a running game. */
export function canJoinLate(state: GameState, playerId: PlayerId): boolean {
  return (
    state.phase === 'playing' &&
    state.quiz === null &&
    state.rules.allowLateJoin &&
    state.players[playerId] !== undefined &&
    teamOf(state, playerId) === undefined
  );
}

export function canChooseDifficulty(state: GameState, playerId: PlayerId): boolean {
  const active = state.active;
  if (state.phase !== 'playing' || active === null) return false;
  if (active.categoryId === null || active.difficulty !== null) return false;
  return isActingPlayer(state, playerId);
}

export function canAnswer(state: GameState, playerId: PlayerId): boolean {
  const active = state.active;
  if (state.phase !== 'playing' || active === null) return false;
  if (active.difficulty === null || active.questionId === null) return false;
  return isActingPlayer(state, playerId);
}

export function activeQuestion(state: GameState, pack: ContentPack): PresentedQuestion | null {
  const active = state.active;
  if (active === null || active.questionId === null) return null;
  const question = questionById(pack, active.questionId);
  if (question === undefined) return null;
  return presentQuestion(question, active.nonce);
}

export interface ScoreRow {
  readonly team: Team;
  readonly score: number;
  readonly rank: number;
  readonly isActing: boolean;
  readonly isLeader: boolean;
  /** 0..1 progress toward the target, clamped for the progress bar. */
  readonly progress: number;
}

export function scoreboard(state: GameState): ScoreRow[] {
  const acting = currentTeamId(state);
  // Sudden death shrinks turnOrder to the tied teams, so list everyone who has a
  // score, with the teams still in contention first.
  const scored = Object.keys(state.scores);
  const ids = scored.length > 0 ? scored : state.teams.map((t) => t.id);
  const out = (id: TeamId): number => (state.turnOrder.includes(id) ? 0 : 1);
  const rows = ids
    .map((id) => ({ id, score: state.scores[id] ?? 0 }))
    .sort((a, b) => out(a.id) - out(b.id) || b.score - a.score || (a.id < b.id ? -1 : 1));
  const best = rows[0]?.score ?? 0;
  return rows.flatMap((row, index) => {
    const team = teamById(state, row.id);
    if (team === undefined) return [];
    return [
      {
        team,
        score: row.score,
        rank: index + 1,
        isActing: row.id === acting,
        isLeader: row.score === best && state.turnOrder.length > 0,
        progress: Math.max(0, Math.min(1, row.score / state.rules.targetScore)),
      },
    ];
  });
}

export interface StartCheck {
  readonly ready: boolean;
  readonly reason: 'started' | 'not-host' | 'needs-teams' | null;
  /** Teams with at least one player on them. */
  readonly staffed: number;
}

/** Whether the start button works, and why not. The app puts the reason into words. */
export function startCheck(state: GameState, playerId: PlayerId): StartCheck {
  const staffed = state.teams.filter((team) => team.memberIds.length > 0).length;
  if (state.phase !== 'lobby') return { ready: false, reason: 'started', staffed };
  if (playerId !== state.hostId) return { ready: false, reason: 'not-host', staffed };
  if (staffed < state.rules.minTeams) return { ready: false, reason: 'needs-teams', staffed };
  return { ready: true, reason: null, staffed };
}

/**
 * Observed streak length per turn, which is the single number the R-1 playtest
 * exists to measure: if the median winning streak is above five, one team is
 * playing the whole game.
 */
export function streakHistogram(state: GameState): Record<number, number> {
  const counts: Record<number, number> = {};
  let run = 0;
  for (const record of state.history) {
    if (record.correct) {
      run += 1;
      continue;
    }
    counts[run] = (counts[run] ?? 0) + 1;
    run = 0;
  }
  if (run > 0) counts[run] = (counts[run] ?? 0) + 1;
  return counts;
}
