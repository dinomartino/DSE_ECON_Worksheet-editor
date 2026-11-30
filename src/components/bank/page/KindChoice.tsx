'use client';

import { plain } from '@/model/text';
import { getQuestionType } from '@/registry';
import { useMessages, useUiLanguage } from '@/i18n/language';
import type { UiLanguage } from '@/settings/language';
import { typeName } from './bankPage';
import { KIND_CHOICE_MESSAGES } from './KindChoice.messages';

/**
 * A 題型's kind as the 中文 interface spells it out: the type's short label ("長題目"), else its
 * name ("多項選擇題"). Read from the registry, so a new type needs no change here.
 */
function kindNameZh(typeId: string): string {
  const definition = getQuestionType(typeId);
  if (!definition) return typeId;
  return definition.summary?.short?.zh ?? plain(definition.displayName.zh);
}

/**
 * A kind as a choice reads: "MCQ" / "LQ" as every badge names them (`docs/design/ui-language.md`
 * keeps MCQ and LQ English), with its 中文 name beside it in the 中文 interface.
 */
export function kindLabel(typeId: string, ui: UiLanguage): string {
  const short = typeName(typeId);
  return ui === 'zh-HK' ? `${short} ${kindNameZh(typeId)}` : short;
}

export interface KindOption {
  /** A question type id; '' is "every kind" (only where `all` is offered). */
  value: string;
  /** Shown after the label, quietly: how many questions or 題型 of this kind. */
  count?: number;
  disabled?: boolean;
}

/**
 * Which kind a 題型 is for, MCQ or LQ (k-0651): a row of pill radios. Used where a 題型 is
 * made (the first-run steps, "+ New 題型 here"), changed (an empty one's ⋯), and where the
 * map is filtered by kind. Not a select: two or three choices read at a glance and take
 * one tap on the iPhone.
 */
export function KindChoice({
  value,
  options,
  onChange,
  label,
  size = 'md',
  testId,
}: {
  value: string;
  options: readonly KindOption[];
  onChange: (value: string) => void;
  label?: string;
  size?: 'sm' | 'md';
  testId?: string;
}) {
  const m = useMessages(KIND_CHOICE_MESSAGES);
  const ui = useUiLanguage();
  const shownLabel = label ?? m.label;
  return (
    <span role="radiogroup" aria-label={shownLabel} className="flex flex-wrap items-center gap-1.5" data-kind-choice={testId}>
      <span className={size === 'sm' ? 'text-[12px] text-ink-subtle' : 'text-[12.5px] text-ink-muted'}>{shownLabel}</span>
      {options.map((option) => {
        const on = option.value === value;
        return (
          <button
            key={option.value || 'all'}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
            className={`flex cursor-pointer items-center gap-1.5 rounded-full border transition-colors duration-150 ease-out-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-45 ${
              size === 'sm' ? 'px-2.5 py-0.5 text-[12px]' : 'px-3 py-1 text-[12.5px]'
            } ${on ? 'border-ink bg-ink text-surface' : 'border-line bg-surface-raised text-ink hover:border-line-strong'}`}
            data-kind={option.value || 'all'}
          >
            {option.value ? kindLabel(option.value, ui) : m.all}
            {option.count !== undefined && <span className={`tabular-nums ${on ? 'opacity-70' : 'text-ink-subtle'}`}>{option.count}</span>}
          </button>
        );
      })}
    </span>
  );
}
