import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { choiceQuestion } from '@/library/testKit';
import { UiLanguageOverride } from '@/i18n/language';
import { createImageBlock, createWorksheet } from '@/model/factories';
import { bi } from '@/model/text';
import type { Question } from '@/model/types';
import { parseManifest, parseTopic, type Manifest, type PastPaperItem, type TopicEntry } from '@/pastpapers/pack';
import { buildLqPack } from '@/test/pastpaperLqFixture';
import { longReferenceOf } from './longReference';
import { keepEntries, referenceOf, ReferencePicker } from './ReferencePicker';
import { ThisPaperPane } from './ThisPaperPane';
import { REFERENCE_PICKER_MESSAGES } from './picker.messages';

const ENTRY: TopicEntry = { id: 'demand', title: { en: 'Demand', zh: '需求' }, order: 1, file: 'topics/demand.json' };

function past(tag: string, en: string): Question {
  const q = choiceQuestion(en, `${en}（中）`, ['C.individual-demand', tag]);
  return { ...q, id: `pp-${tag.replaceAll('/', '_')}`, answerIndex: 1, provenance: bi(`Source ${tag}`, `出處 ${tag}`), lineage: { rootId: `pp:${tag}` } } as Question;
}

const plain = past('DSE2019/P1/Q15', 'Which good is scarce?');
const base = past('DSE2020/P1/Q3', 'Refer to the diagram.');
const figured = { ...base, blocks: [...(base as { blocks: unknown[] }).blocks, createImageBlock('data:image/png;base64,AAAA', 100, 80)] } as Question;
const doc = { ...createWorksheet(), id: 'pp-bank-demand', kind: 'bank' as const, questions: [plain, figured], flow: [{ type: 'question' as const, id: plain.id }, { type: 'question' as const, id: figured.id }] };
const items = parseTopic(JSON.parse(JSON.stringify(doc)), ENTRY)!.items;

const fake = vi.hoisted(() => ({ status: 'ready', items: [] as unknown[], docs: new Map<string, unknown>(), browse: {} as Record<string, unknown> }));
fake.items = items;
fake.docs = new Map([[ENTRY.id, doc]]);

vi.mock('@/components/pastpapers/usePastPaperBrowse', async (original) => {
  const real = await original<typeof import('@/components/pastpapers/usePastPaperBrowse')>();
  return {
    ...real,
    usePastPaperBrowse: () => ({
      base: fake.status === 'off' ? '' : 'x',
      bank: { status: fake.status, open: () => {} },
      topics: [ENTRY],
      topic: ENTRY,
      view: 'topic',
      setView: () => {},
      setTopic: () => {},
      setSitting: () => {},
      yearGroups: [],
      sitting: undefined,
      searchingAll: false,
      acrossBank: false,
      filters: real.NO_FILTERS,
      setFilters: () => {},
      poolSize: fake.items.length,
      entries: (fake.items as { topicId: string; question: { id: string }; source: { tag: string } }[]).map((item) => ({
        key: `${item.topicId}|${item.question.id}`,
        topicId: item.topicId,
        tag: item.source.tag,
        item,
      })),
      docOf: fake.docs,
      ...fake.browse,
    }),
  };
});
vi.mock('@/components/pastpapers/PastPaperSheet', () => ({ PastPaperSheet: () => <div data-sheet /> }));

const html = (open = true, ui: 'en' | 'zh-HK' = 'en') =>
  renderToStaticMarkup(
    <UiLanguageOverride.Provider value={ui}>
      <ReferencePicker open={open} onClose={() => {}} onPick={() => {}} language="en" />
    </UiLanguageOverride.Provider>,
  );

describe('ReferencePicker', () => {
  it('draws nothing while closed', () => {
    expect(html(false)).toBe('');
  });

  it('is a labelled modal with a card per question, the sheet drawn, and a diagram pill only on the figure', () => {
    const out = html();
    expect(out).toContain('role="dialog"');
    expect(out).toContain('Pick a question to write like');
    expect(out).toContain('data-picker-source="mine"');
    expect(out).toContain('aria-checked="true" data-picker-source="past"');
    expect(out).toContain('data-reference-card="DSE2019/P1/Q15"');
    expect(out).toContain('data-reference-card="DSE2020/P1/Q3"');
    expect(out.match(/data-sheet/g)).toHaveLength(2);
    expect(out.match(/data-reference-figure/g)).toHaveLength(1);
    expect(out).toContain('disabled=""');
    expect(out).toContain('Use as reference');
    expect(out).toContain('data-print-hide');
  });

  it('speaks 中文 in a 中文 interface', () => {
    const out = html(true, 'zh-HK');
    expect(out).toContain('選一條題目作參考');
    expect(out).toContain('我的題目');
    expect(out).toContain('只顯示有圖表的題目');
    expect(out).toContain('用作參考');
  });

  it('each MC card shows its key top right, in the card label too; a question with no key shows no badge (k-0929, u-ggpx)', () => {
    const out = html();
    expect(out.match(/data-reference-answer/g)).toHaveLength(2);
    expect(out).toContain(REFERENCE_PICKER_MESSAGES.answer.en('B'));
    expect(out).toContain(`aria-label="${REFERENCE_PICKER_MESSAGES.cardLabelAnswer.en('Source DSE2019/P1/Q15', 'B')}"`);
    // The badge is the title row's last chip: after the diagram pill, before the sheet.
    const figuredCard = out.slice(out.indexOf('data-reference-card="DSE2020/P1/Q3"'));
    expect(figuredCard.indexOf('data-reference-figure')).toBeLessThan(figuredCard.indexOf('data-reference-answer'));
    expect(figuredCard.indexOf('data-reference-answer')).toBeLessThan(figuredCard.indexOf('data-sheet'));
    expect(html(true, 'zh-HK')).toContain(REFERENCE_PICKER_MESSAGES.answer.zh('B'));
    const keyed = fake.items;
    fake.items = items.map((item, i) => (i === 0 ? { ...item, question: { ...item.question, answerIndex: -1 } } : item));
    try {
      const unkeyed = html();
      expect(unkeyed.match(/data-reference-answer/g)).toHaveLength(1);
      const plainCard = unkeyed.slice(unkeyed.indexOf('data-reference-card="DSE2019/P1/Q15"'), unkeyed.indexOf('data-reference-card="DSE2020/P1/Q3"'));
      expect(plainCard).not.toContain('data-reference-answer');
    } finally {
      fake.items = keyed;
    }
  });

  it('referenceOf gives the studio source and key point as Write like this does', () => {
    const made = referenceOf(items[0], 'DSE2019 Paper 1 Q15')!;
    expect(made.source.id).toBe('DSE2019/P1/Q15');
    expect(made.source.label).toBe('DSE2019 Paper 1 Q15');
    expect(made.source.stem.en).toContain('Which good is scarce?');
    expect(made.source.hasFigure).toBe(false);
    expect(made.keyPoint).toBe('C.individual-demand');
    expect(referenceOf(items[1], 'x')!.source.hasFigure).toBe(true);
  });

  it('the diagram filter hides text-only questions', () => {
    const entries = items.map((item) => ({ key: item.question.id, topicId: item.topicId, tag: item.source.tag, item }));
    const built = new Map(entries.map((e) => [e.key, referenceOf(e.item, e.tag)!]));
    expect(keepEntries(entries, built, false)).toHaveLength(2);
    expect(keepEntries(entries, built, true).map((e) => e.tag)).toEqual(['DSE2020/P1/Q3']);
  });

  it('opens on My questions when the bank is off here (k-0529), instead of crashing', () => {
    fake.status = 'off';
    try {
      const out = html();
      expect(out).toContain('aria-checked="true" data-picker-source="mine"');
      expect(out).toContain('data-my-questions');
    } finally {
      fake.status = 'ready';
    }
  });

  it('MC | LQ only for a caller that takes a long question, and This paper only with an open paper (k-0827, u-nv71)', () => {
    expect(html()).not.toContain('data-picker-kinds');
    expect(html()).not.toContain('data-picker-source="paper"');
    const ws = { ...createWorksheet(), questions: [plain] };
    const both = renderToStaticMarkup(<ReferencePicker open onClose={() => {}} onPick={() => {}} onPickLong={() => {}} language="en" thisPaper={{ worksheet: ws }} />);
    expect(both).toContain('data-picker-kinds');
    expect(both).toContain('aria-checked="true" data-picker-kind="mc"');
    expect(both).toContain('data-picker-kind="lq"');
    expect(both).toContain('data-picker-source="paper"');
    expect(both).toContain('This paper');
  });

  it('This paper lists the open paper\'s questions by number; the one being changed can\'t be picked', () => {
    const ws = { ...createWorksheet(), questions: [plain, figured], flow: [{ type: 'question' as const, id: plain.id }, { type: 'question' as const, id: figured.id }] };
    const out = renderToStaticMarkup(
      <UiLanguageOverride.Provider value="zh-HK">
        <ThisPaperPane worksheet={ws} exclude={new Set([figured.id])} kind="mc" language="en" onChoice={() => {}} onPick={() => {}} />
      </UiLanguageOverride.Provider>,
    );
    expect(out).toContain('這份試卷有 2 條 MC');
    expect(out).toContain('第 1 題');
    expect(out).toContain(`data-paper-card="${plain.id}"`);
    expect(out).toMatch(new RegExp(`disabled="" data-paper-card="${figured.id}"`));
    expect(out).toContain('data-paper-excluded');
    const none = renderToStaticMarkup(<ThisPaperPane worksheet={ws} kind="lq" language="en" onChoice={() => {}} onPick={() => {}} />);
    expect(none).toContain('This paper has no LQ yet.');
  });
});

describe('ReferencePicker picking many (Twin set, k-0983)', () => {
  const many = (inSet: readonly string[], ui: 'en' | 'zh-HK' = 'en') =>
    renderToStaticMarkup(
      <UiLanguageOverride.Provider value={ui}>
        <ReferencePicker open onClose={() => {}} onPick={() => {}} language="en" multi={{ has: (id) => inSet.includes(id), toggle: () => {}, count: inSet.length }} />
      </UiLanguageOverride.Provider>,
    );

  it('says it picks a set, marks the questions already in it, and offers to add the rest that are shown', () => {
    const first = referenceOf(items[0], 'x')!.source.id;
    const out = many([first]);
    expect(out).toContain('Pick the questions you went through in class');
    expect(out).not.toContain('Use as reference');
    expect(out).toContain('1 question in your set');
    expect(out.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(out).toContain('Add all shown (1)');
    expect(out).toContain('Done');
  });

  it('with nothing in the set yet, says how to add; in 中文 too', () => {
    expect(many([])).toContain('Click a question to add it; click again to take it out.');
    expect(many([])).toContain('Add all shown (2)');
    expect(many([], 'zh-HK')).toContain('選出你在課堂講解過的題目');
  });

  it('without `multi`, the picker is the one-question picker it always was', () => {
    const out = html();
    expect(out).toContain('Pick a question to write like');
    expect(out).not.toContain('in your set');
    expect(out).not.toContain('data-picker-add-all');
  });
});

describe('ReferencePicker: long questions by year (k-1083, u-lqct)', () => {
  const pack = buildLqPack();
  const lq = (parseManifest(JSON.parse(pack['manifest.json'])) as Manifest).lq!;
  const read = [...lq.topics, ...lq.whole!.entries].map((entry) => parseTopic(JSON.parse(pack[entry.file]), entry)!);
  const all = read.flatMap((topic) => topic.items);
  const split = all.filter((item) => item.source.tag === 'DSE2090/P2/Q4');
  const drq = all.find((item) => item.topicId.startsWith('lqw:'))!;
  // The DRQ's part (c) as a topic would file it: the made-up pack has it whole only.
  const drqPart = { ...split[0], source: { ...drq.source, parts: ['c'] }, provenance: { en: 'DRQ part (c)', zh: 'DRQ 分題 (c)' } } as PastPaperItem;

  const picker = (list: readonly PastPaperItem[], { view = 'year', drqs = false, ui = 'en' as 'en' | 'zh-HK' } = {}) => {
    fake.browse = {
      view,
      kind: 'lq',
      lqListed: true,
      acrossBank: view === 'year',
      topics: lq.topics,
      docOf: new Map(read.map((topic) => [topic.entry.id, topic.doc])),
      entries: list.map((item) => ({ key: `${item.topicId}|${item.question.id}|${item.source.parts ?? ''}`, topicId: item.topicId, tag: item.source.tag, item })),
    };
    try {
      return renderToStaticMarkup(
        <UiLanguageOverride.Provider value={ui}>
          <ReferencePicker open kind="lq" onClose={() => {}} onPick={() => {}} onPickLong={() => {}} takesDrq={drqs} language={ui === 'en' ? 'en' : 'zh'} />
        </UiLanguageOverride.Provider>,
      );
    } finally {
      fake.browse = {};
    }
  };
  const cards = (out: string) => [...out.matchAll(/data-reference-card="([^"]+)"/g)].map((hit) => hit[1]);

  it('keeps By year on LQ, a question\'s parts under its number, each card the one By topic shows', () => {
    const year = picker(split);
    expect(year).toMatch(/aria-checked="true"[^>]*data-pastpaper-view="year"/);
    expect(year).toContain('data-pastpaper-question="DSE2090/P2/Q4"');
    expect(year).toContain('HKDSE 2090 Paper 2 Q4<');
    expect(year).toContain(REFERENCE_PICKER_MESSAGES.shown.en(1));
    const topic = picker(split, { view: 'topic' });
    expect(topic).not.toContain('data-pastpaper-question');
    expect(cards(topic)).toEqual(cards(year));
    expect(cards(year)).toHaveLength(2);
    expect(picker(split, { ui: 'zh-HK' })).toContain('香港中學文憑考試 2090 卷二 第 4 題');
  });

  it('a whole DRQ is a card only where a DRQ can be planned; elsewhere its parts are, and the list says why', () => {
    const offered = picker([drq, drqPart], { drqs: true });
    expect(cards(offered)).toHaveLength(2);
    expect(offered).toContain('data-picker-whole-drq');
    expect(longReferenceOf(drq, 'DRQ')!.example.question.blocks.filter((block) => block.kind === 'source')).toHaveLength(3);
    const parts = picker([drq, drqPart]);
    expect(cards(parts)).toHaveLength(1);
    expect(parts).not.toContain('data-picker-whole-drq');
    expect(parts).toContain(REFERENCE_PICKER_MESSAGES.drqPartsOnly.en);
    expect(picker([drqPart, drq].reverse(), { ui: 'zh-HK' })).toContain(REFERENCE_PICKER_MESSAGES.drqPartsOnly.zh);
    // Held whole only: said, never a card that can't be picked.
    const alone = picker([drq]);
    expect(cards(alone)).toEqual([]);
    expect(alone).toContain(REFERENCE_PICKER_MESSAGES.drqNoParts.en);
  });
});
