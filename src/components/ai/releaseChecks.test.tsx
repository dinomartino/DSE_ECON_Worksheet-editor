/**
 * A release build (own-key AI hidden, `platform/ownKeyAi.ts`) keeps the rules-only checks
 * (k-0693, u-f1uz): the EDB term check behind the toolbar's "Check" door, ⌘J and ⌘K, and the
 * import review's Check import, with no ✦, no "AI" and no AI verb reachable.
 * The setup file turns the switch on for every test; each test here imports afresh with it off.
 */
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { OutputMode } from '@/model/types';

const savedFlag = process.env.NEXT_PUBLIC_RELEASE_BUILD;
/** A release build: the Release workflow's flag (studio, Recreate…) and the own-key switch it turns off. */
const off = () => {
  process.env.NEXT_PUBLIC_RELEASE_BUILD = '1';
  vi.resetModules();
  vi.doMock('@/platform/ownKeyAi', () => ({ OWN_KEY_AI_ENABLED: false }));
};
const on = () => {
  delete process.env.NEXT_PUBLIC_RELEASE_BUILD;
  vi.resetModules();
  vi.doMock('@/platform/ownKeyAi', () => ({ OWN_KEY_AI_ENABLED: true }));
};

/**
 * The tests import the editor's graph inside their 5 s budget; the first one also paid its cold
 * transform (~11 s idle, k-0884), and an afterEach that outlived its own timeout then reset the
 * mocks in the middle of the next test. Loading it here once puts that cost in a setup step.
 */
beforeAll(async () => {
  await Promise.all([
    import('@/assist/paused'),
    import('@/assist/verbs'),
    import('@/assist/registry'),
    import('@/assist/menuStore'),
    import('./aiMenuModel'),
    import('./AiButton'),
    import('./AiMenu'),
    import('@/i18n/language'),
    import('@/registry'),
    import('@/store/worksheetStore'),
    import('@/test/fixtures'),
    import('@/components/editor/commands'),
    import('@/components/import/ImportCheckPanel'),
    import('@/model/factories'),
    import('@/model/text'),
  ]);
  vi.resetModules();
}, 120_000); // a cold transform of the editor's module graph: ~11 s idle, several times that on a loaded machine

afterEach(() => {
  if (savedFlag === undefined) delete process.env.NEXT_PUBLIC_RELEASE_BUILD;
  else process.env.NEXT_PUBLIC_RELEASE_BUILD = savedFlag;
  vi.doUnmock('@/platform/ownKeyAi');
  vi.resetModules();
});

/** A paper with English and 中文 text, so the term check has something to read. */
async function bilingualContext() {
  const { createParagraphBlock, createStructuredQuestion, createWorksheet } = await import('@/model/factories');
  const { bi } = await import('@/model/text');
  const { withFlow } = await import('@/test/fixtures');
  const q = createStructuredQuestion();
  q.blocks = [createParagraphBlock(bi('Explain the deadweight loss of a tax.', '解釋稅項造成的無謂損失。'))];
  const worksheet = withFlow(createWorksheet(), [q]);
  const mode: OutputMode = { language: 'bilingual', version: 'student' };
  return { worksheet, mode, scope: { kind: 'paper' as const }, scopeLabel: 'Whole paper' };
}

describe('release build: rules-only checks (k-0693)', () => {
  it('only the EDB term check is unpaused; every AI verb, and the menu’s AI Check import, stay paused', async () => {
    off();
    const { isPaused, RELEASE_VERBS } = await import('@/assist/paused');
    expect([...RELEASE_VERBS]).toEqual(['check.terms']);
    expect(isPaused('check.terms')).toBe(false);
    for (const id of ['check.import', 'translate.fill', 'check.syllabus', 'check.syllabus.set', 'check.wording', 'check.quality', 'diagram.recreate', 'write.answers']) {
      expect(isPaused(id), id).toBe(true);
    }
  });

  it('the menu lists the term check and nothing else, every registered verb considered', async () => {
    off();
    await import('@/assist/verbs');
    const { verbs } = await import('@/assist/registry');
    const { menuGroups } = await import('./aiMenuModel');
    expect(verbs().length).toBeGreaterThan(5);
    const ids = menuGroups(await bilingualContext()).flatMap((g) => g.rows.map((r) => r.verb.id));
    expect(ids).toEqual(['check.terms']);
    const checkTerms = verbs().find((v) => v.id === 'check.terms');
    expect(checkTerms?.needsKey).toBe(false);
  });

  it('the import review shows Check import without its ✦ AI check row', async () => {
    off();
    const { importRulesCheckShown, isPaused } = await import('@/assist/paused');
    expect(importRulesCheckShown()).toBe(true);
    expect(isPaused('check.import')).toBe(true); // what hides the AI row and the bar's ✦ AI check
  });

  it('a develop build still shows Check import with the verb, and hides it when the verb is paused', async () => {
    on();
    const { importRulesCheckShown, setPausedForTest } = await import('@/assist/paused');
    expect(importRulesCheckShown()).toBe(true);
    setPausedForTest(['check.import']);
    expect(importRulesCheckShown()).toBe(false);
    setPausedForTest(null);
  });

  it('the Check door opens the menu; the AI door stays shut', async () => {
    off();
    const { openAi, openChecks, useAiMenu } = await import('@/assist/menuStore');
    onTestFinished(() => useAiMenu.getState().close());
    openAi();
    expect(useAiMenu.getState().open).toBeNull();
    openChecks();
    expect(useAiMenu.getState().open).not.toBeNull();
  });

  it('the toolbar door reads Check / 檢查, with no ✦ and no AI', async () => {
    off();
    const { AiButton } = await import('./AiButton');
    const html = renderToStaticMarkup(<AiButton />);
    expect(html).toContain('data-checks-door');
    expect(html).toContain('>Check<');
    expect(html).not.toMatch(/✦|\bAI\b/);
    const { UiLanguageOverride } = await import('@/i18n/language');
    const zh = renderToStaticMarkup(
      <UiLanguageOverride.Provider value="zh-HK">
        <AiButton />
      </UiLanguageOverride.Provider>,
    );
    expect(zh).toContain('>檢查<');
    expect(zh).not.toMatch(/✦|\bAI\b/);
  });

  it('the menu says Checks, has no provider footer, no “free” tag, no AI', async () => {
    off();
    const { AiMenuPopover } = await import('./AiMenu');
    const html = renderToStaticMarkup(<AiMenuPopover open={{ scope: { kind: 'paper' }, scopeLabel: 'Whole paper' }} />);
    expect(html).toContain('aria-label="Checks"');
    expect(html).toContain('placeholder="Search checks…"');
    expect(html).not.toMatch(/✦|\bAI\b|Settings|free/);
  });

  it('⌘K offers Checks with ⌘J / Ctrl+J, and no own-key AI tools (only the studio’s diagram tools, which have their own switch)', async () => {
    off();
    await import('@/registry');
    const { useWorksheetStore } = await import('@/store/worksheetStore');
    const { buildAcceptanceWorksheet } = await import('@/test/fixtures');
    const { buildCommands } = await import('@/components/editor/commands');
    useWorksheetStore.setState({ worksheet: buildAcceptanceWorksheet(), readOnly: false });
    const list = buildCommands({ worksheet: useWorksheetStore.getState().worksheet, readOnly: false, labelFor: () => 'Q1' });
    const checks = list.find((c) => c.id === 'more:checks');
    expect(checks?.label).toEqual({ en: 'Checks: EDB terms', zh: '檢查：EDB 用詞' });
    expect(checks?.shortcut).toMatch(/J$/);
    expect(list.some((c) => c.id === 'more:ai')).toBe(false);
    expect(list.filter((c) => /✦|\bAI\b/.test(`${c.label.en} ${c.label.zh}`)).map((c) => c.id)).toEqual(['more:recreate', 'more:makeDiagramsPaper']);
  });

  it('a develop build keeps ✦ AI tools in ⌘K and no Checks entry', async () => {
    on();
    await import('@/registry');
    const { useWorksheetStore } = await import('@/store/worksheetStore');
    const { buildAcceptanceWorksheet } = await import('@/test/fixtures');
    const { buildCommands } = await import('@/components/editor/commands');
    useWorksheetStore.setState({ worksheet: buildAcceptanceWorksheet(), readOnly: false });
    const ids = buildCommands({ worksheet: useWorksheetStore.getState().worksheet, readOnly: false, labelFor: () => 'Q1' }).map((c) => c.id);
    expect(ids).toContain('more:ai');
    expect(ids).not.toContain('more:checks');
  });

  it('the import check panel draws the ✦ AI check row only when given the AI run', async () => {
    off();
    const { ImportCheckPanel } = await import('@/components/import/ImportCheckPanel');
    const noop = () => {};
    const base = { findings: [], number: (q: number) => q + 1, safe: 0, stale: 0, onApply: noop, onSkip: noop, onApplySafe: noop, onGo: noop, onAskAi: noop, onStopAi: noop, onClose: noop };
    const without = renderToStaticMarkup(<ImportCheckPanel {...base} />);
    expect(without).toContain('data-import-check');
    expect(without).not.toContain('data-ai-check');
    expect(without).not.toMatch(/✦/);
    const withAi = renderToStaticMarkup(<ImportCheckPanel {...base} ai={{ run: { state: 'idle' }, provider: 'Gemini', configured: true }} />);
    expect(withAi).toContain('data-ai-check');
  });
});
