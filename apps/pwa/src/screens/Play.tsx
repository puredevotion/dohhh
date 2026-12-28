import {
  activeQuestion,
  actingTeam,
  canAnswer,
  canChooseDifficulty,
  canDraw,
  canJoinLate,
  categoryName,
  currentTeamId,
  DIFFICULTY_ORDER,
  DIFFICULTY_TIERS,
  isActingPlayer,
  isBanned,
  nextPicker,
  questionById,
  scoreboard,
  teamOf,
  turnPhase,
  type CategoryId,
  type ContentPack,
  type Difficulty,
  type GameState,
  type Locale,
  type PlayerId,
  type TurnPhase,
  type TurnRecord,
} from '@dohhh/engine';
import type { SessionSnapshot } from '@dohhh/net';
import { Button, Card, Chip, ProgressBar } from '@heroui/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { localeForHash, usePack } from '../lib/packs.js';
import { isConnected } from '../lib/presence.js';
import { SOLO_DEAL_DELAY_MS, useApp } from '../lib/store.js';
import {
  ConnectionPill,
  FormulaText,
  Notice,
  PlayerTag,
  Screen,
  StalledWarning,
  TierBadge,
  useElapsed,
} from '../ui/atoms.jsx';
import { Invite, KickButton, LeaveGame } from '../ui/game.jsx';
import { LanguageFlags } from '../ui/language.jsx';
import { ErrorNotice, SyncWarnings } from '../ui/notices.jsx';

export function Play(): ReactNode {
  const { t } = useTranslation('play');
  const { t: tc } = useTranslation('common');
  const snapshot = useApp((s) => s.snapshot);
  const identity = useApp((s) => s.identity);
  const leave = useApp((s) => s.leave);
  const pack = useApp((s) => s.session?.pack);

  const state = snapshot?.state ?? null;
  if (state === null || identity === null || snapshot === null || pack === undefined) return null;

  if (isBanned(state, identity.id)) {
    return (
      <Screen title={state.name}>
        <Notice tone="danger">{t('banned.notice')}</Notice>
        <Button variant="ghost" fullWidth onPress={leave}>
          {tc('actions.leave')}
        </Button>
      </Screen>
    );
  }
  return <Table snapshot={snapshot} state={state} me={identity.id} gamePack={pack} />;
}

function Table({
  snapshot,
  state,
  me,
  gamePack,
}: {
  snapshot: SessionSnapshot;
  state: GameState;
  me: PlayerId;
  gamePack: ContentPack;
}): ReactNode {
  const { t } = useTranslation('play');
  const deal = useApp((s) => s.deal);
  const pickCategory = useApp((s) => s.pickCategory);
  const bet = useApp((s) => s.bet);
  const answer = useApp((s) => s.answer);
  const callTime = useApp((s) => s.callTime);
  const locale = useApp((s) => s.locale);
  const pack = useOwnLanguage(gamePack);

  const { active } = state;
  const phase = turnPhase(state);
  const clock = useTurnClock(state, phase);
  useAutoDeal(state, me, deal);
  useAutoTimeout(state, me, clock, callTime);

  const acting = scoreboard(state).find((row) => row.isActing);
  const question = activeQuestion(state, pack);
  const lastTurn = state.history.at(-1) ?? null;
  const pickerId = active === null ? nextPicker(state) : active.pickerId;
  // minTeams: 1 is only ever set by hostSolo - see rules.ts. A solo game has
  // no network at all (createLocalTransport), so a connection pill or a
  // "nobody's here" warning would just be misleading chrome, not signal.
  const solo = state.rules.minTeams === 1;
  // With company there is no pause between turns, so the last answer stays up to
  // be read until the next question takes its place (R-18).
  const previous = !solo && lastTurn !== null && (
    <Outcome record={lastTurn} state={state} gamePack={gamePack} pack={pack} />
  );

  return (
    <Screen
      banner={<TurnBanner state={state} me={me} pickerId={pickerId} phase={phase} clock={clock} onCallTime={callTime} />}
      title={state.name}
      subtitle={
        state.suddenDeath
          ? t('subtitle.sudden_death')
          : state.endgameArmedRound !== null
            ? t('subtitle.final_round')
            : t('subtitle.round', { round: state.roundIndex + 1, target: state.rules.targetScore })
      }
      aside={
        solo ? undefined : (
          <ConnectionPill
            status={snapshot.status}
            peerCount={snapshot.peerCount}
            everConnected={snapshot.everConnected}
          />
        )
      }
    >
      <ErrorNotice />
      {!solo && <SyncWarnings />}

      {!solo && (
        <StalledWarning
          status={snapshot.status}
          peerCount={snapshot.peerCount}
          everConnected={snapshot.everConnected}
          // Mid-game, a drop is urgent - no reason to wait out the same 2
          // minutes a pre-game "nobody's here yet" lobby gets.
          afterMs={15_000}
        />
      )}

      {!solo && <UnexpectedPeerWarning state={state} peerCount={snapshot.peerCount} />}

      <TurnAnnouncer state={state} lastTurn={lastTurn} actingTeamName={acting?.team.name ?? null} />

      {teamOf(state, me) === undefined && <NoTeam state={state} me={me} />}

      <Scores state={state} me={me} />

      {phase === null && (
        <>
          {solo && lastTurn !== null && (
            <Outcome record={lastTurn} state={state} gamePack={gamePack} pack={pack} />
          )}
          {solo && <SoloDealCountdown state={state} />}
        </>
      )}

      {active !== null && phase === 'category' && (
        <ChooseCategory
          key={active.turnIndex}
          state={state}
          me={me}
          pickerId={pickerId}
          pickerHere={pickerId === null || isConnected(snapshot, me, pickerId)}
          options={active.categoryOptions}
          onPick={pickCategory}
          locale={locale}
        />
      )}

      {active !== null && phase === 'difficulty' && (
        <ChooseTier
          key={active.turnIndex}
          canChoose={canChooseDifficulty(state, me)}
          teamName={acting?.team.name ?? ''}
          categoryName={categoryName(active.categoryId ?? '', locale)}
          onPick={bet}
        />
      )}

      {active !== null && question !== null && (
        <LiveQuestion
          key={active.turnIndex}
          state={state}
          canAnswerNow={canAnswer(state, me)}
          iAmActing={isActingPlayer(state, me)}
          prompt={question.question.prompt}
          options={question.options}
          repeat={active.repeat}
          categoryName={categoryName(active.categoryId ?? '', locale)}
          difficulty={active.difficulty ?? 'bscba'}
          onAnswer={answer}
        />
      )}

      {phase !== 'answer' && previous}

      <GameOptions state={state} me={me} solo={solo} />
    </Screen>
  );
}

/** The game's questions in this player's language. The game's own until that has loaded. */
function useOwnLanguage(gamePack: ContentPack): ContentPack {
  const locale = useApp((s) => s.locale);
  const gameLocale = useApp((s) => localeForHash(s.session?.packHash ?? ''));
  const translate = gameLocale !== undefined && gameLocale !== locale;
  const own = usePack(translate ? locale : undefined);
  return translate ? (own ?? gamePack) : gamePack;
}

/**
 * Always in view: what this player has to do now, and how long there is. It says
 * something different to everyone at the table, because "Reds to play" left each
 * of them to work out what that meant for them.
 */
function TurnBanner({
  state,
  me,
  pickerId,
  phase,
  clock,
  onCallTime,
}: {
  state: GameState;
  me: PlayerId;
  pickerId: PlayerId | null;
  phase: TurnPhase | null;
  clock: Clock | null;
  onCallTime: () => void;
}): ReactNode {
  const { t } = useTranslation('play');
  const team = actingTeam(state);
  const acting = isActingPlayer(state, me);
  const solo = state.rules.minTeams === 1;
  const values = {
    team: team?.name ?? '',
    name: (pickerId === null ? undefined : state.players[pickerId]?.username) ?? t('someone'),
    // "Jouw beurt" for a team of one, "Jullie beurt" for more.
    count: team?.memberIds.length ?? 1,
  };
  const picking = phase === null || phase === 'category';
  const myMove = picking ? pickerId === me : acting;
  const line = solo
    ? t(`role.solo_${phase ?? 'between'}`)
    : t(`role.${picking ? 'category' : phase}_${picking && pickerId === me ? 'picker' : acting ? 'acting' : 'watching'}`, values);
  const tier = DIFFICULTY_TIERS[state.active?.difficulty ?? 'bscba'];

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-3">
        <p
          data-testid="role"
          className={`min-w-0 text-base font-semibold leading-snug ${myMove ? 'text-accent' : ''}`}
        >
          {line}
        </p>
        <LanguageFlags />
      </div>
      {clock !== null && <TimeBar clock={clock} />}
      {/* A few seconds' grace: every phone keeps its own clock, and by then one of
          them has normally moved the game on already. */}
      {clock !== null && clock.remaining < -3_000 && teamOf(state, me) !== undefined && (
        <div className="flex flex-col gap-1">
          <Button variant="secondary" size="sm" fullWidth onPress={onCallTime}>
            {t(phase === 'category' ? 'time_up.pick' : 'time_up.end')}
          </Button>
          <p className="text-center text-xs text-muted">
            {t(phase === 'category' ? 'time_up.pick_note' : 'time_up.end_note', {
              team: values.team,
              penalty: tier.penalty,
            })}
          </p>
        </div>
      )}
    </div>
  );
}

function TimeBar({ clock }: { clock: Clock }): ReactNode {
  const { t } = useTranslation('play');
  const lowTimeMessage = useLowTimeAnnouncement(clock.remaining, clock.key);
  const fraction = Math.max(0, Math.min(1, clock.remaining / clock.duration));
  return (
    <div className="flex items-center gap-3">
      <ProgressBar value={Math.round(fraction * 100)} aria-hidden size="sm" className="flex-1">
        <ProgressBar.Track>
          <ProgressBar.Fill
            style={{
              width: `${fraction * 100}%`,
              backgroundColor: timeoutBarColor(fraction),
              transition: 'width 200ms linear, background-color 200ms linear',
            }}
          />
        </ProgressBar.Track>
      </ProgressBar>
      <span
        role="timer"
        className={`font-mono text-sm tabular-nums ${clock.remaining <= 10_000 ? 'text-danger-text' : 'text-muted'}`}
      >
        {t('seconds', { seconds: Math.max(0, Math.ceil(clock.remaining / 1000)) })}
      </span>
      <span aria-live="assertive" role="status" className="sr-only">
        {lowTimeMessage}
      </span>
    </div>
  );
}

/** Watching, and if the rules allow it, a way in: an existing team, never a new one (R-9). */
function NoTeam({ state, me }: { state: GameState; me: PlayerId }): ReactNode {
  const { t } = useTranslation('play');
  const sitWith = useApp((s) => s.sitWith);
  if (state.players[me] === undefined && state.locked) {
    return <Notice tone="warn">{t('lobby:closed')}</Notice>;
  }
  if (!canJoinLate(state, me)) return <Notice>{t('watching_notice')}</Notice>;
  return (
    <Card>
      <Card.Header>
        <Card.Title>{t('late_join.title')}</Card.Title>
        <Card.Description>{t('late_join.description')}</Card.Description>
      </Card.Header>
      <Card.Content className="flex flex-col gap-2">
        {state.teams
          .filter((team) => state.scores[team.id] !== undefined)
          .map((team) => (
            <Button key={team.id} variant="secondary" fullWidth onPress={() => sitWith(team.id)}>
              {t('late_join.join', { team: team.name })}
            </Button>
          ))}
      </Card.Content>
    </Card>
  );
}

/** Everything that is not the turn: who is on which team, letting someone in, going home. */
function GameOptions({ state, me, solo }: { state: GameState; me: PlayerId; solo: boolean }): ReactNode {
  const { t } = useTranslation('play');
  const [open, setOpen] = useState(false);
  if (solo) return <LeaveGame />;
  if (!open) {
    return (
      <Button variant="ghost" fullWidth onPress={() => setOpen(true)}>
        {t('options.show')}
      </Button>
    );
  }
  const spectators = state.spectatorIds;
  const row = (id: PlayerId): ReactNode => (
    <div key={id} className="flex items-center justify-between gap-2">
      <PlayerTag id={id} username={state.players[id]?.username ?? t('someone')} />
      {state.hostId === me && id !== me && <KickButton playerId={id} />}
    </div>
  );
  return (
    <>
      <Card variant="secondary">
        <Card.Header>
          <Card.Title className="text-base">{t('options.players')}</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3 text-sm">
          {state.teams
            .filter((team) => team.memberIds.length > 0)
            .map((team) => (
              <div key={team.id} className="flex flex-col gap-1">
                <span className="text-xs text-muted">{team.name}</span>
                {team.memberIds.map(row)}
              </div>
            ))}
          {spectators.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted">{t('options.watching')}</span>
              {spectators.map(row)}
            </div>
          )}
        </Card.Content>
      </Card>
      <Invite state={state} />
      <LeaveGame />
    </>
  );
}

/**
 * Anyone in the WebRTC room gets full backfill (that is what "no server, no
 * gatekeeper" means) - a stranger who merely learned the join code can sit
 * in as a silent observer with no signal ever telling the real players
 * they're there, short of counting connections by hand. This counts for
 * them: known players vs. actual peers, with a grace window before
 * flagging anything, since a genuine joiner's own `player/joined` takes a
 * moment to land after their connection does.
 */
function UnexpectedPeerWarning({
  state,
  peerCount,
}: {
  state: GameState;
  peerCount: number;
}): ReactNode {
  const { t } = useTranslation('play');
  const settled = useElapsed(5_000);
  const knownPlayers = Object.keys(state.players).length;
  const deviceCount = peerCount + 1;
  if (!settled || deviceCount <= knownPlayers) return null;
  return (
    <Notice tone="warn">
      {t('unexpected_peer', { count: knownPlayers, deviceCount, knownPlayers })}
    </Notice>
  );
}

/**
 * Sighted players get instant visual feedback the moment a score changes or
 * the turn passes - a screen-reader user got nothing proactive at all until
 * this, only whatever they happened to already be focused on. One
 * `aria-live` region, updated on the two events that actually matter here:
 * a turn resolving (right/wrong/timed out, and by how much) and the turn
 * passing to a new team.
 */
function TurnAnnouncer({
  state,
  lastTurn,
  actingTeamName,
}: {
  state: GameState;
  lastTurn: TurnRecord | null;
  actingTeamName: string | null;
}): ReactNode {
  const { t } = useTranslation('play');
  const [message, setMessage] = useState('');
  const lastAnnouncedTurn = useRef<number | null>(null);
  const lastAnnouncedActor = useRef<string | null>(null);

  // One effect, not two: a wrong or timed-out answer passing the turn changes
  // both `lastTurn` and `actingTeamName` in the same state transition, and
  // two independent effects both calling setMessage in that case would race
  // - whichever runs second wins, silently dropping the outcome half of the
  // announcement in exactly the case (turn passing) where it matters most.
  useEffect(() => {
    const turnChanged = lastTurn !== null && lastAnnouncedTurn.current !== lastTurn.turnIndex;
    const actorChanged = actingTeamName !== null && lastAnnouncedActor.current !== actingTeamName;
    if (!turnChanged && !actorChanged) return;

    const parts: string[] = [];
    if (turnChanged && lastTurn !== null) {
      lastAnnouncedTurn.current = lastTurn.turnIndex;
      const team = state.teams.find((team) => team.id === lastTurn.teamId)?.name ?? t('announcer.they');
      const outcome = lastTurn.timedOut
        ? t('announcer.ran_out_of_time')
        : lastTurn.correct
          ? t('announcer.were_right')
          : t('announcer.were_wrong');
      const delta = lastTurn.delta > 0 ? `+${lastTurn.delta}` : `${lastTurn.delta}`;
      parts.push(t('announcer.outcome', { team, outcome, delta }));
    }
    if (actorChanged && actingTeamName !== null) {
      lastAnnouncedActor.current = actingTeamName;
      parts.push(t('announcer.turn', { team: actingTeamName }));
    }
    setMessage(parts.join(' '));
  }, [lastTurn, actingTeamName, state.teams]);

  return (
    <div aria-live="polite" role="status" className="sr-only">
      {message}
    </div>
  );
}

function Scores({ state, me }: { state: GameState; me: string }): ReactNode {
  const { t } = useTranslation('play');
  const rows = scoreboard(state);
  const myTeamId = teamOf(state, me)?.id;
  return (
    <div className="flex flex-col gap-2">
      {rows.map((row) => (
        <div
          key={row.team.id}
          className={`rounded-xl border px-3 py-2 ${
            row.isActing ? 'border-accent/60 bg-accent/5' : 'border-border/30'
          }`}
        >
          <div className="flex items-baseline justify-between gap-3">
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate text-sm font-medium">{row.team.name}</span>
              {row.team.id === myTeamId && (
                <Chip color="success" variant="soft" size="sm">
                  {t('scores.you')}
                </Chip>
              )}
              {row.isActing && (
                <Chip color="accent" variant="soft" size="sm">
                  {t('scores.playing')}
                </Chip>
              )}
            </span>
            <span className="font-mono text-sm tabular-nums">{row.score}</span>
          </div>
          <ProgressBar
            value={Math.round(row.progress * 100)}
            aria-label={t('scores.progress_label', { team: row.team.name, target: state.rules.targetScore })}
            size="sm"
            color={row.isLeader ? 'success' : 'default'}
            className="mt-2"
          >
            <ProgressBar.Track>
              <ProgressBar.Fill style={{ width: `${Math.round(row.progress * 100)}%` }} />
            </ProgressBar.Track>
          </ProgressBar>
        </div>
      ))}
      {state.streak > 1 && (
        <p className="text-center text-xs text-muted">
          {t('scores.streak', { count: state.streak })}
        </p>
      )}
    </div>
  );
}

/**
 * The solo dealer's between-turns pause, visible rather than silent: a
 * countdown so it's clear something is about to happen (not stuck), and a
 * "Continue" button because the outcome card above is worth reading once,
 * not necessarily for the full pause on every turn - see the delay's own
 * rationale on `attachSoloBot` in store.ts.
 */
function SoloDealCountdown({ state }: { state: GameState }): ReactNode {
  const { t } = useTranslation('play');
  const { t: tc } = useTranslation('common');
  const continueSolo = useApp((s) => s.continueSolo);
  const remaining = useCountdown(`${state.gameId}:${state.turnIndex}:solo-deal`, SOLO_DEAL_DELAY_MS);
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-border/40 px-4 py-3">
      <span className="font-mono text-sm tabular-nums text-muted">
        {t('solo_deal_countdown.next_question_in', { seconds: Math.max(0, Math.ceil(remaining / 1000)) })}
      </span>
      <Button variant="secondary" size="sm" onPress={continueSolo}>
        {tc('actions.continue')}
      </Button>
    </div>
  );
}

function Outcome({
  record,
  state,
  gamePack,
  pack,
}: {
  record: TurnRecord;
  state: GameState;
  /** The pack the record was made with. */
  gamePack: ContentPack;
  /** The pack this player reads. */
  pack: ContentPack;
}): ReactNode {
  const { t } = useTranslation('play');
  const question = questionById(pack, record.questionId);
  // The record holds the text in the game's language; both packs have the options in the same order.
  const chosen = questionById(gamePack, record.questionId)?.options.indexOf(record.chosenText ?? '') ?? -1;
  const chosenText = question?.options[chosen] ?? record.chosenText;
  const team = state.teams.find((team) => team.id === record.teamId);
  const correctText = question?.options[question.answer];
  const outcome = record.timedOut
    ? t('outcome.ran_out_of_time')
    : record.correct
      ? t('outcome.were_right')
      : t('outcome.were_wrong');

  return (
    <Card variant={record.correct ? 'secondary' : 'tertiary'}>
      <Card.Header>
        <Card.Title className="flex items-center justify-between gap-3 text-base">
          <span>
            {team?.name ?? t('outcome.they')} {outcome}
          </span>
          <span
            className={`font-mono tabular-nums ${record.delta > 0 ? 'text-success' : 'text-danger-text'}`}
          >
            {record.delta > 0 ? `+${record.delta}` : record.delta}
          </span>
        </Card.Title>
      </Card.Header>
      {question !== undefined && (
        <Card.Content className="flex flex-col gap-2 text-sm">
          <p className="text-default-foreground">
            <FormulaText text={question.prompt} />
          </p>
          {chosenText !== null && (
            <p>
              <span className="text-muted">
                {record.correct ? t('outcome.answered') : t('outcome.they_said')}
              </span>
              <span
                className={`font-medium ${record.correct ? 'text-success' : 'text-danger-text'}`}
              >
                <FormulaText text={chosenText} />
              </span>
            </p>
          )}
          {!record.correct && correctText !== undefined && (
            <p>
              <span className="text-muted">{t('outcome.answer')}</span>
              <span className="font-medium text-success">
                <FormulaText text={correctText} />
              </span>
            </p>
          )}
          <p className="text-muted">
            <FormulaText text={question.explanation} />
          </p>
        </Card.Content>
      )}
    </Card>
  );
}

/**
 * Three categories, picked from the bag, offered to one player off the acting
 * team (R-10). Everybody else reads who that is, and gets no buttons.
 */
function ChooseCategory({
  state,
  me,
  pickerId,
  pickerHere,
  options,
  onPick,
  locale,
}: {
  state: GameState;
  me: PlayerId;
  pickerId: PlayerId | null;
  pickerHere: boolean;
  options: readonly CategoryId[];
  locale: Locale;
  onPick: (categoryId: CategoryId) => void;
}): ReactNode {
  const { t } = useTranslation('play');
  const [pending, setPending] = useState(false);
  const team = actingTeam(state);
  // Solo: the local dealer picks at once.
  if (pickerId === null) return null;
  const values = {
    team: team?.name ?? '',
    name: state.players[pickerId]?.username ?? t('someone'),
    count: team?.memberIds.length ?? 1,
  };

  if (pickerId !== me) {
    return (
      <Card>
        <Card.Header>
          <Card.Title>{t('choose_category.title_other', values)}</Card.Title>
          <Card.Description>
            {isActingPlayer(state, me)
              ? t('choose_category.description_acting', values)
              : t('choose_category.description_other', values)}
          </Card.Description>
        </Card.Header>
        {!pickerHere && (
          <Card.Content>
            <p className="text-sm text-warning">{t('choose_category.picker_away', values)}</p>
          </Card.Content>
        )}
      </Card>
    );
  }

  const others = state.teams.filter((t2) => t2.id !== team?.id).flatMap((t2) => t2.memberIds).length;
  return (
    <div className="flex flex-col gap-3">
      <div>
        <h2 className="text-lg font-semibold">{t('choose_category.title_picker', values)}</h2>
        <p className="mt-1 text-sm text-muted">
          {others > 1
            ? t('choose_category.description_picker_rotates')
            : t('choose_category.description_picker')}
        </p>
      </div>
      {options.map((categoryId) => (
        <button
          key={categoryId}
          type="button"
          disabled={pending}
          onClick={() => {
            if (pending) return;
            setPending(true);
            onPick(categoryId);
          }}
          className="no-select rounded-2xl border border-accent/50 bg-accent/5 px-4 py-4 text-left transition hover:border-accent hover:bg-accent/10 disabled:cursor-default disabled:opacity-60"
        >
          <span className="font-medium">{categoryName(categoryId, locale)}</span>
        </button>
      ))}
    </div>
  );
}

function ChooseTier({
  canChoose,
  teamName,
  categoryName,
  onPick,
}: {
  canChoose: boolean;
  teamName: string;
  categoryName: string;
  onPick: (difficulty: Difficulty) => void;
}): ReactNode {
  const { t } = useTranslation('play');
  const { t: tc } = useTranslation('common');
  const [pending, setPending] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <Card.Header>
          <Card.Description>
            {canChoose ? t('choose_tier.your_category_is') : t('choose_tier.their_category_is', { team: teamName })}
          </Card.Description>
          <Card.Title className="text-2xl">{categoryName}</Card.Title>
        </Card.Header>
        <Card.Content>
          <p className="text-sm text-muted">
            {canChoose
              ? t('choose_tier.betting_question')
              : t('choose_tier.waiting_for_team', { team: teamName })}
          </p>
        </Card.Content>
      </Card>

      {canChoose && (
        <div className="flex flex-col gap-3">
          {DIFFICULTY_ORDER.map((difficulty) => {
            const tier = DIFFICULTY_TIERS[difficulty];
            return (
              <button
                key={difficulty}
                type="button"
                disabled={pending}
                onClick={() => {
                  if (pending) return;
                  setPending(true);
                  onPick(difficulty);
                }}
                className={`no-select rounded-2xl border px-4 py-4 text-left transition hover:brightness-110 disabled:cursor-default disabled:opacity-60 ${
                  {
                    bscba: 'border-tier-bscba/50 bg-tier-bscba/10',
                    msc: 'border-tier-msc/50 bg-tier-msc/10',
                    phd: 'border-tier-phd/50 bg-tier-phd/10',
                    professor: 'border-tier-professor/50 bg-tier-professor/10',
                  }[difficulty]
                }`}
              >
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-medium">{tc(`tiers.${difficulty}`)}</span>
                  <span className="font-mono text-sm tabular-nums">
                    <span className="text-success">+{tier.award}</span>
                    <span className="text-muted"> / </span>
                    <span className="text-danger-text">{tier.penalty}</span>
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted">
                  {t('choose_tier.seconds_to_answer', { seconds: tier.timeoutMs / 1000 })}
                </p>
                {tier.maxStreak != null && (
                  <p className="mt-0.5 text-xs text-muted">
                    {tc('tiers.max_streak_note', { count: tier.maxStreak })}
                  </p>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Color stops the answer timeout bar sweeps through as time runs out, evenly spaced across the full duration. */
const TIMEOUT_BAR_STOPS: readonly [number, number, number][] = [
  [34, 197, 94], // green (success) - plenty of time left
  [234, 179, 8], // yellow - time to commit
  [249, 115, 22], // orange - answer now
  [239, 68, 68], // red (danger) - out of time
];

/**
 * Interpolates across {@link TIMEOUT_BAR_STOPS} by fraction of time remaining
 * (1 = full time, 0 = expired), so the bar's color is a continuous sweep
 * rather than three abrupt jumps - it reads as one bar draining, not a
 * traffic light switching between states.
 */
function timeoutBarColor(fraction: number): string {
  const clamped = Math.max(0, Math.min(1, fraction));
  const segments = TIMEOUT_BAR_STOPS.length - 1;
  // Stops are ordered green-to-red for a *counting-down* fraction, so walk
  // them from the high (green) end as fraction falls from 1 to 0.
  const scaled = (1 - clamped) * segments;
  const index = Math.min(segments - 1, Math.floor(scaled));
  const t = scaled - index;
  // index is clamped to [0, segments - 1] above, so both lookups are always
  // in bounds; noUncheckedIndexedAccess can't see that statically.
  const [r1, g1, b1] = TIMEOUT_BAR_STOPS[index]!;
  const [r2, g2, b2] = TIMEOUT_BAR_STOPS[index + 1]!;
  const lerp = (a: number, b: number) => Math.round(a + (b - a) * t);
  return `rgb(${lerp(r1, r2)}, ${lerp(g1, g2)}, ${lerp(b1, b2)})`;
}

function LiveQuestion({
  state,
  canAnswerNow,
  iAmActing,
  prompt,
  options,
  repeat,
  categoryName,
  difficulty,
  onAnswer,
}: {
  state: GameState;
  canAnswerNow: boolean;
  iAmActing: boolean;
  prompt: string;
  options: readonly string[];
  repeat: boolean;
  categoryName: string;
  difficulty: Difficulty;
  onAnswer: (index: number) => void;
}): ReactNode {
  const { t } = useTranslation('play');
  const nominated = state.active?.nominatedId;
  const nominatedName = nominated == null ? null : state.players[nominated]?.username ?? null;

  // `canAnswerNow` only flips once the store re-renders, and mobile browsers can
  // fire touch and click within one tick: the first tap has to close the door.
  const [pending, setPending] = useState(false);
  const locked = pending || !canAnswerNow;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <TierBadge difficulty={difficulty} />
      </div>

      <Card>
        <Card.Header>
          <Card.Description>
            {categoryName}
            {repeat && t('live_question.repeat_suffix')}
          </Card.Description>
          <Card.Title className="text-xl leading-snug">
            <FormulaText text={prompt} />
          </Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-2.5">
          {options.map((option, index) => (
            <button
              key={option}
              type="button"
              disabled={locked}
              onClick={() => {
                if (pending) return;
                setPending(true);
                onAnswer(index);
              }}
              className={`no-select rounded-xl border px-4 py-3 text-left text-sm transition ${
                !locked
                  ? 'border-border/50 hover:border-accent/70 hover:bg-accent/10'
                  : 'cursor-default border-border/20 text-muted'
              }`}
            >
              <span className="mr-2 font-mono text-xs text-muted">
                {String.fromCharCode(65 + index)}
              </span>
              <FormulaText text={option} />
            </button>
          ))}
        </Card.Content>
      </Card>

      {iAmActing && nominatedName !== null && (
        <p className="text-center text-xs text-muted">
          {t('live_question.nominated_note', { name: nominatedName })}
        </p>
      )}
      {!iAmActing && (
        <p className="text-center text-sm text-muted">{t('live_question.opponent_note')}</p>
      )}
    </div>
  );
}

interface Clock {
  readonly key: string;
  readonly duration: number;
  /** Goes below zero once time is up. */
  readonly remaining: number;
}

/** The clock of whatever the turn is waiting for. Null between turns. */
function useTurnClock(state: GameState, phase: TurnPhase | null): Clock | null {
  const difficulty = state.active?.difficulty ?? 'bscba';
  const duration = DIFFICULTY_TIERS[difficulty].timeoutMs;
  const key = phase === null ? null : `${state.gameId}:${state.turnIndex}:${phase}`;
  const remaining = useCountdown(key, duration);
  return key === null ? null : { key, duration, remaining };
}

/** Players on another team, in an order every phone agrees on. */
const opponents = (state: GameState): PlayerId[] =>
  state.teams
    .filter((team) => team.id !== currentTeamId(state))
    .flatMap((team) => team.memberIds)
    .sort();

/**
 * Deals the next question without anyone having to press for it, from the phone
 * of whoever picks the category. If that phone is gone, the next one does it.
 */
function useAutoDeal(state: GameState, me: PlayerId, onDeal: () => void): void {
  const mayDeal = canDraw(state, me);
  const delay = nextPicker(state) === me ? 400 : 5_000 + opponents(state).indexOf(me) * 1_000;
  useEffect(() => {
    if (!mayDeal) return;
    const id = setTimeout(onDeal, delay);
    return () => clearTimeout(id);
  }, [mayDeal, state.turnIndex, delay, onDeal]);
}

/**
 * Ends the phase when its clock runs out, so a walked-away player cannot leave
 * the whole table stuck (R-3). Every phone at the table would do it, so they go
 * one after the other and the first one usually makes the rest unnecessary. The
 * acting team's own phones come last: in solo, or once the others have dropped,
 * they are the only ones left to do it.
 */
function useAutoTimeout(
  state: GameState,
  me: PlayerId,
  clock: Clock | null,
  onTimeout: () => void,
): void {
  const others = opponents(state);
  const place = others.indexOf(me);
  const delay = place !== -1 ? place * 600 : others.length === 0 ? 0 : 5_000;
  const enabled = clock !== null && clock.remaining <= 0 && teamOf(state, me) !== undefined;
  const key = clock?.key;
  useEffect(() => {
    if (!enabled) return;
    const id = setTimeout(onTimeout, delay);
    return () => clearTimeout(id);
  }, [enabled, key, delay, onTimeout]);
}

/**
 * Countdown from the moment this device first saw this exact turn phase,
 * persisted to localStorage so a reload mid-turn (this app supports
 * resuming one, per App.tsx) restores the real elapsed time instead of
 * silently resetting the clock back to the full duration while the actual,
 * opponent-enforced timeout keeps running on schedule regardless.
 *
 * Not from a timestamp in the event, still: clocks are not synchronised and
 * a peer that lies about its clock should not be able to shorten anyone's
 * turn. The cost is that timers differ slightly between devices, which is
 * why the timeout is an event any peer proposes rather than a deadline
 * everyone computes.
 */
function useCountdown(key: string | null, durationMs: number): number {
  const started = useRef<{ key: string; at: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  if (key === null) started.current = null;
  else if (started.current?.key !== key) started.current = { key, at: readOrStampTurnStart(key) };

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  if (started.current === null) return durationMs;
  // `now` lags a little behind a clock that has only just started.
  return Math.min(durationMs, started.current.at + durationMs - now);
}

const TURN_START_KEY = 'dohhh.turnStart.v1';

/** One slot, overwritten every phase change - only the current turn's phase ever needs restoring. */
function readOrStampTurnStart(key: string): number {
  try {
    const raw = globalThis.localStorage?.getItem(TURN_START_KEY);
    const parsed = raw === null || raw === undefined ? null : (JSON.parse(raw) as { key?: string; at?: number });
    if (parsed?.key === key && typeof parsed.at === 'number') return parsed.at;
  } catch {
    /* corrupted or unavailable - fall through to a fresh stamp */
  }
  const at = Date.now();
  try {
    globalThis.localStorage?.setItem(TURN_START_KEY, JSON.stringify({ key, at }));
  } catch {
    /* private mode or quota - the countdown just won't survive a reload this time */
  }
  return at;
}

/**
 * The only signal that time is short was a colour change on the visible
 * countdown - nothing a screen-reader user would ever notice. Announces
 * once, the moment remaining time first crosses ten seconds, per turn phase.
 */
function useLowTimeAnnouncement(remaining: number, key: string): string {
  const { t } = useTranslation('play');
  const announcedFor = useRef<string | null>(null);
  if (remaining > 10_000 || remaining <= 0) {
    if (remaining > 10_000) announcedFor.current = null;
    return '';
  }
  if (announcedFor.current === key) return '';
  announcedFor.current = key;
  return t('low_time_announcement');
}
