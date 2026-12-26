import { DEFAULT_RULES, type RulesConfig } from '@dohhh/engine';
import { Card, Input, Switch } from '@heroui/react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * House rules, exposed rather than hidden.
 *
 * Every switch here is an argument the adversarial review had and recorded: the
 * defaults are spec-faithful, and the levers exist because a group that hits the
 * failure mode should be able to fix its own game without waiting for a release.
 *
 * `mode` picks what applies: solo has no other teams to finish a round with, and
 * a pub quiz has no turns or target at all. `children` gets the rules, or `null` while they are invalid.
 */
export function RulesForm({
  mode,
  children,
}: {
  mode: 'create' | 'solo' | 'quiz';
  children: (rules: Partial<RulesConfig> | null) => ReactNode;
}): ReactNode {
  const { t } = useTranslation(mode === 'solo' ? 'solo' : 'create');
  const [capStreak, setCapStreak] = useState(false);
  const [floorScore, setFloorScore] = useState(false);
  const [finishTheRound, setFinishTheRound] = useState(false);
  const [target, setTarget] = useState(String(DEFAULT_RULES.targetScore));

  const targetScore = Number.parseInt(target, 10);
  const quiz = mode === 'quiz';
  const targetOk = quiz || (Number.isFinite(targetScore) && targetScore >= 5 && targetScore <= 1000);

  return (
    <>
      {!quiz && (
        <Card>
          <Card.Header>
            <Card.Title>{t('target_card.title')}</Card.Title>
            <Card.Description>
              {t('target_card.description', { target: DEFAULT_RULES.targetScore })}
            </Card.Description>
          </Card.Header>
          <Card.Content>
            <Input
              value={target}
              onChange={(event) => setTarget(event.target.value)}
              inputMode="numeric"
              aria-label={t('target_label')}
              fullWidth
            />
            {!targetOk && <p className="mt-2 text-xs text-danger-text">{t('target_error')}</p>}
          </Card.Content>
        </Card>
      )}

      <Card>
        <Card.Header>
          <Card.Title>{t('rules_card.title')}</Card.Title>
          <Card.Description>{t('rules_card.description')}</Card.Description>
        </Card.Header>
        <Card.Content className="flex flex-col gap-4">
          {!quiz && (
            <Rule on={capStreak} set={setCapStreak} label={t('cap_streak.label')}>
              {t('cap_streak.description')}
            </Rule>
          )}
          <Rule on={floorScore} set={setFloorScore} label={t('floor_score.label')}>
            {t('floor_score.description')}
          </Rule>
          {mode === 'create' && (
            <Rule on={finishTheRound} set={setFinishTheRound} label={t('finish_round.label')}>
              {t('finish_round.description')}
            </Rule>
          )}
        </Card.Content>
      </Card>

      {children(
        targetOk
          ? {
              scoreFloor: floorScore ? 0 : null,
              ...(quiz
                ? {}
                : { targetScore, maxCorrectStreakPerTurn: capStreak ? 3 : null, finishTheRound }),
            }
          : null,
      )}
    </>
  );
}

function Rule({
  on,
  set,
  label,
  children,
}: {
  on: boolean;
  set: (on: boolean) => void;
  label: string;
  children: ReactNode;
}): ReactNode {
  return (
    <Switch isSelected={on} onChange={set}>
      <Switch.Content>
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
        <div className="flex flex-col">
          <span className="text-sm font-medium">{label}</span>
          <span className="text-xs text-muted">{children}</span>
        </div>
      </Switch.Content>
    </Switch>
  );
}
