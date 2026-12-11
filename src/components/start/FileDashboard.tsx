'use client';

import { useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { IconButton, Segmented } from '@/components/ui';
import { Menu, type MenuItem } from '@/components/ui/Menu';
import { FittedName } from '@/components/ui/FittedName';
import { NameTip, useNameTip } from './NameTip';
import { FolderIcon, PlusIcon, SetIcon, SheetIcon, TrashIcon } from '@/components/ui/icons';
import { isDesktop, revealLabel } from '@/platform';
import {
  canJoinASet,
  folderCounts,
  folderOf,
  sortedFolders,
  summaryRole,
  summarySet,
  type Folder,
  type FolderState,
  type SetGroup,
  type WorksheetSummary,
} from '@/storage';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage, useMessages, useUiLanguage } from '@/i18n/language';
import type { BankRow } from '@/library/types';
import { PageThumbnail } from './PageThumbnail';
import { DASHBOARD_MESSAGES } from './screen.messages';
import { SET_MESSAGES } from './sets.messages';
import {
  cardMarks,
  dashboardEntries,
  DEFAULT_QUERY,
  documentCount,
  isFiltered,
  questionHits,
  readDashboardView,
  relativeTime,
  scopedSummaries,
  visibleSummaries,
  writeDashboardView,
  type DashboardEntry,
  type DashboardQuery,
  type DashboardView,
  type KindFilter,
  type QuestionHit,
  type SortOrder,
} from './dashboard';
import { dropTargetValue, type DropTarget } from './dashboardDrag';
import { useDocumentDrag, type SourceProps } from './useDocumentDrag';

/** What a saved document offers besides opening it. The screen owns the doing. */
export interface DocumentActions {
  open: (summary: WorksheetSummary) => void;
  rename: (summary: WorksheetSummary) => void;
  duplicate: (summary: WorksheetSummary) => void;
  download: (summary: WorksheetSummary) => void;
  /** Desktop only: show the stored file in Finder/Explorer. */
  reveal?: (summary: WorksheetSummary) => void;
  /** File it into a folder (or back to none), through a picker. */
  move?: (summary: WorksheetSummary) => void;
  remove: (summary: WorksheetSummary) => void;
  /** Paper sets (k-0299): offered on an exam paper in no set. */
  makeSet?: (summary: WorksheetSummary) => void;
  /** Offered beside Make a set… once any set exists. */
  addToSet?: (summary: WorksheetSummary) => void;
  /** Offered on a paper in a set. */
  leaveSet?: (summary: WorksheetSummary) => void;
}

/** A set frame's own ⋯ menu (k-0299). The screen owns the dialogs and the doing. */
export interface SetActions {
  /** Set details… (k-0299 step B): its name and the details kept in step across its papers. */
  details: (group: SetGroup) => void;
  addPapers: (group: SetGroup) => void;
  /** Duplicate set… (step C): every paper copied into a new set. */
  duplicate: (group: SetGroup) => void;
  ungroup: (group: SetGroup) => void;
}

/** The folder list's own actions. The screen owns the dialogs and the doing. */
export interface FolderActions {
  create: () => void;
  rename: (folder: Folder) => void;
  remove: (folder: Folder) => void;
  /** A card dropped on a folder, or on All documents (`undefined`: out of any folder). */
  drop: (docId: string, folderId: string | undefined) => void;
}

/**
 * The desk side of the start screen: every saved document, findable.
 *
 * A grid of first pages by default — a teacher recognises a worksheet by its shape on
 * the paper faster than by a title they typed weeks ago — with the older ledger kept as
 * a denser list view for long archives. Search, kind and order narrow the same index;
 * none of them is stored with a document.
 */
export function FileDashboard({
  summaries,
  loaded,
  actions,
  trashCount = 0,
  onShowTrash,
  backupItems = [],
  folders,
  folderId,
  onFolderChange,
  folderActions,
  settings,
  welcome,
  questionRows,
  setActions,
}: {
  summaries: WorksheetSummary[];
  loaded: boolean;
  actions: DocumentActions;
  /** Folders and assignments; absent means no folder UI at all. */
  folders?: FolderState;
  /** The open folder; `undefined` is All documents. */
  folderId?: string;
  onFolderChange?: (folderId: string | undefined) => void;
  folderActions?: FolderActions;
  /** The Trash icon beside the count; its badge shows how many are in it. */
  trashCount?: number;
  onShowTrash?: () => void;
  /** Actions over every saved document (backup, restore, folders) behind one ⋯ menu. */
  backupItems?: MenuItem[];
  /** The app's Settings gear, last in the header row: the screen's top-right corner. */
  settings?: ReactNode;
  /** Shown in place of the list while nothing is saved (the start screen's `WelcomeDesk`). */
  welcome?: ReactNode;
  /** The 題庫 index's rows (`useBank`), so search also finds words inside questions. */
  questionRows?: readonly BankRow[];
  /** A set frame's menu; absent shows sets without one. */
  setActions?: SetActions;
}) {
  const m = useMessages(DASHBOARD_MESSAGES);
  const [query, setQuery] = useState<DashboardQuery>(DEFAULT_QUERY);
  // Lazy initialiser: `EditorHost` renders the start screen only after hydration, so
  // reading storage on the first render cannot mismatch the prerendered tree.
  const [view, setView] = useState<DashboardView>(readDashboardView);
  // A folder that has gone (deleted here, or in another tab) is All documents.
  const openFolder =
    folders && folderId !== undefined ? folders.folders.find((f) => f.id === folderId) : undefined;
  const scope = useMemo(
    () => (folders ? { folderId: openFolder?.id, folders } : undefined),
    [folders, openFolder],
  );
  const inScope = useMemo(() => scopedSummaries(summaries, scope), [summaries, scope]);
  // Question text is searched a beat behind the typing, so a long archive never lags a key.
  const lang = useUiLanguage();
  const deferredSearch = useDeferredValue(query.search);
  const hits = useMemo(() => questionHits(questionRows, deferredSearch, lang), [questionRows, deferredSearch, lang]);
  const shown = useMemo(
    () => visibleSummaries(summaries, query, scope, hits),
    [summaries, query, scope, hits],
  );
  // Paper sets are framed as one unit (k-0299, `dashboardEntries`).
  const entries = useMemo(() => dashboardEntries(shown, inScope, summaries), [shown, inScope, summaries]);
  const setsExist = useMemo(() => summaries.some((row) => summarySet(row) !== undefined), [summaries]);
  // A card says where its match is only when its name does not already say so.
  const needle = query.search.trim().toLocaleLowerCase();
  const hitFor = (summary: WorksheetSummary) =>
    needle && !summary.title.toLocaleLowerCase().includes(needle) ? hits.get(summary.id) : undefined;
  const showFolders = !!folders && !!folderActions && loaded && summaries.length > 0;
  // In All documents a card says which folder it is in; inside a folder that is noise.
  const folderLabel = (summary: WorksheetSummary) =>
    folders && !openFolder ? folderOf(folders, summary.id)?.name : undefined;

  // Pointer events, not HTML5 drag-and-drop (`dashboardDrag.ts`).
  const drag = useDocumentDrag(showFolders ? folderActions?.drop : undefined);
  const dragProps = (summary: WorksheetSummary) => drag.sourceProps(summary.id, summary.title);

  // The grid rises in once, when the desk first shows its documents — not on every
  // filter, sort or folder change, where cards arriving would read as cards moving.
  const listShown = loaded && summaries.length > 0;
  const [intro, setIntro] = useState(true);
  useEffect(() => {
    if (!listShown || !intro) return;
    const timer = window.setTimeout(() => setIntro(false), INTRO_MS);
    return () => window.clearTimeout(timer);
  }, [listShown, intro]);

  const chooseView = (next: DashboardView) => {
    setView(next);
    writeDashboardView(next);
  };

  // Every saved name, so a shortened one keeps the words it does not share (k-0762).
  const names = useMemo(() => summaries.map((row) => row.title), [summaries]);

  return (
    <div className="mx-auto max-w-5xl">
      {/* One row at every width: the label is what gives, so the gear keeps its corner. */}
      <div className="flex items-center justify-between gap-x-4">
        <h2 className="min-w-0 truncate text-[11px] font-semibold uppercase tracking-[0.09em] text-ink-subtle">
          {isDesktop() ? m.savedDesktop : m.savedWeb}
        </h2>
        {/* The saved documents' own tools sit with them: the count, the Trash, and the
            rare all-document actions behind ⋯ — never as a column of links. */}
        <span className="flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-ink-subtle">
          {summaries.length > 0 && (
            <span className="mr-2">
              {shown.length === inScope.length
                ? documentCount(inScope)
                : m.shownOf(shown.length, documentCount(inScope))}
            </span>
          )}
          {onShowTrash && (
            <IconButton
              label={trashCount > 0 ? m.trashN(trashCount) : m.trash}
              onClick={onShowTrash}
              className="relative"
            >
              <TrashIcon />
              {trashCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 min-w-[15px] rounded-full bg-ink-muted px-1 text-center text-[9.5px] font-semibold leading-[15px] text-surface">
                  {trashCount}
                </span>
              )}
            </IconButton>
          )}
          {backupItems.length > 0 && (
            <Menu label={m.backupMenu} items={backupItems} />
          )}
          {settings}
        </span>
      </div>

      {/* The folder column needs `xl`: beside it at 1024 the list was a 288px strip, one
          card wide, and its controls wrapped. Narrower, the folders are a row of chips. */}
      <div className={showFolders ? 'mt-4 flex flex-col gap-x-8 gap-y-3 xl:flex-row' : ''}>
        {showFolders && folders && folderActions && (
          <FolderNav
            folders={folders}
            summaries={summaries}
            openId={openFolder?.id}
            onOpen={(id) => onFolderChange?.(id)}
            actions={folderActions}
            over={drag.over}
          />
        )}
        <div className="min-w-0 flex-1">
          {/* The controls only appear once there is something to control; on an empty
              desk they would be four inert widgets around a sentence. */}
          {loaded && summaries.length > 0 && (
            // One row from 1024 up: order and view are icon toggles, named by aria-label
            // and tooltip, so the words go to the kind filter, which needs them.
            <div className={`${showFolders ? '' : 'mt-4 '}flex flex-wrap items-center gap-x-2 gap-y-2`}>
              <label className="relative min-w-[140px] flex-1">
                <span className="sr-only">{m.searchDocs}</span>
                <input
                  type="search"
                  value={query.search}
                  placeholder={m.searchPlaceholder}
                  onChange={(event) => setQuery((q) => ({ ...q, search: event.target.value }))}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape' && query.search) {
                      event.stopPropagation();
                      setQuery((q) => ({ ...q, search: '' }));
                    }
                  }}
                  className="h-8 w-full rounded-lg border border-line bg-surface pl-8 pr-2.5 text-[12.5px] text-ink outline-none transition-colors placeholder:text-ink-subtle focus:border-accent focus:ring-2 focus:ring-accent/25"
                />
                <SearchGlyph />
              </label>
              <Segmented<KindFilter>
                label={m.kindOfDocument}
                value={query.kind}
                onChange={(kind) => setQuery((q) => ({ ...q, kind }))}
                options={[
                  { value: 'all', label: m.all },
                  { value: 'worksheet', label: m.worksheets },
                  { value: 'mock', label: m.mockPapers },
                ]}
              />
              <span aria-hidden className="h-4 w-px bg-line" />
              <IconChoice<SortOrder>
                label={m.order}
                value={query.sort}
                onChange={(sort) => setQuery((q) => ({ ...q, sort }))}
                options={[
                  { value: 'recent', label: m.recent, title: m.recentTitle, icon: <ClockGlyph /> },
                  { value: 'name', label: 'A–Z', title: m.nameTitle, icon: <AzGlyph /> },
                ]}
              />
              <span aria-hidden className="h-4 w-px bg-line" />
              <IconChoice<DashboardView>
                label={m.view}
                value={view}
                onChange={chooseView}
                options={[
                  { value: 'grid', label: m.pages, title: m.pagesTitle, icon: <GridGlyph /> },
                  { value: 'list', label: m.list, title: m.listTitle, icon: <RowsGlyph /> },
                ]}
              />
            </div>
          )}

          {/* Four states, each said plainly. "Still reading storage" must not flash an empty
              list — that reads as lost work — and "nothing matches" must not read as
              "nothing saved". */}
          {!loaded ? (
            <p className="mt-5 text-[12px] text-ink-subtle">{m.reading}</p>
          ) : summaries.length === 0 ? (
            welcome ?? <div className="zone-light mt-4 rounded-xl border border-line bg-surface px-6 py-10">
              <p className="max-w-md text-[13px] leading-relaxed text-ink-muted">
                {m.nothingSaved(isDesktop())}
              </p>
            </div>
          ) : openFolder && inScope.length === 0 ? (
            <div className="mt-5 rounded-xl border border-dashed border-line-strong px-6 py-8">
              <p className="max-w-md text-[13px] leading-relaxed text-ink-muted">
                {m.folderEmpty(openFolder.name || m.untitledFolder)}
              </p>
            </div>
          ) : shown.length === 0 ? (
            <div className="mt-6 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <p className="text-[13px] text-ink-muted">{m.noMatch}</p>
              {isFiltered(query) && (
                <button
                  type="button"
                  onClick={() => setQuery((q) => ({ ...DEFAULT_QUERY, sort: q.sort }))}
                  className="cursor-pointer text-[12px] font-medium text-accent-ink underline decoration-line-strong underline-offset-4 transition-[text-decoration-color] duration-150 ease-out-soft hover:decoration-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {m.clearFilters}
                </button>
              )}
            </div>
          ) : view === 'grid' ? (
            // Fixed-width tracks: one card is the same size as one of many, at any width.
            // 168px keeps three across at 1024 and beside the folders at 1280. On a phone
            // the cards share the width two across instead.
            <ul className={GRID}>
              {withPositions(entries).map(({ entry, first }) => {
                const card = (summary: WorksheetSummary, index: number, inSet: boolean) => (
                  <DocumentCard
                    key={summary.id}
                    summary={summary}
                    names={names}
                    actions={actions}
                    setsExist={setsExist}
                    inSet={inSet}
                    folder={folderLabel(summary)}
                    hit={hitFor(summary)}
                    drag={dragProps(summary)}
                    dragging={drag.draggingId === summary.id}
                    enter={intro ? index : undefined}
                  />
                );
                if (entry.kind === 'doc') return card(entry.summary, first, false);
                return (
                  <SetFrame key={`set:${entry.group.id}`} entry={entry} actions={setActions} enter={intro ? first : undefined}>
                    <ul className={GRID_IN_SET}>
                      {entry.members.map((summary, index) => card(summary, first + index, true))}
                    </ul>
                  </SetFrame>
                );
              })}
            </ul>
          ) : (
            <ul className="zone-light mt-5 overflow-hidden rounded-xl border border-line bg-surface">
              {withPositions(entries).map(({ entry, first }) => {
                const row = (summary: WorksheetSummary, index: number, inSet: boolean) => (
                  <SavedRow
                    key={summary.id}
                    summary={summary}
                    names={names}
                    actions={actions}
                    setsExist={setsExist}
                    inSet={inSet}
                    folder={folderLabel(summary)}
                    hit={hitFor(summary)}
                    drag={dragProps(summary)}
                    dragging={drag.draggingId === summary.id}
                    enter={intro ? index : undefined}
                  />
                );
                if (entry.kind === 'doc') return row(entry.summary, first, false);
                return (
                  <SetRows key={`set:${entry.group.id}`} entry={entry} actions={setActions} enter={intro ? first : undefined}>
                    {entry.members.map((summary, index) => row(summary, first + index, true))}
                  </SetRows>
                );
              })}
            </ul>
          )}
        </div>
      </div>
      {drag.ghost}
    </div>
  );
}

/**
 * The folder list: All documents, then each folder by name, with counts. Each row is a
 * drop target for a dragged card (`data-folder-drop`, found under the pointer). A folder's ⋯ stays in the layout and is revealed by
 * opacity, never display, so reaching for it cannot move the row.
 */
function FolderNav({
  folders,
  summaries,
  openId,
  onOpen,
  actions,
  over,
}: {
  folders: FolderState;
  summaries: WorksheetSummary[];
  openId: string | undefined;
  onOpen: (folderId: string | undefined) => void;
  actions: FolderActions;
  /** The row a dragged document is over. */
  over: DropTarget | null;
}) {
  const counts = useMemo(
    () => folderCounts(folders, summaries.map((summary) => summary.id)),
    [folders, summaries],
  );
  const list = sortedFolders(folders);
  const m = useMessages(DASHBOARD_MESSAGES);
  return (
    <nav aria-label={m.folders} className="shrink-0 xl:w-52">
      {/* As a row of chips (below `xl`) the + stays by its label, not across the pane. */}
      <div className="flex items-center gap-1 pb-1 pl-2 xl:justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-[0.09em] text-ink-subtle">
          {m.folders}
        </span>
        <IconButton label={m.newFolder} onClick={actions.create}>
          <PlusIcon size={14} />
        </IconButton>
      </div>
      <ul className="flex flex-wrap gap-1 xl:flex-col xl:flex-nowrap xl:gap-0.5">
        <FolderRow
          name={m.allDocuments}
          count={summaries.length}
          active={openId === undefined}
          onOpen={() => onOpen(undefined)}
          dropValue={dropTargetValue(undefined)}
          over={over !== null && over.folderId === undefined}
        />
        {list.map((folder) => (
          <FolderRow
            key={folder.id}
            name={folder.name || m.untitledFolder}
            count={counts.get(folder.id) ?? 0}
            active={openId === folder.id}
            folder
            onOpen={() => onOpen(folder.id)}
            dropValue={dropTargetValue(folder.id)}
            over={over?.folderId === folder.id}
            menu={[
              { label: m.renameEllipsis, onSelect: () => actions.rename(folder) },
              {
                label: m.deleteFolder,
                danger: true,
                separated: true,
                onSelect: () => actions.remove(folder),
              },
            ]}
          />
        ))}
      </ul>
      {list.length === 0 && (
        <p className="mt-2 hidden pl-2 text-[11px] leading-snug text-ink-subtle xl:block">
          {m.folderHelp}
        </p>
      )}
    </nav>
  );
}

function FolderRow({
  name,
  count,
  active,
  folder = false,
  onOpen,
  dropValue,
  over,
  menu,
}: {
  name: string;
  count: number;
  active: boolean;
  folder?: boolean;
  onOpen: () => void;
  dropValue: string;
  over: boolean;
  menu?: MenuItem[];
}) {
  const m = useMessages(DASHBOARD_MESSAGES);
  return (
    <li
      data-folder-drop={dropValue}
      // The drop ring eases in with the fill; it is not the focus ring (that is the
      // button's own, and appears instantly).
      className={`group relative flex min-w-0 items-center rounded-lg transition-[background-color,box-shadow] duration-150 ease-out-soft xl:w-full ${
        over
          ? 'bg-accent-soft ring-2 ring-inset ring-accent'
          : active
            ? 'bg-surface-hover'
            : 'hover:bg-surface-hover'
      }`}
    >
      <button
        type="button"
        onClick={onOpen}
        aria-current={active ? 'true' : undefined}
        className={`flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg py-1.5 pl-2 pr-1 text-left text-[12.5px] transition-colors duration-150 ease-out-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${
          active ? 'font-medium text-ink' : 'text-ink-muted hover:text-ink'
        }`}
      >
        <span
          className={`transition-colors duration-150 ease-out-soft ${active ? 'text-ink' : 'text-ink-subtle'}`}
        >
          {folder ? <FolderIcon size={15} /> : <SheetIcon size={15} />}
        </span>
        {/* Two lines before it clips: at one line a 中文 name ("中六 Mock 2026-27") lost its
            year, the part that tells this term's folder from last term's. Full name in the tooltip. */}
        <span className="line-clamp-2 min-w-0 flex-1 break-words leading-snug" title={name}>
          {name}
        </span>
        <span className="shrink-0 text-[11px] tabular-nums text-ink-subtle">{count}</span>
      </button>
      {menu && (
        <span
          className={`transition-opacity duration-150 ease-out-soft group-hover:opacity-100 pointer-coarse:opacity-100 group-focus-within:opacity-100 ${
            active ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <Menu label={m.folderActions(name)} items={menu} />
        </span>
      )}
      {/* The ⋯'s width, so every count sits in one column. */}
      {!menu && <span aria-hidden className="w-7 shrink-0" />}
    </li>
  );
}

/** Entrance stagger: 16ms a card, capped at the seventh, so the last starts by ~100ms. */
const STAGGER_MS = 16;
const STAGGER_CAP = 6;
/** Longer than the last card's delay plus its rise; then the entrance class is dropped. */
const INTRO_MS = 450;

/** The first-mount rise for the card or row at `index`; nothing once the intro is over. */
function entrance(index: number | undefined): { className: string; style?: CSSProperties } {
  if (index === undefined) return { className: '' };
  return {
    className: 'animate-slide-up-in',
    style: { animationDelay: `${Math.min(index, STAGGER_CAP) * STAGGER_MS}ms` },
  };
}

/** The overflow menu both views share, so a card and a row can never offer different things. */
function menuItems(summary: WorksheetSummary, actions: DocumentActions, setsExist: boolean): MenuItem[] {
  const m = resolveMessages(DASHBOARD_MESSAGES, uiLanguage());
  const sm = resolveMessages(SET_MESSAGES, uiLanguage());
  const items: MenuItem[] = [
    { label: m.open, onSelect: () => actions.open(summary) },
    { label: m.renameEllipsis, onSelect: () => actions.rename(summary) },
    { label: m.duplicate, onSelect: () => actions.duplicate(summary) },
    // Desktop gets a save sheet and a real destination; the web gets a download.
    {
      label: isDesktop() ? m.saveJson : m.downloadJson,
      onSelect: () => actions.download(summary),
    },
  ];
  if (actions.move) {
    const move = actions.move;
    items.push({ label: m.moveToFolder, onSelect: () => move(summary) });
  }
  // Sets after folders: filing first, then which exam it belongs to (k-0299).
  const { makeSet, addToSet, leaveSet } = actions;
  if (summarySet(summary)) {
    if (leaveSet) items.push({ label: sm.leaveSet, onSelect: () => leaveSet(summary) });
  } else if (canJoinASet(summary)) {
    if (makeSet) items.push({ label: sm.makeSet, onSelect: () => makeSet(summary) });
    if (addToSet && setsExist) items.push({ label: sm.addToSet, onSelect: () => addToSet(summary) });
  }
  if (actions.reveal) {
    const reveal = actions.reveal;
    items.push({ label: revealLabel(), onSelect: () => reveal(summary) });
  }
  items.push({
    label: m.moveToTrash,
    onSelect: () => actions.remove(summary),
    danger: true,
    separated: true,
  });
  return items;
}

/**
 * The kind leads the facts line: it distinguishes two similarly named documents.
 * Carried by weight and ink, never the accent — blue in this system means
 * link/focus/selection, and a label that cannot be clicked must not wear it.
 */
function KindAndCount({ summary, inSet }: { summary: WorksheetSummary; inSet?: boolean }) {
  const m = useMessages(DASHBOARD_MESSAGES);
  const role = useRoleLabel(summary, inSet);
  const sm = useMessages(SET_MESSAGES);
  const marks = cardMarks(summary);
  if (summary.kind === 'bank') {
    return (
      <>
        <span className="text-ink-subtle">{m.questionBank}</span>
        {summary.questionCount !== undefined && <> · {m.questions(summary.questionCount)}</>}
      </>
    );
  }
  return (
    <>
      <span className={summary.hasCover ? 'font-semibold text-ink-muted' : 'text-ink-subtle'}>
        {role ?? (summary.hasCover ? m.mockPaper : m.worksheet)}
      </span>
      {inSet && summary.questionCount === 0 ? (
        <> · <span className="font-medium text-ink-muted">{sm.blankPaper}</span></>
      ) : (
        summary.questionCount !== undefined && <> · {m.questions(summary.questionCount)}</>
      )}
      {marks !== undefined && <> · {m.marks(marks)}</>}
    </>
  );
}

/**
 * "Q4 · …the price **elasticity** of demand…" — which question a search found, under a
 * card whose name does not explain the match. The matched words carry weight, not colour.
 */
function HitLine({ hit, className }: { hit: QuestionHit; className: string }) {
  const m = useMessages(DASHBOARD_MESSAGES);
  const where = hit.number !== undefined ? m.foundIn(hit.number) : m.foundInQuestion;
  const { snippet } = hit;
  return (
    <span className={className}>
      <span className="font-medium text-ink-muted">{where}</span>
      {snippet && (
        <>
          {' · '}
          {snippet.before}
          {snippet.hit && <mark className="bg-transparent font-semibold text-ink">{snippet.hit}</mark>}
          {snippet.after}
        </>
      )}
    </span>
  );
}

/**
 * One saved document as its first page.
 *
 * The whole card is one button — paper and title together — so the target is as large
 * as the thing being recognised. The menu sits beside the title rather than floating
 * over the paper: it is always visible (no hover-only reveal to chase on a trackpad)
 * and it stays inside the card's own box.
 */
function DocumentCard({
  summary,
  names,
  actions,
  setsExist = false,
  inSet = false,
  folder,
  hit,
  drag,
  dragging,
  enter,
}: {
  summary: WorksheetSummary;
  /** Every saved name: a shortened name keeps the words it does not share (k-0762). */
  names?: readonly string[];
  actions: DocumentActions;
  /** Whether any set exists, so the menu offers Add to set…. */
  setsExist?: boolean;
  /** Shown inside its set's frame: the kind line names the paper (Paper 1, Paper 2). */
  inSet?: boolean;
  /** The folder it is filed in, shown in All documents only. */
  folder?: string;
  /** The question a search found in it, when its name does not explain the match. */
  hit?: QuestionHit;
  /** Pointer handlers that drag it onto a folder; absent when there are no folders. */
  drag?: SourceProps;
  dragging?: boolean;
  /** Its place in the first-mount entrance; absent once that has played. */
  enter?: number;
}) {
  const m = useMessages(DASHBOARD_MESSAGES);
  const rise = entrance(enter);
  const isBank = summary.kind === 'bank';
  const marks = cardMarks(summary);
  const role = useRoleLabel(summary, inSet);
  const sm = useMessages(SET_MESSAGES);
  // The whole name on hover (when shortened) or a long-press (k-0762, u-08p1).
  const [cut, setCut] = useState(false);
  const tip = useNameTip(cut);
  const coverRef = useRef<HTMLSpanElement>(null);
  return (
    <li
      className={`group relative min-w-0 transition-opacity duration-150 ease-out-soft ${dragging ? 'opacity-40' : ''} ${rise.className}`}
      style={rise.style}
      {...drag}
    >
      <button
        type="button"
        onClick={() => actions.open(summary)}
        aria-label={m.openTitle(summary.title)}
        {...tip.handlers}
        // No text selection or iOS callout on a long-press: that press shows the name.
        className="group/open block w-full cursor-pointer select-none rounded-lg text-left [-webkit-touch-callout:none] focus-visible:outline-none"
      >
        {/* Hover is colour only: the accent ring fades in, the paper stays put. The
            focus ring (a box-shadow) appears at once. */}
        <span
          ref={coverRef}
          className="relative block transition-transform duration-[180ms] ease-out-soft group-active/open:scale-[0.985] group-active/open:duration-100"
        >
          <span className="relative block overflow-hidden rounded-[3px] shadow-[0_1px_2px_rgba(0,0,0,0.18),0_4px_14px_rgba(0,0,0,0.14)] ring-1 ring-black/5 group-focus-within:ring-2 group-focus-within:ring-accent">
            <PageThumbnail id={summary.id} updatedAt={summary.updatedAt} />
          </span>
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-[3px] opacity-0 ring-2 ring-accent transition-opacity duration-[180ms] ease-out-soft group-hover:opacity-100"
          />
        </span>
        <span className="mt-2.5 block pr-9">
          {/* Two lines for the name before it clips: at card width one line cut most
              real titles ("Unit 3 — Demand and…") to the words they all share. */}
          {/* Shortened in the middle when even two lines are not enough (k-0762): a school's
              papers share their start, so the end is what tells them apart. */}
          <FittedName
            text={summary.title}
            others={names}
            lines={2}
            titleWhenCut={false}
            onCut={setCut}
            className="line-clamp-2 text-[13px] font-medium leading-snug text-ink transition-colors duration-150 ease-out-soft group-hover:text-accent-ink"
          />
          <span className="mt-1 block truncate text-[11px] leading-tight text-ink-subtle">
            {isBank ? (
              // A bank's count is its kind line: "Question bank · 12 questions".
              `${m.questionBank}${summary.questionCount !== undefined ? ` · ${m.questions(summary.questionCount)}` : ''}`
            ) : (
              <span className={summary.hasCover ? 'font-semibold text-ink-muted' : undefined}>
                {role ?? (summary.hasCover ? m.mockPaper : m.worksheet)}
              </span>
            )}
          </span>
          {/* Its own line: beside "Mock exam paper" at card width the name clipped to "M…". */}
          {folder && (
            <span className="mt-0.5 block truncate text-[11px] leading-tight text-ink-subtle">
              <FolderIcon size={11} className="mr-1 inline-block align-[-1px]" />
              {folder}
            </span>
          )}
          {/* With marks the count takes its own line and the date the next: "12 questions ·
              48 marks · 3 days ago" clips at card width, and so does the kind beside marks. */}
          {marks !== undefined ? (
            <>
              <span className="mt-0.5 block truncate text-[11px] tabular-nums leading-tight text-ink-subtle">
                {summary.questionCount !== undefined && `${m.questions(summary.questionCount)} · `}
                {m.marks(marks)}
              </span>
              <span className="mt-0.5 block truncate text-[11px] tabular-nums leading-tight text-ink-subtle">
                {relativeTime(summary.updatedAt)}
              </span>
            </>
          ) : (
            <span className="mt-0.5 block truncate text-[11px] tabular-nums leading-tight text-ink-subtle">
              {/* A set's paper with nothing in it yet (a new mock set's placeholder, k-0311)
                  says so in words, not as "0 questions". */}
              {inSet && summary.questionCount === 0 ? (
                <span data-blank-paper className="font-medium text-ink-muted">{`${sm.blankPaper} · `}</span>
              ) : (
                !isBank && summary.questionCount !== undefined && `${m.questions(summary.questionCount)} · `
              )}
              {relativeTime(summary.updatedAt)}
            </span>
          )}
          {hit && <HitLine hit={hit} className="mt-1 line-clamp-2 text-[11px] leading-snug text-ink-subtle" />}
        </span>
      </button>
      <NameTip text={summary.title} anchor={coverRef} shown={tip.shown} />
      <div className="absolute bottom-0 right-0">
        <Menu
          label={m.actionsFor(summary.title)}
          heading={summary.title}
          items={menuItems(summary, actions, setsExist)}
        />
      </div>
    </li>
  );
}

/**
 * One saved document as a line — the dense view for a long archive.
 *
 * The row itself opens it; the menu carries what a file list also has to offer.
 */
function SavedRow({
  summary,
  names,
  actions,
  setsExist = false,
  inSet = false,
  folder,
  hit,
  drag,
  dragging,
  enter,
}: {
  summary: WorksheetSummary;
  /** Every saved name: a shortened name keeps the words it does not share (k-0762). */
  names?: readonly string[];
  actions: DocumentActions;
  setsExist?: boolean;
  /** Listed under its set's header: indented, and its kind names the paper. */
  inSet?: boolean;
  folder?: string;
  hit?: QuestionHit;
  drag?: SourceProps;
  dragging?: boolean;
  enter?: number;
}) {
  const m = useMessages(DASHBOARD_MESSAGES);
  const rise = entrance(enter);
  // The whole name on hover (when shortened) or a long-press (k-0762, u-08p1).
  const [cut, setCut] = useState(false);
  const tip = useNameTip(cut);
  const titleRef = useRef<HTMLSpanElement>(null);
  return (
    <li
      className={`group relative flex items-center gap-3 border-b border-line pr-1.5 last:border-b-0 transition-[background-color,opacity] duration-150 ease-out-soft hover:bg-surface-hover ${inSet ? 'pl-5' : ''} ${dragging ? 'opacity-40' : ''} ${rise.className}`}
      style={rise.style}
      {...drag}
    >
      <button
        type="button"
        onClick={() => actions.open(summary)}
        {...tip.handlers}
        className="flex min-w-0 flex-1 cursor-pointer select-none items-center gap-3.5 py-3 pl-4 text-left [-webkit-touch-callout:none] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
      >
        <span className="shrink-0 text-ink-subtle transition-colors duration-150 ease-out-soft group-hover:text-accent-ink">
          <SheetIcon size={22} />
        </span>
        <span ref={titleRef} className="min-w-0 flex-1">
          {/* Two lines before it shortens, then in the middle (k-0762): on a phone one
              line left "DBS Economics G11 Enhancement…" on every paper of a school. */}
          <FittedName
            text={summary.title}
            others={names}
            lines={2}
            titleWhenCut={false}
            onCut={setCut}
            className="line-clamp-2 break-words text-[14px] font-medium leading-tight text-ink"
          />
          <span className="mt-1 block truncate text-[11px] leading-tight text-ink-subtle">
            <KindAndCount summary={summary} inSet={inSet} />
            {folder && <FolderTag name={folder} />}
          </span>
          {hit && <HitLine hit={hit} className="mt-1 block truncate text-[11px] leading-tight text-ink-subtle" />}
        </span>
        <span className="shrink-0 pl-3 text-[11px] tabular-nums text-ink-muted">
          {relativeTime(summary.updatedAt)}
        </span>
      </button>
      <NameTip text={summary.title} anchor={titleRef} shown={tip.shown} />
      <Menu label={m.actionsFor(summary.title)} heading={summary.title} items={menuItems(summary, actions, setsExist)} />
    </li>
  );
}

/** The grid's tracks, shared by the desk and a set's frame so a card is one size everywhere. */
const GRID =
  'mt-6 grid grid-cols-[repeat(auto-fill,minmax(136px,1fr))] gap-x-4 gap-y-8 sm:grid-cols-[repeat(auto-fill,168px)]';
const GRID_IN_SET =
  'grid grid-cols-[repeat(auto-fill,minmax(136px,1fr))] gap-x-4 gap-y-6 sm:grid-cols-[repeat(auto-fill,168px)]';

/** Each entry with the entrance index of its first card, so a frame's cards stagger in turn. */
function withPositions(entries: DashboardEntry[]): { entry: DashboardEntry; first: number }[] {
  let next = 0;
  return entries.map((entry) => {
    const first = next;
    next += entry.kind === 'doc' ? 1 : Math.max(1, entry.members.length);
    return { entry, first };
  });
}

/** "Paper 1" / "Paper 2" for a card inside its set's frame; `undefined` elsewhere. */
function useRoleLabel(summary: WorksheetSummary, inSet: boolean | undefined): string | undefined {
  const sm = useMessages(SET_MESSAGES);
  if (!inSet) return undefined;
  const role = summaryRole(summary);
  return role === 'paper1' ? sm.paper1 : role === 'paper2' ? sm.paper2 : sm.examPaper;
}

/** The set frame's heading: name, "Set · 2 papers", members in other folders, and its ⋯. */
function SetHeading({
  entry,
  actions,
  compact = false,
}: {
  entry: Extract<DashboardEntry, { kind: 'set' }>;
  actions?: SetActions;
  /** The list view's header row: one line, the list's own type sizes. */
  compact?: boolean;
}) {
  const sm = useMessages(SET_MESSAGES);
  const { group } = entry;
  const name = group.name.trim() || sm.untitledSet;
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="shrink-0 text-ink-muted">
        <SetIcon size={compact ? 18 : 16} />
      </span>
      <span className="min-w-0 flex-1 truncate">
        <span className={`font-semibold text-ink ${compact ? 'text-[13.5px]' : 'text-[13px]'}`}>{name}</span>
        <span className="text-[11px] text-ink-subtle">
          {' · '}
          <span className="font-semibold text-ink-muted">{sm.set}</span>
          {' · '}
          {sm.papers(group.members.length)}
          {entry.elsewhere > 0 && <> · {sm.elsewhere(entry.elsewhere)}</>}
        </span>
      </span>
      {actions && (
        <Menu
          label={sm.setActions(name)}
          items={[
            { label: sm.setDetails, onSelect: () => actions.details(group) },
            { label: sm.addPapers, onSelect: () => actions.addPapers(group) },
            { label: sm.duplicateSet, onSelect: () => actions.duplicate(group) },
            { label: sm.ungroup, onSelect: () => actions.ungroup(group), separated: true },
          ]}
        />
      )}
    </div>
  );
}

/**
 * A paper set on the grid (k-0299): one frame across the row, its papers inside in set order.
 * The cards stay ordinary cards (open, rename, move to folder, drag); the frame only says they
 * are sat together. Framed with a hairline and a faint fill, never the accent: it is a
 * grouping, not a selection.
 */
function SetFrame({
  entry,
  actions,
  enter,
  children,
}: {
  entry: Extract<DashboardEntry, { kind: 'set' }>;
  actions?: SetActions;
  enter?: number;
  children: ReactNode;
}) {
  const rise = entrance(enter);
  return (
    <li
      data-paper-set={entry.group.id}
      className={`col-span-full min-w-0 rounded-xl border border-line bg-surface-hover/40 px-3 pb-4 pt-2.5 ${rise.className}`}
      style={rise.style}
    >
      <SetHeading entry={entry} actions={actions} />
      <div className="mt-3">{children}</div>
    </li>
  );
}

/** A paper set in the list view: a header row, then its papers indented under it. */
function SetRows({
  entry,
  actions,
  enter,
  children,
}: {
  entry: Extract<DashboardEntry, { kind: 'set' }>;
  actions?: SetActions;
  enter?: number;
  children: ReactNode;
}) {
  const rise = entrance(enter);
  return (
    <li data-paper-set={entry.group.id} className={`border-b border-line last:border-b-0 ${rise.className}`} style={rise.style}>
      <div className="bg-surface-hover/40 py-2 pl-4 pr-1.5">
        <SetHeading entry={entry} actions={actions} compact />
      </div>
      <ul>{children}</ul>
    </li>
  );
}

/** " · ▭ Mocks" — which folder, in the facts line. */
function FolderTag({ name }: { name: string }) {
  const m = useMessages(DASHBOARD_MESSAGES);
  return (
    <>
      {' · '}
      {/* Plain inline, not flex: the facts line truncates, and an inline-flex box
          cannot be clipped part-way — the whole name would turn into "…". */}
      <FolderIcon size={11} className="mr-0.5 inline-block align-[-1px]" />
      {name || m.untitledFolder}
    </>
  );
}

/**
 * `Segmented` with icons for words: the same radios, ink and accent underline, but each
 * option square. The name is the option's `aria-label`; the tooltip says what it does.
 */
function IconChoice<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string; title: string; icon: ReactNode }[];
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex items-center">
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={option.label}
            title={option.title}
            onClick={() => onChange(option.value)}
            className={`relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md transition-colors duration-150 ease-out-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${
              active ? 'text-ink' : 'text-ink-muted hover:text-ink'
            }`}
          >
            {option.icon}
            <span
              aria-hidden
              className={`absolute inset-x-2 bottom-0.5 h-0.5 rounded-full bg-accent transition-[opacity,scale] duration-200 ease-out-soft ${
                active ? 'scale-x-100 opacity-100' : 'scale-x-50 opacity-0'
              }`}
            />
          </button>
        );
      })}
    </div>
  );
}

function Glyph({ children }: { children: ReactNode }) {
  return (
    <svg
      aria-hidden
      focusable="false"
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

/** Recent: a clock face. */
function ClockGlyph() {
  return (
    <Glyph>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </Glyph>
  );
}

/** A–Z: the two letters over a downward arrow. */
function AzGlyph() {
  return (
    <Glyph>
      <path d="M3.5 11 6.5 3l3 8M4.6 8.2h3.8" />
      <path d="M3.5 14h6l-6 7h6" />
      <path d="M17 4v16m-3.5-3.5L17 20l3.5-3.5" />
    </Glyph>
  );
}

/** Pages: four sheets in a grid. */
function GridGlyph() {
  return (
    <Glyph>
      <rect x="4" y="3.5" width="6.5" height="7.5" rx="1" />
      <rect x="13.5" y="3.5" width="6.5" height="7.5" rx="1" />
      <rect x="4" y="13" width="6.5" height="7.5" rx="1" />
      <rect x="13.5" y="13" width="6.5" height="7.5" rx="1" />
    </Glyph>
  );
}

/** List: stacked rows. */
function RowsGlyph() {
  return (
    <Glyph>
      <path d="M4 6h16M4 12h16M4 18h16" />
    </Glyph>
  );
}

function SearchGlyph() {
  return (
    <svg
      aria-hidden
      focusable="false"
      width={14}
      height={14}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-subtle"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}
