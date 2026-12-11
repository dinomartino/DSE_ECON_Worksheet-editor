'use client';

import { useId, useMemo, useState, type ReactNode } from 'react';
import { PatternPicker } from '@/components/bank/PatternPicker';
import { typeLabel } from '@/components/bank/BankRow';
import { Button, GroupHeader, IconButton } from '@/components/ui';
import { CloseIcon } from '@/components/ui/icons';
import { patternNames } from '@/library/patterns';
import { useBank } from '@/library/useBank';
import { registerPatterns, usePatternRegistry } from '@/library/usePatterns';
import { freeTagIssue, holdsPatterns, parsePatternTag, patternsIn, tagText, withPattern, type FreeTagIssue } from '@/model/patterns';
import { isTopicCode, stringTags, topicNamesFor, topicOf, type Topic } from '@/model/topics';
import { addViewCode, bankTopicDisplay, bankTopicHeading, removeViewCode, viewSectionsOf, viewTagList, viewTopicOf } from '@/model/mcqView';
import { patternCodeOf } from '@/components/bank/page/partTopics';
import { lqTopic, mcqTopic, schemeFor, type TopicSchemeId } from '@/model/topicSchemes';
import { useViewLanguage } from '@/settings/paperLanguage';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage, useMessages, useUiLanguage } from '@/i18n/language';
import type { UiLanguage } from '@/settings/language';
import { TOPIC_ROW_MESSAGES } from './TopicRow.messages';
import { isImeKeydown } from '@/components/ui/ime';

/** Does the topic match a typed query — by code (a list topic by its EDB codes too: "c.ped" finds Elasticity), English or 中文? */
function matches(topic: Topic, query: string, scheme: TopicSchemeId = 'mcq'): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const node = viewTopicOf(topic.code, scheme);
  const listed = node?.key ? (node.kind === 'lq' ? lqTopic(node.key) : mcqTopic(node.key)) : undefined;
  const edb = listed?.edb ?? [];
  return (
    topic.code.toLowerCase().includes(q) ||
    edb.some((code) => code.toLowerCase().includes(q)) ||
    topic.en.toLowerCase().includes(q) ||
    topic.zh.includes(q)
  );
}

/**
 * Sections with their list topics beneath (the teacher's MCQ topics, k-0569; for a long
 * question the LQ topics, k-0841); a section stays when any topic in it matches.
 */
export function filterTopics(query: string, scheme: TopicSchemeId = 'mcq'): Array<{ topic: Topic; children: Topic[] }> {
  return viewSectionsOf(scheme).flatMap((topic) => {
    const self = matches(topic, query, scheme);
    const children = topic.children.filter((child) => self || matches(child, query, scheme));
    return self || children.length > 0 ? [{ topic, children }] : [];
  });
}

/**
 * Why a typed tag cannot be a free tag, in words a teacher reads (§ the tag grammar,
 * `model/topics.ts`): those forms are kept for topics and for later versions of the app.
 */
export function freeTagMessage(issue: FreeTagIssue, typed: string, lang: UiLanguage = uiLanguage()): string {
  const m = resolveMessages(TOPIC_ROW_MESSAGES, lang);
  if (issue === 'code') return m.codeLike(typed);
  if (issue === 'separator') return m.separator;
  return m.atSign;
}

/**
 * The one topic typed text names, if it names exactly one: a known code, or a filter
 * that leaves a single topic. How Enter picks where free tags are not taken.
 */
export function onlyTopic(typed: string, scheme: TopicSchemeId = 'mcq'): string | undefined {
  const text = typed.trim();
  if (!text) return undefined;
  if (viewTopicOf(text, scheme) || topicOf(text)) return text;
  const hits = filterTopics(text, scheme).flatMap(({ topic, children }) => [
    ...(matches(topic, text, scheme) ? [topic] : []),
    ...children.filter((child) => matches(child, text, scheme)),
  ]);
  return hits.length === 1 ? hits[0].code : undefined;
}

/**
 * The taxonomy picker the Topic row opens: a filter box over every topic and sub-topic,
 * and (with `onFreeTag`) typed text taken as a free tag on Enter. Without `onFreeTag`,
 * Enter takes the one topic the text names, and anything else is refused with `noFreeTag`.
 */
export function TopicPicker({
  isChosen,
  onPick,
  onFreeTag,
  noFreeTag,
  onClose,
  scheme = 'mcq',
}: {
  /** The list it offers: the MCQ topics, or a long question's LQ topics (k-0841). */
  scheme?: TopicSchemeId;
  /** Already there: shown greyed, not offered. */
  isChosen: (code: string) => boolean;
  onPick: (code: string) => void;
  /** Typed text on Enter, a known topic code included. Absent: only topics are taken. */
  onFreeTag?: (tag: string) => void;
  /** Why typed text is not taken, when `onFreeTag` is absent. */
  noFreeTag?: string;
  onClose: () => void;
}) {
  const m = useMessages(TOPIC_ROW_MESSAGES);
  const lang = useUiLanguage();
  const names = topicNamesFor(useViewLanguage(), 'wide');
  const [query, setQuery] = useState('');
  /** Enter was pressed on text that cannot be added: say why until the text changes. */
  const [refused, setRefused] = useState(false);
  const groups = useMemo(() => filterTopics(query, scheme), [query, scheme]);
  const typed = query.trim();
  const issue = freeTagIssue(typed);
  const issueId = useId();

  const enter = () => {
    if (!typed) return;
    if (!onFreeTag) {
      const only = onlyTopic(typed, scheme);
      if (only && !isChosen(only)) {
        onPick(only);
        setQuery('');
      } else setRefused(true);
      return;
    }
    if (issue) {
      setRefused(true);
      return;
    }
    onFreeTag(typed);
    setQuery('');
  };

  const refusal = !onFreeTag
    ? refused
      ? (noFreeTag ?? m.pickFromList)
      : undefined
    : issue && (refused || groups.length === 0)
      ? freeTagMessage(issue, typed, lang)
      : undefined;

  const option = (topic: Topic, indent: boolean) => {
    const chosen = isChosen(topic.code);
    return (
      <li key={topic.code}>
        <button
          type="button"
          disabled={chosen}
          onClick={() => {
            onPick(topic.code);
            setQuery('');
          }}
          className={`flex w-full cursor-pointer items-baseline gap-2 rounded-md py-1 pr-2 text-left text-xs text-ink transition-colors duration-150 ease-out-soft hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent ${
            indent ? 'pl-10' : 'pl-1 font-medium'
          }`}
        >
          {/* A topic's letter; a sub-topic, indented under it, reads by its name alone. */}
          {!indent && <span className="w-7 shrink-0 tabular-nums text-ink-subtle">{topic.code}</span>}
          <span className="min-w-0 flex-1">
            {names === 'both' ? (
              <>
                {topic.en}
                <span className="ml-1.5 font-normal text-ink-muted">{topic.zh}</span>
              </>
            ) : (
              topic[names]
            )}
          </span>
        </button>
      </li>
    );
  };

  return (
    <div className="space-y-1.5 rounded-lg border border-line bg-surface p-2">
      <input
        autoFocus
        value={query}
        aria-label={onFreeTag ? m.filterAria : m.filterAriaTopicsOnly}
        placeholder={onFreeTag ? m.filterPlaceholder : m.filterAriaTopicsOnly}
        aria-invalid={refusal ? true : undefined}
        aria-describedby={refusal ? issueId : undefined}
        onChange={(event) => {
          setQuery(event.target.value);
          setRefused(false);
        }}
        onKeyDown={(event) => {
          if (isImeKeydown(event.nativeEvent)) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            enter();
          } else if (event.key === 'Escape') {
            event.stopPropagation();
            onClose();
          }
        }}
        className="h-8 w-full rounded-lg border border-line bg-surface px-2 text-xs text-ink outline-none transition-colors duration-150 ease-out-soft placeholder:text-ink-subtle focus:border-accent focus:ring-2 focus:ring-accent/25"
      />
      {refusal && (
        <p id={issueId} role="status" className="px-1 text-[11px] text-ink-muted">
          {refusal}
        </p>
      )}
      <ul className="scroll-slim max-h-56 overflow-y-auto">
        {groups.map(({ topic, children }) => (
          <li key={topic.code}>
            <ul>
              {option(topic, false)}
              {children.map((child) => option(child, true))}
            </ul>
          </li>
        ))}
        {groups.length === 0 && !refusal && (
          <li className="px-1 py-2 text-[11px] text-ink-subtle">
            {onFreeTag ? m.noMatchFreeTag(typed) : m.noMatch}
          </li>
        )}
      </ul>
    </div>
  );
}

/**
 * The shared "Topics 課題" row of the Edit panel: a list's tags as quiet text, each
 * removable, plus an inline picker over the taxonomy and free text. Each sub-topic takes
 * one 題型 (Pattern) from its list for this question's type, or a new name. Tags never print.
 *
 * By default the whole question's list (MCQ, a question without parts). `PartTopics.tsx`
 * also uses it for one part's list: titled for the part, `noFreeTag` set (a part holds
 * topics and 題型 only), and its own lines in `intro`.
 */
export function TopicRow({
  tags,
  typeId,
  onChange,
  title,
  hint,
  empty,
  noFreeTag,
  intro,
  startOpen = false,
}: {
  tags: readonly string[] | undefined;
  /** The question's registry type: its 題型 list (MCQ and LQ lists are separate). */
  typeId: string;
  /** `undefined` clears the field, so an untagged question carries none. */
  onChange: (tags: string[] | undefined) => void;
  title?: string;
  hint?: string;
  /** Shown while the list is empty and the picker closed. */
  empty?: ReactNode;
  /** Set: typed text is never a tag here, and this says why. */
  noFreeTag?: string;
  /** Lines between the header and the list: where the list comes from, a way back. */
  intro?: ReactNode;
  /** Open the picker at once (a list just made to be edited). */
  startOpen?: boolean;
}) {
  const m = useMessages(TOPIC_ROW_MESSAGES);
  const view = useViewLanguage();
  const names = topicNamesFor(view, 'wide');
  const current = tags ?? [];
  const { rows } = useBank();
  const registry = usePatternRegistry();
  const [open, setOpen] = useState(startOpen);
  // The question's list (k-0841): a long question's topics are the LQ topics.
  const scheme = schemeFor(typeId);

  // The picker refuses what cannot be a tag before it gets here. A topic (a list topic, a
  // section, an EDB code) goes on through the list's view, with the EDB codes it stands for.
  const add = (code: string) => {
    const value = code.trim();
    if (!value || current.includes(value)) return;
    const next = viewTopicOf(value, scheme) || topicOf(value) ? addViewCode(current, value, scheme) : [...current, value];
    if (next.length !== current.length || next.some((tag, index) => tag !== current[index])) onChange(next);
  };
  const remove = (code: string) => {
    // A topic's EDB codes (and their 題型) go with it; a free tag alone.
    const next = viewTopicOf(code, scheme) ? removeViewCode(current, code, scheme) : current.filter((tag) => tag !== code && parsePatternTag(tag)?.topic !== code);
    onChange(next.length > 0 ? next : undefined);
  };
  const setPattern = (code: string, name: string | undefined) => {
    const next = withPattern(current, code, name);
    if (next !== current) onChange(next.length > 0 ? next : undefined);
  };
  // Only string tags are shown; anything else rides along untouched through every write.
  // Topics as the MCQ view reads them (never raw EDB codes or @mcq: tags), then free tags;
  // a code this version cannot read (a later version's topic) shows as stored.
  const strings = stringTags(current);
  const listed = viewTagList(strings, scheme);

  return (
    <div className="space-y-2 border-t border-line pt-3" data-topic-row>
      <GroupHeader
        title={title ?? m.title}
        hint={hint ?? m.hint}
        action={
          // A quiet panel action, like "+ Statement" beside it: the filled CTA is ink, and
          // accent is for links, focus and selection.
          <Button size="sm" variant="subtle" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
            {open ? m.done : m.addTopic}
          </Button>
        }
      />
      {intro}

      {current.length === 0 && !open && <p className="text-[11px] text-ink-subtle">{empty ?? m.empty}</p>}
      {listed.length > 0 && (
        <ul className="space-y-0.5">
          {listed.map((tag) => {
            const topic = viewTopicOf(tag, scheme);
            const patternCode = topic ? patternCodeOf(tag, strings, scheme) : undefined;
            return (
              <li key={tag} className="text-xs text-ink-muted">
                <div className="flex items-center gap-1">
                  <span className="min-w-0 flex-1 truncate" title={topic ? bankTopicHeading(tag, names, scheme) : tag}>
                    {topic ? (
                      <>
                        <span className="tabular-nums text-ink-subtle">{topic.parent ?? topic.code}</span>{' '}
                        {names === 'both' ? (
                          <>
                            {topic.en} <span className="text-ink-subtle">{topic.zh}</span>
                          </>
                        ) : (
                          bankTopicDisplay(tag, names, scheme)
                        )}
                      </>
                    ) : isTopicCode(tag) ? (
                      // A code this version does not list (a later version's topic): its code.
                      <span className="tabular-nums text-ink-subtle">{tag}</span>
                    ) : (
                      tag
                    )}
                  </span>
                  <IconButton label={m.removeTopic(topic ? bankTopicDisplay(tag, topicNamesFor(view), scheme) : tagText(tag, topicNamesFor(view)))} onClick={() => remove(tag)}>
                    <CloseIcon size={12} />
                  </IconButton>
                </div>
                {patternCode && holdsPatterns(patternCode) && current.includes(patternCode) && (
                  <div className="pb-1 pl-3">
                    <PatternPicker
                      topic={patternCode}
                      kind={typeLabel(typeId)}
                      names={patternNames(rows, registry, patternCode, typeId)}
                      value={patternsIn(current, patternCode)[0]}
                      onChange={(name, created) => {
                        setPattern(patternCode, name ?? undefined);
                        // Applied at once (no dialog to cancel): a new name joins the list now,
                        // so the next question offers it before this one is saved.
                        if (name && created) void registerPatterns([{ topic: patternCode, typeId, name }]);
                      }}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {open && (
        <TopicPicker
          isChosen={(code) => current.includes(code) || viewTagList(strings, scheme).includes(code)}
          scheme={scheme}
          onPick={add}
          onFreeTag={noFreeTag === undefined ? add : undefined}
          noFreeTag={noFreeTag}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}
