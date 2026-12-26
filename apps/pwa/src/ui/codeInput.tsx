import { completeWord } from '@dohhh/engine';
import { Button, Input } from '@heroui/react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/** The four words of a join code, one field each. */
export function CodeInput({
  words,
  onChange,
}: {
  words: readonly string[];
  onChange: (words: string[]) => void;
}): ReactNode {
  return words.map((word, index) => (
    <WordField
      key={index}
      position={index + 1}
      value={word}
      onChange={(next) => onChange(words.map((w, i) => (i === index ? next : w)))}
    />
  ));
}

/**
 * One word, with completions. Typing four dictionary words on a phone keyboard
 * is the failure point of every code-based join flow, so each field offers the
 * matching words as soon as two letters are in.
 */
function WordField({
  position,
  value,
  onChange,
}: {
  position: number;
  value: string;
  onChange: (next: string) => void;
}): ReactNode {
  const { t } = useTranslation('join');
  const matches = value.trim().length >= 2 ? completeWord(value, 4) : [];
  const exact = matches.length === 1 && matches[0] === value.trim().toLowerCase();

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <span className="w-4 shrink-0 text-center font-mono text-xs text-muted">
          {position}
        </span>
        <Input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={t('word_placeholder')}
          aria-label={t('word_label', { position })}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          fullWidth
        />
      </div>
      {matches.length > 0 && !exact && (
        <div className="ml-6 flex flex-wrap gap-1.5">
          {matches.map((match) => (
            <Button key={match} variant="ghost" size="sm" onPress={() => onChange(match)}>
              {match}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
