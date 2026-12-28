import { parseScanned } from '@dohhh/net';
import { Button, Card, Input, Typography } from '@heroui/react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { useRoute } from '../lib/router.js';
import { useApp } from '../lib/store.js';
import { Screen } from '../ui/atoms.jsx';
import { LanguageButtons } from '../ui/language.jsx';

/**
 * The entire sign-up: one field, one button.
 *
 * The brief said "create an account by choosing a username, which gets assigned
 * a unique id". The id is real and load-bearing - it is a hash of a keypair this
 * device generates and it is what every signature resolves to - but showing it
 * to a player at sign-up would make a party game feel like a bank (R-17), so it
 * appears afterwards, small, as a device fingerprint.
 *
 * After an invitation the same field is the only step before joining: the route
 * keeps the ticket, so the join screen takes over as soon as there is a name.
 */
export function Onboarding(): ReactNode {
  const { t } = useTranslation('onboarding');
  const signUp = useApp((s) => s.signUp);
  const route = useRoute();
  // Whoever scanned a code is here to join a game, not to sign up for something.
  const invited = route.path === '/join' && parseScanned(route.params.get('t') ?? '') !== null;
  const [username, setUsername] = useState('');
  const ready = username.trim().length > 0;

  return (
    <Screen>
      <div className="flex flex-1 flex-col justify-center gap-8 py-10">
        <LanguageButtons />

        <div className="text-center">
          <div className="mx-auto mb-6 h-20 w-20 rounded-full border-4 border-tier-bscba/70 p-1.5">
            <div className="h-full w-full rounded-full border-4 border-tier-msc/70 p-1.5">
              <div className="h-full w-full rounded-full border-4 border-tier-phd/70 p-1.5">
                <div className="h-full w-full rounded-full border-4 border-tier-professor/80" />
              </div>
            </div>
          </div>
          <Typography.Heading level={1} className="text-3xl font-semibold tracking-tight">
            {invited ? t('invited_title') : t('title')}
          </Typography.Heading>
          <Typography.Paragraph className="mx-auto mt-3 max-w-xs text-sm text-muted">
            {invited ? t('invited_description') : t('tagline')}
          </Typography.Paragraph>
        </div>

        <Card>
          <Card.Header>
            <Card.Title>{t('pick_name')}</Card.Title>
            <Card.Description>{t('pick_name_description')}</Card.Description>
          </Card.Header>
          <Card.Content className="flex flex-col gap-3">
            <Input
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder={t('name_placeholder')}
              aria-label={t('name_label')}
              autoComplete="nickname"
              maxLength={24}
              fullWidth
            />
            <Button
              variant="primary"
              size="lg"
              fullWidth
              isDisabled={!ready}
              onPress={() => signUp(username)}
            >
              {invited ? t('join_game') : t('start_playing')}
            </Button>
          </Card.Content>
        </Card>

        <p className="text-center text-xs text-muted">{t('privacy_note')}</p>
      </div>
    </Screen>
  );
}
