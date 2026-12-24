'use client';

import { useId, useMemo, useRef, useState } from 'react';
import { formatCredits } from '@/components/settings/sections/aiSection/MentorAccountCard';
import { PastPaperSheet } from '@/components/pastpapers/PastPaperSheet';
import { useMessages, useUiLanguage } from '@/i18n/language';
import { drqEditJob, drqPlanJob, drqQuestion, drqWriteJob, type DrqDraft } from '@/drqDraft';
import { partLabels } from '@/drqDraft/validate';
import { aiLongAnswerSpace } from '@/generate/recipe';
import type { Glossary } from '@/glossary/types';
import { useGlossary } from '@/glossary/useGlossary';
import { questionMarks } from '@/model/marks';
import { contentWidth, pageSetupOf } from '@/model/page';
import type { Side } from '@/model/textSlots';
import { drqPartsOf, partKeysIn, type DrqPart } from '@/model/drqParts';
import type { LanguageMode, Question, Worksheet } from '@/model/types';
import type { PastPaperItem } from '@/pastpapers/pack';
import { useNotesOn } from '@/settings/grounding';
import { worksheetTitle } from '@/storage';
import { notify } from '@/store/notices';
import { lettersOfKeys, PartsToTake, useLetters } from '@/components/drq/PartsToTake';
import { DRQ_PARTS_MESSAGES } from '@/components/drq/parts.messages';
import { drqAsQuestion, keepDrq } from '../drq/keepDrq';
import { drqShown, type DrqChatDraft, type DrqVersion } from '../chat/chatTypes';
import { useCreditsAbout } from '../chat/ComposerFrame';
import { drqAcceptable } from '../chat/drqChat';
import { DRQ_CHAT_MESSAGES } from '../chat/drq.messages';
import { Chip } from '../parts';
import { DrqNotes, kindWords, mainButton, originWords, say, smallButton, type DrqWords, useReadingSide } from './drqParts';
import { DrqPlanEditor, planWritable } from './DrqPlanEditor';
import { changeable, drqPlace, putIn, waitsForPaper } from './drqPaper';
import type { TopicChatStore } from '../topics/topicChat';
import { acceptDrafts, acceptDrqParts, putDrqIn, usePaperChat } from './paperChat';

export interface DrqCardProps {
  drq: DrqChatDraft;
  /** "would be Q5", or the question it became. */
  number?: string;
  worksheet: Worksheet;
  language: LanguageMode;
  busy: boolean;
  readOnly: boolean;
  onJump: (id: string) => void;
  /** Change…: the composer is about this DRQ now. */
  onChange: (id: string) => void;
  /** Written in the DRQ tab, with no paper (k-1078 step 4). */
  desk?: DrqDesk;
}

export interface DrqDesk {
  store: TopicChatStore;
  /** Papers it can be added to; '' = a new worksheet. */
  papers: ReadonlyArray<{ id: string; title: string }>;
  /** Whole, or only these parts (their keys). */
  addTo: (paper: string, parts?: readonly string[]) => void;
  /** It is in 題庫: show it there. */
  show?: () => void;
}

const newsChars = (d: DrqChatDraft) => (d.news ?? []).reduce((n, a) => n + a.text.length, 0);

/** "about 84" on Mentor credits; nothing on an own key. */
function useCost(job: Parameters<typeof useCreditsAbout>[0]): string | undefined {
  const lang = useUiLanguage();
  const credits = useCreditsAbout(job);
  return credits === null ? undefined : formatCredits(credits, lang);
}

/** A DRQ of the ✦ Write chat (k-1029): its plan while nothing is written, then the DRQ. */
export function DrqCard(props: DrqCardProps) {
  const shown = drqShown(props.drq);
  return shown ? <DrqDraftCard {...props} shown={shown} /> : <DrqPlanCard {...props} />;
}

/** The plan alone: every line editable, what the writing costs, and nothing written until Write is pressed. */
function DrqPlanCard({ drq, language, busy, desk }: DrqCardProps) {
  const m = useMessages(DRQ_CHAT_MESSAGES);
  const store = (desk?.store ?? usePaperChat).getState();
  const chars = newsChars(drq);
  const notes = useNotesOn();
  const writeCost = useCost(drqWriteJob(drq.sides.length, 2, chars, notes));
  const again = useCost(drqPlanJob(drq.sides.length, 2, chars, notes));
  const gone = drq.state === 'rejected';
  const side = useReadingSide(drq.sides);
  return (
    <article className="mt-2 shrink-0 overflow-hidden rounded-xl border border-line bg-surface" data-drq-plan={drq.no} data-state={drq.state} data-print-hide>
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-3 py-2 text-[12px]">
        <span className="font-semibold text-ink">{m.planHead(drq.no)}</span>
        <span className="flex-1" />
        {gone && <Chip tone="idle">{m.discarded}</Chip>}
        <span className="w-full text-[13px] font-medium text-ink" data-drq-theme>
          {say(drq.plan.theme, side)}
        </span>
        {!gone && <span className="w-full text-ink-muted">{m.planNote}</span>}
      </header>
      {!gone && <NewsFacts drq={drq} m={m} />}
      {!gone && <DrqPlanEditor plan={drq.plan} sides={drq.sides} language={language} marks={drq.marks} news={chars > 0} disabled={busy} onChange={(plan) => store.setDrqPlan(drq.id, plan)} />}
      <div className="flex flex-wrap items-center gap-1.5 border-t border-line px-3 py-2">
        {gone ? (
          <button type="button" className={smallButton} onClick={() => store.setDraftState(drq.id, 'open')} data-drq-bring-back>
            {m.bringBack}
          </button>
        ) : (
          <>
            <button type="button" className={mainButton} disabled={busy || !planWritable(drq.plan, drq.sides, chars > 0)} onClick={() => void store.writeDrq(drq.id)} data-drq-write>
              {writeCost === undefined ? m.write : m.writeCost(writeCost)}
            </button>
            <button type="button" className={smallButton} disabled={busy} title={m.planAgainTitle} onClick={() => void store.planDrqAgain(drq.id)} data-drq-plan-again>
              {again === undefined ? m.planAgain : `${m.planAgain} · ~${again}`}
            </button>
            <button type="button" className={smallButton} disabled={busy} onClick={() => store.setDraftState(drq.id, 'rejected')} data-drq-discard>
              {m.discard}
            </button>
          </>
        )}
      </div>
    </article>
  );
}

/** A place `putIn` names ("Source B", "(c)", "intro"), in the interface's language. */
const placeName = (where: string, m: DrqWords): string => (where === 'intro' ? m.placeIntro : where.startsWith('Source ') ? m.source(where.slice(7)) : where);

/** Changes a teacher could ask of this DRQ, by its own letters: a part's level, its marks, a Source. */
export function changeExamples(draft: DrqDraft, m: DrqWords): string[] {
  const labels = partLabels({ before: draft.parts.length, after: draft.after.length }).before;
  const last = draft.parts.length - 1;
  const marked = draft.parts.findIndex((p, i) => i !== last && p.subParts.length === 0);
  const source = draft.sources.find((s) => s.kind === 'barChart') ?? draft.sources.find((s) => s.kind === 'lineChart') ?? draft.sources.find((s) => s.kind === 'text');
  return [
    ...(last >= 0 ? [m.egHarder(labels[last])] : []),
    ...(marked >= 0 ? [m.egMarks(labels[marked], draft.parts[marked].marks + 1)] : []),
    ...(source ? [source.kind === 'barChart' ? m.egLine(source.letter) : source.kind === 'lineChart' ? m.egTable(source.letter) : m.egShorter(source.letter)] : []),
  ];
}

const TABS = ['print', 'scheme', 'facts'] as const;
type Tab = (typeof TABS)[number];

/**
 * The DRQ as written: every note above the tabs whichever is open, the question as it will print,
 * its marking scheme, and Sources & facts; Accept (one ⌘Z, AI-made), Reject, Try again, Change,
 * and its plan, edited and written again as a new version.
 */
function DrqDraftCard({ drq, shown, number, worksheet, language, busy, readOnly, onJump, onChange, desk }: DrqCardProps & { shown: DrqVersion }) {
  const m = useMessages(DRQ_CHAT_MESSAGES);
  const id = useId();
  const side = useReadingSide(drq.sides);
  const [tab, setTab] = useState<Tab>('print');
  const [planOpen, setPlanOpen] = useState(false);
  const store = (desk?.store ?? usePaperChat).getState();
  const chars = newsChars(drq);
  const notes = useNotesOn();
  const cost = useCost(drqWriteJob(drq.sides.length, 2, chars, notes));
  const item = useMemo((): PastPaperItem => {
    const question = drqQuestion(shown.draft, { answerSpace: false, contentWidthTwips: contentWidth(pageSetupOf(worksheet)) });
    return { topicId: '', docId: worksheet.id, question, source: { exam: 'other', tag: '' }, provenance: { en: '', zh: '' }, excerpt: { en: '', zh: '' }, searchText: '', marks: questionMarks(question) };
  }, [shown.draft, worksheet]);
  const live = drqAcceptable(drq);
  const changeCost = useCost(drqEditJob(drq.sides.length, chars, notes));
  // On the paper (k-1058): its question, and whether the version shown is the one in it.
  const place = useMemo(() => drqPlace(drq, worksheet), [drq, worksheet]);
  const onPaper = place && changeable(drq, place);
  const waits = place !== undefined && waitsForPaper(drq, place);
  const lost = useMemo(() => (place && waitsForPaper(drq, place) ? putIn(drq, place, { answerSpace: false, contentWidthTwips: contentWidth(pageSetupOf(worksheet)) })?.lost : undefined), [drq, place, worksheet]);
  const canChange = live || onPaper === true;
  const examples = changeExamples(shown.draft, m);
  const eg = examples.length > 1 ? m.egLast(examples.slice(0, -1).join(m.listSep), examples[examples.length - 1]) : (examples[0] ?? '');
  const back = drq.state === 'added' ? (waits ? place.at : undefined) : shown.from;
  const words: Record<Tab, string> = { print: m.tabPrint, scheme: m.tabScheme, facts: m.tabFacts };
  const accept = () => {
    const result = acceptDrafts([drq.id]);
    if (!result.ok) notify({ id: 'drq-not-added', tone: 'info', body: result.reason === 'readOnly' ? m.readOnly : m.notAdded });
  };
  // Whole, or by its parts (u-055m): the ones ticked, less any the paper has by now.
  const w = useMessages(DRQ_PARTS_MESSAGES);
  const list = useLetters();
  const question = useMemo(() => drqAsQuestion(drq, { answerSpace: false, contentWidthTwips: contentWidth(pageSetupOf(worksheet)) }), [drq, worksheet]);
  const parts = question ? drqPartsOf(question) : [];
  const held = useMemo(() => [...partKeysIn(worksheet.questions)], [worksheet.questions]);
  const [ticked, setTicked] = useState<readonly string[]>([]);
  const taken = ticked.filter((key) => !held.includes(key));
  const acceptParts = () => {
    setTicked([]);
    // Every part is the whole DRQ: the draft becomes that question.
    if (taken.length === parts.length) return accept();
    const result = acceptDrqParts(drq.id, taken);
    if (!result.ok) notify({ id: 'drq-not-added', tone: 'info', body: result.reason === 'readOnly' ? m.readOnly : m.notAdded });
  };
  const [keeping, setKeeping] = useState(false);
  /** The last keep's Undo: pressing Keep again (or a double-click) says "already there" and must not lose it. */
  const undoKeep = useRef<() => Promise<boolean>>(undefined);
  const keep = async () => {
    setKeeping(true);
    const say = (tone: 'success' | 'info' | 'error', body: string, undo?: () => Promise<boolean>) =>
      notify({
        id: `drq-kept-${drq.id}`,
        tone,
        body,
        ...(undo ? { actions: [{ label: m.keepUndo, run: () => void undo().then((undone) => !undone && say('info', m.keepNotUndone), () => say('error', m.keepFailed)) }] } : {}),
      });
    try {
      const done = await keepDrq(drq, { answerSpace: aiLongAnswerSpace(worksheet), contentWidthTwips: contentWidth(pageSetupOf(worksheet)) });
      if (!done) return;
      const bank = worksheetTitle(done.bank);
      const words = { added: m.kept(item.marks ?? 0, bank), replaced: m.keptAgain(bank), beside: m.keptBeside(bank), same: m.keptSame(bank) };
      if (done.undo) undoKeep.current = done.undo;
      say(done.kind === 'same' ? 'info' : 'success', words[done.kind], undoKeep.current);
    } catch {
      say('error', m.keepFailed);
    } finally {
      setKeeping(false);
    }
  };
  const versions = drq.versions.length;
  const step = (by: number, label: string, glyph: string) => (
    <button type="button" aria-label={label} title={label} disabled={busy || !drq.versions[drq.at + by]} onClick={() => store.showDrqVersion(drq.id, drq.at + by)} className="h-6 w-6 cursor-pointer rounded text-ink-muted hover:bg-surface-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-40" data-drq-version-step={by}>
      {glyph}
    </button>
  );
  const labels = [...drq.examples, ...(drq.own ?? [])];
  const change = (
    <button type="button" className={smallButton} disabled={busy} title={m.changeTitle} onClick={() => onChange(drq.id)} data-drq-change>
      {m.changeIt}
    </button>
  );
  const undo = back !== undefined && drq.versions[back] && (
    <button type="button" className={smallButton} disabled={busy} title={m.undoChangeTitle} onClick={() => store.showDrqVersion(drq.id, back)} data-drq-undo-change>
      {m.undoChange}
    </button>
  );
  return (
    <article className="mt-2 shrink-0 overflow-hidden rounded-xl border border-line bg-surface" data-drq-draft={drq.no} data-state={drq.state} data-print-hide>
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-3 py-2 text-[12px]">
        <span className="font-semibold text-ink">{m.cardHead(drq.no)}</span>
        {number && (
          <span className="text-accent-ink" data-drq-number>
            {drq.state === 'added' ? m.inPaper(number) : m.wouldBe(number)}
          </span>
        )}
        <span className="tabular-nums text-ink-muted" data-drq-marks={item.marks}>
          {m.marks(item.marks ?? 0)}
        </span>
        <span className="flex-1" />
        {versions > 1 && (
          <span className="inline-flex items-center gap-0.5 text-ink-subtle" data-drq-version={drq.at + 1}>
            {canChange && step(-1, m.older, '‹')}
            {m.versionOf(drq.at + 1, versions)}
            {canChange && step(1, m.newer, '›')}
          </span>
        )}
        {waits ? <Chip tone="look">{m.notInChip}</Chip> : drq.state === 'added' && place ? <Chip tone="ok">✓</Chip> : drq.state === 'rejected' ? <Chip tone="idle">{m.rejected}</Chip> : null}
      </header>
      {shown.notes.length > 0 && drq.state !== 'rejected' && (
        <div className="border-b border-line">
          <DrqNotes notes={shown.notes} head={m.notesHead} />
          {canChange && shown.notes.some((n) => n.code === 'notCompared') && <CompareAgain onCompare={(text, glossary) => store.compareDrq(drq.id, text, glossary)} busy={busy} m={m} />}
        </div>
      )}
      {drq.state !== 'rejected' && (
        <>
          <div
            role="tablist"
            aria-label={m.tabs}
            className="flex gap-1 border-b border-line px-2 py-1"
            onKeyDown={(e) => {
              const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
              if (!by) return;
              e.preventDefault();
              const next = TABS[(TABS.indexOf(tab) + by + TABS.length) % TABS.length];
              setTab(next);
              document.getElementById(`${id}-${next}`)?.focus();
            }}
          >
            {TABS.map((t) => (
              <button
                key={t}
                id={`${id}-${t}`}
                type="button"
                role="tab"
                aria-selected={tab === t}
                aria-controls={`${id}-panel`}
                tabIndex={tab === t ? 0 : -1}
                onClick={() => setTab(t)}
                className={`cursor-pointer rounded-md px-2 py-1 text-[12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${tab === t ? 'bg-accent-soft font-semibold text-accent-ink' : 'text-ink-muted hover:bg-surface-hover hover:text-ink'}`}
                data-drq-tab={t}
              >
                {words[t]}
              </button>
            ))}
          </div>
          <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${tab}`}>
            {tab === 'facts' ? (
              <>
                <NewsFacts drq={drq} m={m} />
                <SourcesAndFacts draft={shown.draft} side={side} m={m} />
              </>
            ) : (
              <div className="bg-white px-2 pt-1" data-drq-sheet={tab}>
                <PastPaperSheet item={item} doc={worksheet} language={language} compact scheme={tab === 'scheme'} eager />
              </div>
            )}
          </div>
        </>
      )}
      <div className="flex flex-col gap-1.5 border-t border-line px-3 py-2 text-[12px] leading-snug text-ink-muted">
        <p data-drq-examples={labels.length}>{labels.length ? m.examples(labels.join(m.listSep)) : m.examplesNone}</p>
        <p className="text-ink-subtle">{m.aiMade}</p>
        {drq.state === 'added' && !place && <p data-drq-left-paper>{m.leftPaper}</p>}
        {place && !onPaper && <p data-drq-by-hand>{m.byHand(number ?? '')}</p>}
        {canChange && (
          <p className="text-ink" data-drq-change-help>
            {changeCost === undefined ? m.changeHelp(eg) : m.changeHelpCost(eg, changeCost)}
          </p>
        )}
        {waits && onPaper && (
          <p className="font-medium text-warn-ink" data-drq-not-in>
            {m.notInYet(number ?? '')}
            {lost && lost.length > 0 && <span data-drq-lost={lost.length}> {m.putInLost(lost.map((w) => placeName(w, m)).join(m.listSep))}</span>}
          </p>
        )}
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
          {drq.state === 'rejected' ? (
            <button type="button" className={smallButton} onClick={() => store.setDraftState(drq.id, 'open')} data-drq-bring-back>
              {m.bringBack}
            </button>
          ) : drq.state === 'added' ? (
            place ? (
              <>
                {waits && onPaper && (
                  <button type="button" className={mainButton} title={m.putInTitle} disabled={readOnly || busy || !lost} onClick={() => !putDrqIn(drq.id) && notify({ id: 'drq-not-in', tone: 'info', body: readOnly ? m.readOnly : m.putInFailed })} data-drq-put-in>
                    ✓ {m.putIn(number ?? '')}
                  </button>
                )}
                {undo}
                {onPaper && change}
                <button type="button" className={smallButton} onClick={() => onJump(drq.id)} data-drq-jump>
                  → {m.show}
                </button>
              </>
            ) : (
              <button type="button" className={smallButton} disabled={busy} onClick={() => store.undelivered([drq.id])} data-drq-bring-back>
                {m.bringBack}
              </button>
            )
          ) : (
            <>
              {!desk && (
                <button type="button" className={mainButton} title={m.acceptTitle} disabled={readOnly || busy} onClick={accept} data-drq-accept>
                  ✓ {parts.length > 0 ? w.acceptWhole : m.accept}
                </button>
              )}
              {worksheet.kind !== 'bank' && (
                <button type="button" className={desk && !desk.show ? mainButton : smallButton} title={m.keepTitle} disabled={busy || keeping} onClick={() => void keep()} data-drq-keep>
                  {m.keep}
                </button>
              )}
              <button type="button" className={smallButton} disabled={busy} onClick={() => store.setDraftState(drq.id, 'rejected')} data-drq-reject>
                ✕ {m.reject}
              </button>
              <button type="button" className={smallButton} disabled={busy} title={m.tryAgainTitle} onClick={() => void store.tryAgainDrq(drq.id)} data-drq-again>
                {cost === undefined ? m.tryAgain : m.tryAgainCost(cost)}
              </button>
              {undo}
              {change}
              <button type="button" className={smallButton} aria-expanded={planOpen} onClick={() => setPlanOpen((v) => !v)} data-drq-edit-plan>
                {planOpen ? m.planHide : m.planEdit}
              </button>
              {!desk && (
                <button type="button" className={smallButton} onClick={() => onJump(drq.id)} data-drq-jump>
                  → {m.show}
                </button>
              )}
            </>
          )}
        </div>
        {!desk && live && !readOnly && (
          <PartsToTake parts={parts} taken={taken} question={question} held={held} onTaken={setTicked} className="mt-1">
            <button type="button" className={`${mainButton} self-start`} title={w.acceptTitle} disabled={busy} onClick={acceptParts} data-drq-accept-parts>
              ✓ {w.accept(list(lettersOfKeys(parts, taken)))}
            </button>
          </PartsToTake>
        )}
      </div>
      {desk && live && <DeskRow desk={desk} busy={busy} m={m} parts={parts} question={question} />}
      {live && planOpen && (
        <div className="border-t border-line">
          <DrqPlanEditor plan={drq.plan} sides={drq.sides} language={language} marks={drq.marks} news={chars > 0} disabled={busy} onChange={(plan) => store.setDrqPlan(drq.id, plan)} />
          <div className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2">
            <button type="button" className={mainButton} disabled={busy || !planWritable(drq.plan, drq.sides, chars > 0)} onClick={() => void store.writeDrq(drq.id)} data-drq-write>
              {cost === undefined ? m.writeAgain : m.writeAgainCost(cost)}
            </button>
            <span className="min-w-0 flex-1 text-[12px] leading-snug text-ink-muted">{m.planEditNote}</span>
          </div>
        </div>
      )}
    </article>
  );
}

/** With no paper: whether 題庫 has it, and into a paper after all. */
function DeskRow({ desk, busy, m, parts, question }: { desk: DrqDesk; busy: boolean; m: DrqWords; parts: readonly DrqPart[]; question?: Question }) {
  const [paper, setPaper] = useState('');
  const w = useMessages(DRQ_PARTS_MESSAGES);
  const list = useLetters();
  const [taken, setTaken] = useState<readonly string[]>([]);
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2 text-[12.5px]" data-drq-desk>
      {desk.show ? (
        <>
          <Chip tone="ok">✓ {m.inBank}</Chip>
          <button type="button" className={smallButton} onClick={desk.show} data-drq-show-bank>
            {m.showInBank}
          </button>
        </>
      ) : (
        <span className="text-ink-muted">{m.notInBank}</span>
      )}
      <span className="flex-1" />
      <select value={paper} aria-label={m.addToPaper} onChange={(e) => setPaper(e.target.value)} className="min-h-8 max-w-[220px] rounded-lg border border-line bg-surface px-2 text-[12.5px] text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent/25" data-drq-paper>
        <option value="">{m.addNew}</option>
        {desk.papers.map((p) => (
          <option key={p.id} value={p.id}>
            {p.title}
          </option>
        ))}
      </select>
      <button type="button" className={smallButton} title={m.addToPaperTitle} disabled={busy} onClick={() => desk.addTo(paper)} data-drq-add-paper>
        {parts.length > 0 ? w.addWhole : m.addToPaper}
      </button>
      {/* On the left: the notice after Keep stands at the bottom right. */}
      <PartsToTake parts={parts} taken={taken} question={question} onTaken={setTaken} className="w-full">
        <button type="button" className={`${smallButton} self-start`} title={w.addTitle} disabled={busy} onClick={() => desk.addTo(paper, taken)} data-drq-add-parts>
          {w.add(list(lettersOfKeys(parts, taken)))}
        </button>
      </PartsToTake>
    </div>
  );
}

/** The facts the teacher confirmed from the news, which are all the AI was told of it (k-1038). */
function NewsFacts({ drq, m }: { drq: DrqChatDraft; m: DrqWords }) {
  if (!drq.news?.length) return null;
  return (
    <details className="border-b border-line px-3 py-2 text-[12px] leading-snug" data-drq-news={drq.news.length}>
      <summary className="cursor-pointer rounded text-ink-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">{m.newsFacts(drq.news.length)}</summary>
      <ul className="mt-1.5 flex flex-col gap-1">
        {drq.news.map((f, i) => (
          <li key={i} className="break-words text-ink">
            {f.text} <span className="text-ink-muted">({[f.outlet, f.date].filter(Boolean).join(', ')})</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The article is never saved, so after a restart its words can't be compared until it is given again: free, and still not saved. */
function CompareAgain({ onCompare, busy, m }: { onCompare: (text: string, glossary: Glossary | null) => void; busy: boolean; m: DrqWords }) {
  const [text, setText] = useState('');
  const glossary = useGlossary();
  return (
    <div className="flex flex-col gap-1.5 border-t border-line px-3 py-2.5 text-[12px] leading-snug" data-drq-compare>
      <p className="text-ink">{m.compareBody}</p>
      <textarea rows={3} value={text} aria-label={m.compareLabel} placeholder={m.compareLabel} onChange={(e) => setText(e.target.value)} className="scroll-slim w-full resize-y rounded-md border border-line bg-surface px-2.5 py-1.5 text-ink outline-none placeholder:text-ink-subtle focus:border-accent focus:ring-2 focus:ring-accent/25" />
      <button type="button" className={`${smallButton} self-start`} disabled={busy || !text.trim()} onClick={() => onCompare(text, glossary)} data-drq-compare-go>
        {m.compareGo}
      </button>
    </div>
  );
}

/**
 * Where every figure comes from (k-0830 D7): each Source with its facts and their origin, the
 * credit it prints, and what each part needs from it; then any fact no Source uses.
 */
function SourcesAndFacts({ draft, side, m }: { draft: DrqDraft; side: Side; m: DrqWords }) {
  const labels = partLabels({ before: draft.parts.length, after: draft.after.length });
  const needs = [...draft.parts.map((p, i) => ({ label: labels.before[i], needs: p.needs })), ...draft.after.map((p, i) => ({ label: labels.after[i], needs: p.needs }))];
  // The essay names its Sources point by point.
  const essaySources = new Set([...draft.essay.sources, ...draft.essay.criteria.flatMap((c) => c.options.flatMap((o) => o.sources))]);
  const facts = new Map(draft.facts.map((f) => [f.id, f]));
  const used = new Set(draft.sources.flatMap((s) => s.facts));
  const fact = (id: string) => {
    const f = facts.get(id);
    return (
      <li key={id} className="flex items-start gap-1.5" data-drq-fact={id}>
        <span className="min-w-0 flex-1 break-words text-ink">
          <span className="text-ink-subtle">{id}</span> {f ? say(f.text, side) : m.factGone}
          {f?.from && <span className="text-ink-muted"> · {m.factFrom(f.from)}</span>}
        </span>
        {f && <Chip tone={f.origin === 'illustrative' || f.origin === 'official' ? 'look' : 'idle'}>{originWords(f.origin, m)}</Chip>}
      </li>
    );
  };
  const loose = draft.facts.filter((f) => !used.has(f.id));
  return (
    <div className="flex flex-col px-3 py-2 text-[12px] leading-snug" data-drq-facts>
      <p className="pb-2 text-ink-muted">{m.factsNote}</p>
      {draft.sources.map((s) => {
        const wants = needs.flatMap((p) => p.needs.filter((n) => n.source === s.letter).map((n) => ({ label: p.label, words: say(n.words, side) })));
        return (
          <section key={s.letter} className="flex flex-col gap-1 border-t border-line py-2" data-drq-source={s.letter}>
            <p className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
              <b className="font-semibold text-ink">{m.source(s.letter)}</b>
              <span className="text-ink-muted">{kindWords(s.kind, m)}</span>
              {s.illustrative && <Chip tone="look">{m.madeUp}</Chip>}
            </p>
            <p className="text-ink">{say(s.caption, side) || m.noCaption}</p>
            {s.kind === 'picture' && <p className="text-warn-ink">{m.picture(s.picture)}</p>}
            {s.facts.length > 0 ? <ul className="flex flex-col gap-1">{s.facts.map(fact)}</ul> : <p className="text-ink-muted">{m.factsMissing}</p>}
            <p className="text-ink-muted">{say(s.credit, side) ? m.credit(say(s.credit, side)) : m.creditNone}</p>
            {wants.length > 0 || essaySources.has(s.letter) ? (
              <ul className="text-ink-muted" aria-label={m.neededBy}>
                {wants.map((w, i) => (
                  <li key={i}>
                    <span className="font-medium text-ink">{w.label}</span> {w.words}
                  </li>
                ))}
                {essaySources.has(s.letter) && (
                  <li>
                    <span className="font-medium text-ink">{labels.essay}</span> {m.essay}
                  </li>
                )}
              </ul>
            ) : (
              <p className="text-warn-ink">{m.neededNone}</p>
            )}
          </section>
        );
      })}
      {draft.facts.length === 0 && <p className="border-t border-line pt-2 text-warn-ink">{m.factsNone}</p>}
      {loose.length > 0 && (
        <section className="flex flex-col gap-1 border-t border-line py-2" data-drq-facts-unused>
          <p className="font-medium text-ink-muted">{m.factsUnused}</p>
          <ul className="flex flex-col gap-1">{loose.map((f) => fact(f.id))}</ul>
        </section>
      )}
    </div>
  );
}
