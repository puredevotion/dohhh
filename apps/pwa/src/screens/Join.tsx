import { isValidJoinCode, WORDS_PER_CODE } from '@dohhh/engine';
import { parseScanned } from '@dohhh/net';
import { Button, Card, Spinner } from '@heroui/react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { navigate, useRoute } from '../lib/router.js';
import { useApp } from '../lib/store.js';
import { ActionBar, Notice, Screen } from '../ui/atoms.jsx';
import { CodeInput } from '../ui/codeInput.jsx';
import { QrCamera } from '../ui/qr.jsx';

export function Join(): ReactNode {
  const { t } = useTranslation('join');
  const { t: tc } = useTranslation('common');
  const route = useRoute();
  const joinByCode = useApp((s) => s.joinByCode);
  const joinByTicket = useApp((s) => s.joinByTicket);
  const cancelJoin = useApp((s) => s.cancelJoin);
  const busy = useApp((s) => s.busy);
  const error = useApp((s) => s.error);
  const dismissError = useApp((s) => s.dismissError);
  const identity = useApp((s) => s.identity);

  const [words, setWords] = useState<string[]>(() => Array.from({ length: WORDS_PER_CODE }, () => ''));
  const [mode, setMode] = useState<'scan' | 'type'>('scan');

  // A scanned QR code opens the app straight at this route with the ticket in
  // the fragment, so honour it without making the player press anything.
  const ticketParam = route.params.get('t');
  const invalidLink = ticketParam !== null && parseScanned(ticketParam) === null;
  const known = identity !== null;
  useEffect(() => {
    if (ticketParam === null || !known) return;
    const ticket = parseScanned(ticketParam);
    if (ticket !== null) void joinByTicket(ticket);
  }, [ticketParam, known, joinByTicket]);

  // Leaving this screen gives up on the join, or a late answer would replace
  // whatever game was started in the meantime.
  useEffect(() => cancelJoin, [cancelJoin]);

  const code = words.map((w) => w.trim().toLowerCase()).join('-');
  const codeReady = isValidJoinCode(code);

  // One thing on the screen while joining. It also takes the camera away: that
  // reads the same code eight times a second, and every read would start over.
  if (busy !== null) {
    return (
      <Screen title={t('title')}>
        <div
          role="status"
          className="flex flex-1 flex-col items-center justify-center gap-4 text-center"
        >
          <Spinner size="lg" />
          <p className="text-lg font-medium">{busy}</p>
        </div>
        <ActionBar>
          <Button
            variant="ghost"
            fullWidth
            onPress={() => {
              cancelJoin();
              if (ticketParam !== null) navigate('/');
            }}
          >
            {t('cancel')}
          </Button>
        </ActionBar>
      </Screen>
    );
  }

  return (
    <Screen title={t('title')} subtitle={t('subtitle')}>
      {invalidLink && <Notice tone="danger">{t('invalid_link')}</Notice>}

      <div className="flex gap-2">
        <Button
          variant={mode === 'scan' ? 'primary' : 'ghost'}
          size="sm"
          fullWidth
          onPress={() => setMode('scan')}
        >
          {t('scan_a_code')}
        </Button>
        <Button
          variant={mode === 'type' ? 'primary' : 'ghost'}
          size="sm"
          fullWidth
          onPress={() => setMode('type')}
        >
          {t('type_the_words')}
        </Button>
      </div>

      {error !== null && (
        <Notice tone="danger">
          <div className="flex flex-col gap-2">
            <span>{error}</span>
            <Button
              variant="ghost"
              size="sm"
              onPress={() => {
                dismissError();
                const ticket = ticketParam === null ? null : parseScanned(ticketParam);
                if (ticket !== null) void joinByTicket(ticket);
              }}
            >
              {t('try_again')}
            </Button>
          </div>
        </Notice>
      )}

      {mode === 'scan' ? (
        <QrCamera
          onScan={(text) => {
            // The camera can deliver one more read before this screen is gone.
            if (useApp.getState().busy !== null) return;
            const ticket = parseScanned(text);
            if (ticket !== null) void joinByTicket(ticket);
          }}
        />
      ) : (
        <Card>
          <Card.Header>
            <Card.Title>{t('four_words')}</Card.Title>
            <Card.Description>{t('four_words_description')}</Card.Description>
          </Card.Header>
          <Card.Content className="flex flex-col gap-3">
            <CodeInput words={words} onChange={setWords} />
          </Card.Content>
        </Card>
      )}

      <ActionBar>
        {mode === 'type' && (
          <Button
            variant="primary"
            size="lg"
            fullWidth
            isDisabled={!codeReady}
            onPress={() => void joinByCode(code)}
          >
            {codeReady ? t('join_this_game') : t('enter_all_four_words')}
          </Button>
        )}
        <Button variant="ghost" fullWidth onPress={() => navigate('/')}>
          {tc('actions.back')}
        </Button>
      </ActionBar>
    </Screen>
  );
}
