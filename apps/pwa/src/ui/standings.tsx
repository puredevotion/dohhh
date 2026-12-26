import { leadingTeams, scoreboard, type GameState } from '@dohhh/engine';
import { Chip } from '@heroui/react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/** Teams from first to last. Marks the winners once the game is over. */
export function Standings({ state }: { state: GameState }): ReactNode {
  const { t } = useTranslation('results');
  const winners = state.phase === 'finished' ? leadingTeams(state) : [];
  const won = (id: string): boolean =>
    state.winnerTeamId === null ? state.quiz !== null && winners.includes(id) : id === state.winnerTeamId;
  return (
    <div className="flex flex-col gap-2">
      {scoreboard(state).map((row) => (
        <div
          key={row.team.id}
          className={`flex items-baseline justify-between gap-3 rounded-xl border px-4 py-3 ${
            won(row.team.id) ? 'border-success/60 bg-success/10' : 'border-border/30'
          }`}
        >
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="font-mono text-xs text-muted">{row.rank}</span>
            <span className="truncate font-medium">{row.team.name}</span>
            {won(row.team.id) && (
              <Chip color="success" variant="soft" size="sm">
                {t('winner_chip')}
              </Chip>
            )}
          </span>
          <span className="font-mono tabular-nums">{row.score}</span>
        </div>
      ))}
    </div>
  );
}
