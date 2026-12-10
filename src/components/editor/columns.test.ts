import { describe, expect, it } from 'vitest';
import {
  ADD_RAIL_WIDTH,
  editorColumns,
  fitScale,
  PAGE_COLUMN_MIN,
  PAGE_RAIL_WIDTH,
  SIDE_PANEL_WIDTH,
  STRIP_WIDTH,
  type ColumnsInput,
} from './columns';
import { MAX_COUNTER_SCALE } from '@/components/preview/PageBreakMarker';

/**
 * The page fits the space it has at every width (u-tctp). At 678 px (iPad Split View) the
 * fixed rails and side panel left the page column 50 px; less its 48 px padding, the A4 sheet
 * was fitted to 2 px on screen. At 507 and 393 nothing was left and the sheet stood at full
 * size under the panel.
 */

/** A4 at 96 dpi, `Preview`'s page width (210 mm × MM_TO_PX). */
const A4 = (210 * 96) / 25.4;
/** The page column's `px-6` (`EditorApp`'s `<main>`). */
const PADDING = 48;
/** The sheet's width on screen in a column, as `Preview` fits it (zoom 100%). */
const sheetOnScreen = (column: number) => fitScale(column - PADDING, A4) * A4;

const editing = (window: number, over: Partial<ColumnsInput> = {}): ColumnsInput => ({
  window,
  addRail: true,
  pageRail: true,
  pageRailOpen: true,
  pageRailPeek: false,
  sidePanel: true,
  sidePanelOpen: true,
  sidePanelPeek: false,
  ...over,
});

describe('the editor columns (u-tctp)', () => {
  it('at 678 px (Split View) the sheet is wide enough to edit, not 2 px', () => {
    const several = editorColumns(editing(678));
    expect(several.sidePanel).toBe('strip');
    expect(several.pageRail).toBe('strip');
    expect(several.pageColumn).toBe(678 - ADD_RAIL_WIDTH - 2 * STRIP_WIDTH);
    expect(sheetOnScreen(several.pageColumn)).toBeGreaterThan(450);

    const onePage = editorColumns(editing(678, { pageRail: false }));
    expect(onePage.sidePanel).toBe('strip');
    expect(onePage.pageColumn).toBe(678 - ADD_RAIL_WIDTH - STRIP_WIDTH);
  });

  it('the old layout at 678 px is the bug this pins: 2 px of sheet', () => {
    const old = 678 - ADD_RAIL_WIDTH - PAGE_RAIL_WIDTH - SIDE_PANEL_WIDTH;
    expect(Math.round(sheetOnScreen(old))).toBe(2);
  });

  it('opening a floating panel lays it over the page: the column keeps its width', () => {
    for (const window of [507, 677, 678, 679, 700]) {
      const closed = editorColumns(editing(window));
      const open = editorColumns(editing(window, { sidePanelPeek: true, pageRailPeek: true }));
      expect(open.sidePanel, `${window}`).toBe('floating');
      expect(open.pageRail, `${window}`).toBe('floating');
      expect(open.pageColumn, `${window}`).toBe(closed.pageColumn);
      expect(open.rightInset, `${window}`).toBe(STRIP_WIDTH);
    }
  });

  it('wide windows are as before: every panel a column', () => {
    for (const window of [1024, 1180, 1440, 1920]) {
      const columns = editorColumns(editing(window));
      expect(columns.pageRail, `${window}`).toBe('column');
      expect(columns.sidePanel, `${window}`).toBe('column');
      expect(columns.pageColumn, `${window}`).toBe(window - ADD_RAIL_WIDTH - PAGE_RAIL_WIDTH - SIDE_PANEL_WIDTH);
      expect(columns.rightInset, `${window}`).toBe(SIDE_PANEL_WIDTH);
    }
  });

  it('iPad portrait (820) keeps the side panel: one page as before, several float the page rail first', () => {
    const onePage = editorColumns(editing(820, { pageRail: false }));
    expect(onePage.sidePanel).toBe('column');
    expect(onePage.pageColumn).toBe(820 - ADD_RAIL_WIDTH - SIDE_PANEL_WIDTH);

    const several = editorColumns(editing(820));
    expect(several.pageRail).toBe('strip');
    expect(several.sidePanel).toBe('column');
    expect(several.pageColumn).toBeGreaterThanOrEqual(PAGE_COLUMN_MIN);
  });

  it('the page column never drops under the minimum while a panel could give way, at any width', () => {
    for (let window = 320; window <= 2000; window += 1) {
      for (const pageRail of [true, false]) {
        const columns = editorColumns(editing(window, { pageRail }));
        const leftAlone = window - ADD_RAIL_WIDTH - (pageRail ? STRIP_WIDTH : 0) - STRIP_WIDTH;
        expect(columns.pageColumn, `${window} ${pageRail}`).toBeGreaterThanOrEqual(Math.min(PAGE_COLUMN_MIN, leftAlone));
        // From the smallest iPhone in use (SE, 375) the sheet is at least 150 px; below, still drawn.
        expect(sheetOnScreen(columns.pageColumn), `${window} ${pageRail}`).toBeGreaterThan(window >= 375 ? 150 : 100);
      }
    }
  });

  it('the sheet grows with the window: never smaller at a wider window', () => {
    for (const pageRail of [true, false]) {
      let last = 0;
      for (let window = 320; window <= 2000; window += 1) {
        const sheet = sheetOnScreen(editorColumns(editing(window, { pageRail })).pageColumn);
        // The step where a panel docks again may take width back, but never below the minimum.
        if (sheet < last) expect(sheet, `${window}`).toBeGreaterThanOrEqual(sheetOnScreen(PAGE_COLUMN_MIN));
        last = sheet;
      }
    }
  });

  it('393 (iPhone) and 507 (Split View 1/3): the sheet fits on screen, scaled, not full size', () => {
    for (const window of [393, 507]) {
      const columns = editorColumns(editing(window));
      expect(columns.sidePanel).toBe('strip');
      const sheet = sheetOnScreen(columns.pageColumn);
      expect(sheet).toBeLessThanOrEqual(columns.pageColumn - PADDING);
      expect(sheet).toBeGreaterThan(200);
    }
  });

  it('a panel the teacher hid stays a strip; showing it docks where it fits, floats where it does not', () => {
    const wide = editorColumns(editing(1440, { sidePanelOpen: false }));
    expect(wide.sidePanel).toBe('strip');
    expect(wide.sidePanelFloats).toBe(false);
    expect(wide.rightInset).toBe(STRIP_WIDTH);
    expect(wide.pageColumn).toBe(1440 - ADD_RAIL_WIDTH - PAGE_RAIL_WIDTH - STRIP_WIDTH);

    const narrow = editorColumns(editing(678, { sidePanelOpen: false }));
    expect(narrow.sidePanelFloats).toBe(true);
    expect(editorColumns(editing(678, { sidePanelOpen: false, sidePanelPeek: true })).sidePanel).toBe('floating');
  });

  it('read-only and the Marking scheme view: no rails or panel take width', () => {
    const readOnly = editorColumns(editing(678, { addRail: false, pageRail: false, sidePanel: false }));
    expect(readOnly.pageColumn).toBe(678);
    expect(readOnly.rightInset).toBe(0);
    const keyView = editorColumns(editing(678, { addRail: false, pageRail: false }));
    expect(keyView.pageColumn).toBe(678 - STRIP_WIDTH);
  });
});

describe('on-page chrome sized against the smallest fitted page', () => {
  it('a page break chip keeps its 44 px targets on every phone from 375 px (MAX_COUNTER_SCALE)', () => {
    for (let window = 375; window <= 2000; window += 1) {
      const scale = fitScale(editorColumns(editing(window)).pageColumn - PADDING, A4);
      expect(scale * MAX_COUNTER_SCALE, `${window}`).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('fitScale', () => {
  it('scales a sheet down to the column, never up', () => {
    expect(fitScale(400, A4)).toBeCloseTo(400 / A4);
    expect(fitScale(A4, A4)).toBe(1);
    expect(fitScale(2000, A4)).toBe(1);
  });

  it('a column not measured yet leaves the sheet at 1', () => {
    expect(fitScale(0, A4)).toBe(1);
  });
});
