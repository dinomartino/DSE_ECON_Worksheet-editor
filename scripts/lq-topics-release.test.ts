/**
 * Not a unit test (k-0841): two halves, each run deliberately.
 *
 * 1. In this build: writes `src/test/corpus/lq-topics.json`, a paper this build saved with a
 *    long question tagged in the LQ topics (`@lq:tax` beside its EDB code on a part, an older
 *    `@mcq:` tag on another, a part with EDB codes only) and an MC question.
 *      EMIT_LQ_TOPICS=1 npx vitest run scripts/lq-topics-release.test.ts
 * 2. Inside a release tag's own checkout (v0.10.1, v0.11.2), so the bytes really are that
 *    build's: opens that file with the release's own `migrate`, edits it the way any save
 *    does, saves it with its own `serializeWorksheet`, reopens it, and records each question's
 *    tags and part tags in `src/test/corpus/lq-topics-release-reads.json` (merged by tag).
 *      git worktree add --detach /tmp/rel v0.11.2 && ln -s <repo>/node_modules /tmp/rel/
 *      cp scripts/lq-topics-release.test.ts /tmp/rel/scripts/
 *      cp src/test/corpus/lq-topics.json src/test/corpus/lq-topics-release-reads.json /tmp/rel/src/test/corpus/
 *      (cd /tmp/rel && RELEASE_LQ_TOPICS=1 npx vitest run scripts/lq-topics-release.test.ts)
 *      cp /tmp/rel/src/test/corpus/lq-topics-release-reads.json src/test/corpus/
 *
 * `src/model/backwardCompat.test.ts` (LQ topics) reads the record. Self-contained: it imports only what
 * every one of those releases has.
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { createMcqQuestion, createPart, createStructuredQuestion, createSubPart, createWorksheet } from '@/model/factories';
import { isNewerThanBuild, migrate, serializeWorksheet } from '@/model/migrations';

const INPUT = 'src/test/corpus/lq-topics.json';
const RECORD = 'src/test/corpus/lq-topics-release-reads.json';
const RELEASES = ['v0.10.1', 'v0.11.2'];

it('emits the paper saved with LQ topics', () => {
  if (process.env.EMIT_LQ_TOPICS !== '1') return;
  const ws = createWorksheet();
  const lq = createStructuredQuestion();
  const sub = createSubPart();
  const parts = [
    { ...createPart(), tags: ['I.fiscal', '@lq:tax'] },
    { ...createPart(), tags: ['C.intervention'] },
    { ...createPart(), tags: ['A.scarcity'], subParts: [{ ...sub, tags: ['A.scarcity', '@mcq:opportunity-cost'] }, createSubPart()] },
  ];
  const long = { ...lq, id: 'lq-topics-q1', tags: ['DSE2090/P2/Q4', 'mock'], parts };
  const mc = { ...createMcqQuestion(), id: 'lq-topics-q2', tags: ['C.ped'] };
  const questions = [long, mc];
  const doc = { ...ws, id: 'lq-topics-paper', name: 'LQ topics', questions, flow: [...ws.flow, ...questions.map((q) => ({ type: 'question', id: q.id }))] };
  writeFileSync(INPUT, `${JSON.stringify(serializeWorksheet(doc as never), null, 1)}\n`);
});

type Tagged = { tags?: unknown; parts?: Array<{ tags?: unknown; subParts?: Array<{ tags?: unknown }> }> };
const tagsOf = (q: Tagged) => ({
  tags: q.tags ?? null,
  parts: (q.parts ?? []).map((p) => ({ tags: p.tags ?? null, subParts: (p.subParts ?? []).map((s) => s.tags ?? null) })),
});

it('records what a release does with it', () => {
  if (process.env.RELEASE_LQ_TOPICS !== '1') return;
  const tag = execSync('git describe --tags --exact-match HEAD', { encoding: 'utf8' }).trim();
  const dirty = execSync('git status --porcelain --untracked-files=no', { encoding: 'utf8' }).trim();
  if (!RELEASES.includes(tag) || dirty) throw new Error(`Refusing: run at a clean checkout of ${RELEASES.join(', ')} (HEAD is ${tag || 'untagged'}).`);
  const raw = JSON.parse(readFileSync(INPUT, 'utf8'));
  const opened = migrate(raw);
  const edited = { ...opened, name: `${opened.name ?? ''} (edited)` };
  const saved = serializeWorksheet(edited) as unknown as { questions: Tagged[]; schemaVersion: number };
  const reopened = migrate(JSON.parse(JSON.stringify(saved)));
  const entry = {
    tag,
    opens: true,
    readOnly: isNewerThanBuild(opened),
    questions: opened.questions.length,
    opened: (opened.questions as unknown as Tagged[]).map(tagsOf),
    afterSave: saved.questions.map(tagsOf),
    afterReopen: (reopened.questions as unknown as Tagged[]).map(tagsOf),
    schemaVersion: saved.schemaVersion,
  };
  const record = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, 'utf8')) : { note: '', releases: [] };
  record.note = 'Written by scripts/lq-topics-release.test.ts inside each release tag’s own checkout (k-0841). Never edit by hand.';
  record.releases = [...record.releases.filter((r: { tag: string }) => r.tag !== tag), entry].sort(
    (a: { tag: string }, b: { tag: string }) => RELEASES.indexOf(a.tag) - RELEASES.indexOf(b.tag),
  );
  writeFileSync(RECORD, `${JSON.stringify(record, null, 1)}\n`);
});
