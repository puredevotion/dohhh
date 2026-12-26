import {
  DIFFICULTY_ORDER,
  isPlayable,
  newCategory,
  newQuestion,
  SET_LIMITS,
  type Question,
  type QuestionSet,
} from '@dohhh/engine';
import { Button, Card, Input, TextArea } from '@heroui/react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { useSets } from '../lib/questionSets.js';
import { navigate, useRoute } from '../lib/router.js';
import { ActionBar, Notice, Screen, TierBadge } from '../ui/atoms.jsx';
import { Select } from '../ui/fields.jsx';

/**
 * Edits save as you type, unfinished questions included, so nothing is lost when a
 * phone locks or a tab closes.
 */
export function SetEditor(): ReactNode {
  const { t } = useTranslation('sets');
  const { t: tc } = useTranslation('common');
  const { params } = useRoute();
  const { sets, loaded, failed, load, save } = useSets();
  useEffect(() => void load(), [load]);

  const set = sets.find((s) => s.id === params.get('id'));
  if (set === undefined) {
    return (
      <Screen title={t('title')}>
        {loaded && <Notice>{t('not_found')}</Notice>}
        <Button variant="ghost" onPress={() => navigate('/sets')}>
          {tc('actions.back')}
        </Button>
      </Screen>
    );
  }

  const question = set.questions.find((q) => q.id === params.get('q'));
  const update = (next: Partial<QuestionSet>): void => void save({ ...set, ...next });
  const add = (category: string): void => {
    const created = newQuestion(category);
    update({ questions: [...set.questions, created] });
    navigate('/sets/edit', { id: set.id, q: created.id });
  };
  const full = set.questions.length >= SET_LIMITS.questions;
  const warning = failed && <Notice tone="danger">{t('storage_failed')}</Notice>;

  if (question !== undefined) {
    return (
      <Screen title={t('edit_question')} subtitle={set.name}>
        {warning}
        <QuestionForm
          key={question.id}
          set={set}
          question={question}
          onChange={(next) =>
            update({ questions: set.questions.map((q) => (q.id === question.id ? { ...q, ...next } : q)) })
          }
        />
        <ConfirmButton
          label={t('delete_question')}
          confirm={t('delete_confirm')}
          onConfirm={() => {
            update({ questions: set.questions.filter((q) => q.id !== question.id) });
            navigate('/sets/edit', { id: set.id });
          }}
        />
        <ActionBar>
          <Button variant="primary" fullWidth isDisabled={full} onPress={() => add(question.category)}>
            {t('add_another')}
          </Button>
          <Button variant="ghost" fullWidth onPress={() => navigate('/sets/edit', { id: set.id })}>
            {t('done')}
          </Button>
        </ActionBar>
      </Screen>
    );
  }

  return (
    <Screen title={t('edit_set')}>
      {warning}
      <Input
        value={set.name}
        onChange={(event) => update({ name: event.target.value })}
        aria-label={t('name_label')}
        maxLength={SET_LIMITS.name}
        fullWidth
      />
      {full && <Notice tone="warn">{t('set_full', { max: SET_LIMITS.questions })}</Notice>}
      {set.categories.map((category) => {
        const questions = set.questions.filter((q) => q.category === category.id);
        return (
          <Card key={category.id}>
            <Card.Content className="flex flex-col gap-2">
              <div className="flex gap-2">
                <Input
                  value={category.name}
                  onChange={(event) =>
                    update({
                      categories: set.categories.map((c) =>
                        c.id === category.id ? { ...c, name: event.target.value } : c,
                      ),
                    })
                  }
                  aria-label={t('category_label')}
                  maxLength={SET_LIMITS.name}
                  fullWidth
                />
                {questions.length === 0 && set.categories.length > 1 && (
                  <Button
                    variant="ghost"
                    onPress={() => update({ categories: set.categories.filter((c) => c.id !== category.id) })}
                  >
                    {t('delete')}
                  </Button>
                )}
              </div>
              {questions.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  className="flex flex-col items-start gap-1.5 rounded-xl border border-border/40 px-4 py-3 text-left text-sm"
                  onClick={() => navigate('/sets/edit', { id: set.id, q: q.id })}
                >
                  <span className="line-clamp-2">{q.prompt.trim() || t('empty_question')}</span>
                  <span className="flex items-center gap-2">
                    <TierBadge difficulty={q.difficulty} />
                    {!isPlayable(q) && <span className="text-xs text-warning">{t('unfinished')}</span>}
                  </span>
                </button>
              ))}
              <Button variant="secondary" isDisabled={full} onPress={() => add(category.id)}>
                {t('add_question')}
              </Button>
            </Card.Content>
          </Card>
        );
      })}
      <Button
        variant="ghost"
        isDisabled={set.categories.length >= SET_LIMITS.categories}
        onPress={() =>
          update({
            categories: [
              ...set.categories,
              newCategory(t('category_number', { number: set.categories.length + 1 })),
            ],
          })
        }
      >
        {t('add_category')}
      </Button>
      <ActionBar>
        <Button variant="primary" fullWidth onPress={() => navigate('/sets')}>
          {t('done')}
        </Button>
      </ActionBar>
    </Screen>
  );
}

function QuestionForm({
  set,
  question,
  onChange,
}: {
  set: QuestionSet;
  question: Question;
  onChange: (next: Partial<Question>) => void;
}): ReactNode {
  const { t } = useTranslation('sets');
  const { t: tc } = useTranslation('common');
  return (
    <div className="flex flex-col gap-4">
      <TextArea
        value={question.prompt}
        onChange={(event) => onChange({ prompt: event.target.value })}
        placeholder={t('prompt_placeholder')}
        aria-label={t('prompt_label')}
        maxLength={SET_LIMITS.prompt}
        rows={3}
        fullWidth
      />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-xs text-muted">{t('options_legend')}</legend>
        {question.options.map((option, index) => (
          <div key={index} className="flex items-center gap-3">
            <input
              type="radio"
              name="answer"
              className="size-5 shrink-0"
              checked={question.answer === index}
              aria-label={t('option_correct', { number: index + 1 })}
              onChange={() => onChange({ answer: index as Question['answer'] })}
            />
            <Input
              value={option}
              onChange={(event) =>
                onChange({
                  options: question.options.map((o, i) =>
                    i === index ? event.target.value : o,
                  ) as unknown as Question['options'],
                })
              }
              aria-label={t('option_label', { number: index + 1 })}
              placeholder={t('option_label', { number: index + 1 })}
              maxLength={SET_LIMITS.option}
              fullWidth
            />
          </div>
        ))}
      </fieldset>
      <Select
        label={t('level')}
        value={question.difficulty}
        options={DIFFICULTY_ORDER.map((d) => ({ value: d, label: tc(`tiers.${d}`) }))}
        onChange={(difficulty) => onChange({ difficulty })}
      />
      <span>
        <TierBadge difficulty={question.difficulty} />
      </span>
      {set.categories.length > 1 && (
        <Select
          label={t('category_label')}
          value={question.category}
          options={set.categories.map((c) => ({ value: c.id, label: c.name }))}
          onChange={(category) => onChange({ category })}
        />
      )}
      <TextArea
        value={question.explanation}
        onChange={(event) => onChange({ explanation: event.target.value })}
        placeholder={t('explanation_placeholder')}
        aria-label={t('explanation_label')}
        maxLength={SET_LIMITS.explanation}
        rows={3}
        fullWidth
      />
      {!isPlayable(question) && <Notice>{t('unfinished_hint')}</Notice>}
    </div>
  );
}

function ConfirmButton({
  label,
  confirm,
  onConfirm,
}: {
  label: string;
  confirm: string;
  onConfirm: () => void;
}): ReactNode {
  const [sure, setSure] = useState(false);
  return (
    <Button variant="ghost" onPress={() => (sure ? onConfirm() : setSure(true))}>
      {sure ? confirm : label}
    </Button>
  );
}
