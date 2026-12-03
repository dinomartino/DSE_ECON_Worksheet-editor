'use client';

import { useState } from 'react';
import { ChevronDownIcon } from '@/components/ui/icons';
import { useMessages } from '@/i18n/language';
import {
  ALL_KEY_POINTS,
  COMPULSORY_SCOPE,
  isCompulsoryScope,
  sameScope,
  scopeCodesText,
  scopeFromKeyPoints,
  scopeKeyPoints,
  unknownScopeCodes,
} from '@/model/topicScope';
import { TOPICS, topicDisplay, topicNamesFor, type TopicNames } from '@/model/topics';
import { useViewLanguage } from '@/settings/paperLanguage';
import { TOPIC_SCOPE_MESSAGES } from './messages';
import { readThisTerm, writeThisTerm } from './thisTerm';

/**
 * The Topics field (k-0689): a paper's topic scope in one line ("All topics", "Compulsory
 * Part", "A–C, E (2/3)") and, behind Choose…, the picker inline below it, so it sits the same
 * way in New worksheet, Document setup and Set details (no dialog over a dialog). Every tick
 * reports straight away through `onChange`; undefined = all topics.
 */
export function TopicScopeField({
  value,
  onChange,
  names,
  hint,
  startOpen = false,
}: {
  value: readonly string[] | undefined;
  onChange: (next: string[] | undefined) => void;
  /** Topic names follow the paper's language (`topicNamesFor`); default: the view's. */
  names?: TopicNames;
  hint?: string;
  startOpen?: boolean;
}) {
  const m = useMessages(TOPIC_SCOPE_MESSAGES);
  const view = topicNamesFor(useViewLanguage(), 'wide');
  const [open, setOpen] = useState(startOpen);
  return (
    <div data-topic-scope className="min-w-0">
      <div className="flex min-w-0 items-center gap-2">
        <p data-scope-summary className="min-w-0 flex-1 truncate text-[13px] text-ink">
          {scopeSummary(value, m)}
        </p>
        <button
          type="button"
          aria-expanded={open}
          data-scope-toggle
          onClick={() => setOpen((o) => !o)}
          className="inline-flex h-8 shrink-0 cursor-pointer items-center rounded-lg border border-line bg-surface px-3 text-[12.5px] font-medium text-ink transition-colors duration-150 ease-out-soft hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:h-10"
        >
          {open ? m.done : m.choose}
        </button>
      </div>
      {hint && <p className="mt-1 text-[11px] leading-snug text-ink-subtle">{hint}</p>}
      {open && <TopicScopePicker value={value} onChange={onChange} names={names ?? view} />}
    </div>
  );
}

type Words = ReturnType<typeof useMessages<typeof TOPIC_SCOPE_MESSAGES>>;

/** The one-line summary of a scope, in the interface's words. */
export function scopeSummary(value: readonly string[] | undefined, m: Pick<Words, 'all' | 'compulsory'>): string {
  if (!scopeKeyPoints(value) && !unknownScopeCodes(value).length) return m.all;
  if (isCompulsoryScope(value)) return m.compulsory;
  return scopeCodesText(value) ?? m.all;
}

const QUICK =
  'inline-flex h-8 cursor-pointer items-center rounded-full border px-3 text-[12px] font-medium transition-colors duration-150 ease-out-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-45 pointer-coarse:h-10';

/** The picker: quick picks, then every topic with its sub-topics. */
export function TopicScopePicker({
  value,
  onChange,
  names,
}: {
  value: readonly string[] | undefined;
  onChange: (next: string[] | undefined) => void;
  names: TopicNames;
}) {
  const m = useMessages(TOPIC_SCOPE_MESSAGES);
  // The ticks as the teacher left them: unticking everything shows nothing ticked (which
  // means all topics) rather than snapping back to every box ticked.
  const [ticked, setTicked] = useState<Set<string>>(() => scopeKeyPoints(value) ?? new Set(ALL_KEY_POINTS));
  const [openTopics, setOpenTopics] = useState<Set<string>>(() => new Set());
  const [term, setTerm] = useState<string[] | undefined>(() => readThisTerm());
  const [saved, setSaved] = useState(false);
  const keep = unknownScopeCodes(value);

  const apply = (next: Set<string>) => {
    setTicked(next);
    setSaved(false);
    onChange(scopeFromKeyPoints(next, keep));
  };
  const pick = (scope: readonly string[] | undefined) => apply(scopeKeyPoints(scope) ?? new Set(ALL_KEY_POINTS));
  const toggle = (codes: readonly string[], on: boolean) => {
    const next = new Set(ticked);
    for (const code of codes) {
      if (on) next.add(code);
      else next.delete(code);
    }
    apply(next);
  };
  const flip = (topic: string) =>
    setOpenTopics((o) => {
      const next = new Set(o);
      if (next.has(topic)) next.delete(topic);
      else next.add(topic);
      return next;
    });

  const current = scopeFromKeyPoints(ticked, keep);
  const quick = (pressed: boolean) =>
    `${QUICK} ${pressed ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink hover:bg-surface-2'}`;

  return (
    <div data-scope-picker className="mt-2 rounded-xl border border-line bg-surface-2/40 p-2.5">
      <div role="group" aria-label={m.quickPicks} className="flex flex-wrap items-center gap-1.5">
        <button type="button" data-quick="all" aria-pressed={!current} onClick={() => pick(undefined)} className={quick(!current)}>
          {m.all}
        </button>
        <button
          type="button"
          data-quick="compulsory"
          aria-pressed={isCompulsoryScope(current)}
          onClick={() => pick(COMPULSORY_SCOPE)}
          className={quick(isCompulsoryScope(current))}
        >
          {m.compulsory}
        </button>
        <button
          type="button"
          data-quick="term"
          aria-pressed={!!term && sameScope(current, term)}
          disabled={!term}
          title={term ? scopeCodesText(term) : m.thisTermNone}
          onClick={() => term && pick(term)}
          className={quick(!!term && sameScope(current, term))}
        >
          {m.thisTerm}
        </button>
        {current && !(term && sameScope(current, term)) && (
          <button
            type="button"
            data-save-term
            onClick={() => {
              writeThisTerm(current);
              setTerm(current);
              setSaved(true);
            }}
            className="ml-auto cursor-pointer px-1 text-[12px] font-medium text-accent-ink underline decoration-current/40 underline-offset-4 hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:py-2"
          >
            {m.saveTerm}
          </button>
        )}
        {saved && (
          <span role="status" className="ml-auto text-[11.5px] text-ink-muted">
            {m.savedTerm}
          </span>
        )}
      </div>

      {(['compulsory', 'elective'] as const).map((part) => (
        <section key={part} className="mt-2.5">
          <h4 className="px-1 pb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
            {part === 'compulsory' ? m.compulsory : m.elective}
          </h4>
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
            {TOPICS.filter((t) => (part === 'elective') === t.code.startsWith('EL')).map((topic) => {
              const codes = topic.children.map((c) => c.code);
              const on = codes.filter((c) => ticked.has(c)).length;
              const all = on === codes.length;
              const expanded = openTopics.has(topic.code);
              const name = topicDisplay(topic.code, names);
              return (
                <li key={topic.code} data-scope-topic={topic.code} data-state={all ? 'all' : on > 0 ? 'some' : 'none'}>
                  <div className="flex min-h-9 items-center gap-1 pr-1 pointer-coarse:min-h-11">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1.5 pl-2.5">
                      <input
                        type="checkbox"
                        checked={all}
                        ref={(el) => {
                          if (el) el.indeterminate = on > 0 && !all;
                        }}
                        onChange={(event) => toggle(codes, event.target.checked)}
                        className="h-4 w-4 shrink-0 cursor-pointer rounded border-line accent-[var(--accent)]"
                      />
                      <span className="w-7 shrink-0 text-[12px] font-semibold text-ink-muted">{topic.code}</span>
                      <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{name}</span>
                    </label>
                    {on > 0 && !all && (
                      <span className="shrink-0 text-[11px] tabular-nums text-ink-muted">{m.picked(on, codes.length)}</span>
                    )}
                    {codes.length > 1 && (
                      <button
                        type="button"
                        aria-expanded={expanded}
                        aria-label={expanded ? m.hideSubtopics(name) : m.showSubtopics(name)}
                        onClick={() => flip(topic.code)}
                        className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:h-10 pointer-coarse:w-10"
                      >
                        <ChevronDownIcon size={14} className={`transition-transform ${expanded ? 'rotate-180' : ''}`} />
                      </button>
                    )}
                  </div>
                  {expanded && (
                    <ul className="border-t border-line bg-surface-2/30 py-0.5">
                      {topic.children.map((child) => (
                        <li key={child.code} data-scope-kp={child.code}>
                          <label className="flex min-h-8 cursor-pointer items-center gap-2 py-1 pl-11 pr-2.5 pointer-coarse:min-h-11">
                            <input
                              type="checkbox"
                              checked={ticked.has(child.code)}
                              onChange={(event) => toggle([child.code], event.target.checked)}
                              className="h-4 w-4 shrink-0 cursor-pointer rounded border-line accent-[var(--accent)]"
                            />
                            <span className="min-w-0 flex-1 text-[12.5px] leading-snug text-ink">{topicDisplay(child.code, names)}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {ticked.size === 0 && <p className="mt-2 px-1 text-[11.5px] text-ink-muted">{m.nothingPicked}</p>}
    </div>
  );
}
