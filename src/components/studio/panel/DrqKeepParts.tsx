'use client';

import { useState } from 'react';
import { PartChips } from '@/components/pastpapers/PastPaperLqCard';
import { drqPieces, partsAsked, sourcesFor, type DrqDraft } from '@/drqDraft';
import { mainButton, smallButton, type DrqWords } from './drqParts';

/**
 * "Keep a part…" (k-1078 step 5): tick parts, see which Sources come with them and what they will
 * be called, and keep them as one question. A part that speaks of another's answer asks for it.
 */
export function DrqKeepParts({ draft, busy, m, onKeep, onClose }: { draft: DrqDraft; busy: boolean; m: DrqWords; onKeep: (letters: string[]) => void; onClose: () => void }) {
  const [ticked, setTicked] = useState<readonly string[]>([]);
  const parts = drqPieces(draft).map(({ letter, marks }) => ({ letter, marks }));
  // In printed order; a letter another version doesn't have is no longer ticked.
  const letters = parts.map((p) => p.letter).filter((l) => ticked.includes(l));
  const toggle = (l: string) => setTicked(letters.includes(l) ? letters.filter((x) => x !== l) : [...letters, l]);
  const marks = parts.filter((p) => letters.includes(p.letter)).reduce((n, p) => n + p.marks, 0);
  const whole = letters.length === parts.length;
  const list = (all: readonly string[]) => all.map((l) => `(${l})`).join(m.listSep);
  const now = letters.map((_, i) => parts[i].letter);
  return (
    <section className="flex flex-col gap-1.5 border-t border-line bg-surface-sunken px-3 py-2.5 text-[12px] leading-snug" aria-label={m.keepPartsHead} data-drq-keep-parts>
      <p className="font-medium text-ink">{m.keepPartsHead}</p>
      <PartChips parts={parts} taken={letters} title={m.keepPartsTick} onToggle={toggle} />
      {letters.length > 0 && !whole && (
        <p className="text-ink-muted" data-drq-parts-with>
          {m.keepPartsWith(sourcesFor(draft, letters).join(m.listSep))}
          {letters.some((l, i) => l !== now[i]) && ` ${m.keepPartsLetters(list(letters), list(now))}`}
        </p>
      )}
      {partsAsked(draft, letters).map(({ by, needs }) => (
        <p key={by + needs} className="flex flex-wrap items-center gap-1.5 text-warn-ink" data-drq-parts-asks={needs}>
          {m.keepPartsAsks(`(${by})`, `(${needs})`)}
          <button type="button" className={smallButton} onClick={() => toggle(needs)}>
            {m.keepPartsAlso(`(${needs})`)}
          </button>
        </p>
      ))}
      <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
        <button type="button" className={mainButton} disabled={busy || !letters.length} onClick={() => onKeep(letters)} data-drq-keep-ticked>
          {!letters.length ? m.keepPartsNone : whole ? m.keepPartsWhole(marks) : m.keepPartsDo(list(letters), marks)}
        </button>
        <button type="button" className={smallButton} onClick={onClose} data-drq-keep-parts-close>
          {m.keepPartsClose}
        </button>
      </div>
    </section>
  );
}
