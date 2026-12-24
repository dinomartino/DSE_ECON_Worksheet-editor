import { describe, expect, it } from 'vitest';
import { presetFor } from '@/ai/providers';
import { AiError } from '@/ai/types';
import type { BankRow } from '@/library/types';
import { createParagraphBlock, createPart, createStructuredQuestion, createWorksheet } from '@/model/factories';
import { createMarkGroup, createMarkPoint, createMarkRoute, groupPoints, routeGroups, schemeMismatch, schemeRoutes } from '@/model/markScheme';
import { questionMarks } from '@/model/marks';
import { bi, plain } from '@/model/text';
import type { StructuredQuestion, Worksheet } from '@/model/types';
import { parseManifest, parseTopic, type Manifest, type TopicEntry } from '@/pastpapers/pack';
import { buildCorpusIndex } from '@/questionStudio/nearCopy';
import { AVERAGE_OUTPUT, DIMINISHING_RETURNS, diminishingReply } from '@/test/diminishingReturnsLq';
import { buildLqPack } from '@/test/pastpaperLqFixture';
import { fakeGlossary } from '@/translate/fakeGlossary';
import { scriptedClient } from '@/translate/testKit';
import { draftBuild, draftParts, draftQuestion } from './build';
import { lqDraftJob } from './estimate';
import { bankExamples, chooseBankRows, chooseOwnRows, findExamples, ownExamples, ownFit, rowScore, TOPIC_FIT, topicFit, type LqBank, type OwnPapers } from './examples';
import { questionText, schemeText } from './exampleText';
import { LQ_CHANGE_RULES, changeSize } from './change';
import { LQ_DRAFT_SCHEMA, LQ_DRAFT_TASK_MARKER, buildDraftRequest } from './prompt';
import { LQ_SAME_QUESTION_RULES, repeatedQuestion } from './sameQuestion';
import { draftLongQuestion } from './run';
import type { LqDraft, LqDraftRequest, LqExample } from './types';
import { checkDraft, draftTotal, parseDraftReply } from './validate';

/**
 * ✦ Draft a long question (k-0797): the model questions it finds (the made-up pack's long
 * questions, `src/test/pastpaper-lq/`, and the teacher's own), how it shows them to the model,
 * and what it makes of the reply: checked, built as the editor's own structured question with
 * an HKEAA scheme per part, never written anywhere by itself.
 */

// ---- the made-up bank ----

const pack = buildLqPack();
const manifest = parseManifest(JSON.parse(pack['manifest.json'])) as Manifest;
const topicItems = (entry: TopicEntry) => parseTopic(JSON.parse(pack[entry.file]), entry)!.items;
const fakeBank = (over: Partial<LqBank> = {}): LqBank & { loaded: string[] } => {
  const loaded: string[] = [];
  return {
    loaded,
    open: async () => undefined,
    lq: () => manifest.lq,
    items: async (id) => {
      loaded.push(id);
      const entry = manifest.lq!.topics.find((t) => t.id === id);
      return entry ? topicItems(entry) : undefined;
    },
    ...over,
  };
};
const bankQuestion = (key: string): StructuredQuestion => {
  for (const entry of manifest.lq!.topics) {
    const item = topicItems(entry).find((i) => i.source.tag + (i.source.parts ? `(${i.source.parts.join(',')})` : '') === key || i.source.tag === key);
    if (item) return item.question as StructuredQuestion;
  }
  throw new Error(`no ${key}`);
};

// ---- the teacher's own ----

function ownQuestion(tags: string[], extra: Partial<StructuredQuestion> = {}): StructuredQuestion {
  const scheme = { routes: [{ ...createMarkRoute(), groups: [createMarkGroup([{ ...createMarkPoint(2), text: bi('Own point', '自己的要點') }])] }] };
  return {
    ...createStructuredQuestion(),
    blocks: [createParagraphBlock(bi('A school tuck shop sells snacks.', '學校小賣部售賣零食。'))],
    parts: [{ ...createPart(), blocks: [createParagraphBlock(bi('Explain the cost.', '解釋成本。'))], marks: 2, scheme }],
    tags,
    ...extra,
  };
}

function ownRow(doc: Worksheet, question: StructuredQuestion, over: Partial<BankRow> = {}): BankRow {
  return {
    docId: doc.id,
    docTitle: 'Mock 2026',
    docUpdatedAt: '2026-11-01T00:00:00Z',
    usedOn: '2026-11-01',
    docKind: 'paper',
    questionId: question.id,
    rootId: question.id,
    typeId: question.type,
    marks: questionMarks(question),
    tags: question.tags ?? [],
    excerpt: { en: '', zh: '' },
    searchText: '',
    hasDiagram: false,
    languages: ['en', 'zh'],
    contentKey: question.id,
    ...over,
  } as BankRow;
}

function ownPapers(docs: Worksheet[], rows: BankRow[]): OwnPapers & { loads: string[] } {
  const loads: string[] = [];
  return {
    loads,
    rows: async () => rows,
    load: async (id) => {
      loads.push(id);
      return docs.find((d) => d.id === id) ?? null;
    },
  };
}

// ---- a reply ----

const point = (en: string, zh: string, marks: number, alternatives: Array<{ en: string; zh: string }> = []) => ({ text: { en, zh }, marks, alternatives });
const group = (points: ReturnType<typeof point>[], rules: Partial<{ heading: { en: string; zh: string }; each: number; take: number; max: number }> = {}) => ({
  heading: rules.heading ?? { en: '', zh: '' },
  each: rules.each ?? 0,
  take: rules.take ?? 0,
  max: rules.max ?? 0,
  points,
});

function goodReply(): LqDraft {
  return {
    stem: { en: 'Q1. The table shows the price of a bus ride in Hong Kong.\n| Year | 2023 | 2024 |\n| Fare ($) | 10 | 12 |', zh: '' },
    parts: [
      { text: { en: '(a) State one function of price.', zh: '' }, marks: 1, scheme: { groups: [group([point('Rationing function', '', 1, [{ en: 'allocating goods', zh: '' }])])] }, subParts: [] },
      {
        text: { en: 'Refer to the table.', zh: '' },
        marks: 0,
        scheme: { groups: [] },
        subParts: [
          { text: { en: '(i) Calculate the percentage change in the fare.', zh: '' }, marks: 2, scheme: { groups: [group([point('(12 − 10) / 10 × 100%', '', 1), point('= 20%', '', 1)])] } },
          {
            text: { en: 'Give two reasons why bus companies raise fares.', zh: '' },
            marks: 2,
            scheme: { groups: [group([point('Higher fuel cost', '', 1), point('Higher wages', '', 1), point('Higher rent', '', 1)], { take: 2, heading: { en: 'Possible reasons:', zh: '' } })] },
          },
        ],
      },
      {
        text: { en: 'With the aid of a diagram, explain the effect of a fare rise on the quantity of rides.', zh: '' },
        marks: 4,
        scheme: { groups: [group([point('Correct diagram: movement along D from Q1 to Q2', '', 2), point('Higher price → lower quantity demanded', '', 2)])] },
      },
    ].map((p) => ({ subParts: [], ...p })) as LqDraft['parts'],
  };
}

const replyText = (draft: unknown) => JSON.stringify(draft);
const preset = presetFor('gemini');
const signal = () => new AbortController().signal;
const request = (over: Partial<LqDraftRequest> = {}): LqDraftRequest => ({ text: 'A question on price and bus fares', marks: 9, keyPoints: ['C.ped'], sides: ['en'], examples: [], ...over });

// ---- examples ----

describe('mixed references (u-hojd)', () => {
  it('MC references go as "mcReferences" in the paper\'s sides (stem, options, key), and the rules say what they are for', () => {
    const request = buildDraftRequest(
      { text: 'Gains from trade', keyPoints: ['J.trade'], sides: ['en'], examples: [], mcReferences: [{ text: { en: 'Which…\nA. x\nB. y\nC. z\nD. w\nKey: B', zh: '下列…' } }, { text: { zh: '只有中文' } }] },
      null,
      presetFor('gemini'),
      new AbortController().signal,
    );
    const payload = JSON.parse(request.turns[0].content);
    // A reference with nothing in the paper's sides is left out.
    expect(payload.mcReferences).toEqual([{ en: 'Which…\nA. x\nB. y\nC. z\nD. w\nKey: B' }]);
    expect(request.system).toContain('still write a long question in the shape above, never an MC');
    const none = buildDraftRequest({ text: 'x', keyPoints: ['J.trade'], sides: ['en'], examples: [] }, null, presetFor('gemini'), new AbortController().signal);
    expect(JSON.parse(none.turns[0].content)).not.toHaveProperty('mcReferences');
  });
});

describe('which real long questions are shown to the model', () => {
  it('a topic fits by the main key point, then the second, then its syllabus topic', () => {
    expect(topicFit(['J.trade'], ['J.trade'])).toBe(3);
    expect(topicFit(['C.ped'], ['J.trade', 'C.ped'])).toBe(2);
    expect(topicFit(['J.balance'], ['J.trade'])).toBe(1);
    expect(topicFit(['A.scarcity'], ['J.trade'])).toBe(0);
    expect(topicFit(undefined, ['J.trade'])).toBe(0);
  });

  it('bank rows: on the key point, a whole HKDSE question close to the asked marks first, one excerpt a question', () => {
    const rows = chooseBankRows(manifest.lq!.search!, manifest.lq!.topics, ['J.trade'], 8, 5);
    expect(rows.map((r) => r.source.tag)).toEqual(['DSE2091/P2/Q7', 'CE2090/P1/Q9']);
    // Nothing on an unrelated key point.
    expect(chooseBankRows(manifest.lq!.search!, manifest.lq!.topics, ['H.money'], 8, 5)).toEqual([]);
    // DSE2090/P2/Q4 sits in two topics as two excerpts; one of them at most.
    const both = chooseBankRows(manifest.lq!.search!, manifest.lq!.topics, ['A.scarcity', 'D.structure'], 5, 5);
    expect(both.filter((r) => r.source.tag === 'DSE2090/P2/Q4')).toHaveLength(1);
  });

  it('a question with a picture ranks below one without, all else equal', () => {
    const rows = chooseBankRows(manifest.lq!.search!, manifest.lq!.topics, ['E.efficiency', 'A.scarcity'], 6, 5);
    // efficiency's only row carries a picture: the second key point's rows without come first.
    expect(rows[0].source.tag).toBe('DSE2091/P2/Q3');
    const noPicture = chooseBankRows(manifest.lq!.search!.map((r) => ({ ...r, pictures: 0 })), manifest.lq!.topics, ['E.efficiency'], 6, 5);
    expect(noPicture[0].source.tag).toBe('DSE2091/P2/Q3');
  });

  it('bank examples load only the topics they need, and skip a question with no marking scheme', async () => {
    const bank = fakeBank();
    const found = await bankExamples(bank, ['J.trade'], 8);
    expect(found.map((e) => [e.id, e.from, e.marks])).toEqual([
      ['DSE2091/P2/Q7', 'bank', 8],
      ['CE2090/P1/Q9', 'bank', 6],
    ]);
    expect(bank.loaded).toEqual(['lq:in-trade-calculation']);
    expect(found[0].label).toMatch(/2091/);
    // DSE2091/P2/Q3 (efficiency) is an essay with no parts: no model of parts and schemes.
    expect(await bankExamples(fakeBank(), ['E.efficiency'], 6)).toEqual([]);
  });

  it('no bank, an unreadable bank or a bank with no long questions gives no examples, never an error', async () => {
    expect(await bankExamples(fakeBank({ open: async () => Promise.reject(new Error('offline')) }), ['J.trade'], 8)).toEqual([]);
    expect(await bankExamples(fakeBank({ lq: () => undefined }), ['J.trade'], 8)).toEqual([]);
    expect(await bankExamples(fakeBank({ items: async () => undefined }), ['J.trade'], 8)).toEqual([]);
  });

  it('own examples: the teacher\'s long questions on the key point, one per question, never MC, never an unchecked AI draft', async () => {
    const doc = createWorksheet();
    const onPoint = ownQuestion(['C.ped']);
    const onTopic = ownQuestion(['C.pes']);
    const aiMade = ownQuestion(['C.ped'], { aiMade: true });
    const elsewhere = ownQuestion(['A.scarcity']);
    doc.questions = [onPoint, onTopic, aiMade, elsewhere];
    const rows = [
      ownRow(doc, onTopic, { usedOn: '2026-12-01' }),
      ownRow(doc, onPoint),
      ownRow(doc, onPoint, { questionId: 'copy', usedOn: '2026-10-01' }),
      ownRow(doc, aiMade),
      ownRow(doc, elsewhere),
      ownRow(doc, onPoint, { typeId: 'mcq', questionId: 'mc', rootId: 'mc' }),
    ];
    // The key point before its topic, however recent; one row per root.
    expect(chooseOwnRows(rows, ['C.ped'], 5).map((r) => r.questionId)).toEqual([onPoint.id, aiMade.id, onTopic.id]);
    const papers = ownPapers([doc], rows);
    const found = await ownExamples(papers, ['C.ped']);
    expect(found.map((e) => e.question.id)).toEqual([onPoint.id, onTopic.id]);
    expect(found[0]).toMatchObject({ from: 'mine', id: `mine:${doc.id}/${onPoint.id}`, marks: 2 });
    expect(papers.loads).toEqual([doc.id]);
  });

  it('own examples read nothing back into the teacher\'s papers', async () => {
    const doc = createWorksheet();
    const q = ownQuestion(['C.ped']);
    doc.questions = [q];
    const before = JSON.stringify(doc);
    const [example] = await ownExamples(ownPapers([doc], [ownRow(doc, q)]), ['C.ped']);
    expect(example.question).toBe(q);
    expect(JSON.stringify(doc)).toBe(before);
  });

  it('both kinds together, the bank first; a gone paper is skipped', async () => {
    const doc = createWorksheet();
    const q = ownQuestion(['J.trade']);
    doc.questions = [q];
    const gone = ownRow({ ...doc, id: 'gone' } as Worksheet, q, { rootId: 'other' });
    const found = await findExamples({ bank: fakeBank(), own: ownPapers([doc], [gone, ownRow(doc, q)]) }, ['J.trade'], 8);
    expect(found.map((e) => e.from)).toEqual(['bank', 'bank', 'mine']);
  });
});

// ---- how an example reads ----

describe('a real long question as the model reads it', () => {
  it('parts and sub-parts with letters and marks, each with its scheme in HKEAA notation', () => {
    const text = questionText(bankQuestion('DSE2091/P2/Q7'), 'en');
    expect(text).toMatch(/^\(a\) /m);
    expect(text).toMatch(/^ {2}\(i\) .*\(\d+ marks\)$/m);
    expect(text).toContain('Marking scheme:');
    expect(text).toMatch(/^ {2}- .+\(\d\)$/m);
    expect(questionText(bankQuestion('DSE2091/P2/Q7'), 'zh')).not.toBe(text);
  });

  it('a stem table as pipe rows, a picture as a mark', () => {
    const q = bankQuestion('DSE2091/P2/Q7');
    const withTable = questionText(q, 'en');
    if (q.blocks.some((b) => b.kind === 'table')) expect(withTable).toMatch(/^\| .+ \|$/m);
    const pictured: StructuredQuestion = { ...q, blocks: [...q.blocks, { kind: 'image', id: 'img', src: 'data:', widthPx: 10, heightPx: 10 } as never] };
    expect(questionText(pictured, 'en')).toContain('[picture]');
  });

  it('group rules spelled out: any N, n@, max, and / alternatives', () => {
    const scheme = {
      routes: [
        {
          ...createMarkRoute(),
          groups: [
            { ...createMarkGroup([{ ...createMarkPoint(1), text: bi('Higher cost', ''), alternatives: [bi('more expensive', '')] }, { ...createMarkPoint(1), text: bi('Fewer firms', '') }]), take: 1, each: 2, max: 2, heading: bi('Possible reasons:', '') },
          ],
        },
      ],
    };
    expect(schemeText(scheme, 'en')).toEqual(['  Possible reasons:', '  [any 1; 2@; max: 2]', '  - Higher cost / more expensive', '  - Fewer firms']);
  });
});

// ---- the reply ----

describe('the reply, read and checked', () => {
  it('a good reply: printed labels stripped, no failures, no notes', () => {
    const checked = checkDraft(parseDraftReply(replyText(goodReply()))!, { sides: ['en'], marks: 9, glossary: null, corpus: null });
    expect(checked.fails).toEqual([]);
    expect(checked.notes).toEqual([]);
    expect(checked.draft.stem.en.startsWith('The table')).toBe(true);
    expect(checked.draft.parts[0].text.en).toBe('State one function of price.');
    expect(checked.draft.parts[1].subParts[0].text.en).toBe('Calculate the percentage change in the fare.');
    expect(draftTotal(checked.draft)).toBe(9);
  });

  it('"any 2" of three 1-mark points awards 2: it matches a 2-mark part', () => {
    const checked = checkDraft(goodReply(), { sides: ['en'], marks: 9, glossary: null, corpus: null });
    expect(checked.notes.filter((n) => n.code === 'scheme')).toEqual([]);
  });

  it('a scheme that awards more or less than its part is a note on that part, never a refusal', () => {
    const draft = goodReply();
    draft.parts[2].scheme.groups[0].points[1].marks = 1;
    const checked = checkDraft(draft, { sides: ['en'], marks: 9, glossary: null, corpus: null });
    expect(checked.fails).toEqual([]);
    expect(checked.notes).toEqual([{ code: 'scheme', where: '(c)', detail: '(c): the scheme awards 3, the part carries 4' }]);
  });

  it('a total other than asked, and a leaf with no scheme, are notes', () => {
    const draft = goodReply();
    draft.parts[0].scheme = { groups: [] };
    const checked = checkDraft(draft, { sides: ['en'], marks: 10, glossary: null, corpus: null });
    expect(checked.notes.map((n) => [n.code, n.where])).toEqual([
      ['noScheme', '(a)'],
      ['total', undefined],
    ]);
    // "Any" checks no total.
    expect(checkDraft(goodReply(), { sides: ['en'], glossary: null, corpus: null }).notes).toEqual([]);
  });

  it('what cannot be built fails: no parts, an empty stem or part, marks that are not whole numbers', () => {
    const empty = { ...goodReply(), parts: [] };
    expect(checkDraft(empty, { sides: ['en'], glossary: null, corpus: null }).fails).toContain('It has no parts');
    const bad = goodReply();
    bad.stem = { en: '  ', zh: '' };
    bad.parts[0].marks = 1.5;
    bad.parts[1].subParts[1].text = { en: '', zh: '' };
    expect(checkDraft(bad, { sides: ['en'], glossary: null, corpus: null }).fails).toEqual([
      'The stem is empty (English)',
      'Part (a) marks are not a whole number above 0',
      'Part (b)(ii) is empty',
    ]);
  });

  it('a bilingual paper needs both sides; a side the paper does not print is dropped', () => {
    const draft = goodReply();
    expect(checkDraft(draft, { sides: ['en', 'zh'], glossary: null, corpus: null }).fails).toContain('The stem is empty (中文)');
    const zhOnly = goodReply();
    zhOnly.stem.zh = '下表顯示巴士車費。';
    const checked = checkDraft(zhOnly, { sides: ['zh'], glossary: null, corpus: null });
    expect(checked.draft.stem.en).toBe('');
  });

  it('中文 deny-forms fixed in place, other EDB findings noted', () => {
    const draft = goodReply();
    draft.parts[0].text = { en: 'Explain why supply rises.', zh: '解釋為何供給增加。' };
    draft.stem.zh = '下表。';
    for (const p of draft.parts) {
      if (!p.text.zh) p.text.zh = '題目。';
      for (const s of p.subParts) s.text.zh = '題目。';
    }
    const checked = checkDraft(draft, { sides: ['en', 'zh'], glossary: fakeGlossary(), corpus: null });
    expect(checked.draft.parts[0].text.zh).toContain('供應');
    expect(checked.draft.parts[0].text.zh).not.toContain('供給');
  });

  it('words too close to a real question are noted', () => {
    const draft = goodReply();
    const words = 'The government imposes a quota on imported rice and the domestic price of rice rises sharply in the following months while local farmers expand output';
    draft.stem.en = words;
    const corpus = buildCorpusIndex([{ id: 'DSE2015/P2/Q4', kind: 'bank', en: words, zh: '' }]);
    const notes = checkDraft(draft, { sides: ['en'], marks: 9, glossary: null, corpus }).notes;
    expect(notes.map((n) => n.code)).toEqual(['nearCopy']);
    expect(notes[0].detail).toContain('DSE2015/P2/Q4');
  });

  it('a reply that is not the JSON asked for reads as nothing', () => {
    expect(parseDraftReply('Sorry, I cannot help.')).toBeNull();
    expect(parseDraftReply('{"stem":{"en":"x"}}')).toBeNull();
  });
});

// ---- the built question ----

describe('the draft as the editor\'s own long question', () => {
  const built = () => draftQuestion(checkDraft(goodReply(), { sides: ['en'], glossary: null, corpus: null }).draft, { keyPoint: 'C.ped', answerSpace: true });

  it('stem words and its table, parts, sub-parts, marks: the total is derived', () => {
    const q = built();
    expect(q.type).toBe('structured');
    expect(q.blocks.map((b) => b.kind)).toEqual(['paragraph', 'table']);
    expect(q.parts).toHaveLength(3);
    expect(q.parts[1].marks).toBeUndefined();
    expect(q.parts[1].subParts!.map((s) => s.marks)).toEqual([2, 2]);
    expect(questionMarks(q)).toBe(9);
  });

  it('each leaf\'s scheme keeps its rules, so every scheme agrees with its marks', () => {
    const q = built();
    const reasons = routeGroups(schemeRoutes(q.parts[1].subParts![1].scheme)[0])[0];
    expect(reasons.take).toBe(2);
    expect(plain(reasons.heading!.en)).toBe('Possible reasons:');
    expect(groupPoints(routeGroups(schemeRoutes(q.parts[0].scheme)[0])[0])[0].alternatives?.map((a) => plain(a.en))).toEqual(['allocating goods']);
    for (const leaf of [q.parts[0], ...q.parts[1].subParts!, q.parts[2]]) expect(schemeMismatch(leaf.scheme, leaf.marks)).toBeUndefined();
  });

  it('tagged with the key point, marked AI-made, answer space on a booklet only', () => {
    const q = built();
    expect(q.tags).toEqual(['C.ped']);
    expect(q.aiMade).toBe(true);
    expect(q.parts[0].answerSpace).toBeGreaterThan(0);
    const plainSheet = draftQuestion(goodReply(), { answerSpace: false });
    expect(plainSheet.parts[0].answerSpace).toBeUndefined();
    expect(plainSheet.tags).toBeUndefined();
  });

  it('what the store inserts is a structured build', () => {
    const build = draftBuild(goodReply(), { answerSpace: false });
    expect(build.typeId).toBe('structured');
    expect((build.fill(createStructuredQuestion()) as StructuredQuestion).parts).toHaveLength(3);
  });
});

// ---- the run ----

describe('one request writes the question', () => {
  const examples = (): LqExample[] => [{ id: 'DSE2091/P2/Q7', from: 'bank', label: 'HKDSE 2091 Paper 2 Q7', question: bankQuestion('DSE2091/P2/Q7'), marks: 8 }];

  it('the request: the task marker, the schema, studio.write, the examples as text in the paper\'s sides', () => {
    const req = buildDraftRequest(request({ examples: examples(), sides: ['en'] }), null, preset, signal());
    expect(req.system.startsWith(LQ_DRAFT_TASK_MARKER)).toBe(true);
    expect(req.schema).toBe(LQ_DRAFT_SCHEMA);
    expect(req.feature).toBe('studio.write');
    const payload = JSON.parse(req.turns[0].content);
    expect(payload).toMatchObject({ task: 'long-question-draft', totalMarks: 9, languages: ['en'] });
    expect(payload.keyPoints[0]).toMatchObject({ code: 'C.ped' });
    expect(payload.examples[0]).toMatchObject({ from: 'past paper', source: 'DSE2091/P2/Q7', marks: 8 });
    expect(payload.examples[0].en).toContain('Marking scheme:');
    expect(payload.examples[0].zh).toBeUndefined();
    expect(payload.previous).toBeUndefined();
  });

  it('Any with nothing picked asks for no size, so the model fits the request (u-28of: not 8–12); Try again sends the last try', () => {
    const req = buildDraftRequest(request({ marks: undefined, previous: goodReply() }), null, preset, signal());
    const payload = JSON.parse(req.turns[0].content);
    expect(payload.totalMarks).toBe('any');
    expect(payload.numberOfParts).toBe('any');
    expect(req.system).toContain('With "any", choose what the request needs');
    expect(req.system).not.toContain('2 to 5 parts');
    expect(payload.previous.parts).toHaveLength(3);
  });

  it('a good reply comes back checked', async () => {
    const client = scriptedClient([replyText(goodReply())]);
    const out = await draftLongQuestion(request(), { client, preset, glossary: null }, { corpus: null }, signal());
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.notes).toEqual([]);
      expect(out.draft.parts[0].text.en).toBe('State one function of price.');
    }
    expect(client.requests).toHaveLength(1);
  });

  it('an unreadable or cut-off reply is asked once more, then reported', async () => {
    const again = scriptedClient(['not json', replyText(goodReply())]);
    expect((await draftLongQuestion(request(), { client: again, preset, glossary: null }, { corpus: null }, signal())).ok).toBe(true);
    expect(again.requests).toHaveLength(2);
    const cut = scriptedClient([{ text: '{"stem"', finish: 'length', dialect: 'openai-jsonSchema', model: 'fake', ms: 1 }]);
    const out = await draftLongQuestion(request(), { client: cut, preset, glossary: null }, { corpus: null }, signal());
    expect(out).toMatchObject({ ok: false, error: { kind: 'truncated' } });
    expect(cut.requests).toHaveLength(2);
  });

  it('a draft that cannot be built comes back as failures, not a question', async () => {
    const client = scriptedClient([replyText({ stem: { en: 'x', zh: '' }, parts: [] })]);
    expect(await draftLongQuestion(request(), { client, preset, glossary: null }, { corpus: null }, signal())).toEqual({ ok: false, fails: ['It has no parts'], model: 'fake' });
  });

  it('a provider error or a safety stop is reported, never thrown', async () => {
    const thrown = scriptedClient([new AiError({ kind: 'quota', provider: 'gemini', message: 'quota' } as never)]);
    expect((await draftLongQuestion(request(), { client: thrown, preset, glossary: null }, { corpus: null }, signal())).ok).toBe(false);
    const safety = scriptedClient([{ text: '', finish: 'safety', dialect: 'openai-jsonSchema', model: 'fake', ms: 1 }]);
    expect(await draftLongQuestion(request(), { client: safety, preset, glossary: null }, { corpus: null }, signal())).toMatchObject({ ok: false, error: { kind: 'safety' } });
  });

  it('the estimate grows with the languages written', () => {
    expect(lqDraftJob(2).outputTokens).toBeGreaterThan(lqDraftJob(1).outputTokens);
    expect(lqDraftJob(1).feature).toBe('studio.write');
  });
});

describe('LQ size (u-28of)', () => {
  const row = (marks: number) => ({ ...manifest.lq!.search![0], marks, pictures: 0 });

  it('ranking: Any (no target) leaves marks out, so Any is not 10 marks; a range from the references prefers questions inside it', () => {
    expect(rowScore(row(12), 1, undefined)).toBe(rowScore(row(3), 1, undefined));
    expect(rowScore(row(10), 1, undefined)).toBe(rowScore(row(2), 1, undefined));
    expect(rowScore(row(3), 1, { min: 2, max: 3 })).toBeGreaterThan(rowScore(row(10), 1, { min: 2, max: 3 }));
    expect(rowScore(row(2), 1, { min: 2, max: 3 })).toBe(rowScore(row(3), 1, { min: 2, max: 3 }));
    // A number still works as before: closest first.
    expect(rowScore(row(8), 1, 8)).toBeGreaterThan(rowScore(row(12), 1, 8));
  });

  it('a draft outside the asked size gets notes (total, parts), never hidden; Any alone checks nothing', () => {
    const asked = checkDraft(goodReply(), { sides: ['en'], size: { marks: { min: 2, max: 3 }, parts: { min: 1, max: 1 } }, glossary: null, corpus: null });
    expect(asked.notes.filter((n) => n.code === 'total' || n.code === 'parts')).toEqual([
      { code: 'total', detail: 'Totals 9 marks (asked for 2–3)' },
      { code: 'parts', detail: '3 parts (asked for 1)' },
    ]);
    const any = checkDraft(goodReply(), { sides: ['en'], glossary: null, corpus: null });
    expect(any.notes.filter((n) => n.code === 'total' || n.code === 'parts')).toEqual([]);
  });

  it('the request: the teacher\'s picks marked and sized, ⚙ parts sent exactly; the system prompt drops "2 to 5 parts"', () => {
    const shortQ = { ...createStructuredQuestion(), blocks: [createParagraphBlock(bi('Explain one effect of a rent ceiling.', ''))], parts: [], marks: 2 } as StructuredQuestion;
    const mine: LqExample = { id: 'mine:d/q1', from: 'mine', label: 'Mine', question: shortQ, marks: 2 };
    const found: LqExample = { id: 'DSE2091/P2/Q7', from: 'bank', label: 'x', question: { ...shortQ, parts: [createPart(), createPart()] } as StructuredQuestion, marks: 8 };
    const req = buildDraftRequest(request({ marks: undefined, parts: 1, picked: 1, examples: [mine, found], size: { marks: { min: 2, max: 2 }, parts: { min: 1, max: 1 } } }), null, preset, signal());
    const payload = JSON.parse(req.turns[0].content);
    expect(payload).toMatchObject({ totalMarks: 2, numberOfParts: 1 });
    expect(payload.examples[0]).toMatchObject({ picked: true, marks: 2, parts: 1 });
    expect(payload.examples[1].picked).toBeUndefined();
    expect(payload.examples[1].parts).toBe(2);
    expect(req.system).toContain('One part is the whole task, printed under the stem without a letter');
    expect(req.system).toContain('Never stretch a short request into a long question');
  });

  it('a one-part draft is built as the task under the stem: no parts, its marks, scheme and writing room on the question', () => {
    const one: LqDraft = { stem: { en: 'A rent ceiling is set.', zh: '' }, parts: [{ ...goodReply().parts[2], subParts: [] }] };
    const q = draftQuestion(one, { keyPoint: 'C.ped', answerSpace: true });
    expect(q.parts).toEqual([]);
    expect(q.marks).toBe(4);
    expect(questionMarks(q)).toBe(4);
    expect(q.scheme).toBeDefined();
    expect(q.answerSpace).toBeGreaterThan(0);
    expect(q.blocks.map((b) => (b.kind === 'paragraph' ? plain(b.text.en) : ''))).toEqual(['A rent ceiling is set.', 'With the aid of a diagram, explain the effect of a fare rise on the quantity of rides.']);
    expect(q).toMatchObject({ tags: ['C.ped'], aiMade: true });
    // Two parts or one with sub-parts keep their letters.
    expect(draftQuestion(goodReply(), { answerSpace: false }).parts).toHaveLength(3);
  });

  it('a part list built on its own keeps a lone part as a part (DRQ\'s parts after the essay)', () => {
    const parts = draftParts([{ ...goodReply().parts[2], subParts: [] }], { answerSpace: true });
    expect(parts).toHaveLength(1);
    expect(parts[0].marks).toBe(4);
    expect(parts[0].scheme).toBeDefined();
    expect(parts[0].answerSpace).toBeGreaterThan(0);
  });
});

describe('the same question with new figures (u-e05m)', () => {
  const NEW = [30, 33, 35, 35, 28];
  const example: LqExample = { ...DIMINISHING_RETURNS, topic: '@lq:law-of-diminishing-marginal-returns' };
  const request = (over: Partial<LqDraftRequest> = {}): LqDraftRequest => ({
    text: 'New long question. Yeah, but change the number.',
    topic: '@lq:law-of-diminishing-marginal-returns',
    keyPoints: ['B.costs'],
    sides: ['en'],
    examples: [example],
    picked: 1,
    size: { marks: { min: 5, max: 5 }, parts: { min: 1, max: 1 } },
    repeats: [repeatedQuestion(example)],
    ...over,
  });
  const signal = new AbortController().signal;
  /** The bank's own row of it, and another question. */
  const corpus = buildCorpusIndex([
    { id: 'DSE2025/P2/Q1', kind: 'bank', en: repeatedQuestion(example).en, zh: '' },
    { id: 'DSE2013/P2/Q9', kind: 'bank', en: 'A railway company raised its fares and gave passengers a free trip after ten rides.', zh: '' },
  ]);
  const run = (reply: LqDraft, over: Partial<LqDraftRequest> = {}) =>
    draftLongQuestion(request(over), { client: scriptedClient([JSON.stringify(reply)]), preset: presetFor('gemini'), glossary: null }, { corpus }, signal);

  it('the writer is told to keep the question and change its figures; nothing left tells it never to copy', () => {
    const req = buildDraftRequest(request(), null, presetFor('gemini'), signal);
    expect(req.system.startsWith(LQ_DRAFT_TASK_MARKER)).toBe(true);
    expect(req.system).toContain(LQ_SAME_QUESTION_RULES);
    expect(req.system).not.toContain('Never copy their scenario');
    expect(req.system).not.toContain('write a clearly different question');
    const payload = JSON.parse(req.turns[0].content);
    expect(payload).toMatchObject({ sameQuestion: true, topic: { en: 'Law of Diminishing Marginal Returns' }, totalMarks: 5, numberOfParts: 1 });
    expect(payload.examples).toHaveLength(1);
    expect(payload.examples[0]).toMatchObject({ source: 'DSE2025/P2/Q1', picked: true, marks: 5, parts: 1 });
    // What the check compares with stays on the computer.
    expect(payload).not.toHaveProperty('repeats');
  });

  it('a plain request like the reference keeps the rule against copying', () => {
    const req = buildDraftRequest(request({ text: 'New question like this', repeats: undefined }), null, presetFor('gemini'), signal);
    expect(req.system).toContain('Never copy their scenario, names, numbers or sentences.');
    expect(req.system).not.toContain(LQ_SAME_QUESTION_RULES);
    expect(JSON.parse(req.turns[0].content)).not.toHaveProperty('sameQuestion');
  });

  it('a draft that repeats the question with new figures is no near copy; the same draft unasked is', async () => {
    expect(await run(diminishingReply(NEW))).toMatchObject({ ok: true, notes: [] });
    const plain = await run(diminishingReply(NEW), { repeats: undefined });
    expect(plain.ok && plain.notes.map((n) => n.code)).toEqual(['nearCopy']);
  });

  it('a near copy of some other question is still said', async () => {
    const draft = diminishingReply(NEW);
    draft.stem.en = 'A railway company raised its fares and gave passengers a free trip after ten rides.';
    const out = await run(draft);
    expect(out.ok && out.notes.map((n) => n.code)).toEqual(['nearCopy']);
  });

  it('figures left as they were are said', async () => {
    const out = await run(diminishingReply(AVERAGE_OUTPUT));
    expect(out.ok && out.notes.map((n) => n.code)).toEqual(['figures']);
  });
});

describe('Our LQ topics (k-0840)', () => {
  const search = () => manifest.lq!.search!;
  const topics = () => manifest.lq!.topics;

  it('examples come from the topic\'s own bank file first, before rows on its key points elsewhere', () => {
    const keyPoints = ['A.scarcity', 'D.structure'];
    const plain = chooseBankRows(search(), topics(), keyPoints, undefined, 5);
    expect(plain[0].topicId).toBe('lq:opportunity-cost');
    const onTopic = chooseBankRows(search(), topics(), keyPoints, undefined, 5, '@lq:types-of-market-structures');
    expect(onTopic[0].topicId).toBe('lq:types-of-market-structures');
    // Its file even with no key point of its own, and nothing else changes order.
    expect(chooseBankRows(search(), topics(), [], undefined, 5, '@lq:types-of-market-structures').every((r) => r.topicId === 'lq:types-of-market-structures')).toBe(true);
    expect(chooseBankRows(search(), topics(), keyPoints, undefined, 5, '@lq:made-up')).toEqual(plain);
  });

  it('a found bank example says its topic; the teacher\'s own question in the topic ranks above one on the key point', async () => {
    const found = await bankExamples(fakeBank(), ['A.scarcity'], undefined, { topic: '@lq:opportunity-cost' });
    expect(found.length).toBeGreaterThan(0);
    expect(found[0].topic).toBe('@lq:opportunity-cost');
    expect(ownFit(['I.fiscal', '@lq:tax'], ['I.fiscal'], '@lq:tax')).toBe(TOPIC_FIT);
    expect(ownFit(['C.ped'], ['C.ped', 'C.pes'], '@lq:elasticity')).toBe(TOPIC_FIT);
    expect(ownFit(['I.fiscal'], ['I.fiscal'], '@lq:tax')).toBe(3);
    const doc = createWorksheet();
    const onKeyPoint = ownQuestion(['I.fiscal']);
    const onTopic = ownQuestion(['I.fiscal', '@lq:tax']);
    doc.questions = [onKeyPoint, onTopic];
    const rows = [ownRow(doc, onKeyPoint, { usedOn: '2026-12-01' }), ownRow(doc, onTopic)];
    expect(chooseOwnRows(rows, ['I.fiscal'], 5, undefined, '@lq:tax').map((r) => r.questionId)).toEqual([onTopic.id, onKeyPoint.id]);
    expect(chooseOwnRows(rows, ['I.fiscal'], 5).map((r) => r.questionId)).toEqual([onKeyPoint.id, onTopic.id]);
  });

  it('the write names the topic and says to keep to it; a request with no topic sends none', () => {
    const req = buildDraftRequest(request({ topic: '@lq:tax', keyPoints: ['I.fiscal'] }), null, presetFor('gemini'), new AbortController().signal);
    const payload = JSON.parse(req.turns[0].content);
    expect(payload.topic).toEqual({ en: 'Tax', zh: '稅項' });
    expect(payload.keyPoints.map((k: { code: string }) => k.code)).toEqual(['I.fiscal']);
    expect(req.system).toContain('`topic`, when given, is the teacher\'s own long-question topic');
    expect(JSON.parse(buildDraftRequest(request(), null, presetFor('gemini'), new AbortController().signal).turns[0].content)).not.toHaveProperty('topic');
  });

  it('the draft is tagged with its topic over its EDB codes; one from before k-0840 keeps its key point tag', () => {
    expect(draftQuestion(goodReply(), { topic: '@lq:tax', keyPoint: 'I.fiscal', answerSpace: false }).tags).toEqual(['I.fiscal', '@lq:tax']);
    expect(draftQuestion(goodReply(), { topic: '@lq:elasticity', keyPoint: 'C.ped', answerSpace: false }).tags).toEqual(['C.ped', 'C.pes']);
    expect(draftQuestion(goodReply(), { keyPoint: 'C.ped', answerSpace: false }).tags).toEqual(['C.ped']);
    // A topic this build does not know falls back to the key point.
    expect(draftQuestion(goodReply(), { topic: '@lq:made-up', keyPoint: 'C.ped', answerSpace: false }).tags).toEqual(['C.ped']);
    expect(draftQuestion(goodReply(), { answerSpace: false }).tags ?? []).toEqual([]);
  });
});

describe('changing a draft (k-0906): the chat edits an LQ draft, it does not write a new one', () => {
  const change = (over: Partial<LqDraftRequest> = {}) => request({ text: 'Make part (c) harder', examples: [], edit: { question: goodReply(), how: 'harder', parts: ['stem'] }, size: changeSize('Make part (c) harder', goodReply()), ...over });

  it('the size kept is the draft\'s own (its total and parts), unless the words state another', () => {
    expect(changeSize('make it harder', goodReply())).toEqual({ marks: { min: 9, max: 9 }, parts: { min: 3, max: 3 } });
    expect(changeSize('make it 12 marks', goodReply())).toEqual({ marks: { min: 12, max: 12 }, parts: { min: 3, max: 3 } });
    expect(changeSize('只要兩個分題', goodReply())).toEqual({ marks: { min: 9, max: 9 }, parts: { min: 2, max: 2 } });
  });

  it('the request: the whole draft as "change" with how and what to touch, the size kept, no "previous"; the rules say to keep the rest', () => {
    const req = buildDraftRequest(change(), null, preset, signal());
    const payload = JSON.parse(req.turns[0].content);
    expect(payload.request).toBe('Make part (c) harder');
    expect(payload.change).toEqual({ question: goodReply(), how: 'harder', touch: ['stem'] });
    expect(payload.totalMarks).toBe(9);
    expect(payload.numberOfParts).toBe(3);
    expect(payload.previous).toBeUndefined();
    expect(req.system.startsWith(LQ_DRAFT_TASK_MARKER)).toBe(true);
    expect(req.system).toContain(LQ_CHANGE_RULES);
    expect(req.schema).toBe(LQ_DRAFT_SCHEMA);
    expect(req.feature).toBe('studio.write');
  });

  it('a plain change names no how and touches nothing in particular; the scheme parts are named as the marking scheme', () => {
    const plain = JSON.parse(buildDraftRequest(change({ edit: { question: goodReply(), how: 'change', parts: [] } }), null, preset, signal()).turns[0].content);
    expect(plain.change).toEqual({ question: goodReply() });
    const scheme = JSON.parse(buildDraftRequest(change({ edit: { question: goodReply(), how: 'change', parts: ['explanation', 'answer', 'options', 'numbers'] } }), null, preset, signal()).turns[0].content);
    expect(scheme.change.touch).toEqual(['marking scheme', 'numbers']);
  });

  it('a new draft\'s request is exactly as before: the same system prompt, no "change"', () => {
    const req = buildDraftRequest(request(), null, preset, signal());
    expect(req.system).not.toContain(LQ_CHANGE_RULES);
    expect(JSON.parse(req.turns[0].content).change).toBeUndefined();
  });

  it('the changed draft comes back checked against the kept size', async () => {
    const changed = goodReply();
    changed.parts[2].marks = 5;
    changed.parts[2].scheme.groups[0].points[1].marks = 3;
    const client = scriptedClient([replyText(changed)]);
    const out = await draftLongQuestion(change(), { client, preset, glossary: null }, { corpus: null }, signal());
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.notes.map((n) => n.code)).toContain('total');
  });
});
