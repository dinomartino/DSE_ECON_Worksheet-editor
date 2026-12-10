'use client';

import { useMemo } from 'react';
import type { AiErrorInfo } from '@/ai/types';
import { AiStatusChip } from '@/components/ai/AiStatusChip';
import { CreditEstimate } from '@/components/ai/CreditEstimate';
import { NotesToggle } from '@/components/ai/NotesToggle';
import { errorActions, runErrorAction } from '@/components/ai/errorActions';
import { localizedErrorMessage } from '@/components/ai/errorCopy';
import { PastPaperSheet } from '@/components/pastpapers/PastPaperSheet';
import { PickLine } from '@/components/studio/chat/PickLine';
import { Button } from '@/components/ui';
import { Dialog } from '@/components/ui/Dialog';
import { useMessages } from '@/i18n/language';
import { draftQuestion, lqDraftJob, MARK_CHOICES, type DraftNote, type LqExample } from '@/lqDraft';
import { questionMarks } from '@/model/marks';
import type { PastPaperItem } from '@/pastpapers/pack';
import { useWorksheetStore } from '@/store/worksheetStore';
import { LQ_DRAFT_MESSAGES } from './messages';
import { useLqDraft, type LqDraftState, type Review, type Step } from './lqDraftStore';

type M = ReturnType<typeof useMessages<typeof LQ_DRAFT_MESSAGES>>;

/**
 * ✦ Draft an LQ's dialog (k-0797): ask (what to test, a total if the teacher likes), the three
 * steps as they run, then the question drawn as it will print in its Teacher version (the
 * marking scheme under each part), the AI's key point with the studio's Change, the real LQ it
 * was written like, the notes to read first, and Add to paper (one commit, Undo) / Try again /
 * Change request. Full width and stacked on a phone; 44 px targets on touch.
 */
export function LqDraftDialog() {
  const state = useLqDraft((s) => s.state);
  if (state.phase === 'idle') return null;
  return <Body state={state} />;
}

function Body({ state }: { state: Exclude<LqDraftState, { phase: 'idle' }> }) {
  const m = useMessages(LQ_DRAFT_MESSAGES);
  switch (state.phase) {
    case 'ask':
      return <Ask m={m} />;
    case 'running':
      return <Running step={state.step} m={m} />;
    case 'error':
      return <ErrorView error={state.error} m={m} />;
    case 'failed':
      return <Failed fails={state.fails} m={m} />;
    case 'review':
      return <ReviewView review={state.review} m={m} />;
  }
}

const pill = (on: boolean) =>
  `inline-flex min-h-[36px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg border px-3 text-[13px] transition-colors duration-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:min-h-[44px] ${
    on ? 'border-accent bg-accent-soft font-medium text-accent-ink' : 'border-line bg-surface text-ink hover:border-line-strong hover:bg-surface-hover'
  }`;

function Ask({ m }: { m: M }) {
  const text = useLqDraft((s) => s.text);
  const marks = useLqDraft((s) => s.marks);
  const language = useWorksheetStore((s) => s.mode.language);
  const store = useLqDraft.getState();
  const short = text.trim().length < 3;
  return (
    <Dialog
      title={m.title}
      onClose={store.close}
      width={560}
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <span className="mr-auto flex min-w-0 flex-wrap items-center gap-2">
            <AiStatusChip />
            <CreditEstimate job={lqDraftJob(language === 'bilingual' ? 2 : 1)} />
          </span>
          {/* "Use my notes" by the Draft button (k-0812, u-swv3); nothing when Mentor offers no notes. */}
          <NotesToggle className="mr-2" />
          <Button onClick={store.close}>{m.cancel}</Button>
          <Button variant="primary" disabled={short} onClick={() => void store.run()} data-lq-draft-run>
            {m.draft}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-5" data-print-hide data-testid="lq-draft-ask">
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-ink">{m.askLabel}</span>
          <textarea
            autoFocus
            rows={3}
            value={text}
            placeholder={m.askPlaceholder}
            onChange={(event) => store.setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !short) {
                event.preventDefault();
                void store.run();
              }
            }}
            className="scroll-slim resize-y rounded-lg border border-line bg-surface px-2.5 py-2 text-[14px] leading-relaxed text-ink outline-none transition-colors placeholder:text-ink-subtle focus:border-accent focus:ring-2 focus:ring-accent/25"
          />
          {short && text.trim().length > 0 && <span className="text-[12px] text-warn-ink">{m.askShort}</span>}
        </label>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-[13px] font-medium text-ink">{m.marksLabel}</legend>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={m.marksLabel}>
            <button type="button" role="radio" aria-checked={marks === undefined} title={m.marksAnyTitle} className={pill(marks === undefined)} onClick={() => store.setMarks(undefined)} data-marks="any">
              {m.marksAny}
            </button>
            {MARK_CHOICES.map((n) => (
              <button key={n} type="button" role="radio" aria-checked={marks === n} className={pill(marks === n)} onClick={() => store.setMarks(n)} data-marks={n}>
                {m.marksN(n)}
              </button>
            ))}
          </div>
        </fieldset>
        <p className="text-[12px] leading-snug text-ink-muted">{m.keeps}</p>
      </div>
    </Dialog>
  );
}

const STEPS: Step[] = ['pick', 'examples', 'write'];

function Running({ step, m }: { step: Step; m: M }) {
  const store = useLqDraft.getState();
  const at = STEPS.indexOf(step);
  const label = (s: Step) => (s === 'pick' ? m.stepPick : s === 'examples' ? m.stepExamples : m.stepWrite);
  return (
    <Dialog title={m.title} onClose={store.close} width={460} footer={<Button onClick={store.stop}>{m.stop}</Button>}>
      <div className="flex flex-col gap-3 px-5 py-5" data-print-hide data-testid="lq-draft-running">
        <ol className="flex flex-col gap-2" role="status">
          {STEPS.map((s, i) => (
            <li key={s} className={`flex items-center gap-2 text-sm ${i < at ? 'text-ink-muted' : i === at ? 'text-ink' : 'text-ink-subtle'}`} data-step={s} data-step-state={i < at ? 'done' : i === at ? 'now' : 'next'}>
              {i < at ? (
                <span aria-hidden className="inline-flex h-3 w-3 items-center justify-center text-[11px] text-accent">✓</span>
              ) : i === at ? (
                <span aria-hidden className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-accent border-t-transparent" />
              ) : (
                <span aria-hidden className="inline-block h-3 w-3 rounded-full border border-line-strong" />
              )}
              {label(s)}
            </li>
          ))}
        </ol>
        <AiStatusChip />
      </div>
    </Dialog>
  );
}

function ErrorView({ error, m }: { error: AiErrorInfo; m: M }) {
  const store = useLqDraft.getState();
  const actions = errorActions(error);
  const control = { retry: () => void store.tryAgain(), dismiss: () => store.close() };
  return (
    <Dialog
      title={m.title}
      onClose={store.close}
      width={480}
      footer={
        <>
          <Button onClick={store.back}>{m.changeRequest}</Button>
          {actions.map((action) => (
            <Button key={`${action.kind}${action.label}`} variant={action.kind === 'retry' ? 'primary' : 'default'} onClick={() => runErrorAction(action, error, control)}>
              {action.label}
            </Button>
          ))}
        </>
      }
    >
      <div className="flex flex-col gap-3 px-5 py-5" data-print-hide>
        <p className="text-sm text-danger-ink" role="alert">
          {localizedErrorMessage(error)}
        </p>
        <AiStatusChip />
      </div>
    </Dialog>
  );
}

function Failed({ fails, m }: { fails: string[]; m: M }) {
  const store = useLqDraft.getState();
  return (
    <Dialog
      title={m.title}
      onClose={store.close}
      width={480}
      footer={
        <>
          <Button onClick={store.back}>{m.changeRequest}</Button>
          <Button variant="primary" onClick={() => void store.tryAgain()}>
            {m.tryAgain}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2 px-5 py-5" data-print-hide data-testid="lq-draft-failed">
        <p className="text-sm font-medium text-danger-ink" role="alert">
          {m.failedHead}
        </p>
        <ul className="list-disc pl-5 text-[12.5px] text-ink-muted">
          {fails.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
        <p className="text-[12.5px] text-ink-muted">{m.failedHelp}</p>
      </div>
    </Dialog>
  );
}

function noteText(note: DraftNote, m: M): string {
  switch (note.code) {
    case 'total':
      return `${m.noteTotal}: ${note.detail}`;
    case 'scheme':
      return `${m.noteScheme(note.where ?? '')} (${note.detail.replace(/^[^:]*: /, '')})`;
    case 'noScheme':
      return m.noteNoScheme(note.where ?? '');
    case 'empty':
      return m.noteEmpty(note.where ?? '');
    case 'term':
      return `${m.noteTerm}: ${note.detail}`;
    case 'nearCopy':
      return `${m.noteNearCopy}: ${note.detail}`;
    default:
      return note.detail;
  }
}

function Examples({ examples, m }: { examples: LqExample[]; m: M }) {
  if (!examples.length) return <p className="text-[12px] leading-snug text-ink-muted" data-lq-examples="0">{m.examplesNone}</p>;
  return (
    <div className="flex flex-col gap-1" data-lq-examples={examples.length}>
      <span className="text-[12px] font-medium text-ink">{m.examplesHead(examples.length)}</span>
      <ul className="flex flex-wrap gap-1.5">
        {examples.map((e) => (
          <li key={e.id} className="rounded-md bg-surface-sunken px-2 py-0.5 text-[12px] text-ink-muted" data-lq-example={e.from}>
            <span className="text-ink">{e.from === 'bank' ? m.fromBank : m.fromMine}</span> · {e.label} · {e.marks}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ReviewView({ review, m }: { review: Review; m: M }) {
  const store = useLqDraft.getState();
  const picks = useLqDraft((s) => s.picks);
  const pickedBy = useLqDraft((s) => s.pickedBy);
  const stale = useLqDraft((s) => s.examplesStale);
  const examples = useLqDraft((s) => s.examples);
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const language = useWorksheetStore((s) => s.mode.language);
  const item = useMemo((): PastPaperItem => {
    const question = draftQuestion(review.draft, { keyPoint: picks[0]?.code, answerSpace: false });
    return {
      topicId: '',
      docId: worksheet.id,
      question,
      source: { exam: 'other', tag: '' },
      provenance: { en: '', zh: '' },
      excerpt: { en: '', zh: '' },
      searchText: '',
      marks: questionMarks(question),
    };
    // The picks only tag the question; the drawing does not change with them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [review.draft, worksheet.id]);
  const added = review.added;
  return (
    <Dialog
      title={m.title}
      onClose={store.close}
      width={860}
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <Button className="mr-auto" variant="subtle" onClick={store.back}>
            {m.changeRequest}
          </Button>
          {added ? (
            <>
              <span className="text-[13px] text-ink-muted" data-lq-added>
                ✓ {m.added}
              </span>
              {added.undo.live() && <Button onClick={store.undo}>{m.undo}</Button>}
              <Button variant="primary" onClick={store.close}>
                {m.done}
              </Button>
            </>
          ) : (
            <>
              <Button onClick={() => void store.tryAgain()} data-lq-draft-again>
                {m.tryAgain}
              </Button>
              <Button variant="primary" onClick={store.add} data-lq-draft-add>
                {m.add}
              </Button>
            </>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-3 px-4 py-4 sm:px-5" data-print-hide data-testid="lq-draft-review">
        <div className="text-[13px]">
          <PickLine picks={picks} by={pickedBy} language={language} editable={!added} onChange={store.changePick} />
          {stale && <span className="mt-1 block text-[12px] text-accent-ink" data-lq-pick-stale>{m.changedPick}</span>}
        </div>
        <Examples examples={examples} m={m} />
        {review.grounded ? (
          <p className="text-[12px] leading-snug text-ink-subtle" data-grounded={review.grounded} title={m.groundedTitle}>
            {m.groundedInNotes(review.grounded)}
          </p>
        ) : null}
        {review.notes.length > 0 && (
          <div className="rounded-lg bg-warn-soft px-3 py-2" data-lq-notes={review.notes.length}>
            <span className="text-[12.5px] font-medium text-warn-ink">{m.notesHead}</span>
            <ul className="mt-1 list-disc pl-5 text-[12.5px] leading-snug text-ink">
              {review.notes.map((note, i) => (
                <li key={`${note.code}${i}`} data-lq-note={note.code}>
                  {noteText(note, m)}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="overflow-hidden rounded-xl border border-line bg-white px-2 pt-1" data-lq-draft-sheet>
          <PastPaperSheet item={item} doc={worksheet} language={language} scheme eager />
        </div>
        <p className="text-[12px] leading-snug text-ink-muted">
          {m.teacherVersion} {m.aiMade}
        </p>
      </div>
    </Dialog>
  );
}
