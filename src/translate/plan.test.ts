import { describe, expect, it } from 'vitest';
import { plain as plainOf } from '@/model/text';
import type { SlotGroup, TextSlot } from '@/model/textSlots';
import { CHUNK_CHARS, defaultTranslateOptions, planFromSlots, slotInScope } from './plan';
import type { TranslateOptions } from './types';

const Q = (id: string, n: number): SlotGroup => ({ kind: 'question', id, label: `Question ${n}` });
let seq = 0;
function slot(en: string, zh: string, extra: Partial<TextSlot> = {}): TextSlot {
  seq += 1;
  const group = extra.group ?? Q('q1', 1);
  return {
    path: `p${seq}`,
    text: { en: en ? [{ text: en }] : [], zh: zh ? [{ text: zh }] : [] },
    kind: 'part',
    role: 'print',
    group,
    questionId: group.kind === 'question' ? group.id : undefined,
    flowId: group.id,
    blockIds: [],
    ...extra,
  };
}

const options = (over: Partial<TranslateOptions> = {}): TranslateOptions => ({
  ...defaultTranslateOptions({ language: 'bilingual', version: 'student' }, true),
  ...over,
});
const paper = { kind: 'paper' } as const;

describe('planFromSlots', () => {
  it('takes the direction from the missing side, never the mode', () => {
    const plan = planFromSlots('ws', [slot('Explain.', ''), slot('', '解釋。'), slot('Both', '兩者'), slot('', '')], paper, options());
    expect([...plan.jobs.values()].map((j) => [j.direction, j.slots[0].side])).toEqual([['toZh', 'zh'], ['toEn', 'en']]);
    expect(plan.counts).toMatchObject({ toZh: 1, toEn: 1, requests: 2 });
  });

  it('snapshots the target exactly as read, whitespace included', () => {
    const s = slot('Explain.', ' ');
    const job = [...planFromSlots('ws', [s], paper, options()).jobs.values()][0];
    expect(job.slots[0]).toEqual({ path: s.path, side: 'zh', sourceSnapshot: s.text.en, targetSnapshot: [{ text: ' ' }] });
  });

  it('re-translates only for scopes other than the paper', () => {
    const s = slot('Explain.', '解釋。');
    expect(planFromSlots('ws', [s], paper, options({ retranslate: 'zh' })).jobs.size).toBe(0);
    const plan = planFromSlots('ws', [s], { kind: 'paths', paths: [s.path] }, options({ retranslate: 'zh' }));
    expect([...plan.jobs.values()][0]).toMatchObject({ direction: 'toZh', replacing: true });
    expect(plan.counts.replaceable).toBe(1);
  });

  it('never copies a symbol over an existing target when re-translating', () => {
    const s = slot('2024', '2024年', { kind: 'tableCell' });
    const copySymbols = { toZh: true, toEn: true };
    const plan = planFromSlots('ws', [s], { kind: 'paths', paths: [s.path] }, options({ retranslate: 'zh', copySymbols }));
    expect(plan.copies).toEqual([]);
    expect(plan.jobs.size).toBe(0);
    expect(plan.counts.copied).toBe(0);
  });

  it('fills a 中文 side of English words, replacing it, and never uses it as context (k-0941)', () => {
    const diagram = { fallsBack: true, kind: 'flowNode' as const };
    const english = slot('Firms', 'Firms', diagram);
    const chinese = slot('Households', '住戶', diagram);
    const pair = slot('Firms and households', 'Firm and household', { kind: 'part' });
    const plan = planFromSlots('ws', [english, chinese, pair], paper, options());
    const jobs = [...plan.jobs.values()];
    expect(jobs.map((j) => [plainOf(j.source), j.direction, j.replacing])).toEqual([['Firms', 'toZh', true]]);
    // Other English under 中文 is left, and said (k-1095).
    expect(plan.kept).toEqual([pair.path]);
    expect(jobs[0].slots[0]).toEqual({ path: english.path, side: 'zh', sourceSnapshot: english.text.en, targetSnapshot: english.text.zh });
    expect(plan.counts.diagramLabels).toBe(1);
    // Only real Chinese is an example of the paper's wording.
    expect(plan.chunks[0].groups[0].context).toEqual([{ en: 'Households', zh: '住戶' }]);
  });

  it('never writes over swapped boxes, reads them as a source for English, or uses them as context (k-1095)', () => {
    const swapped = slot('廠商', 'Firms');
    const stem = slot('Explain.', '');
    const scope = { kind: 'paths' as const, paths: [swapped.path] };
    const fill = planFromSlots('ws', [swapped, stem], paper, options());
    expect([...fill.jobs.values()].flatMap((j) => j.slots.map((s) => s.path))).toEqual([stem.path]);
    expect(fill.copies).toEqual([]);
    expect(fill.kept).toEqual([swapped.path]);
    expect(fill.chunks[0].groups[0].context).toEqual([]);
    // Re-translate English would send 'Firms' as Chinese and write over the English box.
    const english = planFromSlots('ws', [swapped], scope, options({ retranslate: 'en' }));
    expect(english.jobs.size).toBe(0);
  });

  it('leaves other English under 中文 except for Re-translate 中文, and never reads it as 中文 (k-1095)', () => {
    const other = slot('Households', 'Consumers');
    const scope = { kind: 'paths' as const, paths: [other.path] };
    const fill = planFromSlots('ws', [other], paper, options());
    expect([fill.jobs.size, fill.copies, fill.kept]).toEqual([0, [], [other.path]]);
    // Re-translate English would send 'Consumers' as Chinese and write over 'Households'.
    const english = planFromSlots('ws', [other], scope, options({ retranslate: 'en' }));
    expect([english.jobs.size, english.kept]).toEqual([0, undefined]);
    // Asked for by name: the 中文 box is replaced, and nothing is reported as left.
    const zh = planFromSlots('ws', [other], scope, options({ retranslate: 'zh' }));
    expect([...zh.jobs.values()].map((j) => [plainOf(j.source), j.direction])).toEqual([['Households', 'toZh']]);
    expect(zh.kept).toBeUndefined();
  });

  it('filters by scope, role, unprinted and diagram labels', () => {
    const other = slot('Other.', '', { group: Q('q2', 2) });
    const teacher = slot('Model answer.', '', { role: 'teacher' });
    const hidden = slot('Footer.', '', { unprinted: true });
    const label = slot('Price', '', { kind: 'diagramLabel', fallsBack: true, blockIds: ['fig', 'd1'] });
    const all = [slot('Stem.', ''), other, teacher, hidden, label];
    expect(planFromSlots('ws', all, { kind: 'questions', ids: ['q2'] }, options()).jobs.size).toBe(1);
    expect(planFromSlots('ws', all, paper, options({ includeTeacher: false })).counts).toMatchObject({ toZh: 3, teacher: 0 });
    expect(planFromSlots('ws', all, paper, options({ includeDiagramLabels: false })).counts.diagramLabels).toBe(0);
    expect(planFromSlots('ws', all, paper, options()).counts).toMatchObject({ toZh: 4, teacher: 1, diagramLabels: 1 });
    expect(planFromSlots('ws', all, { kind: 'block', blockId: 'd1' }, options()).jobs.size).toBe(1);
    expect(planFromSlots('ws', all, { kind: 'block', blockId: 'd1', questionId: 'q2' }, options()).jobs.size).toBe(0);
  });

  it('never plans alt text, even with teacher text included; teacher text still goes', () => {
    const alt = slot('A demand curve', '', { kind: 'altText', role: 'meta', blockIds: ['img'] });
    const teacher = slot('Model answer.', '', { role: 'teacher' });
    const bothAlt = slot('A curve', '一條曲線', { kind: 'altText', role: 'meta', blockIds: ['img'] });
    const plan = planFromSlots('ws', [alt, teacher, bothAlt, slot('Explain.', '')], paper, options({ includeTeacher: true }));
    expect([...plan.jobs.values()].flatMap((j) => j.slots.map((s) => s.path))).not.toContain(alt.path);
    expect(plan.counts).toMatchObject({ toZh: 2, teacher: 1, contextLines: 0 });
    const block = { kind: 'block', blockId: 'img' } as const;
    expect(planFromSlots('ws', [alt, bothAlt], block, options({ retranslate: 'zh' })).jobs.size).toBe(0);
  });

  it('copies symbol-only text per direction, never diagram text', () => {
    const cell = slot('2024', '', { kind: 'tableCell' });
    const tick = slot('Q0', '', { kind: 'tickLabel', fallsBack: true });
    const on = planFromSlots('ws', [cell, tick], paper, options({ copySymbols: { toZh: true, toEn: false } }));
    expect(on.jobs.size).toBe(0);
    expect(on.copies).toEqual([{ path: cell.path, side: 'zh', sourceSnapshot: cell.text.en, targetSnapshot: [], next: [{ text: '2024' }] }]);
    // The tick is never copied, so Setup's copy row doesn't count it either.
    expect(on.counts).toMatchObject({ symbols: { toZh: 1, toEn: 0 }, copied: 1 });
    const off = planFromSlots('ws', [cell, tick], paper, options({ copySymbols: { toZh: false, toEn: true } }));
    expect(off.copies).toEqual([]);
  });

  it("an area's or free label's DWL / TR is worded from the glossary; a curve's letters still fall back", () => {
    const area = slot('DWL', '', { kind: 'diagramLabel', fallsBack: true, path: 'q:1/b:d/d/area:a1' });
    const free = slot(' TR ', '', { kind: 'diagramLabel', fallsBack: true, path: 'q:1/b:d/d/label:l1' });
    const curve = slot('TR', '', { kind: 'diagramLabel', fallsBack: true, path: 'q:1/b:d/d/curve:c1' });
    const page = slot('DWL', '', { kind: 'tableCell' });
    const toEn = slot('', 'DWL', { kind: 'diagramLabel', fallsBack: true, path: 'q:1/b:d/d/area:a2' });
    const plan = planFromSlots('ws', [area, free, curve, page, toEn], paper, options());
    expect(plan.copies.map((c) => c.path)).toEqual([area.path, free.path]);
    expect([...(plan.worded ?? [])]).toEqual([[area.path, 'deadweight loss'], [free.path, 'total revenue']]);
    expect(plan.jobs.size).toBe(0);
    expect(plan.counts.copied).toBe(2);
    // Re-translating never replaces a label the teacher already has.
    const both = slot('DWL', 'DWL', { kind: 'diagramLabel', fallsBack: true, path: 'q:1/b:d/d/area:a3' });
    expect(planFromSlots('ws', [both], { kind: 'paths', paths: [both.path] }, options({ retranslate: 'zh' })).copies).toEqual([]);
  });

  it('defaults symbol copies on in a one-language edition, off in bilingual (u-0xkl)', () => {
    expect(defaultTranslateOptions({ language: 'zh', version: 'student' }, true).copySymbols).toEqual({ toZh: true, toEn: true });
    expect(defaultTranslateOptions({ language: 'en', version: 'student' }, true).copySymbols).toEqual({ toZh: true, toEn: true });
    expect(defaultTranslateOptions({ language: 'bilingual', version: 'student' }, false).copySymbols).toEqual({ toZh: false, toEn: false });
  });

  it('dedupes by kind class, keeping every slot', () => {
    const a = slot('Price ($)', '', { kind: 'axisTitle' });
    const b = slot('Price ($)', '', { kind: 'tableCell', group: Q('q2', 2) });
    const c = slot('Price ($)', '', { kind: 'paragraph' });
    const plan = planFromSlots('ws', [a, b, c], paper, options());
    expect(plan.jobs.size).toBe(2);
    expect(plan.jobs.get('t1')!.slots.map((s) => s.path)).toEqual([a.path, b.path]);
    expect(plan.counts.toZh).toBe(3);
  });

  it('gives context from the same group only, capped, teacher context only when included', () => {
    const slots = [
      slot('Refer to Figure 1.', '參考圖1。'),
      slot('Model answer.', '參考答案。', { role: 'teacher' }),
      slot('Elsewhere.', '其他。', { group: Q('q2', 2) }),
      slot('Explain.', ''),
    ];
    const plan = planFromSlots('ws', slots, paper, options({ includeTeacher: false }));
    expect(plan.chunks[0].groups[0].context).toEqual([{ en: 'Refer to Figure 1.', zh: '參考圖1。' }]);
    expect(planFromSlots('ws', slots, paper, options()).counts.contextLines).toBe(2);
    const long = Array.from({ length: 30 }, (_, i) => slot(`Sentence number ${i} is long enough.`, `第${i}句句子。`));
    expect(planFromSlots('ws', [...long, slot('Explain.', '')], paper, options()).counts.contextLines).toBeLessThan(30);
  });

  it('packs single-direction chunks at group boundaries, within the caps', () => {
    const long = (n: number) => 'x'.repeat(n);
    const slots = [
      ...Array.from({ length: 3 }, (_, i) => slot(`${long(1500)} ${i}`, '', { group: Q(`g${i}`, i) })),
      slot('', '解釋。'),
    ];
    const plan = planFromSlots('ws', slots, paper, options());
    expect(plan.chunks.map((c) => [c.direction, c.groups.length])).toEqual([['toZh', 2], ['toZh', 1], ['toEn', 1]]);
    expect(plan.chunks.every((c) => c.sourceChars <= CHUNK_CHARS)).toBe(true);
    const many = Array.from({ length: 70 }, (_, i) => slot(`Line ${i} here.`, ''));
    const split = planFromSlots('ws', many, paper, options());
    expect(split.chunks.map((c) => c.groups[0].jobKeys.length)).toEqual([60, 10]);
    expect(split.chunks.every((c) => c.groups[0].groupKey === 'q:q1')).toBe(true);
  });

  it('notes wording around a derived value', () => {
    const s = slot('There are ', '', { kind: 'wording', aroundValue: 'before', group: { kind: 'document', label: 'Title & instructions' } });
    const job = [...planFromSlots('ws', [s], paper, options()).jobs.values()][0];
    expect(job).toMatchObject({ groupKey: 'document', aroundValue: 'before', note: 'printed before a value the app fills in' });
  });
});

describe('slotInScope', () => {
  it('matches flow items and paths', () => {
    const s = slot('a', '', { flowId: 'L1', path: 'l:L1/text' });
    expect(slotInScope(s, { kind: 'flowItems', ids: ['L1'] })).toBe(true);
    expect(slotInScope(s, { kind: 'paths', paths: ['l:L1/text'] })).toBe(true);
    expect(slotInScope(s, { kind: 'paths', paths: ['x'] })).toBe(false);
  });
});
