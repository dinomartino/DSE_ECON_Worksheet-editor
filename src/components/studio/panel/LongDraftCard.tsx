'use client';

import { useMemo, useState } from 'react';
import { PastPaperSheet } from '@/components/pastpapers/PastPaperSheet';
import { useMessages } from '@/i18n/language';
import { draftQuestion, topicName, topicOfCode, type DraftNote } from '@/lqDraft';
import { readNearCopy } from '@/lqDraft/nearNote';
import { sidesOf } from '@/questionStudio/session';
import { questionMarks } from '@/model/marks';
import type { LanguageMode, Worksheet } from '@/model/types';
import type { PastPaperItem } from '@/pastpapers/pack';
import { notify } from '@/store/notices';
import type { LongChatDraft } from '../chat/chatTypes';
import { longAcceptable } from '../chat/longChat';
import { LONG_CHAT_MESSAGES } from '../chat/long.messages';
import { Chip } from '../parts';
import { similarOf } from '../similar';
import { SIMILAR_MESSAGES } from '../similar.messages';
import { SimilarLink, type DraftSide } from '../SimilarQuestion';
import { acceptDrafts, usePaperChat } from './paperChat';

type M = ReturnType<typeof useMessages<typeof LONG_CHAT_MESSAGES>>;

function noteText(note: DraftNote, m: M): string {
  switch (note.code) {
    case 'total':
      return `${m.noteTotal}: ${note.detail}`;
    case 'parts':
      return `${m.noteParts}: ${note.detail}`;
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
    case 'figures':
      return m.noteFigures;
    default:
      return note.detail;
  }
}

/** The near-copy note, the question it names a button that opens it beside the draft (k-1088). */
function NearCopyNote({ note, draft, worksheet, language }: { note: DraftNote; draft: DraftSide; worksheet: Worksheet; language: LanguageMode }) {
  const m = useMessages(LONG_CHAT_MESSAGES);
  const s = useMessages(SIMILAR_MESSAGES);
  const near = readNearCopy(note.detail);
  const question = near && similarOf(near.id);
  if (!near || !question) return noteText(note, m);
  const [before, after] = s.near(near.percent).split('~');
  return (
    <>
      {m.noteNearCopy}: {before}
      <SimilarLink question={question} draft={draft} worksheet={worksheet} language={language} />
      {after}
    </>
  );
}

const small =
  'inline-flex min-h-8 cursor-pointer items-center rounded-lg border border-line bg-surface px-2.5 text-[12.5px] text-ink hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11';

/**
 * An LQ the ✦ Write chat wrote (k-0827: the Draft an LQ dialog's review, as a card in the
 * reply): where it would go, its total and version, the notes to read first, the question as it
 * will print (its marking scheme on demand), the real LQ it was written like, and Accept (one
 * ⌘Z) / Reject / Try again. Accepted, it says which question it became.
 */
export function LongDraftCard({
  draft,
  number,
  worksheet,
  language,
  busy,
  readOnly,
  onJump,
}: {
  draft: LongChatDraft;
  /** "would be Q5", or the question it became. */
  number?: string;
  worksheet: Worksheet;
  language: LanguageMode;
  busy: boolean;
  readOnly: boolean;
  onJump: (draftId: string) => void;
}) {
  const m = useMessages(LONG_CHAT_MESSAGES);
  const [scheme, setScheme] = useState(false);
  const item = useMemo((): PastPaperItem => {
    const question = draftQuestion(draft.draft, { keyPoint: draft.keyPoints[0], ...(draft.topic ? { topic: draft.topic } : {}), answerSpace: false });
    return { topicId: '', docId: worksheet.id, question, source: { exam: 'other', tag: '' }, provenance: { en: '', zh: '' }, excerpt: { en: '', zh: '' }, searchText: '', marks: questionMarks(question) };
  }, [draft.draft, draft.keyPoints, draft.topic, worksheet.id]);
  const store = usePaperChat.getState();
  // k-0840: our LQ topic, in the paper's language (topic names are paper words, k-0500); none on an older draft.
  const topic = topicOfCode(draft.topic) ? draft.topic : undefined;
  const live = longAcceptable(draft);
  const versions = draft.older.length + 1;
  const accept = () => {
    const result = acceptDrafts([draft.id]);
    if (!result.ok) notify({ id: 'lq-not-added', tone: 'info', body: result.reason === 'readOnly' ? m.readOnly : m.notAdded });
  };
  return (
    <article className="mt-2 shrink-0 overflow-hidden rounded-xl border border-line bg-surface" data-long-draft={draft.no} data-state={draft.state} data-print-hide>
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-3 py-2 text-[12px]">
        <span className="font-semibold text-ink">{m.cardHead(draft.no)}</span>
        {number && <span className="text-accent-ink" data-long-number>{draft.state === 'added' ? m.inPaper(number) : m.wouldBe(number)}</span>}
        <span className="tabular-nums text-ink-muted">{m.marksTotal(item.marks ?? 0)}</span>
        {topic && (
          <span className="min-w-0 text-ink-muted" data-long-topic={topic}>
            · {m.cardTopic(topicName(topic, sidesOf(language)))}
          </span>
        )}
        <span className="flex-1" />
        {versions > 1 && <span className="text-ink-subtle" data-long-version={versions}>{m.version(versions, versions)}</span>}
        {draft.state === 'added' ? <Chip tone="ok">✓</Chip> : draft.state === 'rejected' ? <Chip tone="idle">{m.rejected}</Chip> : null}
      </header>
      {draft.pickChanged && live && (
        <p className="border-b border-line px-3 py-1.5 text-[12px] text-accent-ink" data-long-pick-changed>
          {m.changedPick}
        </p>
      )}
      {draft.notes.length > 0 && live && (
        <div className="border-b border-line bg-warn-soft px-3 py-2" data-long-notes={draft.notes.length}>
          <span className="text-[12px] font-medium text-warn-ink">{m.notesHead}</span>
          <ul className="mt-1 list-disc pl-5 text-[12px] leading-snug text-ink">
            {draft.notes.map((note, i) => (
              <li key={`${note.code}${i}`} data-long-note={note.code}>
                {note.code === 'nearCopy' ? <NearCopyNote note={note} draft={{ name: m.cardHead(draft.no), item, doc: worksheet, marks: item.marks }} worksheet={worksheet} language={language} /> : noteText(note, m)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {draft.state !== 'rejected' && (
        <div className="bg-white px-2 pt-1" data-long-sheet>
          <PastPaperSheet item={item} doc={worksheet} language={language} compact scheme={scheme} eager />
        </div>
      )}
      <div className="flex flex-col gap-1.5 border-t border-line px-3 py-2 text-[12px] leading-snug text-ink-muted">
        {draft.state !== 'rejected' && (
          <button type="button" onClick={() => setScheme((v) => !v)} aria-expanded={scheme} className="w-max cursor-pointer text-left text-accent-ink underline-offset-2 hover:underline" data-long-scheme>
            {scheme ? m.hideScheme : `${m.showScheme} ▸`}
          </button>
        )}
        <p data-long-examples={draft.examples.length}>
          {draft.examples.length ? m.examplesHead(draft.examples.length, draft.examples.join(', ')) : draft.own?.length ? m.examplesOnlyOwn(draft.own.join(', ')) : m.examplesNone}
        </p>
        {draft.examples.length > 0 && draft.own?.length ? <p data-long-own={draft.own.length}>{m.examplesOwn(draft.own.join(', '))}</p> : null}
        <p className="text-ink-subtle">{m.aiMade}</p>
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
          {draft.state === 'rejected' ? (
            <button type="button" className={small} onClick={() => store.setDraftState(draft.id, 'open')} data-long-bring-back>
              {m.bringBack}
            </button>
          ) : draft.state === 'added' ? (
            <button type="button" className={small} onClick={() => onJump(draft.id)} data-long-jump>
              → {m.show}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="inline-flex min-h-8 cursor-pointer items-center rounded-lg bg-cta px-3 text-[12.5px] font-medium text-on-cta hover:bg-cta-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11"
                title={m.acceptTitle}
                disabled={readOnly}
                onClick={accept}
                data-long-accept
              >
                ✓ {m.accept}
              </button>
              <button type="button" className={small} onClick={() => store.setDraftState(draft.id, 'rejected')} data-long-reject>
                ✕ {m.reject}
              </button>
              <button type="button" className={small} disabled={busy} title={m.tryAgainTitle} onClick={() => void store.tryAgainLong(draft.id)} data-long-again>
                {m.tryAgain}
              </button>
              <button type="button" className={small} onClick={() => onJump(draft.id)} data-long-jump>
                → {m.show}
              </button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}
