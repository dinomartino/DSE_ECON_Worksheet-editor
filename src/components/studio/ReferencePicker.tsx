'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PastPaperIndexCard } from '@/components/pastpapers/PastPaperIndexCard';
import { BankStateNote, SearchGlyph } from '@/components/pastpapers/PastPaperControls';
import { PastPaperSheet } from '@/components/pastpapers/PastPaperSheet';
import { PastPaperTopicPicker } from '@/components/pastpapers/PastPaperTopicPicker';
import { PastPaperYearPicker, ViewSwitch } from '@/components/pastpapers/PastPaperYearPicker';
import { PastPaperQuestionGroup } from '@/components/pastpapers/PastPaperQuestionGroup';
import { usePastPaperBrowse, type BrowseEntry } from '@/components/pastpapers/usePastPaperBrowse';
import { isImeKeydown } from '@/components/ui/ime';
import { CloseIcon } from '@/components/ui/icons';
import { useModalLayer } from '@/components/ui/modalLayer';
import { useMessages } from '@/i18n/language';
import type { LanguageMode, Worksheet } from '@/model/types';
import { packName } from '@/pastpapers/pack';
import type { PastPaperItem } from '@/pastpapers/pack';
import { isWholeQuestion, questionRuns } from '@/pastpapers/years';
import { sourceFromQuestion } from '@/questionStudio/source';
import type { SourceQuestion } from '@/questionStudio/types';
import type { LqExample } from '@/lqDraft/types';
import { MyQuestionsPane, type MineChoice, type MineLongReference } from './MyQuestionsPane';
import { longReferenceOf, type RefKind } from './longReference';
import { ThisPaperPane } from './ThisPaperPane';
import { REFERENCE_PICKER_MESSAGES } from './picker.messages';
import { answerLetter } from './ReferenceSheet';
import { pickerScope } from './pickerScope';
import { keyPointOfTags } from './studioView';

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

/** The studio's source of a bank item, exactly as the Past paper screen's "Write like this" builds it. */
export function referenceOf(item: PastPaperItem, label: string): { source: SourceQuestion; keyPoint?: string } | undefined {
  const mcq = item.question.type === 'mcq' ? item.question : undefined;
  if (!mcq) return undefined;
  return {
    source: sourceFromQuestion(mcq, { id: item.source.tag || mcq.id, label, passage: item.stimulus?.blocks }),
    keyPoint: keyPointOfTags(mcq.tags),
  };
}

/** The entries a card can show: multiple-choice questions only; with `onlyDiagram`, those with a figure. */
export function keepEntries(entries: readonly BrowseEntry[], built: ReadonlyMap<string, { source: SourceQuestion }>, onlyDiagram: boolean): BrowseEntry[] {
  return entries.filter((entry) => {
    if (entry.item) {
      const made = built.get(entry.key);
      return made !== undefined && (!onlyDiagram || made.source.hasFigure);
    }
    return !onlyDiagram || (entry.row?.pictures ?? 0) > 0;
  });
}

/** Where the picker's questions come from: the Past paper bank, the teacher's own (k-0529), or the open paper (k-0827). */
export type PickerSource = 'past' | 'mine' | 'paper';
/** The side and kind last used, for the next time the picker opens (this session). */
const lastSource: { side: PickerSource; kind: RefKind } = { side: 'past', kind: 'mc' };
const rememberSource = (side: PickerSource) => {
  lastSource.side = side;
};
const rememberKind = (kind: RefKind) => {
  lastSource.kind = kind;
};

/** The open paper as the "This paper" side lists it: its questions, less the ones being changed (k-0827). */
export interface ThisPaper {
  worksheet: Worksheet;
  /** Questions being changed in the chat: listed, never picked. */
  exclude?: ReadonlySet<string>;
}

/**
 * A modal over the Question studio: a question to use as the reference the AI writes like.
 * Two sides: any Past paper bank question, drawn as it prints (k-0516; reuses the Past paper
 * screen's browse state, topic and year pickers, search and bank-state notes), one of the
 * teacher's own questions from their papers and 題庫 (k-0529, `MyQuestionsPane`), or one of
 * the open paper's (k-0827, `ThisPaperPane`). MC by default; a caller that takes long
 * questions (`onPickLong`) gets an MC | LQ switch (k-0827, u-nv71). Opened from a paper (`paper`), both rails list that
 * paper's topic scope first (k-0768, `pickerScope.ts`).
 */
/** The open paper the picker writes for: its topic scope and questions (for Not yet). */
export type PickerPaper = Pick<Worksheet, 'topicScope' | 'questions'>;

/**
 * Picking many (k-0983, the Twin set): a click adds a question to the set or takes it out, the
 * dialog stays open, and By paper (By year) can add every question shown at once. MC only.
 */
export interface MultiPick {
  /** Whether the question with this source id is in the set. */
  has: (id: string) => boolean;
  /** Adds the question, or takes it out when it is in the set already. */
  toggle: (source: SourceQuestion, keyPoint?: string, item?: PastPaperItem) => void;
  /** How many the set holds. */
  count: number;
}

interface PickerProps {
  onClose: () => void;
  onPick: (source: SourceQuestion, keyPoint?: string, item?: PastPaperItem) => void;
  /** A long question picked (k-0827, u-nv71). Given = the MC | LQ switch shows. */
  onPickLong?: (example: LqExample, keyPoint?: string) => void;
  /**
   * The caller can plan a new DRQ (k-1083), the one writer that follows a whole DRQ: By year
   * then offers it whole. The LQ writer can't (it writes no Sources, and a DRQ has more parts
   * and marks than it may), so without this only the DRQ's parts are cards, and the list says so.
   */
  takesDrq?: boolean;
  language: LanguageMode;
  /** The paper open in the editor; absent in the studio screen, which has none. */
  paper?: PickerPaper;
  /** Given = a "This paper" side lists the open paper's own questions (k-0827). */
  thisPaper?: ThisPaper;
  /** The kind it opens on (the chat's ⚙, k-0827); absent = the one last used. */
  kind?: RefKind;
  /** Given = pick many into a set (the Twin set, k-0983) instead of one reference. */
  multi?: MultiPick;
}

export function ReferencePicker({ open, ...props }: PickerProps & { open: boolean }) {
  if (!open) return null;
  return <PickerDialog {...props} />;
}

function PickerDialog({ onClose, onPick, onPickLong, takesDrq = false, language, paper, thisPaper, kind: opensOn, multi }: PickerProps) {
  useModalLayer();
  const m = useMessages(REFERENCE_PICKER_MESSAGES);
  const browse = usePastPaperBrowse({ reference: true });
  const { topics, topic, filters, setFilters, entries, sitting } = browse;
  const byYear = browse.view === 'year';
  const searchingAll = byYear ? browse.searchingAll : browse.acrossBank;
  const [onlyDiagram, setOnlyDiagram] = useState(false);
  const [selected, setSelected] = useState<string | undefined>();
  const panel = useRef<HTMLDivElement>(null);
  // The bank switched off here: open on the teacher's own questions.
  const pastOff = !browse.base || browse.bank.status === 'off' || browse.bank.status === 'disabled';
  const sides: PickerSource[] = thisPaper ? ['past', 'mine', 'paper'] : ['past', 'mine'];
  const [side, setSideState] = useState<PickerSource>(() => {
    const wanted = lastSource.side === 'paper' && !thisPaper ? 'past' : lastSource.side;
    return pastOff && wanted === 'past' ? 'mine' : wanted;
  });
  const setSide = (next: PickerSource) => {
    rememberSource(next);
    setSideState(next);
  };
  // MC or LQ (k-0827): the switch shows only to a caller that takes a long question.
  const [kind, setKindState] = useState<RefKind>(() => (onPickLong ? (opensOn ?? lastSource.kind) : 'mc'));
  const setKind = (next: RefKind) => {
    rememberKind(next);
    setKindState(next);
    setSelected(undefined);
  };
  const long = kind === 'lq';
  const [mineWords, setMineWords] = useState('');
  const [mineChoice, setMineChoice] = useState<MineChoice | undefined>();
  const mine = side === 'mine';
  const onPaper = side === 'paper' && thisPaper !== undefined;
  const own = mine || onPaper;
  // Long questions By topic or By year (u-lqct), only when the bank's list has them.
  const lqListed = browse.lqListed ?? false;
  const bankKind = browse.kind ?? 'mc';
  const { setKind: setBankKind } = browse;
  useEffect(() => {
    if (side !== 'past') return;
    if (setBankKind && (lqListed || !long) && bankKind !== kind) setBankKind(kind);
  }, [side, long, kind, lqListed, bankKind, setBankKind]);
  const lqMissing = side === 'past' && long && !lqListed;
  // The rail has the sunken ground a chosen option gets elsewhere, so here the chosen one is raised, as MC | LQ is.
  const viewSwitch = <ViewSwitch value={browse.view} onChange={browse.setView} className="shrink-0 px-4 pt-3 [&_[aria-checked=true]]:bg-surface [&_[aria-checked=true]]:shadow-sm" />;

  // Focus moves in on open and returns to what had it on close; Tab stays inside; Esc closes.
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    panel.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isImeKeydown(event)) {
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !panel.current) return;
      const nodes = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null || n === document.activeElement);
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const at = document.activeElement;
      if (!panel.current.contains(at) || (event.shiftKey && (at === first || at === panel.current))) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (!event.shiftKey && at === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      before?.focus?.();
    };
  }, [onClose]);

  const labelOf = useCallback((item: PastPaperItem) => packName(item.provenance, language), [language]);
  const built = useMemo(() => {
    const map = new Map<string, { source: SourceQuestion; keyPoint?: string; item: PastPaperItem }>();
    if (bankKind !== 'mc') return map;
    for (const entry of entries) {
      if (!entry.item) continue;
      const made = referenceOf(entry.item, labelOf(entry.item));
      if (made) map.set(entry.key, { ...made, item: entry.item });
    }
    return map;
  }, [entries, labelOf, bankKind]);
  const builtLong = useMemo(() => {
    const map = new Map<string, { example: LqExample; keyPoint?: string; item: PastPaperItem }>();
    if (bankKind !== 'lq' || !long) return map;
    for (const entry of entries) {
      if (!entry.item || (!takesDrq && isWholeQuestion(entry))) continue;
      const made = longReferenceOf(entry.item, labelOf(entry.item));
      if (made) map.set(entry.key, { ...made, item: entry.item });
    }
    return map;
  }, [entries, labelOf, bankKind, long, takesDrq]);

  const shown = useMemo(
    () => (lqMissing ? [] : long ? entries.filter((entry) => !entry.item || isWholeQuestion(entry) || builtLong.has(entry.key)) : keepEntries(entries, built, onlyDiagram)),
    [entries, built, builtLong, onlyDiagram, long, lqMissing],
  );
  // Long questions by year: a question's cards together, so the count is of questions (as the year's is).
  const grouped = long && byYear;
  const runs = useMemo(() => (grouped ? questionRuns(shown) : shown.map((entry) => [entry])), [grouped, shown]);
  // Not yet counts the tab's kind only: an LQ never marks an MC topic as reached (k-0849).
  const scoped = useMemo(() => pickerScope(paper, topics, kind), [paper, topics, kind]);

  const chosen = selected !== undefined ? built.get(selected) : undefined;
  const chosenLong = selected !== undefined ? builtLong.get(selected) : undefined;
  const chosenLabel = own ? mineChoice?.label : long ? chosenLong?.example.label : chosen?.source.label;
  const topicName = (id: string) => {
    const entry = topics.find((t) => t.id === id);
    return entry ? packName(entry.title, language) : id;
  };
  const pickMine = useCallback(
    (ref: { source: SourceQuestion; keyPoint?: string; item: PastPaperItem }) => {
      // Picking many: the teacher's own question joins the set and the dialog stays open.
      if (multi) {
        if (!multi.has(ref.source.id)) multi.toggle(ref.source, ref.keyPoint, ref.item);
        return;
      }
      onPick(ref.source, ref.keyPoint, ref.item);
      onClose();
    },
    [onPick, onClose, multi],
  );
  const pickMineLong = useCallback(
    (ref: MineLongReference) => {
      onPickLong?.(ref.example, ref.keyPoint);
      onClose();
    },
    [onPickLong, onClose],
  );
  /** Every MC question shown that is not in the set yet (picking many). */
  const addable = multi && !long && !own ? shown.flatMap((entry) => {
    const made = built.get(entry.key);
    return made && !multi.has(made.source.id) ? [made] : [];
  }) : [];
  const use = (key: string | undefined) => {
    if (key === undefined) return;
    if (long) {
      const made = builtLong.get(key);
      if (!made) return;
      onPickLong?.(made.example, made.keyPoint);
      onClose();
      return;
    }
    const made = built.get(key);
    if (!made) return;
    onPick(made.source, made.keyPoint, made.item);
    onClose();
  };

  const button = 'cursor-pointer rounded-lg border border-line bg-surface px-3.5 py-1.5 text-[13px] text-ink hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';

  /** One question to pick (or, by the index, its words until its topic is read). */
  const cardOf = (entry: BrowseEntry) => {
    const item = entry.item;
    if (!item) return <PastPaperIndexCard key={entry.key} entry={entry} topicName={isWholeQuestion(entry) ? undefined : topicName(entry.topicId)} language={language} />;
    const doc = browse.docOf.get(item.topicId);
    const made = long ? builtLong.get(entry.key) : built.get(entry.key);
    if (!doc || !made) return null;
    const figure = 'source' in made && made.source.hasFigure;
    // The bank's key, top right (k-0929, u-ggpx); an MC with none, and every LQ, shows nothing.
    const answer = 'source' in made ? answerLetter(made.source) : undefined;
    const key = entry.key;
    const on = multi && 'source' in made ? multi.has(made.source.id) : selected === key;
    const label = labelOf(item);
    return (
      <button
        key={key}
        type="button"
        aria-pressed={on}
        aria-label={answer ? m.cardLabelAnswer(label, answer) : m.cardLabel(label)}
        data-reference-card={entry.tag}
        data-figure={figure ? '' : undefined}
        onClick={() => (multi && 'source' in made ? multi.toggle(made.source, made.keyPoint, made.item) : setSelected(key))}
        onDoubleClick={multi ? undefined : () => use(key)}
        className={`flex min-w-0 cursor-pointer flex-col rounded-xl border bg-surface p-3 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
          on ? 'border-accent ring-2 ring-accent/25' : 'border-line hover:border-line-strong'
        }`}
      >
        <span className="mb-2 flex items-center gap-2 px-1">
          <span className="truncate text-[12.5px] font-medium text-ink">{label}</span>
          <span className="flex-1" />
          {'example' in made && <span className="shrink-0 text-[11px] tabular-nums text-ink-subtle">{m.marksTotal(made.example.marks)}</span>}
          {figure && (
            <span title={m.diagramTitle} className="shrink-0 rounded-full border border-line bg-surface-sunken px-2 py-0.5 text-[11px] text-ink-muted" data-reference-figure>
              {m.diagram}
            </span>
          )}
          {answer && (
            <span className="shrink-0 rounded-md bg-surface-sunken px-2 py-0.5 text-[11.5px] font-medium text-ink" data-reference-answer>
              {m.answer(answer)}
            </span>
          )}
        </span>
        {isWholeQuestion(entry) && (
          <span className="mb-2 block px-1 text-[12px] leading-snug text-ink-muted" data-picker-whole-drq>
            {m.wholeDrq}
          </span>
        )}
        <span className="pointer-events-none block">
          <PastPaperSheet item={item} doc={doc} language={language} compact scheme={long} />
        </span>
      </button>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" data-print-hide data-reference-picker>
      <div className="absolute inset-0 animate-scrim-in bg-scrim backdrop-blur-[2px]" onClick={onClose} aria-hidden />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={multi ? m.titleMany : m.title}
        tabIndex={-1}
        className="zone-light relative flex h-[min(760px,calc(100vh-60px))] w-[min(1120px,calc(100vw-60px))] animate-dialog-in flex-col overflow-hidden rounded-2xl border border-line bg-surface text-ink shadow-2xl outline-none max-sm:h-[calc(100dvh-16px)] max-sm:w-[calc(100vw-16px)]"
      >
        {/* A phone (k-0771): title and close on one line, then the switch, then the search, each full width.
            Below 1024 px (iPad portrait, Split View, k-0833) the switches no longer leave the search its
            200 px beside them: title, switches and close on one line, the search on its own below. */}
        <header className="flex shrink-0 items-center gap-4 border-b border-line px-5 py-3.5 max-lg:flex-wrap max-lg:gap-x-3 max-lg:gap-y-2.5 max-sm:gap-2 max-sm:px-3 max-sm:py-2">
          <h2 className="min-w-0 shrink truncate font-display text-[19px] font-normal leading-snug text-ink max-lg:flex-1 max-lg:basis-0 max-sm:order-1 max-sm:pl-1">{multi ? m.titleMany : m.title}</h2>
          {/* A phone: the type switch and the sources share their own full-width row (k-0827). */}
          <div className="flex shrink-0 items-center gap-2 max-sm:order-3 max-sm:w-full">
          {onPickLong && (
            <div role="radiogroup" aria-label={m.kinds} className="flex shrink-0 rounded-lg bg-surface-sunken p-0.5" data-picker-kinds>
              {(['mc', 'lq'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={kind === k}
                  onClick={() => setKind(k)}
                  data-picker-kind={k}
                  className={`cursor-pointer rounded-md px-3 py-1 text-[12.5px] max-sm:min-h-11 max-sm:min-w-11 max-sm:text-[14px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    kind === k ? 'bg-surface font-medium text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {k === 'mc' ? m.kindMc : m.kindLq}
                </button>
              ))}
            </div>
          )}
          <div role="radiogroup" aria-label={m.sources} className="flex shrink-0 rounded-lg bg-surface-sunken p-0.5 max-sm:min-w-0 max-sm:flex-1" data-picker-sources>
            {sides.map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={side === s}
                onClick={() => setSide(s)}
                data-picker-source={s}
                className={`cursor-pointer whitespace-nowrap rounded-md px-3 py-1 text-[12.5px] max-sm:min-h-11 max-sm:flex-1 max-sm:px-1.5 max-sm:text-[14px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  side === s ? 'bg-surface font-medium text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {s === 'past' ? m.sourcePast : s === 'mine' ? m.sourceMine : m.sourcePaper}
              </button>
            ))}
          </div>
          </div>
          <span className="flex-1 max-lg:hidden" />
          {mine && (
            <label className="relative w-[min(340px,30vw)] min-w-[200px] max-lg:order-last max-lg:w-full max-lg:min-w-0 max-sm:order-4">
              <span className="sr-only">{m.mineSearch}</span>
              <input
                type="search"
                value={mineWords}
                placeholder={m.mineSearchPlaceholder}
                onChange={(event) => setMineWords(event.target.value)}
                data-my-search
                className="h-8 w-full rounded-lg border border-transparent bg-surface-sunken pl-8 pr-2.5 text-[12.5px] text-ink outline-none transition-colors placeholder:text-ink-subtle focus:border-accent focus:bg-surface focus:ring-2 focus:ring-accent/25 max-sm:h-11 max-sm:text-[16px]"
              />
              <SearchGlyph />
            </label>
          )}
          {side === 'past' && browse.bank.status === 'ready' && !lqMissing && (
            <label className="relative w-[min(340px,30vw)] min-w-[200px] max-lg:order-last max-lg:w-full max-lg:min-w-0 max-sm:order-4">
              <span className="sr-only">{m.search}</span>
              <input
                type="search"
                value={filters.words}
                placeholder={m.searchPlaceholder}
                onChange={(event) => setFilters({ ...filters, words: event.target.value, everywhere: event.target.value.trim() !== '' })}
                className="h-8 w-full rounded-lg border border-transparent bg-surface-sunken pl-8 pr-2.5 text-[12.5px] text-ink outline-none transition-colors placeholder:text-ink-subtle focus:border-accent focus:bg-surface focus:ring-2 focus:ring-accent/25 max-sm:h-11 max-sm:text-[16px]"
              />
              <SearchGlyph />
            </label>
          )}
          <button
            type="button"
            aria-label={m.close}
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-muted hover:bg-surface-sunken hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent max-sm:order-2 max-sm:h-11 max-sm:w-11"
          >
            <CloseIcon size={16} />
          </button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col">
          {onPaper ? (
            <ThisPaperPane
              key={kind}
              worksheet={thisPaper.worksheet}
              exclude={thisPaper.exclude}
              kind={kind}
              language={language}
              onChoice={setMineChoice}
              onPick={pickMine}
              onPickLong={onPickLong ? pickMineLong : undefined}
            />
          ) : mine ? (
            <MyQuestionsPane key={kind} words={mineWords} language={language} paper={paper} onChoice={setMineChoice} onPick={pickMine} onPickLong={onPickLong ? pickMineLong : undefined} kind={kind} />
          ) : lqMissing ? (
            <p className="p-5 text-[13px] leading-relaxed text-ink-muted" data-picker-no-lq>
              {m.lqNotListed}
            </p>
          ) : (
          <BankStateNote browse={browse}>
            <div className="flex min-h-0 flex-1 max-sm:flex-col">
              {/* A row, so the rail (a column that sizes to its list) is stretched to the dialog's
                  height and its list scrolls inside it (u-na4k: in a column it grew past the
                  footer and the topics below could not be reached). A phone has no room beside
                  it (k-0771: the rail took the whole row and no card could be seen), so there it
                  sits above the cards, capped so its open list scrolls and the cards keep room. */}
              <div className="flex min-h-0 shrink-0 border-r border-line bg-surface-sunken [&>nav]:min-h-0 max-sm:max-h-[75%] max-sm:border-r-0" aria-label={m.rail} data-reference-rail>
                {byYear ? (
                  <PastPaperYearPicker
                    groups={browse.yearGroups}
                    current={sitting}
                    paper={browse.yearPaper}
                    active={!searchingAll}
                    language={language}
                    top={viewSwitch}
                    onPick={(key) => {
                      browse.setSitting(key);
                      if (filters.everywhere || filters.paper !== undefined) setFilters({ ...filters, everywhere: false, paper: undefined });
                    }}
                    onPickPaper={(key, paper) => {
                      browse.setSitting(key);
                      setFilters({ ...filters, everywhere: false, paper });
                    }}
                  />
                ) : (
                  <PastPaperTopicPicker
                    topics={topics}
                    current={topic}
                    active={!searchingAll}
                    language={language}
                    scoped={scoped}
                    top={viewSwitch}
                    onPick={(id) => {
                      browse.setTopic(id);
                      if (filters.everywhere || filters.paper !== undefined) setFilters({ ...filters, everywhere: false, paper: undefined });
                    }}
                  />
                )}
              </div>
              <div className="scroll-slim min-h-0 min-w-0 flex-1 overflow-y-auto bg-desk p-4 max-sm:p-3">
                <p className="mb-3 text-[12px] tabular-nums text-ink-subtle" role="status">
                  {m.shown(runs.length)}
                </p>
                {shown.length === 0 && browse.poolSize > 0 && <p className="text-[13px] text-ink-muted">{long ? m.emptyLong : m.empty}</p>}
                <div className={`grid grid-cols-1 gap-3.5 ${long ? '' : 'min-[1000px]:grid-cols-2'}`}>
                  {runs.map((run) => {
                    // A whole DRQ this caller's writer can't follow is no card: its parts are, and the group says why.
                    const cards = run.filter((entry) => takesDrq || !isWholeQuestion(entry));
                    const drq = cards.length < run.length;
                    return run.length > 1 || drq ? (
                      <PastPaperQuestionGroup
                        key={`q:${run[0].tag}`}
                        run={cards.length > 0 ? cards : run}
                        language={language}
                        note={drq ? (cards.length > 0 ? m.drqPartsOnly : m.drqNoParts) : isWholeQuestion(run[0]) ? m.drqAndParts : undefined}
                      >
                        {cards.map(cardOf)}
                      </PastPaperQuestionGroup>
                    ) : (
                      cardOf(run[0])
                    );
                  })}
                </div>
              </div>
            </div>
          </BankStateNote>
          )}
        </div>

        <footer className="flex shrink-0 items-center gap-4 border-t border-line bg-surface-sunken px-5 py-3 max-sm:flex-wrap max-sm:gap-x-3 max-sm:gap-y-1 max-sm:px-3 max-sm:py-2">
          {side === 'past' && !long && (
            <label className="flex cursor-pointer items-center gap-1.5 text-[12.5px] text-ink-muted max-sm:min-h-11 max-sm:w-full max-sm:text-[13.5px]">
              <input type="checkbox" checked={onlyDiagram} onChange={(e) => setOnlyDiagram(e.target.checked)} className="h-4 w-4 accent-[var(--color-accent)]" />
              {m.onlyDiagram}
            </label>
          )}
          {multi ? (
            <>
              <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink-muted" role="status" data-picker-in-set={multi.count}>
                {multi.count > 0 ? m.inSet(multi.count) : m.clickToAdd}
              </span>
              {own ? (
                <button type="button" className={button} disabled={!chosenLabel} onClick={() => mineChoice?.use()} data-picker-add-one>
                  {m.addThis}
                </button>
              ) : (
                addable.length > 0 && (
                  <button type="button" className={button} onClick={() => addable.forEach((a) => multi.toggle(a.source, a.keyPoint, a.item))} data-picker-add-all>
                    {m.addAllShown(addable.length)}
                  </button>
                )
              )}
              <button
                type="button"
                onClick={onClose}
                className="cursor-pointer rounded-lg bg-cta px-3.5 py-1.5 text-[13px] font-medium text-on-cta hover:bg-cta-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                data-picker-done
              >
                {m.done}
              </button>
            </>
          ) : (
            <>
              <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink-muted max-sm:basis-full max-sm:pb-1" role="status">
                {chosenLabel ? m.selected(chosenLabel) : m.noneSelected}
              </span>
              <button type="button" className={`${button} max-sm:min-h-11 max-sm:flex-1`} onClick={onClose}>
                {m.cancel}
              </button>
              <button
                type="button"
                disabled={!chosenLabel}
                onClick={() => (own ? mineChoice?.use() : use(selected))}
                className="cursor-pointer rounded-lg bg-cta px-3.5 py-1.5 text-[13px] font-medium text-on-cta hover:bg-cta-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-50 max-sm:min-h-11 max-sm:flex-1"
              >
                {m.use}
              </button>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}

