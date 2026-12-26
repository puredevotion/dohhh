import {
  answeringTeams,
  DIFFICULTY_ORDER,
  isPlayable,
  leadingTeams,
  newTurnNonce,
  PACK_HASHES,
  presentQuestion,
  setHash,
  type Difficulty,
  type GameState,
  type Locale,
  type Question,
  type QuizState,
} from '@dohhh/engine';
import type { PeerInfo } from '@dohhh/net';
import { Button, Card, Chip } from '@heroui/react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { localeForHash } from '../lib/packs.js';
import { useSets } from '../lib/questionSets.js';
import { useQuizSource } from '../lib/quizSource.js';
import { useApp } from '../lib/store.js';
import { ActionBar, FormulaText, Notice, TierBadge } from '../ui/atoms.jsx';
import { Select } from '../ui/fields.jsx';
import { Outcome, QuestionCard } from '../ui/quizQuestion.jsx';

export function QuizMaster({
  state,
  quiz,
  peers,
}: {
  state: GameState;
  quiz: QuizState;
  peers: readonly PeerInfo[];
}): ReactNode {
  const { t } = useTranslation('quiz');
  const send = useApp((s) => s.quiz);
  const { current } = quiz;
  const [picking, setPicking] = useState<'next' | 'deciding' | null>(null);
  const source = useQuizSource(current?.setHash ?? quiz.setHash);
  const question = source?.questions.find((q) => q.id === current?.questionId);
  const tied = leadingTeams(state);

  if (current === null || picking !== null) {
    return (
      <Picker
        quiz={quiz}
        players={state.players}
        peers={peers}
        deciding={state.suddenDeath || picking === 'deciding'}
        onAsked={() => setPicking(null)}
        {...(current === null ? {} : { onBack: () => setPicking(null) })}
      />
    );
  }

  const { index } = current;
  const teams = answeringTeams(state);
  return (
    <>
      <QuestionCard current={current} question={question} showAnswer />
      {current.stage === 'open' && (
        <Card variant="secondary">
          <Card.Header>
            <Card.Title className="text-base">
              {t('answered_count', {
                answered: teams.filter((id) => current.answers[id] !== undefined).length,
                total: teams.length,
              })}
            </Card.Title>
          </Card.Header>
          <Card.Content className="flex flex-wrap gap-2">
            {teams.map((id) => (
              <Chip key={id} variant="soft" color={current.answers[id] === undefined ? 'default' : 'success'}>
                {state.teams.find((team) => team.id === id)?.name}
                {current.answers[id] !== undefined && ' ✓'}
              </Chip>
            ))}
          </Card.Content>
        </Card>
      )}
      <Outcome state={state} current={current} question={question} />

      <ActionBar>
        {current.stage === 'announced' && (
          <>
            <Button variant="primary" size="lg" fullWidth onPress={() => send({ type: 'quiz/opened', index })}>
              {t('open')}
            </Button>
            <Button variant="ghost" fullWidth onPress={() => setPicking(current.onlyTeams === null ? 'next' : 'deciding')}>
              {t('choose_another')}
            </Button>
          </>
        )}
        {current.stage === 'open' && (
          <Button
            variant="primary"
            size="lg"
            fullWidth
            onPress={() => send({ type: 'quiz/closed', index, answers: current.answers })}
          >
            {t('close')}
          </Button>
        )}
        {current.stage === 'closed' && (
          <Button
            variant="primary"
            size="lg"
            fullWidth
            isDisabled={question === undefined}
            onPress={() => {
              if (question === undefined) return;
              const { correctIndex } = presentQuestion(question, current.nonce);
              send({ type: 'quiz/revealed', index, correctIndex });
            }}
          >
            {t('reveal')}
          </Button>
        )}
        {current.stage === 'revealed' && (
          <>
            {(!state.suddenDeath || tied.length > 1) && (
              <Button variant="primary" size="lg" fullWidth onPress={() => setPicking('next')}>
                {state.suddenDeath ? t('deciding_question') : t('next_question')}
              </Button>
            )}
            <Finish state={state} onDecide={() => setPicking('deciding')} />
          </>
        )}
      </ActionBar>
    </>
  );
}

/** Finish, or on a tie: decide it or share it. Sudden death shows its own button for the former. */
function Finish({ state, onDecide }: { state: GameState; onDecide: () => void }): ReactNode {
  const { t } = useTranslation('quiz');
  const send = useApp((s) => s.quiz);
  const [asking, setAsking] = useState(false);
  const tied = leadingTeams(state);
  if (!asking) {
    return (
      <Button variant="ghost" fullWidth onPress={() => setAsking(true)}>
        {t('finish')}
      </Button>
    );
  }
  return (
    <>
      <p className="text-center text-sm">
        {tied.length > 1 ? t('finish_tie', { count: tied.length }) : t('finish_sure')}
      </p>
      {tied.length > 1 && !state.suddenDeath && (
        <Button variant="secondary" fullWidth onPress={onDecide}>
          {t('deciding_question')}
        </Button>
      )}
      <Button variant="secondary" fullWidth onPress={() => send({ type: 'quiz/finished' })}>
        {tied.length > 1 ? t('finish_shared') : t('finish_confirm')}
      </Button>
    </>
  );
}

/** Set, category, level, question. Tapping a question shows it in full, with the answer. */
function Picker({
  quiz,
  players,
  peers,
  deciding,
  onAsked,
  onBack,
}: {
  quiz: QuizState;
  players: GameState['players'];
  peers: readonly PeerInfo[];
  deciding: boolean;
  onAsked: () => void;
  onBack?: () => void;
}): ReactNode {
  const { t } = useTranslation('quiz');
  const { t: tc } = useTranslation('common');
  const send = useApp((s) => s.quiz);
  const lookAt = useApp((s) => s.lookAt);
  const source = useQuizSource(quiz.setHash);
  const [category, setCategory] = useState('');
  const [level, setLevel] = useState<Difficulty | 'all'>('all');
  const [viewing, setViewing] = useState<string | null>(null);

  const asked = new Set(quiz.history.map((q) => q.questionId));
  const categoryId = source?.categories.some((c) => c.id === category) === true ? category : source?.categories[0]?.id;
  const questions = (source?.questions ?? []).filter(
    (q) => q.category === categoryId && (level === 'all' || q.difficulty === level) && isPlayable(q),
  );
  const chosen = questions.find((q) => q.id === viewing);

  const ask = (question: Question): void => {
    send({
      type: 'quiz/asked',
      index: quiz.nextIndex,
      questionId: question.id,
      category: source?.categories.find((c) => c.id === question.category)?.name ?? '',
      difficulty: question.difficulty,
      nonce: newTurnNonce(),
      deciding,
    });
    onAsked();
  };

  return (
    <>
      {deciding && <Notice>{t('deciding')}</Notice>}
      <Card>
        <Card.Header>
          <Card.Title>{t('pick_question')}</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3">
          <SetChoice quiz={quiz} />
          <Downloading quiz={quiz} players={players} peers={peers} />
          {quiz.setHash !== '' && source === undefined && <Notice>{t('loading_set')}</Notice>}
          {source !== undefined && categoryId !== undefined && (
            <>
              <Select
                label={t('category')}
                value={categoryId}
                options={source.categories.map((c) => ({ value: c.id, label: c.name }))}
                onChange={setCategory}
              />
              <Select
                label={t('level')}
                value={level}
                options={[
                  { value: 'all', label: t('all_levels') },
                  ...DIFFICULTY_ORDER.map((d) => ({ value: d, label: tc(`tiers.${d}`) })),
                ]}
                onChange={setLevel}
              />
              {questions.length === 0 && <p className="text-sm text-muted">{t('no_questions')}</p>}
              {questions.map((q) => (
                <div key={q.id} className="rounded-xl border border-border/40">
                  <button
                    type="button"
                    aria-expanded={viewing === q.id}
                    className="flex w-full flex-col items-start gap-1.5 px-4 py-3 text-left text-sm"
                    onClick={() => {
                      setViewing(viewing === q.id ? null : q.id);
                      lookAt(q.id);
                    }}
                  >
                    <FormulaText text={q.prompt} />
                    <span className="flex flex-wrap items-center gap-2">
                      <TierBadge difficulty={q.difficulty} />
                      {asked.has(q.id) && <Chip size="sm">{t('already_asked')}</Chip>}
                    </span>
                  </button>
                  {chosen?.id === q.id && (
                    <div className="flex flex-col gap-2 px-4 pb-3 text-sm">
                      <ul className="flex flex-col gap-1">
                        {q.options.map((option, i) => (
                          <li key={i} className={i === q.answer ? 'text-success' : 'text-muted'}>
                            {i === q.answer ? '✓ ' : '· '}
                            <FormulaText text={option} />
                          </li>
                        ))}
                      </ul>
                      {q.explanation !== '' && (
                        <p className="text-xs text-muted">
                          <FormulaText text={q.explanation} />
                        </p>
                      )}
                      {quiz.seen.includes(q.id) && <Notice tone="warn">{t('seen_before')}</Notice>}
                      <Button variant="primary" onPress={() => ask(q)}>
                        {t('ask_this')}
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </>
          )}
        </Card.Content>
      </Card>
      {onBack !== undefined && (
        <Button variant="ghost" fullWidth onPress={onBack}>
          {tc('actions.back')}
        </Button>
      )}
    </>
  );
}

const BUILT_IN: Readonly<Record<Locale, string>> = { en: 'Dohhh (English)', nl: 'Dohhh (Nederlands)' };

function SetChoice({ quiz }: { quiz: QuizState }): ReactNode {
  const { t } = useTranslation('quiz');
  const send = useApp((s) => s.quiz);
  const chooseOwnSet = useApp((s) => s.chooseOwnSet);
  const locale = useApp((s) => s.locale);
  const sets = useSets((s) => s.sets);
  const load = useSets((s) => s.load);
  useEffect(() => void load(), [load]);

  // Start with the built-in questions, so a quiz can begin without any setup.
  useEffect(() => {
    if (quiz.setHash === '') send({ type: 'quiz/set', setHash: PACK_HASHES[locale], name: BUILT_IN[locale] });
  }, [quiz.setHash, locale, send]);

  const own = sets.filter((set) => set.questions.some(isPlayable)).map((set) => ({ set, hash: setHash(set) }));
  const options = [
    ...(['en', 'nl'] as const).map((l) => ({ value: PACK_HASHES[l], label: BUILT_IN[l] })),
    ...own.map(({ set, hash }) => ({ value: hash, label: set.name })),
  ];
  // Chosen by an earlier quiz master, from their phone.
  if (quiz.setHash !== '' && !options.some((option) => option.value === quiz.setHash)) {
    options.push({ value: quiz.setHash, label: quiz.setName });
  }
  return (
    <Select
      label={t('question_set')}
      value={quiz.setHash}
      options={options}
      onChange={(hash) => {
        const mine = own.find((o) => o.hash === hash);
        if (mine !== undefined) chooseOwnSet(mine.set);
        else {
          const builtIn = localeForHash(hash);
          if (builtIn !== undefined) send({ type: 'quiz/set', setHash: hash, name: BUILT_IN[builtIn] });
        }
      }}
    />
  );
}

/** Which phones do not have the set yet. They can still answer A to D when it is read out. */
function Downloading({
  quiz,
  players,
  peers,
}: {
  quiz: QuizState;
  players: GameState['players'];
  peers: readonly PeerInfo[];
}): ReactNode {
  const { t } = useTranslation('quiz');
  if (quiz.setHash === '' || localeForHash(quiz.setHash) !== undefined) return null;
  const names = peers
    .filter((peer) => !peer.sets.includes(quiz.setHash))
    .map((peer) => players[peer.player]?.username ?? t('someone'));
  if (names.length === 0) return null;
  return <Notice tone="warn">{t('downloading', { names: names.join(', ') })}</Notice>;
}
