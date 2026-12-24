'use client';

import { useMemo, useState } from 'react';
import { PastPaperSheet, pastPaperSheetWidth } from '@/components/pastpapers/PastPaperSheet';
import { ChatIcon, PencilIcon, RefreshIcon, WarningIcon } from '@/components/ui/icons';
import type { Messages } from '@/i18n/catalogue';
import { useMessages } from '@/i18n/language';
import { createWorksheet } from '@/model/factories';
import type { LanguageMode } from '@/model/types';
import { keyCheckOf } from '@/questionStudio/keyCheck';
import { CHECK_IDS, type Finding } from '@/questionStudio/types';
import { ChangeReview } from './ChangeReview';
import { BasedOn } from '../BasedOn';
import { CheckLine } from '../CheckLine';
import { SimilarFinding } from '../SimilarQuestion';
import { findingText } from '../findings';
import { STUDIO_FINDING_MESSAGES } from '../findings.messages';
import { QUESTION_STUDIO_MESSAGES } from '../messages';
import { CHECK_LABEL, Chip, StateGlyph, toneOf } from '../parts';
import { draftItem, explanationLines, letterOf } from '../studioView';
import { STUDIO_CHAT_MESSAGES } from './chat.messages';
import type { ChatDraft } from './chatTypes';
import { DraftEditor } from './DraftEditor';
import { KeyCheckChip } from './KeyCheckChip';
import { VersionMenu } from './VersionMenu';
import type { DraftEdit } from '@/questionStudio/edit';

/** The frame every preview is drawn in (its page and fonts); the words are the draft's. */
const FRAME = createWorksheet();

/**
 * A draft card's widest: the paper as it prints (page text width), its `px-2` frame and the
 * card's border. The canvas caps its column here so the question fills the card, line breaks
 * as in the worksheet, instead of leaving an empty band on the right (k-0546).
 */
export const DRAFT_CARD_WIDTH = pastPaperSheetWidth(FRAME, true) + 2 * 8 + 2;

const small =
  'cursor-pointer rounded-lg border border-line bg-surface px-2.5 py-1 text-[12px] text-ink hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50';

/**
 * One AI-made draft on the paper, drawn as it prints (the Past paper card's own preview, so
 * an AI-made diagram shows exactly as it will print). Accept / Reject on its head; the key and
 * why under it; a chip per check that opens what was checked; Harder, Easier, Another and
 * "Ask about this" at its foot; v2 · v1 when it was changed.
 */
export function ChatDraftCard({
  draft,
  language,
  busy,
  working,
  highlight,
  drawing = false,
  onAccept,
  onReject,
  onChange,
  onAsk,
  onShowVersion,
  onEdit,
  onUndoEdit,
  review,
}: {
  draft: ChatDraft;
  language: LanguageMode;
  busy: boolean;
  working: boolean;
  highlight: boolean;
  /** The AI is drawing this draft's diagram. */
  drawing?: boolean;
  onAccept: () => void;
  onReject: () => void;
  onChange: (how: 'harder' | 'easier' | 'another') => void;
  onAsk: () => void;
  /** Show another version of the draft (the version list). */
  onShowVersion: (versionId: string) => void;
  /** The teacher's own edit (k-0530): no AI. */
  onEdit: (edit: DraftEdit) => Promise<void> | void;
  /** Back to the version the shown edit came from. */
  onUndoEdit: () => void;
  /** An AI change's review (k-0964 C): Keep, Undo, Try again. Absent = no review (a card being written). */
  review?: { onKeep: () => void; onUndo: () => void; onAgain: () => void };
}) {
  const m = useMessages(STUDIO_CHAT_MESSAGES);
  const q = useMessages(QUESTION_STUDIO_MESSAGES);
  const f = useMessages(STUDIO_FINDING_MESSAGES);
  const [details, setDetails] = useState(false);
  const [editing, setEditing] = useState(false);
  const { entry, state } = draft;
  const studio = entry.draft;
  const diagramLook = studio.diagram?.status === 'look' || Boolean(studio.diagramSet?.figures.some((f) => f.status === 'look'));
  const item = useMemo(() => draftItem(entry), [entry]);
  const why = explanationLines(studio.draft, entry.request.sides);
  // A failed check (near-copy, format) is a warning on the card, never a reason to hide it (k-0531).
  const warnings = studio.checks.filter((c) => c.state === 'fail').flatMap((c) => c.findings);
  const warned = warnings.length > 0;
  const keyCheck = keyCheckOf(studio);
  const accepted = state === 'accepted';
  const rejected = state === 'rejected';
  const added = state === 'added';
  // Undo edit: back to the version this edit came from, while it is still there.
  const undoFrom = studio.made?.by === 'you' && draft.older.some((v) => v.version === studio.made?.from) ? studio.made.from : undefined;
  const words = (finding: Finding) => findingText(finding, f);
  const similar = (finding: Finding) => <SimilarFinding finding={finding} entry={entry} language={language} name={q.draftN(draft.no)} />;

  return (
    <article
      id={`draft-${draft.id}`}
      data-chat-draft={draft.no}
      data-state={state}
      data-status={studio.status}
      data-warned={warned || undefined}
      aria-busy={working}
      className={`relative scroll-mt-4 overflow-hidden rounded-xl border bg-surface shadow-sm transition-[border-color,box-shadow,opacity] duration-200 ${
        accepted ? 'border-ok-line ring-2 ring-ok-soft' : highlight ? 'border-accent ring-2 ring-accent/30' : 'border-line'
      } ${rejected || added ? 'opacity-60' : ''}`}
    >
      <header className={`flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 ${accepted ? 'bg-ok-soft' : ''}`}>
        <span className="text-[12.5px] font-semibold text-ink">{q.draftN(draft.no)}</span>
        <VersionMenu draft={draft} disabled={busy || editing} onShow={onShowVersion} />
        <Chip tone="ai" title={q.aiMadeTitle}>
          ✦ {q.aiMade}
        </Chip>
        {studio.edited && (
          <span data-edited-chip>
            <Chip tone="idle">
              <PencilIcon size={11} /> {m.editedChip}
            </Chip>
          </span>
        )}
        <BasedOn request={entry.request} />
        {drawing && <Chip tone="ai">✦ {m.drawing}</Chip>}
        {diagramLook && (
          <span title={[...(studio.diagram?.issues ?? []), ...(studio.diagramSet?.figures.flatMap((f) => f.issues) ?? [])].map((i) => i.text).join('\n')}>
            <Chip tone="look">{m.diagramLook}</Chip>
          </span>
        )}
        <KeyCheckChip check={keyCheck} m={m} quiet />
        {warned ? (
          <Chip tone="fail">
            <WarningIcon size={12} /> {warnLabel(warnings, m, f)}
          </Chip>
        ) : (
          // A figure to look at is something to look at (u-ewel): never "No problems found" beside it.
          <Chip tone={studio.status === 'look' || diagramLook ? 'look' : 'ok'}>{studio.status === 'look' || diagramLook ? q.statusLook : q.statusOk}</Chip>
        )}
        <span className="flex-1" />
        <span className="shrink-0 rounded-md bg-surface-sunken px-2 py-0.5 text-[11.5px] font-medium text-ink">{q.key(letterOf(studio.draft.answerIndex))}</span>
        {!added && !(busy && draft.id.startsWith('live-')) && (
          <>
            <button
              type="button"
              onClick={onAccept}
              aria-pressed={accepted}
              disabled={busy && working}
              data-accept
              className={`cursor-pointer rounded-lg px-2.5 py-1 text-[12px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                accepted ? 'bg-ok text-white' : 'border border-ok-line bg-surface text-ok hover:bg-ok-soft'
              }`}
            >
              ✓ {accepted ? m.accepted : m.accept}
            </button>
            <button type="button" onClick={onReject} aria-pressed={rejected} data-reject className={small}>
              {rejected ? m.bringBack : `✕ ${m.reject}`}
            </button>
          </>
        )}
        {added && <Chip tone="ok">{m.added}</Chip>}
      </header>

      {editing && !rejected && (
        <DraftEditor
          draft={studio}
          sides={entry.request.sides}
          no={draft.no}
          onCancel={() => setEditing(false)}
          onSave={async (edit) => {
            await onEdit(edit);
            setEditing(false);
          }}
        />
      )}
      {!rejected && !editing && (
        <>
          {warned && (
            <div role="note" className="mx-3 mt-2.5 rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-[12.5px] leading-snug text-danger-ink" data-draft-warning>
              <p className="flex items-center gap-1.5 font-semibold">
                <WarningIcon size={14} /> {m.warnTitle}
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {warnings.map((finding, i) => (
                  <li key={i}>
                    {words(finding)}
                    {similar(finding)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {review && <ChangeReview draft={draft} busy={busy} {...review} />}
          <div className="bg-white px-2 pt-1">
            {item ? <PastPaperSheet item={item} doc={FRAME} language={language} compact /> : <p className="px-3 py-3 text-[12.5px] text-ink-muted">{q.noPreview}</p>}
          </div>
          {why.length > 0 && (
            <div className="space-y-0.5 bg-white px-4 pb-3 text-[12.5px] leading-relaxed text-ink-muted">
              {why.map((line, i) => (
                <p key={i}>
                  {i === 0 && <span className="mr-1.5 font-medium text-ink">{q.key(letterOf(studio.draft.answerIndex))}.</span>}
                  {line}
                </p>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1.5 border-t border-line px-3 py-2" role="group" aria-label={q.checks}>
            {CHECK_IDS.map((id) => {
              const row = studio.checks.find((c) => c.id === id);
              if (!row) return null;
              return (
                <button key={id} type="button" onClick={() => setDetails((v) => !v)} aria-expanded={details} data-check={id} data-state={row.state} className="cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                  <Chip tone={toneOf(row.state)}>
                    <StateGlyph state={row.state} />
                    {q[CHECK_LABEL[id]]}
                    {row.value !== undefined && <span className="tabular-nums">{row.value}%</span>}
                  </Chip>
                </button>
              );
            })}
            {keyCheck?.state === 'ok' && <KeyCheckChip check={keyCheck} m={m} />}
          </div>
          {details && (
            <ul className="mx-3 mb-2 flex flex-col divide-y divide-line rounded-lg border border-line bg-surface-sunken px-3 text-[12.5px]" aria-label={m.checkDetails}>
              {CHECK_IDS.map((id) => {
                const row = studio.checks.find((c) => c.id === id);
                return row ? <CheckLine key={id} row={row} solve={id === 'key' ? studio.solve : undefined} words={words} after={similar} /> : null;
              })}
            </ul>
          )}
          {!added && (
            <div className="flex flex-wrap items-center gap-1.5 px-3 pb-2.5 pt-0.5">
              <button type="button" className={`${small} inline-flex items-center gap-1`} disabled={busy} title={q.anotherTitle} onClick={() => onChange('another')}>
                <RefreshIcon size={13} /> {q.another}
              </button>
              <button type="button" className={small} disabled={busy} onClick={() => onChange('harder')}>
                {q.harder}
              </button>
              <button type="button" className={small} disabled={busy} onClick={() => onChange('easier')}>
                {q.easier}
              </button>
              <span className="flex-1" />
              {undoFrom !== undefined && (
                <button type="button" className={small} disabled={busy} title={m.undoEditTitle(undoFrom)} onClick={onUndoEdit} data-undo-edit>
                  {m.undoEdit}
                </button>
              )}
              <button type="button" className={`${small} inline-flex items-center gap-1`} disabled={busy} title={m.editTitle} onClick={() => setEditing(true)} data-edit>
                <PencilIcon size={13} /> {m.edit}
              </button>
              <button type="button" className={`${small} inline-flex items-center gap-1`} disabled={busy} title={m.askAboutTitle} onClick={onAsk} data-ask>
                <ChatIcon size={13} /> {m.askAbout}
              </button>
            </div>
          )}
        </>
      )}
      {working && (
        <div role="status" className="absolute inset-0 flex items-center justify-center bg-surface/80 text-[13px] font-medium text-ink">
          {q.working}
        </div>
      )}
    </article>
  );
}

/** The red chip's words: the first failed check, in a few words ("Very close to a past paper question"). */
function warnLabel(warnings: readonly Finding[], m: Messages<typeof STUDIO_CHAT_MESSAGES>, f: Messages<typeof STUDIO_FINDING_MESSAGES>): string {
  const copy = warnings.find((w) => w.id === 'copy.close');
  if (copy) {
    const kind = ({ bank: f.copyKindBank, mine: f.copyKindMine, paper: f.copyKindPaper, example: f.copyKindExample, draft: f.copyKindDraft } as Record<string, string>)[String(copy.params?.with ?? 'bank')] ?? f.copyKindBank;
    return m.warnCopy(kind);
  }
  // k-0554: a draft off its reference's concept says so, not "Format problem".
  if (warnings.some((w) => w.id === 'topic.off')) return m.warnTopic;
  return m.warnShape;
}
