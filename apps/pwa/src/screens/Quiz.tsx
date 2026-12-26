import {
  answeringTeams,
  isBanned,
  questionPending,
  teamOf,
  type GameState,
  type QuizState,
} from '@dohhh/engine';
import { Button, Card, Input } from '@heroui/react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { useQuizSource } from '../lib/quizSource.js';
import { useApp } from '../lib/store.js';
import {
  ConnectionPill,
  Notice,
  PlayerTag,
  Screen,
  useElapsed,
} from '../ui/atoms.jsx';
import { ErrorNotice, SyncWarnings } from '../ui/notices.jsx';
import { Outcome, QuestionCard } from '../ui/quizQuestion.jsx';
import { Standings } from '../ui/standings.jsx';
import { QuizMaster } from './QuizMaster.jsx';

const TAKEOVER_AFTER_MS = 30_000;

export function Quiz(): ReactNode {
  const { t } = useTranslation('quiz');
  const { t: tc } = useTranslation('common');
  const snapshot = useApp((s) => s.snapshot);
  const identity = useApp((s) => s.identity);
  const leave = useApp((s) => s.leave);
  const state = snapshot?.state ?? null;
  if (snapshot === null || state === null || state.quiz === null || identity === null) return null;
  const { quiz } = state;

  if (isBanned(state, identity.id)) {
    return (
      <Screen title={state.name}>
        <Notice tone="danger">{t('lobby:removed')}</Notice>
        <Button variant="ghost" onPress={leave}>
          {tc('actions.leave')}
        </Button>
      </Screen>
    );
  }

  const isMaster = quiz.masterId === identity.id;
  const masterName = state.players[quiz.masterId]?.username ?? t('someone');
  // Someone else being in touch with them is enough: events travel through that phone.
  const masterHere =
    isMaster ||
    snapshot.peers.some((peer) => peer.player === quiz.masterId || peer.sees.includes(quiz.masterId));

  return (
    <Screen
      title={state.name}
      subtitle={isMaster ? t('you_are_master') : t('master_is', { name: masterName })}
      aside={
        <ConnectionPill
          status={snapshot.status}
          peerCount={snapshot.peerCount}
          everConnected={snapshot.everConnected}
        />
      }
    >
      <ErrorNotice />
      <SyncWarnings />
      {!masterHere && <TakeOver key={quiz.masterId} name={masterName} me={identity.id} />}
      {isMaster ? (
        <QuizMaster state={state} quiz={quiz} peers={snapshot.peers} />
      ) : (
        <Player state={state} quiz={quiz} me={identity.id} />
      )}
      <Standings state={state} />
      {(isMaster || state.hostId === identity.id) && <Appoint state={state} quiz={quiz} />}
      <LeaveButton onLeave={leave} />
    </Screen>
  );
}

/** Mounted only while the quiz master is out of reach, so the wait restarts when they return. */
function TakeOver({ name, me }: { name: string; me: string }): ReactNode {
  const { t } = useTranslation('quiz');
  const appoint = useApp((s) => s.appointQuizMaster);
  if (!useElapsed(TAKEOVER_AFTER_MS)) return null;
  return (
    <Notice tone="warn">
      <div className="flex flex-col gap-2">
        <span>{t('master_gone', { name })}</span>
        <Button variant="secondary" size="sm" onPress={() => appoint(me)}>
          {t('take_over')}
        </Button>
      </div>
    </Notice>
  );
}

function Player({ state, quiz, me }: { state: GameState; quiz: QuizState; me: string }): ReactNode {
  const { t } = useTranslation('quiz');
  const send = useApp((s) => s.quiz);
  const { current } = quiz;
  const team = teamOf(state, me);
  const source = useQuizSource(current?.setHash ?? quiz.setHash);
  const question = source?.questions.find((q) => q.id === current?.questionId);
  const mayAnswer = team !== undefined && answeringTeams(state).includes(team.id);

  return (
    <>
      {team === undefined && <JoinTeam state={state} blocked={questionPending(quiz)} />}
      {current === null ? (
        <Notice>{t('waiting_first')}</Notice>
      ) : (
        <>
          <QuestionCard
            current={current}
            question={question}
            picked={team === undefined ? undefined : current.answers[team.id]}
            {...(current.stage === 'open' && mayAnswer
              ? {
                  onPick: (chosenIndex: number) =>
                    send({ type: 'quiz/answered', index: current.index, chosenIndex }),
                }
              : {})}
          />
          <p className="text-center text-sm text-muted" aria-live="polite">
            {team !== undefined && !mayAnswer && current.stage !== 'revealed'
              ? t('sitting_out')
              : t(`player_stage.${current.stage}`)}
          </p>
          <Outcome state={state} current={current} question={question} />
        </>
      )}
    </>
  );
}

/** For latecomers, and for a quiz master who never had a team. */
function JoinTeam({ state, blocked }: { state: GameState; blocked: boolean }): ReactNode {
  const { t } = useTranslation('lobby');
  const { t: tq } = useTranslation('quiz');
  const sitWith = useApp((s) => s.sitWith);
  const addTeam = useApp((s) => s.addTeam);
  const [name, setName] = useState('');
  return (
    <Card>
      <Card.Header>
        <Card.Title>{tq('pick_team')}</Card.Title>
        {blocked && <Card.Description>{tq('pick_team_blocked')}</Card.Description>}
      </Card.Header>
      <Card.Content className="flex flex-col gap-2">
        {state.teams.map((team) => (
          <Button key={team.id} variant="secondary" isDisabled={blocked} onPress={() => sitWith(team.id)}>
            {team.name}
          </Button>
        ))}
        <div className="flex gap-2">
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t('teams.name_placeholder')}
            aria-label={t('teams.name_label')}
            maxLength={24}
            fullWidth
          />
          <Button
            variant="secondary"
            isDisabled={name.trim() === ''}
            onPress={() => {
              addTeam(name.trim());
              setName('');
            }}
          >
            {t('teams.add')}
          </Button>
        </div>
      </Card.Content>
    </Card>
  );
}

/** Hand over the quiz master role, for the quiz master and the host. */
function Appoint({ state, quiz }: { state: GameState; quiz: QuizState }): ReactNode {
  const { t } = useTranslation('quiz');
  const appoint = useApp((s) => s.appointQuizMaster);
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const pending = questionPending(quiz);

  useEffect(() => {
    setOpen(false);
    setChosen(null);
  }, [quiz.masterId]);

  if (!open) {
    return (
      <Button variant="ghost" fullWidth isDisabled={pending} onPress={() => setOpen(true)}>
        {t('change_master')}
      </Button>
    );
  }
  const candidates = Object.values(state.players)
    .filter((player) => player.id !== quiz.masterId && !state.bannedIds.includes(player.id))
    // The previous quiz master first: handing back is the common case.
    .sort((a, b) => Number(b.id === quiz.previousMasterId) - Number(a.id === quiz.previousMasterId));
  const emptied = state.teams.find((team) => team.memberIds.length === 1 && team.memberIds[0] === chosen);
  return (
    <Card variant="secondary">
      <Card.Header>
        <Card.Title className="text-base">{t('change_master')}</Card.Title>
        <Card.Description>{t('change_master_description')}</Card.Description>
      </Card.Header>
      <Card.Content className="flex flex-col gap-2">
        {candidates.map((player) => (
          <Button
            key={player.id}
            variant={chosen === player.id ? 'primary' : 'secondary'}
            aria-pressed={chosen === player.id}
            onPress={() => setChosen(player.id)}
          >
            <PlayerTag id={player.id} username={player.username} />
            {player.id === quiz.previousMasterId && ` (${t('previous_master')})`}
          </Button>
        ))}
        {emptied !== undefined && <Notice tone="warn">{t('team_empties', { name: emptied.name })}</Notice>}
        <div className="flex gap-2">
          <Button variant="ghost" fullWidth onPress={() => setOpen(false)}>
            {t('cancel')}
          </Button>
          <Button
            variant="primary"
            fullWidth
            isDisabled={chosen === null || pending}
            onPress={() => {
              if (chosen !== null) appoint(chosen);
            }}
          >
            {t('confirm_master')}
          </Button>
        </div>
      </Card.Content>
    </Card>
  );
}

function LeaveButton({ onLeave }: { onLeave: () => void }): ReactNode {
  const { t } = useTranslation('quiz');
  const [sure, setSure] = useState(false);
  return (
    <Button variant="ghost" fullWidth onPress={() => (sure ? onLeave() : setSure(true))}>
      {sure ? t('leave_confirm') : t('leave')}
    </Button>
  );
}

