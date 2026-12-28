import {
  DEFAULT_RULES,
  DIFFICULTY_ORDER,
  DIFFICULTY_TIERS,
  shortenId,
  type Difficulty,
} from '@dohhh/engine';
import { Button, Card, Input, Typography } from '@heroui/react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { navigate } from '../lib/router.js';
import { buildVersionLabel, savedGame, useApp } from '../lib/store.js';
import { useSWUpdate } from '../lib/swUpdate.js';
import { Screen } from '../ui/atoms.jsx';
import { LanguageButtons } from '../ui/language.jsx';

export function Home(): ReactNode {
  const { t } = useTranslation('home');
  const identity = useApp((s) => s.identity);
  const rename = useApp((s) => s.rename);
  const deviceLabel = useApp((s) => s.deviceLabel);
  const renameDevice = useApp((s) => s.renameDevice);
  const resume = useApp((s) => s.resume);
  const checkForUpdate = useSWUpdate((s) => s.checkNow);
  const checkingForUpdate = useSWUpdate((s) => s.checking);
  const [saved] = useState(savedGame);
  const session = useApp((s) => s.session);
  const back = (): void => {
    if (session !== null) navigate('/lobby');
    else void resume().then((ok) => ok && navigate('/lobby'));
  };
  // The game someone just stepped out of is what they are most likely here for.
  const playing = session !== null || saved === 'recent';
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [editingDevice, setEditingDevice] = useState(false);
  const [draftDevice, setDraftDevice] = useState('');

  if (identity === null) return null;

  return (
    <Screen>
      <div className="flex flex-1 flex-col justify-center gap-6 py-8">
        <LanguageButtons />

        <div>
          <Typography.Paragraph className="text-sm text-muted">
            {t('playing_as')}
          </Typography.Paragraph>
          {editingName ? (
            <div className="flex items-center gap-2">
              <Input
                value={draftName}
                onChange={(event) => setDraftName(event.target.value)}
                aria-label={t('playing_as')}
                autoComplete="nickname"
                maxLength={24}
                autoFocus
                fullWidth
              />
              <Button
                variant="primary"
                size="sm"
                isDisabled={draftName.trim().length === 0}
                onPress={() => {
                  rename(draftName);
                  setEditingName(false);
                }}
              >
                {t('save')}
              </Button>
            </div>
          ) : (
            <button
              type="button"
              className="flex items-center gap-2 text-left"
              onClick={() => {
                setDraftName(identity.username);
                setEditingName(true);
              }}
            >
              <Typography.Heading level={1} className="text-3xl font-semibold tracking-tight">
                {identity.username}
              </Typography.Heading>
              <span className="text-xs text-muted underline">{t('edit')}</span>
            </button>
          )}
        </div>

        <div className="flex flex-col gap-3">
          {playing && (
            <Button variant="primary" size="lg" fullWidth onPress={back}>
              {t('back_to_game')}
            </Button>
          )}
          <Button
            variant={playing ? 'secondary' : 'primary'}
            size="lg"
            fullWidth
            onPress={() => navigate('/create')}
          >
            {t('host_game')}
          </Button>
          <Button variant="secondary" size="lg" fullWidth onPress={() => navigate('/join')}>
            {t('join_game')}
          </Button>
          <Button variant="ghost" size="lg" fullWidth onPress={() => navigate('/solo')}>
            {t('play_solo')}
          </Button>
          <Button variant="ghost" size="lg" fullWidth onPress={() => navigate('/sets')}>
            {t('question_sets')}
          </Button>
          {!playing && saved === 'old' && (
            <Button variant="ghost" fullWidth onPress={back}>
              {t('rejoin_last_game')}
            </Button>
          )}
        </div>

        <Card variant="secondary">
          <Card.Header>
            <Card.Title className="text-base">{t('betting_title')}</Card.Title>
            <Card.Description>{t('betting_description')}</Card.Description>
          </Card.Header>
          <Card.Content className="flex flex-col gap-3 text-sm text-default-foreground">
            {DIFFICULTY_ORDER.map((difficulty) => (
              <Row key={difficulty} tier={difficulty} tierInfo={DIFFICULTY_TIERS[difficulty]} />
            ))}
            <p className="mt-1 text-xs text-muted">
              {t('betting_rules', { target: DEFAULT_RULES.targetScore })}
            </p>
          </Card.Content>
        </Card>

        <div className="flex flex-col gap-1">
          {editingDevice ? (
            <div className="flex items-center gap-2">
              <Input
                value={draftDevice}
                onChange={(event) => setDraftDevice(event.target.value)}
                placeholder={t('device_placeholder')}
                aria-label={t('device_aria_label')}
                maxLength={24}
                autoFocus
                fullWidth
              />
              <Button
                variant="primary"
                size="sm"
                onPress={() => {
                  renameDevice(draftDevice);
                  setEditingDevice(false);
                }}
              >
                {t('save')}
              </Button>
            </div>
          ) : (
            <button
              type="button"
              className="flex items-center gap-2 text-left"
              onClick={() => {
                setDraftDevice(deviceLabel ?? '');
                setEditingDevice(true);
              }}
            >
              <p className="font-mono text-xs text-muted">
                {t('device_label', { id: deviceLabel ?? shortenId(identity.id, 8) })}
              </p>
              <span className="text-xs text-muted underline">{t('rename')}</span>
            </button>
          )}
          <div className="flex items-center gap-2">
            <p className="font-mono text-xs text-muted">
              {t('pack_version', { time: buildVersionLabel() })}
            </p>
            <button
              type="button"
              className="text-xs text-muted underline disabled:opacity-50"
              disabled={checkingForUpdate}
              onClick={() => void checkForUpdate()}
            >
              {checkingForUpdate ? t('checking_for_update') : t('check_for_update')}
            </button>
          </div>
        </div>
      </div>
    </Screen>
  );
}

function Row({
  tier,
  tierInfo,
}: {
  tier: Difficulty;
  tierInfo: { label: string; award: number; penalty: number; maxStreak?: number | null };
}): ReactNode {
  const { t: tc } = useTranslation('common');
  const colour = {
    bscba: 'text-tier-bscba',
    msc: 'text-tier-msc',
    phd: 'text-tier-phd',
    professor: 'text-tier-professor',
  }[tier];
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className={colour}>{tc(`tiers.${tier}`)}</span>
        <span className="font-mono text-sm tabular-nums">
          <span className="text-success">+{tierInfo.award}</span>
          <span className="text-muted"> / </span>
          <span className="text-danger-text">{tierInfo.penalty}</span>
        </span>
      </div>
      {tierInfo.maxStreak != null && (
        <p className="text-xs text-muted">{tc('tiers.max_streak_note', { count: tierInfo.maxStreak })}</p>
      )}
    </div>
  );
}
