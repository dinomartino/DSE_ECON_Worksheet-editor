'use client';

import type { DraftEdit } from '@/questionStudio/edit';
import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { PastPaperSheet } from '@/components/pastpapers/PastPaperSheet';
import { useMessages } from '@/i18n/language';
import { createWorksheet } from '@/model/factories';
import { plain } from '@/model/text';
import type { LanguageMode } from '@/model/types';
import { toRuns } from '@/generate/validate';
import type { PastPaperItem } from '@/pastpapers/pack';
import type { SourceQuestion } from '@/questionStudio/types';
import { QUESTION_STUDIO_MESSAGES } from '../messages';
import { REFERENCE_PICKER_MESSAGES } from '../picker.messages';
import { chatReferences, isPrinted, usePrintedReference } from '../referenceItem';
import { missingWords } from '../ReferenceSheet';
import { STUDIO_CHAT_MESSAGES } from './chat.messages';
import type { ChatState, RunState } from './chatStore';
import type { Chat, ChatDraft, ChatRef } from './chatTypes';
import { ChatDraftCard, DRAFT_CARD_WIDTH } from './ChatDraftCard';
import type { PartialDraft } from './engine';
import { whatChanged, type Change } from './whatChanged';

const FRAME = createWorksheet();
/** Side by side: two page-wide cards and the 20px gap between them (k-0546). */
const COMPARE_WIDTH = 2 * DRAFT_CARD_WIDTH + 20;
export type CanvasView = 'paper' | 'compare';
type View = CanvasView;

/**
 * The width the canvas needs to show its cards at page width: the column, its `px-6` and a
 * slim scrollbar. The studio gives the chat whatever is left (u-tyzl, k-0546).
 */
export const canvasNeed = (view: CanvasView) => (view === 'compare' ? COMPARE_WIDTH : DRAFT_CARD_WIDTH) + 2 * 24 + 10;

/**
 * The main area: the paper writing itself. In Paper view the drafts sit in one column under a
 * bar naming what they were written like; in Side by side each draft has the reference beside
 * it and a short "What changed from the reference" list (C's idea in A's look, u-fwvn). Drafts
 * being written stream in as their words arrive; nothing here is a worksheet until Add.
 */
export function PaperCanvas({
  chat,
  run,
  items,
  language,
  focus,
  onAccept,
  onReject,
  onChange,
  onAsk,
  onShowVersion,
  onEdit,
  onUndoEdit,
  onReview,
  onShowReference,
  view,
  onView,
  footer,
}: {
  chat: Chat;
  run?: RunState;
  items: ChatState['items'];
  language: LanguageMode;
  /** The draft to bring into view (a jump from the chat). */
  focus?: { id: string; at: number };
  onAccept: (d: ChatDraft) => void;
  onReject: (d: ChatDraft) => void;
  onChange: (d: ChatDraft, how: 'harder' | 'easier' | 'another') => void;
  onAsk: (d: ChatDraft) => void;
  onShowVersion: (d: ChatDraft, versionId: string) => void;
  onEdit: (d: ChatDraft, edit: DraftEdit) => Promise<void> | void;
  onUndoEdit: (d: ChatDraft) => void;
  /** An AI change's review (k-0964 C). */
  onReview?: (d: ChatDraft, what: 'keep' | 'undo' | 'again') => void;
  onShowReference: () => void;
  /** Paper or Side by side: held by the studio, which sizes the chat to it. */
  view: View;
  onView: (view: View) => void;
  footer: ReactNode;
}) {
  const m = useMessages(STUDIO_CHAT_MESSAGES);
  const q = useMessages(QUESTION_STUDIO_MESSAGES);
  const setView = onView;
  // The chat's references and every one a draft was written from (k-0547): one removed from
  // the composer, or replaced by a later request's, can still be set beside its drafts.
  const refs = chatReferences(chat);
  const mine = chat.refs.filter((r) => r.who === 'you');
  const current = mine.length ? mine : chat.refs;
  const [refId, setRefId] = useState<string>();
  // Side by side with no reference at all says why, instead of a silently greyed-out button.
  const [why, setWhy] = useState(false);
  const ref = refs.find((r) => r.source.id === refId) ?? refs[0];
  const writing = run && run.chatId === chat.id && !run.target ? run : undefined;
  // Every draft is a card, a warned one too (k-0531): nothing is left out.
  const standing = chat.drafts;
  const accepted = chat.drafts.filter((d) => d.state === 'accepted').length;
  const busy = Boolean(run);
  const compare = view === 'compare' && ref !== undefined;

  useEffect(() => {
    if (!focus) return;
    const el = document.getElementById(`draft-${focus.id}`);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    // A brief ring says which draft the chat meant (DOM only: nothing to re-render).
    el?.animate?.([{ boxShadow: '0 0 0 4px var(--color-accent)' }, { boxShadow: '0 0 0 0 transparent' }], { duration: 1600, easing: 'ease-out' });
  }, [focus]);

  // A click on a card (not on its buttons, links or fields, not a text selection) makes the
  // next message about it: the composer's chip (k-0535).
  const pickCard = (d: ChatDraft) => (event: MouseEvent) => {
    const target = event.target as HTMLElement;
    if (d.state === 'added' || target.closest('button, a, input, textarea, select, label, [contenteditable="true"], [role="button"]')) return;
    // Not while the teacher edits it (k-0530), nor a click in the diagram editor that React passes up from its overlay.
    if (target.closest('[data-draft-editor]') || !(event.currentTarget as HTMLElement).contains(target)) return;
    if (typeof window !== 'undefined' && window.getSelection()?.isCollapsed === false) return;
    onAsk(d);
  };

  const card = (d: ChatDraft) => (
    <div key={d.id} className="contents" onClick={pickCard(d)} data-card-pick>
      <ChatDraftCard
        draft={d}
        language={chat.settings.language}
        busy={busy}
        working={run?.target === d.id}
        highlight={false}
        onAccept={() => onAccept(d)}
        onReject={() => onReject(d)}
        onChange={(how) => onChange(d, how)}
        onAsk={() => onAsk(d)}
        onShowVersion={(id) => onShowVersion(d, id)}
        onEdit={(edit) => onEdit(d, edit)}
        onUndoEdit={() => onUndoEdit(d)}
        {...(onReview ? { review: { onKeep: () => onReview(d, 'keep'), onUndo: () => onReview(d, 'undo'), onAgain: () => onReview(d, 'again') } } : {})}
      />
    </div>
  );

  const firstNo = chat.drafts.reduce((max, d) => Math.max(max, d.no), 0) + 1;
  const streaming = writing ? <Streaming run={writing} language={chat.settings.language} firstNo={firstNo} /> : null;
  const empty = chat.drafts.length === 0 && !writing;

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-desk" aria-label={q.drafts} data-chat-canvas data-view={compare ? 'compare' : 'paper'}>
      <div className="flex h-11 shrink-0 items-center gap-3 border-b border-line bg-surface px-4">
        <h2 className="text-[13.5px] font-semibold text-ink">{q.drafts}</h2>
        {standing.length > 0 && (
          <span className="text-[12px] tabular-nums text-ink-subtle" role="status">
            {m.counts(standing.length, accepted)}
          </span>
        )}
        <span className="flex-1" />
        <div className="flex gap-0.5 rounded-lg bg-surface-sunken p-0.5" role="group" aria-label={m.viewLabel}>
          {(['paper', 'compare'] as View[]).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              aria-disabled={v === 'compare' && !ref ? true : undefined}
              title={v === 'compare' && !ref ? m.noReference : undefined}
              onClick={() => (v === 'compare' && !ref ? setWhy((w) => !w) : (setWhy(false), setView(v)))}
              data-view-button={v}
              className={`cursor-pointer rounded-md px-2.5 py-1 text-[12px] aria-disabled:text-ink-subtle ${view === v ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'}`}
            >
              {v === 'paper' ? m.viewPaper : m.viewCompare}
            </button>
          ))}
        </div>
      </div>

      {why && !ref && (
        <div className="flex shrink-0 items-center gap-3 border-b border-line bg-surface-sunken px-4 py-2 text-[12.5px] text-ink-muted" role="status" data-compare-why>
          <span className="min-w-0 flex-1">{m.noReference}</span>
          <button type="button" onClick={onShowReference} className="cursor-pointer rounded-lg border border-line bg-surface px-2.5 py-1 text-[12px] text-ink hover:border-line-strong">
            {m.pickReferenceNow}
          </button>
          <button type="button" onClick={() => setWhy(false)} aria-label={m.closeWhy} className="cursor-pointer rounded px-1 text-ink-subtle hover:text-ink">
            ×
          </button>
        </div>
      )}

      <div className="scroll-slim min-h-0 flex-1 overflow-y-auto px-6 py-5">
        {empty ? (
          <div className="mx-auto max-w-[440px] py-20 text-center text-[13.5px] leading-relaxed text-ink-muted" data-canvas-empty>
            <div aria-hidden className="mb-2 text-[30px] text-ink-subtle">
              ✦
            </div>
            <p>{m.canvasEmpty}</p>
            <p className="mt-1 text-[12.5px] text-ink-subtle">{m.canvasEmptyNote}</p>
          </div>
        ) : compare && ref ? (
          <div className="mx-auto grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-5" style={{ maxWidth: COMPARE_WIDTH }}>
            <div className="sticky top-0 flex flex-col gap-2">
              {refs.length > 1 && (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label={m.referencePick}>
                  {refs.map((r) => (
                    <button
                      key={r.source.id}
                      type="button"
                      aria-pressed={r === ref}
                      onClick={() => setRefId(r.source.id)}
                      className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[12px] ${r === ref ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink-muted hover:text-ink'}`}
                    >
                      {r.source.label}
                    </button>
                  ))}
                </div>
              )}
              <ReferenceCard reference={ref} item={items[ref.source.id]} language={language} />
            </div>
            <div className="flex flex-col gap-4">
              {standing.map((d) => (
                <div key={d.id} className="flex flex-col gap-2">
                  {card(d)}
                  {d.state !== 'rejected' && <ChangedList changes={whatChanged(ref.source, d.entry.draft, d.entry.request.sides)} />}
                </div>
              ))}
              {streaming}
            </div>
          </div>
        ) : (
          <div className="mx-auto flex flex-col gap-4" style={{ maxWidth: DRAFT_CARD_WIDTH }}>
            {refs.length > 0 && <RefBar refs={current.length ? current : refs} onShow={() => (ref ? setView('compare') : onShowReference())} />}
            {standing.map(card)}
            {streaming}
          </div>
        )}
      </div>
      {footer}
    </section>
  );
}

/** "Written like": the references the drafts follow, the teacher's or the AI's choice. */
function RefBar({ refs, onShow }: { refs: readonly ChatRef[]; onShow: () => void }) {
  const m = useMessages(STUDIO_CHAT_MESSAGES);
  const ai = refs.every((r) => r.who === 'ai');
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2 shadow-sm" data-ref-bar>
      <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-sunken text-[15px] text-ink-muted">
        ▣
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[12px] text-ink-muted">{ai ? m.aiChose : m.writtenLike}</div>
        <div className="truncate text-[13px] font-medium text-ink">{refs.map((r) => r.source.label).join(' · ')}</div>
      </div>
      <button type="button" onClick={onShow} className="cursor-pointer rounded-lg border border-line bg-surface px-2.5 py-1 text-[12px] text-ink hover:border-line-strong">
        {m.viewCompare}
      </button>
    </div>
  );
}

/**
 * The reference as it prints: with its diagram or table when its printed form is found (the
 * picker's copy, else read again from the bank or the teacher's document, k-0547), else its
 * words and why.
 */
function ReferenceCard({ reference, item, language }: { reference: ChatRef; item?: PastPaperItem; language: LanguageMode }) {
  const m = useMessages(STUDIO_CHAT_MESSAGES);
  const p = useMessages(REFERENCE_PICKER_MESSAGES);
  const q = useMessages(QUESTION_STUDIO_MESSAGES);
  const { source } = reference;
  const looked = usePrintedReference(source, !item);
  const found = item ? { item, doc: FRAME } : isPrinted(looked) ? looked : undefined;
  const missing = !item && looked && !isPrinted(looked) ? looked.missing : undefined;
  return (
    <article className="overflow-hidden rounded-xl border border-line bg-surface shadow-sm" data-compare-reference={source.id} data-printed={found ? 'yes' : looked === undefined && !item ? 'looking' : 'no'}>
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <span className="text-[12.5px] font-semibold text-ink">{reference.who === 'ai' ? m.writtenLike : m.yourReference}</span>
        <span className="rounded-full border border-line px-2 py-0.5 text-[11px] text-ink-muted">{source.label}</span>
        <span className="flex-1" />
        {source.answerIndex >= 0 && <span className="rounded-md bg-surface-sunken px-2 py-0.5 text-[11.5px] font-medium text-ink">{q.key('ABCD'[source.answerIndex] ?? '?')}</span>}
      </header>
      <div className="bg-white px-2 pt-1">
        {found ? <PastPaperSheet item={found.item} doc={found.doc} language={language} compact /> : <SourceWords source={source} language={language} />}
      </div>
      {!found && looked === undefined && !item && (
        <p className="border-t border-line px-3 py-2 text-[11.5px] text-ink-subtle" role="status">
          {p.previewLoading}
        </p>
      )}
      {missing && (
        <p className="border-t border-line px-3 py-2 text-[11.5px] text-ink-subtle" data-reference-missing={missing}>
          {missingWords(p, missing)}
        </p>
      )}
    </article>
  );
}

const text = (t: { en: string; zh: string }, language: LanguageMode) => plain(toRuns(language === 'zh' ? t.zh || t.en : t.en || t.zh)).trim();

function SourceWords({ source, language }: { source: SourceQuestion; language: LanguageMode }) {
  return (
    <div className="px-5 py-4 font-serif text-[15px] leading-snug text-black">
      <p>{text(source.stem, language)}</p>
      {source.statements.length > 0 && (
        <ol className="mt-2 space-y-0.5">
          {source.statements.map((s, i) => (
            <li key={i}>
              ({i + 1}) {text(s, language)}
            </li>
          ))}
        </ol>
      )}
      <ol className="mt-2 space-y-0.5">
        {source.options.map((o, i) => (
          <li key={i}>
            {'ABCD'[i]}. {text(o, language)}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** "What changed from the reference", in a quiet panel under the draft (editor style). */
function ChangedList({ changes }: { changes: readonly Change[] }) {
  const m = useMessages(STUDIO_CHAT_MESSAGES);
  const q = useMessages(QUESTION_STUDIO_MESSAGES);
  if (!changes.length) return null;
  const shape = (s: 'plain' | 'combination') => (s === 'plain' ? q.shapePlain : q.shapeCombination);
  const row = (label: string, body: ReactNode, key: string) => (
    <div key={key} className="grid grid-cols-[84px_minmax(0,1fr)] gap-3 py-1.5">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="min-w-0 text-ink">{body}</dd>
    </div>
  );
  const arrow = (from: string, to: string) =>
    from === to ? (
      <span className="text-ink-muted">
        {to} · {m.same}
      </span>
    ) : (
      <span>
        <span className="text-ink-subtle line-through decoration-ink-subtle/60">{from}</span> → {to}
      </span>
    );
  return (
    <section className="rounded-xl border border-line bg-surface px-3.5 py-2 text-[12.5px]" aria-label={m.changedTitle} data-changed>
      <h3 className="text-[12px] font-semibold text-ink">{m.changedTitle}</h3>
      <dl className="mt-1 divide-y divide-line">
        {changes.map((c, i) => {
          switch (c.kind) {
            case 'note':
              return row(c.aspect === 'varies' ? m.changedVaries : c.aspect === 'format' ? m.changedFormat : c.aspect === 'numbers' ? m.changedNumbers : m.changedKey, c.text, `a${i}`);
            case 'varies':
              return row(m.changedVaries, c.text, `v${i}`);
            case 'format':
              return row(m.changedFormat, arrow(shape(c.from), shape(c.to)), `f${i}`);
            case 'numbers':
              return row(m.changedNumbers, c.same ? arrow(c.from.join(', '), c.to.join(', ')) : arrow(c.from.join(', ') || m.noNumbers, c.to.join(', ') || m.noNumbers), `n${i}`);
            case 'key':
              return row(m.changedKey, arrow(c.from, c.to), `k${i}`);
          }
        })}
      </dl>
    </section>
  );
}

/** The drafts being written: their words as they arrive (u-2ouc), then the checked draft as it prints, then its diagram. */
function Streaming({ run, language, firstNo }: { run: RunState; language: LanguageMode; firstNo: number }) {
  const slots = Array.from({ length: Math.max(run.count, run.live.drafts.length) }, (_, i) => run.live.drafts.find((d) => d.index === i));
  return (
    <>
      {slots.map((live, i) =>
        live?.draft && run.request ? (
          <ChatDraftCard
            key={i}
            draft={{ id: `live-${i}`, no: firstNo + i, entry: { draft: live.draft, request: run.request }, older: [], state: 'open', turnId: run.turnId }}
            language={language}
            busy
            working={false}
            highlight={false}
            drawing={live.diagram === 'working'}
            onAccept={() => undefined}
            onReject={() => undefined}
            onChange={() => undefined}
            onAsk={() => undefined}
            onShowVersion={() => undefined}
            onEdit={() => undefined}
            onUndoEdit={() => undefined}
          />
        ) : (
          <StreamingCard key={i} no={firstNo + i} partial={live?.partial} language={language} />
        ),
      )}
    </>
  );
}

function StreamingCard({ no, partial, language }: { no: number; partial?: PartialDraft; language: LanguageMode }) {
  const m = useMessages(STUDIO_CHAT_MESSAGES);
  const q = useMessages(QUESTION_STUDIO_MESSAGES);
  const side = (t?: { en: string; zh: string }) => (t ? (language === 'zh' ? t.zh || t.en : t.en || t.zh) : '');
  const caret = <span aria-hidden className="ml-px inline-block h-[1.05em] w-[6px] animate-pulse rounded-sm bg-accent align-[-2px]" />;
  const done = partial?.complete ?? false;
  return (
    <article className="overflow-hidden rounded-xl border border-accent/40 bg-surface shadow-sm ring-2 ring-accent/15" aria-busy data-streaming={no}>
      <header className="flex items-center gap-2 border-b border-line px-3 py-2">
        <span className="text-[12.5px] font-semibold text-ink">{q.draftN(no)}</span>
        <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-ink">✦ {done ? m.checking : m.writing}</span>
      </header>
      {partial ? (
        <div className="bg-white px-6 py-4 font-serif text-[15.5px] leading-snug text-black">
          <p>
            {side(partial.stem)}
            {!partial.options.length && !done && caret}
          </p>
          {partial.statements.length > 0 && (
            <ol className="mt-2 space-y-0.5">
              {partial.statements.map((s, i) => (
                <li key={i}>
                  ({i + 1}) {side(s)}
                </li>
              ))}
            </ol>
          )}
          {partial.options.length > 0 && (
            <ol className="mt-2 grid grid-cols-2 gap-x-8 gap-y-0.5">
              {partial.options.map((o, i) => (
                <li key={i}>
                  {'ABCD'[i]}. {side(o)}
                  {i === partial.options.length - 1 && !done && caret}
                </li>
              ))}
            </ol>
          )}
        </div>
      ) : (
        <div className="space-y-2 bg-white px-6 py-5" data-placeholder>
          <div className="h-3.5 w-[92%] animate-pulse rounded bg-surface-sunken" />
          <div className="h-3.5 w-[78%] animate-pulse rounded bg-surface-sunken" />
          <div className="mx-auto my-3 h-28 w-56 animate-pulse rounded-lg border border-dashed border-line-strong bg-surface-sunken/60" />
          <div className="h-3.5 w-[40%] animate-pulse rounded bg-surface-sunken" />
        </div>
      )}
    </article>
  );
}
