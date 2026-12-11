#!/usr/bin/env node
/**
 * Copies the long-question house style from the dse-econ-wording skill into the editor (k-0837).
 *
 * The skill measured HKDSE Paper 2 and owns that data (its `house-style.json` → `lq`, built from
 * `tools/lq-measure.json`); it also writes `tools/lq-cases.json`, its own answers on cases written
 * for it, which the editor's port must reproduce. This script copies both into
 * `src/dseStyle/lq/` and records where they came from in `source.ts`. Never edit those files by
 * hand: `src/dseStyle/lq/lqStyle.test.ts` compares them with the recorded sha256.
 *
 *   node scripts/sync-lq-style.mjs [--from <dse-econ-skills checkout>] [--check]
 *
 * --from defaults to $DSE_SKILLS, else a `dse-econ-skills` folder beside the editor's main
 * checkout. --check changes nothing and exits 1 when the copies differ from the skill's.
 *
 * When the style data changes, the prompt block built from it changes too, so the script
 * refuses until `LQ_STYLE_PROFILE_VERSION` (`src/dseStyle/lq/profile.ts`) is bumped: re-read the
 * block, then bump it and run again.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'src/dseStyle/lq');
const args = process.argv.slice(2);
const check = args.includes('--check');
const fromArg = args.indexOf('--from') >= 0 ? args[args.indexOf('--from') + 1] : undefined;

function skillsRepo() {
  if (fromArg) return resolve(fromArg);
  if (process.env.DSE_SKILLS) return resolve(process.env.DSE_SKILLS);
  // A worktree sits inside the main checkout (.claude/worktrees/<name>): look beside each ancestor.
  for (let dir = ROOT; dir !== dirname(dir); dir = dirname(dir)) {
    const candidate = join(dirname(dir), 'dse-econ-skills');
    if (existsSync(join(candidate, 'skills/dse-econ-wording'))) return candidate;
  }
  throw new Error('No dse-econ-skills checkout found: pass --from <path> or set DSE_SKILLS.');
}

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

const repo = skillsRepo();
const skill = join(repo, 'skills/dse-econ-wording');
const house = JSON.parse(readFileSync(join(skill, 'house-style.json'), 'utf8'));
if (!house.lq?.commands) throw new Error(`${skill}/house-style.json has no lq section`);
const casesPath = join(skill, 'tools/lq-cases.json');
const cases = existsSync(casesPath) ? JSON.parse(readFileSync(casesPath, 'utf8')) : null;
const version = /__version__\s*=\s*"([^"]+)"/.exec(readFileSync(join(skill, 'dseword.py'), 'utf8'))?.[1];
if (!version) throw new Error('No __version__ in dseword.py');
let commit = 'unknown';
try {
  commit = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
} catch {
  /* a copy without git: the version still says which skill it is */
}

const styleText = json(house.lq);
const casesText = cases ? json(cases) : null;
const profileSrc = readFileSync(join(OUT, 'profile.ts'), 'utf8');
const profileVersion = Number(/export const LQ_STYLE_PROFILE_VERSION = (\d+);/.exec(profileSrc)?.[1]);
if (!Number.isInteger(profileVersion)) throw new Error('No LQ_STYLE_PROFILE_VERSION in src/dseStyle/lq/profile.ts');

const sourcePath = join(OUT, 'source.ts');
const before = existsSync(sourcePath) ? readFileSync(sourcePath, 'utf8') : '';
const oldStyleSha = /style: '([0-9a-f]{64})'/.exec(before)?.[1];
const oldProfileVersion = Number(/profileVersion: (\d+)/.exec(before)?.[1]);
const styleSha = sha256(styleText);
const casesSha = casesText ? sha256(casesText) : null;

const changed =
  !existsSync(join(OUT, 'lqStyle.json')) ||
  readFileSync(join(OUT, 'lqStyle.json'), 'utf8') !== styleText ||
  (casesText !== null && (!existsSync(join(OUT, 'lqCases.json')) || readFileSync(join(OUT, 'lqCases.json'), 'utf8') !== casesText));

if (check) {
  if (changed) {
    console.error(`sync-lq-style: src/dseStyle/lq differs from ${skill} (${version}); run node scripts/sync-lq-style.mjs`);
    process.exit(1);
  }
  console.log(`sync-lq-style: up to date with dse-econ-wording ${version}`);
  process.exit(0);
}

if (oldStyleSha && oldStyleSha !== styleSha && oldProfileVersion === profileVersion) {
  console.error(
    'sync-lq-style: the long-question style data changed, so LQ_STYLE_PROFILE changes too.\n' +
      `Re-read the block in src/dseStyle/lq/profile.ts, bump LQ_STYLE_PROFILE_VERSION (now ${profileVersion}) and run this again.`,
  );
  process.exit(1);
}

writeFileSync(join(OUT, 'lqStyle.json'), styleText);
if (casesText) writeFileSync(join(OUT, 'lqCases.json'), casesText);
writeFileSync(
  sourcePath,
  `/**
 * Where \`lqStyle.json\`${casesText ? ' and `lqCases.json`' : ''} came from. Written by \`scripts/sync-lq-style.mjs\`; never by hand.
 * \`lqStyle.json\` = the dse-econ-wording skill's \`house-style.json\` → \`lq\` (HKDSE Paper 2, measured by the skill);
 * \`lqCases.json\` = its \`tools/lq-cases.json\` (cases and the skill's own answers, which the port must match).
 */
export const LQ_STYLE_SOURCE = {
  skill: 'dse-econ-wording',
  version: '${version}',
  commit: '${commit}',
  /** The \`LQ_STYLE_PROFILE_VERSION\` this data was synced under: new data needs a new version. */
  profileVersion: ${profileVersion},
  sha256: {
    style: '${styleSha}',
    cases: ${casesSha ? `'${casesSha}'` : 'null'},
  },
} as const;
`,
);
console.log(`sync-lq-style: copied dse-econ-wording ${version} (${commit.slice(0, 7)}) into src/dseStyle/lq`);
