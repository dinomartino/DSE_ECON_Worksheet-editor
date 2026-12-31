import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import '@/registry';
import { HEADER_FOOTER_PRESETS } from './bands';
import { createMcqQuestion } from './factories';
import { CURRENT_SCHEMA_VERSION, KNOWN_KEYS, migrate } from './migrations';
import { createWorksheetFrom } from './newWorksheet';
import { bi, plain } from './text';
import type { Worksheet } from './types';
import {
  applySettings,
  isChangingText,
  isUntouchedSettings,
  NOT_SAVED,
  readSettings,
  sameSettings,
  SETTING_KEYS,
  settingsOf,
  settingWords,
  storeSettings,
  suggestedSettingsName,
  wordsForApplying,
  worksheetFromSettings,
  type WorksheetSettings,
} from './worksheetSettings';

/**
 * The class that sat the quiz. Its space keeps it out of every random id (`nanoid` has none), so
 * finding it anywhere in saved settings means the class itself was saved, never a chance `5A` (k-1026).
 */
const CLASS = 'Class 5A';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

/** A finished quiz with every kind of setting changed from its default. */
function quiz(topic = 'Demand', number = 3): Worksheet {
  const base = createWorksheetFrom({ documentType: 'classroom', name: `S5 Quiz ${number} ${topic}`, title: `${topic} quiz` });
  const question = createMcqQuestion();
  const [header] = HEADER_FOOTER_PRESETS.filter((preset) => preset.id === 'running-title').map((preset) => preset.build());
  header[0].zones.left = [
    { kind: 'text', id: 'school', text: bi('Example College', '示範書院') },
    { kind: 'text', id: 'topic', text: bi(`Quiz ${number}: ${topic}`, ''), format: { bold: true } },
  ];
  return {
    ...base,
    titleFormat: { fontSize: 18, bold: true },
    instructions: bi('Answer ALL questions in pencil.', ''),
    fonts: { latin: 'Arial', eastAsia: 'Microsoft JhengHei' },
    baseFontSize: 12,
    justifyText: true,
    answerColor: 'C00000',
    lineSpacing: 1.15,
    examGapLines: 3,
    showQuestionSources: true,
    questionSourceFormat: 'short',
    pageSetup: { paper: 'A4', orientation: 'portrait', margins: { top: 720, right: 720, bottom: 720, left: 720 } },
    header: { enabled: true, rule: true, showOnFirstPage: true, bands: header },
    versions: { count: 2, seed: 99 },
    watermark: { on: true, src: PNG, widthPx: 200, heightPx: 100, name: 'Crest', libraryId: 'wm-1', opacity: 0.2, fit: 'margins', pages: { [question.id]: false } },
    answerKeyLayout: { preset: 'hkeaa', title: bi('Demand quiz key', ''), subtitle: bi('Example College', '') },
    questions: [question],
    flow: [...base.flow, { type: 'question', id: question.id }],
    topicScope: ['C.ped'],
    classes: [CLASS],
    satOn: '2026-12-01',
    originId: 'origin-of-the-first',
  };
}

const roundTrip = (settings: WorksheetSettings) => readSettings(JSON.parse(JSON.stringify(storeSettings(settings))));
const idsIn = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.flatMap(idsIn)
    : typeof value === 'object' && value !== null
      ? Object.entries(value).flatMap(([key, entry]) => (key === 'id' && typeof entry === 'string' ? [entry] : idsIn(entry)))
      : [];

describe('which settings are saved', () => {
  it('every document field is either saved or left out for a stated reason', () => {
    for (const key of KNOWN_KEYS) {
      const saved = (SETTING_KEYS as readonly string[]).includes(key);
      expect(saved !== key in NOT_SAVED, key).toBe(true);
    }
    expect([...SETTING_KEYS, ...Object.keys(NOT_SAVED)].filter((key) => !KNOWN_KEYS.has(key))).toEqual([]);
  });

  it('takes the look of the paper and nothing it is about', () => {
    const paper = quiz();
    const { values, sections, title } = settingsOf(paper);
    expect(values).toMatchObject({
      fonts: paper.fonts, baseFontSize: 12, lineSpacing: 1.15, examGapLines: 3, answerColor: 'C00000',
      pageSetup: paper.pageSetup, header: paper.header, versions: { count: 2 },
      watermark: { on: true, src: PNG, opacity: 0.2, fit: 'margins' },
    });
    // This paper's own page choices, shuffle and key title stay behind.
    expect(values.watermark).not.toHaveProperty('pages');
    expect(values.versions?.seed).not.toBe(99);
    expect(values.answerKeyLayout).toEqual({ preset: 'hkeaa', subtitle: bi('Example College', '') });
    expect(sections.map((section) => plain(section.text.en))).toEqual(['Section A: Multiple Choice', 'Section B: Structured Questions']);
    expect(plain(title.en)).toBe('Demand quiz');
    const text = JSON.stringify(settingsOf(paper));
    for (const own of [paper.id, paper.questions[0].id, '2026-12-01', 'origin-of-the-first', CLASS]) expect(text).not.toContain(own);
  });

  it('is a copy: changing the paper afterwards changes nothing in it', () => {
    const paper = quiz();
    const settings = settingsOf(paper);
    const before = JSON.stringify(settings);
    paper.pageSetup!.margins.top = 1;
    paper.header!.bands[0].zones.left = [];
    expect(JSON.stringify(settings)).toBe(before);
  });
});

describe('a new worksheet from saved settings', () => {
  it('opens with every setting applied and no question copied', () => {
    const settings = settingsOf(quiz());
    const paper = worksheetFromSettings(settings, { name: 'S5 Quiz 4', topicScope: ['C.pes'] });
    expect(paper.questions).toEqual([]);
    expect(paper).toMatchObject({ name: 'S5 Quiz 4', topicScope: ['C.pes'] });
    for (const own of ['classes', 'satOn', 'originId', 'examResults'] as const) expect(paper[own]).toBeUndefined();
    expect(sameSettings(settingsOf(paper), settings)).toBe(true);
    // Section headings come along, still in order and reachable from the flow.
    expect(paper.layout.map((element) => element.kind)).toEqual(['section', 'section']);
    expect(paper.flow.map((item) => item.id)).toEqual(paper.layout.map((element) => element.id));
  });

  it('a mock starts with HKEAA’s targets, not the targets of the paper the set came from (k-1214)', () => {
    const source = { ...createWorksheetFrom({ documentType: 'lqMock' }), target: { marks: 80 } };
    const paper = worksheetFromSettings(settingsOf(source));
    expect(paper.target).toEqual({ marks: 120, minutes: 150 });
    expect(paper.layout.flatMap((element) => (element.kind === 'section' ? [element.targetMarks] : []))).toEqual([44, 60, 16]);
    expect(worksheetFromSettings(settingsOf(quiz())).target).toBeUndefined();
  });

  it('two papers from one set share no id and shuffle their versions apart', () => {
    const settings = settingsOf(quiz());
    const [a, b] = [worksheetFromSettings(settings), worksheetFromSettings(settings)];
    const own = new Set(idsIn(a));
    expect(own.size).toBeGreaterThan(5);
    expect(idsIn(b).filter((id) => own.has(id))).toEqual([]);
    expect(a.versions).toMatchObject({ count: 2 });
    expect(a.versions?.seed).toBeGreaterThan(0);
  });

  it('puts the retyped words in place, with their look, and leaves the other words', () => {
    const settings = settingsOf(quiz());
    const topic = settingWords(settings).find((word) => plain(word.text.en) === 'Quiz 3: Demand')!;
    const paper = worksheetFromSettings(settings, { words: { title: { en: 'Elasticity quiz' }, [topic.path]: { en: 'Quiz 4: Elasticity' } } });
    const left = paper.header!.bands[0].zones.left;
    expect(left[1]).toMatchObject({ text: bi('Quiz 4: Elasticity', ''), format: { bold: true } });
    expect(left[0]).toMatchObject({ text: bi('Example College', '示範書院') });
    expect(plain(paper.title.en)).toBe('Elasticity quiz');
  });

  it.each(['paper1', 'lqMock'] as const)('a %s keeps its cover, page frame and own layout', (documentType) => {
    const mock = createWorksheetFrom({ documentType, coverDetails: { school: 'Example College', examName: 'S.6 Mock Examination' } });
    const settings = settingsOf({ ...mock, cover: { ...mock.cover!, examinerGrid: true } });
    const paper = worksheetFromSettings(settings, { words: { 'cover/exam': { en: 'S.6 Final Examination' } } });
    expect(settings.shape).toBe(documentType);
    expect(paper.questions).toEqual([]);
    expect(paper.cover).toMatchObject({ examinerGrid: true });
    const cover = JSON.stringify(paper.cover);
    expect(cover).toContain('Example College');
    expect(cover).toContain('S.6 Final Examination');
    expect(cover).not.toContain('S.6 Mock Examination');
    expect(paper.pageFurniture).toEqual(mock.pageFurniture);
    expect(paper.layout.map((element) => element.kind)).toEqual(createWorksheetFrom({ documentType, seedSample: false }).layout.map((element) => element.kind));
  });
});

describe('words that change', () => {
  it.each([
    'Quiz 3', 'Topic 5: Market and Price', 'Demand and supply', 'Price elasticity of demand', '12 Dec 2026', '2026-12-01', '3/12/2026', 'Chapter 4',
  ])('"%s" is likely to change', (words) => expect(isChangingText(bi(words, ''))).toBe(true));
  it.each(['小測三', '第三課', '需求定律', '12月3日', '通脹與失業'])('「%s」is likely to change', (words) =>
    expect(isChangingText(bi('', words))).toBe(true));
  it.each(['Example College', 'S.5 Economics', '2025-26', '2025 – 2026', 'Name:', 'Answer ALL questions.', 'Page'])(
    '"%s" stays', (words) => expect(isChangingText(bi(words, ''))).toBe(false));

  it('a text that repeats the paper’s own title is one, whatever it says', () => {
    expect(isChangingText(bi('Week of the exhibition', ''))).toBe(false);
    expect(isChangingText(bi('Week of the exhibition', ''), [bi('The exhibition', '')])).toBe(true);
  });

  it('the title, the quiz number and the topic are marked; the school is not', () => {
    const settings = settingsOf(quiz());
    const marked = settingWords(settings).filter((word) => settings.changing.includes(word.path)).map((word) => plain(word.text.en));
    expect(marked).toEqual(['Quiz 3: Demand', 'Demand quiz']);
  });
});

describe('a name for the set', () => {
  it.each([
    ['S5 Demand and supply quiz 3', 'S5 quiz'],
    ['S5 Economics – Quiz 3 – Elasticity', 'S5 Economics – Quiz'],
    ['Quiz (12 Dec 2026)', 'Quiz'],
    ['中五 需求與供應小測三', '中五 小測'],
    ['Demand', 'My settings'],
    ['', 'My settings'],
  ])('from "%s" suggests "%s"', (from, name) => expect(suggestedSettingsName(from, 'My settings')).toBe(name));

  it('never one already taken', () => {
    expect(suggestedSettingsName('S5 quiz 3', 'x', ['s5 Quiz', 'S5 quiz 2'])).toBe('S5 quiz 3');
  });
});

describe('telling two papers’ settings apart', () => {
  it('the next quiz, on another topic, is the same settings', () => {
    const saved = settingsOf(quiz('Demand', 3));
    expect(sameSettings(settingsOf(quiz('Supply', 4)), saved)).toBe(true);
  });

  it.each<[string, Partial<Worksheet>]>([
    ['a margin', { pageSetup: { paper: 'A4', orientation: 'portrait', margins: { top: 721, right: 720, bottom: 720, left: 720 } } }],
    ['the watermark off', { watermark: undefined }],
    ['a font size', { baseFontSize: undefined }],
    ['the answer key', { answerKeyLayout: { preset: 'detailed' } }],
  ])('%s makes them differ', (_what, patch) => {
    expect(sameSettings(settingsOf({ ...quiz(), ...patch }), settingsOf(quiz()))).toBe(false);
  });

  it('a school name in the header makes them differ', () => {
    const other = quiz();
    other.header!.bands[0].zones.left[0] = { kind: 'text', id: 'x', text: bi('Another School', '') };
    expect(sameSettings(settingsOf(other), settingsOf(quiz()))).toBe(false);
  });

  it('a worksheet nobody set up is untouched; one with a watermark is not', () => {
    const plainPaper = createWorksheetFrom({ documentType: 'classroom', title: 'Demand' });
    expect(isUntouchedSettings(settingsOf(plainPaper))).toBe(true);
    expect(isUntouchedSettings(settingsOf({ ...plainPaper, watermark: quiz().watermark }))).toBe(false);
  });
});

describe('applying to a worksheet already open', () => {
  it('changes how it looks and keeps what it is', () => {
    const own = createWorksheetFrom({ documentType: 'classroom', name: 'Supply', title: 'Supply quiz' });
    const target = { ...own, questions: [createMcqQuestion()], lineSpacing: 2, classes: ['5B'] };
    const next = applySettings(target, settingsOf(quiz()));
    expect(sameSettings(settingsOf(next), settingsOf(quiz()))).toBe(true);
    for (const key of ['id', 'name', 'title', 'questions', 'layout', 'flow', 'classes', 'createdAt'] as const) expect(next[key], key).toBe(target[key]);
  });

  it('a setting the set does not have goes back to its default', () => {
    const plainSettings = settingsOf(createWorksheetFrom({ documentType: 'classroom' }));
    const next = applySettings(quiz(), plainSettings);
    for (const key of ['watermark', 'lineSpacing', 'justifyText', 'versions', 'baseFontSize'] as const) expect(next[key], key).toBeUndefined();
    // The key's own title is this paper's and stays.
    expect(next.answerKeyLayout).toEqual({ title: bi('Demand quiz key', '') });
  });

  it('never takes a cover away, and leaves another kind of paper its page', () => {
    const mock = createWorksheetFrom({ documentType: 'lqMock' });
    const next = applySettings(mock, settingsOf(quiz()));
    for (const key of ['cover', 'pageFurniture', 'pageSetup', 'header', 'footer', 'baseFontSize', 'instructions'] as const) expect(next[key], key).toEqual(mock[key]);
    expect(next).toMatchObject({ lineSpacing: 1.15, answerColor: 'C00000', watermark: { on: true } });
  });

  it('offers this paper’s own changing words first', () => {
    const settings = settingsOf(quiz('Demand', 3));
    expect(wordsForApplying(quiz('Supply', 4), settings).map((word) => plain(word.text.en))).toEqual(['Quiz 4: Supply']);
    const blank = createWorksheetFrom({ documentType: 'classroom' });
    expect(wordsForApplying(blank, settings).map((word) => plain(word.text.en))).toEqual(['Quiz 3: Demand']);
  });
});

describe('storing', () => {
  it('reads back exactly what was saved', () => {
    for (const paper of [quiz(), createWorksheetFrom({ documentType: 'lqMock' }), { ...quiz(), longGapLines: 2 }]) {
      const settings = settingsOf(paper);
      expect(roundTrip(settings)).toEqual(JSON.parse(JSON.stringify(settings)));
    }
  });

  it('a paper from the first published version saves and applies', () => {
    const old = migrate(JSON.parse(readFileSync(new URL('../test/corpus/v1-published.json', import.meta.url), 'utf8')));
    const settings = roundTrip(settingsOf(old))!;
    const paper = worksheetFromSettings(settings);
    expect(sameSettings(settingsOf(paper), settingsOf(old))).toBe(true);
    // And a paper so old it stores none of these fields still has a page, a header and a footer.
    const { pageSetup: _p, header: _h, footer: _f, ...bare } = quiz();
    void [_p, _h, _f];
    expect(settingsOf(bare as Worksheet).values).toMatchObject({ pageSetup: { paper: 'A4' }, header: { enabled: false }, footer: { enabled: true } });
  });

  it('goes through the document migrations, so an older set keeps its meaning', () => {
    // Before `longGapLines`, one number spaced both kinds (k-0835): `migrate` copies it across.
    const stored = storeSettings(settingsOf(quiz()));
    const { longGapLines: _long, ...doc } = stored.doc;
    void _long;
    expect(readSettings({ ...stored, doc: { ...doc, schemaVersion: 1 } })?.values).toMatchObject({ examGapLines: 3, longGapLines: 3 });
  });

  it('drops only what cannot be read', () => {
    const stored = storeSettings(settingsOf(quiz()));
    const broken = { ...stored, doc: { ...stored.doc, header: { enabled: true, bands: [{ zones: { left: [{ kind: 'text' }] } }] }, watermark: { src: 'https://example.com/x.png' }, lineSpacing: 'wide' } };
    const read = readSettings(broken)!;
    expect(read.values.watermark).toBeUndefined();
    expect(read.values.header).toBeUndefined();
    expect(read.values.lineSpacing).toBeUndefined();
    expect(read.values.fonts).toEqual({ latin: 'Arial', eastAsia: 'Microsoft JhengHei' });
    expect(worksheetFromSettings(read).questions).toEqual([]);
  });

  it('refuses what is not a set, or is a newer version’s', () => {
    const stored = storeSettings(settingsOf(quiz()));
    for (const bad of [undefined, null, [], 'x', {}, { ...stored, shape: 'poster' }, { ...stored, doc: { ...stored.doc, schemaVersion: CURRENT_SCHEMA_VERSION + 1 } }]) {
      expect(readSettings(bad)).toBeUndefined();
    }
  });
});
