import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { paperReview } from '@/components/import/importBatch';
import { answerPieces } from '@/diagramAnswer/words';
import { triageQuestion } from '@/diagramMake/triage';
import { isPdfReadError, readAnswerSheet, readPdf, splitAnswers } from '@/import';
import { materialise } from '@/import/fixtures/score';
import { createImageBlock, createWorksheet } from '@/model/factories';
import { plain } from '@/model/text';
import type { ContentBlock, ImageBlock, PictureLine, Question, Worksheet } from '@/model/types';

/**
 * Hand-run, local-only (k-0764 step 3): the live test set for ✦ Make diagrams, from real school
 * mock Paper 2s and their answer files, through the app's own import: each question file read and
 * solved with its answer file (`paperReview`, as the import dialog does), so every part carries
 * the answer or marking scheme a teacher's import gives it. Node reads no pixels, so each
 * question-paper figure is put back from the k-0670 crops (its printed words and lines, its page
 * when kept), by question and part. The answer files' own diagrams are NOT put in: they are the
 * truth a model answer diagram is judged against (`truth`).
 *
 * Real papers never enter the repo: inputs and outputs are named by env vars, and without them
 * every test skips.
 *
 *   MOCK_CORPUS=/root/mock-corpus/raw MAKE_SET_OUT=/root/mock-corpus/make/k0764 \
 *     RECREATE_DIR=/root/mock-corpus/recreate nice -n 10 npx vitest run scripts/make-diagrams-set.test.ts
 *
 * Writes `<out>/papers/<key>.json` (a worksheet per paper), `<out>/truth.json` (answer-file
 * crops by paper, question and part) and `<out>/summary.txt` (each question's words, answers,
 * figures and the free reading's jobs and skips: no AI, nothing spent).
 */

const root = process.env.MOCK_CORPUS ?? '';
const out = process.env.MAKE_SET_OUT ?? '';
const crops = process.env.RECREATE_DIR ?? '';

/** The paired mock Paper 2s (question file, answer file), by file name. */
const PAIRS: Array<{ key: string; question: string[]; answer: string }> = [
  { key: 'GHS-2021', question: ['Economics_S6_Mock Exam_paper2_2020-21.pdf'], answer: 'Economics_S6_Mock_Econ_paper2_2020-21_answers.pdf' },
  { key: 'HYS-2021', question: ['20-21 F6 Mock paper 2 Q (1).pdf'], answer: '20-21 F6 Mock paper 2 Ans Ss (1).pdf' },
  { key: 'HYS-MTA', question: ['F.6_Economics_MTA_Sample Paper   2 (Section A).pdf', 'F.6_Economics_MTA_Sample Paper   2 (Section B).pdf'], answer: 'F.6_Economics_MTA_Sample Paper  _ Paper 2 Marking Scheme.pdf' },
  { key: 'HoFung-2122', question: ['2122 Econ mock exam Paper 2.pdf'], answer: '2122 Econ mock exam Paper 2 ans.pdf' },
  { key: 'LSCC-2425', question: ['LSCC_S6 Mock Exam (Paper 2)_2024-2025.pdf'], answer: 'LSCC_S6 Mock Exam (Paper 2)_2024-2025_Answer.pdf' },
  { key: 'SFCC-2122', question: ['SFCC嘉諾撒聖方濟各_Econ mock_paper2_2122.pdf'], answer: 'SFCC嘉諾撒聖方濟各_Econ mock_paper2_Answer_2122(1).pdf' },
  { key: 'STC-2021', question: ['2021_S6_Econ_Mock_Exam_Paper 2_Question_AYY.pdf'], answer: '2021_S6_Econ_Mock_Exam_Paper 2_answers_AYY.pdf' },
  { key: 'DGS-1920', question: ['S6 mock paper 2 QA book Sections A and B 2019-20.pdf'], answer: 'S6 mock paper 2 suggested answers.pdf' },
];

interface Crop {
  id: string;
  file: string;
  place: { questionNo?: number; part?: string };
  where: 'stem' | 'part' | 'option';
  words: string[];
  lines?: PictureLine[];
  widthPx: number;
}

function walk(dir: string, into: Map<string, string> = new Map()): Map<string, string> {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, into);
    else into.set(name, full);
  }
  return into;
}

const bufOf = (file: string) => {
  const b = readFileSync(file);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

/** A PNG's size from its header. */
function pngSize(file: string): { w: number; h: number } {
  const b = readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

const textOf = (blocks: readonly ContentBlock[] | undefined) =>
  (blocks ?? [])
    .flatMap((b) => (b.kind === 'paragraph' ? [plain(b.text.en)] : b.kind === 'image' ? [`[picture ${b.id}${b.pagePicture ? ' +page' : ''}]`] : [`[${b.kind}]`]))
    .join(' ')
    .trim();

/** "(a)(ii)" → part 0, sub-part 1. */
function partIndex(label: string | undefined): { part?: number; sub?: number } {
  if (!label) return {};
  const m = label.match(/^\(([a-z])\)(?:\(([ivx]+)\))?/);
  if (!m) return {};
  const roman = ['i', 'ii', 'iii', 'iv', 'v', 'vi'];
  return { part: m[1].charCodeAt(0) - 97, ...(m[2] ? { sub: roman.indexOf(m[2]) } : {}) };
}

async function read(file: string) {
  const pdf = await readPdf(bufOf(file));
  if (isPdfReadError(pdf)) throw new Error(`${file}: ${pdf.kind}`);
  return pdf;
}

describe.skipIf(!root || !out || !crops || !existsSync(root))('make diagrams live set (k-0764)', () => {
  it('imports each paper with its answers and puts its figures back', async () => {
    const files = walk(root);
    const rows = JSON.parse(readFileSync(path.join(crops, 'k0670b-all', 'figures.json'), 'utf8')) as Crop[];
    const pageDirs = ['k0670c', 'k0670e'].map((d) => path.join(crops, d, 'page'));
    mkdirSync(path.join(out, 'papers'), { recursive: true });
    const summary: string[] = [];
    const truth: Record<string, Array<{ id: string; questionNo?: number; part?: string; png: string }>> = {};
    for (const pair of PAIRS) {
      const questions: Question[] = [];
      for (const name of pair.question) {
        const file = files.get(name);
        expect(file, name).toBeTruthy();
        const answerFile = files.get(pair.answer)!;
        const q = await read(file!);
        const sheet = readAnswerSheet(await read(answerFile));
        const review = paperReview(splitAnswers(q).questions, { pins: [], language: 'en', dropped: [], undo: [] }, sheet);
        questions.push(...materialise(review.batch));
      }
      const own = rows.filter((r) => pair.question.includes(path.basename(r.file)) && r.where !== 'option');
      const answerCrops = rows.filter((r) => path.basename(r.file) === pair.answer);
      truth[pair.key] = answerCrops.map((r) => ({ id: r.id, questionNo: r.place.questionNo, part: r.place.part, png: path.join(crops, 'all', 'png', `${r.id}.png`) }));
      // Each figure back in its question: the stem's after the stem's words, a part's after the part's.
      for (const crop of own) {
        const q = questions[(crop.place.questionNo ?? 0) - 1];
        const png = path.join(crops, 'all', 'png', `${crop.id}.png`);
        if (!q || q.type !== 'structured' || !existsSync(png) || statSync(png).size < 33) continue;
        const size = pngSize(png);
        const height = Math.round((crop.widthPx * size.h) / size.w);
        const page = pageDirs.map((d) => path.join(d, `${crop.id}.jpg`)).find((p) => existsSync(p));
        const block: ImageBlock = {
          ...createImageBlock(`data:image/png;base64,${readFileSync(png).toString('base64')}`, crop.widthPx, height),
          naturalWidthPx: size.w,
          naturalHeightPx: size.h,
          pictureWords: crop.words,
          ...(crop.lines?.length ? { pictureLines: crop.lines } : {}),
          ...(page ? { pagePicture: path.basename(page, '.jpg') } : {}),
        };
        const at = partIndex(crop.place.part);
        if (crop.where === 'stem' || at.part === undefined) q.blocks = [...q.blocks, block];
        else {
          const part = q.parts[at.part];
          if (!part) continue;
          if (at.sub !== undefined && part.subParts?.[at.sub]) part.subParts[at.sub].blocks = [...part.subParts[at.sub].blocks, block];
          else part.blocks = [...part.blocks, block];
        }
      }
      const ws: Worksheet = { ...createWorksheet(), title: { en: [{ text: `${pair.key} Paper 2` }], zh: [] }, questions };
      writeFileSync(path.join(out, 'papers', `${pair.key}.json`), JSON.stringify(ws));
      summary.push(`\n######## ${pair.key} — ${questions.length} questions, ${own.length} figures, ${answerCrops.length} answer-file diagrams`);
      questions.forEach((q, i) => {
        const t = triageQuestion(ws, q.id, ['en']);
        summary.push(`\n=== ${pair.key} Q${i + 1} [${q.type}] ${textOf(q.blocks).slice(0, 400)}`);
        if (q.type === 'structured') {
          q.parts.forEach((p, j) => {
            const label = String.fromCharCode(97 + j);
            summary.push(`  (${label}) ${textOf([...(p.blocksBefore ?? []), ...p.blocks]).slice(0, 300)}`);
            const ans = answerPieces(p.answer, p.scheme, 'en').map((x) => x.text).join(' | ');
            if (ans) summary.push(`      ANS: ${ans.slice(0, 300)}`);
            (p.subParts ?? []).forEach((s, k) => {
              summary.push(`    (${['i', 'ii', 'iii', 'iv', 'v'][k]}) ${textOf(s.blocks).slice(0, 200)}`);
              const sa = answerPieces(s.answer, s.scheme, 'en').map((x) => x.text).join(' | ');
              if (sa) summary.push(`        ANS: ${sa.slice(0, 200)}`);
            });
          });
        }
        const truthHere = truth[pair.key].filter((x) => x.questionNo === i + 1);
        if (truthHere.length) summary.push(`  TRUTH (answer-file diagrams): ${truthHere.map((x) => `${x.id} ${x.part ?? 'stem'}`).join(', ')}`);
        summary.push(`  JOBS: ${t?.jobs.map((j) => `${j.kind}${j.part ? ` (${j.part})` : ''}`).join(', ') || '—'}${t?.skips.length ? `  SKIPS: ${t.skips.map((s) => `${s.reason} (${s.part})`).join(', ')}` : ''}`);
      });
    }
    writeFileSync(path.join(out, 'truth.json'), JSON.stringify(truth, null, 1));
    writeFileSync(path.join(out, 'summary.txt'), summary.join('\n'));
  }, 600_000);
});
