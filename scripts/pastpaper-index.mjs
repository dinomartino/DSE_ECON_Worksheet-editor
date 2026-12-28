#!/usr/bin/env node
/**
 * Adds the search index to a Past paper bank pack (k-0444), for trying and testing the
 * editor against a local export before the real export writes it itself.
 *
 *   node scripts/pastpaper-index.mjs <pack dir> <out dir>
 *
 * Reads `<pack>/manifest.json` and every `topics/<id>.json`, writes `<out>/manifest.json`
 * with a `search` block and copies the topic files unchanged (their fingerprints stand).
 * A list with long questions (`lq`) gets `lq.search` too, from every `lq/<id>.json`.
 * The format is the one in docs/design/pastpaper-bank.md § "The search index" and § "Long
 * questions"; this file is its reference implementation. No bank data is in this repo: run
 * it on a pack outside it (or on the made-up one in src/test/pastpaper-lq/).
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const SOURCE_TAG = /^(CE|AL|DSE)(\d{4}|SP2025|SP|PP)\/P(\d+)\/Q(\d+)$/;

const plain = (runs) => (Array.isArray(runs) ? runs.map((run) => (typeof run?.text === 'string' ? run.text : '')).join('') : '');
const side = (bi, lang) => (bi && typeof bi === 'object' ? plain(bi[lang]) : '');

/** The words of some blocks, in reading order; pictures counted. */
function blockWords(blocks, lang, out) {
  for (const block of Array.isArray(blocks) ? blocks : []) {
    if (!block || typeof block !== 'object') continue;
    if (block.kind === 'paragraph') out.words.push(side(block.text, lang));
    else if (block.kind === 'table') {
      if (block.caption) out.words.push(side(block.caption, lang));
      for (const row of block.rows ?? []) {
        for (const cell of row.cells ?? []) {
          if (cell.covered) continue;
          out.words.push(side(cell.text, lang));
          if (cell.image && lang === 'en') out.pictures += 1;
        }
      }
    } else if (block.kind === 'image' || block.kind === 'diagram') {
      if (lang === 'en') out.pictures += 1;
      if (block.caption) out.words.push(side(block.caption, lang));
    } else if (block.kind === 'figureRow') {
      blockWords([block.figure, block.table], lang, out);
    } else if (block.kind === 'source') {
      if (block.label) out.words.push(side(block.label, lang));
      blockWords(block.blocks, lang, out);
      if (block.footnote) out.words.push(side(block.footnote, lang));
    } else if (block.kind === 'figureGrid') {
      for (const cell of block.cells ?? []) {
        if (cell?.label) out.words.push(side(cell.label, lang));
        blockWords([cell?.figure], lang, out);
      }
    }
  }
}

const tidy = (words) => words.join(' ').replace(/\s+/g, ' ').trim();

/** Which stimulus serves which question: the next `span` (default 2) questions after it, up to the next stimulus. */
function stimuliServing(doc) {
  const layout = new Map((doc.layout ?? []).map((element) => [element.id, element]));
  const served = new Map();
  let open;
  for (const item of doc.flow ?? []) {
    if (item.type === 'layout') {
      const element = layout.get(item.id);
      if (element?.kind === 'stimulus') open = { element, left: Math.max(1, element.span ?? 2) };
      continue;
    }
    if (item.type !== 'question') continue;
    if (open && open.left > 0) {
      served.set(item.id, open.element);
      open.left -= 1;
    }
  }
  return served;
}

const EXCERPT_ID = /^pp-(?:CE|AL|DSE)(?:\d{4}|SP2025|SP|PP)_P\d+_Q\d+((?:_[a-z](?:[ivx]+)?)+)$/;

/**
 * A long-question excerpt's parts, off its id (`pp-DSE2014_P2_Q2_c` → ["c"], `…_Q5_cii` →
 * ["c/ii"], `…_Q2_a_c` → ["a", "c"]), each checked against the question's part root ids;
 * undefined for a whole question (the editor's `pack.ts:excerptParts`).
 */
function excerptParts(question) {
  if (question.type !== 'structured') return undefined;
  const match = EXCERPT_ID.exec(typeof question.id === 'string' ? question.id : '');
  const root = question.lineage?.rootId;
  if (!match || typeof root !== 'string') return undefined;
  const parts = match[1].slice(1).split('_').map((token) => (token.length > 1 ? `${token[0]}/${token.slice(1)}` : token));
  const held = new Set();
  for (const part of question.parts ?? []) {
    if (typeof part.rootId === 'string') held.add(part.rootId);
    for (const sub of part.subParts ?? []) if (typeof sub.rootId === 'string') held.add(sub.rootId);
  }
  return parts.every((part) => held.has(`${root}/${part}`)) ? parts : undefined;
}

/** A long question's total, as the editor counts it (`model/marks.ts:questionMarks`). */
function questionMarks(question) {
  const parts = question.parts ?? [];
  if (parts.length === 0) return question.marks || 0;
  return parts.reduce((sum, part) => {
    const subs = part.subParts ?? [];
    if (subs.some((sub) => sub.marks !== undefined)) return sum + subs.reduce((n, sub) => n + (sub.marks || 0), 0);
    return sum + (part.marks || 0);
  }, 0);
}

export function searchRows(topicId, doc) {
  const serving = stimuliServing(doc);
  const rows = [];
  for (const question of doc.questions ?? []) {
    const source = (question.tags ?? []).find((tag) => typeof tag === 'string' && SOURCE_TAG.test(tag));
    if (!source) continue;
    const row = { topic: topicId, source };
    const parts = excerptParts(question);
    if (parts) row.parts = parts;
    let pictures = 0;
    for (const lang of ['en', 'zh']) {
      const out = { words: [], pictures: 0 };
      const stimulus = serving.get(question.id);
      if (stimulus) blockWords(stimulus.blocks, lang, out);
      blockWords(question.blocks, lang, out);
      // A long question: each part's lead-in and words, then its sub-parts' (no answer, no scheme).
      for (const part of question.type === 'structured' ? question.parts ?? [] : []) {
        blockWords(part.blocksBefore, lang, out);
        blockWords(part.blocks, lang, out);
        for (const sub of part.subParts ?? []) blockWords(sub.blocks, lang, out);
      }
      for (const statement of question.statements ?? []) out.words.push(side(statement, lang));
      for (const option of question.options ?? []) {
        out.words.push(side(option.text, lang));
        blockWords(option.blocks, lang, out);
      }
      row[lang] = tidy(out.words);
      if (lang === 'en') pictures = out.pictures;
    }
    if (question.type === 'structured') row.marks = questionMarks(question);
    if (pictures > 0) row.pictures = pictures;
    rows.push(row);
  }
  return rows;
}

function main() {
  const [packDir, outDir] = process.argv.slice(2);
  if (!packDir || !outDir) {
    console.error('usage: node scripts/pastpaper-index.mjs <pack dir> <out dir>');
    process.exit(2);
  }
  const manifest = JSON.parse(readFileSync(join(packDir, 'manifest.json'), 'utf8'));
  const questions = [];
  for (const topic of manifest.topics) {
    const doc = JSON.parse(readFileSync(join(packDir, topic.file), 'utf8'));
    questions.push(...searchRows(topic.id, doc));
    mkdirSync(dirname(join(outDir, topic.file)), { recursive: true });
    copyFileSync(join(packDir, topic.file), join(outDir, topic.file));
  }
  const out = { ...manifest, search: { version: 1, questions } };
  if (manifest.lq && Array.isArray(manifest.lq.topics)) {
    const lqQuestions = [];
    for (const topic of manifest.lq.topics) {
      const doc = JSON.parse(readFileSync(join(packDir, topic.file), 'utf8'));
      lqQuestions.push(...searchRows(topic.id, doc));
      mkdirSync(dirname(join(outDir, topic.file)), { recursive: true });
      copyFileSync(join(packDir, topic.file), join(outDir, topic.file));
    }
    // Whole questions (`lq.whole`) carry their own rows: only their files come along.
    for (const { file } of manifest.lq.whole?.questions ?? []) {
      mkdirSync(dirname(join(outDir, file)), { recursive: true });
      copyFileSync(join(packDir, file), join(outDir, file));
    }
    out.lq = { ...manifest.lq, search: { version: 1, questions: lqQuestions } };
  }
  const text = JSON.stringify(out);
  writeFileSync(join(outDir, 'manifest.json'), text);
  const bytes = Buffer.byteLength(text);
  console.log(`${questions.length} questions indexed; manifest ${(bytes / 1e6).toFixed(2)} MB`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
