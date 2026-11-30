'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { defaultFramed, editTargetKey, flattenBlocks } from '@/model/edits';
import { imageBlockFromFile, prepareImageForStorage } from '@/export/imageImport';
import {
  createDiagramBlock,
  createFigureRowBlock,
  createParagraphBlock,
  createSourceBlock,
  createTableBlock,
} from '@/model/factories';
import {
  cellRects,
  cellsInRange,
  columnCountOf,
  columnWidthsTwips,
  defaultTableIndent,
  isDegenerate,
  locateCell,
  MAX_CELL_PADDING_TWIPS,
  paddingAt,
  patchCell,
  resolveCellPadding,
  rangeGridSpan,
  restoreColumn,
  setColumnWidthTwips,
  setPadding,
  setRowHeight,
  withHeaderRows,
  type PaddingScope,
} from '@/model/table';
import {
  cmToTwips,
  contentWidth,
  pageSetupOf,
  ptToTwips,
  twipsToCm,
  twipsToPt,
} from '@/model/page';
import { graphBlockCopy } from '@/model/graph';
import { TABLE_TEMPLATES, buildTableFromTemplate } from '@/model/tableTemplates';
import { bi, emptyBiText, isBiTextEmpty, plain } from '@/model/text';
import type { CellImage, ContentBlock, ImageBlock, TableBlock } from '@/model/types';
import { useWorksheetStore } from '@/store/worksheetStore';
import {
  Button,
  Eyebrow,
  FigureAlignField,
  GroupHeader,
  IconButton,
  NumberField,
  Segmented,
} from '@/components/ui';
import { TableSizePicker } from '@/components/ui/TableSizePicker';
import { BiTextField } from './BiTextField';
import type { FieldTranslate } from '@/components/translate/fieldFill';
import { CaptionField } from './CaptionField';
import { biExcerpt, ExcerptRow } from './panelRows';
import { DiagramEditor } from './DiagramEditor';
import { DiagramTemplatePopover } from './DiagramTemplatePicker';
import { useMessages, useUiLanguage } from '@/i18n/language';
import { BLOCK_EDITOR_MESSAGES } from './BlockEditor.messages';
import { Menu } from '@/components/ui/Menu';
import { createSourceOf, nextLetterIn, sourceLetter } from '@/model/drq';
import { DRQ_PANEL_MESSAGES } from './drqPanel.messages';
import { PanelKindCard } from './panelKinds';
import { sourceCaption, sourceHolds, sourceKindOptions } from './sourceKinds';

/**
 * Content-block editing (§5.3): insert paragraph / table / image in any order,
 * reorder, delete. Used at every level — question stem, part, sub-part — so tables
 * and images are insertable everywhere (§3.3).
 *
 * A paragraph is by far the common case, so it renders as a bare field with its
 * controls appearing on hover; only tables and images get a titled frame. Previously
 * every block wore the same grey box and the same ↑↓✕ triple, which made a stem of
 * three paragraphs look like a deeply nested structure.
 */

interface Props {
  blocks: ContentBlock[];
  onChange: (blocks: ContentBlock[]) => void;
  label?: string;
  /** One-line explanation beside `label`, for a group whose name is not self-evident. */
  labelHint?: string;
  /**
   * Width a newly inserted figure starts at, in px.
   *
   * Defaults to the full-column figure a question stem wants. An MCQ option passes
   * something narrower, because four figures stack in one question and each would
   * otherwise arrive a third of a page tall.
   */
  figureWidth?: number;
  /**
   * True when this editor is already inside a source panel's body, which withholds
   * the "+ Source" affordance — a source may not contain another (§`SourceBlock`).
   */
  nested?: boolean;
  /**
   * A model answer's blocks (u-0c5q): teacher-only, so not on the page a teacher is
   * usually looking at. Paragraphs are typed here, in a field like the answer text above
   * them (`label` names each one, `translate` gives it the inline AI fill), instead of
   * being an address of text typed on the page; and "+ Source" is withheld — a DRQ source
   * panel belongs to the question, and its letter would count among the stem's.
   */
  answer?: { label: string; translate?: FieldTranslate };
  /**
   * What comes first in the list, before the blocks (u-7vm4): a model answer's opening text
   * (`answer`), so the answer reads as one list — its text, then whatever follows — like a
   * question's content, under one heading and one Add row. It always prints first, so it
   * has no move or delete of its own.
   */
  lead?: ReactNode;
  /**
   * A mark point's figures (`MarkPoint.blocks`, k-0595): the Add row offers only what a
   * point's words cannot hold — a table, a picture, a diagram — no Text (the point has its
   * own words) and no Source (a source belongs to the question).
   */
  figuresOnly?: boolean;
}

export function BlockEditor({
  blocks,
  onChange,
  label,
  labelHint,
  figureWidth,
  nested,
  answer,
  figuresOnly,
  lead,
}: Props) {
  const m = useMessages(BLOCK_EDITOR_MESSAGES);
  const dm = useMessages(DRQ_PANEL_MESSAGES);
  const fileInput = useRef<HTMLInputElement>(null);
  // Add → Source → Picture: the same chooser, but the picture lands inside a new source.
  const sourcePictureInput = useRef<HTMLInputElement>(null);
  const setSelectedTargetKey = useWorksheetStore((s) => s.setSelectedTargetKey);
  const selectedTargetKey = useWorksheetStore((s) => s.selectedTargetKey);

  /*
   * Source cards fold (k-0474): a DRQ stem holds four to six sources, and open they run to
   * screens of table and diagram controls. A lone source starts open; a new one opens as it
   * is added; and — as a part row does — a source opens when the page's selection lands
   * inside it, so clicking Source C's table on the paper shows Source C here. Only a *change*
   * of selection opens, so a teacher can still fold the one they are in.
   */
  const sourceIds = blocks.filter((block) => block.kind === 'source').map((block) => block.id);
  const [openSources, setOpenSources] = useState<Set<string>>(() => new Set(sourceIds.length === 1 ? sourceIds : []));
  const sourceOwning = (key: string | undefined) => {
    const id = key?.split(':')[1];
    if (!id) return undefined;
    return blocks.find(
      (block) => block.kind === 'source' && flattenBlocks([block]).some((inner) => inner.id === id),
    )?.id;
  };
  const [seenTargetKey, setSeenTargetKey] = useState(selectedTargetKey);
  if (selectedTargetKey !== seenTargetKey) {
    setSeenTargetKey(selectedTargetKey);
    const owning = sourceOwning(selectedTargetKey);
    if (owning && !openSources.has(owning)) setOpenSources(new Set(openSources).add(owning));
  }
  const toggleSource = (id: string) =>
    setOpenSources((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  /*
   * The content width a new table's default indent is a fraction of.
   *
   * `indent` is stored as a fraction (§columns are fractions), but the default it starts
   * at is a *twip* offset — the stem's text column — so it has to be divided by the
   * column this particular worksheet has. Read from the store rather than threaded in as
   * a prop: page geometry has nothing else to do with a block editor, and every other
   * caller would have to learn about it to pass it down.
   */
  const contentWidthTwips = useWorksheetStore((s) => contentWidth(pageSetupOf(s.worksheet)));
  const language = useWorksheetStore((s) => s.mode.language);

  const replace = (index: number, block: ContentBlock) => {
    const next = [...blocks];
    next[index] = block;
    onChange(next);
  };

  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= blocks.length) return;
    const next = [...blocks];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  const remove = (index: number) => onChange(blocks.filter((_, i) => i !== index));

  /*
   * A new source is where the teacher works next, so the panel goes to it: selecting its
   * key marks the card and scrolls it into view (§ Inspector), and the page shows the same
   * source selected. A frame later, once the card exists to be found.
   */
  const addSource = (source: Extract<ContentBlock, { kind: 'source' }>) => {
    setOpenSources((prev) => new Set(prev).add(source.id));
    onChange([...blocks, source]);
    requestAnimationFrame(() =>
      setSelectedTargetKey(editTargetKey({ kind: 'blockText', blockId: source.id })),
    );
  };

  const handleSourcePicture = async (file: File) => {
    const picture = await imageBlockFromFile(file, figureWidth ?? 420);
    addSource({ ...createSourceOf('text', nextLetterIn(blocks)), blocks: [{ ...picture, align: 'center' }] });
  };

  const handleImageFile = async (file: File) => {
    // Reduced, sized and re-measured by the one shared route (§ `imageBlockFromFile`);
    // narrower inside an MCQ option, where four figures share a question.
    onChange([...blocks, await imageBlockFromFile(file, figureWidth ?? 420)]);
  };

  // The bare verbs, so a paragraph's `ExcerptRow` can dock them behind its own
  // hover-reveal; the framed blocks below wrap them in their own reveal span.
  const controlButtons = (index: number) => (
    <>
      <IconButton label={m.moveUp} onClick={() => move(index, -1)} disabled={index === 0}>
        <span aria-hidden>↑</span>
      </IconButton>
      <IconButton
        label={m.moveDown}
        onClick={() => move(index, 1)}
        disabled={index === blocks.length - 1}
      >
        <span aria-hidden>↓</span>
      </IconButton>
      <IconButton label={m.delete} variant="danger" onClick={() => remove(index)}>
        <span aria-hidden>✕</span>
      </IconButton>
    </>
  );

  const kindLabel = {
    table: m.kindTable,
    image: m.kindImage,
    diagram: m.kindDiagram,
    source: m.kindSource,
    figureRow: m.kindFigureRow,
    figureGrid: m.kindFigureGrid,
  };

  const controls = (index: number) => (
    <span className="flex shrink-0 items-center opacity-0 transition-opacity duration-150 ease-out-soft focus-within:opacity-100 group-hover/block:opacity-100">
      {controlButtons(index)}
    </span>
  );

  return (
    <div className="space-y-2">
      {label && <GroupHeader title={label} hint={labelHint} />}

      {lead}

      {blocks.map((block, index) => {
        if (block.kind === 'paragraph' && answer) {
          return (
            <div
              key={block.id}
              data-edit-target={editTargetKey({ kind: 'blockText', blockId: block.id })}
              className="group/block flex items-start gap-1"
            >
              <div className="min-w-0 flex-1">
                <BiTextField
                  ariaLabel={answer.label}
                  translate={answer.translate}
                  value={block.text}
                  rows={1}
                  onChange={(text) => replace(index, { ...block, text })}
                />
              </div>
              {controls(index)}
            </div>
          );
        }
        if (block.kind === 'paragraph') {
          // An address, not a field: the paragraph is typed on the page (§ panelRows).
          return (
            <ExcerptRow
              key={block.id}
              marker="¶"
              text={biExcerpt(block.text, language)}
              targetKey={editTargetKey({ kind: 'blockText', blockId: block.id })}
              actions={controlButtons(index)}
            />
          );
        }

        if (block.kind === 'source') {
          // A source is a card of its own kind (§ panelKinds): "Source B" in green, what it
          // holds beside it, so a stem of four sources reads as A, B, C, D at a glance.
          const ordinal = blocks.slice(0, index).filter((b) => b.kind === 'source').length;
          return (
            <PanelKindCard
              key={block.id}
              kind="source"
              anchor={block.id}
              editTarget={editTargetKey({ kind: 'blockText', blockId: block.id })}
              chip={dm.sourceLabel(sourceLetter(block, ordinal))}
              title={[sourceHolds(block, dm), sourceCaption(block, language)].filter(Boolean).join(' · ')}
              actions={controls(index)}
              open={openSources.has(block.id)}
              onToggle={() => toggleSource(block.id)}
              toggleLabel={dm.sourceLabel(sourceLetter(block, ordinal))}
            >
              <SourceBlockEditor block={block} onChange={(next) => replace(index, next)} />
            </PanelKindCard>
          );
        }

        return (
          <div
            key={block.id}
            data-edit-target={editTargetKey({ kind: 'blockText', blockId: block.id })}
            className="group/block rounded-lg border border-line bg-surface "
          >
            <header className="flex items-center gap-2 px-2 py-1">
              <Eyebrow>{kindLabel[block.kind]}</Eyebrow>
              <span className="flex-1" />
              {(block.kind === 'image' || block.kind === 'diagram') && (
                // Wraps the figure with a companion table beside it — the reference
                // pie's glossary (§ FigureRowBlock). The figure keeps its id, so
                // nothing aimed at it goes stale.
                <Button
                  size="sm"
                  variant="subtle"
                  onClick={() => replace(index, createFigureRowBlock(block))}
                >
                  {m.addTableBeside}
                </Button>
              )}
              {controls(index)}
            </header>
            <div className="px-2 pb-2">
              {block.kind === 'table' ? (
                <TableBlockEditor block={block} onChange={(next) => replace(index, next)} />
              ) : block.kind === 'diagram' ? (
                <DiagramEditor block={block} onChange={(next) => replace(index, next)} />
              ) : block.kind === 'figureGrid' ? (
                <FigureGridEditor block={block} onChange={(next) => replace(index, next)} />
              ) : block.kind === 'figureRow' ? (
                <FigureRowEditor
                  block={block}
                  onChange={(next) => replace(index, next)}
                  onUnwrap={(survivor) => replace(index, survivor)}
                />
              ) : (
                <ImageBlockEditor block={block} onChange={(next) => replace(index, next)} />
              )}
            </div>
          </div>
        );
      })}

      {/* One "Add" word for the whole row, not a "+" on every button: five "+ Kind"
          labels overflow the 380px sidebar and orphan the last one on a second line.
          Each button's name still says what it adds. "Text", not "Paragraph", and buttons
          a step narrower than `sm` (direct children only, never the popovers' own buttons)
          so the row fits a sub-part's body with room to spare; it wraps, never clips. */}
      <div
        role="group"
        aria-label={m.addBlock}
        className="flex flex-wrap items-center [&>button]:px-1.5 [&>div>button]:px-1.5"
      >
        <span aria-hidden className="pr-1 text-[11px] text-ink-subtle">
          {m.add}
        </span>
        {!figuresOnly && (
          <Button
            size="sm"
            variant="subtle"
            aria-label={m.addText}
            title={m.addParagraph}
            onClick={() => onChange([...blocks, createParagraphBlock(emptyBiText())])}
          >
            {m.text}
          </Button>
        )}
        <TableInsertButton
          onPick={(rows, columns) =>
            onChange([
              ...blocks,
              // Starts at the stem's own text column, where a question's table belongs —
              // flush at 0 puts it a step left of the sentence introducing it, out in the
              // question number's gutter.
              { ...createTableBlock(rows, columns), indent: defaultTableIndent(contentWidthTwips) },
            ])
          }
          onPickTemplate={(templateId) =>
            /*
             * A template carries its own box — a balance sheet is centred and narrower
             * than the column, as the reference prints it — so it is inserted as built,
             * without the default indent a blank table takes. Overriding it here would
             * throw away the geometry the template exists to supply.
             */
            onChange([...blocks, buildTableFromTemplate(templateId)])
          }
        />
        <Button
          size="sm"
          variant="subtle"
          aria-label={m.addImage}
          onClick={() => fileInput.current?.click()}
        >
          {m.image}
        </Button>
        {/* Templates are offered at insert time rather than after: a teacher who wants
            an AD–AS diagram should not have to insert blank axes and then convert. The
            picker is visual — the same card grid the diagram panel's Template button
            opens, so the choice looks identical at both moments. */}
        <DiagramTemplatePopover
          trigger={<>{m.diagramMenu}</>}
          label={m.addDiagram}
          onPick={(templateId) => onChange([...blocks, createDiagramBlock(templateId, figureWidth)])}
          // A copy at the graph's own print width, unless the slot sets one (an MCQ option).
          onPickGraph={(graph) =>
            onChange([...blocks, graphBlockCopy(graph, language, figureWidth ?? graph.block.widthPx)])
          }
        />
        {/* Withheld inside a source: a source may not contain another (§`SourceBlock`),
            and nesting one framed panel in another would put a third level of `w:tbl`
            in the file, past the one level the export is bounded to. */}
        {/* Source ▾: pick what the source holds first (k-0474) — the kinds DSE data-response
            questions print — so it arrives as "Source C" with a table, chart, extract or
            views already in it, rather than an empty frame and a second Add row. Seeded with
            the next free letter as a convenience only — nothing stores an index, and
            reordering relabels nothing (§`SourceBlock`). */}
        {!nested && !answer && !figuresOnly && (
          <Menu
            align="left"
            label={dm.addSourceOf}
            trigger={
              <span className="inline-flex items-center gap-0.5">
                {dm.sourceMenu}
                <span aria-hidden className="text-[9px] text-ink-subtle">▾</span>
              </span>
            }
            items={sourceKindOptions(dm).map((option) => ({
              label: option.label,
              hint: option.hint,
              icon: option.icon,
              separated: option.kind === 'picture',
              onSelect: () => {
                if (option.kind === 'picture') sourcePictureInput.current?.click();
                else if (option.kind === 'empty') addSource(createSourceBlock(nextLetterIn(blocks)));
                else addSource(createSourceOf(option.kind, nextLetterIn(blocks)));
              },
            }))}
          />
        )}
        <input
          ref={sourcePictureInput}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void handleSourcePicture(file);
            event.target.value = '';
          }}
        />
        <input
          ref={fileInput}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            // Preparing the picture is asynchronous (it decodes and re-encodes); the
            // input is cleared straight away so the same file can be picked again.
            if (file) void handleImageFile(file);
            event.target.value = '';
          }}
        />
      </div>
    </div>
  );
}

/**
 * The add row's "Table", opening Word's grid picker rather than inserting a blind 3×3.
 *
 * The old button created a fixed 3×3 — the wrong size for every table in the reference
 * papers (13×2, 8×2, 4×3) — so inserting was always followed by a run of "+ Row" clicks.
 * Choosing the size first is both fewer actions and the interaction a teacher already
 * knows from Word.
 */
function TableInsertButton({
  onPick,
  onPickTemplate,
}: {
  onPick: (rows: number, columns: number) => void;
  onPickTemplate: (templateId: string) => void;
}) {
  const m = useMessages(BLOCK_EDITOR_MESSAGES);
  const side = useUiLanguage() === 'zh-HK' ? 'zh' : 'en';
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  /*
   * Kept inside the panel that holds it. `right-0` alone ran a flyout opened from a
   * button near the panel's left edge out past that edge, where the scroller clipped
   * its first columns and the caption (docs/Tables vs Word.md). Measured against the
   * nearest clipping ancestor and nudged back in, again whenever the grid grows.
   */
  const flyoutRef = useRef<HTMLDivElement>(null);
  const [nudge, setNudge] = useState(0);
  useLayoutEffect(() => {
    if (!open) return;
    const flyout = flyoutRef.current;
    if (!flyout) return;
    const clipOf = (node: HTMLElement | null): HTMLElement | null => {
      for (let at = node?.parentElement ?? null; at; at = at.parentElement) {
        const { overflowX } = getComputedStyle(at);
        if (overflowX !== 'visible') return at;
      }
      return null;
    };
    const measure = () => {
      const clip = clipOf(flyout)?.getBoundingClientRect() ?? {
        left: 0,
        right: window.innerWidth,
      };
      setNudge((current) => {
        // The box as placed without a nudge: the style shifts it right by `current`.
        const box = flyout.getBoundingClientRect();
        const left = box.left - current;
        const right = box.right - current;
        if (left < clip.left + 4) return clip.left + 4 - left;
        if (right > clip.right - 4) return Math.max(clip.left + 4 - left, clip.right - 4 - right);
        return 0;
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(flyout);
    return () => observer.disconnect();
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <Button
        size="sm"
        variant="subtle"
        aria-label={m.addTable}
        aria-expanded={open}
        aria-haspopup="grid"
        onClick={() => {
          setNudge(0);
          setOpen((current) => !current);
        }}
      >
        {m.table}
      </Button>
      {open && (
        /*
         * Opens **downward and rightward**, deliberately.
         *
         * Upward put a 20-row grid straight through the sidebar's tab bar, which sits a
         * couple of hundred pixels above: the tabs overlapped the top rows and, being
         * later in the stack, swallowed their pointer events — so the caption was clipped
         * off and the tallest sizes could not be hovered at all. Downward there is open
         * panel below, and `right-0` keeps the wider sizes from running off the 380px
         * column into the page.
         */
        <div
          ref={flyoutRef}
          className="absolute right-0 top-full z-40 mt-1 min-w-[9.5rem] origin-top-right animate-pop-in rounded-xl border border-line bg-surface-raised p-1.5 shadow-2xl"
          style={nudge ? { right: -nudge } : undefined}
        >
          {/*
            The named shapes come **first**, above the size grid.

            A teacher inserting a balance sheet wants the balance sheet, not a 3×4 grid
            they then have to merge two header cells in and re-rule — and the whole point
            of a template is that they should not have to know it is a 4-column table at
            all. The grid stays underneath for everything the templates do not name,
            which is most tables.
          */}
          <div className="mb-1 border-b border-line pb-1">
            {TABLE_TEMPLATES.map((template) => (
              <button
                key={template.id}
                type="button"
                className="block w-full cursor-pointer rounded-md px-2 py-1 text-left transition-colors duration-150 ease-out-soft hover:bg-surface-sunken focus-visible:bg-surface-sunken focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                onClick={() => {
                  onPickTemplate(template.id);
                  setOpen(false);
                }}
              >
                <span className="block text-xs font-medium text-ink">
                  {plain(template.name[side])}
                </span>
                <span className="block text-[10px] text-ink-subtle">
                  {plain(template.hint[side])}
                </span>
              </button>
            ))}
          </div>
          <TableSizePicker
            onDismiss={() => setOpen(false)}
            onPick={(rows, columns) => {
              onPick(rows, columns);
              setOpen(false);
            }}
          />
        </div>
      )}
    </div>
  );
}

/**
 * The table panel: **structure only**. Text is typed on the page.
 *
 * This used to render a second full grid of text inputs — so a 13-row table put 26
 * rich-text fields into a 380px column, each a few characters wide, duplicating cells
 * that were already editable on the page via the `tableCell` edit target. Two places to
 * type the same content, and the sidebar's was the illegible one: a teacher could not see
 * the column widths, the wrapping or the borders that make a table readable.
 *
 * Word's division is the one that works, and the one a teacher arrives already knowing:
 * **structure from a panel, content in the document.** So this offers the verbs that have
 * no representation on the page — insert a row above, delete a column, merge — and points
 * at the page for everything else.
 *
 * Every verb acts on the cell the page reports through `activeCell`. With no cell chosen
 * the per-cell controls are hidden rather than disabled-and-mysterious, and the
 * whole-table actions (append a row or column) still work, so the panel is never inert.
 */
function TableBlockEditor({
  block,
  onChange,
}: {
  block: TableBlock;
  onChange: (block: TableBlock) => void;
}) {
  const m = useMessages(BLOCK_EDITOR_MESSAGES);
  const activeCell = useWorksheetStore((s) => s.activeCell);
  const setActiveCell = useWorksheetStore((s) => s.setActiveCell);
  const cellSelection = useWorksheetStore((s) => s.cellSelection);

  const rowCount = block.rows.length;
  const columnCount = columnCountOf(block);

  /*
   * Which cell the verbs apply to.
   *
   * Resolved from the store's `activeCell` only when it names a cell *in this table* —
   * two tables in one question each render a panel, and a cell selected in the other one
   * must not make this panel act on a position it does not have. `locateCell` returning
   * undefined also covers the stale case, where the row holding the active cell has since
   * been deleted.
   */
  const at =
    activeCell?.blockId === block.id ? locateCell(block, activeCell.cellId) : undefined;
  const cell = at ? block.rows[at.rowIndex]?.cells[at.cellIndex] : undefined;

  /*
   * The swept rectangle, re-derived from the live table (§ `cellSelection` in the
   * store) — the same `cellsInRange` the page highlights with, so the cells the panel
   * acts on are exactly the cells the teacher sees caught. Stale ids resolve to an
   * empty range and the panel falls back to the single active cell.
   */
  const range =
    cellSelection?.blockId === block.id
      ? cellsInRange(
          block.rows.map((row) => row.cells),
          cellSelection.anchorId,
          cellSelection.focusId,
          (_, rowIndex, cellIndex) => block.rows[rowIndex]?.cells[cellIndex]?.id,
        )
      : [];
  const multi = range.length > 1;

  // Acting through one helper keeps the active cell pointing at a live position: a
  // structural edit can delete the very row the panel is aimed at.
  const apply = (next: TableBlock) => {
    onChange(next);
    if (at && !locateCell(next, activeCell!.cellId)) setActiveCell(undefined);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">
        <span className="text-xs tabular-nums text-ink-muted">
          {m.rowsByColumns(rowCount, columnCount)}
        </span>
        {multi ? (
          <span className="ml-auto text-[11px] tabular-nums text-ink-subtle">
            {m.cellsSelected(range.length)}
          </span>
        ) : (
          at && (
            <span className="ml-auto text-[11px] tabular-nums text-ink-subtle">
              {m.scopeCell(at.rowIndex + 1, at.cellIndex + 1)}
            </span>
          )
        )}
      </div>

      {/*
       * A table with rows but no cells prints nothing, and so offers nothing to click.
       *
       * Reachable only from documents saved before `removeColumn` had a floor — the old
       * panel's column ✕ would empty a table completely — but those documents exist, and in
       * one the table was invisible on the page while the panel still claimed it had a
       * column. There is no cell to select, so every per-cell route is unreachable and the
       * teacher's only option was to delete the block and start again.
       *
       * Stated plainly with the one action that fixes it, rather than repaired silently on
       * load: a migration that rewrites saved content is a heavier act than a button, and
       * the problem is only meaningful where it is visible.
       */}
      {isDegenerate(block) && (
        <div className="flex items-center gap-2 rounded-md border border-line bg-surface-sunken px-2 py-1.5">
          <span className="min-w-0 flex-1 text-[11px] leading-snug text-ink-muted">
            {m.noColumns}
          </span>
          <Button size="sm" variant="subtle" onClick={() => apply(restoreColumn(block))}>
            {m.addColumn}
          </Button>
        </div>
      )}

      {at && <TableSizeSection block={block} at={at} range={range} onChange={apply} />}

      <TablePaddingSection block={block} at={at} onChange={apply} />

      {/* Word's "Repeat as header row": the heading prints again on each page a long
          table runs onto. More rows than the top one are set from the page's right-click. */}
      <label
        className="flex cursor-pointer items-start gap-2 border-t border-line pt-2 text-xs text-ink"
        title={m.repeatHeadingHint}
      >
        <input
          type="checkbox"
          checked={(block.headerRows ?? 0) > 0}
          onChange={(event) => apply(withHeaderRows(block, event.target.checked ? 1 : 0))}
          className="mt-px h-4 w-4 shrink-0 cursor-pointer rounded border-line accent-[var(--accent)]"
        />
        <span>
          {(block.headerRows ?? 0) > 1 ? m.repeatHeadingRows(block.headerRows!) : m.repeatHeading}
        </span>
      </label>

      {cell && at ? (
        /* Merge, align and rules moved to the contextual toolbar over the page
           (§ ContextBar); rows and columns are the page's own grid chips. What stays
           here is the one per-cell property with no toolbar shape: the picture. It
           keeps a single subject — over a swept range it would silently act on the
           anchor alone, so it steps aside. */
        !multi && (
          <div className="border-t border-line pt-2">
            <CellImageField
              image={cell.image}
              onChange={(image) =>
                apply(patchCell(block, at.rowIndex, at.cellIndex, { image }))
              }
            />
          </div>
        )
      ) : (
        /* Not a disabled control: the reason the per-cell controls are missing is that
           nothing has been aimed at, and saying where to aim is more use than greying
           them out. */
        <p className="border-t border-line pt-2 text-[11px] leading-snug text-ink-subtle">
          {m.clickCell}
        </p>
      )}

      {/* A table's heading conventionally sits *above* it, unlike a figure's caption —
          both are real in the reference papers and one paper legitimately uses both,
          which is why this is a per-block choice rather than a document-wide rule. */}
      <CaptionField
        targetKey={editTargetKey({ kind: 'blockCaption', blockId: block.id })}
        className="space-y-2.5"
        value={block.caption}
        placement={block.captionPlacement}
        noun="table"
        onChange={(patch) => onChange({ ...block, ...patch })}
      />
    </div>
  );
}

/**
 * One padding edge, typed in points but stored in twips.
 *
 * Points because that is the unit Word's own Table Properties dialog uses and what a
 * teacher reads off a ruler; twips because that is what `w:tcMar` takes, so nothing
 * rounds between the panel and the exported file.
 *
 * A local draft string rather than a controlled number, for the reason `CmField` holds
 * one: the displayed value is *derived* — it is the resolved padding, which changes the
 * moment a keystroke commits — so re-deriving the text on every keystroke fights the
 * typing. Entering "10" over a "3" produced 3 → 1 → 10 → … and landed on 36, because each
 * digit committed and the field re-read the new resolved value before the next arrived.
 * It also deletes a decimal point as soon as it is typed.
 *
 * Committing on blur and Enter is the other half: one edit is then one undo entry rather
 * than one per digit.
 */
function PtField({
  label,
  twips,
  onChange,
}: {
  label: string;
  twips: number;
  onChange: (twips: number) => void;
}) {
  const asText = (value: number) => String(Math.round(twipsToPt(value) * 10) / 10);
  const [draft, setDraft] = useState<string | undefined>();
  const maxPt = twipsToPt(MAX_CELL_PADDING_TWIPS);

  const commit = (raw: string) => {
    setDraft(undefined);
    const parsed = Number.parseFloat(raw);
    if (!Number.isFinite(parsed)) return; // Empty or nonsense reverts to the stored value.
    onChange(ptToTwips(Math.min(maxPt, Math.max(0, parsed))));
  };

  return (
    <label className="inline-flex shrink-0 items-center gap-1.5 text-xs text-ink-muted">
      {label}
      <input
        type="number"
        inputMode="decimal"
        step={0.5}
        min={0}
        max={maxPt}
        value={draft ?? asText(twips)}
        className="h-8 w-14 rounded-lg border border-line bg-surface px-2 text-xs tabular-nums text-ink outline-none transition-colors focus:border-accent focus:ring-2 focus:ring-accent/25"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={(event) => commit(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit((event.target as HTMLInputElement).value);
        }}
      />
      <span className="text-ink-subtle">pt</span>
    </label>
  );
}

/**
 * Exact column width and row height, in centimetres — Word's Table Properties numbers,
 * for when a drag cannot hit "3 cm" (Tables vs Word, phase 2).
 *
 * They act on the grid columns and rows the selection covers: the active cell's, or a
 * swept range's. A column width keeps the other columns as they are and resizes the
 * table (`setColumnWidthTwips`); a row height is a floor, as a dragged one is, and an
 * empty box returns the row to its natural height. Values that disagree across the
 * selection show an empty box.
 */
function TableSizeSection({
  block,
  at,
  range,
  onChange,
}: {
  block: TableBlock;
  at: { rowIndex: number; cellIndex: number };
  range: ReturnType<typeof cellsInRange>;
  onChange: (block: TableBlock) => void;
}) {
  const m = useMessages(BLOCK_EDITOR_MESSAGES);
  const content = useWorksheetStore((s) => contentWidth(pageSetupOf(s.worksheet)));
  const rects =
    range.length > 1
      ? range
      : cellRects(block.rows.map((row) => row.cells)).filter(
          (rect) => rect.rowIndex === at.rowIndex && rect.cellIndex === at.cellIndex,
        );
  const span = rangeGridSpan(rects);
  if (span.columns.length === 0) return null;

  const widths = columnWidthsTwips(block, content);
  const shownWidths = span.columns.map((c) => widths[c]);
  const width = shownWidths.every((w) => Math.abs(w - shownWidths[0]) < cmToTwips(0.01))
    ? shownWidths[0]
    : undefined;
  const heights = span.rows.map((r) => block.rows[r]?.minHeight);
  const height = heights.every((h) => h === heights[0]) ? heights[0] : undefined;
  const mixedHeights = !heights.every((h) => h === heights[0]);

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line pt-2">
      <CmSizeField
        label={m.columnWidth}
        twips={width}
        placeholder={width === undefined ? '—' : ''}
        onChange={(twips) => {
          if (twips === undefined) return;
          onChange(setColumnWidthTwips(block, span.columns, twips, content));
        }}
      />
      <CmSizeField
        label={m.rowHeight}
        twips={height}
        placeholder={mixedHeights ? '—' : m.auto}
        onChange={(twips) =>
          onChange(span.rows.reduce((next, r) => setRowHeight(next, r, twips), block))
        }
      />
    </div>
  );
}

/**
 * A length typed in centimetres, stored in twips; empty means "none". A local draft
 * committed on blur or Enter, as `PtField` is and for the same reasons.
 */
function CmSizeField({
  label,
  twips,
  placeholder,
  onChange,
}: {
  label: string;
  twips: number | undefined;
  placeholder: string;
  onChange: (twips: number | undefined) => void;
}) {
  const asText = (value: number | undefined) =>
    value === undefined ? '' : twipsToCm(value).toFixed(2).replace(/\.?0+$/, '');
  const [draft, setDraft] = useState<string | undefined>();

  const commit = (raw: string) => {
    setDraft(undefined);
    if (raw.trim() === '') {
      if (twips !== undefined) onChange(undefined);
      return;
    }
    const parsed = Number.parseFloat(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    if (asText(twips) === asText(cmToTwips(parsed))) return;
    onChange(cmToTwips(Math.min(30, parsed)));
  };

  return (
    <label className="inline-flex shrink-0 items-center gap-1.5 text-xs text-ink-muted">
      {label}
      <input
        type="number"
        inputMode="decimal"
        step={0.1}
        min={0}
        value={draft ?? asText(twips)}
        placeholder={placeholder}
        className="h-8 w-16 rounded-lg border border-line bg-surface px-2 text-xs tabular-nums text-ink outline-none transition-colors placeholder:text-ink-subtle focus:border-accent focus:ring-2 focus:ring-accent/25"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={(event) => commit(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit((event.target as HTMLInputElement).value);
        }}
      />
      <span className="text-ink-subtle">cm</span>
    </label>
  );
}

/**
 * Cell padding at whichever level the teacher aims it (all four levels; the exporter
 * flattens the winner onto `w:tcMar`). Scope is chosen before the numbers (the same
 * four fields mean four edits); inherited values are shown, not blank; an override
 * says so and offers Reset. Authored in points, stored in twips — the one place the
 * conversion happens.
 */
function TablePaddingSection({
  block,
  at,
  onChange,
}: {
  block: TableBlock;
  at: { rowIndex: number; cellIndex: number } | undefined;
  onChange: (block: TableBlock) => void;
}) {
  const m = useMessages(BLOCK_EDITOR_MESSAGES);
  const [scope, setScope] = useState<PaddingScope>('table');

  // Per-cell, per-row and per-column all need a subject. Falling back to the table keeps
  // the section usable with nothing selected, rather than hiding it — the whole-table
  // padding is the setting most tables want anyway.
  const effectiveScope: PaddingScope = at ? scope : 'table';
  const position = at ?? { rowIndex: 0, cellIndex: 0 };

  const inEffect = resolveCellPadding(block, position.rowIndex, position.cellIndex);
  const own = paddingAt(block, effectiveScope, position);
  const overridden = own !== undefined && Object.keys(own).length > 0;

  const EDGES = [
    ['top', m.edgeTop],
    ['bottom', m.edgeBottom],
    ['left', m.edgeLeft],
    ['right', m.edgeRight],
  ] as const;

  const scopeLabel =
    effectiveScope === 'table'
      ? m.scopeTable
      : effectiveScope === 'row'
        ? m.scopeRow(position.rowIndex + 1)
        : effectiveScope === 'column'
          ? m.scopeColumn(position.cellIndex + 1)
          : m.scopeCell(position.rowIndex + 1, position.cellIndex + 1);

  return (
    <div className="space-y-1.5 border-t border-line pt-2">
      <div className="flex items-center gap-2">
        <span className="w-14 shrink-0 text-[11px] text-ink-subtle">{m.padding}</span>
        {at ? (
          <Segmented
            label={m.paddingApplies}
            value={effectiveScope}
            onChange={setScope}
            options={[
              { value: 'cell', label: m.cell },
              { value: 'row', label: m.row },
              { value: 'column', label: m.col },
              { value: 'table', label: m.all },
            ]}
          />
        ) : (
          <span className="text-[11px] text-ink-subtle">{m.wholeTable}</span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 pl-14">
        {EDGES.map(([edge, label]) => (
          <PtField
            key={edge}
            label={label}
            // What is *in effect*, so the panel always describes the page — an inherited
            // value shown as an empty box would read as "no padding".
            twips={inEffect[edge]}
            onChange={(twips) =>
              onChange(setPadding(block, effectiveScope, position, { [edge]: twips }))
            }
          />
        ))}
      </div>

      <div className="flex items-center gap-2 pl-14">
        <span className="text-[11px] leading-snug text-ink-subtle">
          {overridden ? m.paddingSet(scopeLabel) : m.paddingInherited(scopeLabel)}
        </span>
        {overridden && (
          <Button
            size="sm"
            variant="subtle"
            onClick={() =>
              onChange(
                setPadding(block, effectiveScope, position, {
                  top: undefined,
                  right: undefined,
                  bottom: undefined,
                  left: undefined,
                }),
              )
            }
          >
            {m.reset}
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * The picture inside one table cell.
 *
 * A cell's picture, not a block: it prints under the cell's words inside the same frame,
 * which is what DSE 2021 P1 Q30 needs — a news extract and a photograph boxed together,
 * a shape no arrangement of sibling blocks reproduces. It therefore takes no caption
 * (the cell's text is the caption) and no alignment (it centres in its cell).
 *
 * Width is offered because a photograph dropped in at full size would push the column
 * wider than the page; the height follows the aspect ratio, as everywhere else.
 */
function CellImageField({
  image,
  onChange,
}: {
  image: CellImage | undefined;
  onChange: (image: CellImage | undefined) => void;
}) {
  const m = useMessages(BLOCK_EDITOR_MESSAGES);
  const fileInput = useRef<HTMLInputElement>(null);

  const read = async (file: File) => {
    // The same reduction the block path takes — one helper, or the two ingestion
    // routes drift into different quality rules (§ `prepareImageForStorage`).
    const prepared = await prepareImageForStorage(file);
    const naturalWidth = prepared.naturalWidthPx || 240;
    const naturalHeight = prepared.naturalHeightPx || Math.round(naturalWidth * 0.75);
    // Fits inside a cell rather than the text column, so a full-size photograph does
    // not arrive wider than the table it sits in.
    const maxWidth = 240;
    const scale = naturalWidth > maxWidth ? maxWidth / naturalWidth : 1;
    onChange({
      src: prepared.src,
      widthPx: Math.round(naturalWidth * scale),
      heightPx: Math.round(naturalHeight * scale),
      altText: emptyBiText(),
    });
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1">
        <span className="w-14 shrink-0 text-[11px] text-ink-subtle">{m.picture}</span>
        {image ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={image.src}
              alt=""
              className="max-h-10 rounded border border-line object-contain"
            />
            <NumberField
              label={m.width}
              min={40}
              suffix="px"
              value={image.widthPx}
              onChange={(widthPx) => {
                const ratio = image.heightPx / image.widthPx;
                const next = Math.max(40, widthPx);
                onChange({ ...image, widthPx: next, heightPx: Math.round(next * ratio) });
              }}
            />
            <IconButton
              label={m.removePictureFromCell}
              variant="danger"
              onClick={() => onChange(undefined)}
            >
              <span aria-hidden>✕</span>
            </IconButton>
          </>
        ) : (
          <Button size="sm" variant="subtle" onClick={() => fileInput.current?.click()}>
            {m.addPicture}
          </Button>
        )}
      </div>
      {image && (
        <BiTextField
          translate={{ kind: 'altText' }}
          label={m.pictureAlt}
          value={image.altText}
          rows={1}
          onChange={(altText) => onChange({ ...image, altText })}
        />
      )}
      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void read(file);
          event.target.value = '';
        }}
      />
    </div>
  );
}

function ImageBlockEditor({
  block,
  onChange,
}: {
  block: ImageBlock;
  onChange: (block: ImageBlock) => void;
}) {
  const m = useMessages(BLOCK_EDITOR_MESSAGES);
  const ratio =
    block.naturalWidthPx && block.naturalHeightPx
      ? block.naturalHeightPx / block.naturalWidthPx
      : block.heightPx / block.widthPx;
  const zhInput = useRef<HTMLInputElement>(null);
  const readZh = async (file: File) => {
    // The same reduction every other picture takes (§ `prepareImageForStorage`).
    const prepared = await prepareImageForStorage(file);
    onChange({ ...block, srcZh: prepared.src });
  };

  return (
    <div className="space-y-2">
      <div className="flex items-start gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={block.src}
          alt=""
          className="max-h-24 rounded border border-line object-contain "
        />
        <div className="space-y-1">
          <NumberField
            label={m.width}
            min={40}
            value={block.widthPx}
            suffix="px"
            onChange={(widthPx) => {
              // Aspect ratio stays locked (§5.3).
              const next = Math.max(40, widthPx);
              onChange({ ...block, widthPx: next, heightPx: Math.round(next * ratio) });
            }}
          />
          <div className="text-[10px] text-ink-subtle">{m.height(block.heightPx)}</div>
        </div>
      </div>
      <div className="space-y-1" title={m.chinesePictureHint}>
        <div className="flex items-center gap-1">
          <span className="shrink-0 text-[11px] text-ink-subtle">{m.chinesePicture}</span>
          {block.srcZh ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={block.srcZh} alt="" className="max-h-10 rounded border border-line object-contain" />
              <Button size="sm" variant="subtle" onClick={() => zhInput.current?.click()}>
                {m.replaceChinesePicture}
              </Button>
              <IconButton
                label={m.removeChinesePicture}
                variant="danger"
                onClick={() => {
                  const rest: ImageBlock = { ...block };
                  delete rest.srcZh;
                  onChange(rest);
                }}
              >
                <span aria-hidden>✕</span>
              </IconButton>
            </>
          ) : (
            <Button size="sm" variant="subtle" onClick={() => zhInput.current?.click()}>
              {m.addChinesePicture}
            </Button>
          )}
        </div>
        <input
          ref={zhInput}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void readZh(file);
            event.target.value = '';
          }}
        />
      </div>
      <FigureAlignField
        value={block.align}
        onChange={(align) => onChange({ ...block, align })}
      />
      <BiTextField
        translate={{ kind: 'altText' }}
        label={m.altText}
        value={block.altText}
        onChange={(altText) => onChange({ ...block, altText })}
        rows={1}
      />
      <CaptionField
        targetKey={editTargetKey({ kind: 'blockCaption', blockId: block.id })}
        className="space-y-2"
        value={block.caption}
        placement={block.captionPlacement}
        noun="picture"
        onChange={(patch) => onChange({ ...block, ...patch })}
      />
    </div>
  );
}


/**
 * The figure-row editor: the figure's own editor, the companion table's, and the
 * row-level choices between them (§ `FigureRowBlock`). The children are edited by
 * the same components a standalone block gets, so nothing about a figure changes
 * when a table joins it. "Remove table" unwraps back to the standalone figure —
 * the exact inverse of "+ Table beside".
 */
/**
 * A source panel (§`SourceBlock`): its label, its body, its footnote.
 *
 * The body recurses into `BlockEditor` itself, so everything a stem's blocks can do —
 * add a table, insert a picture, reorder, delete — a source's body can do, with no
 * second implementation to drift. The recursion terminates because a source may not
 * contain another source, and the insert affordances below withhold the kinds that
 * would nest a layout table inside this one.
 */
function SourceBlockEditor({
  block,
  onChange,
}: {
  block: Extract<ContentBlock, { kind: 'source' }>;
  onChange: (block: ContentBlock) => void;
}) {
  const language = useWorksheetStore((s) => s.mode.language);
  // An emptied label or footnote emits no node at all on the page (§ renderSource:
  // nothing renders an unmeasurable box) — so absent text needs a seed button here,
  // or a cleared line would be unrecoverable. Present text is typed on the page.
  const m = useMessages(BLOCK_EDITOR_MESSAGES);
  const hasLabel = block.label !== undefined && !isBiTextEmpty(block.label);
  const hasFootnote = block.footnote !== undefined && !isBiTextEmpty(block.footnote);

  return (
    <div className="space-y-3">
      <div>
        <GroupHeader title={m.label} hint={m.labelHint} />
        {hasLabel ? (
          <ExcerptRow
            text={biExcerpt(block.label, language)}
            targetKey={editTargetKey({ kind: 'sourceLabel', blockId: block.id })}
            actions={
              <IconButton
                label={m.removeLabel}
                variant="danger"
                onClick={() => onChange({ ...block, label: undefined })}
              >
                <span aria-hidden>✕</span>
              </IconButton>
            }
          />
        ) : (
          <Button
            size="sm"
            variant="subtle"
            onClick={() => onChange({ ...block, label: bi('Source A: ', '資料A：') })}
          >
            {m.addLabel}
          </Button>
        )}
      </div>

      <BlockEditor
        blocks={block.blocks}
        onChange={(blocks) => onChange({ ...block, blocks })}
        label={m.body}
        nested
      />

      <div className="border-t border-line pt-2">
        <GroupHeader
          title={m.footnote}
          hint={m.footnoteHint}
        />
        {hasFootnote ? (
          <ExcerptRow
            text={biExcerpt(block.footnote, language)}
            targetKey={editTargetKey({ kind: 'sourceFootnote', blockId: block.id })}
            actions={
              <IconButton
                label={m.removeFootnote}
                variant="danger"
                onClick={() => onChange({ ...block, footnote: undefined })}
              >
                <span aria-hidden>✕</span>
              </IconButton>
            }
          />
        ) : (
          <Button
            size="sm"
            variant="subtle"
            onClick={() => onChange({ ...block, footnote: bi('Note: ', '註：') })}
          >
            {m.addFootnote}
          </Button>
        )}
      </div>

      {/* The frame, last and on one line (k-0474): it is set once if at all, and the
          resting "Auto" is right for nearly every source. The explanation that used to
          take a paragraph is the row's tooltip. */}
      <div
        className="flex flex-wrap items-center gap-2 border-t border-line pt-2"
        title={
          block.framed === undefined
            ? !defaultFramed(block.blocks)
              ? m.noFrameOwnBox
              : m.framedOneSource
            : block.framed
              ? m.alwaysFramed
              : m.neverFramed
        }
      >
        <Eyebrow>{m.frame}</Eyebrow>
        <Segmented<'auto' | 'framed' | 'bare'>
          label={m.frameLabel}
          // Unstored means "follow the body", which is the resting state — a source
          // whose body is one table needs no frame of its own, because the table
          // already draws one (§`defaultFramed`).
          value={block.framed === undefined ? 'auto' : block.framed ? 'framed' : 'bare'}
          onChange={(choice) =>
            onChange({
              ...block,
              framed: choice === 'auto' ? undefined : choice === 'framed',
            })
          }
          options={[
            { value: 'auto', label: m.frameAuto },
            { value: 'framed', label: m.frameFramed },
            { value: 'bare', label: m.frameNone },
          ]}
        />
      </div>
    </div>
  );
}

/**
 * A stem's figure grid (§ `FigureGridBlock`, k-0545): how many to a row, then each cell's
 * label and its figure in the ordinary diagram (or picture) editor, keyed by the figure's
 * own id so a click on the page opens the one it hit.
 */
function FigureGridEditor({
  block,
  onChange,
}: {
  block: Extract<ContentBlock, { kind: 'figureGrid' }>;
  onChange: (block: ContentBlock) => void;
}) {
  const m = useMessages(BLOCK_EDITOR_MESSAGES);
  const setCell = (index: number, cell: (typeof block.cells)[number]) =>
    onChange({ ...block, cells: block.cells.map((c, i) => (i === index ? cell : c)) });
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Eyebrow>{m.gridColumns}</Eyebrow>
        <Segmented<string>
          label={m.gridColumns}
          value={String(block.columns ?? 2)}
          onChange={(value) => onChange({ ...block, columns: Number(value) === 2 ? undefined : Number(value) })}
          options={['1', '2', '3', '4'].map((value) => ({ value, label: value }))}
        />
      </div>
      {block.cells.map((cell, index) => (
        <div
          key={cell.figure.id}
          className="-mx-1.5 space-y-1.5 rounded-md border-t border-line px-1.5 pt-2"
          data-edit-target={editTargetKey({ kind: 'blockText', blockId: cell.figure.id })}
        >
          <label className="flex items-center gap-2 text-[12px] text-ink-subtle">
            {m.gridLabel}
            <input
              className="w-20 rounded border border-line bg-surface px-1.5 py-0.5 text-[13px] text-ink"
              value={plain(cell.label?.en ?? []) || plain(cell.label?.zh ?? [])}
              aria-label={m.gridLabelOf(index + 1)}
              onChange={(e) => setCell(index, { ...cell, label: bi(e.target.value, e.target.value) })}
            />
          </label>
          {cell.figure.kind === 'diagram' ? (
            <DiagramEditor
              block={cell.figure}
              onChange={(figure) => figure.kind === 'diagram' && setCell(index, { ...cell, figure })}
            />
          ) : (
            <ImageBlockEditor
              block={cell.figure}
              onChange={(figure) => figure.kind === 'image' && setCell(index, { ...cell, figure })}
            />
          )}
        </div>
      ))}
    </div>
  );
}

function FigureRowEditor({
  block,
  onChange,
  onUnwrap,
}: {
  block: Extract<ContentBlock, { kind: 'figureRow' }>;
  onChange: (block: ContentBlock) => void;
  onUnwrap: (survivor: ContentBlock) => void;
}) {
  const m = useMessages(BLOCK_EDITOR_MESSAGES);
  return (
    <div className="space-y-3">
      {/* Keyed by the children's own ids: the page selects the figure or a cell, not the row. */}
      <div
        className="-mx-1.5 rounded-md px-1.5"
        data-edit-target={editTargetKey({ kind: 'blockText', blockId: block.figure.id })}
      >
        {block.figure.kind === 'diagram' ? (
          <DiagramEditor
            block={block.figure}
            onChange={(figure) =>
              figure.kind === 'diagram' && onChange({ ...block, figure })
            }
          />
        ) : (
          <ImageBlockEditor
            block={block.figure}
            onChange={(figure) =>
              figure.kind === 'image' && onChange({ ...block, figure })
            }
          />
        )}
      </div>

      <div className="flex items-center gap-2 border-t border-line pt-2">
        <Eyebrow>{m.tableBeside}</Eyebrow>
        <Segmented<'left' | 'right'>
          label={m.tableSide}
          value={block.tableSide ?? 'right'}
          onChange={(tableSide) =>
            onChange({ ...block, tableSide: tableSide === 'right' ? undefined : tableSide })
          }
          options={[
            { value: 'left', label: m.left },
            { value: 'right', label: m.right },
          ]}
        />
        <span className="flex-1" />
        <Button size="sm" variant="subtle" onClick={() => onUnwrap(block.figure)}>
          {m.removeTable}
        </Button>
      </div>
      <div
        className="-mx-1.5 rounded-md px-1.5"
        data-edit-target={editTargetKey({ kind: 'blockText', blockId: block.table.id })}
      >
        <TableBlockEditor
          block={block.table}
          onChange={(table) => onChange({ ...block, table })}
        />
      </div>
    </div>
  );
}
