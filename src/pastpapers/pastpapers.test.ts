import { beforeEach, describe, expect, it } from 'vitest';
import { choiceQuestion } from '@/library/testKit';
import { createParagraphBlock, createWorksheet, createMcqQuestion } from '@/model/factories';
import { createStimulusElement } from '@/model/flow';
import { bi, plain } from '@/model/text';
import type { LayoutElement, Question, Worksheet } from '@/model/types';
import type { WorksheetStore } from '@/storage';
import { useWorksheetStore } from '@/store/worksheetStore';
import { useBankSession } from '@/components/bank/bankSession';
import { copyIntoMyBank, insertIntoOpen } from './actions';
import { loadManifest, loadTopic, type Deps } from './bank';
import { createMemoryCache, cacheKey } from './cache';
import { fileUrl, PAST_PAPER_SETTINGS, sourceAddress, sourceUrl } from './config';
import { createSettingsStore } from '@/settings/store';
import { planCopies } from './copy';
import {
  liftStimulusLead,
  matchItem,
  parseManifest,
  parseTopic,
  sourceOf,
  type TopicEntry,
  withMcqTopicTag,
  type Manifest,
  shortSourceLabel,
  sourceLabel,
} from './pack';
import type { FetchResult } from './net';
import { viewCodesOf } from '@/model/mcqView';
import { sourceTrail } from '@/render/questionSource';

/**
 * The Past paper bank (k-0443) on synthetic data: the real bank lives in its own public
 * repo and never in this one.
 */

type Stimulus = Extract<LayoutElement, { kind: 'stimulus' }>;

function pastQuestion(tag: string, en: string, zh = `${en}（中）`): Question {
  const q = choiceQuestion(en, zh, ['C.intervention', tag]);
  return {
    ...q,
    id: `pp-${tag.replaceAll('/', '_')}`,
    answerIndex: 1,
    provenance: bi(`Source ${tag}`, `出處 ${tag}`),
    lineage: { rootId: `pp:${tag}` },
  } as Question;
}

function stimulus(id: string, lead: [string, string] | undefined, body = 'A table of prices.'): Stimulus {
  const element = createStimulusElement();
  return {
    ...element,
    id,
    blocks: [...(lead ? [createParagraphBlock(bi(lead[0], lead[1]))] : []), createParagraphBlock(bi(body, '價格表。'))],
  };
}

/** A topic file: Q8 alone, then a stimulus serving Q2 and Q3 of CE1997, then a question of a type from the future. */
function topicFile(lead: [string, string] | undefined = ['Answer Questions 2 and 3 by referring to the following table:', '參閱下表，回答第 2 及 3 題：']) {
  const q8 = pastQuestion('CE2011/P2/Q8', 'Shortage occurs when a price ceiling is set.');
  const q2 = pastQuestion('CE1997/P2/Q2', 'Which good is scarce?');
  const q3 = pastQuestion('CE1997/P2/Q3', 'Then the queue shows that');
  const future = { ...pastQuestion('DSE2020/P1/Q1', 'Four diagrams'), type: 'diagramChoice', id: 'pp-future' } as unknown as Question;
  const stim = stimulus('pp-stim-CE1997_P2_Q2-3', lead);
  const doc: Worksheet = {
    ...createWorksheet(),
    id: 'pp-bank-intervention',
    kind: 'bank',
    questions: [q8, q2, q3, future],
    layout: [stim],
    flow: [
      { type: 'question', id: q8.id },
      { type: 'layout', id: stim.id },
      { type: 'question', id: q2.id },
      { type: 'question', id: q3.id },
      { type: 'question', id: future.id },
    ],
  };
  return { doc, q8, q2, q3, stim };
}

const ENTRY: TopicEntry = { id: 'intervention', title: { en: 'Intervention', zh: '干預' }, order: 1, file: 'topics/intervention.json' };

describe('config: the switch and the source', () => {
  const settings = (mode: 'builtIn' | 'off' | 'custom', url = '') => ({ mode, url });

  it('reads the built-in source, nothing when off, and a custom address with a trailing slash', () => {
    expect(sourceUrl(settings('builtIn'), 'https://example.org/bank')).toBe('https://example.org/bank/');
    expect(sourceUrl(settings('off'), 'https://example.org/bank/')).toBeUndefined();
    expect(sourceUrl(settings('custom', '/pastpaper-bank'), 'https://example.org/bank/')).toBe('/pastpaper-bank/');
    expect(sourceUrl(settings('custom', ''), 'https://example.org/bank/')).toBeUndefined();
  });

  it('an empty built-in source removes the feature, a stored custom address included', () => {
    expect(sourceUrl(settings('builtIn'), '')).toBeUndefined();
    expect(sourceUrl(settings('custom', 'https://mirror.example/'), '')).toBeUndefined();
  });

  it('accepts https, this computer over http, or a path here; nothing else', () => {
    expect(sourceAddress('https://raw.githubusercontent.com/x/y/main/')).toBeDefined();
    expect(sourceAddress('http://localhost:3000/pastpaper-bank/')).toBeDefined();
    expect(sourceAddress('/pastpaper-bank/')).toBeDefined();
    for (const bad of ['http://evil.example/', '//evil.example/', 'https://u:p@x.example/', 'https://x.example/?k=1', 'ftp://x/', 'not a url']) {
      expect(sourceAddress(bad)).toBeUndefined();
    }
    expect(PAST_PAPER_SETTINGS.defaults({ desktop: false })).toEqual({ mode: 'builtIn', url: '', showSources: false, sourceFormat: 'full', view: 'topic', writingRoom: true });
  });

  it('reads settings saved before the source format existed as full, and an unknown format as full (u-z6ft)', () => {
    const storage = (value: unknown) => {
      const data = new Map<string, string>([[PAST_PAPER_SETTINGS.storageKey, JSON.stringify(value)]]);
      return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, text: string) => void data.set(key, text) };
    };
    const read = (value: unknown) => createSettingsStore(() => storage(value), { desktop: false }).read(PAST_PAPER_SETTINGS);
    expect(read({ v: 1, mode: 'builtIn', url: '', showSources: true })).toMatchObject({ showSources: true, sourceFormat: 'full' });
    expect(read({ v: 1, showSources: true, sourceFormat: 'tiny' }).sourceFormat).toBe('full');
    expect(read({ v: 1, showSources: true, sourceFormat: 'shortRoman' }).sourceFormat).toBe('shortRoman');
  });

  it('reads settings saved before the Answer space switch existed as on, and keeps it off once turned off', () => {
    const storage = (value: unknown) => ({ getItem: () => JSON.stringify(value), setItem: () => undefined });
    const read = (value: unknown) => createSettingsStore(() => storage(value), { desktop: false }).read(PAST_PAPER_SETTINGS);
    expect(read({ v: 1, mode: 'builtIn', url: '', showSources: true }).writingRoom).toBe(true);
    expect(read({ v: 1, writingRoom: false }).writingRoom).toBe(false);
    expect(read({ v: 1, writingRoom: 'no' }).writingRoom).toBe(true);
  });

  it('never reads a file outside the source', () => {
    expect(fileUrl('https://a.example/b/', 'topics/x.json')).toBe('https://a.example/b/topics/x.json');
    for (const bad of ['../x.json', 'topics/../../x.json', '/etc/x', 'https://evil.example/x.json', 'topics\\x.json', '']) {
      expect(fileUrl('https://a.example/b/', bad)).toBeUndefined();
    }
  });
});

describe('pack: tolerant reading of the export', () => {
  it('reads a manifest, dropping malformed entries and keeping unknown fields out', () => {
    const manifest = parseManifest({
      format: 'question-bank-pack',
      version: 1,
      enabled: true,
      somethingNew: 42,
      topics: [
        { id: 'b', title: { en: 'B', zh: '乙' }, syllabusOrder: 2, questions: 3, file: 'topics/b.json', sha256: 'A'.repeat(64) },
        { id: 'a', title: { en: 'A' }, syllabusOrder: 1, file: 'topics/a.json', extra: true },
        { id: 'a', file: 'topics/dupe.json' },
        { title: 'no id', file: 'x.json' },
        'junk',
      ],
    });
    if ('error' in manifest) throw new Error('should read');
    expect(manifest.topics.map((t) => t.id)).toEqual(['a', 'b']);
    expect(manifest.topics[0].title).toEqual({ en: 'A', zh: 'A' });
    expect(manifest.topics[1].sha256).toBe('a'.repeat(64));
    expect(manifest.questions).toBe(3);
  });

  it('reads a manifest that names no format, as the published bank writes it', () => {
    const published = parseManifest({ version: 1, enabled: true, questions: 1, topics: [{ id: 'a', file: 'topics/a.json' }] });
    expect('error' in published).toBe(false);
  });

  it('refuses another format, and reads enabled: false as off', () => {
    expect(parseManifest({ format: 'something-else', topics: [] })).toEqual({ error: 'format' });
    expect(parseManifest(null)).toEqual({ error: 'format' });
    const off = parseManifest({ topics: [], enabled: false });
    expect('error' in off ? undefined : off.enabled).toBe(false);
  });

  it('reads the source off the tag', () => {
    expect(sourceOf({ tags: ['C.x', 'CE2011/P2/Q8'] })).toMatchObject({ exam: 'HKCEE', year: 2011, paper: 2, number: 8 });
    expect(sourceOf({ tags: ['AL2004/P1/Q20'] })).toMatchObject({ exam: 'HKALE', year: 2004 });
    expect(sourceOf({ tags: ['DSESP/P1/Q4'] })).toMatchObject({ exam: 'HKDSE', special: 'SP', number: 4 });
    // HKEAA's Sample Paper (2025), for the exam from 2028: a sample paper of its own, never the year 2025.
    expect(sourceOf({ tags: ['DSESP2025/P2/Q10'] })).toEqual({ exam: 'HKDSE', special: 'SP2025', paper: 2, number: 10, tag: 'DSESP2025/P2/Q10' });
    expect(sourceOf({ tags: ['C.x'] })).toEqual({ exam: 'other', tag: '' });
  });

  it('opens a topic with the editor loader: questions in order, a future type left out and counted, the stimulus on its questions', () => {
    const { doc, q2, q3, q8 } = topicFile();
    const topic = parseTopic(JSON.parse(JSON.stringify(doc)), ENTRY)!;
    expect(topic.items.map((i) => i.question.id)).toEqual([q8.id, q2.id, q3.id]);
    expect(topic.skipped).toBe(1);
    expect(topic.items[0].stimulus).toBeUndefined();
    expect(topic.items[1].stimulus?.id).toBe('pp-stim-CE1997_P2_Q2-3');
    expect(topic.items[2].stimulus?.id).toBe('pp-stim-CE1997_P2_Q2-3');
    expect(topic.items[0].provenance).toEqual({ en: 'Source CE2011/P2/Q8', zh: '出處 CE2011/P2/Q8' });
    expect(topic.items[1].searchText).toContain('a table of prices');
  });

  it('is not a document: undefined, never a throw', () => {
    expect(parseTopic('nonsense', ENTRY)).toBeUndefined();
    expect(parseTopic({ schemaVersion: 0 }, ENTRY)).toBeUndefined();
  });

  it('lifts a lead sentence naming the following questions into the stimulus wording, word for word', () => {
    const { doc } = topicFile();
    const lifted = parseTopic(doc, ENTRY)!.items[1].stimulus!;
    expect(lifted.prefix).toEqual({ en: [{ text: 'Answer ' }], zh: [{ text: '參閱下表，回答' }] });
    expect(lifted.suffix).toEqual({ en: [{ text: ' by referring to the following table:' }], zh: [{ text: '：' }] });
    expect(lifted.span).toBe(2);
    expect(lifted.blocks).toHaveLength(1);
  });

  it('leaves a stimulus alone when its sentence names other numbers, one language only, or formatting', () => {
    const following = [sourceOf({ tags: ['CE1997/P2/Q2'] }), sourceOf({ tags: ['CE1997/P2/Q3'] })];
    const wrong = stimulus('s', ['Answer Questions 5 and 6 by referring to it:', '參閱下表，回答第 5 及 6 題：']);
    expect(liftStimulusLead(wrong, following)).toBe(wrong);
    const oneSide = stimulus('s', ['Answer Questions 2 and 3 by referring to it:', '下表顯示物品 M 的市場。']);
    expect(liftStimulusLead(oneSide, following)).toBe(oneSide);
    const bold = stimulus('s', ['x', 'y']);
    (bold.blocks[0] as { text: unknown }).text = { en: [{ text: 'Answer Questions 2 and 3:', bold: true }], zh: [{ text: '回答第 2 及 3 題：' }] };
    expect(liftStimulusLead(bold, following)).toBe(bold);
    const none = stimulus('s', undefined);
    expect(liftStimulusLead(none, following)).toBe(none);
  });

  it('filters by words, exam and years', () => {
    const items = parseTopic(topicFile().doc, ENTRY)!.items;
    expect(items.filter((i) => matchItem(i, { words: 'shortage' })).length).toBe(1);
    expect(items.filter((i) => matchItem(i, { words: 'ce1997' })).length).toBe(2);
    expect(items.filter((i) => matchItem(i, { exams: ['HKDSE'] })).length).toBe(0);
    expect(items.filter((i) => matchItem(i, { from: 2000 })).length).toBe(1);
  });
});

describe('bank: on demand, cached, switchable', () => {
  const BASE = 'https://bank.example/';
  const manifest = (extra: object = {}) => JSON.stringify({ topics: [{ ...ENTRY, ...extra }], ...extra });
  function deps(files: Record<string, FetchResult>, cache = createMemoryCache()): Deps & { asked: string[] } {
    const asked: string[] = [];
    return {
      asked,
      cache,
      fetchText: async (url) => {
        asked.push(url);
        return files[url] ?? { ok: false, reason: 'notFound' };
      },
      sha256: async (text) => `sha-of-${text.length}`.padEnd(64, '0').replace(/[^0-9a-f]/g, '0'),
      now: () => '2026-11-16T00:00:00.000Z',
    };
  }

  it('reads the list fresh, keeps it, and uses the kept one offline', async () => {
    const d = deps({ [`${BASE}manifest.json`]: { ok: true, text: manifest() } });
    const first = await loadManifest(BASE, d);
    expect(first).toMatchObject({ ok: true, offline: false });
    const offline = deps({ [`${BASE}manifest.json`]: { ok: false, reason: 'offline' } }, d.cache);
    expect(await loadManifest(BASE, offline)).toMatchObject({ ok: true, offline: true });
  });

  it('a list that says enabled: false turns the bank off and drops what was kept', async () => {
    const cache = createMemoryCache();
    await cache.put(cacheKey(BASE, ENTRY.file), { text: '{}', savedAt: 'x' });
    const d = deps({ [`${BASE}manifest.json`]: { ok: true, text: JSON.stringify({ topics: [], enabled: false }) } }, cache);
    expect(await loadManifest(BASE, d)).toEqual({ ok: false, reason: 'disabled' });
    expect((await cache.usage()).files).toBe(0);
  });

  it('downloads a topic once, then reads it from the cache while its fingerprint matches', async () => {
    const text = JSON.stringify(topicFile().doc);
    const d = deps({ [`${BASE}${ENTRY.file}`]: { ok: true, text } });
    const sha = await d.sha256(text);
    const entry = { ...ENTRY, sha256: sha };
    expect(await loadTopic(BASE, entry, d)).toMatchObject({ ok: true, offline: false });
    expect(await loadTopic(BASE, entry, d)).toMatchObject({ ok: true });
    expect(d.asked).toHaveLength(1);
    // A new fingerprint in the list: downloaded again.
    await loadTopic(BASE, { ...entry, sha256: 'f'.repeat(64) }, d);
    expect(d.asked).toHaveLength(2);
  });

  it('a download that does not match the list is shown but not kept; offline, an old copy still shows', async () => {
    const text = JSON.stringify(topicFile().doc);
    const d = deps({ [`${BASE}${ENTRY.file}`]: { ok: true, text } });
    const entry = { ...ENTRY, sha256: 'e'.repeat(64) };
    expect(await loadTopic(BASE, entry, d)).toMatchObject({ ok: true });
    expect((await d.cache.usage()).files).toBe(0);
    await d.cache.put(cacheKey(BASE, ENTRY.file), { text, sha256: 'old', savedAt: 'x' });
    const offline = deps({ [`${BASE}${ENTRY.file}`]: { ok: false, reason: 'offline' } }, d.cache);
    expect(await loadTopic(BASE, entry, offline)).toMatchObject({ ok: true, offline: true });
  });

  it('a file that is not a topic is an error, not a crash', async () => {
    const d = deps({ [`${BASE}${ENTRY.file}`]: { ok: true, text: 'not json' } });
    expect(await loadTopic(BASE, ENTRY, d)).toEqual({ ok: false, reason: 'format' });
  });
});

describe('copies: a stimulus travels with its questions', () => {
  it('groups picks under their stimulus in paper order, once, with the span they fill', () => {
    const items = parseTopic(topicFile().doc, ENTRY)!.items;
    const [q8, q2, q3] = items;
    const plan = planCopies([q3, q8, q2, q3]);
    expect(plan.questions.map((q) => q.id)).toEqual([q2.question.id, q3.question.id, q8.question.id]);
    expect(plan.leads.map((l) => l?.span)).toEqual([2, undefined, undefined]);
    expect(plan.leads[0]?.id).not.toBe(q2.stimulus!.id);
    expect(plan.repeats).toBe(1);
    const alone = planCopies([q3]);
    expect(alone.leads[0]?.span).toBe(1);
  });

  it('skips questions the paper holds (by root)', () => {
    const items = parseTopic(topicFile().doc, ENTRY)!.items;
    const plan = planCopies(items, new Set(['pp:CE2011/P2/Q8']));
    expect(plan.questions).toHaveLength(2);
  });
});

describe('into the open paper and into my bank', () => {
  beforeEach(() => {
    useWorksheetStore.getState().replaceWorksheet(createWorksheet());
    useBankSession.setState({ review: null });
  });

  it('inserts copies with the stimulus before them in one commit; one undo takes all out; a second insert skips what is there', () => {
    const items = parseTopic(topicFile().doc, ENTRY)!.items;
    const before = useWorksheetStore.getState().worksheet;
    const done = insertIntoOpen([items[1], items[2]], (n, skipped) => `${n}/${skipped}`);
    expect(done.inserted).toHaveLength(2);
    const after = useWorksheetStore.getState().worksheet;
    const stim = after.layout.find((e) => e.kind === 'stimulus') as Stimulus;
    expect(stim.span).toBe(2);
    const flow = after.flow.map((f) => f.id);
    expect(flow.indexOf(stim.id)).toBe(flow.indexOf(done.inserted[0]) - 1);
    expect(after.questions.find((q) => q.id === done.inserted[0])?.lineage).toMatchObject({ rootId: 'pp:CE1997/P2/Q2', fromDocId: 'pp-bank-intervention' });
    expect(useBankSession.getState().review?.summary).toBe('2/0');

    const again = insertIntoOpen(items, (n, skipped) => `${n}/${skipped}`);
    expect(again).toMatchObject({ skipped: 2 });
    expect(again.inserted).toHaveLength(1);

    useWorksheetStore.getState().undo();
    useWorksheetStore.getState().undo();
    expect(useWorksheetStore.getState().worksheet.questions).toEqual(before.questions);
    expect(useWorksheetStore.getState().worksheet.layout).toEqual(before.layout);
  });

  it('copies into the one bank, making it once, never twice the same question', async () => {
    const map = new Map<string, Worksheet>();
    const store = {
      list: async () => [...map.values()].map((d) => ({ id: d.id, title: 'Bank', updatedAt: d.updatedAt, kind: d.kind })),
      load: async (id: string) => structuredClone(map.get(id)),
      save: async (w: Worksheet) => void map.set(w.id, structuredClone(w)),
    } as unknown as WorksheetStore;
    const items = parseTopic(topicFile().doc, ENTRY)!.items;
    const other = parseTopic({ ...topicFile().doc, id: 'pp-bank-other' }, { ...ENTRY, id: 'other' })!.items;
    const first = await copyIntoMyBank([items[0], items[1]], { store });
    expect(first).toEqual({ copied: 2, already: 0, stimuli: 1 });
    expect(map.size).toBe(1);
    // The passage is kept right before the one question of its pair that came along, span 1.
    const bank = [...map.values()][0];
    const kept = bank.layout.find((e) => e.kind === 'stimulus') as Stimulus;
    expect(kept.span).toBe(1);
    expect(bank.flow.map((f) => f.id).indexOf(kept.id)).toBe(bank.flow.map((f) => f.id).indexOf(bank.questions[1].id) - 1);
    const second = await copyIntoMyBank([other[0], items[2]], { store });
    expect(second).toMatchObject({ copied: 1, already: 1 });
    expect(map.size).toBe(1);
    expect([...map.values()][0].questions).toHaveLength(3);
  });
});

/** The Past paper bank and the teacher's MCQ topics (k-0569). */
describe('past-paper topics that are MCQ topics', () => {
  it('are named as the editor names them, whatever an older export wrote', () => {
    const manifest = parseManifest({
      topics: [
        { id: 'tax', file: 'topics/tax.json', title: { en: 'Tax', zh: '稅' } },
        { id: 'not-an-mcq-topic', file: 'topics/x.json', title: { en: 'Kept', zh: '保留' } },
      ],
    }) as Manifest;
    expect(manifest.topics.map((topic) => topic.title)).toEqual([
      { en: 'Tax', zh: '稅項' },
      { en: 'Kept', zh: '保留' },
    ]);
  });

  it('file every question exactly: @mcq: only where its EDB codes do not already say the topic', () => {
    const tax = { ...createMcqQuestion(), tags: ['I.fiscal'] };
    expect(withMcqTopicTag(tax, 'tax').tags).toEqual(['I.fiscal', '@mcq:tax']);
    expect(viewCodesOf(withMcqTopicTag(tax, 'tax').tags)).toEqual(['@mcq:tax']);
    const ped = { ...createMcqQuestion(), tags: ['C.ped'] };
    expect(withMcqTopicTag(ped, 'elasticity')).toBe(ped);
    expect(withMcqTopicTag(ped, 'not-an-mcq-topic')).toBe(ped);
    // Untagged: it gains the topic's EDB codes too, so the coverage check and older builds see it.
    const bare = createMcqQuestion();
    expect(withMcqTopicTag(bare, 'quota').tags).toEqual(['C.intervention', '@mcq:quota']);
  });
});

/** The short source label (user u-rvgs, k-0556): the editor's existing Short form, built from the tag. */
describe('shortSourceLabel', () => {
  it.each([
    ['DSE2024/P1/Q38', 'DSE2024/P1/Q38'],
    ['CE1990/P2/Q47', 'CE1990/P2/Q47'],
    ['AL2005/P1/Q12', 'AL2005/P1/Q12'],
    ['DSESP/P1/Q13', 'DSESP/P1/Q13'],
    ['DSEPP/P1/Q5', 'DSEPP/P1/Q5'],
    ['DSESP2025/P2/Q10', 'DSESP2025/P2/Q10'],
  ])('%s reads %s', (tag, label) => {
    expect(shortSourceLabel(sourceOf({ tags: [tag] }))).toBe(label);
  });

  it('is what a paper prints in Short, on both language sides', () => {
    for (const tag of ['DSE2024/P1/Q38', 'CE1990/P2/Q47', 'AL2005/P1/Q12', 'DSESP/P1/Q13', 'DSEPP/P1/Q5', 'DSESP2025/P2/Q10']) {
      const source = sourceOf({ tags: [tag] });
      const words = sourceLabel(source);
      const printed = sourceTrail({ en: [{ text: words.en }], zh: [{ text: words.zh }] }, 'short');
      expect(plain(printed.en)).toBe(`(${shortSourceLabel(source)})`);
      expect(plain(printed.zh)).toBe(`(${shortSourceLabel(source)})`);
    }
  });

  it('shows a tag it cannot read as it is', () => {
    expect(shortSourceLabel({ exam: 'other', tag: 'Mock 2024 Q3' })).toBe('Mock 2024 Q3');
    expect(shortSourceLabel(sourceOf({ tags: [] }))).toBe('');
  });
});
