'use client';

import { useMemo } from 'react';
import { roundCredits } from '@/ai/credits';
import type { AiErrorInfo } from '@/ai/types';
import { AiStatusChip } from '@/components/ai/AiStatusChip';
import { CreditEstimate } from '@/components/ai/CreditEstimate';
import { errorActions, runErrorAction } from '@/components/ai/errorActions';
import { localizedErrorMessage } from '@/components/ai/errorCopy';
import { Button } from '@/components/ui';
import { Dialog } from '@/components/ui/Dialog';
import { pictureContext, type PictureContext } from '@/diagramRecreate/target';
import type { LineCheck, NotDrawable, RecreateIssue } from '@/diagramRecreate/types';
import { sideOf, type Messages } from '@/i18n/catalogue';
import { useMessages, useUiLanguage } from '@/i18n/language';
import { findFigureBlock } from '@/model/edits';
import { diagramSize, diagramSvg } from '@/render/diagram';
import { useWorksheetStore } from '@/store/worksheetStore';
import { RECREATE_MESSAGES } from './messages';
import { useRecreate, type RecreateState } from './recreateStore';
import { useRecreateOn } from './useRecreateOn';

type M = Messages<typeof RECREATE_MESSAGES>;
type Side = 'en' | 'zh';

const names = (issue: RecreateIssue) => (issue.vars?.names ?? []).join(', ');

/** A finding in the interface language: the recreate checks by code, diagramGen's by family. */
export function issueText(issue: RecreateIssue, m: M, side: Side): string {
  switch (issue.code) {
    case 'recreate.labelMissing': return m.labelMissing(names(issue));
    case 'recreate.labelUnsure': return m.labelUnsure(names(issue));
    case 'recreate.labelExtra': return m.labelExtra(names(issue));
    case 'recreate.wordMissing': return m.wordMissing(names(issue));
    case 'recreate.lineMissing': return m.lineMissing(lineNames(issue, m));
    case 'recreate.lineExtra': return m.lineExtra(lineNames(issue, m));
    case 'layout.clipped': return m.layoutClipped;
    case 'layout.nameAway': return m.layoutNameAway;
    case 'layout.namesTouch': return m.layoutNamesTouch;
  }
  // diagramGen's own checks speak English (for the model): the English interface adds it.
  return side === 'en' ? `${m.drawingCheck} (${issue.text})` : m.drawingCheck;
}

const DIR_WORD = { rising: 'lineRising', falling: 'lineFalling', level: 'lineLevel', upright: 'lineUpright' } as const;

/** "a straight line rising from the origin, a curve falling" / "一條由原點出發、上升的直線、一條下降的曲線". */
function lineNames(issue: RecreateIssue, m: M): string {
  return (issue.vars?.lines ?? []).map((l) => m.lineName(l.curved ? m.lineCurve : m.lineStraight, m[DIR_WORD[l.dir]], l.fromOrigin ? m.lineFromOrigin : '')).join(m.listJoin);
}

/** Whether the lines were checked against the PDF's own, and why not. */
export function linesText(lines: LineCheck, m: M): string {
  switch (lines.state) {
    case 'checked': return m.linesChecked(String(lines.lines));
    case 'notPdf': return m.linesNotPdf;
    case 'noLines': return m.linesNoLines;
    case 'notAxes': return m.linesNotAxes;
  }
}

const NOT_DRAWN: Record<NotDrawable, keyof M> = {
  photo: 'notPhoto',
  table: 'notTable',
  text: 'notText',
  notEconomics: 'notEconomics',
  notSupported: 'notSupported',
};

/** "Question 3 (b)", "Question 5, option C", "Source". */
export function placeText(context: Pick<PictureContext, 'place' | 'where'>, m: M): string {
  const { questionNo, part, option } = context.place;
  if (context.where === 'stimulus' || questionNo === undefined) return m.placeStimulus;
  const head = `${m.placeQuestion(questionNo)}${part ? ` ${part}` : ''}`;
  if (option) return `${head}, ${m.placeOption(option)}`;
  if (context.where === 'answer') return `${head}, ${m.placeAnswer}`;
  return head;
}

/** The picture as a background (a stored data: URL, kept to its shape): what the AI is shown. */
function Picture({ src, ratio, className }: { src: string; ratio: number; className: string }) {
  return (
    <span
      aria-hidden
      className={`block bg-white bg-contain bg-center bg-no-repeat ${className}`}
      style={{ backgroundImage: `url("${src}")`, aspectRatio: `1 / ${Number.isFinite(ratio) && ratio > 0 ? ratio : 0.75}` }}
    />
  );
}

/**
 * ✦ Recreate as diagram's dialog (k-0670): the picker, progress, the proposal (the picture
 * and the editable diagram side by side, findings in red or amber, never hidden), Replace /
 * Replace and edit / Discard, and a plain word when the picture stays a picture.
 */
export function RecreateDialog() {
  const on = useRecreateOn();
  const state = useRecreate((s) => s.state);
  if (!on || state.phase === 'idle') return null;
  return <Body state={state} />;
}

function Body({ state }: { state: Exclude<RecreateState, { phase: 'idle' }> }) {
  const m = useMessages(RECREATE_MESSAGES);
  const side = sideOf(useUiLanguage());
  const store = useRecreate.getState();
  const close = (
    <Button variant="primary" onClick={store.discard}>
      {m.close}
    </Button>
  );
  const title = 'context' in state ? m.headingFor(placeText(state.context, m)) : m.heading;
  switch (state.phase) {
    case 'pick':
      return <Pick ids={state.ids} m={m} />;
    case 'running':
      return (
        <Dialog title={title} onClose={store.discard} width={460} footer={<Button onClick={store.discard}>{m.cancel}</Button>}>
          <div className="flex flex-col gap-3 px-5 py-5" data-print-hide>
            <p className="flex items-center gap-2 text-sm text-ink" role="status">
              <span aria-hidden className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-accent border-t-transparent" />
              {m.running}
            </p>
            <CreditEstimate job={state.job} showLeft={false} />
            <AiStatusChip />
          </div>
        </Dialog>
      );
    case 'screened': {
      const why = state.reason === 'tiny' ? m.screenTiny : state.reason === 'box' ? m.screenBox : m.screenFurniture;
      return (
        <Dialog
          title={m.screenedHeading}
          onClose={store.discard}
          width={520}
          footer={
            <div className="flex flex-wrap justify-end gap-2">
              <Button onClick={store.tryAnyway}>{m.tryAnyway}</Button>
              {close}
            </div>
          }
        >
          <div className="flex flex-col gap-3 px-5 py-5 text-sm text-ink" data-print-hide data-testid="recreate-screened">
            <Picture src={state.context.block.src} ratio={state.context.block.heightPx / state.context.block.widthPx} className="w-full max-w-[320px] self-center rounded border border-line" />
            <p>{why}</p>
            <p className="text-xs text-ink-muted">{m.screenNothingSent}</p>
          </div>
        </Dialog>
      );
    }
    case 'noVision':
    case 'stale':
    case 'gone':
      return (
        <Dialog title={m.heading} onClose={store.discard} width={460} footer={close}>
          <p className="px-5 py-5 text-sm text-ink" role="alert">
            {state.phase === 'noVision' ? m.noVision : state.phase === 'stale' ? m.stale : m.notAPicture}
          </p>
        </Dialog>
      );
    case 'notDrawn': {
      const { outcome } = state;
      const reply = outcome.reply;
      const why = outcome.kind === 'notDrawable' && reply && reply.drawable !== 'yes' ? (m[NOT_DRAWN[reply.drawable]] as string) : m.nothingDrawn;
      const what = reply ? (side === 'zh' && reply.what.zh ? reply.what.zh : reply.what.en) : '';
      return (
        <Dialog title={m.notDrawnHeading} onClose={store.discard} width={520} footer={close}>
          <div className="flex flex-col gap-3 px-5 py-5 text-sm text-ink" data-print-hide data-testid="recreate-not-drawn">
            <Picture src={state.context.block.src} ratio={state.context.block.heightPx / state.context.block.widthPx} className="w-full max-w-[320px] self-center rounded border border-line" />
            <p>{why}</p>
            {what && <p className="text-xs text-ink-muted">{m.what(what)}</p>}
            {outcome.kind === 'empty' && outcome.issues.length > 0 && (
              <ul className="flex flex-col gap-1" role="alert">
                {outcome.issues.map((issue, i) => (
                  <li key={i} className="rounded-lg bg-danger-soft px-3 py-2 text-xs text-danger-ink">
                    {issueText(issue, m, side)}
                  </li>
                ))}
              </ul>
            )}
            {outcome.charged !== undefined && <p className="text-xs text-ink-muted">{m.usedCredits(String(roundCredits(outcome.charged)))}</p>}
          </div>
        </Dialog>
      );
    }
    case 'error':
      return <ErrorView error={state.error} title={title} m={m} />;
    case 'proposal':
      return <Proposal state={state} title={title} m={m} side={side} />;
  }
}

function Pick({ ids, m }: { ids: string[]; m: M }) {
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const store = useRecreate.getState();
  const cards = useMemo(
    () =>
      ids.flatMap((id) => {
        const block = findFigureBlock(worksheet, id);
        return block?.kind === 'image' ? [{ id, src: block.src }] : [];
      }),
    [ids, worksheet],
  );
  return (
    <Dialog title={m.pickHeading} onClose={store.discard} width={640} footer={cards.length ? undefined : <Button variant="primary" onClick={store.discard}>{m.close}</Button>}>
      {cards.length === 0 ? (
        <p className="px-5 py-5 text-sm text-ink">{m.noPictures}</p>
      ) : (
        <div className="grid max-h-[60vh] grid-cols-2 gap-3 overflow-y-auto px-5 py-5 sm:grid-cols-3" data-print-hide data-testid="recreate-pick">
          {cards.map((card) => (
            <PickCard key={card.id} id={card.id} src={card.src} m={m} />
          ))}
        </div>
      )}
    </Dialog>
  );
}

function PickCard({ id, src, m }: { id: string; src: string; m: M }) {
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const place = useMemo(() => {
    const ctx = pictureContext(worksheet, id, 'en');
    return ctx ? placeText(ctx, m) : '';
  }, [worksheet, id, m]);
  return (
    <button
      type="button"
      onClick={() => useRecreate.getState().start(id)}
      className="flex flex-col items-center gap-2 rounded-lg border border-line bg-white p-2 hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      <Picture src={src} ratio={0.6} className="w-full" />
      <span className="font-sans text-xs text-ink-muted">{place}</span>
    </button>
  );
}

function ErrorView({ error, title, m }: { error: AiErrorInfo; title: string; m: M }) {
  const store = useRecreate.getState();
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

function Proposal({ state, title, m, side }: { state: Extract<RecreateState, { phase: 'proposal' }>; title: string; m: M; side: Side }) {
  const language = useWorksheetStore((s) => s.mode.language);
  const store = useRecreate.getState();
  const { outcome, context } = state;
  const width = Math.max(outcome.block.widthPx, 320);
  const svg = useMemo(() => {
    const diagram = outcome.block.diagram;
    return diagramSvg(diagram, { ...diagramSize(diagram, width, language), language, answers: 'show' });
  }, [outcome.block.diagram, width, language]);
  const failed = outcome.status === 'failed';
  const clean = outcome.status === 'ok';
  const refused = outcome.refusal ? (m[NOT_DRAWN[outcome.refusal.drawable]] as string) : '';
  const words = context.block.pictureWords?.length ?? 0;
  const what = side === 'zh' && outcome.reply.what.zh ? outcome.reply.what.zh : outcome.reply.what.en;
  const ordered = [...outcome.issues].sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1));
  return (
    <Dialog
      title={title}
      onClose={store.discard}
      width={960}
      footer={
        // Wraps rather than runs off the left edge on a phone.
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={store.discard}>{m.discard}</Button>
          {/* Unresolved warnings or a failed check: only with the editor open (k-0670c). */}
          <Button variant={clean ? undefined : 'primary'} onClick={() => store.accept(true)}>
            {m.acceptEdit}
          </Button>
          {clean && (
            <Button variant="primary" onClick={() => store.accept(false)}>
              {m.accept}
            </Button>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-4" data-print-hide data-testid="recreate-proposal">
        <div className="grid gap-4 md:grid-cols-2">
          <figure className="flex flex-col gap-1">
            <figcaption className="text-xs font-medium text-ink-muted">{m.picture}</figcaption>
            <div className="flex items-center justify-center rounded-lg border border-line bg-white p-2">
              <Picture src={context.block.src} ratio={context.block.heightPx / context.block.widthPx} className="w-full max-w-[460px]" />
            </div>
          </figure>
          <figure className="flex flex-col gap-1">
            <figcaption className="text-xs font-medium text-ink-muted">{m.copy}</figcaption>
            <div className="flex items-center justify-center rounded-lg border border-line bg-white p-2 [&_svg]:h-auto [&_svg]:max-h-[46vh] [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
          </figure>
        </div>
        <div className="flex flex-col gap-2 text-sm text-ink">
          {failed && <p className="rounded-lg bg-danger-soft px-3 py-2 text-xs text-danger-ink">{m.failedNote}</p>}
          {refused && <p className="rounded-lg bg-danger-soft px-3 py-2 text-xs text-danger-ink">{m.secondLook(refused)}</p>}
          {!failed && !clean && <p className="rounded-lg bg-warn-soft px-3 py-2 text-xs text-warn-ink">{m.lookNote}</p>}
          {!words && outcome.lines.state !== 'checked' && <p className="rounded-lg bg-warn-soft px-3 py-2 text-xs text-warn-ink">{m.nothingToCheck}</p>}
          {state.newerFormat && <p className="rounded-lg bg-warn-soft px-3 py-2 text-xs text-warn-ink">{m.newerFormat}</p>}
          {ordered.length > 0 ? (
            <ul className="flex flex-col gap-1" role="alert">
              {ordered.map((issue, i) => (
                <li key={i} className={`rounded-lg px-3 py-2 text-xs ${issue.level === 'error' ? 'bg-danger-soft text-danger-ink' : 'bg-warn-soft text-warn-ink'}`}>
                  {issueText(issue, m, side)}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-ink-muted">{m.allGood}</p>
          )}
          {outcome.widened && <p className="text-xs text-ink-muted">{m.widened(outcome.widened, context.block.widthPx)}</p>}
          {words > 0 && !context.block.pictureLines && <p className="text-xs text-ink-muted">{m.wordsFromScan}</p>}
          <p className="text-xs text-ink-muted">{linesText(outcome.lines, m)}</p>
          {state.page !== 'none' && <p className="text-xs text-ink-muted">{state.page === 'sent' ? m.pageSent : m.pageGone}</p>}
          <p className="text-xs text-ink-muted">{m.compare}</p>
          {what && <p className="text-xs text-ink-muted">{m.what(what)}</p>}
          {outcome.charged !== undefined && <p className="text-xs text-ink-muted">{m.usedCredits(String(roundCredits(outcome.charged)))}</p>}
        </div>
      </div>
    </Dialog>
  );
}
