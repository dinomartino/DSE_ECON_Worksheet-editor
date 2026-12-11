/**
 * No two source modules in `src/` may differ only in letter case once the extension is
 * dropped (`TrialView.tsx` beside `trialView.ts`, k-0688).
 *
 * Linux (local CI, CI, this server) tells them apart, so tests and the build pass here. The
 * Release workflow builds on macOS and Windows, whose disks ignore case: there an import of
 * `./TrialView` reaches both files and TypeScript stops the build ("differs from file name
 * only in casing"), so a release fails after its tag is pushed. Checked here so `npm test`
 * catches it first.
 */
import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..');
const MODULE = /\.(ts|tsx|mts|js|jsx|mjs)$/;

function modules(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return modules(path);
    return MODULE.test(entry.name) ? [relative(SRC, path)] : [];
  });
}

/** Groups of paths that one extensionless import would reach on a case-insensitive disk. */
function caseCollisions(paths: readonly string[]): string[][] {
  const byKey = new Map<string, Set<string>>();
  for (const path of paths) {
    const key = path.replace(MODULE, '').toLowerCase();
    const stem = path.replace(MODULE, '');
    const group = byKey.get(key) ?? new Set<string>();
    group.add(stem);
    byKey.set(key, group);
  }
  return [...byKey.values()].filter((stems) => stems.size > 1).map((stems) => [...stems].sort());
}

describe('source modules differ by more than letter case', () => {
  it('finds a case-only pair, and not two extensions of one name', () => {
    expect(caseCollisions(['a/TrialView.tsx', 'a/trialView.ts', 'a/splash.ts', 'a/splash.css.ts'])).toEqual([['a/TrialView', 'a/trialView']]);
    expect(caseCollisions(['a/x.ts', 'a/x.tsx'])).toEqual([]);
  });

  it('src/ has none', () => {
    expect(caseCollisions(modules(SRC))).toEqual([]);
  });
});
