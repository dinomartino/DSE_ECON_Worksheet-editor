import { describe, expect, it } from 'vitest';
import { PRESETS, presetFor, roomFor, supportsImages, supportsStreaming, THINKING_ROOM, thinkingRoom } from './providers';
import { PROVIDER_IDS, type ProviderId } from './types';

const all = PROVIDER_IDS.map((id) => PRESETS[id]);

describe('PRESETS', () => {
  it('has one preset per provider id, keyed by its own id', () => {
    expect(Object.keys(PRESETS).sort()).toEqual([...PROVIDER_IDS].sort());
    for (const id of PROVIDER_IDS) expect(PRESETS[id].id).toBe(id);
  });

  it('uses https everywhere except Ollama on localhost', () => {
    for (const preset of all) {
      const urls = [preset.baseUrl, preset.keyUrl, preset.billingUrl, ...(preset.baseUrlChoices ?? []).map((c) => c.url)].filter(
        (url): url is string => !!url,
      );
      for (const url of urls) {
        if (preset.id === 'ollama') expect(url).toMatch(/^http:\/\/localhost[:/]/);
        else expect(url, `${preset.id}: ${url}`).toMatch(/^https:\/\//);
      }
    }
  });

  it('recommends Gemini and nothing else', () => {
    expect(all.filter((p) => p.recommended).map((p) => p.id)).toEqual(['gemini']);
  });

  it('marks DeepSeek and Qwen as available in Hong Kong', () => {
    expect(PRESETS.deepseek.hk.status).toBe('available');
    expect(PRESETS.qwen.hk.status).toBe('available');
    // The DSEcon Mentor account too: its server calls Gemini, so no VPN (k-0519).
    expect(all.filter((p) => p.hk.status === 'available').map((p) => p.id).sort()).toEqual(['deepseek', 'mentor', 'qwen']);
  });

  it('never points Qwen at the DashScope Hong Kong domain, which fails preflight', () => {
    const urls = [PRESETS.qwen.baseUrl, ...(PRESETS.qwen.baseUrlChoices ?? []).map((c) => c.url)];
    for (const url of urls) expect(url).not.toMatch(/cn-hongkong\.dashscope/);
  });

  it('gives every fixed provider a default model and every keyed provider a key page', () => {
    for (const preset of all) {
      if (preset.id !== 'custom' && preset.id !== 'ollama') {
        expect(preset.models.length, preset.id).toBeGreaterThan(0);
        // The DSEcon Mentor account has no key page: its "key" is the sign-in token (k-0519).
        if (preset.group !== 'hosted') expect(preset.keyUrl, preset.id).toBeTruthy();
      }
      expect(preset.keyRequired).toBe(preset.id !== 'ollama');
      expect(preset.concurrency).toBeGreaterThan(0);
      expect(preset.outputCap).toBeGreaterThan(0);
    }
  });

  it('gives a billing page to every provider whose billing error has a real one; Qwen falls back to its key page', () => {
    const billed = all.filter((p) => p.billingUrl).map((p) => p.id).sort();
    expect(billed).toEqual(['anthropic', 'deepseek', 'gemini', 'mentor', 'openai', 'openrouter']);
    for (const preset of all) if (preset.billingUrl) expect(preset.billingUrl).not.toBe(preset.keyUrl);
  });

  it('offers Gemini Helium with an own Gemini or OpenRouter key; the Gemini default stays 3.5 Flash-Lite (k-0981)', () => {
    const helium = PRESETS.gemini.models.find((m) => m.id === 'gemini-helium');
    expect(helium).toMatchObject({ label: 'Gemini Helium', extra: { thinkingLevel: 'low' } });
    expect(PRESETS.gemini.models[0].id).toBe('gemini-3.5-flash-lite');
    expect(PRESETS.openrouter.models.map((m) => m.id)).toContain('google/gemini-helium');
  });

  it('keeps model ids to the characters the model field accepts', () => {
    for (const preset of all) {
      for (const model of preset.models) expect(model.id).toMatch(/^[A-Za-z0-9._:/@-]{1,128}$/);
    }
  });
});

describe('presetFor', () => {
  it('returns the preset, and Gemini for an id this build does not know', () => {
    expect(presetFor('qwen')).toBe(PRESETS.qwen);
    expect(presetFor('someday' as ProviderId)).toBe(PRESETS.gemini);
  });

  it('the DSEcon Mentor account: Gemini format, one model, a bearer token, pictures and streaming (k-0519)', () => {
    const mentor = PRESETS.mentor;
    expect(mentor.group).toBe('hosted');
    expect(mentor.family).toBe('gemini');
    expect(mentor.relay).toBe('mentor');
    expect(mentor.models.map((m) => m.id)).toEqual(['gemini-helium']);
    expect(mentor.baseUrl).toBe('https://dseconmentor.com/api/app/v1/ai');
    expect(supportsImages(mentor)).toBe(true);
    expect(supportsStreaming(mentor)).toBe(true);
    expect(all.filter((p) => p.group === 'hosted').map((p) => p.id)).toEqual(['mentor']);
  });
});

describe('room for thinking (k-0992)', () => {
  it('goes to every provider whose model may think; none only where the request turns thinking off', () => {
    const off = all.filter((p) => /"disabled"|"enable_thinking":false/.test(JSON.stringify(p.extraBody ?? {}))).map((p) => p.id);
    expect(off).toEqual(['deepseek', 'qwen']);
    for (const preset of all) {
      const expected = preset.family === 'gemini' ? 4096 : off.includes(preset.id) ? 0 : THINKING_ROOM;
      expect(thinkingRoom(preset, 4096), preset.id).toBe(expected);
    }
  });

  it('a short reply: Gemini keeps its measured limit, the others get the answer plus room, never over the cap', () => {
    expect(roomFor(PRESETS.gemini, 400, 1024)).toBe(1024);
    expect(roomFor(PRESETS.mentor, 400, 1024)).toBe(1024);
    expect(roomFor(PRESETS.deepseek, 400, 1024)).toBe(400);
    expect(roomFor(PRESETS.anthropic, 400, 1024)).toBe(400 + THINKING_ROOM);
    expect(roomFor(PRESETS.custom, 400, 1024)).toBe(PRESETS.custom.outputCap);
  });
});
