import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolveMessages } from '@/i18n/catalogue';
import { CLOUD_MESSAGES } from './cloud.messages';
import {
  mountRecoverySheet,
  printRecoverySheet,
  RECOVERY_PRINT_CLASS,
  RECOVERY_PRINT_CSS,
  recoverySheetLines,
  saveRecoverySheetPdf,
  type SheetPdfDeps,
} from './recoveryPrint';

/**
 * k-0917 (u-p37z): 1.0.0's recovery sheet printed a blank page on the Mac. The sheet was hidden by
 * the app's print CSS (`body *` is `visibility: hidden`, only `#print-root` comes back), and on
 * macOS it was taken off the page as soon as the print panel opened. Here: what the printed page
 * holds at the moment it is printed or written, and the CSS that lets it show. jsdom does no print
 * layout (and this suite has no DOM), so a small stand-in document records what is on the page;
 * `scripts/recovery-print-verify.mjs` prints the real thing in Chromium and WebKit.
 */

/** Not a real code: the format only (seven groups of four). */
const CODE = 'TEST-ABCD-EFGH-JKLM-NPQR-STUV-WXYZ';

const en = resolveMessages(CLOUD_MESSAGES, 'en');
const zh = resolveMessages(CLOUD_MESSAGES, 'zh-HK');

/** A stand-in element: what is on the page, and nothing else. */
class FakeElement {
  textContent: string | null = null;
  className = '';
  style = { cssText: '' };
  children: FakeElement[] = [];
  parent: FakeElement[] | null = null;
  constructor(readonly tag: string) {}
  append(...nodes: FakeElement[]) {
    for (const node of nodes) this.children.push(node);
  }
  remove() {
    if (!this.parent) return;
    this.parent.splice(this.parent.indexOf(this), 1);
    this.parent = null;
  }
  text(): string {
    return [this.textContent ?? '', ...this.children.map((child) => child.text())].join('\n');
  }
}

function fakeDocument() {
  const head: FakeElement[] = [];
  const body: FakeElement[] = [];
  // The mount's only uses of `Document`.
  const fake = {
    createElement: (tag: string) => new FakeElement(tag),
    head: { append: (node: FakeElement) => void (head.push(node), (node.parent = head)) },
    body: { append: (node: FakeElement) => void (body.push(node), (node.parent = body)) },
  };
  const doc = fake as unknown as Document;
  /** What a print of the page would show: the sheet in `body`, and its print style in `head`. */
  const printed = () => {
    const sheet = body.find((node) => node.className === RECOVERY_PRINT_CLASS);
    const style = head.find((node) => node.tag === 'style');
    return sheet && style ? { text: sheet.text(), css: style.textContent ?? '' } : undefined;
  };
  return { doc, head, body, printed };
}

function harness(m: typeof en, steps: { print?: (fire: (type: string) => void) => Promise<void>; save?: () => Promise<void>; path?: string } = {}) {
  const page = fakeDocument();
  const listeners = new Map<string, Set<() => void>>();
  const fire = (type: string) => [...(listeners.get(type) ?? [])].forEach((handler) => handler());
  const log: string[] = [];
  const seen: Array<ReturnType<typeof page.printed>> = [];
  const lines = recoverySheetLines(CODE, { title: m.sheetPageTitle, what: m.sheetWhat, keep: m.sheetKeep });
  const deps: SheetPdfDeps = {
    mount: () => mountRecoverySheet(page.doc, lines, RECOVERY_PRINT_CSS, RECOVERY_PRINT_CLASS),
    settle: async () => void log.push('settle'),
    print: async () => {
      log.push('print');
      seen.push(page.printed());
      await (steps.print ?? (async (f) => f('afterprint')))(fire);
    },
    listen: (type, handler) => {
      const set = listeners.get(type) ?? new Set();
      listeners.set(type, set.add(handler));
      return () => void set.delete(handler);
    },
    choosePath: async () => {
      log.push('choose');
      return steps.path;
    },
    savePdf: async (path) => {
      log.push(`save ${path}`);
      seen.push(page.printed());
      await steps.save?.();
    },
  };
  const listening = () => [...listeners.values()].reduce((n, set) => n + set.size, 0);
  return { page, deps, fire, log, seen, listening };
}

describe('the recovery sheet as printed (k-0917)', () => {
  it.each([
    ['en', en],
    ['zh', zh],
  ] as const)('holds the code and the sheet’s words (%s)', (_, m) => {
    const text = recoverySheetLines(CODE, { title: m.sheetPageTitle, what: m.sheetWhat, keep: m.sheetKeep })
      .map((line) => line.text)
      .join('\n');
    for (const words of [CODE, m.sheetPageTitle, m.sheetWhat, m.sheetKeep]) expect(text).toContain(words);
  });

  it('is visible in print, though the app hides everything outside #print-root', () => {
    // The app's rule that blanked 1.0.0's sheet: if it goes, this guard is moot, not wrong.
    const globals = readFileSync(new URL('../../../../app/globals.css', import.meta.url), 'utf8');
    expect(globals).toMatch(/@media print \{[^}]*body \* \{\s*visibility: hidden !important;/);
    const print = RECOVERY_PRINT_CSS.slice(RECOVERY_PRINT_CSS.indexOf('@media print'));
    const C = RECOVERY_PRINT_CLASS;
    // `.c *` (0,1,0) and `.c` beat `body *` (0,0,1), both !important.
    expect(print).toContain(`.${C}, .${C} * { visibility: visible !important; }`);
    expect(print).toMatch(new RegExp(`\\.${C} \\{ display: block !important;`));
    expect(print).toContain(`body > *:not(.${C}) { display: none !important; }`);
    // Never on screen.
    expect(RECOVERY_PRINT_CSS).toContain(`@media screen { .${C} { display: none !important; } }`);
  });

  it('is on the page with its code when the print starts, and gone after afterprint (web)', async () => {
    const h = harness(en);
    await printRecoverySheet(h.deps);
    expect(h.log).toEqual(['settle', 'print']);
    expect(h.seen[0]?.text).toContain(CODE);
    expect(h.seen[0]?.css).toBe(RECOVERY_PRINT_CSS);
    expect(h.page.printed()).toBeUndefined();
    expect(h.page.head).toHaveLength(0);
    expect(h.listening()).toBe(0);
  });

  it('stays while the macOS print panel is up, and goes at the first input after it', async () => {
    // macOS: `window.print` resolves once the panel is up; WKWebView draws the page later.
    const h = harness(zh, { print: async () => {} });
    await printRecoverySheet(h.deps);
    expect(h.page.printed()?.text).toContain(CODE);
    expect(h.page.printed()?.text).toContain(zh.sheetWhat);
    h.fire('pointerdown');
    expect(h.page.printed()).toBeUndefined();
    expect(h.page.head).toHaveLength(0);
    expect(h.listening()).toBe(0);
  });

  it('goes at afterprint when it comes after the call', async () => {
    const h = harness(en, { print: async () => {} });
    await printRecoverySheet(h.deps);
    h.fire('afterprint');
    expect(h.page.printed()).toBeUndefined();
    expect(h.listening()).toBe(0);
  });

  it('is taken away when the print panel cannot open', async () => {
    const h = harness(en, { print: async () => Promise.reject(new Error('denied')) });
    await expect(printRecoverySheet(h.deps)).rejects.toThrow('denied');
    expect(h.page.printed()).toBeUndefined();
    expect(h.listening()).toBe(0);
  });
});

describe('Save as PDF on the desktop (k-0917)', () => {
  const PATH = '/Users/t/Documents/Encrypted cloud backup code.pdf';

  it.each([
    ['en', en],
    ['zh', zh],
  ] as const)('writes the file while the sheet with the code is on the page, no print panel (%s)', async (_, m) => {
    const h = harness(m, { path: PATH });
    expect(await saveRecoverySheetPdf(h.deps)).toEqual({ saved: PATH });
    expect(h.log).toEqual(['choose', 'settle', `save ${PATH}`]);
    expect(h.seen[0]?.text).toContain(CODE);
    expect(h.seen[0]?.text).toContain(m.sheetPageTitle);
    expect(h.seen[0]?.text).toContain(m.sheetKeep);
    expect(h.page.printed()).toBeUndefined();
    expect(h.page.head).toHaveLength(0);
  });

  it('does nothing when the save dialog is cancelled', async () => {
    const h = harness(en);
    expect(await saveRecoverySheetPdf(h.deps)).toEqual({ cancelled: true });
    expect(h.log).toEqual(['choose']);
    expect(h.page.body).toHaveLength(0);
  });

  it('falls back to the print panel when the file cannot be written', async () => {
    const h = harness(en, { path: PATH, save: async () => Promise.reject(new Error('no engine')), print: async () => {} });
    expect(await saveRecoverySheetPdf(h.deps)).toEqual({ printed: true, fallback: 'no engine' });
    expect(h.log).toEqual(['choose', 'settle', `save ${PATH}`, 'settle', 'print']);
    expect(h.seen[1]?.text).toContain(CODE);
    // One sheet on the page, not the failed save's and the print's.
    expect(h.page.body).toHaveLength(1);
    h.fire('keydown');
    expect(h.page.body).toHaveLength(0);
  });
});
