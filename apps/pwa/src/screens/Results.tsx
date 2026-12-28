import { categoryName, isBanned, leadingTeams, streakHistogram, type GameState, type QuizState } from '@dohhh/engine';
import { Button, Card } from '@heroui/react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { isConnected } from '../lib/presence.js';
import { quizCategoryName } from '../lib/quizSource.js';
import { useApp } from '../lib/store.js';
import { ActionBar, Notice, Screen, useElapsed } from '../ui/atoms.jsx';
import { useIncomingSet } from '../ui/incomingSet.jsx';
import { Standings } from '../ui/standings.jsx';

export function Results(): ReactNode {
  const { t } = useTranslation('results');
  const { t: tc } = useTranslation('common');
  const locale = useApp((s) => s.locale);
  const snapshot = useApp((s) => s.snapshot);
  const leave = useApp((s) => s.leave);
  const state = snapshot?.state ?? null;
  if (state === null) return null;

  const winner = state.teams.find((team) => team.id === state.winnerTeamId);
  const shared =
    state.quiz === null || winner !== undefined
      ? []
      : leadingTeams(state).map((id) => state.teams.find((team) => team.id === id)?.name ?? '');

  return (
    <Screen
      title={
        winner !== undefined
          ? t('winner_title', { name: winner.name })
          : shared.length > 0
            ? t('shared_title', { names: shared.join(' & ') })
            : t('game_over')
      }
      subtitle={
        state.suddenDeath
          ? t('sudden_death_subtitle')
          : state.quiz !== null
            ? t('questions_count', { count: state.quiz.history.length })
            : t('standings_subtitle', {
              rounds: t('rounds_count', { count: state.roundIndex }),
              questions: t('questions_count', { count: state.history.length }),
            })
      }
    >
      <Standings state={state} />

      {state.quiz !== null && <QuizRecap quiz={state.quiz} />}

      <StreakReport state={state} />

      {state.quiz === null && (
        <Card variant="secondary">
          <Card.Header>
            <Card.Title className="text-base">{t('every_question_title')}</Card.Title>
          </Card.Header>
          <Card.Content className="flex max-h-72 flex-col gap-1.5 overflow-y-auto text-sm">
            {state.history.map((record) => (
              <div key={record.turnIndex} className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate text-muted">
                  {state.teams.find((t2) => t2.id === record.teamId)?.name ?? t('team_fallback')} -{' '}
                  {categoryName(record.categoryId, locale)}{' '}
                  <span className="text-muted">({tc(`tiers.${record.difficulty}`)})</span>
                </span>
                <span
                  className={`font-mono tabular-nums ${
                    record.delta > 0 ? 'text-success' : 'text-danger-text'
                  }`}
                >
                  {record.delta > 0 ? `+${record.delta}` : record.delta}
                </span>
              </div>
            ))}
          </Card.Content>
        </Card>
      )}

      <ActionBar>
        <PlayAgain state={state} />
        <Button variant="ghost" fullWidth onPress={leave}>
          {t('done')}
        </Button>
      </ActionBar>
    </Screen>
  );
}

/**
 * The next game with the same teams, so nobody has to scan again.
 *
 * The host opens it, and the others follow with one tap. Were it anyone's to
 * open, two people pressing at once would split the group over two games. Only
 * when the host is out of reach can somebody else do it.
 */
function PlayAgain({ state }: { state: GameState }): ReactNode {
  const { t } = useTranslation('results');
  const snapshot = useApp((s) => s.snapshot);
  const me = useApp((s) => s.identity?.id ?? '');
  const busy = useApp((s) => s.busy);
  const playAgain = useApp((s) => s.playAgain);
  const settled = useElapsed(12_000);
  if (snapshot === null || isBanned(state, me)) return null;

  const solo = state.rules.minTeams === 1;
  const hostName = state.players[state.hostId]?.username ?? '';
  const hostHere = isConnected(snapshot, me, state.hostId);
  const mayOpen = solo || state.hostId === me || (settled && !hostHere);
  const { rematch } = state;
  if (rematch === null && !mayOpen) {
    return <p className="text-center text-sm text-muted">{t('rematch_wait', { host: hostName })}</p>;
  }
  return (
    <>
      {rematch !== null && (
        <p className="text-center text-sm">
          {t('rematch_open', { name: state.players[rematch.by]?.username ?? hostName })}
        </p>
      )}
      <Button
        variant="primary"
        size="lg"
        fullWidth
        isDisabled={busy !== null}
        onPress={() => void playAgain()}
      >
        {busy ?? t(solo ? 'again_solo' : rematch === null ? 'again' : 'rematch_join')}
      </Button>
    </>
  );
}

/** Every question with how many teams got it, and a way to keep the set it came from. */
function QuizRecap({ quiz }: { quiz: QuizState }): ReactNode {
  const { t } = useTranslation('results');
  const { t: tc } = useTranslation('common');
  const locale = useApp((s) => s.locale);
  const set = useApp((s) => (s.snapshot === null ? undefined : s.session?.getSet(quiz.setHash)));
  const incoming = useIncomingSet();
  return (
    <>
      {incoming.notice}
      {set !== undefined && (
        <Button variant="secondary" fullWidth onPress={() => void incoming.offer(set)}>
          {t('save_set', { name: set.name })}
        </Button>
      )}
      <Card variant="secondary">
        <Card.Header>
          <Card.Title className="text-base">{t('every_question_title')}</Card.Title>
        </Card.Header>
        <Card.Content className="flex max-h-72 flex-col gap-1.5 overflow-y-auto text-sm">
          {quiz.history.map((question) => (
            <div key={question.index} className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate text-muted">
                {quizCategoryName(question, locale)} ({tc(`tiers.${question.difficulty}`)})
              </span>
              <span className="shrink-0 tabular-nums">
                {t('teams_correct', {
                  correct: Object.values(question.deltas).filter((delta) => delta > 0).length,
                  total: Object.keys(question.deltas).length,
                })}
              </span>
            </div>
          ))}
        </Card.Content>
      </Card>
    </>
  );
}

/**
 * The measurement the whole roadmap turns on.
 *
 * The rule that a correct answer returns the turn to the same team has no cap,
 * so a strong team can in principle play the entire game while everyone else
 * watches. Rather than guess, the app reports the streak distribution after
 * every game: if the winning streaks are routinely long, the default changes.
 */
function StreakReport({ state }: { state: GameState }): ReactNode {
  const { t } = useTranslation('results');
  const histogram = streakHistogram(state);
  const runs = Object.entries(histogram)
    .map(([length, count]) => ({ length: Number(length), count }))
    .filter((entry) => entry.length > 0)
    .sort((a, b) => b.length - a.length);
  const longest = runs[0]?.length ?? 0;

  if (longest === 0) return null;

  return (
    <Card variant="secondary">
      <Card.Header>
        <Card.Title className="text-base">{t('streaks_title')}</Card.Title>
        <Card.Description>{t('longest_streak', { count: longest })}</Card.Description>
      </Card.Header>
      <Card.Content>
        {longest >= 6 ? (
          <Notice tone="warn">{t('streak_warning', { count: longest })}</Notice>
        ) : (
          <p className="text-sm text-muted">{t('streak_ok')}</p>
        )}
      </Card.Content>
    </Card>
  );
}
