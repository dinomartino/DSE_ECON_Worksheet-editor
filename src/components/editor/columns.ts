/**
 * How the editor's columns share the window (u-tctp).
 *
 * The editor is a row of columns: the add rail, the page rail, the page and the side panel.
 * The rails and the panel have fixed widths (76 + 152 + 400 = 628 px), and the page column
 * took what was left. At 678 px (iPad Split View) that was 50 px, and after the column's own
 * 48 px of padding the sheet was fitted to 2 px on screen; at 507 and 393 nothing was left at
 * all and the sheet sat at full size under the panel.
 *
 * The rule now: the page column never gets less than `PAGE_COLUMN_MIN` while a panel could
 * give way. The page rail gives way first (it is a navigation aid), then the side panel. A
 * panel that gives way keeps a `STRIP_WIDTH` strip in the row and opens *over* the page when
 * the teacher asks for it, so opening it never squeezes the sheet again. Where the window is
 * wide enough nothing changes: every panel stays a column, as before.
 *
 * Pure, so the arithmetic is pinned by `columns.test.ts` at every width.
 */

/** The add rail (`AddRail`): always a column, it is how content gets on the page. */
export const ADD_RAIL_WIDTH = 76;
/** The page rail's open width (`PageRail`'s `RAIL_WIDTH_PX` + its border). */
export const PAGE_RAIL_WIDTH = 152;
/** The side panel's width (`Sidebar`). */
export const SIDE_PANEL_WIDTH = 400;
/** A closed or floating panel's strip, holding its Show button. */
export const STRIP_WIDTH = 28;
/**
 * The narrowest page column a panel may leave beside it, padding included: a 300 px column
 * fits an A4 sheet at about a third of its size, still readable. Narrower than that and a
 * panel floats instead. iPad portrait (820) keeps its docked side panel with one page; with
 * several, the page rail floats first and the panel stays.
 */
export const PAGE_COLUMN_MIN = 300;

/** Where a panel is: a column in the row, a closed strip, or a strip with the panel over the page. */
export type PanelPlace = 'none' | 'column' | 'strip' | 'floating';

export interface ColumnsInput {
  /** The window's width in CSS px. */
  window: number;
  /** Whether the add rail is shown (not read-only, not the Marking scheme view). */
  addRail: boolean;
  /** Whether the page rail is shown at all (`showsPageRail`, not the Marking scheme view). */
  pageRail: boolean;
  /** The teacher's choice for the page rail where it fits as a column (open by default). */
  pageRailOpen: boolean;
  /** The teacher's choice for the page rail where it floats (closed by default). */
  pageRailPeek: boolean;
  /** Whether the side panel is shown at all (not read-only). */
  sidePanel: boolean;
  /** The teacher's choice for the side panel where it fits as a column (open by default). */
  sidePanelOpen: boolean;
  /** The teacher's choice for the side panel where it floats (closed by default). */
  sidePanelPeek: boolean;
}

export interface Columns {
  pageRail: PanelPlace;
  sidePanel: PanelPlace;
  /** Whether each panel is a floating one (open or not): its toggle sets the peek flag. */
  pageRailFloats: boolean;
  sidePanelFloats: boolean;
  /** The page column's width, padding included. */
  pageColumn: number;
  /** The width the side panel takes from the row's right: fixed chrome keeps clear of it. */
  rightInset: number;
}

const width = (place: PanelPlace, open: number): number =>
  place === 'column' ? open : place === 'none' ? 0 : STRIP_WIDTH;

export function editorColumns(input: ColumnsInput): Columns {
  const left = input.addRail ? ADD_RAIL_WIDTH : 0;
  let railFloats = false;
  let sideFloats = false;
  const place = (shown: boolean, floats: boolean, open: boolean, peek: boolean): PanelPlace =>
    !shown ? 'none' : floats ? (peek ? 'floating' : 'strip') : open ? 'column' : 'strip';
  const layout = () => {
    const pageRail = place(input.pageRail, railFloats, input.pageRailOpen, input.pageRailPeek);
    const sidePanel = place(input.sidePanel, sideFloats, input.sidePanelOpen, input.sidePanelPeek);
    const right = width(sidePanel, SIDE_PANEL_WIDTH);
    return {
      pageRail,
      sidePanel,
      pageRailFloats: railFloats,
      sidePanelFloats: sideFloats,
      pageColumn: Math.max(0, input.window - left - width(pageRail, PAGE_RAIL_WIDTH) - right),
      rightInset: right,
    };
  };
  let columns = layout();
  // An open page rail gives way first …
  if (columns.pageColumn < PAGE_COLUMN_MIN && columns.pageRail === 'column') {
    railFloats = true;
    columns = layout();
  }
  // … then an open side panel.
  if (columns.pageColumn < PAGE_COLUMN_MIN && columns.sidePanel === 'column') {
    sideFloats = true;
    columns = layout();
  }
  // A panel the teacher closed is a strip already; it floats if it could not open as a
  // column, so its Show button opens it over the page rather than squeezing the sheet.
  if (!railFloats && input.pageRail && !input.pageRailOpen) {
    const opened = editorColumns({ ...input, pageRailOpen: true });
    railFloats = opened.pageRailFloats;
  }
  if (!sideFloats && input.sidePanel && !input.sidePanelOpen) {
    const opened = editorColumns({ ...input, sidePanelOpen: true });
    sideFloats = opened.sidePanelFloats;
  }
  return layout();
}

/**
 * The page's fit-to-width scale (`Preview`): an A4 sheet keeps its true size and is scaled
 * down to the column's content width, never up. A column not laid out yet (0 px, hidden)
 * leaves the sheet at 1 until it is measured.
 */
export function fitScale(available: number, pageWidthPx: number): number {
  return available > 0 && available < pageWidthPx ? available / pageWidthPx : 1;
}
