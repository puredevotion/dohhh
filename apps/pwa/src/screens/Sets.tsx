import {
  copyOfSet,
  isPlayable,
  isValidJoinCode,
  newQuestionSet,
  WORDS_PER_CODE,
  type QuestionSet,
} from '@dohhh/engine';
import { fetchSharedSet, shareSet, type SharedSet } from '@dohhh/net';
import { Button, Card, Chip, Input, Spinner } from '@heroui/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { exportSet, readSetFile, useSets } from '../lib/questionSets.js';
import { navigate, parseHash, useRoute } from '../lib/router.js';
import { loadTurnServers } from '../lib/turn.js';
import { ActionBar, Notice, Screen } from '../ui/atoms.jsx';
import { CodeInput } from '../ui/codeInput.jsx';
import { useIncomingSet } from '../ui/incomingSet.jsx';
import { QrCamera, QrImage } from '../ui/qr.jsx';

export function Sets(): ReactNode {
  const { t } = useTranslation('sets');
  const { t: tc } = useTranslation('common');
  const { sets, loaded, persisted, failed, load, save } = useSets();
  const incoming = useIncomingSet();
  const code = useRoute().params.get('get');
  const [name, setName] = useState('');
  const [receiving, setReceiving] = useState(code !== null);
  const [badFile, setBadFile] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => void load(), [load]);
  // A share link opened while this screen is already showing.
  useEffect(() => {
    if (code !== null) setReceiving(true);
  }, [code]);

  const closeReceive = (): void => {
    setReceiving(false);
    navigate('/sets');
  };

  return (
    <Screen title={t('title')} subtitle={t('subtitle')}>
      {failed && <Notice tone="danger">{t('storage_failed')}</Notice>}
      {incoming.notice}
      {badFile && <Notice tone="danger">{t('bad_file')}</Notice>}

      {receiving ? (
        <Receive
          code={code}
          onClose={closeReceive}
          onReceived={(set) => {
            closeReceive();
            void incoming.offer(set);
          }}
        />
      ) : (
        <div className="flex gap-2">
          <Button variant="secondary" fullWidth onPress={() => setReceiving(true)}>
            {t('receive')}
          </Button>
          <Button variant="secondary" fullWidth onPress={() => fileInput.current?.click()}>
            {t('import')}
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".txt,.json,text/plain,application/json"
            aria-label={t('import')}
            className="hidden"
            onChange={(event) => {
              const input = event.target;
              const file = input.files?.[0];
              if (file === undefined) return;
              void readSetFile(file).then((set) => {
                setBadFile(set === null);
                if (set !== null) void incoming.offer(set);
                // So choosing the same file again counts as a change.
                input.value = '';
              });
            }}
          />
        </div>
      )}

      {loaded && sets.length === 0 && <p className="text-sm text-muted">{t('none_yet')}</p>}
      {sets.map((set) => (
        <SetCard key={set.id} set={set} />
      ))}

      <Card>
        <Card.Header>
          <Card.Title>{t('new_set')}</Card.Title>
        </Card.Header>
        <Card.Content className="flex gap-2">
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t('name_placeholder')}
            aria-label={t('name_label')}
            maxLength={60}
            fullWidth
          />
          <Button
            variant="primary"
            isDisabled={name.trim() === ''}
            onPress={() => {
              const set = newQuestionSet(name.trim(), t('first_category'));
              void save(set);
              navigate('/sets/edit', { id: set.id });
            }}
          >
            {t('create')}
          </Button>
        </Card.Content>
      </Card>

      {sets.length > 0 && persisted !== null && (
        <Notice tone={persisted ? 'info' : 'warn'}>{t(persisted ? 'persisted' : 'not_persisted')}</Notice>
      )}

      <ActionBar>
        <Button variant="ghost" fullWidth onPress={() => navigate('/')}>
          {tc('actions.back')}
        </Button>
      </ActionBar>
    </Screen>
  );
}

function SetCard({ set }: { set: QuestionSet }): ReactNode {
  const { t } = useTranslation('sets');
  const save = useSets((s) => s.save);
  const remove = useSets((s) => s.remove);
  const [sharing, setSharing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const ready = set.questions.filter(isPlayable).length;
  const drafts = set.questions.length - ready;
  return (
    <Card>
      <Card.Header>
        <Card.Title>{set.name}</Card.Title>
        <Card.Description>
          {t('question_count', { count: ready })}
          {drafts > 0 && `, ${t('draft_count', { count: drafts })}`}
        </Card.Description>
      </Card.Header>
      <Card.Content className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" size="sm" onPress={() => navigate('/sets/edit', { id: set.id })}>
            {t('edit')}
          </Button>
          <Button variant="secondary" size="sm" aria-expanded={sharing} onPress={() => setSharing(!sharing)}>
            {sharing ? t('stop_sharing') : t('share')}
          </Button>
          <Button variant="secondary" size="sm" onPress={() => void exportSet(set)}>
            {t('export')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onPress={() => void save(copyOfSet(set, t('copy_name', { name: set.name })))}
          >
            {t('duplicate')}
          </Button>
          <Button variant="ghost" size="sm" onPress={() => (deleting ? void remove(set.id) : setDeleting(true))}>
            {deleting ? t('delete_confirm') : t('delete')}
          </Button>
        </div>
        {sharing && <Share set={set} />}
      </Card.Content>
    </Card>
  );
}

/** Offers the set for as long as it is on screen. */
function Share({ set }: { set: QuestionSet }): ReactNode {
  const { t } = useTranslation('sets');
  const [code, setCode] = useState<string | null>(null);
  const [received, setReceived] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    let shared: SharedSet | null = null;
    void loadTurnServers().then(() => {
      if (!live) return;
      shared = shareSet({
        set,
        onReceived: () => setReceived((n) => n + 1),
        onFailed: () => setFailed(true),
      });
      setCode(shared.code);
    });
    return () => {
      live = false;
      void shared?.stop();
    };
  }, [set]);

  if (failed) return <Notice tone="danger">{t('share_failed')}</Notice>;
  if (code === null) return <Spinner size="sm" />;
  const { origin, pathname } = globalThis.location;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">{t('share_description')}</p>
      <QrImage value={`${origin}${pathname}#/sets?get=${code}`} />
      <div className="flex flex-wrap justify-center gap-1.5">
        {code.split('-').map((word, index) => (
          <Chip key={index} variant="soft" size="md" className="font-mono">
            {word}
          </Chip>
        ))}
      </div>
      {received > 0 && <Notice>{t('received_by', { count: received })}</Notice>}
    </div>
  );
}

function Receive({
  code,
  onReceived,
  onClose,
}: {
  /** From a scanned link. Null means ask for it. */
  code: string | null;
  onReceived: (set: QuestionSet) => void;
  onClose: () => void;
}): ReactNode {
  const { t } = useTranslation('sets');
  const [words, setWords] = useState<string[]>(() => Array.from({ length: WORDS_PER_CODE }, () => ''));
  const [scanning, setScanning] = useState(false);
  const [failed, setFailed] = useState(false);
  const [fetching, setFetching] = useState<string | null>(code);
  const done = useRef(onReceived);
  done.current = onReceived;

  useEffect(() => {
    if (fetching === null) return;
    if (!isValidJoinCode(fetching)) {
      setFetching(null);
      setFailed(true);
      return;
    }
    const abort = new AbortController();
    void loadTurnServers()
      .then(() => fetchSharedSet({ code: fetching, signal: abort.signal }))
      .then((set) => {
        if (abort.signal.aborted) return;
        setFetching(null);
        if (set === null) setFailed(true);
        else done.current(set);
      });
    return () => abort.abort();
  }, [fetching]);

  const start = (next: string): void => {
    setFailed(false);
    setScanning(false);
    setFetching(next);
  };
  const typed = words.map((word) => word.trim().toLowerCase()).join('-');

  return (
    <Card>
      <Card.Header>
        <Card.Title>{t('receive')}</Card.Title>
        <Card.Description>{t('receive_description')}</Card.Description>
      </Card.Header>
      <Card.Content className="flex flex-col gap-3">
        {failed && <Notice tone="danger">{t('receive_failed')}</Notice>}
        {fetching !== null ? (
          <div className="flex items-center gap-3 text-sm">
            <Spinner size="sm" />
            {t('receiving')}
          </div>
        ) : scanning ? (
          <QrCamera
            onScan={(text) => {
              const scanned = parseHash(text.slice(text.indexOf('#'))).params.get('get');
              if (scanned !== null) start(scanned);
            }}
          />
        ) : (
          <>
            <Button variant="secondary" onPress={() => setScanning(true)}>
              {t('scan')}
            </Button>
            <CodeInput words={words} onChange={setWords} />
            <Button variant="primary" isDisabled={!isValidJoinCode(typed)} onPress={() => start(typed)}>
              {t('receive')}
            </Button>
          </>
        )}
        <Button variant="ghost" onPress={onClose}>
          {t('cancel')}
        </Button>
      </Card.Content>
    </Card>
  );
}
