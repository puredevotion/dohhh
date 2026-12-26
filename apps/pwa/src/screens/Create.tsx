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

  return (
    <Screen
      title={t('title')}
      subtitle={t('subtitle', { username: identity?.username ?? t('default_username') })}
    >
      <ErrorNotice />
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

      <RulesForm mode="create">
        {(rules) => (
          <>
            <Notice>{t('notice')}</Notice>
            <ActionBar>
              <Button
                variant="primary"
                size="lg"
                fullWidth
                isDisabled={rules === null}
                onPress={() => {
                  if (rules !== null) void host(name.trim() || t('default_game_name'), rules);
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
