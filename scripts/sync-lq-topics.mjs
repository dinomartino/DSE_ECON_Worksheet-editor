#!/usr/bin/env node
/**
 * Copies the Past paper bank's long-question topics into `src/model/lqTopics.ts` (k-0841).
 *
 * The bank's `manifest.json` is the source: its `lq.topics` rows (the ~50 topics of the public
 * by-topic booklets), each with its frozen `id`, `title.en`, `title.zh`, `syllabusOrder` and
 * `syllabus` (the EDB codes, `src/model/topics.ts`). Only those public names and codes are
 * copied; counts, files and hashes are not.
 *
 *   node scripts/sync-lq-topics.mjs [manifest path or URL]           # rewrite the copy
 *   node scripts/sync-lq-topics.mjs --check [manifest path or URL]   # exit 1 when it drifted
 *
 * With no argument it reads the built-in bank's published manifest (`BUILT_IN_SOURCE`).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const OUT = join(HERE, '../src/model/lqTopics.ts');
const DEFAULT_MANIFEST = 'https://raw.githubusercontent.com/dinomartino/dse-econ-question-bank/main/manifest.json';

async function readManifest(where) {
  if (/^https?:\/\//.test(where)) {
    const response = await fetch(where);
    if (!response.ok) throw new Error(`${where}: HTTP ${response.status}`);
    return response.json();
  }
  return JSON.parse(readFileSync(where, 'utf8'));
}

/** The manifest's LQ topics in syllabus order, as the copy holds them. */
export function lqRows(manifest) {
  const topics = manifest?.lq?.topics;
  if (!Array.isArray(topics) || topics.length === 0) throw new Error('manifest has no lq.topics');
  return [...topics]
    .sort((a, b) => (a.syllabusOrder ?? 0) - (b.syllabusOrder ?? 0))
    .map((t) => {
      if (!/^[a-z0-9-]+$/.test(t.id ?? '')) throw new Error(`bad LQ topic id ${JSON.stringify(t.id)}`);
      if (!Array.isArray(t.syllabus) || t.syllabus.length === 0) throw new Error(`${t.id}: no syllabus codes`);
      return { key: t.id, en: t.title.en, zh: t.title.zh, edb: t.syllabus };
    });
}

const q = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

export function render(rows) {
  const lines = rows.map(
    (r) => `  { key: ${q(r.key)}, en: ${q(r.en)}, zh: ${q(r.zh)}, edb: [${r.edb.map(q).join(', ')}] },`,
  );
  return `/**
 * The long-question topics (k-0841): the Past paper bank's LQ topics, the ~50 headings of the
 * public by-topic booklets (\`docs/design/pastpaper-bank.md\` § Long questions). **Generated**
 * by \`scripts/sync-lq-topics.mjs\` from the bank's \`manifest.json\` (\`lq.topics\`); do not edit
 * by hand. Keys are the bank's frozen topic ids (an LQ topic that is also an MCQ topic shares
 * its id); names may change. \`edb\` = the topic's \`syllabus\` codes (\`model/topics.ts\`), in
 * the list's own order (\`syllabusOrder\`).
 */

export interface LqTopicRow {
  key: string;
  en: string;
  zh: string;
  edb: readonly string[];
}

export const LQ_TOPIC_ROWS: readonly LqTopicRow[] = [
${lines.join('\n')}
];
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const where = args.find((a) => !a.startsWith('--')) ?? DEFAULT_MANIFEST;
  const text = render(lqRows(await readManifest(where)));
  if (check) {
    const now = readFileSync(OUT, 'utf8');
    if (now !== text) {
      console.error(`src/model/lqTopics.ts drifted from ${where}: run node scripts/sync-lq-topics.mjs`);
      process.exit(1);
    }
    console.log('src/model/lqTopics.ts matches the bank.');
  } else {
    writeFileSync(OUT, text);
    console.log(`wrote ${OUT}`);
  }
}
