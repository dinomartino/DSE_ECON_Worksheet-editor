import { describe, expect, it } from 'vitest';
import { TOP_MARK_CLASS, TOP_MARK_HEIGHT, TOP_MARK_MIN_FIT, TOP_MARK_REACH_LEFT, TOP_MARK_ROW_CLASS, fitRoom, topMarkShown } from './topMark';

/**
 * A question's top labels sit outside its box, just above its top edge, and cover no text
 * (k-0847, u-j63x). The room measurement itself (text rects on a sheet) is proven in a browser by
 * `scripts/question-top-marks-verify.mjs` on six devices; this pins the arithmetic and the markup
 * that proof relies on.
 */
describe('fitting a top label to the room above the box', () => {
  it('is full size in one blank line between questions (2 px clear of the box, 1 px of the text)', () => {
    expect(fitRoom(TOP_MARK_HEIGHT + 3)).toEqual({ fit: 1, up: 0 });
    expect(fitRoom(16)).toEqual({ fit: 1, up: 1 });
  });

  it('shrinks to fit a smaller room and never reaches past the text above', () => {
    const { fit, up } = fitRoom(12);
    expect(fit).toBeLessThan(1);
    expect(2 + TOP_MARK_HEIGHT * fit + 1).toBeLessThanOrEqual(12);
    expect(up).toBeGreaterThanOrEqual(0);
    expect(up).toBeLessThan(0.5);
  });

  it('leaves the page when the room would make it unreadable', () => {
    expect(topMarkShown(fitRoom(8))).toBe(false);
    expect(topMarkShown(fitRoom(0))).toBe(false);
    expect(fitRoom(0).fit).toBe(0);
    expect(topMarkShown(null)).toBe(true);
    expect(TOP_MARK_MIN_FIT).toBeGreaterThan(0.5);
  });

  it('sizes both labels by the whole width, while the hit area may use the room over its own span', () => {
    // A short line above the label (the question above ends early): the size stays the row's.
    const room = fitRoom(16, TOP_MARK_HEIGHT, 70);
    expect(room.fit).toBe(1);
    expect(room.up).toBe(70 - 3 - TOP_MARK_HEIGHT);
    // A smaller own room than the whole never shrinks it below the whole width's.
    expect(fitRoom(20, TOP_MARK_HEIGHT, 5).up).toBe(fitRoom(20).up);
  });
});

describe('the top labels’ markup', () => {
  const cls = (s: string) => s.split(/\s+/);

  it('sits in a row above the box at its right, which takes no room and lets the pointer through', () => {
    expect(cls(TOP_MARK_ROW_CLASS)).toEqual(expect.arrayContaining(['absolute', 'bottom-full', 'right-1', 'mb-[2px]', 'pointer-events-none']));
    // Never on the box's corners, over the first line (where they used to be).
    for (const inside of ['-top-3', 'top-0', 'left-6', 'left-1']) expect(cls(TOP_MARK_ROW_CLASS)).not.toContain(inside);
  });

  it('has a hit area that reaches down to the box’s edge, never into it', () => {
    expect(cls(TOP_MARK_CLASS)).toContain('before:bottom-[-2px]');
    expect(TOP_MARK_CLASS).not.toMatch(/before:-inset(?!-x)|before:-bottom-|before:bottom-\[-(?!2px)/);
  });

  it('on touch goes up into the free room as far as 44 px needs, and the review mark reaches 44 px wide', () => {
    expect(TOP_MARK_CLASS).toContain('pointer-coarse:before:top-[calc(-1*min(var(--top-up,0px),max(0px,44px*var(--sheet-counter,1)-100%-2px)))]');
    expect(TOP_MARK_REACH_LEFT).toBe('pointer-coarse:before:left-[min(-4px,calc(100%-44px*var(--sheet-counter,1)))]');
    expect(TOP_MARK_CLASS).not.toMatch(/group-hover|(^|\s)hover:(hidden|inline|block|flex)/);
  });
});
