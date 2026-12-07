'use client';

import { useMemo } from 'react';
import { roundCredits } from '@/ai/credits';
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
import type { Finding, Proposal, Skip } from '@/diagramMake/types';
import type { NotDrawable } from '@/diagramRecreate/types';
import { sideOf, type Messages } from '@/i18n/catalogue';
import { useMessages, useUiLanguage } from '@/i18n/language';
import { findFigureBlock } from '@/model/edits';
import { diagramSize, diagramSvg } from '@/render/diagram';
import { useWorksheetStore } from '@/store/worksheetStore';
import { MAKE_MESSAGES } from './messages';
import { useMakeDiagrams, type MakeState } from './makeStore';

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
 * ✦ Make diagrams for this question (k-0764): progress, one card per diagram in the order of work
 * (each with its problems in red or amber, never hidden, and Accept / Accept and edit / Discard),
 * what the reading left alone, Accept all without problems, Stop and Continue.
 */
export function MakeDialog({ hidden = false }: { hidden?: boolean }) {
  const on = useRecreateOn();
  const state = useMakeDiagrams((s) => s.state);
  if (!on || hidden || state.phase === 'idle') return null;
  return <Body state={state} />;
}

function Body({ state }: { state: RunState }) {
  const m = useMessages(MAKE_MESSAGES);
  const store = useMakeDiagrams.getState();
  const { proposals, running, fatal } = state;
  const done = proposals.filter((p) => p.state !== 'waiting' && p.state !== 'running').length;
  const current = proposals.findIndex((p) => p.state === 'running');
  const charged = proposals.reduce((n, p) => n + (p.charged ?? 0), 0);
  const left = proposals.some((p) => p.state === 'notRun' || p.state === 'error');
  const byId = new Map(proposals.map((p) => [p.job.id, p]));
  const cleanCount = proposals.filter((p) => p.state === 'ready' && p.status === 'ok' && (!p.dependsOn || byId.get(p.dependsOn)?.status === 'ok' || byId.get(p.dependsOn)?.state === 'accepted')).length;
  const nothing = !proposals.length;
  return (
    <Dialog
      title={m.heading(state.questionNo)}
      onClose={store.close}
      width={960}
      footer={
        <div className="flex flex-wrap justify-end gap-2" data-print-hide>
          {running ? (
            <Button onClick={store.stop}>{m.stop}</Button>
          ) : (
            <>
              <Button onClick={store.close}>{m.close}</Button>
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
        {nothing ? (
          <p>{m.nothingToMake}</p>
        ) : (
          <p className="text-xs text-ink-muted">{m.intro}</p>
        )}
        {running && (
          <div className="flex flex-col gap-2">
            <p className="flex items-center gap-2" role="status">
              <span aria-hidden className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-accent border-t-transparent" />
              {m.running(Math.max(current, done) + 1, proposals.length)}
            </p>
            <CreditEstimate job={state.job} showLeft={false} />
            <AiStatusChip />
          </div>
        )}
        {fatal && !running && <FatalView state={state} m={m} />}
        {!running && !fatal && left && <p className="text-xs text-ink-muted">{m.stopped}</p>}
        {proposals.map((p) => (
          <Card key={p.job.id} p={p} base={p.dependsOn ? byId.get(p.dependsOn) : undefined} stale={state.stale.includes(p.job.id)} m={m} />
        ))}
        {state.skips.length > 0 && <Skips skips={state.skips} m={m} />}
        {charged > 0 && <p className="text-xs text-ink-muted">{m.usedCredits(String(roundCredits(charged)))}</p>}
        {!nothing && !running && proposals.some((p) => p.state === 'ready') && <p className="text-xs text-ink-muted">{m.closeDrops}</p>}
      </div>
    </Dialog>
  );
}

function FatalView({ state, m }: { state: RunState; m: M }) {
  const store = useMakeDiagrams.getState();
  const error = state.fatal!;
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

function Skips({ skips, m }: { skips: Skip[]; m: M }) {
  const reason = (s: Skip) =>
    s.reason === 'hasModel' ? m.skipHasModel : s.reason === 'noAnswer' ? m.skipNoAnswer : s.reason === 'severalFigures' ? m.skipSeveral : s.reason === 'notDiagram' ? m.skipNotDiagram : m.skipRefused;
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
