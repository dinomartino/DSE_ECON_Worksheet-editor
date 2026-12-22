/**
 * Not a unit test (k-0738): run deliberately, inside a release tag's own checkout, so what it
 * records is that release's own code. It reads the made-up pack with long questions
 * (`src/test/pastpaper-lq/`, docs/design/pastpaper-bank.md § Long questions) with the
 * release's `parseManifest` and `parseTopic`, and records in
 * `src/test/corpus/lq-pack-release-reads.json` (merged by tag):
 *  - whether the list reads the same with and without its `lq` block (deep-equal), and
 *  - which files the release would download for the whole MC bank (never an `lq/` file).
 *
 * v1.0.0 reads the `lq` block, so for it (`lqReleases`, k-0830) the list reads the same
 * with and without `lq.whole`, the whole questions it doesn't know.
 *
 *   git worktree add --detach /tmp/rel v0.11.2 && ln -s <repo>/node_modules /tmp/rel/
 *   cp scripts/lq-pack-release.test.ts /tmp/rel/scripts/
 *   mkdir -p /tmp/rel/src/test/corpus && cp -r src/test/pastpaper-lq /tmp/rel/src/test/
 *   cp src/test/corpus/lq-pack-release-reads.json /tmp/rel/src/test/corpus/   (when it exists)
 *   (cd /tmp/rel && RELEASE_LQ_PACK=1 npx vitest run scripts/lq-pack-release.test.ts)
 *   cp /tmp/rel/src/test/corpus/lq-pack-release-reads.json src/test/corpus/
 *
 * `src/pastpapers/lqPack.test.ts` reads the record. Self-contained: it imports only what
 * every release with the Past paper bank (v0.9.0 on) has. The copied files are untracked, so
 * the checkout stays clean.
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { it } from 'vitest';
import { parseManifest, parseTopic } from '@/pastpapers/pack';

const PACK = 'src/test/pastpaper-lq';
const RECORD = 'src/test/corpus/lq-pack-release-reads.json';
const RELEASES = ['v0.9.0', 'v0.9.1', 'v0.10.0', 'v0.10.1', 'v0.11.1', 'v0.11.2'];
/** Releases that read `lq` themselves (k-0830). */
const LQ_RELEASES = ['v1.0.0'];

it('records what a release does with a list that has long questions', () => {
  if (process.env.RELEASE_LQ_PACK !== '1') return;
  const tag = execSync('git describe --tags --exact-match HEAD', { encoding: 'utf8' }).trim();
  const dirty = execSync("git status --porcelain --untracked-files=no -- . ':!src/test' ':!scripts'", { encoding: 'utf8' }).trim();
  const known = [...RELEASES, ...LQ_RELEASES];
  if (!known.includes(tag) || dirty) throw new Error(`Refusing: run at a clean checkout of ${known.join(', ')} (HEAD is ${tag || 'untagged'}).`);
  const raw = JSON.parse(readFileSync(`${PACK}/manifest.json`, 'utf8'));
  const plain = { ...raw };
  delete plain.lq;
  const withLq = parseManifest(raw) as Exclude<ReturnType<typeof parseManifest>, { error: 'format' }>;
  const without = parseManifest(plain);
  // What the release downloads to show its whole bank: the list, then each listed topic.
  const filesRead = ['manifest.json', ...withLq.topics.map((topic) => topic.file)];
  const questions = withLq.topics.reduce((n, topic) => n + (parseTopic(JSON.parse(readFileSync(`${PACK}/${topic.file}`, 'utf8')), topic)?.items.length ?? 0), 0);
  const entry = {
    tag,
    sameAsWithoutLq: isDeepStrictEqual(withLq, without),
    topics: withLq.topics.map((topic) => topic.id),
    questions,
    searchRows: withLq.search?.length ?? 0,
    filesRead,
  };
  const record = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, 'utf8')) : { note: '', releases: [] };
  record.note = 'Written by scripts/lq-pack-release.test.ts inside each release tag’s own checkout (k-0738). Never edit by hand.';
  if (LQ_RELEASES.includes(tag)) {
    const noWhole = { ...raw, lq: { ...raw.lq } };
    delete noWhole.lq.whole;
    const sameAsWithoutWhole = raw.lq.whole !== undefined && isDeepStrictEqual(withLq, parseManifest(noWhole));
    record.lqReleases = [...(record.lqReleases ?? []).filter((r: { tag: string }) => r.tag !== tag), { tag, sameAsWithoutWhole, lqQuestions: (withLq as { lq?: { questions: number } }).lq?.questions ?? 0 }];
    writeFileSync(RECORD, `${JSON.stringify(record, null, 1)}\n`);
    return;
  }
  record.releases = [...record.releases.filter((r: { tag: string }) => r.tag !== tag), entry].sort((a: { tag: string }, b: { tag: string }) => RELEASES.indexOf(a.tag) - RELEASES.indexOf(b.tag));
  writeFileSync(RECORD, `${JSON.stringify(record, null, 1)}\n`);
});
