import { afterEach, describe, expect, it, vi } from 'vitest';
import { contextOf, LQ_PAPER } from '../plan/phrasings';

/** DRQs are planned in develop builds only (k-1029): a release build, or one made from `main`, reads and offers what it did before. */

const load = async (env: Record<string, string>) => {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  const { DRQ_CHAT } = await import('./flag');
  const { NEW_KINDS } = await import('../plan/kinds');
  const { reader } = await import('../plan/read');
  return { DRQ_CHAT, NEW_KINDS, plan: reader.rules(contextOf('Write a new DRQ on tariffs', LQ_PAPER)).plan };
};

describe('the DRQ flag', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('is on in a develop build', async () => {
    expect(await load({})).toMatchObject({ DRQ_CHAT: true, NEW_KINDS: ['mc', 'lq', 'drq'], plan: { drq: true } });
  });

  it('is off in a release build and on main: no switch, no DRQ plan', async () => {
    const builds: Array<Record<string, string>> = [{ NEXT_PUBLIC_RELEASE_BUILD: '1' }, { NEXT_PUBLIC_BUILD_BRANCH: 'main' }];
    for (const env of builds) {
      const off = await load(env);
      expect(off).toMatchObject({ DRQ_CHAT: false, NEW_KINDS: ['mc', 'lq'] });
      expect(off.plan ?? {}).not.toHaveProperty('drq');
      vi.unstubAllEnvs();
    }
  });
});
