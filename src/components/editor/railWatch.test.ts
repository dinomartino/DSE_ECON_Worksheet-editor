import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_REVISIONS, bumpRevisions, revisionOf, watchPreview } from './railWatch';

/**
 * The page rail re-clones its thumbnails when the preview's DOM settles (k-0845). Tests run
 * without a DOM, so this stands in a MutationObserver that delivers what a browser's does:
 * a record only of a kind the observer asked for (DOM § "queue a mutation record": an
 * `attributes` record needs `attributes`, `characterData` needs `characterData`,
 * `childList` needs `childList`; `subtree` decides whether a descendant counts). The
 * real thing, Between 2 then 3 lines in a browser at three widths, is
 * `scripts/rail-refresh-verify.mjs`.
 */

type Kind = 'attributes' | 'characterData' | 'childList';

class FakeObserver {
  static live: FakeObserver[] = [];
  init: MutationObserverInit = {};
  constructor(private readonly callback: (records: Array<{ target: unknown }>) => void) {}
  observe(_root: Node, init: MutationObserverInit) {
    this.init = init;
    FakeObserver.live.push(this);
  }
  disconnect() {
    FakeObserver.live = FakeObserver.live.filter((o) => o !== this);
  }
  /** A change of `kind` to a node somewhere under the observed sheet, never the root itself. */
  static change(kind: Kind, target: unknown = on(0)) {
    for (const o of FakeObserver.live) if (o.init.subtree && o.init[kind]) o.callback([{ target }]);
  }
}

/** An element on sheet `page`; `undefined` is one on no sheet (the stack, or taken out). */
const on = (page: number | undefined) => ({
  nodeType: 1,
  closest: (selector: string) =>
    selector === '[data-page-index]' && page !== undefined ? { getAttribute: () => String(page) } : null,
});
/** The text inside such an element: what a `characterData` record names. */
const textOn = (page: number) => ({ nodeType: 3, parentElement: on(page) });

const SETTLE = 200;

describe('the page rail re-clones after every kind of change to a sheet', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeObserver.live = [];
    vi.stubGlobal('MutationObserver', FakeObserver);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const started = () => {
    const onSettle = vi.fn();
    const stop = watchPreview({} as Node, SETTLE, onSettle);
    vi.advanceTimersByTime(SETTLE);
    expect(onSettle).toHaveBeenCalledTimes(1); // the first paint
    return { onSettle, stop };
  };

  it.each<[Kind, string]>([
    ['childList', 'content moved to another sheet'],
    ['characterData', 'a retyped title'],
    // Between 2 lines → 3 lines: one gap carrier's inline margin-top, no node added, no text.
    ['attributes', 'a gap carrier restyled in place'],
  ])('%s (%s)', (kind) => {
    const { onSettle } = started();
    FakeObserver.change(kind);
    vi.advanceTimersByTime(SETTLE);
    expect(onSettle).toHaveBeenCalledTimes(2);
  });

  it('the second restyle in a session refreshes too, not only the one that reflowed', () => {
    const { onSettle } = started();
    FakeObserver.change('childList'); // Between 2: content reflows
    vi.advanceTimersByTime(SETTLE);
    FakeObserver.change('attributes'); // Between 3: style only
    vi.advanceTimersByTime(SETTLE);
    expect(onSettle).toHaveBeenCalledTimes(3);
  });

  it('waits for the burst to end, then clones once', () => {
    const { onSettle } = started();
    for (let i = 0; i < 5; i += 1) {
      FakeObserver.change('childList');
      vi.advanceTimersByTime(SETTLE / 2);
    }
    expect(onSettle).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(SETTLE);
    expect(onSettle).toHaveBeenCalledTimes(2);
  });

  it('stops watching once stopped', () => {
    const { onSettle, stop } = started();
    stop();
    FakeObserver.change('attributes');
    vi.advanceTimersByTime(SETTLE * 2);
    expect(onSettle).toHaveBeenCalledTimes(1);
  });
});

describe('only the sheets that changed are named (k-1018)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeObserver.live = [];
    vi.stubGlobal('MutationObserver', FakeObserver);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  /** What each settle after `changes` named, the first paint included. */
  const settles = (...bursts: Array<() => void>) => {
    const named: unknown[] = [];
    watchPreview({} as Node, SETTLE, (changed) => named.push(changed === 'all' ? 'all' : [...changed].sort((a, b) => a - b)));
    vi.advanceTimersByTime(SETTLE);
    for (const burst of bursts) {
      burst();
      vi.advanceTimersByTime(SETTLE);
    }
    return named;
  };

  it('the first paint is every sheet, then each pause names its own, the cover (-1) too', () => {
    expect(
      settles(
        () => FakeObserver.change('characterData', textOn(3)),
        () => {
          FakeObserver.change('childList', on(3));
          FakeObserver.change('attributes', on(4));
          FakeObserver.change('attributes', on(3));
        },
        () => FakeObserver.change('attributes', on(-1)),
      ),
    ).toEqual(['all', [3], [3, 4], [-1]]);
  });

  it('a change on no sheet is every sheet, and the next pause is back to its own', () => {
    expect(
      settles(
        () => {
          FakeObserver.change('characterData', textOn(2));
          FakeObserver.change('childList', on(undefined)); // a page added to the stack
        },
        () => FakeObserver.change('characterData', textOn(2)),
      ),
    ).toEqual(['all', 'all', [2]]);
  });

  it('a sheet goes stale exactly when it is named, or all are', () => {
    const one = bumpRevisions(NO_REVISIONS, new Set([2]));
    const both = bumpRevisions(one, 'all');
    const again = bumpRevisions(both, new Set([2, 5]));
    const seen = (page: number) => [NO_REVISIONS, one, both, again].map((r) => revisionOf(r, page));
    expect(seen(2)).toEqual([0, 1, 2, 3]);
    expect(seen(1)).toEqual([0, 0, 1, 1]);
    expect(seen(5)).toEqual([0, 0, 1, 2]);
  });
});
