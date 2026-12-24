'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { PastPaperSheet } from '@/components/pastpapers/PastPaperSheet';
import { Dialog, NoticeInsetSpacer } from '@/components/ui/Dialog';
import { useMessages } from '@/i18n/language';
import { useBank } from '@/library/useBank';
import { createWorksheet } from '@/model/factories';
import type { LanguageMode, Worksheet } from '@/model/types';
import type { PastPaperItem } from '@/pastpapers/pack';
import type { SheetDraft } from '@/questionStudio/session';
import type { Finding } from '@/questionStudio/types';
import { mineLabel } from './myQuestions';
import { findSimilar, isFound, nameInPaper, pastName, similarOf, type SimilarLookup, type SimilarQuestion } from './similar';
import { SIMILAR_MESSAGES } from './similar.messages';
import { draftItem } from './studioView';

/** The page and fonts an MC draft's preview is drawn in, as on its card. */
const FRAME = createWorksheet();

/** The draft as its card draws it. */
export interface DraftSide {
  /** "LQ · draft 3". */
  name: string;
  item: PastPaperItem;
  doc: Worksheet;
  marks?: number;
}

interface LinkProps {
  question: SimilarQuestion;
  draft: DraftSide;
  /** The open paper: a question of its own is read as it is now. */
  worksheet: Worksheet;
  language: LanguageMode;
  /** The words of the button; absent = the question's name. */
  label?: (name: string) => string;
}

/**
 * The name of the question a draft is close to, as a button that opens it beside the draft
 * (k-1088, u-1gbd: "click and preview that question directly to compare"). Only reads: neither the
 * paper nor the draft changes, and closing puts the focus back on the name.
 */
export function SimilarLink(props: LinkProps) {
  const { question, language } = props;
  if (question.from === 'bank') return <LinkButton {...props} name={pastName(question.source, language)} />;
  const here = question.docId === props.worksheet.id ? nameInPaper(props.worksheet, question.questionId) : undefined;
  return here ? <LinkButton {...props} name={here} /> : <OwnLink {...props} docId={question.docId} questionId={question.questionId} />;
}

/**
 * The same for a multiple-choice draft: its near-copy finding says what kind of question it is
 * close to, so the button after it names the question. Nothing for another finding, or one a
 * build before k-1088 saved (it kept no id).
 */
export function SimilarFinding({ finding, entry, worksheet = FRAME, language, name }: { finding: Finding; entry: SheetDraft; worksheet?: Worksheet; language: LanguageMode; name: string }) {
  const m = useMessages(SIMILAR_MESSAGES);
  const closest = finding.params?.closest;
  const question = useMemo(() => (typeof closest === 'string' ? similarOf(closest) : undefined), [closest]);
  const item = useMemo(() => (question ? draftItem(entry) : undefined), [question, entry]);
  if (!question || !item) return null;
  return (
    <>
      {' '}
      <SimilarLink question={question} draft={{ name, item, doc: FRAME }} worksheet={worksheet} language={language} label={m.compareWith} />
    </>
  );
}

/** One of the teacher's own in another paper: its name is in the library's index. */
function OwnLink({ docId, questionId, ...props }: LinkProps & { docId: string; questionId: string }) {
  const m = useMessages(SIMILAR_MESSAGES);
  const row = useBank().rows.find((r) => r.docId === docId && r.questionId === questionId);
  return <LinkButton {...props} name={row ? mineLabel(row.docTitle, row.number) : m.oneOfYours} />;
}

function LinkButton({ question, draft, worksheet, language, label, name }: LinkProps & { name: string }) {
  const m = useMessages(SIMILAR_MESSAGES);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }, []);
  return (
    <>
      <button
        ref={button}
        type="button"
        title={m.compareTitle}
        aria-label={m.compareWith(name)}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="cursor-pointer rounded text-left font-medium text-accent-ink underline underline-offset-2 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:min-h-11"
        data-similar-open={question.from}
      >
        {label ? label(name) : name}
      </button>
      {/* On the page itself: the chat scrolls and clips what is inside it. */}
      {open && createPortal(<SimilarDialog question={question} name={name} draft={draft} worksheet={worksheet} language={language} onClose={close} />, document.body)}
    </>
  );
}

function SimilarDialog({ question, name, draft, worksheet, language, onClose }: Omit<LinkProps, 'label'> & { name: string; onClose: () => void }) {
  const m = useMessages(SIMILAR_MESSAGES);
  const [found, setFound] = useState<SimilarLookup>();
  // Looked up once, when it opens: the paper it reads is the one behind the window.
  const [asked] = useState({ question, worksheet });
  useEffect(() => {
    let live = true;
    void findSimilar(asked.question, asked.worksheet).then((value) => live && setFound(value));
    return () => {
      live = false;
    };
  }, [asked]);
  return (
    <div data-print-hide data-similar-dialog>
      <Dialog title={m.heading} description={m.headingNote} onClose={onClose} size="large" scrollBody={false}>
        <SimilarPanes from={question.from} name={name} found={found} draft={draft} language={language} />
      </Dialog>
    </div>
  );
}

/** The two questions: side by side, each scrolling on its own; one under the other in a narrow window. */
export function SimilarPanes({ from, name, found, draft, language }: { from: SimilarQuestion['from']; name: string; found: SimilarLookup | undefined; draft: DraftSide; language: LanguageMode }) {
  const m = useMessages(SIMILAR_MESSAGES);
  const several = isFound(found) && found.sheets.length > 1;
  return (
    <div className="@container flex min-h-0 flex-1 flex-col bg-desk">
      <div className="scroll-slim min-h-0 flex-1 overflow-y-auto @min-[46rem]:grid @min-[46rem]:grid-cols-2 @min-[46rem]:overflow-hidden">
        <Pane kind={from === 'bank' ? m.pastPaper : m.yours} name={name} marks={isFound(found) && found.marks !== undefined ? m.marks(found.marks) : undefined} side="original">
          {found === undefined ? (
            <p role="status" className="text-[13px] text-ink-muted">
              {m.loading}
            </p>
          ) : !isFound(found) ? (
            <p role="status" className="rounded-xl border border-line bg-surface px-3.5 py-3 text-[13px] leading-relaxed text-ink" data-similar-missing={found.missing}>
              {m[found.missing]}
            </p>
          ) : (
            <>
              {found.partial && (
                <p role="status" className="text-[12.5px] leading-relaxed text-warn-ink" data-similar-partial>
                  {m.somePartsMissing}
                </p>
              )}
              {found.sheets.map(({ item, doc }) => (
                <div key={item.question.id} data-similar-sheet={item.question.id}>
                  {/* The bank files a long question's parts by topic: each sheet says which parts it holds. */}
                  {several && <p className="mb-1 text-[12px] font-medium text-ink-muted">{pastName(item.source, language)}</p>}
                  <PastPaperSheet item={item} doc={doc} language={language} compact scheme eager />
                </div>
              ))}
            </>
          )}
        </Pane>
        <Pane kind={m.draft} name={draft.name} marks={draft.marks !== undefined ? m.marks(draft.marks) : undefined} side="draft">
          <PastPaperSheet item={draft.item} doc={draft.doc} language={language} compact scheme eager />
        </Pane>
      </div>
    </div>
  );
}

/** One question under its name. A tab stop, so the keyboard can scroll it. */
function Pane({ kind, name, marks, side, children }: { kind: string; name: string; marks?: string; side: 'original' | 'draft'; children: ReactNode }) {
  return (
    <section
      aria-label={`${kind}: ${name}`}
      tabIndex={0}
      className="scroll-slim min-w-0 border-line px-4 pb-4 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent not-first:border-t @min-[46rem]:min-h-0 @min-[46rem]:overflow-y-auto @min-[46rem]:not-first:border-l @min-[46rem]:not-first:border-t-0"
      data-similar-pane={side}
    >
      <header className="sticky top-0 z-10 -mx-4 mb-3 flex items-baseline gap-2 border-b border-line bg-surface px-4 py-2">
        <span className="shrink-0 text-[12px] text-ink-muted">{kind}</span>
        <h3 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink">{name}</h3>
        {marks && <span className="shrink-0 text-[12px] tabular-nums text-ink-muted">{marks}</span>}
      </header>
      <div className="flex flex-col gap-3">{children}</div>
      <NoticeInsetSpacer />
    </section>
  );
}
