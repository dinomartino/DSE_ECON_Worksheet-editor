/**
 * The privacy copy promises the app sends nothing except an AI request the teacher asked
 * for. So in shipped code under `src/`, every network primitive appears only in
 * `src/ai/http.ts` (§ AI translation, glossary and app Settings), and in
 * `src/pastpapers/net.ts`, which only *reads* the public Past paper bank (a GET with no
 * credentials and no body, k-0443): nothing of the teacher's leaves through it.
 * Widened on purpose for Encrypted cloud (k-0857, PLAN § 3.4 point 7): `src/encryptedCloud/net.ts`
 * reaches Mentor's vault routes and the presigned R2 URLs they hand out, with no cookies and no
 * redirects, and only `source.ts`/`setup.ts`/`api.ts` above it, which seal every paper first. It
 * runs only in a develop build on the desktop (`encryptedCloud/flag.ts`).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..');
const ALLOWED = new Set(['ai/http.ts', 'pastpapers/net.ts', 'encryptedCloud/net.ts']);
const NETWORK = [/\bfetch\s*\(/, /\bXMLHttpRequest\b/, /\bsendBeacon\b/, /\bnew\s+WebSocket\b/, /\bnew\s+EventSource\b/];

function shipped(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return shipped(path);
    return /\.(ts|tsx|js|jsx|mjs)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

describe('network calls', () => {
  it('appear only in src/ai/http.ts', () => {
    const found = shipped(SRC).flatMap((file) => {
      const rel = relative(SRC, file).split(sep).join('/');
      const text = readFileSync(file, 'utf8');
      return ALLOWED.has(rel) ? [] : NETWORK.filter((p) => p.test(text)).map((p) => `${rel}: ${p.source}`);
    });
    expect(found).toEqual([]);
  });

  it('really are in src/ai/http.ts, so the scan sees them', () => {
    expect(readFileSync(join(SRC, 'ai', 'http.ts'), 'utf8')).toMatch(NETWORK[0]);
  });

  it('the Past paper bank only reads: one GET, no credentials, no body', () => {
    const text = readFileSync(join(SRC, 'pastpapers', 'net.ts'), 'utf8');
    expect(text.match(/\bfetch\s*\(/g)).toHaveLength(1);
    expect(text).toMatch(/method: 'GET'/);
    expect(text).toMatch(/credentials: 'omit'/);
    expect(text).not.toMatch(/\bbody\s*:/);
    expect(text).not.toMatch(/headers\s*:/);
  });

  it('Encrypted cloud has one fetch: no cookies, no redirects, nothing but what api.ts hands it', () => {
    const text = readFileSync(join(SRC, 'encryptedCloud', 'net.ts'), 'utf8');
    expect(text.match(/\bfetch\s*\(/g)).toHaveLength(1);
    expect(text).toMatch(/credentials: 'omit'/);
    expect(text).toMatch(/redirect: 'error'/);
    // Paper text can't reach the network layer unsealed: the files that use it never see a paper's text
    // except source.ts, which hands only `core.sealPaper` output (base64) to `putBlob`.
    const source = readFileSync(join(SRC, 'encryptedCloud', 'source.ts'), 'utf8');
    expect(source).toMatch(/putBlob\(grant, fromBase64\(sealed\.bytes\)\)/);
    expect(source).not.toMatch(/putBlob\([^)]*\btext\b/);
  });
});
