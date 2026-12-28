'use client';

import { useMessages, useUiLanguage } from '@/i18n/language';
import type { Side } from '@/model/textSlots';
import type { DrqNote, DrqSourceKind, FactOrigin } from '@/drqDraft/types';
import type { DrqPlace } from '../drq/drqEdit';
import { DRQ_CHAT_MESSAGES } from '../chat/drq.messages';

/** What the DRQ plan card and the DRQ card share (k-1029): words for kinds and origins, and the notes list. */

export type DrqWords = ReturnType<typeof useMessages<typeof DRQ_CHAT_MESSAGES>>;

/** One filled button to a card, the rest words alone (k-1148): a DRQ reads like a past-paper question, not a form. */
export const smallButton =
  'inline-flex min-h-7 cursor-pointer items-center rounded text-[12.5px] text-ink-muted underline-offset-2 hover:text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:no-underline disabled:opacity-50';
export const mainButton =
  'inline-flex min-h-8 cursor-pointer items-center rounded-lg bg-cta px-3 text-[12.5px] font-medium text-on-cta hover:bg-cta-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50';

export const KIND_ORDER: readonly DrqSourceKind[] = ['table', 'barChart', 'lineChart', 'text', 'views', 'forum', 'stakeholders', 'picture'];

export function kindWords(kind: DrqSourceKind, m: DrqWords): string {
  const words: Record<DrqSourceKind, string> = { table: m.kindTable, barChart: m.kindBarChart, lineChart: m.kindLineChart, text: m.kindText, views: m.kindViews, forum: m.kindForum, stakeholders: m.kindStakeholders, picture: m.kindPicture };
  return words[kind];
}

export function originWords(origin: FactOrigin, m: DrqWords): string {
  const words: Record<FactOrigin, string> = { brief: m.originBrief, article: m.originArticle, official: m.originOfficial, illustrative: m.originIllustrative };
  return words[origin];
}

/** The side the cards quote a DRQ in: the reader's own language when the DRQ has it, else the one it has. */
export function useReadingSide(sides: readonly Side[]): Side {
  const mine: Side = useUiLanguage() === 'en' ? 'en' : 'zh';
  return sides.includes(mine) ? mine : (sides[0] ?? 'en');
}

/** A draft's words on the side read, the other when that one is empty. */
export const say = (t: { en: string; zh: string } | undefined, side: Side): string => (t ? (t[side] || t.en || t.zh).trim() : '');

/** The places a change touched, as words: "Source B, (c), the facts". */
export const placeWords = (places: readonly DrqPlace[], m: DrqWords): string =>
  places.map((p) => (p.kind === 'source' ? m.source(p.letter) : p.kind === 'part' ? p.label : p.kind === 'facts' ? m.placeFacts : m.placeIntro)).join(m.listSep);

/** Every note, the broken rules (red ✕) before what to look at (amber !): never folded away, never fewer than there are. Plain lines, no box (k-1148). */
export function DrqNotes({ notes, head, className = '' }: { notes: readonly DrqNote[]; head: string; className?: string }) {
  const m = useMessages(DRQ_CHAT_MESSAGES);
  const zh = useUiLanguage() !== 'en';
  if (!notes.length) return null;
  const sorted = [...notes.filter((n) => n.severity === 'warn'), ...notes.filter((n) => n.severity !== 'warn')];
  return (
    <div className={`text-[12px] leading-snug ${className}`} data-drq-notes={notes.length}>
      <span className="text-ink-muted">{head}</span>
      <ul className="mt-0.5 flex flex-col gap-0.5 text-ink">
        {sorted.map((note, i) => (
          <li key={`${note.code}:${i}`} className="flex gap-1.5" data-drq-note={note.code} data-severity={note.severity}>
            <span aria-hidden className={`w-3 shrink-0 text-center font-bold ${note.severity === 'warn' ? 'text-danger-ink' : 'text-warn-ink'}`}>
              {note.severity === 'warn' ? '✕' : '!'}
            </span>
            <span className="min-w-0 break-words">
              <span className="font-medium">{m[`note_${note.code}`]}</span>
              {zh ? '：' : ': '}
              {(zh && note.zh) || note.detail}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
