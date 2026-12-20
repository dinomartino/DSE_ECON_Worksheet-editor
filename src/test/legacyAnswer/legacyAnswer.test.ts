import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import legacyDoc from './legacy-answer-diagram.json';
import goldens from './goldens.json';
import { migrate, serializeWorksheet } from '@/model/migrations';
import { ANSWER_KEY_PRESET_IDS } from '@/model/answerKeyLayout';
import { renderWorksheet } from '@/render/worksheet';
import { renderAnswerKey } from '@/render/answerKey';
import { exportAnswerKeyDocxBuffer, exportDocxBuffer } from '@/export/docx';
import type { Worksheet } from '@/model/types';

/**
 * Answers before blocks print exactly as they did (u-0c5q), but for one change the user asked
 * for since: their diagrams in the answer colour (u-bs1l, `withoutAnswerInk`). The `.docx`
 * XML is still byte for byte: the colour lives in the diagram's picture, which only a
 * browser draws (`diagram.test` pins the ink). `legacy-answer-diagram.json` is an
 * old-shape paper (answer text + one `answerDiagram` on an essay, a leaf part, two sub-parts and
 * a part's aggregate row); `goldens.json` is what the build before answer blocks (develop
 * e01f01c2) printed for it, written by `scripts/emit-legacy-answer-goldens.test.ts`. Never
 * regenerate either from a later build: they are the evidence.
 */

const golden = goldens as Record<string, unknown>;
const xml = async (buffer: ArrayBuffer | Buffer | Uint8Array) =>
  (await JSZip.loadAsync(buffer)).file('word/document.xml')!.async('string');
/** JSON round trip: the goldens were stored as JSON, so `undefined` keys are gone there too. */
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

/** Every diagram node in a JSON tree, nested ones included. */
function diagramsIn(tree: unknown, found: Array<Record<string, unknown>> = []): Array<Record<string, unknown>> {
  if (Array.isArray(tree)) tree.forEach((child) => diagramsIn(child, found));
  else if (tree && typeof tree === 'object') {
    const node = tree as Record<string, unknown>;
    if (node.kind === 'diagram') found.push(node);
    Object.values(node).forEach((child) => diagramsIn(child, found));
  }
  return found;
}

/**
 * The one change since the goldens (u-bs1l, the user's yes to answer diagrams in the answer
 * colour): a model answer's diagram is marked `inAnswer`, so it inks in the answer colour as
 * the answer's words and tables do. Every diagram in this paper is a model answer's, so it is
 * on all `count` of them where answers print in the answer colour (the teacher page, the
 * marker keys) and on none where they do not (the student page, the students' handout). The
 * flag taken off again, what is left must be the golden, node for node: nothing else moved.
 */
function withoutAnswerInk(tree: unknown, inAnswer: boolean, count: number): unknown {
  const diagrams = diagramsIn(tree);
  expect(diagrams).toHaveLength(count);
  for (const diagram of diagrams) {
    expect(diagram.inAnswer).toBe(inAnswer ? true : undefined);
    delete diagram.inAnswer;
  }
  return tree;
}

/**
 * The second change since the goldens (u-a25c, the user's ask for blank lines in the key by
 * default): the key gains blank lines between its answers, and nothing else. `on` is the key
 * as it prints now, `off` the same key with `blankLines: false`; every node of `on` that is
 * not `off`'s next must be a plain 12pt blank line, and taken out, `on` is `off` node for
 * node. `off` is then held to the goldens, so the rest of the key is still the evidence.
 */
function withoutBlankLines(on: unknown[], off: unknown[], expected: boolean): unknown[] {
  const kept: unknown[] = [];
  let added = 0;
  for (const node of on) {
    if (kept.length < off.length && JSON.stringify(node) === JSON.stringify(off[kept.length])) {
      kept.push(node);
      continue;
    }
    const { keepNext, ...rest } = node as Record<string, unknown>;
    expect(rest).toEqual({ kind: 'spacer', heightPt: 12 });
    expect(keepNext === undefined || keepNext === true).toBe(true);
    added += 1;
  }
  // The Detailed table prints its long questions as table rows: no blank line among them.
  expect(added > 0).toBe(expected);
  return kept;
}

/** The paper's model answer diagrams: an essay's, a leaf part's, two sub-parts' and an aggregate row's. */
const MODEL_DIAGRAMS = 5;

describe('an old-shape answer (text + model diagram) prints as it did before answer blocks', () => {
  const worksheet = migrate(structuredClone(legacyDoc));

  it('opens unchanged and saves byte for byte, at its old version', () => {
    // 2: an essay's own answer is v2 (§ ANSWER_LAYER_VERSION); model diagrams add nothing.
    expect(legacyDoc.schemaVersion).toBe(2);
    expect(JSON.stringify(serializeWorksheet(worksheet))).toBe(JSON.stringify(legacyDoc));
  });

  for (const language of ['en', 'zh', 'bilingual'] as const) {
    for (const version of ['student', 'teacher'] as const) {
      it(`page and .docx, ${language} ${version}`, async () => {
        const items = plain(renderWorksheet(worksheet, { language, version }).items);
        const teacher = version === 'teacher';
        expect(withoutAnswerInk(items, teacher, teacher ? MODEL_DIAGRAMS : 0)).toEqual(golden[`page:${language}:${version}`]);
        expect(await xml(await exportDocxBuffer(worksheet, { language, version }, new Map()))).toBe(golden[`docx:${language}:${version}`]);
      });
    }
    for (const preset of ANSWER_KEY_PRESET_IDS) {
      it(`answer key ${preset}, ${language}`, async () => {
        const keyed = { ...worksheet, answerKeyLayout: { preset, blankLines: false } } as Worksheet;
        const key = plain(renderAnswerKey(keyed, language));
        expect(withoutAnswerInk(key, preset !== 'suggested', MODEL_DIAGRAMS)).toEqual(golden[`key:${preset}:${language}`]);
        expect(await xml(await exportAnswerKeyDocxBuffer(keyed, language, [], new Map()))).toBe(golden[`keydocx:${preset}:${language}`]);
        // As it prints by default (u-a25c): the same key, with blank lines between its answers.
        const spaced = plain(renderAnswerKey({ ...worksheet, answerKeyLayout: { preset } } as Worksheet, language));
        expect(withoutBlankLines(spaced, plain(renderAnswerKey(keyed, language)), preset !== 'detailed')).toEqual(plain(renderAnswerKey(keyed, language)));
      });
    }
  }
});
