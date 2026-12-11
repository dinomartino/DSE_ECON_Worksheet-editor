import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { McpSectionView } from '@/components/settings/sections/mcpSection/McpSection';
import { OFF } from '@/mcp/status';
import {
  registerSettingsSection,
  settingsParts,
  settingsSections,
  settingsTarget,
  type SettingsSectionDef,
} from '@/settings/sections';
import { AppSettingsDialog, initialSection } from './AppSettingsDialog';

// k-0765: a section can be a part of another tab (Your AI app in AI, the term list in
// Language & terms). The registry is module state, isolated per file.

const pane = (id: string) => () => Promise.resolve({ default: () => createElement('p', null, `${id} pane`) });
const def = (id: string, order: number, extra: Partial<SettingsSectionDef> = {}): SettingsSectionDef => ({
  id,
  label: `${id} label`,
  description: `${id} description`,
  order,
  load: pane(id),
  ...extra,
});

let ownAi = true;
registerSettingsSection(def('ai', 10, { available: () => ownAi, placesParts: true }));
registerSettingsSection(def('mcp', 10, { within: 'ai', available: (env) => env.desktop }));
registerSettingsSection(def('language', 20));
registerSettingsSection(def('terms', 10, { within: 'language', wide: true }));
registerSettingsSection(def('storage', 60, { available: (env) => env.desktop }));

const web = { desktop: false };
const desk = { desktop: true };

describe('Settings parts (k-0765)', () => {
  it('lists parts inside their tab, never as tabs', () => {
    expect(settingsSections(web).map((s) => s.id)).toEqual(['ai', 'language']);
    expect(settingsSections(desk).map((s) => s.id)).toEqual(['ai', 'language', 'storage']);
    expect(settingsParts('ai', web)).toEqual([]);
    expect(settingsParts('ai', desk).map((s) => s.id)).toEqual(['mcp']);
    expect(settingsParts('language', web).map((s) => s.id)).toEqual(['terms']);
  });

  it('shows the AI tab when only Your AI app is available', () => {
    ownAi = false;
    try {
      expect(settingsSections(web).map((s) => s.id)).toEqual(['language']);
      expect(settingsSections(desk).map((s) => s.id)).toEqual(['ai', 'language', 'storage']);
      const sections = settingsSections(desk);
      const html = renderToStaticMarkup(
        createElement(AppSettingsDialog, { sections, env: desk, request: {}, onClose: () => {} }),
      );
      expect(html).toMatch(/aria-selected="true"[^>]*>(?:(?!<\/button>).)*ai label/);
      // The part, with its own heading and line; one pane loading (the part's), not the AI one.
      expect(html).toContain('id="settings-part-mcp"');
      expect(html).toContain('mcp label');
      expect(html).toContain('mcp description');
      expect(html.match(/Loading…/g)).toHaveLength(1);
    } finally {
      ownAi = true;
    }
  });

  it('old deep links land on the tab that now holds them: mcp → AI, terms → Language & terms', () => {
    expect(settingsTarget('mcp')).toEqual({ tab: 'ai', part: 'mcp' });
    expect(settingsTarget('terms')).toEqual({ tab: 'language', part: 'terms' });
    expect(settingsTarget('storage')).toEqual({ tab: 'storage' });
    expect(settingsTarget(undefined)).toEqual({ tab: undefined });
    const sections = settingsSections(desk);
    expect(initialSection(sections, 'mcp')).toBe('ai');
    expect(initialSection(sections, 'terms')).toBe('language');
    const html = renderToStaticMarkup(
      createElement(AppSettingsDialog, { sections, env: desk, request: { section: 'terms' }, onClose: () => {} }),
    );
    expect(html).toMatch(/aria-selected="true"[^>]*>(?:(?!<\/button>).)*language label/);
    expect(html).toContain('id="settings-part-terms"');
    expect(html).toContain('terms label');
  });

  it('a tab whose pane places its parts gets them as slots; any other tab gets them after its pane', () => {
    const language = renderToStaticMarkup(
      createElement(AppSettingsDialog, { sections: settingsSections(web), env: web, request: { section: 'language' }, onClose: () => {} }),
    );
    // Both the own pane and the part's pane are loading: the part is rendered by the dialog.
    expect(language.match(/Loading…/g)).toHaveLength(2);
    expect(language.indexOf('language description')).toBeLessThan(language.indexOf('id="settings-part-terms"'));
    // The AI tab places its parts itself: before its pane is in, the dialog draws none of them.
    const ai = renderToStaticMarkup(
      createElement(AppSettingsDialog, { sections: settingsSections(desk), env: desk, request: { section: 'ai' }, onClose: () => {} }),
    );
    expect(ai).not.toContain('id="settings-part-mcp"');
    expect(ai.match(/Loading…/g)).toHaveLength(1);
  });
});

describe('Your AI app switch (k-0765)', () => {
  const view = (enabled: boolean) =>
    renderToStaticMarkup(createElement(McpSectionView, { desktop: true, enabled, onEnabled: () => {}, status: OFF }));

  it('is a switch with its state beside it, and no line or empty Connect heading under it while off', () => {
    const off = view(false);
    expect(off).toContain('role="switch"');
    // The state sits in the switch's own row, next to its words.
    expect(off).toMatch(/Let my AI app use Econ Studio<\/span><span role="status"[^>]*>Off<\/span>/);
    expect(off).not.toContain('Connect an AI app');
    expect(off).not.toContain('Turn on the switch above');
    expect(off).toContain('Turn this on to connect Claude, Antigravity (Gemini) or Codex (ChatGPT).');
  });

  it('while on and starting: the state beside the switch, and no "turn this on" line', () => {
    const on = view(true);
    expect(on).toMatch(/Let my AI app use Econ Studio<\/span><span role="status"[^>]*>On · starting…<\/span>/);
    expect(on).not.toContain('Turn this on to connect');
  });
});
