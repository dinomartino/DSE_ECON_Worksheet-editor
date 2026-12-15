/**
 * The recovery sheet's printed page (k-0858; fixed k-0917, u-p37z): the backup code and what it
 * is for, laid over the page for one print or one PDF, then taken away again. Never the Settings
 * dialog. No React and no `@/` imports, so `scripts/recovery-print-verify.mjs` can load it as is.
 *
 * k-0917, why 1.0.0's PDF came out blank:
 * - The app's print CSS hides everything outside `#print-root` with `visibility: hidden !important`
 *   on `body *` (`globals.css`). The sheet only forced `display`, so it was laid out as one page
 *   and drawn invisible. `RECOVERY_PRINT_CSS` makes the sheet and everything in it visible again.
 * - On macOS the shell's `window.print` resolves once the print panel is up, before anything is
 *   drawn; the sheet was taken away right then. It now stays until the print is over
 *   (`afterprint`, else the first input after the call, as `printJob.tsx` does).
 * - On the desktop, Save as PDF writes the file itself (`savePdf`, the shell's `print_to_pdf`,
 *   no print panel) and falls back to the print panel only if that fails.
 */

export const RECOVERY_PRINT_CLASS = 'econ-recovery-print';

const C = RECOVERY_PRINT_CLASS;

/** Screen: never shown. Print: the only thing on the page, and visible despite `body *`'s hide. */
export const RECOVERY_PRINT_CSS = `@media screen { .${C} { display: none !important; } }
@media print {
  html, body { background: #fff !important; }
  body > *:not(.${C}) { display: none !important; }
  .${C}, .${C} * { visibility: visible !important; }
  .${C} { display: block !important; position: static !important; padding: 24mm 18mm; color: #000 !important; background: #fff !important; font-family: system-ui, -apple-system, "PingFang HK", "Microsoft JhengHei", sans-serif; }
}`;

/** The sheet's words, in the interface language. */
export interface SheetText {
  title: string;
  what: string;
  keep: string;
}

export interface SheetLine {
  tag: 'h1' | 'p';
  text: string;
  style: string;
}

/** What the printed sheet says, top to bottom: title, what it is for, the code, keep it safe. */
export function recoverySheetLines(code: string, text: SheetText): SheetLine[] {
  return [
    { tag: 'h1', text: text.title, style: 'font-size: 18pt; margin: 0 0 8mm;' },
    { tag: 'p', text: text.what, style: 'font-size: 12pt; margin: 0 0 8mm;' },
    {
      tag: 'p',
      text: code,
      style:
        'font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 20pt; letter-spacing: 0.08em; overflow-wrap: anywhere; margin: 0 0 8mm;',
    },
    { tag: 'p', text: text.keep, style: 'font-size: 11pt;' },
  ];
}

/**
 * Lay the sheet over the page (its style in `head`, the sheet last in `body`); returns the take-away,
 * which is safe to call twice. Self-contained (only its arguments), so the verify script can run
 * its source in a browser page.
 */
export function mountRecoverySheet(doc: Pick<Document, 'createElement' | 'head' | 'body'>, lines: SheetLine[], css: string, className: string): () => void {
  const style = doc.createElement('style');
  style.textContent = css;
  const sheet = doc.createElement('div');
  sheet.className = className;
  for (const line of lines) {
    const node = doc.createElement(line.tag);
    node.textContent = line.text;
    node.style.cssText = line.style;
    sheet.append(node);
  }
  doc.head.append(style);
  doc.body.append(sheet);
  let shown = true;
  return () => {
    if (!shown) return;
    shown = false;
    sheet.remove();
    style.remove();
  };
}

/** What a print of the sheet needs from the page. */
export interface SheetPrintDeps {
  /** Show the sheet for print; returns the take-away. */
  mount(): () => void;
  /** Resolves once the sheet is drawn (a frame, and the fonts). */
  settle(): Promise<void>;
  /** The engine's print (`printPage`): on macOS it resolves once the panel is up, not when done. */
  print(): Promise<void>;
  /** Subscribe to a window event; returns the unsubscribe. */
  listen(type: string, handler: () => void): () => void;
}

/**
 * Print the sheet through the print panel. The sheet stays until the print is over: `afterprint`,
 * or else the first input after the call (the panel is modal, so the first input after it is the
 * print finished). Rejects, with the sheet taken away, if the panel cannot open.
 */
export async function printRecoverySheet(deps: SheetPrintDeps): Promise<void> {
  const unmount = deps.mount();
  const offs: Array<() => void> = [];
  const restore = () => {
    offs.splice(0).forEach((off) => off());
    unmount();
  };
  try {
    await deps.settle();
    offs.push(deps.listen('afterprint', restore));
    await deps.print();
  } catch (cause) {
    restore();
    throw cause;
  }
  // Still listening = `afterprint` has not come yet (macOS: the panel is still up).
  if (offs.length > 0) offs.push(deps.listen('pointerdown', restore), deps.listen('keydown', restore));
}

/** What Save as PDF on the desktop needs besides the print. */
export interface SheetPdfDeps extends SheetPrintDeps {
  /** The save dialog; undefined = cancelled. */
  choosePath(): Promise<string | undefined>;
  /** Write the page to `path` as a PDF (`savePdf`), no print panel. */
  savePdf(path: string): Promise<void>;
}

export type SheetPdfOutcome = { saved: string } | { cancelled: true } | { printed: true; fallback: string };

/**
 * Desktop Save as PDF: the save dialog, then the sheet written straight to that file while it is on
 * the page. If the file cannot be written, the print panel instead (its Save as PDF).
 */
export async function saveRecoverySheetPdf(deps: SheetPdfDeps): Promise<SheetPdfOutcome> {
  const path = await deps.choosePath();
  if (!path) return { cancelled: true };
  const unmount = deps.mount();
  let fallback: string;
  try {
    await deps.settle();
    await deps.savePdf(path);
    return { saved: path };
  } catch (cause) {
    fallback = cause instanceof Error ? cause.message : String(cause);
  } finally {
    unmount();
  }
  await printRecoverySheet(deps);
  return { printed: true, fallback };
}

/** An A4 portrait page, one sheet (WebKit can add a blank second page for a sheet a sub-pixel over). */
export const RECOVERY_PDF_PAGE = { widthPt: (210 * 72) / 25.4, heightPt: (297 * 72) / 25.4, landscape: false, pages: 1 } as const;
