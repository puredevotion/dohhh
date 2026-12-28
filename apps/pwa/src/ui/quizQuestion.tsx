import { presentQuestion, type GameState, type Question, type QuizQuestion } from '@dohhh/engine';
import { Card } from '@heroui/react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { quizCategoryName } from '../lib/quizSource.js';
import { useApp } from '../lib/store.js';
import { FormulaText, TierBadge } from './atoms.jsx';

const letter = (index: number): string => String.fromCharCode(65 + index);

/** The question as everyone sees it. Hidden while only announced, except from the quiz master. */
export function QuestionCard({
  current,
  question,
  picked,
  showAnswer = false,
  onPick,
}: {
  current: QuizQuestion;
  question: Question | undefined;
  picked?: number | undefined;
  /** For the quiz master, who sees everything from the start. */
  showAnswer?: boolean;
  onPick?: (index: number) => void;
}): ReactNode {
  const { t } = useTranslation('quiz');
  const locale = useApp((s) => s.locale);
  const presented = question === undefined ? null : presentQuestion(question, current.nonce);
  const hidden = current.stage === 'announced' && !showAnswer;
  const right = current.correctIndex ?? (showAnswer ? presented?.correctIndex : undefined);
  return (
    <Card>
      <Card.Header>
        <Card.Description className="flex flex-wrap items-center gap-2">
          <span>{t('question_number', { number: current.index + 1 })}</span>
          <span>{quizCategoryName(current, locale)}</span>
          <TierBadge difficulty={current.difficulty} />
        </Card.Description>
        {current.onlyTeams !== null && <Card.Description>{t('deciding')}</Card.Description>}
        {!hidden && (
          <Card.Title className="mt-2 text-lg leading-snug">
            {question === undefined ? t('question_missing') : <FormulaText text={question.prompt} />}
          </Card.Title>
        )}
      </Card.Header>
      {!hidden && (
        <Card.Content className="flex flex-col gap-2.5">
          {[0, 1, 2, 3].map((index) => (
            <button
              key={index}
              type="button"
              disabled={onPick === undefined}
              aria-pressed={picked === index}
              onClick={() => {
                if (picked !== index) onPick?.(index);
              }}
              className={`no-select rounded-xl border px-4 py-3 text-left text-sm transition ${
                right === index
                  ? 'border-success/70 bg-success/10'
                  : picked === index
                    ? 'border-accent bg-accent/15'
                    : 'border-border/50'
              } ${onPick === undefined ? 'cursor-default' : 'hover:border-accent/70'}`}
            >
              <span className="mr-2 font-mono text-xs text-muted">{letter(index)}</span>
              <FormulaText text={presented?.options[index] ?? ''} />
              {right === index && <span className="sr-only"> ({t('correct')})</span>}
            </button>
          ))}
        </Card.Content>
      )}
    </Card>
  );
}

/** After the reveal: the explanation, and what each team answered and got. */
export function Outcome({
  state,
  current,
  question,
}: {
  state: GameState;
  current: QuizQuestion;
  question: Question | undefined;
}): ReactNode {
  const { t } = useTranslation('quiz');
  if (current.stage !== 'revealed') return null;
  return (
    <Card variant="secondary">
      <Card.Content className="flex flex-col gap-2 text-sm">
        {question !== undefined && question.explanation !== '' && (
          <p>
            <FormulaText text={question.explanation} />
          </p>
        )}
        {Object.entries(current.deltas).map(([teamId, delta]) => {
          const answer = current.answers[teamId];
          return (
            <div key={teamId} className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate">
                {state.teams.find((team) => team.id === teamId)?.name}{' '}
                <span className="text-muted">{answer === undefined ? t('no_answer') : letter(answer)}</span>
              </span>
              <span className={`font-mono tabular-nums ${delta > 0 ? 'text-success' : 'text-danger-text'}`}>
                {delta > 0 ? `+${delta}` : delta}
              </span>
            </div>
          );
        })}
      </Card.Content>
    </Card>
  );
}
