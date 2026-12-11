import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

/**
 * Encrypted cloud is develop-only (k-0857; u-y26t: 1.0.0 ships without it). The app reaches its code
 * only through two `import()` calls behind `ENCRYPTED_CLOUD_ENABLED`, and a release or `main` build
 * swaps exactly those two for `notInThisBuild.ts` (`next.config.ts`), so the code isn't bundled.
 */

const SRC = join(__dirname, '..');
const ENTRIES = ['@/encryptedCloud/controller', '@/components/settings/sections/storageSection/StorageWithCloud'];

async function flagWith(env: Record<string, string>) {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  vi.resetModules();
  try {
    return (await import('./flag')).ENCRYPTED_CLOUD_ENABLED;
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
  }
}

function shipped(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? shipped(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
  );
}

describe('Encrypted cloud in a release build', () => {
  it('the flag is on in a develop build, off in a release build and in a build from main', async () => {
    expect(await flagWith({})).toBe(true);
    expect(await flagWith({ NEXT_PUBLIC_RELEASE_BUILD: '1' })).toBe(false);
    expect(await flagWith({ NEXT_PUBLIC_BUILD_BRANCH: 'main' })).toBe(false);
  });

  it('next.config.ts swaps both entry points for the stub, which has what their importers use', async () => {
    const config = readFileSync(join(SRC, '..', 'next.config.ts'), 'utf8');
    for (const entry of ENTRIES) expect(config).toContain(`'${entry}': CLOUD_STUB`);
    expect(config).toContain("const CLOUD_STUB = './src/encryptedCloud/notInThisBuild.ts'");
    const stub = await import('./notInThisBuild');
    expect(await stub.keptCloudTarget()).toBeUndefined();
    expect(stub.default()).toBeNull();
  });

  it('the app imports its code only by those two specifiers, behind the flag', () => {
    const offenders: string[] = [];
    const inside = /^(encryptedCloud\/|platform\/vaultCore\.ts$|components\/settings\/sections\/storageSection\/(StorageWithCloud|StorageChoices|EncryptedCloudPanel)\.tsx$|test\/encryptedCloudFixture\.ts$)/;
    for (const file of shipped(SRC)) {
      const rel = file.slice(SRC.length + 1).split('\\').join('/');
      if (inside.test(rel)) continue;
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/(?:^import (?!type )[^;]*?from |import\()'([^']*(?:encryptedCloud|StorageWithCloud|StorageChoices|EncryptedCloudPanel|vaultCore)[^']*)'/gm)) {
        const spec = m[1];
        // The flag and the tiny view hold no cloud code.
        if (/^@\/encryptedCloud\/(flag|cloudView)$/.test(spec)) continue;
        if (ENTRIES.includes(spec) && m[0].startsWith('import(')) {
          const before = text.slice(Math.max(0, m.index! - 400), m.index!);
          if (before.includes('ENCRYPTED_CLOUD_ENABLED')) continue;
        }
        offenders.push(`${rel}: ${spec}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
