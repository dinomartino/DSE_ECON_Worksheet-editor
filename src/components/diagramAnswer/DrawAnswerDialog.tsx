'use client';

import { useMemo } from 'react';
import { roundCredits } from '@/ai/credits';
import type { AiErrorInfo } from '@/ai/types';
import { AiStatusChip } from '@/components/ai/AiStatusChip';
import { errorActions, runErrorAction } from '@/components/ai/errorActions';
import { localizedErrorMessage } from '@/components/ai/errorCopy';
import { modelText } from '@/components/editor/diagramEditing.messages';
import { Button } from '@/components/ui';
import { Dialog } from '@/components/ui/Dialog';
import type { Diagram } from '@/model/diagram';
import { findDiagramBlock } from '@/model/edits';
import { diagramSize, diagramSvg } from '@/render/diagram';
import { sideOf, type Messages } from '@/i18n/catalogue';
import { useMessages, useUiLanguage } from '@/i18n/language';
import { STEP_PRESETS, type NoteValue, type Step, type StepNote, type StepOutcome } from '@/diagramAnswer/types';
import { shadePreset } from '@/model/diagramPresets';
import { useWorksheetStore } from '@/store/worksheetStore';
import { useStudioTrial } from '@/questionStudio/trial';
import { DRAW_ANSWER_MESSAGES } from './messages';
import { useDrawAnswer, type DrawAnswerState, type RefuseReason } from './drawAnswerStore';

type M = Messages<typeof DRAW_ANSWER_MESSAGES>;
type Side = 'en' | 'zh';

/** A value inside a note in the interface language; preset names through the diagram editor's table. */
const valueOf = (value: NoteValue | undefined, side: Side): string => (value === undefined ? '' : typeof value === 'string' ? value : value[side]);

/** "Q_1" → "Q1": the model's subscript marks are not for reading. */
const shown = (name: string) => name.replace(/_\{([^}]*)\}/g, '$1').replace(/_/g, '');

export function noteText(note: StepNote, m: M, side: Side): string {
  const v = (key: string) => shown(valueOf(note.vars[key], side));
  const preset = () => modelText(valueOf(note.vars.preset, 'en'), side);
  switch (note.code) {
    case 'unknownName': return m.noteUnknownName(v('name'));
    case 'noCrossing': return m.noteNoCrossing(v('a'), v('b'));
    case 'offPlot': return m.noteOffPlot(v('name'));
    case 'sameLine': return m.noteSameLine(v('name'), v('other'));
    case 'already': return m.noteAlready(note.vars.preset !== undefined ? preset() : v('what'));
    case 'direction': return m.noteDirection(valueOf(note.vars.sentence, side));
    case 'presetBlocked': return m.notePresetBlocked(preset());
    case 'presetAmbiguous': return m.notePresetAmbiguous(preset());
    case 'noMove': return m.noteNoMove(v('a'), v('b'));
    case 'priceClaim': return m.notePriceClaim(v('said'));
    case 'quantityClaim': return m.noteQuantityClaim(v('said'));
    case 'labelMissing': return m.noteLabelMissing(v('names'));
    case 'layoutClipped': return m.noteLayoutClipped;
    case 'layoutNameAway': return m.noteLayoutNameAway;
    case 'layoutNamesTouch': return m.noteLayoutNamesTouch;
    case 'studentChanged': return m.noteStudentChanged;
    case 'badStep': return m.noteBadStep;
  }
}

export function stepText(step: Step, m: M, side: Side): string {
  const word = (en: string, zh: string) => shown(side === 'zh' && zh.trim() ? zh : en);
  switch (step.op) {
    case 'shift': return m.stepShift(shown(step.curve), shown(step.label) || '…', step.dir);
    case 'meet': return m.stepMeet(shown(step.label || [step.yTick, step.xTick].filter(Boolean).join(', ')), shown(step.a), shown(step.b)).replace(/^ /, '');
    case 'line': return (step.kind === 'level' ? m.stepLevel : m.stepVertical)(shown(step.label), step.side, shown(step.of));
    case 'shade': return m.stepShade(modelText(SHADE_NAME[step.preset] ?? step.preset, side));
    case 'bracket': return m.stepBracket(word(step.label, step.labelZh), shown(step.a), shown(step.b));
    case 'change': return m.stepChange(shown(step.a), shown(step.b));
    case 'label': return m.stepLabel(word(step.label, step.labelZh), shown(step.of));
  }
}

const SHADE_NAME: Record<string, string> = Object.fromEntries(STEP_PRESETS.map((id) => [id, shadePreset(id).name]));

const REFUSE_KEY: Record<RefuseReason, keyof M> = {
  hasAnswerDiagram: 'hasAnswerDiagram',
  noDiagram: 'noDiagram',
  noAnswer: 'noAnswer',
  unsupportedKind: 'unsupportedKind',
  inAnswer: 'unsupportedKind',
  gone: 'gone',
};

/** The proposal as it will print in the Teacher version, its new curves dashed while it is only a proposal. */
function previewSvg(diagram: Diagram, added: ReadonlySet<string>, language: 'en' | 'zh' | 'bilingual', width: number): string {
  const marked: Diagram = { ...diagram, curves: diagram.curves.map((c) => (added.has(c.id) ? { ...c, stroke: 'dashed' as const } : c)) };
  const size = diagramSize(marked, width, language);
  return diagramSvg(marked, { ...size, language, answers: 'show' });
}

/**
 * ✦ Draw the answer's dialog (k-0654): picks, progress, the proposal (the drawing in red,
 * a list of steps each with the sentence it came from, problems in red, never hidden),
 * Accept / Accept and edit / Discard. Esc and a click outside discard (k-0528).
 */
export function DrawAnswerDialog() {
  const on = useStudioTrial();
  const state = useDrawAnswer((s) => s.state);
  if (!on || state.phase === 'idle') return null;
  return <DrawAnswerBody state={state} />;
}

function DrawAnswerBody({ state }: { state: Exclude<DrawAnswerState, { phase: 'idle' }> }) {
  const m = useMessages(DRAW_ANSWER_MESSAGES);
  const side = sideOf(useUiLanguage());
  const store = useDrawAnswer.getState();
  const discard = store.discard;
  const close = (
    <Button variant="primary" onClick={discard}>
      {m.close}
    </Button>
  );
  const title = 'label' in state && state.label ? m.proposalFor(state.label) : m.proposalHeading;

  switch (state.phase) {
    case 'running':
      return (
        <Dialog title={title} onClose={discard} width={460} footer={<Button onClick={discard}>{m.cancel}</Button>}>
          <div className="flex flex-col gap-3 px-5 py-5" data-print-hide>
            <p className="flex items-center gap-2 text-sm text-ink" role="status">
              <span aria-hidden className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-accent border-t-transparent" />
              {m.running}
            </p>
            <AiStatusChip />
          </div>
        </Dialog>
      );
    case 'pickPart':
      return (
        <Dialog title={m.pickPart} onClose={discard} width={420}>
          <div className="flex flex-wrap gap-2 px-5 py-5" data-print-hide>
            {state.leaves.map((leaf) => (
              <Button key={`${leaf.ref.partId}/${leaf.ref.subPartId}`} size="lg" onClick={() => store.pickPart(leaf.ref)}>
                {leaf.label || m.wholeQuestion}
              </Button>
            ))}
          </div>
        </Dialog>
      );
    case 'pickDiagram':
      return <PickDiagram blockIds={state.blockIds} m={m} onClose={discard} />;
    case 'refused':
      return (
        <Dialog title={m.proposalHeading} onClose={discard} width={460} footer={close}>
          <p className="px-5 py-5 text-sm text-ink">{m[REFUSE_KEY[state.reason]] as string}</p>
        </Dialog>
      );
    case 'stale':
      return (
        <Dialog title={m.proposalHeading} onClose={discard} width={460} footer={close}>
          <p className="px-5 py-5 text-sm text-ink">{m.staleDropped}</p>
        </Dialog>
      );
    case 'empty':
      return (
        <Dialog title={m.proposalHeading} onClose={discard} width={520} footer={close}>
          <div className="flex flex-col gap-3 px-5 py-5 text-sm text-ink">
            <p>{m.nothingToDraw}</p>
            <Skipped skipped={state.reply.skipped} pieces={state.pieces} m={m} />
          </div>
        </Dialog>
      );
    case 'error':
      return <ErrorView error={state.error} title={title} m={m} />;
    case 'proposal':
      return <Proposal state={state} title={title} m={m} side={side} />;
  }
}

function PickDiagram({ blockIds, m, onClose }: { blockIds: string[]; m: M; onClose: () => void }) {
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const language = useWorksheetStore((s) => s.mode.language);
  const cards = useMemo(
    () =>
      blockIds.flatMap((id) => {
        const block = findDiagramBlock(worksheet, id);
        if (!block) return [];
        const size = diagramSize(block.diagram, 200, language);
        return [{ id, svg: diagramSvg(block.diagram, { ...size, language, answers: 'hide' }) }];
      }),
    [blockIds, worksheet, language],
  );
  return (
    <Dialog title={m.pickDiagram} onClose={onClose} width={560}>
      <div className="grid grid-cols-2 gap-3 px-5 py-5" data-print-hide>
        {cards.map((card, i) => (
          <button
            key={card.id}
            type="button"
            onClick={() => useDrawAnswer.getState().pickDiagram(card.id)}
            className="flex flex-col items-center gap-2 rounded-lg border border-line bg-white p-3 hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <span className="[&_svg]:h-auto [&_svg]:max-w-full" dangerouslySetInnerHTML={{ __html: card.svg }} />
            <span className="font-sans text-xs text-ink-muted">{m.diagramN(i + 1)}</span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}

function ErrorView({ error, title, m }: { error: AiErrorInfo; title: string; m: M }) {
  const store = useDrawAnswer.getState();
  const actions = errorActions(error);
  const control = { retry: () => store.retry(), dismiss: () => store.discard() };
  return (
    <Dialog
      title={title}
      onClose={store.discard}
      width={480}
      footer={
        <>
          <Button onClick={store.discard}>{m.close}</Button>
          {actions.map((action) => (
            <Button key={`${action.kind}${action.label}`} variant={action.kind === 'retry' ? 'primary' : 'default'} onClick={() => runErrorAction(action, error, control)}>
              {action.label}
            </Button>
          ))}
        </>
      }
    >
      <div className="flex flex-col gap-3 px-5 py-5">
        <p className="text-sm text-danger-ink" role="alert">
          {localizedErrorMessage(error)}
        </p>
        <AiStatusChip />
      </div>
    </Dialog>
  );
}

function Skipped({ skipped, pieces, m }: { skipped: Array<{ from: string; why: string }>; pieces: Array<{ id: string; text: string }>; m: M }) {
  if (!skipped.length) return null;
  return (
    <div>
      <p className="text-xs font-medium text-ink-muted">{m.wordsOnly}</p>
      <ul className="mt-1 flex flex-col gap-1 text-xs text-ink-muted">
        {skipped.map((s, i) => {
          const sentence = pieces.find((p) => p.id === s.from)?.text;
          return <li key={i}>{sentence ? `“${sentence}”` : s.why}</li>;
        })}
      </ul>
    </div>
  );
}

const STATUS_CLASS: Record<StepOutcome['status'], string> = {
  ok: '',
  look: 'bg-warn-soft text-warn-ink',
  failed: 'bg-danger-soft text-danger-ink',
  already: 'bg-surface-sunken text-ink-muted',
};

function Proposal({ state, title, m, side }: { state: Extract<DrawAnswerState, { phase: 'proposal' }>; title: string; m: M; side: Side }) {
  const language = useWorksheetStore((s) => s.mode.language);
  const store = useDrawAnswer.getState();
  const { result, reply, enabled, plan, pieces } = state;
  const added = useMemo(() => new Set(result.outcomes.flatMap((o) => o.added)), [result]);
  const svg = useMemo(() => previewSvg(result.diagram, added, language, Math.max(plan.block.widthPx, 320)), [result, added, language, plan.block.widthPx]);
  const byIndex = new Map(result.outcomes.map((o) => [o.index, o]));
  const drawn = result.outcomes.some((o) => o.status === 'ok' || o.status === 'look');
  const canAccept = drawn && result.studentKept;
  const status = (o: StepOutcome | undefined) =>
    o?.status === 'look' ? m.statusLook : o?.status === 'failed' ? m.statusFailed : o?.status === 'already' ? m.statusAlready : '';

  return (
    <Dialog
      title={title}
      onClose={store.discard}
      width={920}
      footer={
        <>
          <Button onClick={store.discard}>{m.discard}</Button>
          <Button disabled={!canAccept} onClick={() => store.accept(true)}>
            {m.acceptEdit}
          </Button>
          <Button variant="primary" disabled={!canAccept} onClick={() => store.accept(false)}>
            {m.accept}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-4 md:flex-row" data-print-hide data-testid="draw-answer-proposal">
        <div className="flex shrink-0 justify-center md:w-[46%]">
          <div className="w-full max-w-[420px] rounded-lg border border-line bg-white p-2 [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-3 text-sm text-ink">
          {plan.mode === 'copy' && <p className="rounded-lg bg-accent-soft px-3 py-2 text-xs text-accent-ink">{m.otherPart}</p>}
          {plan.mode === 'inPlace' && plan.hasLayer && <p className="rounded-lg bg-accent-soft px-3 py-2 text-xs text-accent-ink">{m.hasLayer}</p>}
          {state.newerFormat && <p className="rounded-lg bg-warn-soft px-3 py-2 text-xs text-warn-ink">{m.newerFormat}</p>}
          <p className="text-xs text-ink-muted">{m.teacherOnly}</p>
          {result.notes.length > 0 && (
            <ul className="flex flex-col gap-1" role="alert">
              {result.notes.map((n, i) => (
                <li key={i} className={`rounded-lg px-3 py-2 text-xs ${n.level === 'failed' ? 'bg-danger-soft text-danger-ink' : 'bg-warn-soft text-warn-ink'}`}>
                  {noteText(n, m, side)}
                </li>
              ))}
            </ul>
          )}
          <div>
            <p className="text-xs font-medium text-ink-muted">{m.steps}</p>
            <ol className="mt-1 flex flex-col gap-2">
              {reply.steps.map((step, index) => {
                const o = byIndex.get(index);
                const ticked = enabled.includes(index);
                const sentence = pieces.filter((p) => step.from.includes(p.id)).map((p) => p.text)[0];
                return (
                  <li key={index} className={`rounded-lg border border-line px-3 py-2 ${ticked ? '' : 'opacity-55'}`}>
                    <label className="flex cursor-pointer items-start gap-2">
                      <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent,#4A30C2)]" checked={ticked} onChange={() => store.toggle(index)} />
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{stepText(step, m, side)}</span>
                        {ticked && o && o.status !== 'ok' && <span className={`ml-2 rounded px-1.5 py-0.5 text-[11px] ${STATUS_CLASS[o.status]}`}>{status(o)}</span>}
                        {sentence && <span className="mt-0.5 block text-xs italic text-ink-muted">{m.stepFrom(sentence)}</span>}
                        {ticked &&
                          o?.notes.map((n, i) => (
                            <span key={i} className={`mt-0.5 block text-xs ${o.status === 'failed' ? 'text-danger-ink' : o.status === 'look' ? 'text-warn-ink' : 'text-ink-muted'}`}>
                              {noteText(n, m, side)}
                            </span>
                          ))}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ol>
          </div>
          <Skipped skipped={reply.skipped} pieces={pieces} m={m} />
          {state.charged !== undefined && <p className="text-xs text-ink-muted">{m.usedCredits(String(roundCredits(state.charged)))}</p>}
        </div>
      </div>
    </Dialog>
  );
}
