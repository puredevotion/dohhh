import { copyOfSet, setHash, type QuestionSet } from '@dohhh/engine';
import { Button } from '@heroui/react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { useSets } from '../lib/questionSets.js';
import { Notice } from './atoms.jsx';

/**
 * Saving a set that came from somewhere else. If this device has another version
 * of the same set, the person decides: silently replacing it could lose their edits.
 */
export function useIncomingSet(): { offer: (set: QuestionSet) => Promise<void>; notice: ReactNode } {
  const { t } = useTranslation('sets');
  const [saved, setSaved] = useState<string | null>(null);
  const [conflict, setConflict] = useState<QuestionSet | null>(null);

  const save = async (set: QuestionSet): Promise<void> => {
    setConflict(null);
    await useSets.getState().save(set);
    setSaved(useSets.getState().failed ? null : set.name);
  };

  const offer = async (set: QuestionSet): Promise<void> => {
    setSaved(null);
    await useSets.getState().load();
    const mine = useSets.getState().sets.find((s) => s.id === set.id);
    if (mine === undefined) return save(set);
    if (setHash(mine) === setHash(set)) setSaved(set.name);
    else setConflict(set);
  };

  const notice =
    conflict !== null ? (
      <Notice tone="warn">
        <div className="flex flex-col gap-2">
          <span>{t('incoming.conflict', { name: conflict.name })}</span>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onPress={() => void save(conflict)}>
              {t('incoming.replace')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onPress={() => void save(copyOfSet(conflict, t('copy_name', { name: conflict.name })))}
            >
              {t('incoming.keep_both')}
            </Button>
          </div>
        </div>
      </Notice>
    ) : saved !== null ? (
      <Notice>{t('incoming.saved', { name: saved })}</Notice>
    ) : null;

  return { offer, notice };
}
