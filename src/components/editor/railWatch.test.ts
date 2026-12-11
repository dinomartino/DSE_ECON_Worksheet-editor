import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchPreview } from './railWatch';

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
  constructor(private readonly callback: () => void) {}
  observe(_root: Node, init: MutationObserverInit) {
    this.init = init;
    FakeObserver.live.push(this);
  }
  disconnect() {
    FakeObserver.live = FakeObserver.live.filter((o) => o !== this);
  }
  /** A change of `kind` to a node somewhere under the observed sheet, never the root itself. */
  static change(kind: Kind) {
    for (const o of FakeObserver.live) if (o.init.subtree && o.init[kind]) o.callback();
  }
}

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
