import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LQ_STYLE } from './data';
import { LQ_STYLE_PROFILE_VERSION } from './profile';
import { LQ_STYLE_SOURCE } from './source';

const here = join(process.cwd(), 'src/dseStyle/lq');
const sha = (file: string) => createHash('sha256').update(readFileSync(join(here, file))).digest('hex');

describe('the long-question style copied from dse-econ-wording (k-0837)', () => {
  it('is exactly what scripts/sync-lq-style.mjs wrote: nobody edited it by hand', () => {
    expect(sha('lqStyle.json')).toBe(LQ_STYLE_SOURCE.sha256.style);
    if (LQ_STYLE_SOURCE.sha256.cases) expect(sha('lqCases.json')).toBe(LQ_STYLE_SOURCE.sha256.cases);
  });

  it('was synced under the current profile version', () => {
    expect(LQ_STYLE_SOURCE.profileVersion).toBe(LQ_STYLE_PROFILE_VERSION);
  });

  it('holds the measured commands, marks and words', () => {
    expect(LQ_STYLE.coverage.leafParts).toBeGreaterThan(600);
    const commands = Object.entries(LQ_STYLE.commands);
    expect(commands.length).toBeGreaterThanOrEqual(20);
    for (const [id, c] of commands) {
      expect(c.en, id).toBeTruthy();
      expect(c.n, id).toHaveLength(2);
      expect(c.range[0], id).toBeLessThanOrEqual(c.median);
      expect(c.median, id).toBeLessThanOrEqual(c.range[1]);
    }
    expect(LQ_STYLE.neverEn).toContain('to what extent');
    expect(LQ_STYLE.neverZh.length).toBeGreaterThan(0);
    expect(LQ_STYLE.templates.every((t) => t.en && t.zh)).toBe(true);
  });
});
