import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { QuestionAiChip } from './QuestionAiChip';

/**
 * The selected question's ✦ AI chip covers none of its text (k-0838, u-6pw1). It sat inside the
 * box over the first line (`absolute -top-3 right-1`), so a teacher editing a stem could neither
 * see nor click the words under it. It is now drawn outside the box at its upper-right corner, in
 * the sheet's wrapper (the sheet clips what overflows it). jsdom-free: the placement, the taps and
 * the "covers no text" measurement are proven in a browser by `scripts/question-ai-chip-verify.mjs`
 * on six devices; this pins the markup they rely on.
 */
const page = () => renderToStaticMarkup(<QuestionAiChip questionId="q1" />);
const classOf = (html: string) => /<button[^>]*class="([^"]*)"/.exec(html)?.[1] ?? '';

describe('the question ✦ AI chip on the page', () => {
  it('leaves only an unseen anchor in the box: the chip waits hidden until it is placed outside', () => {
    const html = page();
    expect(html).toContain('data-question-ai-anchor="q1"');
    // The server render and the first commit: in the box, but not shown (preflight's [hidden]).
    expect(html).toMatch(/<button[^>]*hidden=""[^>]*data-question-ai="q1"/);
  });

  it('is never placed over the box: no inside-corner offsets, left of the corner it starts from', () => {
    const cls = classOf(page()).split(/\s+/);
    for (const inside of ['-top-3', 'right-1', 'right-24', 'top-0', 'right-0']) expect(cls).not.toContain(inside);
    expect(cls).toContain('absolute');
    // Clear of the box (whose padding is already 4 px past the words).
    expect(cls).toContain('ml-1');
  });

  it('reaches out for the pointer on every side but the text’s', () => {
    const cls = classOf(page()).split(/\s+/);
    expect(cls).toContain('before:left-0');
    expect(cls).not.toContain('before:-inset-2.5');
    expect(cls).toEqual(expect.arrayContaining(['before:-inset-y-2.5', 'before:right-[calc(var(--chip-reach,10px)*-1)]']));
  });

  it('keeps a 44 px tall target on a touch screen at any page zoom and any fit (counter-scaled)', () => {
    const cls = classOf(page());
    expect(cls).toContain('pointer-coarse:h-[calc(24px*var(--sheet-counter,1)*var(--chip-fit,1))]');
    // (chip height − 44) / 2 above and below: chip + both = 44 px × the counter-scale.
    expect(cls).toContain('pointer-coarse:before:top-[calc((24px*var(--chip-fit,1)-44px)/2*var(--sheet-counter,1))]');
    expect(cls).toContain('pointer-coarse:before:bottom-[calc((24px*var(--chip-fit,1)-44px)/2*var(--sheet-counter,1))]');
    expect(cls).not.toMatch(/group-hover|(^|\s)hover:(hidden|inline|block|flex)/);
  });

  it('is placed in the sheet wrapper, which clips nothing, by layout offsets the zoom leaves alone', () => {
    const src = readFileSync(new URL('./QuestionAiChip.tsx', import.meta.url), 'utf8');
    expect(src).toContain("closest<HTMLElement>('[data-page-index]')");
    expect(src).toContain('createPortal(');
    const preview = readFileSync(new URL('../preview/Preview.tsx', import.meta.url), 'utf8');
    // The sheet wrapper is positioned and does not clip; the sheet inside it does.
    expect(preview).toMatch(/data-page-index=\{pageIndex\} className="relative"/);
  });

  it('keeps the panel variant in the question panel header unchanged in place', () => {
    const html = renderToStaticMarkup(<QuestionAiChip questionId="q1" variant="panel" />);
    expect(html).not.toContain('data-question-ai-anchor');
    expect(classOf(html)).toContain('relative h-8');
    expect(html).toContain('✦ AI');
  });
});
