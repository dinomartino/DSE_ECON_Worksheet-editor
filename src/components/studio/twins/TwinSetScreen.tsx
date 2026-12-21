'use client';

import { useState } from 'react';
import type { StoreApi, UseBoundStore } from 'zustand';
import { CreditEstimate } from '@/components/ai/CreditEstimate';
import { SpentLine } from '@/components/ai/SpentLine';
import { PastPaperIcon } from '@/components/ui/icons';
import { useMessages } from '@/i18n/language';
import type { LanguageMode, Worksheet } from '@/model/types';
import { emptyPaperFor } from '@/pastpapers/actions';
import { buildsOf, insertIntoOpenPaper, languageOf } from '@/questionStudio/deliver';
import { sidesOf } from '@/questionStudio/session';
import { notify } from '@/store/notices';
import { lookupCode } from '@/syllabus';
import { twinPaperName } from '@/twins/build';
import { twinSetJob } from '@/twins/run';
import { REFERENCE_PICKER_MESSAGES } from '../picker.messages';
import { RunErrorNotice } from '../StudioError';
import { ReferencePicker } from '../ReferencePicker';
import { letterOf } from '../studioView';
import { TwinReview } from './TwinReview';
import { MAX_SET, type TwinEntry, type TwinSetState, type TwinStep } from './twinStore';
import { TWIN_SET_MESSAGES } from './twins.messages';

type TwinStore = UseBoundStore<StoreApi<TwinSetState>>;
type M = ReturnType<typeof useMessages<typeof TWIN_SET_MESSAGES>>;

const button =
  'cursor-pointer rounded-lg border border-line bg-surface px-3.5 py-1.5 text-[13px] text-ink hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-50';
const cta =
  'cursor-pointer rounded-lg bg-cta px-3.5 py-1.5 text-[13px] font-medium text-on-cta hover:bg-cta-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-50';
const heading = 'mb-1.5 mt-4 text-[11px] font-semibold uppercase tracking-wide text-ink-subtle first:mt-0';

/** A key point's name in the paper's language (topic names follow the paper, never the interface). */
export function keyPointName(code: string, language: LanguageMode): string {
  const hit = lookupCode(code)?.keyPoint;
  if (!hit) return code;
  return language === 'zh' ? hit.zh : language === 'en' ? hit.en : `${hit.en} ${hit.zh}`;
}

/**
 * The Question studio's Twin set 變式題 tab (k-0983, `docs/design/past-paper-twins.md` § 1):
 * pick the past-paper questions gone through in class, read and correct what each must teach,
 * write a twin of each (new context, new numbers, same concept), review them beside their
 * originals, and build a new worksheet from the accepted ones. Develop builds only for now.
 */
export function TwinSetScreen({
  store,
  onOpenWorksheet,
  onError,
}: {
  store: TwinStore;
  onOpenWorksheet: (worksheet: Worksheet, language: LanguageMode) => void;
  onError: (message: string) => void;
}) {
  const m = useMessages(TWIN_SET_MESSAGES);
  const step = store((s) => s.step);
  const entries = store((s) => s.entries);
  const busy = store((s) => s.busy);
  const spent = store((s) => s.spent);
  const error = store((s) => s.error);
  const state = store.getState();
  const reviewOpen = entries.some((e) => e.twin.state !== 'idle');

  const steps: Array<{ id: TwinStep; label: string; enabled: boolean }> = [
    { id: 'pick', label: m.stepPick, enabled: !busy },
    { id: 'setup', label: m.stepSetup, enabled: !busy && entries.length > 0 },
    { id: 'review', label: m.stepReview, enabled: reviewOpen },
  ];
  const at = steps.findIndex((s) => s.id === step);

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-twin-set data-step={step}>
      <nav className="flex shrink-0 items-center gap-2 border-b border-line bg-surface px-5 py-2 text-[12.5px]" aria-label={m.steps}>
        <ol className="flex items-center gap-1.5">
          {steps.map((s, i) => (
            <li key={s.id} className="flex items-center gap-1.5">
              {i > 0 && <span aria-hidden className="text-ink-subtle">·</span>}
              <button
                type="button"
                disabled={!s.enabled || s.id === step}
                aria-current={s.id === step ? 'step' : undefined}
                onClick={() => (s.id === 'setup' && step === 'pick' ? void state.setUp() : state.goTo(s.id))}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-0.5 disabled:cursor-default ${s.id === step ? 'font-medium text-ink' : 'text-ink-muted hover:text-ink disabled:hover:text-ink-muted'}`}
                data-twin-step={s.id}
              >
                <span
                  aria-hidden
                  className={`inline-grid h-[18px] w-[18px] place-items-center rounded-full text-[11px] ${i < at ? 'bg-accent-soft text-accent-ink' : s.id === step ? 'bg-cta text-on-cta' : 'border border-line-strong'}`}
                >
                  {i < at ? '✓' : i + 1}
                </span>
                {s.label}
              </button>
            </li>
          ))}
        </ol>
        <span className="flex-1" />
        <SpentLine credits={spent} />
        {busy && (
          <button type="button" className={button} onClick={() => state.stop()} data-twin-stop>
            {m.stop}
          </button>
        )}
      </nav>
      {step === 'pick' && <PickStep store={store} />}
      {step === 'setup' && <SetupStep store={store} />}
      {step === 'review' && <TwinReview store={store} onBuild={() => build(store, m, onOpenWorksheet, onError)} />}
      <RunErrorNotice
        error={error}
        onRetry={() => {
          state.dismissError();
          void (step === 'review' ? state.write() : state.setUp());
        }}
        onDismiss={() => state.dismissError()}
      />
    </div>
  );
}

/** The accepted twins into a new worksheet, in the set's order, through the studio's own delivery. */
function build(store: TwinStore, m: M, onOpenWorksheet: (worksheet: Worksheet, language: LanguageMode) => void, onError: (message: string) => void) {
  const items = store.getState().accepted();
  const builds = buildsOf(items);
  if (builds.length === 0) return;
  const language = languageOf(items);
  onOpenWorksheet(emptyPaperFor('classroom', store.getState().name.trim() || twinPaperName(language)), language);
  const result = insertIntoOpenPaper(builds);
  if (!result.ok) {
    onError(m.buildFailed);
    return;
  }
  notify({ id: 'twin-set-built', tone: 'success', body: m.built(result.ids.length) });
}

function PickStep({ store }: { store: TwinStore }) {
  const m = useMessages(TWIN_SET_MESSAGES);
  const entries = store((s) => s.entries);
  const language = store((s) => s.options.language);
  const state = store.getState();
  const [picker, setPicker] = useState(false);
  return (
    <>
      <div className="scroll-slim min-h-0 flex-1 overflow-y-auto bg-surface">
        <div className="mx-auto flex w-full max-w-[860px] flex-col gap-4 px-6 py-6">
          <div>
            <div className="mb-1 text-[11.5px] font-semibold text-accent-ink">✦ {m.tabTwins}</div>
            <h2 className="text-[17px] font-semibold text-ink">{m.pickTitle}</h2>
            <p className="mt-1 max-w-[640px] text-[13px] leading-relaxed text-ink-muted">{m.pickBody}</p>
          </div>
          <button
            type="button"
            onClick={() => setPicker(true)}
            className="flex w-full max-w-[520px] cursor-pointer items-start gap-3 rounded-xl border border-line bg-surface px-3 py-2.5 text-left hover:border-accent hover:ring-2 hover:ring-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-twin-add
          >
            <span aria-hidden className="mt-0.5 flex w-5 justify-center text-ink-muted">
              <PastPaperIcon size={18} />
            </span>
            <span>
              <span className="block text-[13px] font-medium text-ink">{m.addQuestions}</span>
              <span className="block text-[12px] text-ink-muted">{m.addHint}</span>
            </span>
          </button>
          <section aria-label={m.yourSet} className="rounded-xl border border-line bg-surface" data-twin-list>
            <header className="flex items-baseline gap-3 border-b border-line px-4 py-2.5">
              <h3 className="text-[13px] font-semibold text-ink">{m.yourSet}</h3>
              <span className="text-[12px] tabular-nums text-ink-muted">{m.setCount(entries.length)}</span>
              <span className="flex-1" />
              {entries.length > 1 && <span className="text-[12px] text-ink-subtle">{m.setOrder}</span>}
            </header>
            {entries.length === 0 ? (
              <p className="px-4 py-4 text-[12.5px] text-ink-muted">{m.setEmpty}</p>
            ) : (
              <ol className="divide-y divide-line">
                {entries.map((e, i) => (
                  <SetRow key={e.original.id} entry={e} index={i} last={i === entries.length - 1} language={language} onMove={(by) => state.move(e.original.id, by)} onRemove={() => state.remove(e.original.id)} />
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
      <footer className="flex shrink-0 items-center gap-3 border-t border-line bg-surface px-5 py-3">
        <span className="min-w-0 flex-1 truncate text-[12px] text-ink-subtle">{m.labelsStay}</span>
        {entries.length > 0 && (
          <button type="button" className={button} onClick={() => state.clear()}>
            {m.clear}
          </button>
        )}
        <button type="button" className={cta} disabled={entries.length === 0} onClick={() => void state.setUp()} data-twin-next>
          {m.nextSetup} →
        </button>
      </footer>
      <ReferencePicker
        open={picker}
        language={language}
        onClose={() => setPicker(false)}
        onPick={() => undefined}
        multi={{
          has: (id) => store.getState().has(id),
          count: entries.length,
          toggle: (source, keyPoint, item) => {
            const s = store.getState();
            if (s.has(source.id)) {
              s.remove(source.id);
              return;
            }
            if (s.add(source, keyPoint, item) === 'full') notify({ id: 'twin-set-full', tone: 'info', body: m.full(MAX_SET) });
          },
        }}
      />
    </>
  );
}

/** The picker's own "diagram" pill: the question has a picture or diagram. */
function FigurePill() {
  const p = useMessages(REFERENCE_PICKER_MESSAGES);
  return (
    <span title={p.diagramTitle} className="shrink-0 rounded-full border border-line bg-surface-sunken px-2 py-0.5 text-[11px] text-ink-muted">
      {p.diagram}
    </span>
  );
}

function SetRow({ entry, index, last, language, onMove, onRemove }: { entry: TwinEntry; index: number; last: boolean; language: LanguageMode; onMove: (by: -1 | 1) => void; onRemove: () => void }) {
  const m = useMessages(TWIN_SET_MESSAGES);
  const { source, keyPoint } = entry.original;
  const icon = 'inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-ink-muted hover:bg-surface-sunken hover:text-ink disabled:cursor-default disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
  const stem = (source.stem[language === 'zh' ? 'zh' : 'en'] || source.stem.en || source.stem.zh).replace(/\s+/g, ' ');
  return (
    <li className="flex items-center gap-3 px-4 py-2" data-twin-row={source.id}>
      <span className="w-6 shrink-0 text-right text-[12px] tabular-nums text-ink-subtle">{index + 1}</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-[13px] font-medium text-ink">{source.label}</span>
          {source.hasFigure && <FigurePill />}
        </span>
        <span className="block truncate text-[12px] text-ink-muted">
          {keyPoint ? `${keyPointName(keyPoint, language)} · ` : ''}
          {stem}
        </span>
      </span>
      <button type="button" className={icon} disabled={index === 0} onClick={() => onMove(-1)} aria-label={m.moveUp(source.label)} title={m.moveUp(source.label)}>
        ↑
      </button>
      <button type="button" className={icon} disabled={last} onClick={() => onMove(1)} aria-label={m.moveDown(source.label)} title={m.moveDown(source.label)}>
        ↓
      </button>
      <button type="button" className={icon} onClick={onRemove} aria-label={m.remove(source.label)} title={m.remove(source.label)}>
        ✕
      </button>
    </li>
  );
}

function SetupStep({ store }: { store: TwinStore }) {
  const m = useMessages(TWIN_SET_MESSAGES);
  const entries = store((s) => s.entries);
  const options = store((s) => s.options);
  const name = store((s) => s.name);
  const busy = store((s) => s.busy);
  const state = store.getState();
  const unread = entries.filter((e) => e.cardState === 'unread' || e.cardState === 'reading').length;
  const drawn = options.diagrams ? entries.filter((e) => e.original.source.hasFigure).length : 0;
  const job = twinSetJob(entries.map((e) => e.original), { sides: sidesOf(options.language), diagrams: options.diagrams }, unread);
  const toWrite = entries.filter((e) => e.twin.state === 'idle' || e.twin.state === 'failed').length;
  const missingKey = entries.some((e) => !e.card.keyPoint && e.cardState !== 'reading' && e.cardState !== 'unread');
  const check = (on: boolean, set: (v: boolean) => void, label: string, data: string) => (
    <label className="flex cursor-pointer items-start gap-2 py-1 text-[13px] text-ink">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--color-accent)]" data-twin-option={data} />
      {label}
    </label>
  );
  const langs: Array<{ id: LanguageMode; label: string }> = [
    { id: 'en', label: m.langEn },
    { id: 'zh', label: m.langZh },
    { id: 'bilingual', label: m.langBoth },
  ];
  return (
    <>
      <div className="flex min-h-0 flex-1">
        <aside className="scroll-slim w-[340px] shrink-0 overflow-y-auto border-r border-line bg-surface-sunken px-5 py-4 max-lg:w-[300px]" aria-label={m.stepSetup} data-twin-options>
          <h3 className={heading}>{m.keepTitle}</h3>
          {check(options.diagrams, (v) => state.setOptions({ diagrams: v }), m.keepDiagrams, 'diagrams')}
          {check(options.traps, (v) => state.setOptions({ traps: v }), m.keepTraps, 'traps')}
          <h3 className={heading}>{m.language}</h3>
          <div role="radiogroup" aria-label={m.language} className="flex w-fit rounded-lg bg-surface p-0.5" data-twin-language>
            {langs.map((l) => (
              <button
                key={l.id}
                type="button"
                role="radio"
                aria-checked={options.language === l.id}
                onClick={() => state.setOptions({ language: l.id })}
                className={`cursor-pointer rounded-md px-3 py-1 text-[12.5px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${options.language === l.id ? 'bg-cta font-medium text-on-cta' : 'text-ink-muted hover:text-ink'}`}
              >
                {l.label}
              </button>
            ))}
          </div>
          <h3 className={heading}>{m.answersTitle}</h3>
          <p className="text-[12.5px] text-ink-muted">{m.answersLine}</p>
          <h3 className={heading}>{m.putIn}</h3>
          <label className="block text-[12.5px] text-ink-muted">
            {m.newWorksheet}
            <input
              type="text"
              value={name}
              placeholder={twinPaperName(options.language)}
              onChange={(e) => state.setName(e.target.value)}
              className="mt-1 h-8 w-full rounded-lg border border-line bg-surface px-2.5 text-[13px] text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
              data-twin-name
            />
          </label>
          <h3 className={heading}>{m.sentTitle}</h3>
          <p className="text-[12px] leading-relaxed text-ink-muted">{m.sentBody}</p>
        </aside>
        <div className="scroll-slim min-h-0 min-w-0 flex-1 overflow-y-auto bg-desk px-6 py-4" data-twin-cards>
          <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h3 className="text-[14px] font-semibold text-ink">{m.cardsTitle}</h3>
            <span className="text-[12px] text-ink-muted">{m.cardsBody}</span>
          </div>
          <div className="flex max-w-[900px] flex-col gap-3">
            {entries.map((e, i) => (
              <ConceptCardView key={e.original.id} entry={e} index={i} language={options.language} busy={busy !== undefined} store={store} />
            ))}
          </div>
        </div>
      </div>
      <footer className="flex shrink-0 flex-wrap items-center gap-3 border-t border-line bg-surface px-5 py-3">
        <button type="button" className={button} disabled={busy !== undefined} onClick={() => state.goTo('pick')}>
          ← {m.back}
        </button>
        <label className="flex cursor-pointer items-center gap-1.5 text-[12.5px] text-ink-muted">
          <input type="checkbox" checked={options.writeAtOnce} onChange={(e) => state.setOptions({ writeAtOnce: e.target.checked })} className="h-4 w-4 accent-[var(--color-accent)]" data-twin-option="writeAtOnce" />
          {m.writeAtOnce}
        </label>
        <span className="flex-1" />
        <span className="text-[12px] text-ink-muted">{m.summary(entries.length, drawn)}</span>
        <CreditEstimate job={job} className="text-[12px]" />
        <button type="button" className={cta} disabled={busy !== undefined || toWrite === 0 || missingKey} onClick={() => void state.write()} data-twin-write>
          {m.write(toWrite)}
        </button>
      </footer>
    </>
  );
}

function ConceptCardView({ entry, index, language, busy, store }: { entry: TwinEntry; index: number; language: LanguageMode; busy: boolean; store: TwinStore }) {
  const m = useMessages(TWIN_SET_MESSAGES);
  const state = store.getState();
  const { card, cardState, original } = entry;
  const sides = sidesOf(language);
  const id = original.id;
  const field = 'w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-[13px] leading-snug text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent/25';
  const reading = cardState === 'reading' || cardState === 'unread';
  return (
    <article className="rounded-xl border border-line bg-surface px-4 py-3 shadow-sm" data-twin-card={id} data-card-state={cardState}>
      <header className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-semibold text-ink">
          {index + 1} · {original.source.label}
        </span>
        <span className="rounded-full border border-line px-2 py-0.5 text-[11px] text-ink-muted">MC</span>
        {card.keyPoint && <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] text-accent-ink" data-twin-key-point={card.keyPoint}>{keyPointName(card.keyPoint, language)}</span>}
        {original.source.hasFigure && <FigurePill />}
        <span className="flex-1" />
        {cardState === 'computer' && !busy && (
          <button type="button" className="cursor-pointer text-[12px] text-accent-ink hover:underline" onClick={() => void state.readAgain(id)}>
            {m.readAgain}
          </button>
        )}
      </header>
      {reading ? (
        <p className="text-[12.5px] text-ink-muted" role="status">
          {m.cardReading}
        </p>
      ) : (
        <>
          {cardState === 'computer' && <p className="mb-2 text-[12px] text-warn-ink">{card.keyPoint ? m.cardComputer : m.cardNoKeyPoint}</p>}
          <div className="flex flex-col gap-1.5">
            {sides.map((side) => (
              <textarea
                key={side}
                rows={2}
                value={card.concept[side]}
                aria-label={m.conceptLabel(original.source.label)}
                lang={side === 'zh' ? 'zh-HK' : 'en'}
                onChange={(e) => state.editCard(id, { concept: { ...card.concept, [side]: e.target.value } })}
                className={`${field} resize-y`}
                data-twin-concept={side}
              />
            ))}
          </div>
          {card.traps.length > 0 && (
            <div className="mt-2">
              <div className="mb-1 text-[11.5px] font-medium text-ink-muted">{m.trapsTitle}</div>
              <ul className="flex flex-col gap-1">
                {card.traps.map((trap, t) => (
                  <li key={trap.option} className="flex items-start gap-2">
                    <span className="mt-1.5 w-4 shrink-0 text-[12px] font-semibold text-ink">{letterOf(trap.option)}</span>
                    <input
                      type="text"
                      value={trap.slip[sides[0]] || trap.slip[sides[0] === 'en' ? 'zh' : 'en']}
                      aria-label={m.trapLabel(letterOf(trap.option))}
                      onChange={(e) =>
                        state.editCard(id, { traps: card.traps.map((x, k) => (k === t ? { ...x, slip: { ...x.slip, [sides[0]]: e.target.value } } : x)) })
                      }
                      className={field}
                    />
                  </li>
                ))}
              </ul>
            </div>
          )}
          <label className="mt-2 block text-[11.5px] font-medium text-ink-muted">
            {m.noteLabel}
            <textarea rows={1} value={card.note} onChange={(e) => state.editCard(id, { note: e.target.value })} className={`${field} mt-1 resize-y font-normal`} data-twin-note />
          </label>
        </>
      )}
    </article>
  );
}
