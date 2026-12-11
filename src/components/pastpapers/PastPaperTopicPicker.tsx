'use client';

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { escapeClears } from '@/components/bank/escapeClears';
import { ChevronDownIcon, ChevronRightIcon } from '@/components/ui/icons';
import { useMessages } from '@/i18n/language';
import { topicNamesFor } from '@/model/topics';
import type { LanguageMode } from '@/model/types';
import { filterGroups, groupOf, groupTopics, OTHER_PART, partName, type TopicGroup } from '@/pastpapers/groups';
import { packName, type TopicEntry } from '@/pastpapers/pack';
import { PAST_PAPER_MESSAGES } from './messages';
import { SearchGlyph } from './PastPaperControls';

/**
 * The Past paper bank screen's topic picker (k-0446): the topics under their syllabus part,
 * A to J (`pastpapers/groups.ts`, the editor's own syllabus names), each part a collapsible
 * group with its question count, the open topic's part open, and a filter across every part.
 * A bank whose list names no parts gets the flat list, as before.
 *
 * Wider than a phone it is the screen's left column. At phone width it folds to one bar naming
 * the open topic, so the questions keep the screen; the bar opens the list over them, and
 * choosing a topic folds it again. Names follow the question language, as all pack names do.
 */
const railHeading = 'px-5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.09em] text-ink-subtle';

export function PastPaperTopicPicker({
  topics,
  current,
  active,
  language,
  top,
  all,
  partCounts,
  scoped,
  onPick,
}: {
  topics: readonly TopicEntry[];
  /** The open topic, highlighted when `active`; its part opens. */
  current?: TopicEntry;
  /** False while the screen shows the bank as a whole (a search of every topic, one paper). */
  active: boolean;
  language: LanguageMode;
  /** Drawn above the list (the By topic / By year switch, k-0497). */
  top?: ReactNode;
  /**
   * A first row choosing every topic at once (the studio's My questions, k-0578), on while
   * `active` and no topic is open; absent on the Past paper screen.
   */
  all?: { label: string; count?: number; onPick: () => void };
  /** A section's count when its topics' counts do not add up to it (a question under two topics). */
  partCounts?: ReadonlyMap<string, number>;
  /**
   * The open paper's topics, listed first (the studio's reference picker, k-0768): these ids
   * under "In this paper's topics", `gaps` marked Not yet, then every other topic by part under
   * "Other topics". Absent or empty: the list as before. A filter searches the whole list.
   * `kind`: the questions `gaps` counted (the picker's MC | LQ tab, k-0849), named in Not yet's title.
   */
  scoped?: { ids: ReadonlySet<string>; gaps?: ReadonlySet<string>; kind?: 'mc' | 'lq' };
  onPick: (id: string) => void;
}) {
  const m = useMessages(PAST_PAPER_MESSAGES);
  const names = topicNamesFor(language);
  const groups = useMemo(() => groupTopics(topics), [topics]);
  const [filter, setFilter] = useState('');
  const [phoneOpen, setPhoneOpen] = useState(false);
  const currentPart = groupOf(groups, current?.id)?.code;
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(currentPart !== undefined ? [currentPart] : []));
  const activeRow = useRef<HTMLButtonElement>(null);
  const headingId = useId();

  // The open topic's part opens whenever the topic changes (a pick, a remembered topic, a new
  // list), adjusted while rendering rather than in an effect.
  const [seenPart, setSeenPart] = useState(currentPart);
  if (currentPart !== seenPart) {
    setSeenPart(currentPart);
    if (currentPart !== undefined && !open.has(currentPart)) setOpen(new Set([...open, currentPart]));
  }

  // Bring the open topic into view when the list first shows it (a topic in J sits far down);
  // not past the paper's own topics (k-0768) when it is one of the rest: those stay in view.
  const keepTop = scoped !== undefined && topics.some((t) => scoped.ids.has(t.id)) && (current === undefined || !scoped.ids.has(current.id));
  useEffect(() => {
    if (!keepTop) activeRow.current?.scrollIntoView({ block: 'nearest' });
  }, [phoneOpen, groups, keepTop]);

  const filtering = filter.trim() !== '';
  const shown = useMemo(() => filterGroups(groups ?? [{ code: OTHER_PART, topics: [...topics] }], filter), [groups, topics, filter]);
  // The paper's topics first (k-0768), in the list's own order; the parts below keep the rest.
  const split = !filtering && scoped !== undefined && topics.some((t) => scoped.ids.has(t.id));
  const firstTopics = useMemo(() => (scoped ? shown.flatMap((g) => g.topics.filter((t) => scoped.ids.has(t.id)).map((t) => ({ entry: t, part: g.code }))) : []), [shown, scoped]);
  const restGroups = useMemo(() => {
    if (!split || !scoped) return shown;
    return shown.flatMap((g) => {
      const left = g.topics.filter((t) => !scoped.ids.has(t.id));
      if (left.length === g.topics.length) return [g];
      if (left.length === 0) return [];
      const counted = left.filter((t) => t.questions !== undefined);
      // A part cut down counts only its topics left, never the whole part's count.
      return [{ ...g, topics: left, cut: true, questions: counted.length > 0 ? counted.reduce((n, t) => n + (t.questions ?? 0), 0) : undefined }];
    });
  }, [split, scoped, shown]);
  const allOpen = groups !== undefined && groups.every((g) => open.has(g.code));

  const pick = (id: string) => {
    onPick(id);
    setPhoneOpen(false);
  };
  const toggle = (code: string) =>
    setOpen((now) => {
      const next = new Set(now);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });

  const topicRow = (entry: TopicEntry, indent: boolean, part?: string) => {
    const on = active && entry.id === current?.id;
    const gap = part !== undefined && scoped?.gaps?.has(entry.id);
    const gapTitle = scoped?.kind === 'lq' ? m.notYetTitleLq : scoped?.kind === 'mc' ? m.notYetTitleMc : m.notYetTitle;
    return (
      <li key={entry.id}>
        <button
          ref={entry.id === current?.id ? activeRow : undefined}
          type="button"
          aria-current={on ? 'true' : undefined}
          data-pastpaper-topic={entry.id}
          onClick={() => pick(entry.id)}
          className={`flex w-full cursor-pointer items-baseline gap-2 py-1.5 pr-4 text-left text-[12.5px] transition-colors duration-150 pointer-coarse:py-2.5 max-sm:min-h-11 max-sm:items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${
            part !== undefined ? 'pl-3' : indent ? 'pl-10' : 'pl-5'
          } ${on ? 'bg-accent-soft font-medium text-ink' : 'text-ink-muted hover:bg-surface-sunken hover:text-ink'}`}
        >
          {part !== undefined && (
            <span aria-hidden className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center self-center rounded bg-surface-sunken px-1 text-[11px] font-semibold tabular-nums text-ink-muted">
              {part || '·'}
            </span>
          )}
          <span className="min-w-0 flex-1 truncate" title={packName(entry.title, language)}>
            {packName(entry.title, language)}
          </span>
          {gap && (
            <span title={gapTitle} data-topic-gap className="shrink-0 self-center rounded-full border border-line px-1.5 text-[10.5px] leading-[18px] text-ink-muted">
              {m.notYet}
              <span className="sr-only">: {gapTitle}</span>
            </span>
          )}
          {entry.questions !== undefined && <span className="shrink-0 text-[11px] tabular-nums text-ink-subtle">{entry.questions}</span>}
        </button>
      </li>
    );
  };

  const groupBlock = (group: TopicGroup & { cut?: boolean }) => {
    const expanded = filtering || open.has(group.code);
    const count = (!filtering && !group.cut && partCounts?.get(group.code)) || group.questions;
    const name = partName(group, names, m.otherTopics);
    const listId = `pastpaper-part-${group.code || 'other'}`;
    const heading = (
      <>
        <span
          aria-hidden
          className={`inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded px-1 text-[11px] font-semibold tabular-nums ${
            group.code === currentPart ? 'bg-accent-soft text-ink' : 'bg-surface-sunken text-ink-muted'
          }`}
        >
          {group.code || '·'}
        </span>
        <span className="line-clamp-2 min-w-0 flex-1 text-left leading-snug" title={name}>
          {name}
        </span>
        {count !== undefined && (
          <span className="shrink-0 text-[11px] tabular-nums text-ink-subtle" title={m.partQuestions(count)}>
            {count}
          </span>
        )}
      </>
    );
    const head = 'flex w-full items-center gap-2 py-1.5 pl-3 pr-4 text-[12.5px] font-semibold text-ink pointer-coarse:py-2.5 max-sm:min-h-11 max-sm:items-center';
    return (
      <li key={group.code || 'other'} data-pastpaper-part={group.code || 'other'}>
        {filtering ? (
          <div className={head}>
            <span className="w-3.5 shrink-0" />
            {heading}
          </div>
        ) : (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={listId}
            onClick={() => toggle(group.code)}
            className={`${head} cursor-pointer transition-colors duration-150 hover:bg-surface-sunken focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent`}
          >
            <ChevronRightIcon size={14} className={`shrink-0 text-ink-subtle transition-transform duration-150 ${expanded ? 'rotate-90' : ''}`} />
            {heading}
          </button>
        )}
        {expanded && (
          <ul id={listId} className="pb-1">
            {group.topics.map((entry) => topicRow(entry, true))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <nav
      aria-label={m.topics}
      data-pastpaper-topics
      className="flex w-full shrink-0 flex-col border-b border-line md:w-[280px] md:border-b-0 md:border-r"
    >
      {top}
      {/* Phone width: one bar naming the open topic; the list opens under it. */}
      <button
        type="button"
        aria-expanded={phoneOpen}
        onClick={() => setPhoneOpen((now) => !now)}
        data-pastpaper-topic-bar
        className="flex min-h-11 w-full cursor-pointer items-center gap-2 px-4 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent md:hidden"
      >
        <span className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.09em] text-ink-subtle">{m.topics}</span>
        {currentPart !== undefined && currentPart !== OTHER_PART && (
          <span aria-hidden className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded bg-accent-soft px-1 text-[11px] font-semibold text-ink">
            {currentPart}
          </span>
        )}
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{current ? packName(current.title, language) : (all?.label ?? m.chooseTopic)}</span>
        {current?.questions !== undefined && <span className="shrink-0 text-[11px] tabular-nums text-ink-subtle">{current.questions}</span>}
        <ChevronDownIcon size={16} className={`shrink-0 text-ink-subtle transition-transform duration-150 ${phoneOpen ? 'rotate-180' : ''}`} />
      </button>

      <div className={`${phoneOpen ? 'flex' : 'hidden'} max-h-[62vh] min-h-0 flex-1 flex-col border-t border-line md:flex md:max-h-none md:border-t-0`}>
        <div className="flex shrink-0 flex-col gap-2 px-4 pb-2 pt-3">
          <div className="hidden items-center md:flex">
            <h2 className="flex-1 pl-1 text-[11px] font-semibold uppercase tracking-[0.09em] text-ink-subtle">{m.topics}</h2>
            {groups && !filtering && (
              <button
                type="button"
                onClick={() => setOpen(allOpen ? new Set(currentPart !== undefined ? [currentPart] : []) : new Set(groups.map((g) => g.code)))}
                className="cursor-pointer rounded px-1.5 py-0.5 text-[11.5px] text-ink-muted hover:bg-surface-sunken hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {allOpen ? m.closeAll : m.openAll}
              </button>
            )}
          </div>
          <label className="relative block">
            <span className="sr-only">{m.topicFilter}</span>
            <input
              type="search"
              value={filter}
              placeholder={m.topicFilter}
              onChange={(event) => setFilter(event.target.value)}
              onKeyDown={(event) => {
                if (escapeClears(event, filter, () => setFilter(''))) return;
                const first = shown[0]?.topics[0];
                if (event.key === 'Enter' && filtering && first) {
                  event.preventDefault();
                  pick(first.id);
                  setFilter('');
                }
              }}
              className="h-8 w-full rounded-lg border border-transparent bg-surface-sunken pl-8 pr-2.5 text-[12.5px] text-ink outline-none transition-colors placeholder:text-ink-subtle focus:border-accent focus:bg-surface focus:ring-2 focus:ring-accent/25 pointer-coarse:h-10 pointer-coarse:text-[16px] max-sm:h-11 max-sm:text-[16px]"
            />
            <SearchGlyph />
          </label>
        </div>
        <div className="scroll-slim min-h-0 flex-1 overflow-y-auto pb-3">
          {all && !filtering && (
            <button
              type="button"
              aria-current={active && !current ? 'true' : undefined}
              data-pastpaper-topic=""
              onClick={() => {
                all.onPick();
                setPhoneOpen(false);
              }}
              className={`flex w-full cursor-pointer items-baseline gap-2 py-1.5 pl-[42px] pr-4 text-left text-[12.5px] font-semibold transition-colors duration-150 pointer-coarse:py-2.5 max-sm:min-h-11 max-sm:items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${
                active && !current ? 'bg-accent-soft text-ink' : 'text-ink hover:bg-surface-sunken'
              }`}
            >
              <span className="min-w-0 flex-1 truncate">{all.label}</span>
              {all.count !== undefined && <span className="shrink-0 text-[11px] font-normal tabular-nums text-ink-subtle">{all.count}</span>}
            </button>
          )}
          {shown.length === 0 && <p className="px-5 py-2 text-[12.5px] text-ink-muted">{m.topicFilterNone}</p>}
          {split && (
            <>
              <h3 id={`${headingId}-paper`} className={railHeading}>
                {m.paperTopics}
              </h3>
              <ul aria-labelledby={`${headingId}-paper`} className="pb-1" data-pastpaper-paper-topics>
                {firstTopics.map(({ entry, part }) => topicRow(entry, false, part))}
              </ul>
              {restGroups.length > 0 && (
                <h3 className={`${railHeading} mt-1 border-t border-line pt-3`} data-pastpaper-rest-topics>
                  {m.restTopics}
                </h3>
              )}
            </>
          )}
          {groups ? <ul>{restGroups.map(groupBlock)}</ul> : <ul>{restGroups.flatMap((g) => g.topics).map((entry) => topicRow(entry, false))}</ul>}
        </div>
      </div>
    </nav>
  );
}
