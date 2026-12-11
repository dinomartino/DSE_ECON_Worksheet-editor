import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { UiLanguageOverride } from '@/i18n/language';
import type { TopicEntry } from '@/pastpapers/pack';
import { PAST_PAPER_MESSAGES } from './messages';
import { PastPaperTopicPicker } from './PastPaperTopicPicker';

const entry = (id: string, en: string, syllabus: string[], questions: number): TopicEntry => ({ id, title: { en, zh: `${en}（中）` }, order: 0, file: `${id}.json`, syllabus, questions });
const TOPICS = [
  entry('scarcity', 'Scarcity', ['A.scarcity'], 4),
  entry('elasticity', 'Elasticity', ['C.ped', 'C.pes'], 7),
  entry('price-ceiling', 'Price Ceiling', ['C.intervention'], 5),
  entry('basic-supply-demand', 'Basic Supply & Demand', ['C.equilibrium'], 9),
];

const draw = (scoped?: { ids: ReadonlySet<string>; gaps?: ReadonlySet<string>; kind?: 'mc' | 'lq' }, ui: 'en' | 'zh' = 'en') =>
  renderToStaticMarkup(
    <UiLanguageOverride.Provider value={ui === 'zh' ? 'zh-HK' : 'en'}>
      <PastPaperTopicPicker topics={TOPICS} active language="en" scoped={scoped} onPick={() => {}} />
    </UiLanguageOverride.Provider>,
  );
const order = (html: string) => [...html.matchAll(/data-pastpaper-topic="([^"]*)"/g)].map((m) => m[1]);
// The markup escapes the apostrophe.
const en = PAST_PAPER_MESSAGES.paperTopics.en.replace("'", '&#x27;');

describe('PastPaperTopicPicker: the paper’s topics first (k-0768)', () => {
  it('without a scope draws the list as before, no headings', () => {
    const html = draw();
    expect(html).not.toContain(en);
    expect(html).not.toContain('data-pastpaper-rest-topics');
  });

  it('lists the scope’s topics under their heading first, the rest under Other topics', () => {
    const html = draw({ ids: new Set(['elasticity', 'basic-supply-demand']) });
    expect(html).toContain(en);
    expect(html).toContain(PAST_PAPER_MESSAGES.restTopics.en);
    const first = html.slice(html.indexOf('data-pastpaper-paper-topics'), html.indexOf('data-pastpaper-rest-topics'));
    expect(order(first)).toEqual(['elasticity', 'basic-supply-demand']);
    // Each in-scope topic shows once: the rest's part C keeps only Price Ceiling, counted alone.
    expect(order(html).filter((id) => id === 'elasticity')).toHaveLength(1);
    expect(html).toMatch(/data-pastpaper-part="C"[\s\S]*?title="5 questions"/);
  });

  it('marks a gap Not yet, in either interface language', () => {
    const scoped = { ids: new Set(['elasticity', 'price-ceiling']), gaps: new Set(['price-ceiling']) };
    const html = draw(scoped);
    expect(html.match(/data-topic-gap/g)).toHaveLength(1);
    expect(html).toContain(PAST_PAPER_MESSAGES.notYet.en);
    const zh = draw(scoped, 'zh');
    expect(zh).toContain(PAST_PAPER_MESSAGES.paperTopics.zh);
    expect(zh).toContain(PAST_PAPER_MESSAGES.notYet.zh);
  });

  it('names the kind it counted in Not yet’s title: MC or LQ (k-0849), any question without one', () => {
    const ids = new Set(['elasticity', 'price-ceiling']);
    const gaps = new Set(['price-ceiling']);
    // The markup escapes nothing in these titles; the screen reader hears the same words.
    expect(draw({ ids, gaps })).toContain(`title="${PAST_PAPER_MESSAGES.notYetTitle.en}"`);
    expect(draw({ ids, gaps, kind: 'mc' })).toContain(`title="${PAST_PAPER_MESSAGES.notYetTitleMc.en}"`);
    const lq = draw({ ids, gaps, kind: 'lq' });
    expect(lq).toContain(`title="${PAST_PAPER_MESSAGES.notYetTitleLq.en}"`);
    expect(lq).toContain(`: ${PAST_PAPER_MESSAGES.notYetTitleLq.en}</span>`);
    expect(draw({ ids, gaps, kind: 'lq' }, 'zh')).toContain(`title="${PAST_PAPER_MESSAGES.notYetTitleLq.zh}"`);
  });

  it('leaves out the Other topics heading when the scope holds every listed topic', () => {
    const html = draw({ ids: new Set(TOPICS.map((t) => t.id)) });
    expect(html).toContain(en);
    expect(html).not.toContain('data-pastpaper-rest-topics');
  });
});
