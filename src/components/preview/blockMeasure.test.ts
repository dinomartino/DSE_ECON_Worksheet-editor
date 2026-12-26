import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { blockReader, type BlockReader } from './blockMeasure';

/**
 * What the page-break probe may remember (k-1131): the inside of a block is read again
 * exactly when it can have moved. A page break taken from a stale read lands in the wrong
 * place, so each way a line can move is a case here. Tests run without a DOM: these are the
 * few properties the reader uses, with a count of how often a block's lines are read. The
 * real thing, against a page measured afresh, is `scripts/typing-redraw-verify.mjs`.
 */

let pending: Array<{ target: unknown }> = [];
let deliver: (records: Array<{ target: unknown }>) => void = () => {};
class FakeObserver {
  constructor(callback: (records: Array<{ target: unknown }>) => void) {
    deliver = callback;
  }
  observe() {}
  disconnect() {}
  takeRecords() {
    return pending.splice(0);
  }
}

function page() {
  const fonts = new EventTarget();
  const defaultView = { devicePixelRatio: 2 };
  const element = (parent: unknown, style = '') => ({
    parentElement: parent,
    className: '',
    lang: '',
    style,
    getAttribute() {
      return this.style;
    },
    ownerDocument: { fonts, defaultView },
  });
  const body = element(null);
  const column = element(body, 'width: 600px');
  const probe = element(column);
  /** A question of two lines, the first ending `split` px down. */
  const block = () => {
    const state = { reads: 0, split: 20 };
    const line = (bottom: () => number) => ({
      dataset: {},
      hasAttribute: () => false,
      getBoundingClientRect: () => ({ bottom: bottom() }),
    });
    const lines = [line(() => state.split), line(() => 100)];
    const item = {
      matches: () => true,
      children: lines,
      getBoundingClientRect: () => {
        state.reads += 1;
        return { top: 0 };
      },
    };
    const node = { parentNode: probe, firstElementChild: item, querySelectorAll: () => [] };
    return { node: node as unknown as HTMLElement, text: { parentNode: { parentNode: node } }, state };
  };
  return { fonts, defaultView, body, column, probe: probe as unknown as HTMLElement, block };
}

describe('the inside of a block on the page-break probe', () => {
  const SIZE = { width: 600, height: 100 };
  let at: ReturnType<typeof page>;
  let typed: ReturnType<ReturnType<typeof page>['block']>;
  let other: typeof typed;
  let reader: BlockReader;
  const measure = (size = SIZE, scale = 1) => {
    reader.begin();
    return [typed, other].map((block) => reader.read(block.node, size, scale).tops);
  };
  const reads = () => [typed.state.reads, other.state.reads];

  beforeEach(() => {
    vi.stubGlobal('MutationObserver', FakeObserver);
    pending = [];
    at = page();
    [typed, other] = [at.block(), at.block()];
    reader = blockReader(at.probe);
    expect(measure()).toEqual([[20, 100], [20, 100]]);
    expect(reads()).toEqual([1, 1]);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is not read again while nothing changed', () => {
    expect(measure()).toEqual([[20, 100], [20, 100]]);
    expect(reads()).toEqual([1, 1]);
  });

  it.each([
    ['still queued when the page is measured', () => pending.push({ target: typed.text })],
    ['already delivered', () => deliver([{ target: typed.text }])],
  ])('is read again, that block only, after a change inside it: %s', (_, change) => {
    // A line moved from one node to the next: the block is as tall as it was.
    typed.state.split = 40;
    change();
    expect(measure()).toEqual([[40, 100], [20, 100]]);
    expect(reads()).toEqual([2, 1]);
  });

  it('passes over a change to a node that is off the page', () => {
    pending.push({ target: { parentNode: null } }, { target: at.probe });
    measure();
    expect(reads()).toEqual([1, 1]);
  });

  it('is read again when the block changed size with no change to its markup', () => {
    measure({ width: 600, height: 120 }); // a picture arrived
    measure({ width: 580, height: 120 });
    measure({ width: 580, height: 120 }, 1.5);
    expect(reads()).toEqual([4, 4]);
  });

  it.each<[string, () => void]>([
    ['the column was restyled', () => (at.column.style = 'width: 600px; font-size: 10pt')],
    ['print preview put its class on the page', () => (at.body.className = 'print-preview')],
    ['the window moved to another screen', () => (at.defaultView.devicePixelRatio = 1)],
    ['a font arrived', () => at.fonts.dispatchEvent(new Event('loadingdone'))],
  ])('is read again, every block, when %s', (_, change) => {
    change();
    measure();
    expect(reads()).toEqual([2, 2]);
    measure();
    expect(reads()).toEqual([2, 2]);
  });

  it('stops listening for fonts when the page goes', () => {
    reader.stop();
    at.fonts.dispatchEvent(new Event('loadingdone'));
    measure();
    expect(reads()).toEqual([1, 1]);
  });
});
