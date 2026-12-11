import { describe, expect, it } from 'vitest';
import { textTokens } from '@/ai/credits';
import { LQ_BAND_MIN_PARTS, LQ_STYLE } from './data';
import { buildLqStyleProfile, LQ_STYLE_MARKER, LQ_STYLE_PROFILE, LQ_STYLE_PROFILE_VERSION, lqTemplates } from './profile';

/**
 * The long-question style block (k-0837) says what the skill measured: its counts come from
 * `lqStyle.json`, so a re-measure changes them (and needs a new version, see the sync script).
 */
describe('LQ_STYLE_PROFILE', () => {
  const lines = LQ_STYLE_PROFILE.split('\n');

  it('opens with its marker and version, and is the same bytes on every build', () => {
    expect(lines[0].startsWith(`${LQ_STYLE_MARKER} (v${LQ_STYLE_PROFILE_VERSION}).`)).toBe(true);
    expect(buildLqStyleProfile()).toBe(LQ_STYLE_PROFILE);
    expect(LQ_STYLE_PROFILE).toContain(`${LQ_STYLE.coverage.leafParts} parts of ${LQ_STYLE.coverage.questions} HKDSE Paper 2 questions`);
  });

  it('gives every command the papers used often enough with its parts and marks, and lists the rest as rare', () => {
    for (const [id, c] of Object.entries(LQ_STYLE.commands)) {
      if (c.n[0] >= LQ_BAND_MIN_PARTS) {
        const line = lines.find((l) => l.startsWith(`- ${c.en} |`));
        expect(line, id).toBeDefined();
        expect(line, id).toContain(`| ${c.n[0]} parts | marks usually ${c.median} (${c.range[0]}-${c.range[1]})`);
        // A 中文 form nobody measured is not offered as if it were (wording 0.2.1).
        if (c.n[1] === 0) expect(line, id).toContain('not measured');
        else expect(line, id).toContain(c.zh);
      } else {
        const rare = lines.find((l) => l.startsWith('- Rare'));
        expect(rare, id).toContain(` ${c.n[0]}`);
      }
    }
  });

  it('names every word Paper 2 never uses', () => {
    for (const w of [...LQ_STYLE.neverEn, ...LQ_STYLE.neverZh]) expect(LQ_STYLE_PROFILE).toContain(w);
  });

  it('lists the common templates as shapes and leaves the rare ones out', () => {
    const listed = lqTemplates();
    expect(listed.length).toBeGreaterThan(15);
    for (const t of LQ_STYLE.templates) {
      if (listed.includes(t)) expect(LQ_STYLE_PROFILE).toContain(`- ${t.en} | ${t.zh} |`);
      else expect(LQ_STYLE_PROFILE).not.toContain(t.en);
    }
    expect(LQ_STYLE_PROFILE).toContain("never use a template's words as a whole question");
  });

  it('teaches the recent forms, not the ones the papers dropped', () => {
    expect(LQ_STYLE_PROFILE).toContain('"Explain your answer." / 「解釋你的答案。」');
    expect(LQ_STYLE_PROFILE).toContain('「以一幅供需圖輔助，」');
    expect(LQ_STYLE_PROFILE).not.toContain('試以圖解釋');
  });

  it('stays within its token budget (credits.ts prices it)', () => {
    expect(textTokens(LQ_STYLE_PROFILE)).toBeLessThanOrEqual(2800);
  });
});
