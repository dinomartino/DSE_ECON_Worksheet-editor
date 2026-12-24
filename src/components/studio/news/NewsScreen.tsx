'use client';

import { useRef, useState, type ClipboardEvent, type ReactNode } from 'react';
import type { StoreApi, UseBoundStore } from 'zustand';
import { CreditEstimate } from '@/components/ai/CreditEstimate';
import { NotesToggle } from '@/components/ai/NotesToggle';
import { SpentLine } from '@/components/ai/SpentLine';
import { useMessages } from '@/i18n/language';
import type { Side } from '@/model/textSlots';
import type { LanguageMode } from '@/model/types';
import { drqPlanJob } from '@/drqDraft';
import type { Glossary } from '@/glossary/types';
import { useGlossary } from '@/glossary/useGlossary';
import { newsBrief, type NewsBrief } from '@/news/brief';
import { factProblems, figureQuotes, hasProblem, isTextless, summaryProblems, usableFacts, type TextProblems } from '@/news/check';
import { newsReadJob } from '@/news/read';
import { MAX_CONCEPTS, MAX_SOURCES, SOURCE_CHARS, sourceLabel, type BiDraft, type NewsConcept, type NewsFact, type NewsReading, type NewsSource, type NewsSourceKind } from '@/news/types';
import { openExternal } from '@/platform';
import { canReadLinks } from '@/platform/newsLink';
import { sidesFor } from '@/generate/recipe';
import { useNotesOn } from '@/settings/grounding';
import { SYLLABUS } from '@/syllabus';
import { Chip } from '../parts';
import { RunErrorNotice } from '../StudioError';
import { NEWS_MESSAGES } from './news.messages';
import type { NewsState } from './newsStore';
import { DrqPane, type DrqWaysOut } from '../topics/DrqPane';
import { hasTurns, type TopicChatStore } from '../topics/topicChat';

type NewsStore = UseBoundStore<StoreApi<NewsState>>;
type M = ReturnType<typeof useMessages<typeof NEWS_MESSAGES>>;

const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
const button = `cursor-pointer rounded-lg border border-line bg-surface px-3 py-1.5 text-[13px] text-ink hover:border-line-strong disabled:cursor-default disabled:opacity-50 ${focusRing}`;
const cta = `cursor-pointer rounded-lg bg-cta px-3.5 py-1.5 text-[13px] font-medium text-on-cta hover:bg-cta-hover disabled:cursor-default disabled:opacity-50 ${focusRing}`;
const quiet = `cursor-pointer rounded-md px-1.5 py-0.5 text-[12px] text-ink-muted hover:bg-surface-sunken hover:text-ink disabled:cursor-default disabled:opacity-50 ${focusRing}`;
const field = 'w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-[13px] leading-snug text-ink outline-none placeholder:text-ink-subtle focus:border-accent focus:ring-2 focus:ring-accent/25';
const card = 'rounded-xl border border-line bg-surface px-4 py-3 shadow-sm';

/** "Put it in": no paper, the DRQ is written in this tab (k-1078 step 4). */
export const WRITE_HERE = 'here';

/** The tab's own DRQs: where they are written, and where they can go. */
export interface NewsDesk {
  chat: TopicChatStore;
  ways: DrqWaysOut;
  /** A DRQ from the teacher's own words, with no article. False when it did not start. */
  onDescribe(words: string, language: LanguageMode): boolean;
}

/** A paper the DRQ can go into; '' = a new worksheet, `WRITE_HERE` = none. */
export interface NewsPaper {
  id: string;
  title: string;
}

/**
 * The Question studio's DRQ from news tab (k-1028): sources on the left, "What happened" on the
 * right for the teacher to correct, then its plan: in this tab (`desk`, k-1078), or in a paper's
 * ✦ Write chat (k-1038). Develop builds only, like the rest of DRQ mode.
 * Everything from an article is drawn as text, never as markup.
 */
export function NewsScreen({ store, papers = [], onPlan, desk }: { store: NewsStore; papers?: readonly NewsPaper[]; onPlan?: (brief: NewsBrief, language: LanguageMode, paper: string) => void; desk?: NewsDesk }) {
  const read = <ReadScreen store={store} papers={papers} onPlan={onPlan} desk={desk} />;
  return desk ? <WithDrq store={store} desk={desk} read={read} /> : read;
}

/** "What happened", or the topic's DRQ once one was asked for (the switch is in the header, `TopicsBar`). */
function WithDrq({ store, desk, read }: { store: NewsStore; desk: NewsDesk; read: ReactNode }) {
  const view = store((s) => s.view);
  const asked = desk.chat(hasTurns);
  return asked && view === 'drq' ? <DrqPane store={desk.chat} ways={desk.ways} /> : read;
}

function ReadScreen({ store, papers, onPlan, desk }: { store: NewsStore; papers: readonly NewsPaper[]; onPlan?: (brief: NewsBrief, language: LanguageMode, paper: string) => void; desk?: NewsDesk }) {
  const m = useMessages(NEWS_MESSAGES);
  const { sources, unsure, busy, problem, language, reading, stale, spent, error, topicId, saveProblem, copied } = store();
  const state = store.getState();
  const glossary = useGlossary();
  const file = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState('');
  const full = sources.length >= MAX_SOURCES;
  const textless = sources.filter(isTextless).map((s) => s.id);
  const links = canReadLinks();
  // A reopened source can take its text back when no other fits.
  const noLink = !links || (full && textless.length === 0);
  const filled = sources.filter((s) => s.text.trim());
  const job = newsReadJob(filled, sidesFor(language).length);

  const read = async () => {
    if (await state.addLink(url)) setUrl('');
  };
  const onPaste = (event: ClipboardEvent) => {
    const picture = [...event.clipboardData.files].find((f) => f.type.startsWith('image/'));
    if (!picture) return;
    event.preventDefault();
    void state.addPicture(picture);
  };

  return (
    <div className="flex min-h-0 flex-1" onPaste={onPaste} data-news>
      <aside className="flex w-[400px] shrink-0 flex-col border-r border-line bg-surface-sunken max-lg:w-[350px]" aria-label={m.sources}>
        <div className="scroll-slim flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4">
          <div>
            <h2 className="text-[14px] font-semibold text-ink">{m.sources}</h2>
            <p className="text-[12.5px] text-ink-muted">{m.sourcesBody}</p>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void read();
            }}
          >
            <label className="block text-[12px] font-medium text-ink-muted" htmlFor="news-link">
              {m.link}
            </label>
            <div className="mt-1 flex gap-2">
              <input id="news-link" type="text" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={m.linkPlaceholder} disabled={noLink} className={`${field} min-w-0 disabled:opacity-50`} data-news-link />
              <button type="submit" className={`${button} shrink-0`} disabled={noLink || busy !== undefined || !url.trim()} data-news-read-link>
                {m.readLink}
              </button>
            </div>
            {!links && <p className="mt-1 text-[12px] text-ink-muted">{m.linkDesktop}</p>}
          </form>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} disabled={full || busy !== undefined} onClick={() => state.addText('text')} data-news-add="text">
              {m.paste}
            </button>
            <button type="button" className={button} title={m.pictureTitle} disabled={full || busy !== undefined} onClick={() => file.current?.click()} data-news-add="screenshot">
              {m.picture}…
            </button>
            <button type="button" className={button} disabled={full || busy !== undefined} onClick={() => state.addText('table')} data-news-add="table">
              {m.table}
            </button>
            <input
              ref={file}
              type="file"
              accept="image/png,image/jpeg"
              hidden
              aria-label={m.picture}
              onChange={(e) => {
                const picture = e.target.files?.[0];
                e.target.value = '';
                if (picture) void state.addPicture(picture);
              }}
              data-news-file
            />
          </div>
          {full && <p className="text-[12px] text-ink-muted">{m.full(MAX_SOURCES)}</p>}
          <div role="status">
            {(busy === 'link' || busy === 'picture') && <p className="text-[12.5px] text-ink-muted">{busy === 'link' ? m.readingLink : m.readingPicture}</p>}
            {problem && (
              <p className="rounded-lg bg-warn-soft px-3 py-2 text-[12.5px] leading-snug text-warn-ink" data-news-problem={problem}>
                {problem === 'wall' ? m.refused : m[problem]}
              </p>
            )}
          </div>
          {sources.map((s) => (
            <SourceCard key={s.id} source={s} unsure={unsure.includes(s.id)} locked={busy === 'read'} m={m} state={state} />
          ))}
        </div>
        <footer className="flex shrink-0 flex-col gap-2 border-t border-line bg-surface px-4 py-3">
          <p className="text-[11.5px] leading-snug text-ink-subtle">{m.sent}</p>
          <div className="flex items-center gap-2">
            <select value={language} aria-label={m.language} disabled={busy === 'read'} onChange={(e) => state.setLanguage(e.target.value as LanguageMode)} className={`${field} w-auto!`} data-news-language>
              <option value="en">{m.langEn}</option>
              <option value="zh">{m.langZh}</option>
              <option value="bilingual">{m.langBoth}</option>
            </select>
            <span className="flex-1" />
            {busy ? (
              <button type="button" className={button} onClick={() => state.stop()} data-news-stop>
                {m.stop}
              </button>
            ) : (
              <>
                {sources.length > 0 && (!topicId || saveProblem !== undefined) && (
                  <button type="button" className={button} onClick={() => state.clear()} data-news-clear>
                    {m.clear}
                  </button>
                )}
                <button type="button" className={cta} title={reading ? m.readAgainTitle : undefined} disabled={filled.length === 0 || textless.length > 0} onClick={() => void state.read()} data-news-read>
                  {reading ? m.readAgain : m.read}
                </button>
              </>
            )}
          </div>
          {reading && textless.length > 0 ? (
            <p className="text-[12px] leading-snug text-ink-muted" data-news-needs-text>
              {m.readNeedsText(textless.join(', '))}
            </p>
          ) : (
            <CreditEstimate job={job} className="text-[12px]" />
          )}
        </footer>
      </aside>
      <main className="scroll-slim min-h-0 min-w-0 flex-1 overflow-y-auto bg-desk px-6 py-5">
        <div className="mx-auto flex max-w-[820px] flex-col gap-3">
          {busy === 'read' ? (
            <p className="text-[13px] text-ink-muted" role="status">
              {m.reading}
            </p>
          ) : reading ? (
            <>
              <Reading reading={reading} sources={sources} glossary={glossary} language={language} stale={stale} spent={spent} copied={topicId ? copied : 0} m={m} state={state} />
              {onPlan && <PlanRow reading={reading} sources={sources} glossary={glossary} language={language} papers={papers} here={desk !== undefined} m={m} onPlan={onPlan} />}
            </>
          ) : (
            <>
              <div className="py-10 text-center">
                <h2 className="text-[16px] font-semibold text-ink">{m.emptyTitle}</h2>
                <p className="mx-auto mt-1 max-w-[460px] text-[13px] leading-relaxed text-ink-muted">{m.emptyBody}</p>
              </div>
              {desk && sources.length === 0 && <Describe language={language} m={m} onDescribe={desk.onDescribe} />}
            </>
          )}
        </div>
      </main>
      <RunErrorNotice
        error={error}
        onRetry={() => {
          state.dismissError();
          void state.read();
        }}
        onDismiss={() => state.dismissError()}
      />
    </div>
  );
}

const KIND = { link: 'kindLink', text: 'kindText', screenshot: 'kindScreenshot', table: 'kindTable' } as const satisfies Record<NewsSourceKind, keyof M>;

function SourceCard({ source, unsure, locked, m, state }: { source: NewsSource; unsure: boolean; locked: boolean; m: M; state: NewsState }) {
  const { id, kind } = source;
  const table = kind === 'table';
  // Its text was never saved: the box comes back when the teacher asks for it.
  const [adding, setAdding] = useState(false);
  const textless = isTextless(source) && !adding;
  return (
    <article className="rounded-xl border border-line bg-surface px-3 py-2.5" data-news-source={id} data-kind={kind}>
      <header className="mb-1.5 flex items-center gap-2">
        <span className="text-[12.5px] font-semibold text-ink">{id}</span>
        <span className="text-[12px] text-ink-muted">{m[KIND[kind]]}</span>
        <span className="flex-1" />
        {source.url.startsWith('https:') && (
          <button type="button" className={quiet} onClick={() => void openExternal(source.url)}>
            {m.open}
          </button>
        )}
        <button type="button" className={quiet} disabled={locked} aria-label={m.remove(id)} title={m.remove(id)} onClick={() => state.removeSource(id)}>
          ✕
        </button>
      </header>
      {source.title && <p className="mb-1.5 text-[13px] font-medium leading-snug text-ink">{source.title}</p>}
      <div className="mb-1.5 flex gap-2">
        <input type="text" value={source.outlet} disabled={locked} placeholder={table ? m.tableFrom : m.outlet} aria-label={`${id}: ${table ? m.tableFrom : m.outlet}`} onChange={(e) => state.editSource(id, { outlet: e.target.value })} className={`${field} min-w-0`} data-news-outlet />
        <input type="date" value={source.date} disabled={locked} aria-label={`${id}: ${m.date}`} onChange={(e) => state.editSource(id, { date: e.target.value })} className={`${field} w-[136px]! shrink-0`} data-news-date />
      </div>
      {textless ? (
        <div className="text-[12.5px] leading-snug text-ink-muted" data-news-textless>
          <p>{m.textless}</p>
          <button type="button" className={`${button} mt-1.5`} disabled={locked} onClick={() => setAdding(true)} data-news-add-again>
            {m.addAgain}
          </button>
        </div>
      ) : (
        <textarea autoFocus={adding} rows={kind === 'link' ? 5 : 7} value={source.text} disabled={locked} placeholder={table ? m.tableHint : m.textHint} aria-label={m.textLabel(id)} onChange={(e) => state.editSource(id, { text: e.target.value })} className={`${field} scroll-slim resize-y text-[12.5px]`} data-news-text />
      )}
      {unsure && <p className="mt-1 text-[12px] text-warn-ink">{m.unsure}</p>}
      {source.text.length > SOURCE_CHARS && <p className="mt-1 text-[12px] text-ink-muted">{m.cut(SOURCE_CHARS.toLocaleString('en-US'))}</p>}
    </article>
  );
}

function Reading({ reading, sources, glossary, language, stale, spent, copied, m, state }: { reading: NewsReading; sources: NewsSource[]; glossary: Glossary | null; language: LanguageMode; stale: boolean; spent: number; copied: number; m: M; state: NewsState }) {
  const usable = usableFacts(reading, sources, glossary).length;
  const facts = [...reading.facts].sort((a, b) => Number(b.clear) - Number(a.clear));
  const articles = sources.filter((s) => s.kind !== 'table').length;
  const words = (t: BiDraft) => [t.en, t.zh].filter(Boolean).join(' ');
  return (
    <>
      <div className="flex items-baseline gap-3">
        <h2 className="text-[16px] font-semibold text-ink">{m.happened}</h2>
        <span className="flex-1" />
        <SpentLine credits={spent} />
      </div>
      {stale && <Note tone="warn">{m.stale}</Note>}
      {copied > 0 && <Note tone="warn">{m.notSaved(copied)}</Note>}
      {sources.length === 1 && articles === 1 && <Note>{m.oneWitness}</Note>}

      <section className={card} aria-label={m.summary} data-news-summary>
        <SectionTitle>{m.summary}</SectionTitle>
        <BiField value={reading.summary} language={language} label={m.summary} rows={2} onChange={(patch) => state.editSummary(patch)} />
        <Problems problems={summaryProblems(reading.summary, sources, glossary)} m={m} />
      </section>

      <section className={card} aria-label={m.facts} data-news-facts={usable}>
        <SectionTitle note={reading.facts.length > 0 ? m.factsCount(usable, reading.facts.length) : undefined}>{m.facts}</SectionTitle>
        {reading.facts.length === 0 && <p className="text-[12.5px] text-ink-muted">{m.noFacts}</p>}
        <ul className="flex flex-col divide-y divide-line">
          {facts.map((f) => (
            <FactRow key={f.id} fact={f} sources={sources} glossary={glossary} language={language} m={m} state={state} />
          ))}
        </ul>
        {reading.missing.length > 0 && (
          <div className="mt-2 border-t border-line pt-2">
            <h4 className="text-[12px] font-medium text-ink-muted">{m.missingTitle}</h4>
            <ul className="mt-0.5 list-disc pl-5 text-[12.5px] leading-relaxed text-ink">
              {reading.missing.map((t, i) => (
                <li key={i}>{words(t)}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className={card} aria-label={m.concepts} data-news-concepts>
        <SectionTitle note={m.conceptsBody}>{m.concepts}</SectionTitle>
        {reading.concepts.length === 0 && <p className="mb-2 text-[12.5px] text-ink-muted">{words(reading.whyNone) || m.noConcepts}</p>}
        <div className="flex flex-col gap-3 divide-y divide-line *:not-last:pb-3">
          {reading.concepts.map((c, i) => (
            <ConceptRow key={c.code} concept={c} at={i} taken={reading.concepts.map((x) => x.code)} language={language} m={m} state={state} />
          ))}
          {reading.concepts.length < MAX_CONCEPTS && (
            <KeyPointSelect value="" label={m.addConcept} taken={reading.concepts.map((c) => c.code)} language={language} onChange={(code) => state.addConcept(code)} />
          )}
        </div>
      </section>
    </>
  );
}

/** A DRQ with no article: the teacher's own words, planned in this tab. */
function Describe({ language, m, onDescribe }: { language: LanguageMode; m: M; onDescribe: NewsDesk['onDescribe'] }) {
  const [words, setWords] = useState('');
  const notes = useNotesOn();
  return (
    <section className={card} aria-label={m.describeTitle} data-news-describe>
      <SectionTitle>{m.describeTitle}</SectionTitle>
      <p className="mb-2 text-[12.5px] leading-relaxed text-ink-muted">{m.describeBody}</p>
      <textarea rows={3} value={words} aria-label={m.describeLabel} placeholder={m.describeHint} onChange={(e) => setWords(e.target.value)} className={`${field} scroll-slim resize-y`} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <CreditEstimate job={drqPlanJob(sidesFor(language).length, 2, 0, notes)} className="text-[12px]" />
        <span className="flex-1" />
        <NotesToggle />
        <button type="button" className={cta} disabled={!words.trim()} onClick={() => onDescribe(words.trim(), language)} data-news-describe-go>
          {m.planGo}
        </button>
      </div>
    </section>
  );
}

/** On to the DRQ: which paper, what the plan costs, and why it can't start yet. */
function PlanRow({ reading, sources, glossary, language, papers, here, m, onPlan }: { reading: NewsReading; sources: NewsSource[]; glossary: Glossary | null; language: LanguageMode; papers: readonly NewsPaper[]; here: boolean; m: M; onPlan: (brief: NewsBrief, language: LanguageMode, paper: string) => void }) {
  const [paper, setPaper] = useState(here ? WRITE_HERE : '');
  const notes = useNotesOn();
  const sides = sidesFor(language);
  const brief = newsBrief(reading, sources, sides, glossary);
  const chars = brief.news.reduce((n, f) => n + f.text.length, 0);
  const why = brief.news.length === 0 ? m.planNoFacts : brief.unnamed.length > 0 ? m.planUnnamed(brief.unnamed.join(', ')) : undefined;
  return (
    <section className={card} aria-label={m.planTitle} data-news-plan={brief.news.length}>
      <SectionTitle>{m.planTitle}</SectionTitle>
      <p className="mb-2 text-[12.5px] leading-relaxed text-ink-muted">{(paper === WRITE_HERE ? m.planBodyHere : m.planBody)(brief.news.length)}</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-w-0 items-center gap-2 text-[12.5px] text-ink-muted">
          {m.planInto}
          <select value={paper} onChange={(e) => setPaper(e.target.value)} className={`${field} w-auto! max-w-[260px]`} data-news-paper>
            {here && <option value={WRITE_HERE}>{m.planHere}</option>}
            <option value="">{m.planNew}</option>
            {papers.length > 0 && (
              <optgroup label={m.planRecent}>
                {papers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
        <span className="flex-1" />
        <NotesToggle />
        <button type="button" className={cta} disabled={why !== undefined} onClick={() => onPlan(brief, language, paper)} data-news-go>
          {m.planGo}
        </button>
      </div>
      {why ? (
        <p className="mt-1.5 text-[12px] text-warn-ink" data-news-plan-why>
          {why}
        </p>
      ) : (
        <CreditEstimate job={drqPlanJob(sides.length, 2, chars, notes)} className="mt-1.5 text-[12px]" />
      )}
    </section>
  );
}

/** The sentences a fact's figures stand in, from the open source: is it a right number on the wrong fact? Never kept. */
function Quotes({ fact, sources, m }: { fact: NewsFact; sources: NewsSource[]; m: M }) {
  const { quotes, more } = figureQuotes(fact, sources);
  if (quotes.length === 0) return null;
  return (
    <div className="mt-1.5 rounded-md bg-surface-sunken px-2.5 py-1.5 text-[12px] leading-snug text-ink-muted" data-news-quotes={quotes.length}>
      <p className="text-ink-subtle">{m.quoteHead(fact.source)}</p>
      {quotes.map((pieces, i) => (
        <p key={i} className="break-words">
          {pieces.map((p, j) => (p.hit ? <mark key={j} className="rounded-sm bg-accent-soft px-0.5 font-semibold text-accent-ink">{p.text}</mark> : p.text))}
        </p>
      ))}
      {more > 0 && <p className="text-ink-subtle">{m.quoteMore(more)}</p>}
    </div>
  );
}

function SectionTitle({ children, note }: { children: ReactNode; note?: string }) {
  return (
    <div className="mb-2 flex items-baseline gap-2">
      <h3 className="text-[13px] font-semibold text-ink">{children}</h3>
      {note && <span className="text-[12px] text-ink-muted">{note}</span>}
    </div>
  );
}

function Note({ tone, children }: { tone?: 'warn'; children: ReactNode }) {
  return <p className={`rounded-lg px-3 py-2 text-[12.5px] ${tone ? 'bg-warn-soft text-warn-ink' : 'bg-surface text-ink-muted'}`}>{children}</p>;
}

/** About how many lines a text takes at the narrowest window: `field-sizing` is too new for the Mac app's WebKit. */
const linesOf = (text: string, side: Side): number => Math.ceil(text.length / (side === 'zh' ? 40 : 82));

/** One text, in the languages of the DRQ. */
function BiField({ value, language, label, rows, onChange }: { value: BiDraft; language: LanguageMode; label: string; rows: number; onChange: (patch: Partial<BiDraft>) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      {sidesFor(language).map((side) => (
        <textarea
          key={side}
          rows={Math.max(rows, linesOf(value[side], side))}
          value={value[side]}
          lang={side === 'zh' ? 'zh-HK' : 'en'}
          aria-label={label}
          onChange={(e) => onChange({ [side]: e.target.value })}
          className={`${field} scroll-slim resize-y`}
          data-side={side}
        />
      ))}
    </div>
  );
}

function Problems({ problems, source, m }: { problems: TextProblems; source?: string; m: M }) {
  const untracedText = (figures: string) =>
    problems.textless ? (source ? m.untracedTextless(figures, source) : m.untracedSummaryTextless(figures)) : source ? m.untraced(figures, source) : m.untracedSummary(figures);
  const lines = [
    problems.noSource && m.noSource,
    problems.untraced.length > 0 && untracedText(problems.untraced.join(', ')),
    problems.copied && m.copied(problems.copied),
    problems.mismatch && m.mismatch,
  ].filter(Boolean);
  if (lines.length === 0) return null;
  return (
    <ul className="mt-1 text-[12px] leading-snug text-danger-ink" data-news-problems>
      {lines.map((line) => (
        <li key={String(line)}>{line}</li>
      ))}
    </ul>
  );
}

function FactRow({ fact, sources, glossary, language, m, state }: { fact: NewsFact; sources: NewsSource[]; glossary: Glossary | null; language: LanguageMode; m: M; state: NewsState }) {
  const problems = factProblems(fact, sources, glossary);
  const blocked = hasProblem(problems);
  const source = sources.find((s) => s.id === fact.source);
  const from = source ? [source.id, sourceLabel(source)].filter(Boolean).join(' · ') : fact.source;
  const why = [fact.why.en, fact.why.zh].filter(Boolean).join(' ');
  return (
    <li className="py-2.5 first:pt-0" data-news-fact={fact.id} data-state={blocked ? 'blocked' : fact.clear ? 'clear' : 'unclear'}>
      <BiField value={fact.text} language={language} label={m.factLabel(fact.id)} rows={1} onChange={(patch) => state.editFact(fact.id, { text: { ...fact.text, ...patch } })} />
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <Chip tone={blocked ? 'fail' : fact.clear ? 'ok' : 'look'}>{blocked ? `✕ ${m.blocked}` : fact.clear ? `✓ ${m.clearFact}` : `? ${m.unclearFact}`}</Chip>
        <span className="text-[12px] text-ink-muted">{from}</span>
        <span className="flex-1" />
        {!blocked && (
          <button type="button" className={quiet} onClick={() => state.editFact(fact.id, { clear: !fact.clear })} data-news-toggle>
            {fact.clear ? m.markUnclear : m.markClear}
          </button>
        )}
        <button type="button" className={quiet} aria-label={m.removeFact(fact.id)} title={m.removeFact(fact.id)} onClick={() => state.removeFact(fact.id)}>
          ✕
        </button>
      </div>
      {!fact.clear && why && <p className="mt-1 text-[12px] leading-snug text-ink-muted">{why}</p>}
      <Quotes fact={fact} sources={sources} m={m} />
      <Problems problems={problems} source={fact.source} m={m} />
    </li>
  );
}

const FIT = { in: 'fitIn', partly: 'fitPartly', beyond: 'fitBeyond' } as const;

function ConceptRow({ concept, at, taken, language, m, state }: { concept: NewsConcept; at: number; taken: string[]; language: LanguageMode; m: M; state: NewsState }) {
  return (
    <div className="flex flex-col gap-1.5" data-news-concept={concept.code}>
      <div className="flex items-center gap-2">
        <KeyPointSelect value={concept.code} label={m.keyPoint(at + 1)} taken={taken} language={language} onChange={(code) => state.editConcept(at, { code })} />
        <button type="button" className={quiet} aria-label={m.removeConcept(at + 1)} title={m.removeConcept(at + 1)} onClick={() => state.removeConcept(at)}>
          ✕
        </button>
      </div>
      <div>
        <Chip tone={concept.fit === undefined ? 'idle' : concept.fit === 'in' ? 'ok' : 'look'}>{concept.fit ? m[FIT[concept.fit]] : m.yourChoice}</Chip>
      </div>
      <BiField value={concept.why} language={language} label={m.whyLabel(at + 1)} rows={1} onChange={(patch) => state.editConcept(at, { why: { ...concept.why, ...patch } })} />
    </div>
  );
}

/** Every key point, by topic, named in the paper's language (topic names never follow the interface). */
function KeyPointSelect({ value, label, taken, language, onChange }: { value: string; label: string; taken: string[]; language: LanguageMode; onChange: (code: string) => void }) {
  const name = (x: { en: string; zh: string }) => (language === 'zh' ? x.zh : language === 'en' ? x.en : `${x.en} ${x.zh}`);
  return (
    <select value={value} aria-label={label} onChange={(e) => e.target.value && onChange(e.target.value)} className={`${field} min-w-0 flex-1`} data-news-key-point>
      {!value && <option value="">{label}</option>}
      {SYLLABUS.topics.map((topic) => (
        <optgroup key={topic.code} label={`${topic.code} · ${name(topic)}`}>
          {topic.keyPoints.map((k) => (
            <option key={k.code} value={k.code} disabled={k.code !== value && taken.includes(k.code)}>
              {name(k)}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
