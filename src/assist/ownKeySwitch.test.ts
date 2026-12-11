import { afterEach, describe, expect, it, vi } from 'vitest';

const FLAGS = ['NEXT_PUBLIC_RELEASE_BUILD', 'NEXT_PUBLIC_BUILD_BRANCH'] as const;
const saved = Object.fromEntries(FLAGS.map((f) => [f, process.env[f]]));

/** Real value of the switch, past the setup file's mock, as a build with these flags would carry it. */
async function real(flags: Partial<Record<(typeof FLAGS)[number], string>> = {}): Promise<boolean> {
  for (const f of FLAGS) {
    if (flags[f] === undefined) delete process.env[f];
    else process.env[f] = flags[f];
  }
  vi.resetModules();
  return (await vi.importActual<typeof import('@/platform/ownKeyAi')>('@/platform/ownKeyAi')).OWN_KEY_AI_ENABLED;
}

describe('own-key AI switch (k-0597, k-0666)', () => {
  afterEach(() => {
    for (const f of FLAGS) {
      if (saved[f] === undefined) delete process.env[f];
      else process.env[f] = saved[f];
    }
    vi.doUnmock('@/platform/ownKeyAi');
    vi.resetModules();
  });

  it('is on in a develop build (nothing set, or a feature branch)', async () => {
    expect(await real()).toBe(true);
    expect(await real({ NEXT_PUBLIC_BUILD_BRANCH: 'develop' })).toBe(true);
    expect(await real({ NEXT_PUBLIC_BUILD_BRANCH: 'k0666-own-key-channel' })).toBe(true);
  });

  it('is off in a release build', async () => {
    expect(await real({ NEXT_PUBLIC_RELEASE_BUILD: '1' })).toBe(false);
    expect(await real({ NEXT_PUBLIC_RELEASE_BUILD: '1', NEXT_PUBLIC_BUILD_BRANCH: 'develop' })).toBe(false);
  });

  it('is off in a plain build made from main', async () => {
    expect(await real({ NEXT_PUBLIC_BUILD_BRANCH: 'main' })).toBe(false);
  });

  describe('with the switch off', () => {
    const off = () => {
      vi.resetModules();
      vi.doMock('@/platform/ownKeyAi', () => ({ OWN_KEY_AI_ENABLED: false }));
    };

    it('openAi never opens the menu', async () => {
      off();
      const { openAi, useAiMenu } = await import('@/assist/menuStore');
      openAi();
      expect(useAiMenu.getState().open).toBeNull();
    });

    it('every AI verb counts as paused, so none is listed or started (the rules-only checks: releaseChecks.test.tsx)', async () => {
      off();
      const { isPaused } = await import('@/assist/paused');
      expect(isPaused('translate.fill')).toBe(true);
      expect(isPaused('check.import')).toBe(true);
    });

    it('the field Translate / Fill button is not drawn', async () => {
      off();
      const { fillButton } = await import('@/components/translate/fieldFill');
      const button = fillButton({ translate: { kind: 'answer' }, language: 'bilingual', readOnly: false, needs: 'zh', configured: true, modalOpen: false });
      expect(button).toEqual({ show: false });
    });

    it('the Settings AI section is available only for the studio', async () => {
      off();
      const { settingsSections } = await import('@/settings/sections');
      await import('@/components/settings/sections/ai');
      const ids = () => settingsSections({ desktop: true }).map((s) => s.id);
      // The studio is on in a develop build's tests (not a release build), so the door stays.
      expect(ids()).toContain('ai');
    });
  });
});
