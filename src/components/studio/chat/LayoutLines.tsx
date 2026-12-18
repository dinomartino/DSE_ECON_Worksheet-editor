import type { OutlineItem } from '@/lqDraft/layoutEdit';

/** The words LayoutLines prints, from its caller's catalogue. */
export interface LayoutWords {
  before(total: number): string;
  after(total: number): string;
  item(label: string, marks: number): string;
  whole: string;
}

/**
 * k-0970: a long question's layout before and after a change, leaf by leaf with its marks and
 * first words (an LQ draft's changed note in the ✦ Write chat; a paper question's layout card).
 */
export function LayoutLines({ layout, words }: { layout: { before: readonly OutlineItem[]; after: readonly OutlineItem[] }; words: LayoutWords }) {
  const total = (items: readonly OutlineItem[]) => items.reduce((n, i) => n + i.marks, 0);
  const side = (items: readonly OutlineItem[], head: string, attr: Record<string, true>, strong: boolean) => (
    <span className={`mt-1 block ${strong ? 'text-ink' : ''}`} {...attr}>
      <span className="block font-medium">{head}</span>
      {items.map((i, n) => (
        <span key={`${i.label}${n}`} className="block pl-3" data-layout-item>
          {words.item(i.label || words.whole, i.marks)}
          {i.words ? <span className="text-ink-subtle"> · {i.words}</span> : null}
        </span>
      ))}
    </span>
  );
  return (
    <span className="mt-0.5 block text-[12px] leading-snug text-ink-muted" data-layout-change>
      {side(layout.before, words.before(total(layout.before)), { 'data-layout-before': true }, false)}
      {side(layout.after, words.after(total(layout.after)), { 'data-layout-after': true }, true)}
    </span>
  );
}
