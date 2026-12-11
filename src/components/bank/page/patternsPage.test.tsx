/**
 * The 題型 map: what a first-time teacher sees (where the library stands, the topics to
 * start sorting, an example), the in-use lists (one per sub-topic, type badges, the
 * questions not sorted) without a row per sub-topic, and the links every 題型 mention
 * becomes (card count, rail heading, fact row, editor row).
 */
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { UiLanguageOverride } from '@/i18n/language';
import { listPatterns, sortProgress, subTopicTallies } from '@/library/patterns';
import { row } from '@/library/testKit';
import { NO_FILTERS } from '@/library/tabFilters';
import { createMcqQuestion, createStructuredQuestion } from '@/model/factories';
import type { LanguageMode } from '@/model/types';
import type { UiLanguage } from '@/settings/language';
import { ViewLanguageProvider } from '@/settings/paperLanguage';
import type { PatternRegistry } from '@/storage/patterns';
import { BankRow } from '../BankRow';
import { emptySentence } from '../tabText';
import { coverage } from './bankPage';
import { PatternsPage } from './PatternsPage';
import { TopicCards } from './TopicCards';

const MCQ = createMcqQuestion().type;
const LQ = createStructuredQuestion().type;
const noop = () => {};

function render(ui: UiLanguage, node: ReactNode, view: LanguageMode = 'en'): string {
  return renderToStaticMarkup(
    <UiLanguageOverride.Provider value={ui}>
      <ViewLanguageProvider value={view}>{node}</ViewLanguageProvider>
    </UiLanguageOverride.Provider>,
  );
}

const page = (ui: UiLanguage, rows: ReturnType<typeof row>[], registry: PatternRegistry = { patterns: [] }, view: LanguageMode = 'en') =>
  render(
    ui,
    <PatternsPage
      rows={rows}
      language="en"
      items={listPatterns(rows, registry)}
      tallies={subTopicTallies(rows)}
      progress={sortProgress(rows)}
      hasQuestions={rows.length > 0}
      scope={undefined}
      busy={false}
      onScope={noop}
      onCreate={noop}
      onRename={noop}
      onMerge={noop}
      onDelete={noop}
      onShow={noop}
      onSort={noop}
      onSortInto={noop}
      onUnsort={noop}
      onStartNew={noop}
    />,
    view,
  );

const unsorted = [
  row({ rootId: 'a', typeId: MCQ, tags: ['C.ped'] }),
  row({ rootId: 'b', typeId: MCQ, tags: ['C.ped'] }),
  row({ rootId: 'c', typeId: LQ, tags: ['C.intervention'] }),
];

describe('the 題型 map, nothing named yet', () => {
  it('with no questions: the heading, a way to start and the example, but no form or sort', () => {
    const out = page('en', []);
    expect(out).toContain('Sort your questions into 題型');
    expect(out).toContain('data-patterns-intro');
    expect(out).toContain('data-patterns-example');
    expect(out).toContain('Start a classroom worksheet');
    expect(out).not.toContain('<form');
    expect(out).not.toContain('data-patterns-starts');
    expect(out).not.toContain('data-patterns-summary');
  });

  it('with questions: the first 題型 is made here, in three steps, on the topic with most to sort', () => {
    const rows = [...unsorted, row({ rootId: 'f', typeId: MCQ, tags: ['D.structure'] })];
    const out = page('en', rows);
    expect(out).toContain('4 questions · none sorted yet');
    expect(out).toContain('data-first-pattern');
    expect(out).toContain('Pick a topic');
    expect(out).toContain('Click questions that are alike');
    expect(out).toContain('Name them');
    // Topic cards select in place, most to sort first; the first is chosen.
    expect(out.indexOf('data-pattern-start="C"')).toBeLessThan(out.indexOf('data-pattern-start="D"'));
    expect(out).toMatch(/aria-pressed="true"[^>]*data-pattern-start="C"/);
    expect(out).toContain('3 to sort · 2 sub-topics');
    // C's sub-topics to choose between; the one with most to sort shows its questions.
    expect(out).toContain('data-first-subtopic="C.ped"');
    expect(out).toContain('data-first-subtopic="C.intervention"');
    expect(out).toContain('data-board-card="a"');
    expect(out).toContain('data-board-card="b"');
    expect(out).not.toContain('data-board-card="c"');
    // The 題型 is for one kind (k-0651), said before the cards: C.ped holds only MCQs, so LQ is offered but empty.
    expect(out).toContain('data-kind-choice="first"');
    expect(out).toMatch(/role="radio" aria-checked="true"[^>]*data-kind="mcq">MCQ<span[^>]*>2</);
    expect(out).toMatch(/role="radio" aria-checked="false" disabled=""[^>]*data-kind="structured">LQ<span[^>]*>0</);
    // The whole board stays one link away.
    expect(out).toContain('Sort all of C on the board →');
    // Nothing selected: Create waits, and says why.
    expect(out).toContain('Click at least one question above first.');
    expect(out).toMatch(/<button[^>]*type="submit"[^>]*disabled=""/);
    // The preview is this sub-topic, with the three shapes of a name, not a list to adopt.
    expect(out).toContain('data-patterns-example');
    expect(out).toContain('Your 題型');
    expect(out).toContain('計算需求價格彈性');
    expect(out).toContain('Elastic demand → a price rise cuts TR');
    // The 40-option sub-topic form is gone.
    expect(out).not.toContain('<select');
  });

  it('reads in 中文, with 題目類型 never 題型 for MCQ / LQ; topic names stay the questions’ English (k-0500)', () => {
    const out = page('zh-HK', unsorted);
    expect(out).toContain('把題目分成不同題型');
    expect(out).toContain('選一個課題');
    expect(out).toContain('按選相似的題目');
    expect(out).toContain('建立題型');
    expect(out).toContain('Market and Price');
    expect(out).not.toContain('市場與價格');
    expect(out).not.toContain('MCQ 題型');
  });

  it('names topics in 中文 when the 題庫 shows 中文 questions, in an English interface (k-0500)', () => {
    const out = page('en', unsorted, undefined, 'zh');
    expect(out).toContain('市場與價格');
    expect(out).not.toContain('Market and Price');
    expect(out).toContain('Sort your questions into 題型');
  });
});

describe('the 題型 is for MCQ or LQ (k-0651)', () => {
  it('the first 題型 offers only the chosen kind’s questions, the kind most of them are', () => {
    const rows = [
      row({ rootId: 'm1', typeId: MCQ, tags: ['C.ped'] }),
      row({ rootId: 'l1', typeId: LQ, tags: ['C.ped'] }),
      row({ rootId: 'l2', typeId: LQ, tags: ['C.ped'] }),
    ];
    const out = page('en', rows);
    expect(out).toMatch(/aria-checked="true"[^>]*data-kind="structured"/);
    expect(out).toContain('data-board-card="l1"');
    expect(out).toContain('data-board-card="l2"');
    expect(out).not.toContain('data-board-card="m1"');
    // The preview names the kind the new 題型 is for.
    expect(out).toMatch(/data-first-preview-line[\s\S]*?>LQ</);
  });

  it('in 中文 a kind reads MCQ 多項選擇題 / LQ 長題目', () => {
    const out = page('zh-HK', unsorted);
    expect(out).toContain('適用於');
    expect(out).toContain('MCQ 多項選擇題');
    expect(out).toContain('LQ 長題目');
  });
});

describe('the 題型 map, in use', () => {
  const rows = [
    ...unsorted,
    row({ rootId: 'd', typeId: MCQ, tags: ['C.ped', 'C.ped::PED and total revenue'] }),
    row({ rootId: 'e', typeId: LQ, tags: ['C.ped', 'C.ped::PED and total revenue'] }),
    row({ rootId: 'g', typeId: MCQ, tags: ['D.structure'] }),
    row({ rootId: 'h', typeId: MCQ, tags: ['A.scarcity'] }),
    row({ rootId: 'i', typeId: MCQ, tags: ['B.ownership'] }),
    row({ rootId: 'j', typeId: MCQ, tags: ['E.efficiency'] }),
  ];
  const registry = { patterns: [{ topic: 'C.ped', typeId: LQ, name: 'Explain TR with a diagram' }] };

  it('lists each sub-topic with 題型 once, grouped by kind with badges, and what is left to sort', () => {
    const out = page('en', rows, registry);
    // A 題型 is for one kind (k-0651): the MCQ and the LQ “PED and total revenue” are two.
    expect(out).toContain('9 questions · 2 sorted · 3 題型');
    expect(out.indexOf('data-pattern-kind-heading="' + MCQ + '"')).toBeLessThan(out.indexOf('data-pattern-kind-heading="' + LQ + '"'));
    expect(out.match(/data-pattern-topic="C.ped"/g)).toHaveLength(1);
    expect(out.match(/data-pattern-name="PED and total revenue"/g)).toHaveLength(2);
    expect(out).toContain('data-pattern-type="' + LQ + '"');
    expect(out).toContain('4 questions · 2 not sorted');
    // The map can show one kind: every 題型, then each kind's count.
    expect(out).toContain('data-kind-choice="map"');
    expect(out).toMatch(/data-kind="all">All<span[^>]*>3</);
    expect(out).toMatch(/data-kind="mcq">MCQ<span[^>]*>1</);
    expect(out).toMatch(/data-kind="structured">LQ<span[^>]*>2</);
    // A name no question carries yet leads to the board, not to a grey "not used".
    expect(out).toContain('Sort into it →');
    expect(out).not.toContain('Not used yet');
  });

  it('never a row per sub-topic: a topic’s others on one line, other topics on one line', () => {
    const out = page('en', rows, registry);
    expect(out).toContain('data-patterns-to-sort="C"');
    expect(out).toContain('data-pattern-topic="C.intervention"');
    expect(out).toContain('data-patterns-other');
    expect(out).not.toContain('data-pattern-topic="D.structure"');
    expect(out).toContain('data-patterns-keep-going');
    expect(out).not.toContain('data-first-pattern');
  });
});

describe('every 題型 mention is a link', () => {
  const rows = [row({ rootId: 'd', typeId: MCQ, tags: ['C.ped', 'C.ped::PED and total revenue'] })];

  it('the topic card counts what the map lists (unused too), as a link of its own', () => {
    const items = listPatterns(rows, { patterns: [{ topic: 'C.ped', typeId: MCQ, name: 'Unused one' }] });
    const out = render(
      'en',
      <TopicCards
        coverage={coverage(rows)}
        patterns={new Map([['C', items]])}
        onPatterns={noop}
        onTopic={noop}
        onUntagged={noop}
        onAll={noop}
        onClassGap={noop}
      />,
    );
    expect(out).toContain('2 題型 →');
    // Not nested in the card's own button.
    expect(out).not.toMatch(/<button[^>]*>(?:(?!<\/button>)[\s\S])*<button/);
  });

  it('the editor 題庫 row names its 題型 apart from its topics, as a link when it can filter', () => {
    const plain = render('en', <BankRow row={rows[0]} />);
    expect(plain).toContain('data-row-pattern="PED and total revenue"');
    expect(plain).not.toContain('<button');
    const linked = render('en', <BankRow row={rows[0]} onPattern={noop} />);
    expect(linked).toContain('題型 <button');
  });

  it('the tab’s empty line names the 題型 filter', () => {
    expect(emptySentence({ ...NO_FILTERS, topic: 'C.ped', pattern: 'PED and total revenue' }, undefined, 'en', 'en')).toContain(
      'filed under 題型 “PED and total revenue”',
    );
  });
});
