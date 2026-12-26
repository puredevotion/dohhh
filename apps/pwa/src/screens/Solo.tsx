import { Button } from '@heroui/react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { navigate } from '../lib/router.js';
import { useApp } from '../lib/store.js';
import { ActionBar, Screen } from '../ui/atoms.jsx';
import { ErrorNotice } from '../ui/notices.jsx';
import { RulesForm } from '../ui/RulesForm.jsx';

/**
 * Solo skips the lobby entirely - there is nobody to wait for, so the only
 * decision left is the same house rules a host would set. `hostSolo` does
 * the rest (team, bot, start) the instant this screen hands it the rules.
 */
export function Solo(): ReactNode {
  const { t } = useTranslation('solo');
  const { t: tc } = useTranslation('common');
  const hostSolo = useApp((s) => s.hostSolo);

  return (
    <Screen title={t('title')} subtitle={t('subtitle')}>
      <ErrorNotice />
      <RulesForm mode="solo">
        {(rules) => (
          <ActionBar>
            <Button
              variant="primary"
              size="lg"
              fullWidth
              isDisabled={rules === null}
              onPress={() => {
                if (rules !== null) void hostSolo(rules);
              }}
            >
              {tc('actions.start')}
            </Button>
            <Button variant="ghost" fullWidth onPress={() => navigate('/')}>
              {tc('actions.back')}
            </Button>
          </ActionBar>
        )}
      </RulesForm>
    </Screen>
  );
}
