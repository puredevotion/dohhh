import type { GameMode } from '@dohhh/engine';
import { Button, Card, Input } from '@heroui/react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { navigate } from '../lib/router.js';
import { useApp } from '../lib/store.js';
import { ActionBar, Notice, Screen } from '../ui/atoms.jsx';
import { ErrorNotice } from '../ui/notices.jsx';
import { RulesForm } from '../ui/RulesForm.jsx';

export function Create(): ReactNode {
  const { t } = useTranslation('create');
  const { t: tc } = useTranslation('common');
  const host = useApp((s) => s.host);
  const identity = useApp((s) => s.identity);
  const [name, setName] = useState('');
  const [mode, setMode] = useState<GameMode>('dohhh');

  return (
    <Screen
      title={t('title')}
      subtitle={t('subtitle', { username: identity?.username ?? t('default_username') })}
    >
      <ErrorNotice />
      <div className="flex flex-col gap-2" role="group" aria-label={t('mode.label')}>
        <div className="flex gap-2">
          {(['dohhh', 'quiz'] as const).map((option) => (
            <Button
              key={option}
              variant={mode === option ? 'primary' : 'secondary'}
              fullWidth
              aria-pressed={mode === option}
              onPress={() => setMode(option)}
            >
              {t(`mode.${option}`)}
            </Button>
          ))}
        </div>
        <p className="text-sm text-muted">{t(`mode.${mode}_description`)}</p>
      </div>
      <Card>
        <Card.Header>
          <Card.Title>{t('name_card.title')}</Card.Title>
          <Card.Description>{t('name_card.description')}</Card.Description>
        </Card.Header>
        <Card.Content>
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t('name_placeholder')}
            aria-label={t('name_label')}
            maxLength={40}
            fullWidth
          />
        </Card.Content>
      </Card>

      <RulesForm mode={mode === 'quiz' ? 'quiz' : 'create'}>
        {(rules) => (
          <>
            <Notice>{t(mode === 'quiz' ? 'notice_quiz' : 'notice')}</Notice>
            <ActionBar>
              <Button
                variant="primary"
                size="lg"
                fullWidth
                isDisabled={rules === null}
                onPress={() => {
                  if (rules !== null) void host(name.trim() || t(mode === 'quiz' ? 'default_quiz_name' : 'default_game_name'), rules, mode);
                }}
              >
                {t('open_lobby')}
              </Button>
              <Button variant="ghost" fullWidth onPress={() => navigate('/')}>
                {tc('actions.back')}
              </Button>
            </ActionBar>
          </>
        )}
      </RulesForm>
    </Screen>
  );
}
