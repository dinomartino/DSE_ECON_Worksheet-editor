import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Source-text pin (spec § 2.1): every key, salt and nonce comes from `crypto.getRandomValues`, never from
 * `Math.random`, a clock or a counter. A grep is the only way to see that a future edit did not slip one in.
 */
describe('esv1 randomness (spec § 2.1)', () => {
  const dir = fileURLToPath(new URL('.', import.meta.url));
  const sources = readdirSync(dir).filter((f) => f.endsWith('.ts') && f !== 'noMathRandom.test.ts');

  it('finds the vault sources', () => {
    expect(sources).toContain('object.ts');
  });

  it.each(sources)('%s does not use Math.random', (file) => {
    expect(readFileSync(dir + file, 'utf8')).not.toMatch(/Math\s*\.\s*random/);
  });

  it.each(sources.filter((f) => !f.endsWith('.test.ts')))('%s reads no clock', (file) => {
    expect(readFileSync(dir + file, 'utf8')).not.toMatch(/Date\s*\.\s*now|new\s+Date\s*\(|performance\s*\.\s*now/);
  });

  it('the only default random source is crypto.getRandomValues', () => {
    const text = readFileSync(dir + 'bytes.ts', 'utf8');
    expect(text).toContain('globalThis.crypto.getRandomValues');
  });
});
