import { confusablePlayerPairs, isBanned, startCheck, teamOf } from '@dohhh/engine';
import { Button, Card, Chip, Input, Spinner } from '@heroui/react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { isConnected } from '../lib/presence.js';
import { useApp } from '../lib/store.js';
import {
  ActionBar,
  ConnectionPill,
  Notice,
  PlayerTag,
  Screen,
  StalledWarning,
  useElapsed,
} from '../ui/atoms.jsx';
import { Invite, KickButton, LeaveGame } from '../ui/game.jsx';
import { ErrorNotice, SyncWarnings } from '../ui/notices.jsx';

/** Above this many devices in one mesh, warn: it is O(n^2) and untested (R-19). */
const MESH_COMFORT_LIMIT = 10;

export function Lobby(): ReactNode {
  const { t } = useTranslation('lobby');
  const { t: tc } = useTranslation('common');
  const snapshot = useApp((s) => s.snapshot);
  const identity = useApp((s) => s.identity);
  const addTeam = useApp((s) => s.addTeam);
  const sitWith = useApp((s) => s.sitWith);
  const leaveCurrentTeam = useApp((s) => s.leaveCurrentTeam);
  const setRoomLocked = useApp((s) => s.setRoomLocked);
  const appoint = useApp((s) => s.appointQuizMaster);
  const begin = useApp((s) => s.begin);
  const leave = useApp((s) => s.leave);
  const [teamName, setTeamName] = useState('');
  // The others introduce themselves within a few seconds of connecting.
  const settled = useElapsed(12_000);

  const state = snapshot?.state ?? null;
  if (state === null || identity === null || snapshot === null) return <WaitingForGame />;

  if (isBanned(state, identity.id)) {
    return (
      <Screen title={state.name}>
        <Notice tone="danger">{t('removed')}</Notice>
        <ActionBar>
          <Button variant="ghost" fullWidth onPress={leave}>
            {tc('actions.leave')}
          </Button>
        </ActionBar>
      </Screen>
    );
  }

  const myTeam = teamOf(state, identity.id);
  const gate = startCheck(state, identity.id);
  const isHost = state.hostId === identity.id;
  const { quiz } = state;
  const isMaster = quiz?.masterId === identity.id;
  const mayAppoint = quiz !== null && (isMaster || isHost);
  const deviceCount = snapshot.peerCount + 1;
  const me = state.players[identity.id];
  const hostName = state.players[state.hostId]?.username ?? t('someone');
  const hostAway = settled && !isConnected(snapshot, identity.id, state.hostId);
  // The host is busy getting people in, everyone else has just come in on this very code.
  const inviteFirst = isHost && gate.staffed < Math.max(2, state.rules.minTeams);

  return (
    <Screen
      title={state.name}
      subtitle={
        isHost
          ? t('hosting_you')
          : t('hosting_other', { name: hostName })
      }
      aside={
        <ConnectionPill
          status={snapshot.status}
          peerCount={snapshot.peerCount}
          everConnected={snapshot.everConnected}
        />
      }
    >
      <SyncWarnings />

      <StalledWarning
        status={snapshot.status}
        peerCount={snapshot.peerCount}
        everConnected={snapshot.everConnected}
      />

      <ErrorNotice />

      {confusablePlayerPairs(state).map(({ a, b }) => (
        <Notice key={`${a}-${b}`} tone="warn">
          {t('confusable_names', {
            a: state.players[a]?.username ?? t('someone'),
            b: state.players[b]?.username ?? t('someone'),
          })}
        </Notice>
      ))}

      {deviceCount > MESH_COMFORT_LIMIT && (
        <Notice tone="warn">{t('mesh_warning', { count: deviceCount })}</Notice>
      )}

      {me === undefined ? (
        <Notice tone={state.locked ? 'warn' : 'info'}>
          {state.locked ? t('closed') : t('join:joining')}
        </Notice>
      ) : (
        !isHost && <Notice>{t('you_are_in', { name: me.username })}</Notice>
      )}

      {hostAway && <Notice tone="warn">{t('host_away', { name: hostName })}</Notice>}

      {inviteFirst && <Invite key="first" state={state} startOpen />}

      {quiz !== null && (
        <Card>
          <Card.Header>
            <Card.Title>{t('quiz_master.title')}</Card.Title>
            <Card.Description>{t('quiz_master.description')}</Card.Description>
          </Card.Header>
          <Card.Content className="flex items-center justify-between gap-2 text-sm">
            <PlayerTag id={quiz.masterId} username={state.players[quiz.masterId]?.username ?? t('someone')} />
            {isHost && !isMaster && (
              <Button variant="ghost" size="sm" onPress={() => appoint(identity.id)}>
                {t('quiz_master.take')}
              </Button>
            )}
          </Card.Content>
        </Card>
      )}

      <Card>
        <Card.Header>
          <Card.Title>
            {myTeam === undefined && !isMaster ? t('teams.title_choose') : t('teams.title')}
          </Card.Title>
          <Card.Description>{t('teams.description')}</Card.Description>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3">
          {state.teams.length === 0 && (
            <p className="text-sm text-muted">{t('teams.none_yet')}</p>
          )}
          {state.teams.map((team) => {
            const mine = team.id === myTeam?.id;
            return (
              <div
                key={team.id}
                className={`rounded-xl border px-4 py-3 ${
                  mine ? 'border-accent/70 bg-accent/10' : 'border-border/40'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="font-medium">{team.name}</span>
                  <div className="flex items-center gap-2">
                    {mine && (
                      <Chip color="success" variant="soft" size="sm">
                        {t('teams.you')}
                      </Chip>
                    )}
                    {!isMaster && (
                      <Button
                        variant={mine ? 'ghost' : 'secondary'}
                        size="sm"
                        onPress={() => (mine ? leaveCurrentTeam(team.id) : sitWith(team.id))}
                      >
                        {mine ? t('teams.leave') : t('teams.join')}
                      </Button>
                    )}
                  </div>
                </div>
                <div className="mt-1.5 flex flex-col gap-1 text-sm text-muted">
                  {team.memberIds.length === 0 ? (
                    <span className="text-xs italic">{t('teams.empty')}</span>
                  ) : (
                    team.memberIds.map((id) => (
                      <div key={id} className="flex flex-wrap items-center justify-between gap-2">
                        <PlayerTag id={id} username={state.players[id]?.username ?? t('someone')} />
                        <span className="-mr-3 ml-auto flex items-center">
                          {mayAppoint && (
                            <Button variant="ghost" size="sm" onPress={() => appoint(id)}>
                              {t('quiz_master.appoint')}
                            </Button>
                          )}
                          {isHost && id !== identity.id && (
                            <KickButton playerId={id} />
                          )}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}

          <p className="mt-1 text-sm text-muted">
            {myTeam === undefined && !isMaster ? t('teams.new_and_join') : t('teams.new')}
          </p>
          <div className="flex gap-2">
            <Input
              value={teamName}
              onChange={(event) => setTeamName(event.target.value)}
              placeholder={t('teams.name_placeholder')}
              aria-label={t('teams.name_label')}
              maxLength={24}
              fullWidth
            />
            <Button
              variant="secondary"
              isDisabled={teamName.trim().length === 0}
              onPress={() => {
                addTeam(teamName.trim());
                setTeamName('');
              }}
            >
              {t('teams.add')}
            </Button>
          </div>
        </Card.Content>
      </Card>

      {state.spectatorIds.length > 0 && (
        <Card variant="secondary">
          <Card.Header>
            <Card.Title className="text-base">{t('spectators.title')}</Card.Title>
          </Card.Header>
          <Card.Content className="flex flex-col gap-1 text-sm text-muted">
            {state.spectatorIds.map((id) => (
              <div key={id} className="flex items-center justify-between gap-2">
                <PlayerTag id={id} username={state.players[id]?.username ?? t('someone')} />
                {isHost && id !== identity.id && (
                  <KickButton playerId={id} />
                )}
              </div>
            ))}
          </Card.Content>
        </Card>
      )}

      {!inviteFirst && <Invite key="later" state={state} />}

      {quiz === null && (
        <Card variant="secondary">
          <Card.Header>
            <Card.Title className="text-base">{t('game_info.title')}</Card.Title>
          </Card.Header>
          <Card.Content className="flex flex-col gap-1 text-sm text-muted">
            <Line
              label={t('game_info.first_to_label')}
              value={t('game_info.first_to_value', { count: state.rules.targetScore })}
            />
            <Line
              label={t('game_info.correct_answer_label')}
              value={
                state.rules.maxCorrectStreakPerTurn === null
                  ? t('game_info.correct_answer_no_limit')
                  : t('game_info.correct_answer_max', { count: state.rules.maxCorrectStreakPerTurn })
              }
            />
            <Line
              label={t('game_info.scores_label')}
              value={
                state.rules.scoreFloor === null
                  ? t('game_info.scores_negative')
                  : t('game_info.scores_floored')
              }
            />
          </Card.Content>
        </Card>
      )}

      <Card variant="secondary">
        <Card.Header>
          <Card.Title className="text-base">{t('room.title')}</Card.Title>
          <Card.Description>{t('room.description')}</Card.Description>
        </Card.Header>
        <Card.Content className="flex items-center justify-between gap-3">
          <span className="text-sm text-default-foreground">
            {state.locked ? t('room.locked') : t('room.open')}
          </span>
          {isHost ? (
            <Button
              variant={state.locked ? 'secondary' : 'ghost'}
              size="sm"
              onPress={() => setRoomLocked(!state.locked)}
            >
              {state.locked ? t('room.unlock') : t('room.lock')}
            </Button>
          ) : (
            <Chip color={state.locked ? 'warning' : 'default'} variant="soft" size="sm">
              {state.locked ? t('room.locked_chip') : t('room.open_chip')}
            </Chip>
          )}
        </Card.Content>
      </Card>

      <ActionBar>
        {isHost ? (
          <>
            {gate.reason !== null && (
              <p className="text-center text-xs text-muted">
                {t(`start.blocked.${gate.reason}`, { needed: state.rules.minTeams, staffed: gate.staffed })}
              </p>
            )}
            <Button variant="primary" size="lg" fullWidth isDisabled={!gate.ready} onPress={begin}>
              {t('start.start_game')}
            </Button>
          </>
        ) : (
          <div className="rounded-xl border border-border/40 px-4 py-3 text-center text-sm text-muted">
            {myTeam !== undefined
              ? t('start.ready_waiting', { team: myTeam.name, host: hostName })
              : isMaster
                ? t('start.master_waiting', { host: hostName })
                : t('start.pick_team')}
          </div>
        )}
        <LeaveGame />
      </ActionBar>
    </Screen>
  );
}

/** Joined the room, but nobody has sent the game yet. Usually over in a second; if not, say so. */
function WaitingForGame(): ReactNode {
  const { t } = useTranslation('join');
  const leave = useApp((s) => s.leave);
  const resume = useApp((s) => s.resume);
  const [attempt, setAttempt] = useState(0);
  return (
    <Screen title={t('title')}>
      <Searching key={attempt} />
      <ActionBar>
        <Button
          variant="secondary"
          fullWidth
          onPress={() => {
            setAttempt(attempt + 1);
            void resume();
          }}
        >
          {t('try_again')}
        </Button>
        <Button variant="ghost" fullWidth onPress={leave}>
          {t('back_home')}
        </Button>
      </ActionBar>
    </Screen>
  );
}

function Searching(): ReactNode {
  const { t } = useTranslation('join');
  const late = useElapsed(15_000);
  return (
    <div role="status" className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
      <Spinner size="lg" />
      <p className="text-lg font-medium">{t('joining')}</p>
      {late && <Notice tone="warn">{t('game_not_found')}</Notice>}
    </div>
  );
}

function Line({ label, value }: { label: string; value: string }): ReactNode {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span>{label}</span>
      <span className="text-default-foreground">{value}</span>
    </div>
  );
}
