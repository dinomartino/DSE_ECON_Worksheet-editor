'use client';

import { useMemo } from 'react';
import { addJobs, creditsFor, roundCredits } from '@/ai/credits';
import type { AiErrorInfo } from '@/ai/types';
import { AiStatusChip } from '@/components/ai/AiStatusChip';
import { CreditEstimate } from '@/components/ai/CreditEstimate';
import { errorActions, runErrorAction } from '@/components/ai/errorActions';
import { localizedErrorMessage } from '@/components/ai/errorCopy';
import { noteText } from '@/components/diagramAnswer/DrawAnswerDialog';
import { DRAW_ANSWER_MESSAGES } from '@/components/diagramAnswer/messages';
import { issueText } from '@/components/diagramRecreate/RecreateDialog';
import { RECREATE_MESSAGES } from '@/components/diagramRecreate/messages';
import { useRecreateOn } from '@/components/diagramRecreate/useRecreateOn';
import { Button } from '@/components/ui';
import { Dialog } from '@/components/ui/Dialog';
import { formatCredits } from '@/components/settings/sections/aiSection/MentorAccountCard';
import { groupOf, type JobGroup } from '@/diagramMake/run';
import type { Finding, Proposal, Skip } from '@/diagramMake/types';
import type { NotDrawable } from '@/diagramRecreate/types';
import { sideOf, type Messages } from '@/i18n/catalogue';
import { useMessages, useUiLanguage } from '@/i18n/language';
import { findFigureBlock } from '@/model/edits';
import { diagramSize, diagramSvg } from '@/render/diagram';
import { useAiStatus } from '@/settings/aiSettings';
import { useMentorAccount } from '@/settings/mentorAccount';
import { useWorksheetStore } from '@/store/worksheetStore';
import type { QuestionRun } from './keptProposals';
import { MAKE_MESSAGES } from './messages';
import { useMakeDiagrams, type Confirm, type ConfirmRow, type MakeState } from './makeStore';

type M = Messages<typeof MAKE_MESSAGES>;
type Side = 'en' | 'zh';
type RunState = Extract<MakeState, { phase: 'run' }>;

const NOT_DRAWN: Record<NotDrawable, keyof Messages<typeof RECREATE_MESSAGES>> = {
  photo: 'notPhoto',
  table: 'notTable',
  text: 'notText',
  notEconomics: 'notEconomics',
  notSupported: 'notSupported',
};

/**
 * ✦ Make diagrams (k-0764). One question: progress, one card per diagram in the order of work
 * (each with its problems in red or amber, never hidden, and Accept / Accept and edit / Discard),
 * what the reading left alone, Accept all without problems, Stop and Continue. The whole paper
 * (step 2): the confirm list first (untick to leave a question out, the estimate, a warning when
 * the credits may not cover it), then the grouped run with Stop, then one row per question with
 * what is left to review, each opening that question's cards.
 */
export function MakeDialog({ hidden = false }: { hidden?: boolean }) {
  const on = useRecreateOn();
  const state = useMakeDiagrams((s) => s.state);
  const view = useMakeDiagrams((s) => s.view);
  if (!on || hidden || !view) return null;
  if (view.kind === 'paper') return view.step === 'confirm' ? <ConfirmBody /> : <PaperBody />;
  if (state.phase === 'idle') return null;
  return <Body state={state} />;
}

function Body({ state }: { state: RunState }) {
  const m = useMessages(MAKE_MESSAGES);
  const store = useMakeDiagrams.getState();
  const fromPaper = useMakeDiagrams((s) => s.batch?.scope === 'paper' && s.batch.questionIds.includes(state.questionId));
  const { proposals, running, fatal } = state;
  const done = proposals.filter((p) => p.state !== 'waiting' && p.state !== 'running').length;
  const current = proposals.findIndex((p) => p.state === 'running');
  const charged = proposals.reduce((n, p) => n + (p.charged ?? 0), 0);
  const left = proposals.some((p) => p.state === 'notRun' || p.state === 'error');
  const byId = new Map(proposals.map((p) => [p.job.id, p]));
  const cleanCount = proposals.filter((p) => p.state === 'ready' && p.status === 'ok' && (!p.dependsOn || byId.get(p.dependsOn)?.status === 'ok' || byId.get(p.dependsOn)?.state === 'accepted')).length;
  const undecidedCount = proposals.filter((p) => p.state === 'ready').length;
  const nothing = !proposals.length;
  return (
    <Dialog
      title={m.heading(state.questionNo)}
      onClose={store.close}
      width={960}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2" data-print-hide>
          {fromPaper && !running && (
            <Button className="mr-auto" onClick={store.backToPaper}>
              {m.allQuestions}
            </Button>
          )}
          {running ? (
            <Button onClick={store.stop}>{m.stop}</Button>
          ) : (
            <>
              <Button onClick={store.close}>{m.close}</Button>
              {undecidedCount > 0 && <Button onClick={store.discardRest}>{m.discardRest}</Button>}
              {left && <Button onClick={store.continueRun}>{m.continueRun}</Button>}
              {cleanCount > 0 && (
                <Button variant="primary" onClick={store.acceptAll}>
                  {m.acceptAll(cleanCount)}
                </Button>
              )}
            </>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-4 text-sm text-ink" data-print-hide data-testid="make-diagrams">
        {nothing ? <p>{m.nothingToMake}</p> : <p className="text-xs text-ink-muted">{m.intro}</p>}
        {running && (
          <div className="flex flex-col gap-2">
            <Working text={m.running(Math.max(current, done) + 1, proposals.length)} />
            <CreditEstimate job={state.job} showLeft={false} />
            <AiStatusChip />
          </div>
        )}
        {fatal && !running && <FatalView error={fatal} m={m} />}
        {!running && !fatal && left && <p className="text-xs text-ink-muted">{m.stopped}</p>}
        {proposals.map((p) => (
          <Card key={p.job.id} p={p} base={p.dependsOn ? byId.get(p.dependsOn) : undefined} stale={state.stale.includes(p.job.id)} m={m} />
        ))}
        {state.skips.length > 0 && <Skips skips={state.skips} m={m} />}
        {charged > 0 && <p className="text-xs text-ink-muted">{m.usedCredits(String(roundCredits(charged)))}</p>}
        {!nothing && !running && undecidedCount > 0 && <p className="text-xs text-ink-muted">{m.keptNote}</p>}
      </div>
    </Dialog>
  );
}

function Working({ text }: { text: string }) {
  return (
    <p className="flex items-center gap-2" role="status">
      <span aria-hidden className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-accent border-t-transparent" />
      {text}
    </p>
  );
}

function FatalView({ error, m }: { error: AiErrorInfo; m: M }) {
  const store = useMakeDiagrams.getState();
  const actions = errorActions(error);
  const control = { retry: () => store.continueRun(), dismiss: () => store.close() };
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-danger-ink" role="alert">
        {localizedErrorMessage(error)}
      </p>
      <p className="text-xs text-ink-muted">{m.continueHint}</p>
      <div className="flex flex-wrap gap-2">
        {actions.map((action) => (
          <Button key={`${action.kind}${action.label}`} onClick={() => runErrorAction(action, error, control)}>
            {action.label}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** "2 pictures to turn into diagrams · 1 missing figure · 3 answer diagrams". */
function countsLine(counts: Record<JobGroup, number>, m: M): string {
  return [counts.pictures && m.countPictures(counts.pictures), counts.figures && m.countFigures(counts.figures), counts.answers && m.countAnswers(counts.answers)].filter(Boolean).join(' · ');
}

const sum = (rows: readonly ConfirmRow[]): Record<JobGroup, number> =>
  rows.reduce((a, r) => ({ pictures: a.pictures + r.counts.pictures, figures: a.figures + r.counts.figures, answers: a.answers + r.counts.answers }), { pictures: 0, figures: 0, answers: 0 });

/** The whole paper, before anything is sent: which questions, what each needs, and about what it costs. */
function ConfirmBody() {
  const m = useMessages(MAKE_MESSAGES);
  const lang = useUiLanguage();
  const store = useMakeDiagrams.getState();
  const confirm = useMakeDiagrams((s) => s.confirm);
  const status = useAiStatus();
  const mentor = useMentorAccount();
  if (!confirm) return null;
  const ticked = confirm.rows.filter((r) => r.ticked);
  const jobs = ticked.flatMap((r) => (r.job ? [r.job] : []));
  const total = jobs.length ? addJobs(...jobs) : null;
  // "May cover about 3 of the 6": the ticked questions in paper order, until the credits run out.
  let cover: { credits: string; k: number } | null = null;
  if (status.provider === 'mentor' && mentor.kind === 'signedIn' && mentor.account && total) {
    const account = mentor.account;
    const all = creditsFor(total, account);
    if (all !== null && all > account.credits) {
      let spent = 0;
      let k = 0;
      for (const r of ticked) {
        spent += (r.job && creditsFor(r.job, account)) || 0;
        if (spent > account.credits) break;
        k += 1;
      }
      cover = { credits: formatCredits(account.credits, lang), k };
    }
  }
  const nothing = !confirm.rows.length;
  return (
    <Dialog
      title={m.paperHeading}
      onClose={store.close}
      width={760}
      footer={
        <div className="flex flex-wrap justify-end gap-2" data-print-hide>
          <Button onClick={store.close}>{m.close}</Button>
          {!nothing && (
            <Button variant="primary" disabled={!ticked.length} onClick={store.runPaper}>
              {m.makeIn(ticked.length)}
            </Button>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-4 text-sm text-ink" data-print-hide data-testid="make-diagrams-paper" data-step="confirm">
        {nothing ? (
          <p>{m.paperNothing}</p>
        ) : (
          <div className="flex flex-col gap-1">
            <p>
              {m.paperSummary(ticked.length, confirm.total)} {countsLine(sum(ticked), m)}
            </p>
            <CreditEstimate job={total} />
            {cover && <p className="text-xs text-warn-ink">{m.mayCover(cover.credits, cover.k, ticked.length)}</p>}
            <p className="text-xs text-ink-muted">{m.untickHint}</p>
          </div>
        )}
        {!nothing && (
          <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-surface">
            {confirm.rows.map((r) => (
              <li key={r.questionId} className="flex flex-wrap items-start gap-3 px-4 py-3" data-testid="make-confirm-row">
                <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                  <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]" checked={r.ticked} onChange={(e) => store.tick(r.questionId, e.currentTarget.checked)} />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="font-sans font-medium">{m.questionLabel(r.questionNo)}</span>
                    <span className="text-xs text-ink-muted">{countsLine(r.counts, m)}</span>
                    {r.ticked && <CreditEstimate job={r.job} showLeft={false} />}
                    {r.kept > 0 && <span className="text-xs text-warn-ink">{m.keptRow(r.kept)}</span>}
                  </span>
                </label>
                {r.kept > 0 && <Button onClick={() => store.openQuestion(r.questionId)}>{m.open}</Button>}
              </li>
            ))}
          </ul>
        )}
        {confirm.skipped.length > 0 && <SkippedQuestions skipped={confirm.skipped} m={m} />}
      </div>
    </Dialog>
  );
}

/** The whole paper's run: the group in progress, then a row per question with what is left to review. */
function PaperBody() {
  const m = useMessages(MAKE_MESSAGES);
  const store = useMakeDiagrams.getState();
  const batch = useMakeDiagrams((s) => s.batch);
  const runs = useMakeDiagrams((s) => s.runs);
  const confirm = useMakeDiagrams((s) => s.confirm);
  if (!batch) return null;
  const questions = batch.questionIds.flatMap((id) => (runs[id] ? [runs[id]] : []));
  const all = questions.flatMap((r) => r.proposals);
  const inRun = new Set(batch.jobIds);
  const runProposals = all.filter((p) => inRun.has(p.job.id));
  const current = runProposals.find((p) => p.state === 'running');
  const byId = new Map(all.map((p) => [p.job.id, p]));
  const cleanCount = all.filter((p) => p.state === 'ready' && p.status === 'ok' && (!p.dependsOn || byId.get(p.dependsOn)?.status === 'ok' || byId.get(p.dependsOn)?.state === 'accepted')).length;
  const undecidedCount = all.filter((p) => p.state === 'ready').length;
  const left = all.some((p) => p.state === 'notRun' || p.state === 'error');
  const charged = all.reduce((n, p) => n + (p.charged ?? 0), 0);
  let progress = '';
  if (batch.running) {
    const group = groupOf((current ?? runProposals.find((p) => p.state === 'waiting') ?? runProposals[0]).job);
    const inGroup = runProposals.filter((p) => groupOf(p.job) === group);
    const doneInGroup = inGroup.filter((p) => p.state !== 'waiting' && p.state !== 'running').length;
    const text = group === 'pictures' ? m.groupPictures : group === 'figures' ? m.groupFigures : m.groupAnswers;
    progress = text(Math.min(doneInGroup + 1, inGroup.length), inGroup.length);
  }
  return (
    <Dialog
      title={m.paperHeading}
      onClose={store.close}
      width={760}
      footer={
        <div className="flex flex-wrap justify-end gap-2" data-print-hide>
          {batch.running ? (
            <Button onClick={store.stop}>{m.stop}</Button>
          ) : (
            <>
              <Button onClick={store.close}>{m.close}</Button>
              {undecidedCount > 0 && <Button onClick={store.discardRest}>{m.discardRest}</Button>}
              {left && <Button onClick={store.continueRun}>{m.continueRun}</Button>}
              {cleanCount > 0 && (
                <Button variant="primary" onClick={store.acceptAll}>
                  {m.acceptAll(cleanCount)}
                </Button>
              )}
            </>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-4 text-sm text-ink" data-print-hide data-testid="make-diagrams-paper" data-step="run">
        {batch.running && (
          <div className="flex flex-col gap-2">
            <Working text={progress} />
            <p className="text-xs text-ink-muted">{m.groupNote}</p>
            <CreditEstimate job={batch.job} showLeft={false} />
            <AiStatusChip />
          </div>
        )}
        {batch.fatal && !batch.running && <FatalView error={batch.fatal} m={m} />}
        {!batch.running && !batch.fatal && left && <p className="text-xs text-ink-muted">{m.stopped}</p>}
        <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-surface">
          {questions.map((r) => (
            <QuestionRow key={r.questionId} run={r} running={batch.running} m={m} />
          ))}
        </ul>
        {confirm && confirm.skipped.length > 0 && <SkippedQuestions skipped={confirm.skipped} m={m} />}
        {charged > 0 && <p className="text-xs text-ink-muted">{m.usedCredits(String(roundCredits(charged)))}</p>}
        {!batch.running && undecidedCount > 0 && <p className="text-xs text-ink-muted">{m.keptNote}</p>}
      </div>
    </Dialog>
  );
}

/** "Question 3 · 2 to review · 1 not drawn · Open". A question opens once nothing of it is still being made. */
function QuestionRow({ run, running, m }: { run: QuestionRun; running: boolean; m: M }) {
  const store = useMakeDiagrams.getState();
  const ps = run.proposals;
  const count = (fn: (p: Proposal) => boolean) => ps.filter(fn).length;
  const busy = ps.some((p) => p.state === 'running');
  const waiting = ps.some((p) => p.state === 'waiting');
  const review = count((p) => p.state === 'ready');
  const notDrawn = count((p) => p.state === 'notDrawn');
  const notMade = count((p) => p.state === 'notRun' || p.state === 'error');
  const bits = busy
    ? [m.rowWorking]
    : waiting && running
      ? [m.rowWaiting]
      : [review && m.rowToReview(review), notDrawn && m.rowNotDrawn(notDrawn), notMade && m.rowLeft(notMade)].filter((x): x is string => Boolean(x));
  const finished = !busy && !(waiting && running);
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3" data-testid="make-question-row" data-question={run.questionId}>
      <span className="font-sans font-medium">{m.questionLabel(run.questionNo)}</span>
      <span className={`text-xs ${review ? 'text-accent-ink' : 'text-ink-muted'}`}>{bits.length ? bits.join(' · ') : m.rowDone}</span>
      {finished && ps.length > 0 && (
        <Button className="ml-auto" onClick={() => store.openQuestion(run.questionId)}>
          {m.open}
        </Button>
      )}
    </li>
  );
}

function SkippedQuestions({ skipped, m }: { skipped: Confirm['skipped']; m: M }) {
  return (
    <section className="flex flex-col gap-1">
      <h3 className="font-sans text-xs font-medium text-ink-muted">{m.leftAlone}</h3>
      <ul className="flex flex-col gap-1 text-xs text-ink-muted" data-testid="make-skipped-questions">
        {skipped.flatMap((q) =>
          q.skips.map((s, i) => (
            <li key={`${q.questionId}${i}`}>
              {m.questionLabel(q.questionNo)} · {s.part ? m.partOf(s.part) : m.wholeQuestion} {skipReason(s, m)}
            </li>
          )),
        )}
      </ul>
    </section>
  );
}

/** "Picture → editable diagram · Part (b)". */
function kindLine(p: Proposal, m: M): string {
  const job = p.job;
  const what =
    job.kind === 'recreate'
      ? job.inAnswer
        ? m.kindRecreateAnswer
        : m.kindRecreate
      : job.kind === 'figure'
        ? m.kindFigure(job.label)
        : job.kind === 'model'
          ? m.kindModel
          : job.mode === 'copy'
            ? m.kindAnswerCopy
            : m.kindAnswer;
  return `${what} · ${job.part ? m.partOf(job.part) : m.wholeQuestion}`;
}

function Card({ p, base, stale, m }: { p: Proposal; base?: Proposal; stale: boolean; m: M }) {
  const store = useMakeDiagrams.getState();
  const side = sideOf(useUiLanguage());
  const failed = p.status === 'failed';
  const needsBase = base && base.state === 'ready';
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-line bg-surface px-4 py-3" data-testid="make-card" data-state={p.state}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-sans text-sm font-medium text-ink">{kindLine(p, m)}</h3>
        <StateTag p={p} m={m} />
      </header>
      {p.state === 'ready' && p.block && <Preview p={p} m={m} />}
      {p.state === 'notDrawn' && <NotDrawn p={p} m={m} side={side} />}
      {p.state === 'error' && p.error && <p className="text-xs text-danger-ink">{localizedErrorMessage(p.error)}</p>}
      {p.dependsOn && p.state === 'ready' && <p className="text-xs text-ink-muted">{m.drawnOn}</p>}
      {p.state === 'ready' && failed && <p className="rounded-lg bg-danger-soft px-3 py-2 text-xs text-danger-ink">{m.failedNote}</p>}
      {p.state === 'ready' && <Findings findings={p.findings} m={m} side={side} />}
      {stale && <p className="rounded-lg bg-warn-soft px-3 py-2 text-xs text-warn-ink">{m.stale}</p>}
      {p.charged !== undefined && <p className="text-xs text-ink-muted">{m.usedCredits(String(roundCredits(p.charged)))}</p>}
      {p.state === 'ready' && (
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={() => store.discard(p.job.id)}>{m.discard}</Button>
          <Button variant={failed ? 'primary' : undefined} onClick={() => store.accept(p.job.id, true)}>
            {m.acceptEdit}
          </Button>
          {!failed && (
            <Button variant="primary" onClick={() => store.accept(p.job.id)}>
              {needsBase ? m.acceptWithBase : m.accept}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

function StateTag({ p, m }: { p: Proposal; m: M }) {
  const text = p.state === 'waiting' ? m.waiting : p.state === 'running' ? m.working : p.state === 'notRun' ? m.notRun : p.state === 'accepted' ? m.accepted : p.state === 'discarded' ? m.discarded : '';
  if (!text) return null;
  return <span className="font-sans text-xs text-ink-muted">{text}</span>;
}

/** The picture beside its copy for a recreate; the diagram (answer layer in red) otherwise. */
function Preview({ p, m }: { p: Proposal; m: M }) {
  const language = useWorksheetStore((s) => s.mode.language);
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const block = p.block!;
  const width = Math.max(block.widthPx, 320);
  const svg = useMemo(() => diagramSvg(block.diagram, { ...diagramSize(block.diagram, width, language), language, answers: 'show' }), [block.diagram, width, language]);
  const picture = p.job.kind === 'recreate' ? findFigureBlock(worksheet, p.job.pictureId) : null;
  const diagram = <div className="flex items-center justify-center rounded-lg border border-line bg-white p-2 [&_svg]:h-auto [&_svg]:max-h-[40vh] [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />;
  if (picture?.kind !== 'image') return <div className="max-w-[520px]">{diagram}</div>;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <figure className="flex flex-col gap-1">
        <figcaption className="text-xs font-medium text-ink-muted">{m.picture}</figcaption>
        <div className="flex items-center justify-center rounded-lg border border-line bg-white p-2">
          <span
            aria-hidden
            className="block w-full max-w-[420px] bg-white bg-contain bg-center bg-no-repeat"
            style={{ backgroundImage: `url("${picture.src}")`, aspectRatio: `1 / ${picture.heightPx / picture.widthPx || 0.75}` }}
          />
        </div>
      </figure>
      {diagram}
    </div>
  );
}

function findingText(f: Finding, m: M, side: Side, rm: Messages<typeof RECREATE_MESSAGES>, dm: Messages<typeof DRAW_ANSWER_MESSAGES>): string {
  switch (f.from) {
    case 'recreate':
      return issueText(f.issue, rm, side);
    case 'answer':
      return noteText(f.note, dm, side);
    case 'diagram':
      // The diagram maker's checks speak English (for the model): the English interface adds it.
      return side === 'en' ? `${m.drawingCheck} (${f.issue.text})` : m.drawingCheck;
    case 'make':
      if (f.code === 'drawnWhole') return m.drawnWhole;
      if (f.code === 'noLayer') return m.noLayer;
      if (f.code === 'completed') return m.completed;
      if (f.code === 'offLras') return m.offLras;
      if (f.code === 'labelTwice') return m.labelTwice(f.vars?.names ?? '');
      if (f.code === 'labelMissing') return m.labelMissing(f.vars?.names ?? '');
      if (f.code === 'direction') return m.direction(f.vars?.name ?? '', f.vars?.sentence ?? '');
      return m.drawingCheck;
  }
}

function Findings({ findings, m, side }: { findings: Finding[]; m: M; side: Side }) {
  const rm = useMessages(RECREATE_MESSAGES);
  const dm = useMessages(DRAW_ANSWER_MESSAGES);
  if (!findings.length) return <p className="text-xs text-ink-muted">{m.allGood}</p>;
  return (
    <ul className="flex flex-col gap-1" role="alert">
      {findings.map((f, i) => (
        <li key={i} className={`rounded-lg px-3 py-2 text-xs ${f.level === 'error' ? 'bg-danger-soft text-danger-ink' : 'bg-warn-soft text-warn-ink'}`}>
          {findingText(f, m, side, rm, dm)}
        </li>
      ))}
    </ul>
  );
}

function NotDrawn({ p, m, side }: { p: Proposal; m: M; side: Side }) {
  const rm = useMessages(RECREATE_MESSAGES);
  const why = p.why;
  let text = '';
  if (why?.kind === 'picture') {
    const reason = why.drawable === 'empty' ? m.pictureEmpty : (rm[NOT_DRAWN[why.drawable]] as string);
    const what = why.what ? (side === 'zh' && why.what.zh ? why.what.zh : why.what.en) : '';
    text = `${m.notDrawnPicture(reason)}${what ? ` (${what})` : ''}`;
  } else if (why?.kind === 'nothing') text = m.notDrawnNothing;
  else if (why?.kind === 'noFigure') text = m.notDrawnNoFigure;
  else if (why?.kind === 'unsupportedKind') text = m.notDrawnUnsupported;
  else if (why?.kind === 'noVision') text = m.notDrawnVision;
  else text = m.notDrawnBase;
  const hand = p.job.kind === 'model' || p.job.kind === 'answer';
  return (
    <div className="flex flex-col gap-1 text-xs text-ink-muted">
      <p>{text}</p>
      {hand && why?.kind !== 'nothing' && <p>{m.handTool}</p>}
    </div>
  );
}

const skipReason = (s: Skip, m: M): string =>
  s.reason === 'hasModel' ? m.skipHasModel : s.reason === 'noAnswer' ? m.skipNoAnswer : s.reason === 'severalFigures' ? m.skipSeveral : s.reason === 'notDiagram' ? m.skipNotDiagram : s.reason === 'blankAxes' ? m.skipBlankAxes : m.skipRefused;

function Skips({ skips, m }: { skips: Skip[]; m: M }) {
  const reason = (s: Skip) => skipReason(s, m);
  return (
    <section className="flex flex-col gap-1">
      <h3 className="font-sans text-xs font-medium text-ink-muted">{m.leftAlone}</h3>
      <ul className="flex flex-col gap-1 text-xs text-ink-muted" data-testid="make-skips">
        {skips.map((s, i) => (
          <li key={i}>
            {s.part ? m.partOf(s.part) : m.wholeQuestion} {reason(s)}
          </li>
        ))}
      </ul>
    </section>
  );
}
