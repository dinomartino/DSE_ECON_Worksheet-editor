/**
 * Not a unit test (k-0689): two halves, each run deliberately.
 *
 * 1. In this build: writes `src/test/corpus/topic-scope.json`, a paper this build saved with
 *    a topic scope (two MC questions, `topicScope: ['C', 'J.trade']`).
 *      EMIT_TOPIC_SCOPE=1 npx vitest run scripts/topic-scope-release.test.ts
 * 2. Inside a release tag's own checkout (v0.10.1, v0.11.1), so the bytes really are that
 *    build's: opens that file with the release's own `migrate`, edits it the way any save
 *    does, saves it with its own `serializeWorksheet`, and records what happened in
 *    `src/test/corpus/topic-scope-release-reads.json` (merged by tag).
 *      git worktree add --detach /tmp/rel v0.11.1 && ln -s <repo>/node_modules /tmp/rel/
 *      cp scripts/topic-scope-release.test.ts /tmp/rel/scripts/
 *      cp src/test/corpus/topic-scope.json src/test/corpus/topic-scope-release-reads.json /tmp/rel/src/test/corpus/
 *      (cd /tmp/rel && RELEASE_TOPIC_SCOPE=1 npx vitest run scripts/topic-scope-release.test.ts)
 *      cp /tmp/rel/src/test/corpus/topic-scope-release-reads.json src/test/corpus/
 *
 * `src/model/topicScope.test.ts` reads the record. Self-contained: it imports only what
 * every one of those releases has.
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { createMcqQuestion, createWorksheet } from '@/model/factories';
import { isNewerThanBuild, migrate, serializeWorksheet } from '@/model/migrations';

const INPUT = 'src/test/corpus/topic-scope.json';
const RECORD = 'src/test/corpus/topic-scope-release-reads.json';
const RELEASES = ['v0.10.1', 'v0.11.1'];

it('emits the paper saved with a topic scope', () => {
  if (process.env.EMIT_TOPIC_SCOPE !== '1') return;
  const ws = createWorksheet();
  const questions = [createMcqQuestion(), createMcqQuestion()].map((q, i) => ({ ...q, id: `scope-q${i + 1}`, tags: i === 0 ? ['C.ped'] : ['J.trade'] }));
  const doc = { ...ws, id: 'topic-scope-paper', name: 'Topic scope', questions, flow: [...ws.flow, ...questions.map((q) => ({ type: 'question', id: q.id }))], topicScope: ['C', 'J.trade'] };
  writeFileSync(INPUT, `${JSON.stringify(serializeWorksheet(doc as never), null, 1)}\n`);
});

it('records what a release does with it', () => {
  if (process.env.RELEASE_TOPIC_SCOPE !== '1') return;
  const tag = execSync('git describe --tags --exact-match HEAD', { encoding: 'utf8' }).trim();
  const dirty = execSync('git status --porcelain --untracked-files=no', { encoding: 'utf8' }).trim();
  if (!RELEASES.includes(tag) || dirty) throw new Error(`Refusing: run at a clean checkout of ${RELEASES.join(', ')} (HEAD is ${tag || 'untagged'}).`);
  const raw = JSON.parse(readFileSync(INPUT, 'utf8'));
  const opened = migrate(raw);
  const edited = { ...opened, name: `${opened.name ?? ''} (edited)` };
  const saved = serializeWorksheet(edited) as Record<string, unknown>;
  const reopened = migrate(JSON.parse(JSON.stringify(saved)));
  const entry = {
    tag,
    opens: true,
    readOnly: isNewerThanBuild(opened),
    questions: opened.questions.length,
    tags: opened.questions.map((q) => q.tags ?? []),
    scopeAfterSave: saved.topicScope ?? null,
    scopeAfterReopen: (reopened as unknown as { __unknown?: Record<string, unknown> }).__unknown?.topicScope ?? null,
    schemaVersion: saved.schemaVersion,
  };
  const record = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, 'utf8')) : { note: '', releases: [] };
  record.note = 'Written by scripts/topic-scope-release.test.ts inside each release tag’s own checkout (k-0689). Never edit by hand.';
  record.releases = [...record.releases.filter((r: { tag: string }) => r.tag !== tag), entry].sort((a: { tag: string }, b: { tag: string }) => RELEASES.indexOf(a.tag) - RELEASES.indexOf(b.tag));
  writeFileSync(RECORD, `${JSON.stringify(record, null, 1)}\n`);
});
