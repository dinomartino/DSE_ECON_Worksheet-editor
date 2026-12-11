/**
 * Hand-run, local-only harness (k-0655): run the PDF importer over a folder of real school
 * papers and record, per file, what it made. Real papers never enter the repo: the folder is
 * named by an env var, outputs go outside the repo, and without the variable every test skips.
 *
 *   MOCK_CORPUS=/root/mock-corpus/raw MOCK_CORPUS_OUT=/root/mock-corpus/out/after \
 *     nice -n 10 npx vitest run scripts/mock-corpus.test.ts
 *
 * Scans: `MOCK_CORPUS_OCR=<dir>` names a folder of per-file OCR results (`<dir>/<any>/path.txt` holding
 * the PDF's path relative to the corpus, `p01.json`… the shell's `OcrResult`s with `dpi`, and a
 * `done` marker), as the k-0480 port of the desktop OCR writes them. A PDF with no text layer
 * and such a folder is read through `readOcrPages`, as the desktop app reads a scan.
 *
 * Optional: `MOCK_CORPUS_FILTER` (a regex over the relative path), `MOCK_CORPUS_DUMP=1` (also
 * write each file's lines with their roles, `<id>.lines.txt`, for reading by hand), and
 * `MOCK_CORPUS_BASELINE=<dir>` (a previous run's out folder: the summary compares with it and
 * the run fails if a file that read well before now reads worse).
 *
 * Files holding Paper 1 and Paper 2 (u-wcy1): each file records the papers `splitBundle` cuts it
 * into, and `MOCK_CORPUS_BUNDLES=<file>` (relative paths, one a line, kept with the corpus)
 * names the files that must split; the run fails under `MOCK_CORPUS_STRICT=1` when the two differ.
 *
 * Writes `<out>/files/<id>.json` per file and `<out>/summary.json`. Score with
 * `python3 -I scripts/mock-corpus-score.py <out> [<baseline-out>]` (the expected counts are
 * the teacher's papers' own numbering, read independently of the importer).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyseLines, buildImport, classifyImport, isPdfReadError, readAnswerSheet, readPdf, splitAnswers, splitBundle } from '@/import';
import { materialise } from '@/import/fixtures/score';
import { readOcrPages, scaleAt } from '@/import/ocrLayout';
import type { ReadPaste } from '@/import';
import type { OcrResult } from '@/platform/ocr';

const root = process.env.MOCK_CORPUS ?? '';
const out = process.env.MOCK_CORPUS_OUT ?? '/tmp/mock-corpus-out';
const filter = process.env.MOCK_CORPUS_FILTER ? new RegExp(process.env.MOCK_CORPUS_FILTER, 'i') : null;
const dump = process.env.MOCK_CORPUS_DUMP === '1';
const baseline = process.env.MOCK_CORPUS_BASELINE ?? '';
const ocrRoot = process.env.MOCK_CORPUS_OCR ?? '';
const bundlesTruth = process.env.MOCK_CORPUS_BUNDLES ?? '';

/** Relative PDF path → its finished OCR folder. */
function ocrFolders(): Map<string, string> {
  const found = new Map<string, string>();
  if (!ocrRoot || !existsSync(ocrRoot)) return found;
  for (const name of readdirSync(ocrRoot)) {
    const dir = path.join(ocrRoot, name);
    if (!statSync(dir).isDirectory() || !existsSync(path.join(dir, 'done')) || !existsSync(path.join(dir, 'path.txt'))) continue;
    found.set(readFileSync(path.join(dir, 'path.txt'), 'utf8').trim(), dir);
  }
  return found;
}

function readOcrFolder(dir: string): ReadPaste & { pages: number } {
  const results = readdirSync(dir)
    .filter((f) => /^p\d+\.json$/.test(f))
    .sort()
    .map((f) => JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as OcrResult & { dpi?: number });
  const read = readOcrPages(results, results.map((r) => scaleAt(r.dpi ?? 200)));
  return { ...read, pages: results.length };
}

function walkPdfs(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) found.push(...walkPdfs(full));
    else if (/\.pdf$/i.test(name) && !name.startsWith('~$')) found.push(full);
  }
  return found;
}

/** A stable short id from the relative path (the catalogue's order is the sorted path). */
const idOf = (rel: string) => {
  let h = 2166136261;
  for (const ch of rel) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return `m${h.toString(36)}`;
};

export interface FileMetrics {
  id: string;
  rel: string;
  status: 'ok' | 'error';
  error?: string;
  pages?: number;
  kind?: string;
  lines?: number;
  questions?: Array<{
    n?: number;
    label?: string;
    kind: 'mc' | 'written';
    options: number;
    emptyOptions: number;
    statements: number;
    parts: number;
    marks?: number;
    answer?: number;
    side: string;
    stemChars: number;
    /** k-0661: each table block in the question, where it sits, its size and its first row's text. */
    tables?: TableMetric[];
    /** The stem's blocks in order: `p` paragraph, `t` table, `i` picture, `s` source. */
    stemShape?: string;
    /** Each option's text (first 60 characters), to see options read as cells or cells as options. */
    optionTexts?: string[];
  }>;
  built?: { mcq: number; structured: number; other: number; error?: string };
  flags?: Record<string, number>;
  roles?: Record<string, number>;
  sheet?: { kind: string; entries: number; keys: number; schemes: number; unknown: number };
  classify?: { role: string; confidence: number };
  /** Where answers printed after the paper were cut off (a line index). */
  splitAt?: number;
  stimulusTables?: TableMetric[];
  /** Read from saved OCR results (a scan). */
  ocr?: boolean;
  /** The two papers of a file holding Paper 1 and Paper 2, as the import offers them (u-wcy1). */
  bundle?: Array<{ paper: number; questions: number; mc: number; pages: number; answerLines: number }>;
  ms: number;
}

export interface TableMetric {
  where: string;
  rows: number;
  cols: number;
  /** Cells with text. */
  filled: number;
  head: string;
}

type Block = { kind: string; rows?: Array<Array<Array<{ text: string }>>>; blocks?: Block[] };
const runsText = (runs: Array<{ text: string }>) => runs.map((r) => r.text).join('').replace(/\s+/g, ' ').trim();

/** Every table block under `blocks`, recursively (a source's blocks too). */
function tablesIn(blocks: readonly Block[] | undefined, where: string, found: TableMetric[]) {
  for (const b of blocks ?? []) {
    if (b.kind === 'table' && b.rows) {
      found.push({
        where,
        rows: b.rows.length,
        cols: Math.max(0, ...b.rows.map((r) => r.length)),
        filled: b.rows.reduce((n, r) => n + r.filter((c) => runsText(c)).length, 0),
        head: (b.rows[0] ?? []).map(runsText).join(' | ').slice(0, 60),
      });
    }
    if (b.blocks) tablesIn(b.blocks, where, found);
  }
}

function questionTables(q: ReturnType<typeof analyseLines>['outline']['questions'][number]): TableMetric[] {
  const found: TableMetric[] = [];
  tablesIn(q.stem as Block[], 'stem', found);
  q.statements.forEach((s, k) => tablesIn(s.blocks as Block[] | undefined, `statement${k + 1}`, found));
  q.options.forEach((o, k) => tablesIn(o.blocks as Block[] | undefined, `option${k + 1}`, found));
  q.parts.forEach((p, k) => {
    tablesIn(p.before as Block[], `part${k + 1}.before`, found);
    tablesIn(p.blocks as Block[], `part${k + 1}`, found);
    p.subParts.forEach((sp, j) => tablesIn(sp.blocks as Block[], `part${k + 1}.${j + 1}`, found));
  });
  return found;
}

async function measure(file: string, ocr: Map<string, string>): Promise<FileMetrics> {
  const rel = path.relative(root, file);
  const id = idOf(rel);
  const t0 = Date.now();
  const bytes = readFileSync(file);
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const pdf = await readPdf(buf);
  if (isPdfReadError(pdf)) return { id, rel, status: 'error', error: pdf.kind, ms: Date.now() - t0 };
  let read: ReadPaste & { pages?: number } = pdf;
  const ocrDir = ocr.get(rel);
  if (analyseLines(read).kind === 'scan' && ocrDir) read = readOcrFolder(ocrDir);
  // As the import dialog does (`examineFile`, `paperReview`): answers printed after the paper are cut off first.
  const split = splitAnswers(read);
  const analysis = analyseLines(split.questions);
  const count = <T extends string>(xs: T[]) => xs.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {});
  const questions = analysis.outline.questions.map((q) => ({
    ...(q.number !== undefined ? { n: q.number } : {}),
    ...(q.label ? { label: q.label } : {}),
    kind: q.kind,
    options: q.options.length,
    emptyOptions: q.options.filter((o) => !o.runs.some((r) => r.text.trim())).length,
    statements: q.statements.length,
    parts: q.parts.length,
    ...(q.marks !== undefined ? { marks: q.marks } : {}),
    ...(q.answer ? { answer: q.answer.index } : {}),
    side: q.side,
    stemChars: q.stem.reduce((s, b) => s + ('runs' in b ? (b.runs as Array<{ text: string }>).reduce((t, r) => t + r.text.length, 0) : 0), 0),
    ...(() => {
      const tables = questionTables(q);
      return tables.length ? { tables } : {};
    })(),
    stemShape: q.stem.map((b) => (b.kind === 'table' ? `t${b.rows.length}x${Math.max(0, ...b.rows.map((r) => r.length))}` : b.kind[0])).join(' '),
    optionTexts: q.options.map((o) => o.runs.map((r) => r.text).join('').trim().slice(0, 120)),
  }));
  // Shared stems (a table before "Questions 8 and 9") hold tables too.
  const stimulusTables = analysis.outline.stimuli.flatMap((s) => {
    const found: TableMetric[] = [];
    tablesIn(s.blocks as Block[], `stimulus>${s.before}`, found);
    return found;
  });
  let built: FileMetrics['built'];
  try {
    const qs = materialise(buildImport(analysis));
    built = { mcq: qs.filter((q) => q.type === 'mcq').length, structured: qs.filter((q) => q.type === 'structured').length, other: qs.filter((q) => q.type !== 'mcq' && q.type !== 'structured').length };
  } catch (error) {
    built = { mcq: 0, structured: 0, other: 0, error: String((error as Error)?.message ?? error).slice(0, 200) };
  }
  const cls = classifyImport(read, path.basename(file));
  // As `examineFile` does: a file holding both papers comes in as two, unless it is answers.
  const bundle = cls.role === 'answers' ? undefined : splitBundle(read);
  // An answer file is read whole (`answerSource`); a paper's own answers are what `splitAnswers` cut off.
  const sheet = readAnswerSheet(cls.role === 'answers' ? read : (split.answers ?? read));
  if (dump) {
    const text = split.questions.lines.map((l, k) => `${String(k).padStart(4)} ${String(analysis.roles[k]?.role ?? '').padEnd(10)} ${l.label ? `[${l.label}] ` : ''}${l.cells ? `{${l.cells.length} cells} ` : ''}${l.image ? '{image} ' : ''}${l.raw}`).join('\n');
    writeFileSync(path.join(out, 'files', `${id}.lines.txt`), `${rel}\n${text}\n`);
  }
  return {
    id,
    rel,
    status: 'ok',
    pages: read.pages,
    ...(read.source === 'ocr' ? { ocr: true } : {}),
    kind: analysis.kind,
    lines: read.lines.length,
    ...(split.answers ? { splitAt: split.answers.offset } : {}),
    questions,
    ...(stimulusTables.length ? { stimulusTables } : {}),
    built,
    flags: count(analysis.flags.map((f) => f.kind)),
    roles: count(analysis.roles.map((r) => String(r.role))),
    sheet: {
      kind: sheet.kind,
      entries: sheet.entries.length,
      keys: sheet.entries.filter((e) => e.letter !== undefined).length,
      schemes: sheet.entries.filter((e) => e.letter === undefined && (e.points?.length ?? 0) > 0).length,
      unknown: sheet.unknown.length,
    },
    classify: { role: cls.role, confidence: cls.confidence },
    ...(bundle
      ? {
          bundle: bundle.map((p) => {
            const qs = analyseLines(p.questions).outline.questions;
            return { paper: p.paper, questions: qs.length, mc: qs.filter((q) => q.kind === 'mc').length, pages: p.pages, answerLines: p.answers?.lines.length ?? 0 };
          }),
        }
      : {}),
    ms: Date.now() - t0,
  };
}

describe.skipIf(!root || !existsSync(root))('mock corpus (local only)', () => {
  it('reads every PDF and records what the importer made', async () => {
    mkdirSync(path.join(out, 'files'), { recursive: true });
    const files = walkPdfs(root).filter((f) => !filter || filter.test(path.relative(root, f)));
    const rows: FileMetrics[] = [];
    const ocr = ocrFolders();
    for (const file of files) {
      let row: FileMetrics;
      try {
        row = await measure(file, ocr);
      } catch (error) {
        const rel = path.relative(root, file);
        row = { id: idOf(rel), rel, status: 'error', error: String((error as Error)?.message ?? error).slice(0, 200), ms: 0 };
      }
      writeFileSync(path.join(out, 'files', `${row.id}.json`), JSON.stringify(row));
      rows.push(row);
    }
    const sum = {
      files: rows.length,
      errors: rows.filter((r) => r.status === 'error').length,
      scans: rows.filter((r) => r.kind === 'scan').length,
      questions: rows.reduce((s, r) => s + (r.questions?.length ?? 0), 0),
      mc4: rows.reduce((s, r) => s + (r.questions?.filter((q) => q.kind === 'mc' && q.options === 4 && q.emptyOptions === 0).length ?? 0), 0),
      bundles: rows.filter((r) => r.bundle).map((r) => r.rel),
    };
    writeFileSync(path.join(out, 'summary.json'), JSON.stringify({ ...sum, at: new Date().toISOString() }, null, 1));
    console.log(`mock corpus: ${JSON.stringify(sum)}`);
    if (bundlesTruth && existsSync(bundlesTruth)) {
      // Every file that holds both papers splits, and nothing else does.
      const truth = readFileSync(bundlesTruth, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
      const ran = new Set(rows.map((r) => r.rel));
      const missed = truth.filter((rel) => ran.has(rel) && !sum.bundles.includes(rel));
      const extra = sum.bundles.filter((rel) => !truth.includes(rel));
      console.log(missed.length || extra.length ? `bundles: missed ${JSON.stringify(missed)}, extra ${JSON.stringify(extra)}` : `bundles: all ${sum.bundles.length} as expected`);
      if (process.env.MOCK_CORPUS_STRICT === '1') expect({ missed, extra }).toEqual({ missed: [], extra: [] });
    }
    if (baseline && existsSync(path.join(baseline, 'files'))) {
      // A file that read well before must not read worse: fewer complete MCs, or fewer questions.
      const worse: string[] = [];
      for (const r of rows) {
        const before = path.join(baseline, 'files', `${r.id}.json`);
        if (!existsSync(before)) continue;
        const b = JSON.parse(readFileSync(before, 'utf8')) as FileMetrics;
        const mc4 = (m: FileMetrics) => m.questions?.filter((q) => q.kind === 'mc' && q.options === 4 && q.emptyOptions === 0).length ?? 0;
        if (mc4(r) < mc4(b)) worse.push(`${r.rel}: complete MCs ${mc4(b)} → ${mc4(r)}`);
      }
      console.log(worse.length ? `worse than baseline:\n${worse.join('\n')}` : 'no file worse than baseline');
      if (process.env.MOCK_CORPUS_STRICT === '1') expect(worse).toEqual([]);
    }
  }, 6 * 60 * 60 * 1000);
});
