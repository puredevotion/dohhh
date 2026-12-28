import type { GameState, PlayerId } from '@dohhh/engine';
import { buildTicket, ticketUrl } from '@dohhh/net';
import { Button, Card, Chip } from '@heroui/react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { useApp } from '../lib/store.js';
import { QrImage } from './qr.jsx';

/** The QR code and the four words. Folded away for whoever has just come in on one. */
export function Invite({ state, startOpen = false }: { state: GameState; startOpen?: boolean }): ReactNode {
  const { t } = useTranslation('lobby');
  const [open, setOpen] = useState(startOpen);
  if (!open) {
    return (
      <Button variant="secondary" fullWidth onPress={() => setOpen(true)}>
        {t('invite.show')}
      </Button>
    );
  }
  return (
    <Card>
      <Card.Header>
        <Card.Title>{t('invite.title')}</Card.Title>
        <Card.Description>{t('invite.description')}</Card.Description>
      </Card.Header>
      <Card.Content className="flex flex-col gap-4">
        <QrImage
          value={ticketUrl(globalThis.location.origin + globalThis.location.pathname, buildTicket(state))}
        />
        <div className="flex flex-wrap justify-center gap-1.5">
          {state.joinCode.split('-').map((word, index) => (
            <Chip key={`${word}-${index}`} variant="soft" size="md" className="font-mono">
              {word}
            </Chip>
          ))}
        </div>
        <Button variant="ghost" size="sm" onPress={() => setOpen(false)}>
          {t('invite.hide')}
        </Button>
      </Card.Content>
    </Card>
  );
}

/** Asks first, and says that the way back stays open. */
export function LeaveGame(): ReactNode {
  const { t } = useTranslation('lobby');
  const leave = useApp((s) => s.leave);
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button variant="ghost" fullWidth onPress={() => setAsking(true)}>
        {t('leave.leave')}
      </Button>
    );
  }
  return (
    <div role="alertdialog" aria-label={t('leave.leave')} className="flex flex-col gap-2">
      <p className="text-center text-sm">{t('leave.question')}</p>
      <div className="flex gap-2">
        <Button variant="secondary" fullWidth onPress={() => setAsking(false)}>
          {t('leave.stay')}
        </Button>
        <Button variant="ghost" fullWidth onPress={leave}>
          {t('leave.confirm')}
        </Button>
      </div>
    </div>
  );
}

/** For the host. Confirms on the second press rather than in a modal: a kick is rare enough. */
export function KickButton({ playerId }: { playerId: PlayerId }): ReactNode {
  const { t } = useTranslation('lobby');
  const kick = useApp((s) => s.kickPlayer);
  const [confirming, setConfirming] = useState(false);
  return (
    <Button
      variant={confirming ? 'secondary' : 'ghost'}
      size="sm"
      onPress={() => {
        if (confirming) kick(playerId);
        setConfirming(!confirming);
      }}
    >
      {confirming ? t('kick.confirm') : t('kick.kick')}
    </Button>
  );
}
