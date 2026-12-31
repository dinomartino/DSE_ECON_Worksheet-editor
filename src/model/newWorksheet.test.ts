import { describe, expect, it } from 'vitest';
import { createWorksheetFrom } from './newWorksheet';
import { createParagraphBlock, createStructuredQuestion, createWorksheet } from './factories';
import { sectionMarks, worksheetMarks } from './marks';
import { migrate, serializeWorksheet } from './migrations';
import { summarizePaper } from './paperSummary';
import { renderWorksheet } from '@/render/worksheet';
import type { LayoutElement, StructuredQuestion, Worksheet } from './types';
import { coverHasPanel } from './cover';
import { resolveFlow } from './flow';
import { countUntranslated } from './textWalk';
import { bi, documentName, plain } from './text';
import { worksheetTitle } from '@/storage/document';

/**
 * The start screen's answers become a document.
 *
 * The risks here are all about *silence*: a wizard that drops an answer produces a
 * document that looks fine and is set up wrong, and the teacher finds out at the point
 * where changing it means re-paginating everything they have written.
 */

/**
 * A document with every generated id and timestamp removed.
 *
 * Ids come from `nanoid()` and differ per call by design, so comparing two documents
 * for *shape* means comparing everything else. Recursive because they are not only at
 * the top level: the footer's page-number band and its field carry their own, as does
 * every layout element.
 */
function shapeOf(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(shapeOf);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== 'id' && key !== 'createdAt' && key !== 'updatedAt')
        .map(([key, entry]) => [key, shapeOf(entry)]),
    );
  }
  return value;
}

describe('defaults', () => {
  it('with no answers matches a plain new worksheet', () => {
    // The wizard is a way to answer sooner, never a different kind of document — so
    // "skip every question" and "New worksheet" have to reach the same place. Ids and
    // timestamps are the only legitimate differences — and, since u-wlo0/u-xm7g (test change
    // OK'd in u-5ow9), the two new-document defaults: 12pt section headings that show their marks.
    const plainNew = createWorksheet();
    const expected = {
      ...plainNew,
      sectionHeadingSize: 12,
      layout: (plainNew.layout ?? []).map((element) =>
        element.kind === 'section' ? { ...element, showMarks: true } : element,
      ),
    };
    expect(shapeOf(createWorksheetFrom())).toEqual(shapeOf(expected));
  });

  it('gives each new document its own id', () => {
    // Or "New" beside an open worksheet would save over the one it was started from.
    expect(createWorksheetFrom().id).not.toBe(createWorksheetFrom().id);
  });

  it('leaves the title empty when the box is left empty', () => {
    // No default heading is stamped into a new document: an untitled paper must not
    // open with words nobody wrote printed at the top. Empty renders no title node,
    // lists as "Untitled", and downloads under the generic name until renamed.
    const worksheet = createWorksheetFrom({ title: '   ' });
    expect(plain(worksheet.title.en)).toBe('');
    expect(plain(worksheet.title.zh)).toBe('');
  });
});

describe('answers reach the document', () => {
  it('stores the title on both sides', () => {
    const worksheet = createWorksheetFrom({ title: 'S6 Mock', titleZh: '模擬試卷' });
    expect(plain(worksheet.title.en)).toBe('S6 Mock');
    expect(plain(worksheet.title.zh)).toBe('模擬試卷');
  });

  it('stores the name, trimmed, as the filing name and never as the printed title', () => {
    const worksheet = createWorksheetFrom({ documentType: 'lqMock', name: '  S6 Mock Paper 2  ' });
    expect(worksheet.name).toBe('S6 Mock Paper 2');
    expect(plain(worksheet.title.en)).toBe('');
    expect(plain(worksheet.title.zh)).toBe('');
    expect(worksheetTitle(worksheet)).toBe('S6 Mock Paper 2');
    expect(documentName(worksheet)).toBe('S6 Mock Paper 2');
  });

  it('stores no name for a blank one, so the document lists as it always did', () => {
    expect('name' in createWorksheetFrom({ name: '   ' })).toBe(false);
    expect('name' in createWorksheetFrom()).toBe(false);
  });

  it('stores paper, margins and fonts', () => {
    const worksheet = createWorksheetFrom({
      paper: 'Letter',
      margins: { top: 720, right: 720, bottom: 720, left: 720 },
      fonts: { latin: 'Arial', eastAsia: 'Microsoft JhengHei' },
    });
    expect(worksheet.pageSetup).toMatchObject({
      paper: 'Letter',
      margins: { top: 720, left: 720 },
    });
    expect(worksheet.fonts).toEqual({ latin: 'Arial', eastAsia: 'Microsoft JhengHei' });
  });

  it('builds the cover the chosen paper style actually has', () => {
    // The two papers differ in *shape*, not wording: only a write-in booklet gets the
    // candidate panel and the two-column split that makes room for it.
    expect(coverHasPanel(createWorksheetFrom({ cover: 'writeIn' }).cover!)).toBe(true);
    expect(coverHasPanel(createWorksheetFrom({ cover: 'mcq' }).cover!)).toBe(false);
  });

  it('builds no cover unless one is asked for', () => {
    // The common case is a classroom worksheet, which must not have to opt out of exam
    // furniture it never wanted.
    expect(createWorksheetFrom().cover).toBeUndefined();
  });
});

describe('sections', () => {
  it('ships the two section headings by default', () => {
    const worksheet = createWorksheetFrom();
    expect(worksheet.layout.filter((element) => element.kind === 'section')).toHaveLength(2);
  });

  it('omits them on request, and leaves no flow entry behind', () => {
    /*
     * The flow names elements by id, so dropping `layout` alone would leave entries
     * pointing at elements that no longer exist — the invariant `emptyFlow` exists to
     * keep. `resolveFlow` is what would silently disagree.
     */
    const worksheet = createWorksheetFrom({ sections: false });
    expect(worksheet.layout).toEqual([]);
    expect(worksheet.flow).toEqual([]);
    expect(resolveFlow(worksheet)).toEqual([]);
  });

  it('keeps flow and layout in step when sections are kept', () => {
    const worksheet = createWorksheetFrom({ sections: true });
    expect(worksheet.flow.map((entry) => entry.id)).toEqual(
      worksheet.layout.map((element) => element.id),
    );
    expect(resolveFlow(worksheet)).toHaveLength(2);
  });

  it('gives the booklet the reference’s running footer, always on', () => {
    /*
     * The QAB's footer is part of its shape (§ `qabFooter`): the paper code with a live
     * page number at the left, small, and the bare number again at the centre, large —
     * the reference's own `footer2.xml` layout. The code stem is the cover's code, so
     * the corner block and the footer ship agreeing.
     */
    const worksheet = createWorksheetFrom({
      documentType: 'lqMock',
      coverDetails: { code: '2024-25' },
    });
    const footer = worksheet.footer!;
    expect(footer.enabled).toBe(true);

    const [band] = footer.bands;
    const left = band.zones.left[0];
    expect(left.kind).toBe('pageNumber');
    if (left.kind !== 'pageNumber') throw new Error('unreachable');
    expect(left.prefix?.en[0]?.text).toBe('2024-25-ECON 2–');
    expect(left.format?.fontSize).toBe(9);

    const centre = band.zones.center[0];
    expect(centre.kind).toBe('pageNumber');
    if (centre.kind !== 'pageNumber') throw new Error('unreachable');
    // The bare number, larger — the number a candidate flips to.
    expect(centre.prefix).toBeUndefined();
    expect(centre.format?.fontSize).toBe(14);

    // Every other document type keeps the factory's own footer untouched (ids are
    // fresh per document, so compare the shape, not the instances).
    const stripIds = (value: unknown) =>
      JSON.parse(JSON.stringify(value, (key, v) => (key === 'id' ? undefined : v)));
    const classroom = createWorksheetFrom({ documentType: 'classroom' });
    expect(stripIds(classroom.footer)).toEqual(stripIds(createWorksheet().footer));
  });

  it('sets both exam papers’ bodies at 10pt, and no other type’s', () => {
    /*
     * The reference booklet's whole body — stems, parts, marks, table cells — is 10pt
     * on the unchanged 12pt line (§ `QAB_BASE_FONT_SIZE`). A document-level size, not
     * per-element formatting, so the first question the teacher types is 10pt too.
     * Paper 1 takes the same size: the two papers of one mock read at one size.
     */
    expect(createWorksheetFrom({ documentType: 'lqMock' }).baseFontSize).toBe(10);
    expect(createWorksheetFrom({ documentType: 'paper1' }).baseFontSize).toBe(10);
    for (const documentType of ['classroom', 'lqWorksheet'] as const) {
      expect(createWorksheetFrom({ documentType }).baseFontSize).toBeUndefined();
    }
  });

  it('sets the booklet’s section headings at its own body size, bold', () => {
    // "Section A (22 marks)" prints at the same 10pt as the questions under it —
    // bold is the only emphasis the booklet's headings carry.
    const worksheet = createWorksheetFrom({ documentType: 'lqMock' });
    const headings = worksheet.layout.filter((element) => element.kind === 'section');
    expect(headings).toHaveLength(3);
    for (const heading of headings) {
      expect(heading.format).toEqual({ fontSize: 10, bold: true });
    }
  });

  it('closes each of Sections A and B, and the whole booklet, the reference’s way', () => {
    /*
     * The reference prints a bold centred "END OF SECTION A/B" after each of the first
     * two sections and "END OF PAPER" at the very end — Section C has no closing line
     * of its own. Seeded as ordinary text elements (like the "Answer any ONE question."
     * note), so a teacher can keep, move or reword them; the sample question must land
     * *inside* Section A, before its END line.
     */
    const worksheet = createWorksheetFrom({ documentType: 'lqMock' });
    const texts = worksheet.layout
      .filter((element) => element.kind === 'text')
      .map((element) => element.text?.en[0]?.text);
    expect(texts).toEqual([
      'END OF SECTION A',
      'END OF SECTION B',
      'Answer any ONE question.',
      'END OF PAPER',
    ]);
    for (const element of worksheet.layout.filter((el) => el.kind === 'text')) {
      if (element.text?.en[0]?.text === 'Answer any ONE question.') continue;
      expect(element.format).toEqual({ bold: true, align: 'center' });
      // Both language sides carry defaults (§ the bilingual rule).
      expect(element.text?.zh[0]?.text).toBeTruthy();
    }

    const flowIds = worksheet.flow.map((entry) => entry.id);
    const textElements = worksheet.layout.filter((el) => el.kind === 'text');
    const endA = textElements.find((el) => el.text?.en[0]?.text === 'END OF SECTION A')!;
    const sample = worksheet.questions[0];
    expect(flowIds.indexOf(sample.id)).toBeLessThan(flowIds.indexOf(endA.id));
    // END OF PAPER is the document's last flow entry.
    const endPaper = textElements.find((el) => el.text?.en[0]?.text === 'END OF PAPER')!;
    expect(flowIds[flowIds.length - 1]).toBe(endPaper.id);
  });

  it('bolds the Chinese for the sample question’s English CAPITAL, as HKDSE papers do', () => {
    const worksheet = createWorksheetFrom({ documentType: 'lqMock' });
    const sample = worksheet.questions[0];
    if (sample.type !== 'structured') throw new Error('expected the structured sample');
    const block = sample.parts[1].blocks[0];
    if (block.kind !== 'paragraph') throw new Error('expected a paragraph');
    expect(plain(block.text.en)).toContain('ONE reason');
    expect(block.text.zh).toContainEqual({ text: '一個', bold: true });
    expect(plain(block.text.zh)).toBe('解釋市場可能對公園供應不足的一個原因。');
  });

  it('starts with nothing untranslated, whatever the kind, language or paper code (k-1090)', () => {
    const kinds = ['classroom', 'paper1', 'lqWorksheet', 'lqMock'] as const;
    for (const documentType of kinds) {
      for (const code of [undefined, 'SPCC-2026', 'SPCC']) {
        const worksheet = createWorksheetFrom({ documentType, coverDetails: { code } });
        for (const language of ['en', 'zh', 'bilingual'] as const) {
          for (const version of ['student', 'teacher'] as const) {
            expect(countUntranslated(worksheet, { language, version }), `${documentType} ${code} ${language}`).toBe(0);
          }
        }
      }
    }
  });
});

describe('HKEAA targets on a new mock (k-1214)', () => {
  type Section = Extract<LayoutElement, { kind: 'section' }>;
  const sectionsOf = (worksheet: Worksheet) => worksheet.layout.filter((element): element is Section => element.kind === 'section');
  const targetsOf = (worksheet: Worksheet) => sectionsOf(worksheet).map((section) => [section.targetMarks, section.answerCount]);
  const saved = (worksheet: Worksheet) => JSON.parse(JSON.stringify(serializeWorksheet(worksheet)));
  const elective = (marks: number): StructuredQuestion => {
    const question = createStructuredQuestion();
    question.blocks = [createParagraphBlock(bi('A market.', '市場。'))]; // An empty question takes no time.
    question.parts = [{ ...question.parts[0], marks }];
    return question;
  };
  /** A blank Paper 2 with these electives in Section C, after "Answer any ONE question.". */
  const withElectives = (worksheet: Worksheet, electives: StructuredQuestion[]): Worksheet => ({
    ...worksheet,
    questions: electives,
    flow: [...worksheet.flow.slice(0, -1), ...electives.map((q) => ({ type: 'question' as const, id: q.id })), ...worksheet.flow.slice(-1)],
  });

  it('aims Paper 1 at 45 MCQs, 45 marks, 60 minutes', () => {
    expect(createWorksheetFrom({ documentType: 'paper1' }).target).toEqual({ marks: 45, minutes: 60, counts: { mcq: 45 } });
  });

  it('aims Paper 2 at 44, 60 and one 16-mark elective: 120 marks, 150 minutes', () => {
    const worksheet = createWorksheetFrom({ documentType: 'lqMock' });
    expect(worksheet.target).toEqual({ marks: 120, minutes: 150 });
    expect(targetsOf(worksheet)).toEqual([[44, undefined], [60, undefined], [16, 1]]);
  });

  it('gives the two worksheets, and a paper that opts out, none', () => {
    for (const documentType of ['classroom', 'lqWorksheet'] as const) {
      const worksheet = createWorksheetFrom({ documentType });
      expect(worksheet).not.toHaveProperty('target');
      for (const pair of targetsOf(worksheet)) expect(pair).toEqual([undefined, undefined]);
    }
    const plainMock = createWorksheetFrom({ documentType: 'lqMock', examTargets: false });
    expect(plainMock).not.toHaveProperty('target');
    expect(targetsOf(plainMock)).toEqual([[undefined, undefined], [undefined, undefined], [undefined, undefined]]);
    // And opening a paper saved without them puts none on it.
    const reopened = migrate(saved(plainMock));
    expect(reopened.target).toBeUndefined();
    expect(targetsOf(reopened)).toEqual(targetsOf(plainMock));
  });

  it('counts two 16-mark electives as 16 of 16, and a full paper as 120 of 120', () => {
    const blank = createWorksheetFrom({ documentType: 'lqMock', seedSample: false });
    const worksheet = withElectives(blank, [elective(16), elective(16)]);
    const [a, b, c] = sectionsOf(worksheet);
    expect(sectionMarks(worksheet, c.id)).toBe(16);
    const full = elective(44);
    const rest = elective(60);
    const complete: Worksheet = {
      ...worksheet,
      questions: [full, rest, ...worksheet.questions],
      flow: worksheet.flow.flatMap((entry) =>
        entry.id === a.id ? [entry, { type: 'question' as const, id: full.id }] : entry.id === b.id ? [entry, { type: 'question' as const, id: rest.id }] : [entry],
      ),
    };
    expect(worksheetMarks(complete)).toBe(120);
    const summary = summarizePaper(complete);
    expect(summary.marks).toEqual({ actual: 120, target: 120, status: 'met' });
    expect(summary.minutes).toEqual({ actual: 150, target: 150, status: 'met' });
    expect(summary.sections.map(({ marks }) => [marks.actual, marks.target])).toEqual([[44, 44], [60, 60], [16, 16]]);
  });

  it('keeps a new Paper 2 at version 1, so older apps open and edit it, until a second elective', () => {
    // 0.4 and 0.5 total every question of a section, so only a paper with a choice misprints there.
    const blank = createWorksheetFrom({ documentType: 'lqMock', seedSample: false });
    expect(saved(createWorksheetFrom({ documentType: 'paper1' })).schemaVersion).toBe(1);
    expect(saved(createWorksheetFrom({ documentType: 'lqMock' })).schemaVersion).toBe(1);
    expect(saved(withElectives(blank, [elective(16)])).schemaVersion).toBe(1);
    expect(saved(withElectives(blank, [elective(16), elective(16)])).schemaVersion).toBe(2);
  });

  it('keeps a target the teacher changed or cleared, after save and reopen', () => {
    const worksheet = createWorksheetFrom({ documentType: 'lqMock' });
    const [a, b, c] = sectionsOf(worksheet).map((section) => section.id);
    const edited: Worksheet = {
      ...worksheet,
      target: { marks: 100 },
      layout: worksheet.layout.map((element) =>
        element.id === a ? { ...element, targetMarks: 50 } : element.id === b || element.id === c ? { ...element, targetMarks: undefined, answerCount: undefined } : element,
      ) as LayoutElement[],
    };
    const reopened = migrate(saved(edited));
    expect(reopened.target).toEqual({ marks: 100 });
    expect(targetsOf(reopened)).toEqual([[50, undefined], [undefined, undefined], [undefined, undefined]]);
    expect(migrate(saved({ ...worksheet, target: undefined })).target).toBeUndefined();
  });

  it('prints nothing of the targets: the page is the same with and without them', () => {
    for (const documentType of ['paper1', 'lqMock'] as const) {
      const worksheet = createWorksheetFrom({ documentType });
      const without: Worksheet = {
        ...worksheet,
        target: undefined,
        layout: worksheet.layout.map((element) => (element.kind === 'section' ? { ...element, targetMarks: undefined, answerCount: undefined } : element)),
      };
      for (const version of ['student', 'teacher'] as const) {
        const mode = { language: 'bilingual', version } as const;
        expect(renderWorksheet(worksheet, mode)).toEqual(renderWorksheet(without, mode));
      }
    }
  });
});
