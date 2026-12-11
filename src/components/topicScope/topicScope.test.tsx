import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { UiLanguageOverride } from '@/i18n/language';
import { resolveMessages } from '@/i18n/catalogue';
import { createMcqQuestion } from '@/model/factories';
import { createWorksheetFrom } from '@/model/newWorksheet';
import { COMPULSORY_SCOPE, withTopicScope } from '@/model/topicScope';
import type { Question, Worksheet } from '@/model/types';
import type { UiLanguage } from '@/settings/language';
import { stubLocalStorage } from '@/test/memoryStorage';
import { TOPIC_SCOPE_MESSAGES } from './messages';
import { readThisTerm, THIS_TERM_KEY, writeThisTerm } from './thisTerm';

const store = {
  worksheet: createWorksheetFrom({ documentType: 'classroom', seedSample: false }) as Worksheet,
  readOnly: false,
  commit: () => {},
};
vi.mock('@/store/worksheetStore', () => ({
  useWorksheetStore: (select: (s: typeof store) => unknown) => select(store),
}));

const { TopicScopeField } = await import('./TopicScopeField');
const { TopicScopeSetting } = await import('./TopicScopeSetting');
const { OutsideScopeNote } = await import('./OutsideScopeNote');

const en = resolveMessages(TOPIC_SCOPE_MESSAGES, 'en');
const zh = resolveMessages(TOPIC_SCOPE_MESSAGES, 'zh-HK');
const ui = (node: React.ReactNode, lang: UiLanguage = 'en') =>
  renderToStaticMarkup(<UiLanguageOverride.Provider value={lang}>{node}</UiLanguageOverride.Provider>);
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, '’').replace(/\s+/g, ' ').trim();
const field = (value: string[] | undefined, open = false, lang: UiLanguage = 'en') =>
  ui(<TopicScopeField value={value} onChange={() => {}} names="en" startOpen={open} />, lang);
const pressed = (markup: string, quick: string) => new RegExp(`data-quick="${quick}"[^>]*aria-pressed="true"|aria-pressed="true"[^>]*data-quick="${quick}"`).test(markup);
const tagged = (tags: string[]): Question => ({ ...createMcqQuestion(), tags });
const paperWith = (scope: string[] | undefined, questions: Question[]): Worksheet => {
  const ws = createWorksheetFrom({ documentType: 'classroom', seedSample: false });
  return withTopicScope({ ...ws, questions, flow: [...ws.flow, ...questions.map((q) => ({ type: 'question' as const, id: q.id }))] }, scope);
};

afterEach(() => vi.unstubAllGlobals());

describe('the Topics field', () => {
  it('sums a scope up in one line: all topics, the Compulsory Part, or the codes', () => {
    expect(text(field(undefined))).toContain(en.all);
    expect(text(field([...COMPULSORY_SCOPE]))).toContain(en.compulsory);
    expect(text(field(['A', 'B', 'C', 'E', 'C.ped'].filter((c) => c !== 'C.ped')))).toContain('A–C, E');
    expect(text(field(undefined, false, 'zh-HK'))).toContain(zh.all);
  });

  it('is closed until Choose…; open, it shows the quick picks and every topic, Compulsory then Elective', () => {
    expect(field(undefined)).not.toContain('data-scope-picker');
    const open = field(undefined, true);
    expect(open).toContain('data-scope-picker');
    expect(pressed(open, 'all')).toBe(true);
    expect(text(open)).toContain(en.compulsory);
    expect(text(open)).toContain(en.elective);
    expect(open.match(/data-scope-topic="/g)).toHaveLength(12);
    expect(open.indexOf('data-scope-topic="J"')).toBeLessThan(open.indexOf('data-scope-topic="EL1"'));
  });

  it('marks each topic all, some or none, with a count for part of one', () => {
    const open = field(['A', 'C.ped', 'C.pes'], true);
    expect(open).toMatch(/data-scope-topic="A" data-state="all"/);
    expect(open).toMatch(/data-scope-topic="C" data-state="some"/);
    expect(open).toMatch(/data-scope-topic="J" data-state="none"/);
    expect(text(open)).toContain(en.picked(2, 11));
    expect(pressed(open, 'all')).toBe(false);
  });

  it('Compulsory Part is pressed when it is the scope', () => {
    expect(pressed(field([...COMPULSORY_SCOPE], true), 'compulsory')).toBe(true);
  });

  it('Clear all sits with the quick picks; every topic row offers Only this topic (k-0766)', () => {
    const open = field(undefined, true);
    expect(open).toMatch(/data-quick="none"/);
    expect(open).not.toMatch(/data-quick="none"[^>]*disabled=""/);
    expect(text(open)).toContain(en.clearAll);
    expect(open.match(/data-only="/g)).toHaveLength(12);
    expect(open).toContain(`aria-label="${en.onlyTopic('Basic Economic Concepts')}"`);
    const zhOpen = field(undefined, true, 'zh-HK');
    expect(text(zhOpen)).toContain(zh.clearAll);
    expect(text(zhOpen)).toContain(zh.only);
  });

  it('nothing ticked ([]) reads as nothing picked, never all topics: the hint, Done shut, no pick pressed (k-0766)', () => {
    const none = field([]);
    // It opens itself: nothing ticked is only ever mid-pick.
    expect(none).toContain('data-scope-picker');
    expect(text(none)).toContain(en.noneSummary);
    expect(none).toMatch(/data-scope-empty[^>]*>[^<]*Pick at least one topic/);
    expect(none).toMatch(/data-scope-toggle="true"[^>]*disabled=""/);
    expect(none).toMatch(/data-quick="none"[^>]*disabled=""/);
    expect(none).not.toContain('aria-pressed="true"');
    expect(none).not.toContain('data-save-term');
    expect(none).not.toMatch(/<input type="checkbox" checked=""/);
    const zhNone = text(field([], false, 'zh-HK'));
    expect(zhNone).toContain(zh.noneSummary);
    expect(zhNone).toContain(zh.pickOne);
  });

  it('a scope is not mistaken for nothing ticked: no hint, Done open', () => {
    const some = field(['C'], true);
    expect(some).not.toContain('data-scope-empty');
    expect(some).not.toMatch(/data-scope-toggle="true"[^>]*disabled=""/);
  });

  it('This term is off until saved; saved, it is offered and pressed when it matches', () => {
    stubLocalStorage();
    const none = field(['C'], true);
    expect(none).toMatch(/data-quick="term"[^>]*disabled=""/);
    expect(none).toContain('data-save-term');
    writeThisTerm(['C']);
    const saved = field(['C'], true);
    expect(saved).not.toMatch(/data-quick="term"[^>]*disabled=""/);
    expect(pressed(saved, 'term')).toBe(true);
    expect(saved).not.toContain('data-save-term');
  });

  it('This term is kept on this device only, cleaned, and cleared by all topics', () => {
    const storage = stubLocalStorage({ [THIS_TERM_KEY]: JSON.stringify(['J', 'C', 'nonsense']) });
    expect(readThisTerm()).toEqual(['C', 'J']);
    writeThisTerm(undefined);
    expect(storage.getItem(THIS_TERM_KEY)).toBeNull();
    vi.unstubAllGlobals();
    expect(readThisTerm()).toBeUndefined();
  });
});

describe('Document setup → Topics', () => {
  it('a paper on all topics shows the field and no counts', () => {
    store.worksheet = paperWith(undefined, [tagged(['J.trade'])]);
    const markup = ui(<TopicScopeSetting />);
    expect(markup).toContain('data-topic-scope');
    expect(markup).not.toContain('data-scope-counts');
  });

  it('with a scope it counts the tagged sub-topics and names questions tagged outside (no AI)', () => {
    store.worksheet = paperWith(['C'], [tagged(['C.ped']), tagged(['J.trade'])]);
    const words = text(ui(<TopicScopeSetting />));
    expect(words).toContain(en.tagged(1, 11));
    expect(words).toContain(`${en.notYet} (10)`);
    expect(words).toContain(en.outsideCount(1));
    expect(words).toContain(`${en.questionAt(2)} (J · Free trade and trade barriers)`);
    expect(text(ui(<TopicScopeSetting />, 'zh-HK'))).toContain(zh.tagged(1, 11));
  });

  it('read-only shows the scope without the picker', () => {
    store.worksheet = paperWith(['C'], []);
    store.readOnly = true;
    try {
      const markup = ui(<TopicScopeSetting />);
      expect(markup).not.toContain('data-scope-toggle');
      expect(text(markup)).toContain('C');
    } finally {
      store.readOnly = false;
    }
  });
});

describe('the note by a question\'s topics', () => {
  it('says which tags are outside the paper\'s topics, and nothing otherwise', () => {
    store.worksheet = paperWith(['C'], []);
    const markup = ui(<OutsideScopeNote question={tagged(['C.ped', 'J.trade'])} />);
    expect(text(markup)).toContain(en.outsideNote('J · Free trade and trade barriers'));
    expect(ui(<OutsideScopeNote question={tagged(['C.ped'])} />)).toBe('');
    store.worksheet = paperWith(undefined, []);
    expect(ui(<OutsideScopeNote question={tagged(['J.trade'])} />)).toBe('');
  });
});
