import { beforeEach, describe, expect, it } from 'vitest';
import { rowsOf } from '@/library/indexer';
import { withSharedTags } from '@/library/sharedTags';
import { choiceQuestion, docWith, partedQuestion, partsQuestion } from '@/library/testKit';
import { questionClipboardHtml } from '@/export/clipboard';
import { questionTagSlots } from '@/model/tagSlots';
import { copyQuestion } from '@/model/lineage';
import { createWorksheetFrom } from '@/model/newWorksheet';
import { worksheetTitle } from '@/storage/document';
import type { Worksheet } from '@/model/types';
import { useWorksheetStore } from '@/store/worksheetStore';
import { addPicksToOpenDocument } from './addToOpen';
import { computeNumbering } from '@/model/numbering';
import { oneQuestionWorksheet, questionPreviewHtml } from './questionPreview';
import { paperForPicks, readPicks, sharedTopic, worksheetFromPicks } from './fromSelection';

describe('worksheetFromPicks', () => {
  it('copies the picks in picked order, with fresh ids and lineage back to their source', () => {
    const first = choiceQuestion('Second in the source', '', ['C.ped']);
    const second = partsQuestion('First in the source');
    const made = worksheetFromPicks([
      { question: first, fromDocId: 'doc-a' },
      { question: second, fromDocId: 'doc-b' },
    ]);
    expect(made.questions).toHaveLength(2);
    expect(made.questions[0].id).not.toBe(first.id);
    expect(made.questions[0].lineage).toMatchObject({ rootId: first.id, fromDocId: 'doc-a' });
    expect(made.questions[1].lineage).toMatchObject({ rootId: second.id, fromDocId: 'doc-b' });
    expect(made.questions[0].tags).toEqual(['C.ped']);
    const numbering = computeNumbering(made);
    expect(numbering.questions.map((entry) => entry.question.id)).toEqual(made.questions.map((q) => q.id));
    expect(made.layout).toEqual([]); // no section headings to reorder them under
    expect(made.kind).toBeUndefined();
    // Nobody has sat the new worksheet: it is a draft until Setup names a class.
    expect(made.classes).toBeUndefined();
    expect(made.satOn).toBeUndefined();
  });

  it('holds one copy of a question picked twice (two copies of it ticked)', () => {
    const q = choiceQuestion('Picked in two papers');
    const made = worksheetFromPicks([
      { question: q, fromDocId: 'doc-a' },
      { question: copyQuestion(q, 'doc-a'), fromDocId: 'doc-b' },
    ]);
    expect(made.questions).toHaveLength(1);
    expect(made.questions[0].lineage).toMatchObject({ rootId: q.id, fromDocId: 'doc-a' });
  });

  it('leaves out a question of a type this build does not know', () => {
    const unknown = { ...choiceQuestion('from the future'), type: 'hologram' } as unknown as ReturnType<typeof choiceQuestion>;
    expect(worksheetFromPicks([{ question: unknown, fromDocId: 'x' }]).questions).toEqual([]);
  });

  it('finds the one coarse topic every pick shares', () => {
    expect(sharedTopic([choiceQuestion('a', '', ['C.ped']), choiceQuestion('b', '', ['C', 'D'])])).toEqual({
      en: 'Market and Price',
      zh: '市場與價格',
    });
    expect(sharedTopic([choiceQuestion('a', '', ['C.ped']), choiceQuestion('b', '', ['D'])])).toBeUndefined();
    expect(sharedTopic([choiceQuestion('a')])).toBeUndefined();
    const made = worksheetFromPicks([{ question: choiceQuestion('a', '', ['H.money']), fromDocId: 'x' }]);
    expect(made.name).toBe('Money and Banking');
  });

  it('is named after the shared topic, so the file list does not read Untitled', () => {
    const made = worksheetFromPicks([
      { question: choiceQuestion('a', '', ['C.ped']), fromDocId: 'x' },
      { question: choiceQuestion('b', '', ['C']), fromDocId: 'y' },
    ]);
    expect(made.name).toBe('Market and Price');
    // Never a printed title, as the New worksheet form: the heading is the teacher's to type.
    expect(made.title).toEqual(createWorksheetFrom({ documentType: 'classroom', sections: false }).title);
    expect(worksheetTitle(made)).toBe('Market and Price');
  });

  it('names the topic in the language the picks were viewed in', () => {
    const picks = [{ question: choiceQuestion('a', '', ['C.ped']), fromDocId: 'x' }];
    expect(worksheetFromPicks(picks, 'zh').name).toBe('市場與價格');
    expect(worksheetFromPicks(picks, 'bilingual').name).toBe('Market and Price');
    expect(paperForPicks(picks, 'paper1', 'zh').name).toBe('市場與價格');
    expect(paperForPicks(picks, 'lqMock', 'en').name).toBe('Market and Price');
    // Papers made here start with HKEAA's targets (k-1214); a worksheet does not.
    expect(paperForPicks(picks, 'paper1').target).toMatchObject({ marks: 45, counts: { mcq: 45 } });
    expect(paperForPicks(picks, 'lqMock').target).toEqual({ marks: 120, minutes: 150 });
    expect(worksheetFromPicks(picks).target).toBeUndefined();
  });

  it('is named "Questions from bank" when the picks share no topic, and stays untitled', () => {
    const made = worksheetFromPicks([
      { question: choiceQuestion('a', '', ['C.ped']), fromDocId: 'x' },
      { question: choiceQuestion('b', '', ['D']), fromDocId: 'y' },
    ]);
    expect(made.name).toBe('Questions from bank');
    expect(made.title).toEqual(createWorksheetFrom({ documentType: 'classroom', sections: false }).title);
    expect(worksheetTitle(made)).toBe('Questions from bank');
  });
});

describe('questionPreviewHtml', () => {
  it('renders one question alone, Teacher version, from its own document', () => {
    const lead = choiceQuestion('Unrelated first question');
    const target = { ...choiceQuestion('Along a straight-line demand curve, elasticity…'), answerIndex: 1 };
    const doc = docWith([lead, target]);
    const preview = questionPreviewHtml(doc, target.id, 'en')!;
    expect(preview.html).toContain('Along a straight-line demand curve');
    expect(preview.html).not.toContain('Unrelated first question');
    expect(preview.html).not.toMatch(/<script/i);
    expect(preview.widthPx).toBeCloseTo((11906 - 2880) / 15, 0);
    expect(questionPreviewHtml(doc, 'missing', 'en')).toBeUndefined();
  });

  it('keeps the number the question has in its paper, not 1', () => {
    const doc = docWith([choiceQuestion('First'), choiceQuestion('Second'), choiceQuestion('Third question here')]);
    const preview = questionPreviewHtml(doc, doc.questions[2].id, 'en')!;
    expect(preview.html).toContain(">3.<span style='mso-tab-count:1'>&#9;</span></span>Third question here");
    expect(preview.html).not.toContain('>1.<span');
  });

  it('marks the parts asked for, and only on the preview: the clipboard never carries it', () => {
    const question = partedQuestion([{ tags: ['C.ped'] }, { tags: ['I.fiscal'], subs: [undefined, undefined] }, {}]);
    const doc = docWith([choiceQuestion('First'), question]);
    const plain = questionPreviewHtml(doc, question.id, 'en')!;
    // No highlight, or one naming nothing here: exactly the plain preview.
    expect(questionPreviewHtml(doc, question.id, 'en', 'teacher', [])!.html).toBe(plain.html);
    expect(questionPreviewHtml(doc, question.id, 'en', 'teacher', ['not-a-part'])!.html).toBe(plain.html);
    expect(plain.html).not.toContain('<div data-part-mark>');

    const b = questionTagSlots(question).find((slot) => slot.label === '(b)')!;
    const marked = questionPreviewHtml(doc, question.id, 'en', 'teacher', [b.key])!.html;
    const [before, rest] = marked.split('<div data-part-mark>');
    expect(marked.split('<div data-part-mark>')).toHaveLength(2);
    // The wrapper's own close is the one byte run the plain preview lacks.
    const unwrapped = before + rest;
    let close = 0;
    while (unwrapped[close] === plain.html[close]) close += 1;
    // The next node opens with "<" too, so the first difference can fall one byte in.
    close = unwrapped.lastIndexOf('<', close);
    expect(unwrapped.slice(close, close + 6)).toBe('</div>');
    expect(unwrapped.slice(0, close) + unwrapped.slice(close + 6)).toBe(plain.html);
    const inside = unwrapped.slice(before.length, close);
    expect(inside).toContain('Part 2');
    expect(inside).toContain('Part 2.1');
    expect(inside).toContain('Part 2.2');
    expect(inside).not.toContain('Part 3');
    expect(before).toContain('Part 1');
    expect(before).not.toContain('Part 2');
    // The clipboard is untouched.
    const clip = questionClipboardHtml(oneQuestionWorksheet(doc, question.id)!, question.id, { language: 'en', version: 'teacher' });
    expect(clip).not.toContain('data-part-mark');
  });
});

describe('readPicks', () => {
  const original = choiceQuestion('Along a straight-line demand curve…', '', ['C']);
  const home = docWith([original]);
  const copy = { ...copyQuestion(original, home.id), tags: ['C.ped', 'mock 2025'] };
  const other = docWith([copy, partsQuestion('Explain a bumper harvest.')]);
  const sources = new Map<string, Worksheet>([
    [home.id, home],
    [other.id, other],
  ]);
  const loads: string[] = [];
  const store = {
    load: async (id: string) => {
      loads.push(id);
      return sources.get(id);
    },
  };
  const rows = withSharedTags([...rowsOf(home), ...rowsOf(other)]);
  const homeRow = rows.find((r) => r.docId === home.id)!;

  beforeEach(() => {
    loads.length = 0;
  });

  it('gives each pick the tags its row shows, so New worksheet from these carries the union', async () => {
    const picked = await readPicks(store, [homeRow, { ...homeRow, questionId: 'gone' }]);
    expect(picked).toHaveLength(1);
    expect(picked[0].question.tags).toEqual(['C', 'C.ped', 'mock 2025']);
    expect(worksheetFromPicks(picked).questions[0].tags).toEqual(['C', 'C.ped', 'mock 2025']);
    expect(loads).toEqual([home.id]); // one load per document
    expect(home.questions[0].tags).toEqual(['C']); // the source is only read
  });

  it('and Add to the open paper does too', async () => {
    useWorksheetStore.setState({ worksheet: docWith([partsQuestion('Already here')]), past: [], future: [], readOnly: false });
    const { inserted: [id] } = addPicksToOpenDocument(await readPicks(store, [homeRow]));
    expect(useWorksheetStore.getState().worksheet.questions.find((q) => q.id === id)?.tags).toEqual(['C', 'C.ped', 'mock 2025']);
  });
});
