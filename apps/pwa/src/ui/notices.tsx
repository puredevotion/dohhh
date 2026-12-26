import { Button } from '@heroui/react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { useApp } from '../lib/store.js';
import { Notice } from './atoms.jsx';

/** The last thing that went wrong, until dismissed. */
export function ErrorNotice(): ReactNode {
  const { t } = useTranslation('lobby');
  const error = useApp((s) => s.error);
  const dismissError = useApp((s) => s.dismissError);
  if (error === null) return null;
  return (
    <Notice tone="danger">
      <div className="flex items-center justify-between gap-3">
        <span>{error}</span>
        <Button variant="ghost" size="sm" onPress={dismissError}>
          {t('dismiss')}
        </Button>
      </div>
    </Notice>
  );
}

/** Everything that means "these phones are not playing the same game". */
export function SyncWarnings(): ReactNode {
  const { t } = useTranslation('lobby');
  const session = useApp((s) => s.session);
  const snapshot = useApp((s) => s.snapshot);
  if (session === null || snapshot === null || snapshot.state === null) return null;
  return (
    <>
      {snapshot.state.packHash !== session.packHash && (
        <Notice tone="danger">{t('pack_mismatch')}</Notice>
      )}
      {snapshot.diverged && <Notice tone="warn">{t('diverged')}</Notice>}
      {snapshot.peerVersionMismatch && <Notice tone="warn">{t('peer_version_mismatch')}</Notice>}
    </>
  );
}
