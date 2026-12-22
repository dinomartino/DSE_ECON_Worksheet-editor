'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { nanoid } from 'nanoid';
import { axisTickLabel, type Diagram, type DiagramPlace, type DiagramPoint, type DiagramSpanStyle } from '@/model/diagram';
import { resolveDiagram } from '@/model/diagramAnchors';
import { answerState, hasAnswerLayer, markNewAsAnswers, setAnswer } from '@/model/diagramAnswers';
import { newSpan, spanGeometry, type SpanClearance } from '@/model/diagramSpans';
import {
  attachPointOnDrop,
  attachSpanEndOnDrop,
  copyHandles,
  cursorFor,
  deleteHandles,
  dragHandles,
  nudgeHandles,
  drawn,
  handleId,
  handleText,
  hitTest,
  insertVertex,
  isBody,
  isClipEmpty,
  isTextHandle,
  setHandleText,
  normalizeRect,
  pasteInto,
  pointAt,
  sameHandle,
  selectWithin,
  snapPlace,
  snapPoint,
  snapToAxis,
  type DiagramClip,
  type DiagramHandle,
  type DiagramRect,
  type LabelAnchor,
} from '@/model/diagramDraw';
import { nextEquilibriumName, pointTitle, withPointLabel } from '@/model/diagramShift';
import { emptyBiText, isBiTextEmpty, parseRuns, plain, serializeRuns } from '@/model/text';
import { omit } from '@/model/omit';
import { editShownSide, shownSide, withPlaceholders } from '@/model/diagramText';
import { useDiagramPlaceholder } from './diagramPlaceholder';
import { createCanvasDrag, dragRun, nudgeRun, useCanvasDragKeys, type Held } from './canvasDrag';
import type { BiText, DiagramBlock, FontPair, LanguageMode, VersionMode } from '@/model/types';
import { areaPolygon, isAnchoredArea } from '@/model/diagramAreas';
import {
  areaLabelAnchor,
  areaLabelSeedOffset,
  arrowLabelAnchor,
  axisTickAnchor,
  axisTitleAnchor,
  curveLabelAnchor,
  diagramPlot,
  diagramSize,
  diagramSvg,
  diagramTitleAnchor,
  axisSpanClearance,
  ANSWER_INK,
  plotAspectOf,
  pointLabelAnchor,
  pointTickAnchor,
  tickLabelWidth,
  type Projection,
} from '@/render/diagram';
import { spanLayout } from '@/render/diagramSpan';
import { diagramBlockSvg } from '@/render/diagramPage';
import { useWorksheetStore } from '@/store/worksheetStore';
import { Button, CheckField, Eyebrow, IconButton, Segmented, SelectField } from '@/components/ui';
import { useModalLayer } from '@/components/ui/modalLayer';
import { Menu, type MenuItem } from '@/components/ui/Menu';
import { resolveMessages, sideOf, type TextKey } from '@/i18n/catalogue';
import { uiLanguage, useMessages } from '@/i18n/language';
import { BiTextField } from './BiTextField';
import { DIAGRAM_CANVAS_MESSAGES, DIAGRAM_RELATION_MESSAGES, pointTitleText } from './diagramEditing.messages';
import { TOOLBAR_MESSAGES } from './Toolbar.messages';
import { FieldScopeContext } from './fieldScope';
import { AreaInspector, ShadeMenu, ShiftCurveControls, areaName } from './DiagramAreaControls';
import {
  CurveRelationControls,
  DiagramScaleControls,
  PointRelationControls,
  SpanInspector,
  TickValueField,
  spanOptions,
  type SpanAlong,
} from './DiagramRelationControls';
import { isImeKeydown } from '@/components/ui/ime';
import { DrawFromAnswerButton } from '@/components/diagramAnswer/DrawAnswerButtons';
import { useDrawAnswer } from '@/components/diagramAnswer/drawAnswerStore';

/**
 * The drawing surface: an overlay on the same live SVG the exporter uses (no second
 * renderer, no "apply" step), editing the same unit-space geometry the panel does.
 * Every gesture replays one idempotent transform from the geometry captured at
 * pointer-down — no accumulated rounding.
 */

const newId = () => nanoid(10);

/**
 * Grab radius in CSS pixels, converted to unit space against the live plot size.
 *
 * Measured against the *rendered* plot, so zooming the stage in makes the grab area a
 * smaller share of the diagram — which is the point of zooming in to work on detail.
 */
const GRAB_PX = 11;
/** Snapping is looser than grabbing: it should catch an intersection you aimed near. */
const SNAP_PX = 14;
/** A drag shorter than this is a click that wobbled, not a marquee. */
const MARQUEE_MIN_PX = 4;
/**
 * A press that travels less than this is a click, not a move.
 *
 * Without it, every press on an element is a drag of zero-or-two pixels, so *selecting*
 * something silently nudges it — the click and the move gesture were indistinguishable.
 * Below the threshold no geometry is written at all, which is what makes clicking a
 * neighbouring element to inspect it a safe thing to do.
 */
const DRAG_MIN_PX = 4;

/**
 * Zoom levels for the stage.
 *
 * The diagram's stored size (typically 400×300) is a *print* size — on a 1500px screen
 * it occupies a quarter of the width, which is far too small to place a label into a
 * gap between two curves. Zoom scales what is displayed without touching the stored
 * geometry: `toUnit` divides the pointer position by the same factor, so unit space is
 * untouched and the export is unaffected.
 */
const ZOOMS = [1, 1.5, 2, 3];
const DEFAULT_ZOOM = 2;

/**
 * Arrow-key nudge distances, in unit space.
 *
 * `y` is inverted relative to the key because unit space grows upward while the key
 * names a screen direction — ArrowUp must raise the element, not lower it.
 *
 * The fine step is a fifth of a percent of the plot: small enough that a label can be
 * eased out of a collision one press at a time, large enough to see. Deliberately *not*
 * scaled by zoom — a nudge is a fixed edit to the geometry, and making it depend on how
 * far the stage happens to be zoomed in would mean the same keypress moved a curve a
 * different distance each session.
 */
const NUDGE_FINE = 0.002;
const NUDGE_COARSE = 0.02;
const NUDGE: Array<{ key: string; dx: number; dy: number }> = [
  { key: 'ArrowLeft', dx: -1, dy: 0 },
  { key: 'ArrowRight', dx: 1, dy: 0 },
  { key: 'ArrowUp', dx: 0, dy: 1 },
  { key: 'ArrowDown', dx: 0, dy: -1 },
];

/**
 * Pins where an undragged leader label is drawn into its `labelOffset`, so a drag or
 * nudge of it starts from there instead of jumping onto its region's centroid.
 */
function seedAreaLabels(
  diagram: Diagram,
  handles: DiagramHandle[],
  projection: Projection,
  language: LanguageMode,
): Diagram {
  const ids = new Set(handles.flatMap((h) => (h.kind === 'areaLabel' ? [h.areaId] : [])));
  if (ids.size === 0 || !diagram.areas) return diagram;
  let changed = false;
  const areas = diagram.areas.map((area) => {
    if (!ids.has(area.id) || area.labelOffset) return area;
    const seed = areaLabelSeedOffset(diagram, area, projection, language);
    if (!seed) return area;
    changed = true;
    return { ...area, labelOffset: seed };
  });
  return changed ? { ...diagram, areas } : diagram;
}

/**
 * The fixed end a line-shaping drag pivots about, or null if this is not one.
 *
 * The axis assist straightens a line relative to its *own other end*, so it only applies
 * to a handle that moves one end of something with two: a curve vertex or an arrow's tip.
 * A whole-body drag has no angle to change, and a label has no line at all.
 *
 * The anchor comes from the geometry captured at pointer-down, so a drag that has already
 * straightened once keeps measuring from where the far end really is rather than from a
 * value this gesture has been rewriting.
 */
function lineAnchorFor(base: Diagram, handle: DiagramHandle): DiagramPoint | null {
  if (handle.kind === 'vertex') {
    const curve = base.curves.find((c) => c.id === handle.curveId);
    if (!curve || curve.points.length < 2) return null;
    // The neighbouring vertex, not the far end: on a kinked curve each segment is
    // straightened against the corner it actually meets, which is how a quota's vertical
    // step is drawn without flattening the sloped section attached to it.
    const neighbour = handle.index === 0 ? curve.points[1] : curve.points[handle.index - 1];
    return neighbour ?? null;
  }
  if (handle.kind === 'arrowTo' || handle.kind === 'arrowFrom') {
    const arrow = base.arrows.find((a) => a.id === handle.arrowId);
    if (!arrow) return null;
    return handle.kind === 'arrowTo' ? arrow.from : arrow.to;
  }
  return null;
}

type Tool = 'select' | 'curve' | 'point' | 'label' | 'arrow' | 'span';

/**
 * The white the crop workspace shows beyond the current frame, in workspace pixels
 * (the diagram's own 1× coordinates — the zoom multiplies it like everything else).
 *
 * The frame can only be dragged over ground that is drawn, so this is how far outward a
 * single gesture can grow the picture. Committing at the edge re-derives the workspace
 * around the new frame, so a teacher who wants more keeps dragging — the margin is a
 * step size, not a ceiling. 120px is roomy against the 44/64px measured pads without
 * shrinking the diagram to a stamp inside the stage.
 */
const CROP_MARGIN = 120;

/** A crop frame in workspace coordinates: absolute edges, not pads. */
interface CropRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

type CanvasKey = TextKey<typeof DIAGRAM_CANVAS_MESSAGES>;

const TOOLS: Array<{ id: Tool; glyph: string; name: CanvasKey; hint: CanvasKey }> = [
  { id: 'select', glyph: '↖', name: 'toolSelect', hint: 'toolSelectHint' }, // i18n-ignore: catalogue key
  { id: 'curve', glyph: '╱', name: 'toolCurve', hint: 'toolCurveHint' }, // i18n-ignore: catalogue key
  { id: 'point', glyph: '•', name: 'toolPoint', hint: 'toolPointHint' }, // i18n-ignore: catalogue key
  { id: 'label', glyph: 'A', name: 'toolLabel', hint: 'toolLabelHint' }, // i18n-ignore: catalogue key
  { id: 'arrow', glyph: '→', name: 'toolArrow', hint: 'toolArrowHint' }, // i18n-ignore: catalogue key
  { id: 'span', glyph: '↔', name: 'toolSpan', hint: 'toolSpanHint' }, // i18n-ignore: catalogue key
];

interface Props {
  block: DiagramBlock;
  /** `run`: how the edit joins the undo step before it (`canvasDrag.ts`). */
  onChange: (block: DiagramBlock, run?: string) => void;
  onClose?: () => void;
  /** Win over the worksheet store: a saved graph draws in its own language and fonts. */
  language?: LanguageMode;
  fonts?: FontPair;
  /** Fill the parent as a page's surface rather than overlay the screen; no Done. */
  embedded?: boolean;
  /** Shown above the selection inspector (embedded: the graph's own settings). */
  panel?: ReactNode;
  /** A dialog over the embedded canvas owns the keyboard; the shortcuts stand down. */
  keysSuspended?: boolean;
  /** Wins over the page's Student / Teacher in Preview: a graph's image keeps its answer. */
  version?: VersionMode;
}

/**
 * A drag in progress (`move`/`create`/`marquee`), holding `base` — the diagram at
 * pointer-down — so each move re-applies one idempotent transform. `moved` means
 * past-threshold (unset = a click). A transient grab (press on an unselected element)
 * releases back to no selection. `source` is the owner's block at pointer-down: when that
 * changes under the drag, the drag is dropped. `returned`: the pointer is back where it began.
 */
type Gesture =
  | {
      kind: 'move';
      handles: DiagramHandle[];
      from: DiagramPoint;
      base: Diagram;
      source: DiagramBlock;
      moved: boolean;
      returned?: boolean;
      transient: boolean;
      /** The geometry and pointer of the last move, for what the release attaches. */
      last?: { diagram: Diagram; at: DiagramPoint };
    }
  | {
      kind: 'create';
      handles: DiagramHandle[];
      from: DiagramPoint;
      base: Diagram;
      source: DiagramBlock;
      moved: boolean;
      returned?: boolean;
    }
  | { kind: 'marquee'; from: DiagramPoint; base: Diagram; moved: boolean; additive: boolean };

/** Whether two states of a block draw the same: a drag that ends as it began saves nothing. */
const sameFigure = (a: DiagramBlock, b: DiagramBlock, aspect: number) =>
  JSON.stringify({ ...a, diagram: resolveDiagram(a.diagram, aspect) }) ===
  JSON.stringify({ ...b, diagram: resolveDiagram(b.diagram, aspect) });

export function DiagramCanvas({
  block: stored,
  onChange,
  onClose,
  language: languageProp,
  fonts: fontsProp,
  embedded = false,
  panel,
  keysSuspended = false,
  version: versionProp,
}: Props) {
  /**
   * The block mid-drag. Everything below draws and measures `block`, so the picture follows
   * the pointer, while the owner's `stored` block changes once, on release: one drag, one
   * undo step (`canvasDrag.ts`).
   */
  const [held, setHeld] = useState<Held<DiagramBlock> | null>(null);
  const block = held?.source === stored ? held.now : stored;
  const [drag] = useState(() => createCanvasDrag<DiagramBlock>(setHeld));

  // The canvas owns the keyboard while it is open. Without this, the preview's own
  // Delete handler fires on the same keypress and removes the whole diagram block that
  // is selected underneath — deleting one curve took the entire picture with it.
  useModalLayer();

  const m = useMessages(DIAGRAM_CANVAS_MESSAGES);
  const t = useMessages(TOOLBAR_MESSAGES);
  const storeLanguage = useWorksheetStore((s) => s.mode.language);
  const storeFonts = useWorksheetStore((s) => s.worksheet.fonts);
  const storeVersion = useWorksheetStore((s) => s.mode.version);
  const language = languageProp ?? storeLanguage;
  const fonts = fontsProp ?? storeFonts;

  /**
   * Preview: the diagram exactly as it prints, nothing drawn over it, nothing editable.
   * Tool, selection and zoom are left as they were, so Edit comes back where it was.
   */
  const [previewing, setPreviewing] = useState(false);
  /** Preview's own Student / Teacher; null follows the page. Never written to the page. */
  const [previewVersion, setPreviewVersion] = useState<VersionMode | null>(null);
  const shownVersion = previewVersion ?? versionProp ?? storeVersion;

  const [tool, setTool] = useState<Tool>('select');
  /** Draw answer: everything created while on joins the answer layer (teacher only). */
  // "Accept and edit" on ✦ Draw from the answer (k-0654): this diagram opens, or stays open, with Draw answer on.
  const [drawAnswers, setDrawAnswers] = useState(() => useDrawAnswer.getState().openCanvas?.blockId === block.id);
  useEffect(() => {
    if (useDrawAnswer.getState().openCanvas?.blockId === block.id) useDrawAnswer.getState().canvasOpened();
    return useDrawAnswer.subscribe((st) => {
      if (st.openCanvas?.blockId !== block.id) return;
      setDrawAnswers(true);
      useDrawAnswer.getState().canvasOpened();
    });
  }, [block.id]);
  /** Multi-selection. Empty means nothing is selected. */
  const [selected, setSelected] = useState<DiagramHandle[]>([]);
  const [snapping, setSnapping] = useState(true);
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  /**
   * Whether the stage is showing the crop workspace instead of the drawing surface.
   *
   * A mode rather than always-on handles: the frame's grab strips live exactly where
   * the drawing gestures start (the canvas edges are where marquees begin and axis
   * titles sit), and two gesture owners on one surface is the collision the modal-layer
   * rule exists to prevent.
   */
  const [cropping, setCropping] = useState(false);
  /**
   * The frame mid-drag, in workspace coordinates. Null outside a gesture: the resting
   * frame is *derived* from the block (it is the block's own edges), so only the
   * in-flight value is state — the standard drag rule, committed once on release.
   */
  const [cropRect, setCropRect] = useState<CropRect | null>(null);
  const [marquee, setMarquee] = useState<DiagramRect | null>(null);
  /**
   * The line the axis assist is currently straightening, or null.
   *
   * Drawn as a guide while the drag is live, then dropped on release. Without it the
   * assist is invisible until you let go and look: the pointer says one thing and the
   * geometry quietly does another, which reads as the canvas ignoring you rather than
   * helping. The guide is what makes "it snapped" a thing you can see happening.
   */
  const [axisGuide, setAxisGuide] = useState<{ from: DiagramPoint; to: DiagramPoint } | null>(null);
  /**
   * The piece of text being edited in place, if any.
   *
   * Held as a handle rather than a value, so the field reads through `handleText` on
   * every render and cannot drift from the model — the same reason the sidebar's fields
   * are derived rather than copied.
   */
  const [editing, setEditing] = useState<DiagramHandle | null>(null);
  /**
   * What the in-flight drag is moving.
   *
   * A transient grab deliberately leaves `selected` empty until release, so without this
   * the element under the pointer would lose its highlight for the whole drag — the one
   * moment feedback matters most. Kept in state rather than beside the gesture ref
   * because only state repaints the overlay.
   */
  const [dragging, setDragging] = useState<DiagramHandle[]>([]);
  /**
   * What is under the pointer right now. Drives the cursor only.
   *
   * Kept as the handle rather than a boolean because the *kind* is what the cursor
   * reports: grabbing a curve's endpoint reshapes the line, grabbing its body slides the
   * whole thing, and those are different enough edits that the pointer should say which
   * one a press will make before it is made.
   */
  const [hovering, setHovering] = useState<DiagramHandle | null>(null);
  /**
   * The clipboard lives in component state, not the system clipboard.
   *
   * Diagram geometry has no sensible text/plain form, and reading the system clipboard
   * needs a permission prompt that would interrupt a drawing session. Copying here is
   * scoped to the canvas, which is also what stops a stray ⌘V from pasting a curve into
   * a worksheet's text.
   */
  const [clip, setClip] = useState<DiagramClip | null>(null);
  /** The "Shade ▾" preset menu. Here so Escape closes it before anything else. */
  const [shadeOpen, setShadeOpen] = useState(false);
  /** The span tool's style and axis, and its first end once clicked. */
  const [spanStyle, setSpanStyle] = useState<DiagramSpanStyle>('doubleArrow');
  const [spanAlong, setSpanAlong] = useState<SpanAlong>('none');
  const [spanDraft, setSpanDraft] = useState<{ from: DiagramPlace; at: DiagramPoint } | null>(null);
  /** The pointer, while the span tool is waiting for its second end. */
  const [pointerAt, setPointerAt] = useState<DiagramPoint | null>(null);
  /** The crossing or point a drop here would attach to — drawn as a ring. */
  const [snapCue, setSnapCue] = useState<DiagramPoint | null>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef<Gesture | null>(null);
  /**
   * The marquee's live far corner.
   *
   * Kept in a ref as well as in state because `onPointerUp` runs in the same tick as the
   * last `onPointerMove`: reading the state there would see the value from *before* that
   * move and select against a box one frame stale. State drives the drawn rectangle,
   * the ref decides what the release actually caught.
   */
  const marqueeEnd = useRef<DiagramPoint>({ x: 0, y: 0 });

  // The stage renders the diagram at its stored pixel size and then scales the whole
  // thing with CSS to fit the viewport. Drawing at the stored size is what keeps the
  // projection below identical to the exporter's — scaling the *rendered result* cannot
  // change where anything is in unit space, whereas re-rendering at a different pixel
  // size could shift the padding the axis titles claim.
  const projection = useMemo(
    () => diagramPlot(block.diagram, { widthPx: block.widthPx, heightPx: block.heightPx, language, fonts }),
    [block.diagram, block.widthPx, block.heightPx, language, fonts],
  );

  // Everything here works on the resolved diagram — anchored points and derived curves
  // where their relations put them — and every commit stores that resolution, so the
  // plain `at`/`points` an older build draws stay current.
  const aspect = plotAspectOf(projection);
  const diagram = useMemo(() => resolveDiagram(block.diagram, aspect), [block.diagram, aspect]);
  /** Axis spans rest past the tick labels, measured by the renderer: hit them where drawn. */
  const spanClear = useMemo(() => axisSpanClearance(diagram, projection, 1, language), [diagram, projection, language]);
  const setDiagram = useCallback(
    (edited: Diagram, run?: string) => {
      // Draw answer flags whatever this edit created, however it was made.
      const flagged = drawAnswers ? markNewAsAnswers(block.diagram, edited) : edited;
      const diagram = resolveDiagram(flagged, aspect);
      // An edit that changes the room the picture needs (an axis span moved out, or its
      // label) re-measures; any other edit keeps the stored size, so nothing reflows.
      const before = diagramSize(block.diagram, block.widthPx, language);
      const after = diagramSize(diagram, block.widthPx, language);
      const remeasure = !diagram.crop && (before.widthPx !== after.widthPx || before.heightPx !== after.heightPx);
      const next = { ...block, diagram, ...(remeasure ? after : {}) };
      if (drag.active()) drag.move(next);
      // A nudge against the edge moves nothing, so it is no undo step either.
      else if (!run || !sameFigure(block, next, aspect)) onChange(next, run);
    },
    [block, onChange, aspect, language, drawAnswers, drag],
  );
  /** A drawn element as the current mode creates it: on the answer layer when Draw answer is on. */
  const stamp = <T extends object>(element: T): T => (drawAnswers ? { ...element, answer: true } : element);

  // A word missing in the paper's language draws as a faint "加入中文" to double-click (k-0894).
  const placeholder = useDiagramPlaceholder(language);
  const svg = useMemo(
    // The canvas always draws the answer layer (in red): the teacher must see what they draw.
    () =>
      diagramSvg(withPlaceholders(diagram, language, placeholder), {
        widthPx: block.widthPx,
        heightPx: block.heightPx,
        language,
        fonts,
        answers: 'show',
      }),
    [diagram, block.widthPx, block.heightPx, language, fonts, placeholder],
  );

  /**
   * The crop workspace: the same diagram redrawn with `CROP_MARGIN` of extra white on
   * every side of the current frame, so there is ground to drag the frame *outward*
   * onto — the fix for a clipped title is a wider frame, and a workspace the size of
   * the current canvas could only ever crop inward.
   *
   * Built by handing the renderer an inflated crop rather than by scaling or padding
   * the drawn result: the projection stays the shared one (§7.5), so the plot, the
   * title and every label sit in the workspace exactly where the committed picture
   * will put them — the frame overlay is the only thing here the exporter never sees.
   * The current pads are read off the live projection (`plot` against the stored box),
   * which makes the resting frame the block's own edges whether they were measured or
   * previously cropped.
   */
  const cropStage = useMemo(() => {
    if (!cropping) return null;
    const pads = {
      left: projection.plot.left,
      top: projection.plot.top,
      right: block.widthPx - projection.plot.right,
      bottom: block.heightPx - projection.plot.bottom,
    };
    const width = block.widthPx + CROP_MARGIN * 2;
    const inflated: Diagram = {
      ...diagram,
      crop: {
        left: pads.left + CROP_MARGIN,
        top: pads.top + CROP_MARGIN,
        right: pads.right + CROP_MARGIN,
        bottom: pads.bottom + CROP_MARGIN,
      },
    };
    // Sized by `diagramSize` on the inflated crop, NOT by the stored height plus the
    // margins: an auto-measured height embeds a plot that is not exactly 4:3 (the
    // measured x-title reserve narrows the plot after the height was derived), while a
    // committed crop holds the plot to its true aspect. The workspace must show the
    // shape a release will store, or the picture visibly changes on commit — which it
    // did: a west-edge drag flattened the curves the moment the pointer let go.
    const height = diagramSize(inflated, width, language).heightPx;
    return {
      width,
      height,
      svg: diagramSvg(inflated, { widthPx: width, heightPx: height, language, fonts, answers: 'show' }),
      /** The plot's edges in workspace coordinates — the frame may never cross them. */
      plot: {
        left: pads.left + CROP_MARGIN,
        top: pads.top + CROP_MARGIN,
        right: width - (pads.right + CROP_MARGIN),
        bottom: height - (pads.bottom + CROP_MARGIN),
      },
      /** The resting frame: the block's current edges, inset by the margin. */
      rest: {
        left: CROP_MARGIN,
        top: CROP_MARGIN,
        right: width - CROP_MARGIN,
        bottom: height - CROP_MARGIN,
      } as CropRect,
    };
  }, [cropping, diagram, block.widthPx, block.heightPx, language, fonts, projection]);

  /**
   * Release writes the frame into the model: pads stored plot-relative (`Diagram.crop`),
   * and the block takes the frame's own size — the crop *is* the printed picture, so
   * cropping tighter shrinks the figure on the page and cropping wider grows it, with
   * the plot printing the same size throughout (§ frame = printed size).
   */
  const commitCrop = useCallback(
    (rect: CropRect) => {
      if (!cropStage) return;
      const crop = {
        left: Math.max(0, Math.round(cropStage.plot.left - rect.left)),
        top: Math.max(0, Math.round(cropStage.plot.top - rect.top)),
        right: Math.max(0, Math.round(rect.right - cropStage.plot.right)),
        bottom: Math.max(0, Math.round(rect.bottom - cropStage.plot.bottom)),
      };
      const next: Diagram = { ...diagram, crop };
      const plotWidth = cropStage.plot.right - cropStage.plot.left;
      setCropRect(null);
      const size = diagramSize(next, Math.round(plotWidth + crop.left + crop.right), language);
      onChange({ ...block, diagram: next, ...size }, dragRun(newId()));
    },
    [cropStage, diagram, block, onChange, language],
  );

  /** Back to the measured frame: drop the crop and let `diagramSize` decide again. */
  const resetCrop = useCallback(() => {
    if (!diagram.crop) return;
    const next: Diagram = { ...diagram };
    delete next.crop;
    setCropRect(null);
    onChange({ ...block, diagram: next, ...diagramSize(next, block.widthPx, language) });
  }, [diagram, block, onChange, language]);

  /** Drop whatever drag is live: the picture goes back, and nothing reaches the document. */
  const cancelDrag = useCallback(() => {
    // An element being drawn goes with its drag, so nothing stays selected in its place.
    if (gestureRef.current?.kind === 'create') setSelected([]);
    gestureRef.current = null;
    drag.cancel();
    setCropRect(null);
    setMarquee(null);
    setDragging([]);
    setAxisGuide(null);
    setSnapCue(null);
  }, [drag]);
  useCanvasDragKeys(held !== null || marquee !== null, cancelDrag);

  const toggleCrop = useCallback(() => {
    cancelDrag();
    setCropping((current) => !current);
    // The crop owns the stage while it is up; a live selection or caret would leave
    // Delete and the arrow keys aimed at something no longer visible to point at.
    setSelected([]);
    setEditing(null);
  }, [cancelDrag]);

  /** What prints, in the version Preview shows: the page's own path (`render/diagramPage.ts`). */
  const previewSvg = useMemo(
    () => (previewing ? diagramBlockSvg(block, shownVersion, language, fonts) : ''),
    [previewing, block, shownVersion, language, fonts],
  );

  const showPreview = useCallback((on: boolean) => {
    setPreviewing(on);
    if (!on) return;
    // Whatever is mid-flight belongs to the drawing surface Preview takes away. Tool and
    // selection stay, so Edit returns to them.
    cancelDrag();
    setCropping(false);
    setEditing(null);
    setHovering(null);
    setSpanDraft(null);
    setShadeOpen(false);
  }, [cancelDrag]);

  /**
   * The drawn text boxes, measured from the real SVG rather than estimated.
   *
   * A label's anchor is a *baseline*, positioned at the start, middle or end of the text
   * depending on how that piece is anchored — so it is not where the words are, and
   * hit-testing on it alone left a long caption clickable only near one edge. The browser
   * has already laid the text out, so `getBBox()` answers exactly where each string sits,
   * including the parts an estimate gets wrong (CJK widths, superscripts, the font that
   * actually loaded).
   *
   * Matched to handles **in draw order**: `diagramSvg` emits text in a fixed sequence and
   * `labelAnchors` is built in that same order, so the nth measurable `<text>` is the nth
   * anchor. Re-measured whenever the SVG string changes, which is every edit.
   */
  const [textBoxes, setTextBoxes] = useState<Map<string, LabelAnchor['box']>>(new Map());
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    const nodes = surface.querySelectorAll<SVGTextElement>('svg text');
    const next = new Map<string, LabelAnchor['box']>();
    for (const node of nodes) {
      const key = node.textContent?.trim();
      if (!key) continue;
      let bbox: DOMRect;
      try {
        bbox = node.getBBox();
      } catch {
        continue; // Not laid out yet; the next render will catch it.
      }
      // Keyed by the text itself rather than by index: two labels reading the same thing
      // are interchangeable for this purpose (either box is a fair target for either),
      // and a key survives the element being re-created on every keystroke.
      if (!next.has(key)) {
        next.set(key, {
          x0: projection.ux(bbox.x),
          y0: projection.uy(bbox.y + bbox.height),
          x1: projection.ux(bbox.x + bbox.width),
          y1: projection.uy(bbox.y),
        });
      }
    }
    setTextBoxes(next);
    // `previewing`: Preview unmounts the surface, so an undo there re-measures on return.
  }, [svg, projection, previewing]);

  /**
   * Every piece of anchored text, at the unit-space position it is actually drawn.
   *
   * Built from the render's own anchor functions and then run back through the shared
   * projection's inverses, so a label is grabbable exactly where it appears. Deriving
   * these positions here instead would be the mistake `diagramPlot` exists to prevent
   * (§7.5) — the anchors depend on font size and padding the renderer owns.
   *
   * Text with nothing in it is skipped: an empty label draws nothing, and an invisible
   * hit target is worse than none at all.
   */
  const labelAnchors = useMemo<LabelAnchor[]>(() => {
    const out: LabelAnchor[] = [];
    const toUnitPoint = (x: number, y: number) => ({ x: projection.ux(x), y: projection.uy(y) });
    const has = (text?: { en?: unknown[]; zh?: unknown[] }) =>
      Boolean(text && ((text.en?.length ?? 0) > 0 || (text.zh?.length ?? 0) > 0));
    /**
     * The measured box for a piece of text, looked up by what it says.
     *
     * The side shown is what the browser laid out, so the lookup tries the language on
     * screen first and falls back — a bilingual diagram draws whichever side is populated.
     */
    const boxOf = (text?: BiText) => {
      if (!text) return undefined;
      const sides = language === 'zh' ? [text.zh, text.en] : [text.en, text.zh];
      for (const side of sides) {
        const key = plain(side).trim();
        if (key && textBoxes.has(key)) return textBoxes.get(key);
      }
      return undefined;
    };

    for (const curve of diagram.curves) {
      if (!has(curve.label)) continue;
      const at = curveLabelAnchor(curve, projection, 1);
      if (at) out.push({ handle: { kind: 'curveLabel', curveId: curve.id }, at: toUnitPoint(at.x, at.y), box: boxOf(curve.label) });
    }
    for (const mark of diagram.points) {
      if (has(mark.label)) {
        const at = pointLabelAnchor(mark, projection, 1);
        out.push({ handle: { kind: 'pointLabel', pointId: mark.id }, at: toUnitPoint(at.x, at.y), box: boxOf(mark.label) });
      }
      if (has(mark.xTickLabel)) {
        const at = pointTickAnchor(mark, 'x', projection, 1, language);
        out.push({ handle: { kind: 'pointTick', pointId: mark.id, axis: 'x' }, at: toUnitPoint(at.x, at.y), box: boxOf(mark.xTickLabel) });
      }
      if (has(mark.yTickLabel)) {
        const at = pointTickAnchor(mark, 'y', projection, 1, language);
        out.push({ handle: { kind: 'pointTick', pointId: mark.id, axis: 'y' }, at: toUnitPoint(at.x, at.y), box: boxOf(mark.yTickLabel) });
      }
    }
    for (const arrow of diagram.arrows) {
      if (!has(arrow.label)) continue;
      const at = arrowLabelAnchor(arrow, projection, 1);
      out.push({ handle: { kind: 'arrowLabel', arrowId: arrow.id }, at: toUnitPoint(at.x, at.y), box: boxOf(arrow.label) });
    }
    for (const area of diagram.areas ?? []) {
      if (!has(area.label)) continue;
      const at = areaLabelAnchor(diagram, area, projection, language);
      if (at) out.push({ handle: { kind: 'areaLabel', areaId: area.id }, at: toUnitPoint(at.x, at.y), box: boxOf(area.label) });
    }
    for (const span of diagram.spans ?? []) {
      if (!has(span.label)) continue;
      const layout = spanLayout(diagram, span, projection, 1, spanClear);
      if (layout) {
        out.push({
          handle: { kind: 'spanLabel', spanId: span.id },
          at: toUnitPoint(layout.label.x, layout.label.y),
          box: boxOf(span.label),
        });
      }
    }
    // The diagram's title is deliberately NOT a hit target. It is edited in the sidebar
    // and auto-placed, so there is nothing on the canvas to select, drag or retype — it
    // is drawn (the canvas must still show the printed picture) but inert.
    for (const axis of ['x', 'y'] as const) {
      if (has(diagram[axis].title)) {
        const at = axisTitleAnchor(diagram, axis, projection, block.widthPx, 1, language);
        out.push({ handle: { kind: 'axisTitle', axis }, at: toUnitPoint(at.x, at.y), box: boxOf(diagram[axis].title) });
      }
      for (const tick of diagram[axis].ticks ?? []) {
        const text = axisTickLabel(diagram[axis], tick);
        const at = axisTickAnchor(tick, axis, projection, 1, tickLabelWidth(text, language, 1));
        out.push({ handle: { kind: 'axisTick', axis, tickId: tick.id }, at: toUnitPoint(at.x, at.y), box: boxOf(text) });
      }
    }
    return out;
  }, [diagram, projection, block.widthPx, language, textBoxes, spanClear]);

  /** Pointer event → unit space, undoing the CSS scale the stage is displayed at. */
  const toUnit = useCallback(
    (event: { clientX: number; clientY: number }): DiagramPoint => {
      const surface = surfaceRef.current;
      if (!surface) return { x: 0, y: 0 };
      const rect = surface.getBoundingClientRect();
      // rect is the on-screen size; the SVG's own coordinate system is widthPx wide.
      const scaleX = block.widthPx / (rect.width || 1);
      const scaleY = block.heightPx / (rect.height || 1);
      return {
        x: projection.ux((event.clientX - rect.left) * scaleX),
        y: projection.uy((event.clientY - rect.top) * scaleY),
      };
    },
    [projection, block.widthPx, block.heightPx],
  );

  /**
   * Grab/snap radii in unit space, derived from the plot's *displayed* pixel span.
   *
   * Dividing the pixel radius by the zoom is what makes the grab area a constant size
   * on screen: at 3× a curve is three times further from its neighbour in screen pixels,
   * so a fixed unit-space radius would feel three times stickier.
   */
  const radii = useMemo(() => {
    const span = Math.max(1, (projection.plot.right - projection.plot.left) * zoom);
    return {
      grab: GRAB_PX / span,
      snap: SNAP_PX / span,
      marquee: MARQUEE_MIN_PX / span,
      drag: DRAG_MIN_PX / span,
    };
  }, [projection, zoom]);

  /**
   * The plot's pixel width ÷ height.
   *
   * The axis assist judges "near horizontal" as it *looks*, and unit space is square
   * while the plot is drawn wider than tall — so the angle has to be measured in screen
   * proportions. Taken from the shared projection rather than from `block.widthPx`: the
   * padding the axis titles claim is part of the difference, and a diagram with a long
   * x-axis title has a visibly narrower plot than its canvas suggests.
   */
  const plotAspect = useMemo(() => {
    const w = projection.plot.right - projection.plot.left;
    const h = projection.plot.bottom - projection.plot.top;
    return h > 0 ? w / h : 1;
  }, [projection]);

  const maybeSnap = useCallback(
    (at: DiagramPoint, draggedId?: string) =>
      snapping ? snapPoint(diagram, at, radii.snap, draggedId) : at,
    [snapping, diagram, radii.snap],
  );

  const onPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0) return;
    // A drag whose release never came (or a second finger): this press only ends it.
    if (drag.active()) {
      onPointerUp();
      return;
    }
    (event.target as Element).setPointerCapture?.(event.pointerId);
    const at = toUnit(event);

    if (tool === 'select') {
      const handle = hitTest(diagram, at, radii.grab, labelAnchors, spanClear, aspect);

      if (!handle) {
        // Empty space starts a marquee. Holding Shift keeps what is already selected,
        // so a box can be added to a click-selection rather than replacing it.
        if (!event.shiftKey) setSelected([]);
        gestureRef.current = {
          kind: 'marquee',
          from: at,
          base: diagram,
          moved: false,
          additive: event.shiftKey,
        };
        return;
      }

      // Shift-click toggles one element in or out of the selection and never drags: a
      // press meant to add a third curve to a group must not also move the group.
      if (event.shiftKey) {
        setSelected(
          selected.some((h) => sameHandle(h, handle))
            ? selected.filter((h) => !sameHandle(h, handle))
            : [...selected, handle],
        );
        return;
      }

      // A plain press on a member of the current selection drags the whole selection, so
      // a group can be moved by any one of its members. Anything else grabs just what is
      // under the pointer — including a vertex of an already-selected curve, which is why
      // this asks `sameHandle` rather than only comparing element ids: matching by id
      // alone made clicking a curve's endpoint drag the entire curve.
      const inSelection = selected.some(
        (h) => sameHandle(h, handle) || (isBody(h) && isBody(handle) && handleId(h) === handleId(handle)),
      );
      const handles = inSelection ? selected : [handle];
      gestureRef.current = {
        kind: 'move',
        handles,
        from: at,
        base: seedAreaLabels(diagram, handles, projection, language),
        source: stored,
        moved: false,
        // A drag lets go of what it moved, whatever it grabbed. Keeping a single element
        // armed after its own drag is the whole reported bug: the teacher has visibly
        // finished with it, reaches for the next one, and moves this one instead. Only a
        // *group* survives its drag, because a multi-element selection is deliberate work
        // that would be tedious to rebuild after every nudge.
        transient: handles.length === 1,
      };
      // The selection is *not* set here. A press that turns out to be a drag never needs
      // it, and a press that turns out to be a click sets it on release — so the handles
      // drawn during a drag are the ones being dragged, and nothing is left selected
      // afterwards to be caught by the next press.
      return;
    }

    if (tool === 'span') {
      // Two clicks, each end snapping to a point or crossing it can then follow.
      const end = snapping ? snapPlace(diagram, at, radii.snap, aspect) : { place: at, at };
      if (!spanDraft) {
        setSpanDraft({ from: end.place, at: end.at });
        return;
      }
      const id = newId();
      const span = newSpan(id, spanDraft.from, end.place, spanStyle, spanAlong === 'none' ? undefined : spanAlong);
      setDiagram({ ...diagram, spans: [...(diagram.spans ?? []), span] });
      setSelected([{ kind: 'span', spanId: id }]);
      setSpanDraft(null);
      setSnapCue(null);
      setTool('select');
      return;
    }

    if (tool === 'point' || tool === 'label') {
      // Click-to-place: no drag, so the element is committed immediately and selected
      // so the inspector on the right is already pointed at what was just created.
      const id = newId();
      if (tool === 'point') {
        const snapped = maybeSnap(at);
        // Snapping can land exactly on a point that is already there — aiming at an
        // intersection that is already marked. Select that one rather than stacking an
        // invisible duplicate on top of it.
        const existing = pointAt(diagram, snapped);
        if (existing) {
          setSelected([{ kind: 'point', pointId: existing.id }]);
        } else {
          // Placed on a crossing, it attaches there and follows the curves.
          const placed = { ...diagram, points: [...diagram.points, drawn.point(id, snapped)] };
          setDiagram(snapping ? attachPointOnDrop(placed, id, radii.snap, aspect) : placed);
          setSelected([{ kind: 'point', pointId: id }]);
        }
        setSnapCue(null);
      } else {
        setDiagram({ ...diagram, labels: [...diagram.labels, drawn.label(id, at)] });
        setSelected([{ kind: 'label', labelId: id }]);
      }
      setTool('select');
      return;
    }

    // Curve and arrow are drag-to-draw. The element is created at pointer-down with
    // zero length and its far end is then dragged, which means the same `applyDrag`
    // path drives both creating and editing — one code path, one set of clamps.
    const id = newId();
    const start = maybeSnap(at);
    if (tool === 'curve') {
      // Stamped here, not only in `setDiagram`: the gesture replays from `base`.
      const base = { ...diagram, curves: [...diagram.curves, stamp(drawn.curve(id, start, start))] };
      gestureRef.current = {
        kind: 'create',
        handles: [{ kind: 'vertex', curveId: id, index: 1 }],
        from: start,
        base,
        source: stored,
        moved: false,
      };
      drag.begin(stored);
      setDiagram(base);
      setSelected([{ kind: 'curve', curveId: id }]);
    } else {
      const base = { ...diagram, arrows: [...diagram.arrows, stamp(drawn.arrow(id, start, start))] };
      gestureRef.current = {
        kind: 'create',
        handles: [{ kind: 'arrowTo', arrowId: id }],
        from: start,
        base,
        source: stored,
        moved: false,
      };
      drag.begin(stored);
      setDiagram(base);
      setSelected([{ kind: 'arrow', arrowId: id }]);
    }
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const gesture = gestureRef.current;
    let at = toUnit(event);

    // With no gesture running, a move is just a hover: report whether something is
    // grabbable so the cursor can say so. Grab-and-go has no visible arming step, so the
    // cursor is the only thing that tells you a press here will move something.
    if (!gesture) {
      if (tool === 'select') setHovering(hitTest(diagram, at, radii.grab, labelAnchors, spanClear, aspect));
      // Placing a point or a span end: show what a click here would attach to.
      if (tool === 'point' || tool === 'span') {
        const target = snapping ? snapPlace(diagram, at, radii.snap, aspect) : null;
        setSnapCue(target && target.at !== target.place ? target.at : null);
        if (tool === 'span') setPointerAt(at);
      }
      return;
    }

    // Something else changed the figure under the drag: it has nothing left to move.
    if (gesture.kind !== 'marquee' && gesture.source !== stored) {
      cancelDrag();
      return;
    }

    if (gesture.kind === 'marquee') {
      // A marquee that has not travelled far enough is still a click; not drawing the
      // box until then stops a one-pixel wobble from flashing a rectangle on screen.
      const far =
        Math.abs(at.x - gesture.from.x) > radii.marquee ||
        Math.abs(at.y - gesture.from.y) > radii.marquee;
      if (!far) return;
      gesture.moved = true;
      marqueeEnd.current = at;
      setMarquee({ from: gesture.from, to: at });
      return;
    }

    // Until the pointer has travelled past the threshold this press is still a click, so
    // no geometry is written. Creating is exempt: a curve is drawn *by* the drag, and its
    // stray-click case is already handled by the rollback on release.
    if (gesture.kind === 'move' && !gesture.moved) {
      const far =
        Math.abs(at.x - gesture.from.x) > radii.drag || Math.abs(at.y - gesture.from.y) > radii.drag;
      if (!far) return;
      setDragging(gesture.handles);
      drag.begin(stored);
    }
    gesture.returned = Math.abs(at.x - gesture.from.x) < 1e-9 && Math.abs(at.y - gesture.from.y) < 1e-9;

    // Straightening the line being drawn or reshaped. This applies to the *shape* of a
    // line — an endpoint moving relative to its own other end — and never to a body drag
    // or a group, where "the angle" is not a thing the gesture is changing.
    //
    // Shift **turns the assist off** rather than forcing an axis, which is the inverse of
    // what it used to mean. Auto-straightening handles the case Shift was really for
    // (a line meant to be flat), and once it does, the modifier is far more useful as the
    // escape hatch for the rarer opposite intent: a deliberately shallow slope the assist
    // would otherwise flatten every time.
    const single = gesture.handles.length === 1 ? gesture.handles[0] : null;

    // Point-snapping first. Only a lone endpoint drag snaps: dragging a whole body — or a
    // multi-selection — by its snapped position would jump everything the moment the
    // pointer passed an intersection, which is exactly what a group move must not do.
    const canPointSnap = Boolean(single && single.kind !== 'curve' && single.kind !== 'arrow');
    const draggedId =
      single?.kind === 'vertex' ? single.curveId : single?.kind === 'point' ? single.pointId : undefined;
    const pointSnapped = canPointSnap ? maybeSnap(at, draggedId) : at;
    const caughtAPoint = pointSnapped !== at;
    // A dropped point or span end attaches to what it caught; the ring says so first.
    const attaches = single && (single.kind === 'point' || single.kind === 'spanFrom' || single.kind === 'spanTo');
    setSnapCue(attaches && caughtAPoint ? pointSnapped : null);
    at = pointSnapped;

    // Then straightening — but never over a caught intersection. The order is the
    // priority: landing an endpoint exactly on an existing point is a stronger, more
    // specific intent than making the line flat, and straightening afterwards would drag
    // the end back off the point it had just caught.
    const lineEnd = single && !event.shiftKey && !caughtAPoint ? lineAnchorFor(gesture.base, single) : null;
    if (lineEnd) {
      const straightened = snapToAxis(lineEnd, at, plotAspect);
      const engaged = straightened.x !== at.x || straightened.y !== at.y;
      setAxisGuide(engaged ? { from: lineEnd, to: straightened } : null);
      at = straightened;
    } else {
      setAxisGuide(null);
    }

    gesture.moved = true;
    const next = dragHandles(gesture.base, gesture.handles, gesture.from, at, undefined, aspect);
    if (gesture.kind === 'move') gesture.last = { diagram: next, at };
    setDiagram(next);
  };

  /** The drag's one save, and so its one undo step. */
  const saveDrag = () => {
    const next = drag.release(stored, (a, b) => sameFigure(a, b, aspect));
    if (next) onChange(next, dragRun(newId()));
  };

  const onPointerUp = () => {
    const gesture = gestureRef.current;
    // Brought back to where it was picked up: the drag comes to nothing. So does a press
    // that drew no line (a stray click with the curve or arrow tool).
    if (gesture && gesture.kind !== 'marquee' && (gesture.returned || (gesture.kind === 'create' && !gesture.moved))) {
      cancelDrag();
      return;
    }
    gestureRef.current = null;
    setMarquee(null);
    setDragging([]);
    // The guide reports a live gesture, so it goes with the gesture. Leaving it drawn
    // would turn a transient hint into a line on the diagram that nothing can select.
    setAxisGuide(null);
    setSnapCue(null);
    if (!gesture) return;

    if (gesture.kind === 'marquee') {
      if (!gesture.moved) return; // A click in empty space: the deselect already happened.
      const caught = selectWithin(gesture.base, { from: gesture.from, to: marqueeEnd.current }, labelAnchors, spanClear, aspect);
      setSelected((current) => {
        if (!gesture.additive) return caught;
        const merged = [...current];
        for (const handle of caught) {
          if (!merged.some((h) => sameHandle(h, handle))) merged.push(handle);
        }
        return merged;
      });
      return;
    }

    if (gesture.kind === 'move') {
      // The press never travelled: it was a click, and a click selects. This is the only
      // place a plain click sets the selection, which is what keeps "click to inspect"
      // and "drag to move" from being the same gesture with different outcomes.
      if (!gesture.moved) {
        setSelected(gesture.handles);
        return;
      }
      // Released on a crossing, a point attaches; a span end attaches to a point too.
      const single = gesture.handles.length === 1 ? gesture.handles[0] : null;
      if (single && gesture.last && snapping) {
        const { diagram: last, at } = gesture.last;
        if (single.kind === 'point') setDiagram(attachPointOnDrop(last, single.pointId, radii.snap, aspect));
        if (single.kind === 'spanFrom' || single.kind === 'spanTo') {
          setDiagram(attachSpanEndOnDrop(last, single.spanId, single.kind === 'spanFrom' ? 'from' : 'to', at, radii.snap, aspect));
        }
      }
      saveDrag();
      // The drag is over. A transient grab releases its selection so the moved element is
      // no longer armed — clicking the next element then selects that element rather than
      // dragging one the user thought they had let go of.
      if (gesture.transient) setSelected([]);
      return;
    }

    saveDrag();
    setTool('select');
  };

  /**
   * Double-click edits text where it is drawn, or puts a kink in a curve.
   *
   * Text wins, and it wins because `hitTest` already prefers anchored text to the body
   * under it — a curve's name sits right beside its line, so without that preference
   * double-clicking "S₁" would kink the supply curve instead of retyping the label. The
   * two outcomes share the gesture because they never share a target.
   */
  const onDoubleClick = (event: React.MouseEvent) => {
    const at = toUnit(event);
    const handle = hitTest(diagram, at, radii.grab, labelAnchors, spanClear, aspect);
    if (!handle) return;
    if (isTextHandle(handle)) {
      // The selection follows the edit, so the sidebar is already showing the same thing
      // the caret is in — two views of one element rather than two different subjects.
      setSelected([handle]);
      setEditing(handle);
      return;
    }
    if (handle.kind === 'curve') setDiagram(insertVertex(diagram, handle.curveId, at));
  };

  const doCopy = useCallback(() => {
    if (selected.length === 0) return;
    setClip(copyHandles(diagram, selected, aspect));
  }, [diagram, selected, aspect]);

  const doPaste = useCallback(() => {
    if (isClipEmpty(clip)) return;
    // The pasted copies become the selection, so the very next drag moves the new
    // elements rather than the originals — which is what makes paste-then-drag the
    // natural way to build "S₁ and S₂" out of one curve.
    const { diagram: next, handles } = pasteInto(diagram, clip!, newId);
    setDiagram(next);
    setSelected(handles);
  }, [clip, diagram, setDiagram]);

  const doDelete = useCallback(() => {
    if (selected.length === 0) return;
    setDiagram(deleteHandles(diagram, selected, aspect));
    setSelected([]);
  }, [diagram, selected, setDiagram, aspect]);

  const doDuplicate = useCallback(() => {
    if (selected.length === 0) return;
    const { diagram: next, handles } = pasteInto(diagram, copyHandles(diagram, selected, aspect), newId);
    setDiagram(next);
    setSelected(handles);
  }, [diagram, selected, setDiagram, aspect]);

  // One list for both forms: the row of buttons (2xl) and the overflow menu below it.
  const clipboardItems: MenuItem[] = [
    { label: m.copy, hint: '⌘C', onSelect: doCopy, disabled: selected.length === 0 },
    { label: m.paste, hint: '⌘V', onSelect: doPaste, disabled: isClipEmpty(clip) },
    { label: m.duplicate, hint: '⌘D', onSelect: doDuplicate, disabled: selected.length === 0 },
    { label: m.delete, hint: '⌫', onSelect: doDelete, disabled: selected.length === 0, danger: true },
  ];

  // Shortcuts are scoped to the overlay and ignored while a field has focus, the same
  // rule the preview follows (§ "Direct manipulation on the page") — otherwise Backspace
  // in a label field would delete the element being labelled, and ⌘C would steal the
  // copy of the text the teacher had selected in that field.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (keysSuspended) return;
      const target = event.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      // Preview edits nothing; its own listener below handles Escape.
      if (previewing) return;

      if (event.key === 'Escape') {
        if (typing) return;
        event.preventDefault();
        if (shadeOpen) {
          setShadeOpen(false);
          return;
        }
        if (spanDraft) {
          setSpanDraft(null);
          return;
        }
        // Escape peels back one layer at a time: leave crop mode first, then clear the
        // selection, and close only when there is nothing left to peel. Closing out
        // from under a selection would lose the drawing context with no warning.
        if (cropping) {
          setCropping(false);
          setCropRect(null);
        } else if (selected.length > 0) setSelected([]);
        else if (!embedded) onClose?.();
        return;
      }
      // Mid-drag the figure belongs to the pointer; Esc and undo are `useCanvasDragKeys`'s.
      if (typing || drag.active()) return;
      // Every other shortcut acts on the drawing, and the crop workspace is not it —
      // ⌘A would build a selection there is no surface to show.
      if (cropping) return;

      const accel = event.metaKey || event.ctrlKey;
      if (accel && event.key.toLowerCase() === 'c') {
        event.preventDefault();
        doCopy();
        return;
      }
      if (accel && event.key.toLowerCase() === 'v') {
        event.preventDefault();
        doPaste();
        return;
      }
      if (accel && event.key.toLowerCase() === 'x') {
        event.preventDefault();
        doCopy();
        doDelete();
        return;
      }
      if (accel && event.key.toLowerCase() === 'd') {
        // Duplicate in place: copy and paste in one stroke, without disturbing the clip.
        event.preventDefault();
        if (selected.length === 0) return;
        const { diagram: next, handles } = pasteInto(diagram, copyHandles(diagram, selected, aspect), newId);
        setDiagram(next);
        setSelected(handles);
        return;
      }
      if (accel && event.key.toLowerCase() === 'a') {
        event.preventDefault();
        setSelected(selectWithin(diagram, { from: { x: 0, y: 0 }, to: { x: 1, y: 1 } }, labelAnchors, spanClear, aspect));
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        doDelete();
        return;
      }

      // Arrow keys nudge the selection. Dragging is how a shape is placed roughly;
      // this is how it is placed exactly — a curve label one step clear of the line it
      // names is a judgement the pointer cannot make at 400px wide. It routes through
      // the same `dragHandles` a drag does, so a nudge and a drag produce identical
      // geometry and every handle kind (including a tick's along-axis constraint and a
      // label's offset) obeys its own rule for free.
      const step = NUDGE.find((n) => n.key === event.key);
      if (step) {
        if (selected.length === 0) return;
        event.preventDefault();
        // Shift takes the coarse step, matching the modifier's meaning everywhere else
        // on the page; the fine step is the default because this gesture exists for
        // precision.
        const size = event.shiftKey ? NUDGE_COARSE : NUDGE_FINE;
        setDiagram(
          nudgeHandles(
            seedAreaLabels(diagram, selected, projection, language),
            selected,
            { x: step.dx * size, y: step.dy * size },
            aspect,
          ),
          nudgeRun(block.id, selected),
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, diagram, block.id, drag, labelAnchors, setDiagram, onClose, embedded, doCopy, doPaste, doDelete, cropping, shadeOpen, spanDraft, projection, aspect, language, spanClear, keysSuspended, previewing]);

  // Preview's keys, in a listener of their own: registered once per Preview, so no
  // re-render can swap it out mid-keypress. Escape goes back to Edit, as the page's
  // Preview does. ⌘A (it would select the toolbar's words) and Backspace (WebKit can
  // take it as Back) are spent here, as Edit spends them.
  useEffect(() => {
    if (!previewing) return;
    const onKey = (event: KeyboardEvent) => {
      if (keysSuspended) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setPreviewing(false);
      } else if (
        event.key === 'Backspace' ||
        event.key === 'Delete' ||
        ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a')
      ) {
        event.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewing, keysSuspended]);

  const activeTool = TOOLS.find((t) => t.id === tool);

  const editingText = editing ? handleText(diagram, editing) : null;
  /**
   * Where the in-place editor opens, in the SVG's own pixel coordinates.
   *
   * Read from `labelAnchors` when the text is drawn, so the field lands on the words.
   * Text that is *empty* is deliberately absent from that list — an invisible drag target
   * is worse than none — but it still has to be editable, or a title could be created and
   * never typed into. `anchorFallback` computes the position such a label will occupy
   * once it has content, from the same anchor functions the renderer uses.
   */
  const editingAt = useMemo(() => {
    if (!editing) return null;
    const drawn = labelAnchors.find((label) => sameHandle(label.handle, editing));
    if (drawn) return { x: projection.px(drawn.at.x), y: projection.py(drawn.at.y) };
    if (editing.kind === 'diagramTitle') return diagramTitleAnchor(diagram, projection, 1, language);
    if (editing.kind === 'axisTitle') {
      return axisTitleAnchor(diagram, editing.axis, projection, block.widthPx, 1, language);
    }
    if (editing.kind === 'areaLabel') {
      const area = (diagram.areas ?? []).find((a) => a.id === editing.areaId);
      return area ? areaLabelAnchor(diagram, area, projection, language) : null;
    }
    if (editing.kind === 'spanLabel') {
      const span = (diagram.spans ?? []).find((s) => s.id === editing.spanId);
      return span ? (spanLayout(diagram, span, projection, 1, spanClear)?.label ?? null) : null;
    }
    return null;
  }, [editing, labelAnchors, projection, diagram, language, block.widthPx, spanClear]);

  const toolNameClass = embedded ? 'sr-only 2xl:not-sr-only' : 'sr-only min-[1360px]:not-sr-only';

  const toolbarHint = cropping
    ? m.hintCrop
    : spanDraft
      ? m.hintSpanEnd
      : selected.length > 1
        ? m.selectedCount(selected.length)
        : activeTool && m[activeTool.hint];

  const surface = (
    <div
      className={
        embedded
          ? 'zone-dark flex h-full min-h-0 flex-col bg-desk'
          : 'zone-dark fixed inset-0 z-50 flex animate-fade-in flex-col bg-desk/95 backdrop-blur-sm'
      }
    >
      {/* One row from 1024 (`canvasToolbar.test.ts`): the heading is for readers only,
          clipboard shortcuts live in the tooltip, and the hint and span options sit over
          the stage. */}
      <header className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-4 py-3 text-ink">
        {!embedded && <span className="sr-only">{m.heading}</span>}

        {/* Edit or look, named both ways like the page's own switch (`Toolbar.tsx`). */}
        <Segmented
          label={m.canvasMode}
          value={previewing ? 'preview' : 'edit'}
          onChange={(next) => showPreview(next === 'preview')}
          options={[
            { value: 'edit', label: t.edit, title: m.editModeTitle },
            { value: 'preview', label: t.preview, title: m.previewModeTitle },
          ]}
        />

        {/* Preview hides the editing controls but keeps their room, so nothing jumps. */}
        <div className={previewing ? 'contents invisible' : 'contents'} inert={previewing}>
        <span className="h-8 w-px bg-line-strong" />

        <div className="flex gap-1">
          {TOOLS.map((item) => (
            <button
              key={item.id}
              type="button"
              title={`${m[item.name]}: ${m[item.hint]}`}
              aria-pressed={tool === item.id}
              onClick={() => {
                setTool(item.id);
                setSpanDraft(null);
                setSnapCue(null);
              }}
              className={
                'flex h-11 min-w-11 items-center gap-1.5 rounded-lg border px-2.5 text-base ' +
                'transition-[background-color,border-color,color,opacity,transform,scale] duration-150 ease-out-soft active:scale-[0.97] ' +
                (tool === item.id
                  ? 'border-accent bg-accent text-on-accent'
                  : 'border-line-strong bg-surface-raised text-ink hover:bg-surface-hover')
              }
            >
              <span aria-hidden className="text-lg leading-none">{item.glyph}</span>
              {/* Narrow, the tools are glyphs (the name stays for readers and in the
                  tooltip), so the toolbar keeps one row: embedded below 2xl, the overlay
                  below 1360. */}
              <span className={`text-xs font-medium ${toolNameClass}`}>{m[item.name]}</span>
            </button>
          ))}
          <ShadeMenu
            diagram={diagram}
            open={shadeOpen}
            onOpenChange={setShadeOpen}
            newId={newId}
            compact={embedded}
            onAdd={(added) => {
              setDiagram({ ...diagram, areas: [...(diagram.areas ?? []), ...added] });
              setSelected(added.map((area) => ({ kind: 'area', areaId: area.id })));
              setTool('select');
            }}
          />
        </div>

        {/* Draw answer: a mode like the tools, in the answer's own red so it reads as
            "this goes on the teacher's copy" before anything is drawn. */}
        <button
          type="button"
          aria-pressed={drawAnswers}
          title={m.drawAnswerTitle}
          onClick={() => setDrawAnswers((on) => !on)}
          className={
            'flex h-11 items-center gap-1.5 rounded-lg border px-2.5 text-base ' +
            'transition-[background-color,border-color,color,opacity,transform,scale] duration-150 ease-out-soft active:scale-[0.97] ' +
            (drawAnswers
              ? 'border-danger bg-danger-soft text-danger-ink'
              : 'border-line-strong bg-surface-raised text-ink hover:bg-surface-hover')
          }
        >
          <span aria-hidden className="text-lg leading-none">✓</span>
          <span className={`text-xs font-medium ${toolNameClass}`}>{m.drawAnswer}</span>
        </button>

        {/* ✦ Draw from the answer (k-0654): only for a diagram in the paper, where the
            Question studio is shown; the proposal opens over the canvas and changes
            nothing until it is accepted. */}
        <DrawFromAnswerButton
          blockId={block.id}
          className="flex h-11 items-center gap-1.5 rounded-lg border border-line-strong bg-surface-raised px-2.5 text-accent-ink transition-[background-color,border-color,color,opacity,transform,scale] duration-150 ease-out-soft hover:bg-surface-hover active:scale-[0.97] disabled:opacity-40"
        />

        <span className="h-8 w-px bg-line-strong" />

        {/* Clipboard actions are buttons as well as shortcuts: a teacher who has never
            met ⌘D should still find "Duplicate", and the labels double as the place the
            shortcut is discovered. */}
        {/* Four buttons from 2xl; below it one overflow menu holds the same four, so
            the row stays one row at 1440 (`clipboardItems`). */}
        <div className="hidden gap-1 2xl:flex">
          {clipboardItems.map((item) => (
            <ToolbarButton
              key={item.label}
              compact
              label={item.label}
              hint={item.hint ?? ''}
              danger={item.danger}
              onClick={item.onSelect}
              disabled={item.disabled}
            />
          ))}
        </div>
        <div className="2xl:hidden" data-testid="canvas-clipboard-menu">
          <Menu items={clipboardItems} label={m.clipboardMenu} align="left" overOverlay />
        </div>

        <span className="h-8 w-px bg-line-strong" />

        <label className="flex items-center gap-2 text-xs font-medium text-ink">
          <input
            type="checkbox"
            className="h-4 w-4"
            checked={snapping}
            onChange={(event) => setSnapping(event.target.checked)}
          />
          {m.snap}
        </label>
        </div>

        <span className="h-8 w-px bg-line-strong" />
        <label className="flex items-center gap-2 text-xs font-medium text-ink">
          {m.zoom}
          <select
            value={zoom}
            onChange={(event) => setZoom(Number(event.target.value))}
            className="h-9 rounded-md border border-line-strong bg-surface-raised px-2 text-xs text-ink"
          >
            {ZOOMS.map((value) => (
              <option key={value} value={value}>
                {value}×
              </option>
            ))}
          </select>
        </label>

        <div className={previewing ? 'contents invisible' : 'contents'} inert={previewing}>
        <span className="h-8 w-px bg-line-strong" />

        {/* The frame is cropped here, on the picture, for the reason everything else is
            drawn here: white space is only judgeable by looking at it. The button is a
            mode, styled like the tools it locks out. */}
        <button
          type="button"
          aria-pressed={cropping}
          title={m.cropTitle}
          onClick={toggleCrop}
          className={
            'flex h-11 items-center gap-1.5 rounded-lg border px-2.5 text-base ' +
            'transition-[background-color,border-color,color,opacity,transform,scale] duration-150 ease-out-soft active:scale-[0.97] ' +
            (cropping
              ? 'border-accent bg-accent text-on-accent'
              : 'border-line-strong bg-surface-raised text-ink hover:bg-surface-hover')
          }
        >
          <span aria-hidden className="text-lg leading-none">⛶</span>
          <span className="text-xs font-medium">{m.crop}</span>
        </button>
        {cropping && diagram.crop && (
          <ToolbarButton label={m.autoFrame} hint={m.autoFrameHint} onClick={resetCrop} />
        )}
        </div>

        <span className="flex-1" />
        {/* The hint is the toolbar's own teaching line; slate-300 because 400 sat below
            comfortable contrast on the dark bar. */}
        <span
          title={toolbarHint}
          aria-hidden={previewing || undefined}
          // The hint takes what the row has left rather than a row of its own.
          className={`line-clamp-2 min-w-0 max-w-96 basis-0 grow-[100] text-xs leading-snug text-ink-muted ${
            embedded ? '' : 'hidden'
          } ${previewing ? 'invisible' : ''}`}
        >
          {toolbarHint}
        </span>
        {!embedded && <Button onClick={onClose}>{m.done}</Button>}
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Stage. The SVG is rendered at its stored pixel size and scaled to fit, so
            what is drawn on is exactly the geometry that will be exported. */}
        <div className="relative flex min-w-0 flex-1 items-center justify-center overflow-auto p-8">
          {!embedded && !previewing && toolbarHint && (
            <p
              className={`pointer-events-none absolute right-3 top-2 text-right text-[11px] leading-snug text-ink-muted ${
                // Clear of the span options at the stage's left.
                tool === 'span' ? 'max-w-[min(36rem,calc(100%-20rem))]' : 'max-w-xl'
              }`}
            >
              {toolbarHint}
            </p>
          )}
          {previewing ? (
            <PreviewVersion
              version={shownVersion}
              answered={hasAnswerLayer(block.diagram)}
              // A graph has no versions of its own: name one only when it has an answer.
              quiet={versionProp !== undefined}
              onChange={setPreviewVersion}
            />
          ) : (
            // The span tool's options sit over the stage, not in the toolbar: two selects
            // there wrapped the row at 1440. The answer legend shares the strip.
            (tool === 'span' || drawAnswers || hasAnswerLayer(diagram)) && (
              <div className="pointer-events-none absolute left-3 top-1 z-10 flex items-center gap-3">
                {tool === 'span' && (
                  <div className="pointer-events-auto" data-testid="canvas-span-options">
                    <SpanSelects style={spanStyle} along={spanAlong} onStyle={setSpanStyle} onAlong={setSpanAlong} />
                  </div>
                )}
                {(drawAnswers || hasAnswerLayer(diagram)) && (
                  <p className="flex items-center gap-1.5 text-[11px] text-ink-muted">
                    {/* The swatch is the paper's own answer ink, not a UI token. */}
                    <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: ANSWER_INK }} />
                    {m.answerLegend}
                  </p>
                )}
              </div>
            )
          )}
          {previewing ? (
            /* Preview: the page's own picture at this zoom, and nothing else. No
               handlers, so no gesture can reach the geometry. */
            <div
              data-canvas-preview={shownVersion}
              className="relative select-none bg-white shadow-2xl"
              style={{ width: block.widthPx * zoom, height: block.heightPx * zoom }}
            >
              <div
                className="pointer-events-none absolute inset-0 [&>svg]:h-full [&>svg]:w-full"
                dangerouslySetInnerHTML={{ __html: previewSvg }}
              />
            </div>
          ) : cropping && cropStage ? (
            /* The crop workspace: the same renderer drawing the same geometry with
               extra white on every side, and the frame overlaid on it. Nothing here is
               a second projection — the workspace *is* a diagram with a bigger crop. */
            <div
              className="relative select-none bg-white shadow-2xl"
              style={{
                width: cropStage.width * zoom,
                height: cropStage.height * zoom,
                touchAction: 'none',
              }}
            >
              <div
                className="pointer-events-none absolute inset-0 [&>svg]:h-full [&>svg]:w-full"
                dangerouslySetInnerHTML={{ __html: cropStage.svg }}
              />
              <CropFrame
                rect={cropRect ?? cropStage.rest}
                dragging={cropRect !== null}
                plot={cropStage.plot}
                bounds={{ width: cropStage.width, height: cropStage.height }}
                zoom={zoom}
                onDrag={setCropRect}
                onCommit={commitCrop}
              />
            </div>
          ) : (
          <>
          {/* The stage is sized by the zoom rather than CSS-transformed, so the browser
              lays the SVG out at the larger size and text stays crisp. `toUnit` divides
              the pointer position by the same factor, so unit space never notices. */}
          <div
            ref={surfaceRef}
            className="relative select-none bg-white shadow-2xl"
            style={{
              width: block.widthPx * zoom,
              height: block.heightPx * zoom,
              // Grab-and-go: the cursor is what distinguishes "press here and it moves"
              // from empty space that will start a marquee, since there is no arming step
              // to see, and it separates reshaping one end from sliding the whole line.
              cursor:
                tool !== 'select'
                  ? 'crosshair'
                  : dragging.length > 0
                    ? cursorFor(diagram, dragging[0], dragging.length > 1, true)
                    : hovering
                      ? cursorFor(diagram, hovering, false, false)
                      : 'default',
              touchAction: 'none',
            }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={cancelDrag}
            onPointerLeave={() => {
              setHovering(null);
              setSnapCue(null);
            }}
            onDoubleClick={onDoubleClick}
          >
            <div
              className="pointer-events-none absolute inset-0 [&>svg]:h-full [&>svg]:w-full"
              dangerouslySetInnerHTML={{ __html: svg }}
            />
            <HandleOverlay
              diagram={diagram}
              projection={projection}
              width={block.widthPx}
              height={block.heightPx}
              selected={dragging.length > 0 ? dragging : selected}
              marquee={marquee}
              zoom={zoom}
              labels={labelAnchors}
              spanClear={spanClear}
              axisGuide={axisGuide}
              editing={editing}
              snapCue={snapCue}
              spanDraft={spanDraft && pointerAt ? { from: spanDraft.at, to: pointerAt } : null}
            />

            {/* In-place text editing. Anchored from `labelAnchors` — the same list that
                positions the drag rings — so the field opens exactly over the words it
                is replacing rather than at a second guess at where they are. */}
            {editingAt && editingText && (
              <TextEditor
                at={editingAt}
                value={editingText}
                language={language}
                zoom={zoom}
                onCommit={(text) => {
                  setDiagram(setHandleText(diagram, editing!, text));
                  setEditing(null);
                }}
                onCancel={() => setEditing(null)}
              />
            )}
          </div>
          </>
          )}
        </div>

        <aside className="zone-light w-80 shrink-0 overflow-y-auto border-l border-line bg-surface p-4">
          {/* Preview edits nothing: the graph's own settings stay in view, dimmed and inert. */}
          {panel && (
            <div className={`mb-4 border-b border-line pb-4 ${previewing ? 'opacity-50' : ''}`} inert={previewing}>
              {panel}
            </div>
          )}
          {!previewing && (
            <>
              <AnswerToggle diagram={diagram} selected={selected} onChange={setDiagram} />
              <SelectionInspector
                diagram={diagram}
                aspect={aspect}
                selected={selected}
                newId={newId}
                onChange={setDiagram}
                onDelete={doDelete}
                onSelect={(handles) => setSelected(handles)}
                onEdit={(handle) => {
                  setSelected([handle]);
                  setEditing(handle);
                }}
              />
            </>
          )}
        </aside>
      </div>
    </div>
  );
  // A graph's own language reaches every field under the canvas; the editor's reads the store.
  return languageProp ? (
    <FieldScopeContext.Provider value={{ language: languageProp, readOnly: false }}>{surface}</FieldScopeContext.Provider>
  ) : (
    surface
  );
}

/**
 * Which version Preview shows, top left of the stage. With an answer layer the two
 * versions differ, so it is a switch, and it changes this preview only, never the page.
 */
function PreviewVersion({
  version,
  answered,
  quiet,
  onChange,
}: {
  version: VersionMode;
  answered: boolean;
  /** Say nothing unless there is an answer layer to choose about. */
  quiet: boolean;
  onChange: (version: VersionMode) => void;
}) {
  const m = useMessages(DIAGRAM_CANVAS_MESSAGES);
  const t = useMessages(TOOLBAR_MESSAGES);
  if (!answered && quiet) return null;
  return (
    <div className="absolute left-3 top-1 flex items-center gap-1 text-[11px] text-ink-muted">
      {answered ? (
        <Segmented
          label={t.version}
          value={version}
          onChange={onChange}
          options={[
            { value: 'student', label: t.student, title: m.previewStudentTitle },
            { value: 'teacher', label: t.teacher, title: m.previewTeacherTitle },
          ]}
        />
      ) : (
        <span className="py-1">{version === 'teacher' ? m.previewTeacher : m.previewStudent}</span>
      )}
    </div>
  );
}

/**
 * "Answer (teacher only)" for the selection: on for all of it, off for all of it. Mixed
 * shows unticked and switches every selected element on. Nothing answerable, nothing shown.
 */
function AnswerToggle({
  diagram,
  selected,
  onChange,
}: {
  diagram: Diagram;
  selected: DiagramHandle[];
  onChange: (diagram: Diagram) => void;
}) {
  const m = useMessages(DIAGRAM_CANVAS_MESSAGES);
  const { ids, on } = answerState(diagram, selected.map(handleId));
  if (ids.length === 0) return null;
  const all = on === ids.length;
  return (
    <label
      title={m.answerToggleHint}
      className="mb-3 flex items-center gap-2 rounded-md border border-line bg-surface-sunken px-2 py-1.5 text-xs font-medium text-ink"
    >
      <input
        type="checkbox"
        className="h-4 w-4"
        checked={all}
        ref={(input) => {
          if (input) input.indeterminate = on > 0 && !all;
        }}
        onChange={() => onChange(setAnswer(diagram, ids, !all))}
      />
      <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: ANSWER_INK }} />
      {m.answerToggle}
    </label>
  );
}

/**
 * Editing diagram text in place, where it is drawn. A plain `<input>` (short symbols;
 * SVG can't host a contenteditable) going through `parseRuns`, so storage markers
 * (`^{1}`) round-trip. Positioned from the same anchor that draws the text, so the
 * field opens exactly over the words it replaces.
 */
function TextEditor({
  at,
  value,
  language,
  zoom,
  onCommit,
  onCancel,
}: {
  at: { x: number; y: number };
  value: BiText;
  language: LanguageMode;
  zoom: number;
  onCommit: (text: BiText) => void;
  onCancel: () => void;
}) {
  const m = useMessages(DIAGRAM_CANVAS_MESSAGES);
  // Which side is being edited: the one the canvas is currently showing. Editing the
  // English of a diagram displayed in Chinese would retype text that is not on screen.
  const side: 'en' | 'zh' = language === 'zh' ? 'zh' : 'en';
  // The words on screen: a one-language paper draws the other side when this one is
  // empty, so the field opens on what the teacher sees, not on a blank (k-0873).
  const [seed] = useState(() => serializeRuns(language === 'bilingual' ? value[side] : shownSide(value, side)));
  const [draft, setDraft] = useState(seed);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Select the whole value on open: this gesture is almost always "replace this", and
    // an empty-but-placed label would otherwise need a manual select-all before typing.
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  // Untouched: nothing changes (the seed may be the other side's words). Emptied: the
  // label goes, both sides, or the other would draw in its place (k-0873).
  const commit = () => onCommit(draft === seed ? value : editShownSide(value, side, parseRuns(draft), language));

  /**
   * Wrap the selected characters in a storage marker — `_{1}` or `^{2}`.
   *
   * "S₁", "P₁+t", "Q₂" are the naming convention of the whole subject, so this is not a
   * decoration but the commonest edit a curve label needs. The field holds the *storage*
   * form (`serializeRuns`), so raising a character is literally wrapping it: the markers
   * round-trip through `parseRuns` on commit and reach the SVG as a real `baseline-shift`
   * tspan, and thence the exported PNG.
   *
   * With nothing selected it takes the character before the caret, which is what the
   * gesture means when you have just typed "S1" and want the 1 down.
   */
  const wrap = (marker: '_' | '^') => {
    const input = inputRef.current;
    if (!input) return;
    let start = input.selectionStart ?? draft.length;
    const end = input.selectionEnd ?? start;
    if (start === end) start = Math.max(0, end - 1);
    if (start === end) return; // Nothing typed yet — nothing to raise or lower.

    const inner = draft.slice(start, end);
    const next = `${draft.slice(0, start)}${marker}{${inner}}${draft.slice(end)}`;
    setDraft(next);
    // Keep the caret after what was just wrapped, so typing continues where it left off.
    const caret = start + inner.length + 3;
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(caret, caret);
    });
  };

  return (
    <div
      style={{
        position: 'absolute',
        left: at.x * zoom,
        top: at.y * zoom,
        transform: 'translate(-50%, -50%)',
      }}
      className="z-10 flex items-center gap-1"
    >
    <input
      ref={inputRef}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        // Scoped here rather than in the canvas's window handler: while this field has
        // focus it owns the keyboard, and Escape must abandon the edit rather than reach
        // past it to clear the selection or close the whole canvas.
        event.stopPropagation();
        if (isImeKeydown(event.nativeEvent)) return;
        if (event.key === 'Enter') {
          event.preventDefault();
          commit();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          onCancel();
        }
      }}
      // Centred on the anchor and sized in the SVG's own coordinates, then scaled by the
      // stage's zoom like everything else drawn on it, so the field stays the same size
      // relative to the text it is replacing at every zoom level.
      style={{
        width: `${Math.max(90, draft.length * 9 + 40)}px`,
        font: `${13 * zoom}px/1.2 inherit`,
        textAlign: 'center',
      }}
      className="rounded border-2 border-[#2563eb] bg-white px-1.5 py-0.5 text-slate-900 shadow-lg outline-none"
      aria-label={m.editText}
    />
      {/* Subscript and superscript, beside the field rather than in a menu: "S₁" is the
          commonest thing a curve label needs, and the storage marker `_{1}` is not
          something anyone should have to know to get it.

          `onMouseDown` + `preventDefault` rather than `onClick`: a click would blur the
          input first, and the blur handler commits and closes the editor — so the button
          would never run. Preventing the default keeps focus, and therefore the
          selection, on the field being formatted. */}
      {([
        ['_', m.subscript, <>X<sub>2</sub></>],
        ['^', m.superscript, <>X<sup>2</sup></>],
      ] as const).map(([marker, label, glyph]) => (
        <button
          key={marker}
          type="button"
          title={`${label}: ${marker === '_' ? 'S₁' : 'm²'}`}
          aria-label={label}
          onMouseDown={(event) => {
            event.preventDefault();
            wrap(marker);
          }}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-slate-300 bg-white text-[11px] font-medium text-slate-700 shadow transition-[background-color,scale] duration-150 ease-out-soft hover:bg-slate-100 active:scale-[0.92]"
        >
          <span aria-hidden>{glyph}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * The handles drawn over the diagram.
 *
 * A separate, `pointer-events-none` SVG layered on the real one, so the diagram below
 * stays byte-identical to what gets exported — handles are editing chrome and must
 * never reach the geometry, the same rule `EditTarget` follows in the preview IR.
 */
/**
 * Selection eases in on the overlay by colour and opacity only. Never geometry: `x`,
 * `cx`, `points` are CSS properties in Chrome, and anything the pointer is dragging has
 * to sit exactly under it every frame. The overlay is never exported.
 */
const HANDLE_EASE = 'transition-[fill,fill-opacity] duration-150 ease-out-soft';
const HIGHLIGHT_IN = 'animate-fade-in';

function HandleOverlay({
  diagram,
  projection,
  width,
  height,
  selected,
  marquee,
  zoom,
  labels,
  spanClear,
  axisGuide,
  editing,
  snapCue,
  spanDraft,
}: {
  diagram: Diagram;
  projection: ReturnType<typeof diagramPlot>;
  width: number;
  height: number;
  selected: DiagramHandle[];
  marquee: DiagramRect | null;
  zoom: number;
  labels: LabelAnchor[];
  spanClear: SpanClearance;
  axisGuide: { from: DiagramPoint; to: DiagramPoint } | null;
  /** Text with an open editor over it: its ring is hidden so it does not show through. */
  editing: DiagramHandle | null;
  /** Where a drop would attach. */
  snapCue: DiagramPoint | null;
  /** The span being placed: first end to the pointer. */
  spanDraft: { from: DiagramPoint; to: DiagramPoint } | null;
}) {
  // Handles are drawn in the SVG's own coordinate system, which the stage then scales
  // by `zoom`. Dividing the sizes back out keeps a handle the same size on screen at
  // every zoom — otherwise 3× would paint dots big enough to hide the curve they mark.
  const r = 5 / zoom;
  const stroke = 1.75 / zoom;

  const isOn = (handle: DiagramHandle) =>
    selected.some((h) => sameHandle(h, handle) || handleId(h) === handleId(handle));

  const dot = (key: string, at: DiagramPoint, handle: DiagramHandle, shape: 'square' | 'round') => {
    const on = isOn(handle);
    const cx = projection.px(at.x);
    const cy = projection.py(at.y);
    const fill = on ? '#0ea5e9' : '#fff';
    return shape === 'square' ? (
      <rect
        key={key}
        className={HANDLE_EASE}
        x={cx - r}
        y={cy - r}
        width={r * 2}
        height={r * 2}
        fill={fill}
        stroke="#0284c7"
        strokeWidth={stroke}
      />
    ) : (
      <circle
        key={key}
        className={HANDLE_EASE}
        cx={cx}
        cy={cy}
        r={r}
        fill={fill}
        stroke="#0284c7"
        strokeWidth={stroke}
      />
    );
  };

  const box = marquee ? normalizeRect(marquee) : null;

  return (
    <svg
      className="pointer-events-none absolute inset-0 h-full w-full"
      viewBox={`0 0 ${width} ${height}`}
    >
      {/* Selected curves get a highlight along their whole length: with a multi-selection
          the endpoint dots alone do not read as "these three lines", especially when two
          of them share an endpoint. */}
      {diagram.curves
        .filter((curve) => isOn({ kind: 'curve', curveId: curve.id }))
        .map((curve) => (
          <polyline
            key={`hl-${curve.id}`}
            className={HIGHLIGHT_IN}
            points={curve.points.map((p) => `${projection.px(p.x)},${projection.py(p.y)}`).join(' ')}
            fill="none"
            stroke="#0ea5e9"
            strokeOpacity={0.35}
            strokeWidth={7 / zoom}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      {diagram.arrows
        .filter((arrow) => isOn({ kind: 'arrow', arrowId: arrow.id }))
        .map((arrow) => (
          <line
            key={`hl-${arrow.id}`}
            className={HIGHLIGHT_IN}
            x1={projection.px(arrow.from.x)}
            y1={projection.py(arrow.from.y)}
            x2={projection.px(arrow.to.x)}
            y2={projection.py(arrow.to.y)}
            stroke="#0ea5e9"
            strokeOpacity={0.35}
            strokeWidth={7 / zoom}
            strokeLinecap="round"
          />
        ))}

      {/* A selected area is outlined; a free one also shows its corners. */}
      {(diagram.areas ?? [])
        .filter((area) => isOn({ kind: 'area', areaId: area.id }))
        .map((area) => {
          const polygon = areaPolygon(diagram, area, plotAspectOf(projection));
          if (!polygon) return null;
          return (
            <polygon
              key={`hl-${area.id}`}
              className={HIGHLIGHT_IN}
              points={polygon.map((p) => `${projection.px(p.x)},${projection.py(p.y)}`).join(' ')}
              fill="#0ea5e9"
              fillOpacity={0.12}
              stroke="#0284c7"
              strokeWidth={stroke}
              strokeDasharray={`${4 / zoom},${3 / zoom}`}
            />
          );
        })}
      {(diagram.areas ?? [])
        .filter((area) => !isAnchoredArea(area))
        .flatMap((area) =>
          (area.vertices ?? []).map((point, index) =>
            dot(`${area.id}-${index}`, point, { kind: 'areaVertex', areaId: area.id, index }, 'square'),
          ),
        )}

      {(diagram.spans ?? [])
        .filter((span) => isOn({ kind: 'span', spanId: span.id }))
        .map((span) => {
          const layout = spanLayout(diagram, span, projection, 1, spanClear);
          const shaft = layout?.lines[0];
          if (!shaft) return null;
          return (
            <line
              key={`hl-${span.id}`}
              className={HIGHLIGHT_IN}
              x1={shaft[0].x}
              y1={shaft[0].y}
              x2={shaft[1].x}
              y2={shaft[1].y}
              stroke="#0ea5e9"
              strokeOpacity={0.35}
              strokeWidth={7 / zoom}
              strokeLinecap="round"
            />
          );
        })}

      {diagram.curves.flatMap((curve) =>
        curve.points.map((point, index) =>
          dot(`${curve.id}-${index}`, point, { kind: 'vertex', curveId: curve.id, index }, 'square'),
        ),
      )}
      {(diagram.spans ?? []).flatMap((span) => {
        const geometry = spanGeometry(diagram, span, spanClear, plotAspectOf(projection));
        if (!geometry) return [];
        return [
          dot(`${span.id}-from`, geometry.ends[0], { kind: 'spanFrom', spanId: span.id }, 'round'),
          dot(`${span.id}-to`, geometry.ends[1], { kind: 'spanTo', spanId: span.id }, 'round'),
        ];
      })}
      {diagram.points.map((mark) =>
        dot(mark.id, mark.at, { kind: 'point', pointId: mark.id }, 'round'),
      )}
      {diagram.arrows.flatMap((arrow) => [
        dot(`${arrow.id}-from`, arrow.from, { kind: 'arrowFrom', arrowId: arrow.id }, 'round'),
        dot(`${arrow.id}-to`, arrow.to, { kind: 'arrowTo', arrowId: arrow.id }, 'round'),
      ])}
      {diagram.labels.map((label) =>
        dot(label.id, label.at, { kind: 'label', labelId: label.id }, 'round'),
      )}

      {/* Anchored text gets a hollow ring rather than a filled handle: it marks a piece
          of writing that can be nudged, not a coordinate that defines the geometry, and
          the two should not be mistaken for each other at a glance. Drawn last so a
          label's marker sits above the curve it names. */}
      {labels.map((label) => {
        const on = isOn(label.handle);
        // The ring would sit under the open field and read as a stray mark on it.
        if (editing && sameHandle(editing, label.handle)) return null;
        return (
          <circle
            key={`text-${label.handle.kind}-${handleId(label.handle)}-${
              label.handle.kind === 'pointTick' ? label.handle.axis : ''
            }`}
            className={HANDLE_EASE}
            cx={projection.px(label.at.x)}
            cy={projection.py(label.at.y)}
            r={(on ? 8 : 6) / zoom}
            fill={on ? '#0ea5e9' : '#fff'}
            fillOpacity={on ? 0.25 : 0.55}
            stroke="#0284c7"
            strokeWidth={stroke}
            strokeDasharray={on ? undefined : `${2.5 / zoom},${2 / zoom}`}
          />
        );
      })}

      {/* The axis-assist guide: a thin rule through the straightened line, extended to
          the edges of the plot. Extended rather than drawn end-to-end because the line
          itself is already visible underneath — what the guide has to communicate is
          *alignment*, and a rule that runs past both ends reads as "level with the axis"
          in a way a segment sitting exactly on the line cannot. */}
      {axisGuide && (
        <line
          x1={
            axisGuide.from.y === axisGuide.to.y ? projection.plot.left : projection.px(axisGuide.to.x)
          }
          y1={
            axisGuide.from.y === axisGuide.to.y ? projection.py(axisGuide.to.y) : projection.plot.top
          }
          x2={
            axisGuide.from.y === axisGuide.to.y ? projection.plot.right : projection.px(axisGuide.to.x)
          }
          y2={
            axisGuide.from.y === axisGuide.to.y ? projection.py(axisGuide.to.y) : projection.plot.bottom
          }
          stroke="#f97316"
          strokeWidth={1.25 / zoom}
          strokeDasharray={`${5 / zoom},${3 / zoom}`}
        />
      )}

      {spanDraft && (
        <line
          x1={projection.px(spanDraft.from.x)}
          y1={projection.py(spanDraft.from.y)}
          x2={projection.px(spanDraft.to.x)}
          y2={projection.py(spanDraft.to.y)}
          stroke="#0284c7"
          strokeWidth={1.25 / zoom}
          strokeDasharray={`${5 / zoom},${3 / zoom}`}
        />
      )}
      {snapCue && (
        <circle
          cx={projection.px(snapCue.x)}
          cy={projection.py(snapCue.y)}
          r={10 / zoom}
          fill="none"
          stroke="#f97316"
          strokeWidth={2 / zoom}
        />
      )}

      {box && (
        <rect
          x={projection.px(box.x0)}
          y={projection.py(box.y1)}
          width={projection.px(box.x1) - projection.px(box.x0)}
          height={projection.py(box.y0) - projection.py(box.y1)}
          fill="#0ea5e9"
          fillOpacity={0.12}
          stroke="#0284c7"
          strokeWidth={stroke}
          strokeDasharray={`${4 / zoom},${3 / zoom}`}
        />
      )}
    </svg>
  );
}

/** Which edges of the crop frame one grip moves. */
interface CropEdges {
  left?: boolean;
  top?: boolean;
  right?: boolean;
  bottom?: boolean;
}

/**
 * The crop frame: a border, a shade over what the crop discards, and eight grips.
 *
 * Gesture rules are the canvas's own: the in-flight rect lives in the parent's state
 * (`onDrag`), the model is written once on release (`onCommit`), and the release
 * recomputes its rect from the gesture rather than reading the state — `onPointerUp`
 * runs in the same tick as the final move, and reading state there would commit a frame
 * one event stale (the `marqueeEnd` trap).
 *
 * Each grip clamps against the **plot**, not just the workspace: the frame chooses the
 * white around the picture, and a frame dragged across the axes would not be a crop but
 * a deletion — of geometry this surface has no way to show is gone. A release that
 * never travelled commits nothing, so a stray click on a grip costs no undo entry.
 */
function CropFrame({
  rect,
  dragging,
  plot,
  bounds,
  zoom,
  onDrag,
  onCommit,
}: {
  rect: CropRect;
  /** A grip is being dragged: Esc and undo are the drag's. */
  dragging: boolean;
  plot: CropRect;
  bounds: { width: number; height: number };
  zoom: number;
  onDrag: (rect: CropRect | null) => void;
  onCommit: (rect: CropRect) => void;
}) {
  const gesture = useRef<{ x: number; y: number; base: CropRect; edges: CropEdges; moved: boolean } | null>(null);

  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

  const applyDelta = (event: React.PointerEvent): CropRect => {
    const g = gesture.current!;
    const dx = (event.clientX - g.x) / zoom;
    const dy = (event.clientY - g.y) / zoom;
    const next = { ...g.base };
    if (g.edges.left) next.left = clamp(g.base.left + dx, 0, plot.left);
    if (g.edges.right) next.right = clamp(g.base.right + dx, plot.right, bounds.width);
    if (g.edges.top) next.top = clamp(g.base.top + dy, 0, plot.top);
    if (g.edges.bottom) next.bottom = clamp(g.base.bottom + dy, plot.bottom, bounds.height);
    if (Math.abs(dx) + Math.abs(dy) > 2) g.moved = true;
    return next;
  };

  const startDrag = (edges: CropEdges) => (event: React.PointerEvent) => {
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    gesture.current = { x: event.clientX, y: event.clientY, base: rect, edges, moved: false };
  };
  const moveDrag = (event: React.PointerEvent) => {
    if (!gesture.current) return;
    onDrag(applyDelta(event));
  };
  const endDrag = (event: React.PointerEvent) => {
    const g = gesture.current;
    if (!g) return;
    const final = applyDelta(event);
    gesture.current = null;
    const changed = (['left', 'top', 'right', 'bottom'] as const).some((side) => final[side] !== g.base[side]);
    if (g.moved && changed) onCommit(final);
    else onDrag(null);
  };
  const cancelDrag = useCallback(() => {
    gesture.current = null;
    onDrag(null);
  }, [onDrag]);
  useCanvasDragKeys(dragging, cancelDrag);

  /** One grip: a strip along an edge or a square on a corner, in workspace px × zoom. */
  const grip = (
    key: string,
    edges: CropEdges,
    style: React.CSSProperties,
    cursor: string,
  ) => (
    <div
      key={key}
      role="presentation"
      className="absolute"
      style={{ ...style, cursor, touchAction: 'none' }}
      onPointerDown={startDrag(edges)}
      onPointerMove={moveDrag}
      onPointerUp={endDrag}
      onPointerCancel={cancelDrag}
    />
  );

  const z = (value: number) => value * zoom;
  const width = rect.right - rect.left;
  const height = rect.bottom - rect.top;
  // Grips: 14px strips centred on the border, corners drawn after so they win the tie.
  const GRIP = 14;
  const CORNER = 18;

  const shade = 'absolute bg-slate-900/25';
  const cornerClass =
    'absolute rounded-sm border-2 border-[#2563eb] bg-white shadow';

  return (
    <div className="absolute inset-0">
      {/* What the crop discards, dimmed so the kept picture reads as the picture. */}
      <div className={shade} style={{ left: 0, top: 0, width: '100%', height: z(rect.top) }} />
      <div className={shade} style={{ left: 0, top: z(rect.bottom), width: '100%', bottom: 0 }} />
      <div className={shade} style={{ left: 0, top: z(rect.top), width: z(rect.left), height: z(height) }} />
      <div className={shade} style={{ left: z(rect.right), right: 0, top: z(rect.top), height: z(height) }} />

      {/* The frame itself. */}
      <div
        className="pointer-events-none absolute border-2 border-[#2563eb]"
        style={{ left: z(rect.left), top: z(rect.top), width: z(width), height: z(height) }}
      />
      {/* The committed size, which is what the page will be handed. */}
      <div
        className="pointer-events-none absolute left-1/2 -translate-x-1/2 rounded bg-slate-900/80 px-2 py-0.5 text-[11px] font-medium text-white"
        style={{ top: z(rect.bottom) + 6 }}
      >
        {Math.round(width)} × {Math.round(height)} px
      </div>

      {/* Edge strips… */}
      {grip('w', { left: true }, { left: z(rect.left) - GRIP / 2, top: z(rect.top), width: GRIP, height: z(height) }, 'ew-resize')}
      {grip('e', { right: true }, { left: z(rect.right) - GRIP / 2, top: z(rect.top), width: GRIP, height: z(height) }, 'ew-resize')}
      {grip('n', { top: true }, { left: z(rect.left), top: z(rect.top) - GRIP / 2, width: z(width), height: GRIP }, 'ns-resize')}
      {grip('s', { bottom: true }, { left: z(rect.left), top: z(rect.bottom) - GRIP / 2, width: z(width), height: GRIP }, 'ns-resize')}

      {/* …and corners, drawn last so they win where the strips overlap. */}
      {grip('nw', { left: true, top: true }, { left: z(rect.left) - CORNER / 2, top: z(rect.top) - CORNER / 2, width: CORNER, height: CORNER }, 'nwse-resize')}
      {grip('se', { right: true, bottom: true }, { left: z(rect.right) - CORNER / 2, top: z(rect.bottom) - CORNER / 2, width: CORNER, height: CORNER }, 'nwse-resize')}
      {grip('ne', { right: true, top: true }, { left: z(rect.right) - CORNER / 2, top: z(rect.top) - CORNER / 2, width: CORNER, height: CORNER }, 'nesw-resize')}
      {grip('sw', { left: true, bottom: true }, { left: z(rect.left) - CORNER / 2, top: z(rect.bottom) - CORNER / 2, width: CORNER, height: CORNER }, 'nesw-resize')}

      {/* Visible corner markers under the grips (the grips are transparent hit areas). */}
      {(
        [
          [rect.left, rect.top],
          [rect.right, rect.top],
          [rect.left, rect.bottom],
          [rect.right, rect.bottom],
        ] as const
      ).map(([x, y], index) => (
        <div
          key={index}
          className={`pointer-events-none ${cornerClass}`}
          style={{ left: z(x) - 5, top: z(y) - 5, width: 10, height: 10 }}
        />
      ))}
    </div>
  );
}

/** A labelled toolbar button, sized for the larger canvas chrome. */
/** The span tool's two selects: the end style and whether it sits on an axis. */
function SpanSelects({
  style,
  along,
  onStyle,
  onAlong,
}: {
  style: DiagramSpanStyle;
  along: SpanAlong;
  onStyle: (style: DiagramSpanStyle) => void;
  onAlong: (along: SpanAlong) => void;
}) {
  const m = useMessages(DIAGRAM_CANVAS_MESSAGES);
  const choices = spanOptions(useMessages(DIAGRAM_RELATION_MESSAGES));
  const selectClass = 'h-7 rounded-md border border-line-strong bg-surface-raised px-1.5 text-xs text-ink';
  return (
    <div className="flex items-center gap-1.5">
      <select
        aria-label={m.spanStyle}
        value={style}
        onChange={(event) => onStyle(event.target.value as DiagramSpanStyle)}
        className={selectClass}
      >
        {choices.styles.map((entry) => (
          <option key={entry.value} value={entry.value}>
            {entry.label}
          </option>
        ))}
      </select>
      <select
        aria-label={m.spanPosition}
        value={along}
        onChange={(event) => onAlong(event.target.value as SpanAlong)}
        className={selectClass}
      >
        {choices.along.map((entry) => (
          <option key={entry.value} value={entry.value}>
            {entry.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function ToolbarButton({
  label,
  hint,
  onClick,
  disabled,
  danger,
  compact = false,
}: {
  label: string;
  hint: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  /** The shortcut only in the tooltip. */
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={`${label} (${hint})`}
      className={
        'flex h-11 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium ' +
        'transition-[background-color,border-color,color,opacity,transform,scale] duration-150 ease-out-soft active:scale-[0.97] ' +
        'disabled:pointer-events-none disabled:opacity-35 ' +
        // Danger styling only while the button can actually act: a permanently red
        // Delete reads as a warning about nothing when no selection exists.
        (danger && !disabled
          ? 'border-danger/60 bg-danger-soft text-danger-ink hover:border-danger'
          : 'border-line-strong bg-surface-raised text-ink hover:bg-surface-hover')
      }
    >
      {label}
      <span aria-hidden className={`text-[10px] text-ink-subtle ${compact ? 'hidden' : ''}`}>
        {hint}
      </span>
    </button>
  );
}

/**
 * Properties of the current selection.
 *
 * Only the fields that cannot be expressed by dragging live here — a label's text, a
 * curve's stroke, which axes a point drops to. Anything positional is deliberately
 * absent: it is set by moving the thing, and offering a second way to type it would
 * invite the two to disagree.
 */
function SelectionInspector({
  diagram,
  aspect,
  selected,
  newId,
  onChange,
  onDelete,
  onSelect,
  onEdit,
}: {
  diagram: Diagram;
  /** The plot's height ÷ width (`plotAspectOf`), so a frozen area keeps its drawn shape. */
  aspect: number;
  selected: DiagramHandle[];
  newId: () => string;
  onChange: (diagram: Diagram) => void;
  onDelete: () => void;
  onSelect: (handles: DiagramHandle[]) => void;
  /** Open the in-place editor on a handle — how "Add a title" gets a caret immediately. */
  onEdit: (handle: DiagramHandle) => void;
}) {
  const m = useMessages(DIAGRAM_CANVAS_MESSAGES);
  // Nothing selected is the state the panel is in most often, so it earns real content
  // rather than a sentence: an index of what is on the diagram, where each row selects
  // its element. Clicking a name is how you reach a curve whose line is under another.
  if (selected.length === 0) {
    return <ElementIndex diagram={diagram} onSelect={onSelect} onChange={onChange} onEdit={onEdit} newId={newId} />;
  }

  // A multi-selection has no single set of properties to show — a curve's stroke and a
  // label's text have nothing in common — so it offers the operations that *do* apply
  // to a group and lists what is in it.
  if (selected.length > 1) {
    return (
      <div>
        <header className="mb-3 flex items-center gap-2">
          <Eyebrow>{m.selectedCount(selected.length)}</Eyebrow>
          <span className="flex-1" />
          <IconButton label={m.deleteSelection} variant="danger" onClick={onDelete}>
            <span aria-hidden>✕</span>
          </IconButton>
        </header>
        <ul className="mb-3 space-y-1">
          {selected.map((handle) => (
            <li
              key={`${handle.kind}-${handleId(handle)}`}
              className="truncate rounded bg-surface-sunken px-2 py-1 text-xs text-ink"
            >
              {describeHandle(diagram, handle)}
            </li>
          ))}
        </ul>
        <p className="text-[11px] leading-relaxed text-ink-muted">{m.groupNote}</p>
      </div>
    );
  }

  const handle = selected[0];
  const id = handleId(handle);

  // The axes belong to the diagram rather than to the element list, so they get their
  // own panel. The title has none here: it is edited in the sidebar and is inert on the
  // canvas, so no selection can ever name it.
  if (handle.kind === 'axisTitle' || handle.kind === 'axisTick') {
    return <AxisInspector diagram={diagram} handle={handle} onChange={onChange} onDelete={onDelete} />;
  }

  const area = (diagram.areas ?? []).find((a) => a.id === id);
  if (area) {
    return <AreaInspector diagram={diagram} aspect={aspect} area={area} onChange={onChange} onDelete={onDelete} />;
  }

  const span = (diagram.spans ?? []).find((s) => s.id === id);
  if (span) return <SpanInspector diagram={diagram} span={span} onChange={onChange} onDelete={onDelete} />;

  const curve = diagram.curves.find((c) => c.id === id);
  const mark = diagram.points.find((p) => p.id === id);
  const label = diagram.labels.find((l) => l.id === id);
  const arrow = diagram.arrows.find((a) => a.id === id);

  const header = (title: string) => (
    <header className="mb-2 flex items-center gap-1">
      <Eyebrow>{title}</Eyebrow>
      <span className="flex-1" />
      <IconButton label={m.delete} variant="danger" onClick={onDelete}>
        <span aria-hidden>✕</span>
      </IconButton>
    </header>
  );

  if (curve) {
    return (
      <div>
        {header(plain(curve.label?.en) || m.kindCurve)}
        <div className="space-y-2">
          <BiTextField
            translate={{ kind: 'diagramLabel', fallsBack: true }}
            label={m.label}
            value={curve.label ?? emptyBiText()}
            rows={1}
            onChange={(next) =>
              onChange({
                ...diagram,
                curves: diagram.curves.map((c) => (c.id === id ? { ...c, label: next } : c)),
              })
            }
          />
          <SelectField
            label={m.shape}
            value={curve.shape}
            options={[
              { value: 'straight', label: m.straight },
              { value: 'curved', label: m.curved },
            ]}
            onChange={(shape) =>
              onChange({
                ...diagram,
                curves: diagram.curves.map((c) =>
                  c.id === id ? { ...c, shape: shape as typeof curve.shape } : c,
                ),
              })
            }
          />
          <SelectField
            label={m.line}
            value={curve.stroke ?? 'solid'}
            options={[
              { value: 'solid', label: m.solid },
              { value: 'dashed', label: m.dashed },
            ]}
            onChange={(stroke) =>
              onChange({
                ...diagram,
                curves: diagram.curves.map((c) =>
                  c.id === id ? { ...c, stroke: stroke as typeof curve.stroke } : c,
                ),
              })
            }
          />
          <SelectField
            label={m.labelAt}
            value={curve.labelAt ?? 'end'}
            options={[
              { value: 'end', label: m.end },
              { value: 'start', label: m.start },
            ]}
            onChange={(labelAt) =>
              onChange({
                ...diagram,
                curves: diagram.curves.map((c) =>
                  c.id === id ? { ...c, labelAt: labelAt as typeof curve.labelAt } : c,
                ),
              })
            }
          />
          <ResetLabelPosition
            moved={Boolean(curve.labelOffset)}
            onReset={() =>
              onChange({
                ...diagram,
                curves: diagram.curves.map((c) =>
                  c.id === id ? omit(c, 'labelOffset') : c,
                ),
              })
            }
          />
          <p className="text-[11px] text-ink-muted">{m.curveNote}</p>
          <ShiftCurveControls
            diagram={diagram}
            curveId={id}
            onChange={onChange}
            onSelect={onSelect}
            newId={newId}
          />
          <CurveRelationControls
            diagram={diagram}
            curve={curve}
            onChange={onChange}
            onSelect={onSelect}
            newId={newId}
          />
        </div>
      </div>
    );
  }

  if (mark) {
    const patch = (next: Partial<typeof mark>) =>
      onChange({
        ...diagram,
        points: diagram.points.map((p) => (p.id === id ? { ...p, ...next } : p)),
      });
    // A first name lands right of the dot, or wherever clears the curves through it.
    const setLabel = (label: BiText) =>
      onChange({
        ...diagram,
        points: diagram.points.map((p) => (p.id === id ? withPointLabel(diagram, p, label) : p)),
      });
    const toggleDrop = (axis: 'x' | 'y') => {
      const current = mark.dropTo ?? [];
      patch({ dropTo: current.includes(axis) ? current.filter((a) => a !== axis) : [...current, axis] });
    };
    return (
      <div>
        {header(shownPointTitle(mark))}
        <div className="space-y-2">
          <BiTextField
            translate={{ kind: 'diagramLabel', fallsBack: true }}
            label={m.label}
            value={mark.label ?? emptyBiText()}
            rows={1}
            onChange={(next) => setLabel(next)}
          />
          {/* Equilibria ship unnamed; one click names this one E₀, E₁, … */}
          {!plain(mark.label?.en).trim() && !plain(mark.label?.zh).trim() && (
            <Button size="sm" variant="subtle" onClick={() => setLabel(nextEquilibriumName(diagram, mark))}>
              {/* Its subscript as a subscript digit: "Label E₀", as it will print. */}
              {m.labelAs(`E${plain(nextEquilibriumName(diagram, mark).en).slice(1).replace(/\d/g, (d) => '₀₁₂₃₄₅₆₇₈₉'[Number(d)])}`)}
            </Button>
          )}
          <PointRelationControls diagram={diagram} mark={mark} onChange={onChange} />
          <div className="flex flex-wrap gap-1">
            <CheckField label={m.dot} checked={mark.dot !== false} onChange={(dot) => patch({ dot })} />
            <CheckField
              label={m.dropX}
              checked={(mark.dropTo ?? []).includes('x')}
              onChange={() => toggleDrop('x')}
            />
            <CheckField
              label={m.dropY}
              checked={(mark.dropTo ?? []).includes('y')}
              onChange={() => toggleDrop('y')}
            />
          </div>
          {/* Picking a side is also how a hand-placed label is put back on the rails:
              the eight slots are the tidy defaults, so choosing one clears the free
              offset a drag wrote rather than fighting with it. */}
          <SelectField
            label={m.labelSide}
            value={mark.labelSide ?? 'right'}
            options={[
              { value: 'upRight', label: m.upRight },
              { value: 'up', label: m.up },
              { value: 'upLeft', label: m.upLeft },
              { value: 'left', label: m.left },
              { value: 'downLeft', label: m.downLeft },
              { value: 'down', label: m.down },
              { value: 'downRight', label: m.downRight },
              { value: 'right', label: m.right },
            ]}
            onChange={(labelSide) =>
              onChange({
                ...diagram,
                points: diagram.points.map((p) =>
                  p.id === id
                    ? {
                        ...omit(p, 'labelOffset'),
                        labelSide: labelSide as typeof mark.labelSide,
                      }
                    : p,
                ),
              })
            }
          />
          <ResetLabelPosition
            moved={Boolean(mark.labelOffset)}
            onReset={() =>
              onChange({
                ...diagram,
                points: diagram.points.map((p) =>
                  p.id === id ? omit(p, 'labelOffset') : p,
                ),
              })
            }
          />
          <BiTextField
            translate={{ kind: 'tickLabel', fallsBack: true }}
            label={m.xTick}
            value={mark.xTickLabel ?? emptyBiText()}
            rows={1}
            onChange={(xTickLabel) => patch({ xTickLabel })}
          />
          <BiTextField
            translate={{ kind: 'tickLabel', fallsBack: true }}
            label={m.yTick}
            value={mark.yTickLabel ?? emptyBiText()}
            rows={1}
            onChange={(yTickLabel) => patch({ yTickLabel })}
          />
        </div>
      </div>
    );
  }

  if (label) {
    const patchLabel = (next: Partial<typeof label>) =>
      onChange({
        ...diagram,
        labels: diagram.labels.map((l) => (l.id === id ? { ...l, ...next } : l)),
      });
    return (
      <div>
        {header(plain(label.text.en) || m.kindLabel)}
        <div className="space-y-2">
          <BiTextField
            translate={{ kind: 'diagramLabel', fallsBack: true }}
            label={m.text}
            value={label.text}
            rows={1}
            onChange={(text) => patchLabel({ text })}
          />
          {/* Which side of its own point the text grows from — not where the point is,
              which is set by dragging. It matters for the area letters of a tariff
              diagram, where "a" must sit inside a wedge rather than centred across it. */}
          <SelectField
            label={m.align}
            value={label.align ?? 'center'}
            options={[
              { value: 'center', label: m.centre },
              { value: 'left', label: m.alignLeft },
              { value: 'right', label: m.alignRight },
            ]}
            onChange={(align) => patchLabel({ align: align as typeof label.align })}
          />
          <CheckField
            label={m.italic}
            checked={Boolean(label.italic)}
            onChange={(italic) => patchLabel({ italic })}
          />
        </div>
      </div>
    );
  }

  if (arrow) {
    return (
      <div>
        {header(plain(arrow.label?.en) || m.kindArrow)}
        <div className="space-y-2">
          <BiTextField
            translate={{ kind: 'diagramLabel', fallsBack: true }}
            label={m.label}
            value={arrow.label ?? emptyBiText()}
            rows={1}
            onChange={(next) =>
              onChange({
                ...diagram,
                arrows: diagram.arrows.map((a) => (a.id === id ? { ...a, label: next } : a)),
              })
            }
          />
          <CheckField
            label={m.curvedArrow}
            checked={Boolean(arrow.curved)}
            onChange={(curved) =>
              onChange({
                ...diagram,
                arrows: diagram.arrows.map((a) => (a.id === id ? { ...a, curved } : a)),
              })
            }
          />
          <ResetLabelPosition
            moved={Boolean(arrow.labelOffset)}
            onReset={() =>
              onChange({
                ...diagram,
                arrows: diagram.arrows.map((a) =>
                  a.id === id ? omit(a, 'labelOffset') : a,
                ),
              })
            }
          />
        </div>
      </div>
    );
  }

  return null;
}

/**
 * "Put this label back where it belongs."
 *
 * A dragged label has no other way home — its offset is invisible in the sidebar and
 * undo only helps while the drag is still the last thing that happened. Hidden until
 * there is something to reset, so it never advertises a state the diagram is not in.
 */
function ResetLabelPosition({ moved, onReset }: { moved: boolean; onReset: () => void }) {
  const m = useMessages(DIAGRAM_CANVAS_MESSAGES);
  if (!moved) return null;
  return (
    <Button size="sm" variant="subtle" onClick={onReset}>
      {m.resetLabel}
    </Button>
  );
}

/**
 * The axis panel: a title, or one of its tick labels.
 *
 * Reached by clicking the text on the page, which is the only way to select an axis —
 * the axes are part of the diagram rather than entries in the element index, so there
 * is no row to click.
 */
function AxisInspector({
  diagram,
  handle,
  onChange,
  onDelete,
}: {
  diagram: Diagram;
  handle: Extract<DiagramHandle, { kind: 'axisTitle' | 'axisTick' }>;
  onChange: (diagram: Diagram) => void;
  onDelete: () => void;
}) {
  const m = useMessages(DIAGRAM_CANVAS_MESSAGES);
  const axis = diagram[handle.axis];

  const header = (title: string) => (
    <header className="mb-2 flex items-center gap-1">
      <Eyebrow>{title}</Eyebrow>
      <span className="flex-1" />
      <IconButton label={m.delete} variant="danger" onClick={onDelete}>
        <span aria-hidden>✕</span>
      </IconButton>
    </header>
  );

  if (handle.kind === 'axisTitle') {
    return (
      <div>
        {header(m.axisTitle(handle.axis))}
        <div className="space-y-2">
          <BiTextField
            translate={{ kind: 'axisTitle', fallsBack: true }}
            label={m.title}
            value={axis.title ?? emptyBiText()}
            rows={1}
            onChange={(title) => onChange({ ...diagram, [handle.axis]: { ...axis, title } })}
          />
          <ResetLabelPosition
            moved={Boolean(axis.titleOffset)}
            onReset={() =>
              onChange({
                ...diagram,
                [handle.axis]: omit(axis, 'titleOffset'),
              })
            }
          />
        </div>
      </div>
    );
  }

  const tick = (axis.ticks ?? []).find((t) => t.id === handle.tickId);
  if (!tick) return null;
  return (
    <div>
      {header(m.axisTickHeader(handle.axis))}
      <div className="space-y-2">
        <BiTextField
          translate={{ kind: 'tickLabel', fallsBack: true }}
          label={m.label}
          value={tick.label}
          rows={1}
          onChange={(label) =>
            onChange({
              ...diagram,
              [handle.axis]: {
                ...axis,
                ticks: (axis.ticks ?? []).map((t) => (t.id === tick.id ? { ...t, label } : t)),
              },
            })
          }
        />
        <ResetLabelPosition
          moved={Boolean(tick.offset)}
          onReset={() =>
            onChange({
              ...diagram,
              [handle.axis]: {
                ...axis,
                ticks: (axis.ticks ?? []).map((t) =>
                  t.id === tick.id ? omit(t, 'offset') : t,
                ),
              },
            })
          }
        />
        <TickValueField diagram={diagram} axis={handle.axis} tickId={tick.id} onChange={onChange} />
        <p className="text-[11px] text-ink-muted">{m.axisSlide(handle.axis)}</p>
      </div>
    </div>
  );
}

const shownPointTitle = (mark: Parameters<typeof pointTitle>[0]) =>
  pointTitleText(pointTitle(mark), sideOf(uiLanguage()));

/** A short human name for whatever a handle addresses, for selection lists. */
function describeHandle(diagram: Diagram, handle: DiagramHandle): string {
  const m = resolveMessages(DIAGRAM_CANVAS_MESSAGES, uiLanguage());
  const id = handleId(handle);

  // Anchored text names both itself and what it belongs to, since selecting "S" and
  // selecting the supply curve are different things that would otherwise read alike.
  if (handle.kind === 'axisTitle') return m.axisTitle(handle.axis);
  if (handle.kind === 'axisTick') {
    const tick = (diagram[handle.axis].ticks ?? []).find((t) => t.id === handle.tickId);
    return m.axisTickNamed(handle.axis, plain(tick?.label.en) || '');
  }
  if (handle.kind === 'pointTick') {
    const owner = diagram.points.find((p) => p.id === id);
    const text = handle.axis === 'x' ? owner?.xTickLabel : owner?.yTickLabel;
    return m.tickOf(handle.axis, plain(text?.en));
  }
  if (handle.kind === 'curveLabel') {
    const owner = diagram.curves.find((c) => c.id === id);
    return m.labelOf(plain(owner?.label?.en) || m.kindCurve);
  }
  if (handle.kind === 'pointLabel') {
    const owner = diagram.points.find((p) => p.id === id);
    return m.labelOf(owner ? shownPointTitle(owner) : m.kindPoint);
  }
  if (handle.kind === 'arrowLabel') {
    const owner = diagram.arrows.find((a) => a.id === id);
    return m.labelOf(plain(owner?.label?.en) || m.kindArrow);
  }
  const area = (diagram.areas ?? []).find((a) => a.id === id);
  if (area) return handle.kind === 'areaLabel' ? m.labelOf(areaName(area)) : areaName(area);
  const span = (diagram.spans ?? []).find((s) => s.id === id);
  if (span) {
    const name = plain(span.label?.en) || m.kindSpan;
    return handle.kind === 'spanLabel' ? m.labelOf(name) : name;
  }

  const curve = diagram.curves.find((c) => c.id === id);
  if (curve) return plain(curve.label?.en) || plain(curve.label?.zh) || m.kindCurve;
  const mark = diagram.points.find((p) => p.id === id);
  if (mark) return shownPointTitle(mark);
  const label = diagram.labels.find((l) => l.id === id);
  if (label) return plain(label.text.en) || plain(label.text.zh) || m.kindLabel;
  const arrow = diagram.arrows.find((a) => a.id === id);
  if (arrow) return plain(arrow.label?.en) || m.kindArrow;
  return m.element;
}

/**
 * Everything on the diagram, as a selectable list.
 *
 * This is what the panel shows when nothing is selected. Two things make it worth the
 * space rather than a "nothing selected" message: a curve hidden under another can be
 * reached by name when it cannot be reached by clicking, and the list is the only place
 * that says out loud how many elements a diagram actually has.
 */
function ElementIndex({
  diagram,
  onSelect,
  onChange,
  onEdit,
  newId,
}: {
  diagram: Diagram;
  onSelect: (handles: DiagramHandle[]) => void;
  onChange: (diagram: Diagram) => void;
  onEdit: (handle: DiagramHandle) => void;
  newId: () => string;
}) {
  const m = useMessages(DIAGRAM_CANVAS_MESSAGES);
  const rows: Array<{ handle: DiagramHandle; name: string; kind: string }> = [
    ...diagram.curves.map((c) => ({
      handle: { kind: 'curve', curveId: c.id } as DiagramHandle,
      name: plain(c.label?.en) || plain(c.label?.zh) || m.kindCurve,
      kind: m.kindCurve,
    })),
    ...diagram.points.map((p) => ({
      handle: { kind: 'point', pointId: p.id } as DiagramHandle,
      name: shownPointTitle(p),
      kind: m.kindPoint,
    })),
    ...diagram.labels.map((l) => ({
      handle: { kind: 'label', labelId: l.id } as DiagramHandle,
      name: plain(l.text.en) || plain(l.text.zh) || m.kindLabel,
      kind: m.kindLabel,
    })),
    ...diagram.arrows.map((a) => ({
      handle: { kind: 'arrow', arrowId: a.id } as DiagramHandle,
      name: plain(a.label?.en) || m.kindArrow,
      kind: m.kindArrow,
    })),
    ...(diagram.areas ?? []).map((a) => ({
      handle: { kind: 'area', areaId: a.id } as DiagramHandle,
      name: areaName(a),
      kind: m.kindArea,
    })),
    ...(diagram.spans ?? []).map((sp) => ({
      handle: { kind: 'span', spanId: sp.id } as DiagramHandle,
      name: plain(sp.label?.en) || plain(sp.label?.zh) || m.kindSpan,
      kind: m.kindSpan,
    })),
  ];

  return (
    <div>
      {/* Whole-diagram settings, which no element in the list can be selected to reach.
          The diagram's *title* is deliberately not among them — it is edited in the
          sidebar, so the canvas neither lists it nor lets it be clicked. */}
      <div className="mb-3 border-b border-line pb-3">
        <Eyebrow>{m.axes}</Eyebrow>
        <div className="mt-1.5 space-y-1.5">
          {/* An axis whose title has been deleted draws nothing, so there is no text to
              double-click and no way back — every other route to an axis title is the
              text itself. These rows restore it: they appear only when the title is
              missing, and open the caret straight on the diagram. */}
          {(['x', 'y'] as const).map((axis) =>
            isBiTextEmpty(diagram[axis].title) ? (
              <Button
                key={axis}
                size="sm"
                variant="subtle"
                onClick={() => {
                  onChange({ ...diagram, [axis]: { ...diagram[axis], title: emptyBiText() } });
                  onEdit({ kind: 'axisTitle', axis });
                }}
              >
                {m.nameAxis(axis)}
              </Button>
            ) : null,
          )}
          <CheckField
            label={m.showOrigin}
            checked={diagram.showOrigin !== false}
            onChange={(showOrigin) => onChange({ ...diagram, showOrigin })}
          />
          <DiagramScaleControls diagram={diagram} onChange={onChange} onSelect={onSelect} newId={newId} />
        </div>
      </div>

      <Eyebrow>{m.onDiagram}</Eyebrow>
      {rows.length === 0 ? (
        <p className="mt-2 text-xs leading-relaxed text-ink-muted">
          {m.emptyPre}
          <strong>{m.kindCurve}</strong>
          {m.emptyMid}
          <strong>{m.kindPoint}</strong>
          {m.emptyPost}
        </p>
      ) : (
        <ul className="mt-2 space-y-1">
          {rows.map((row) => (
            <li key={`${row.kind}-${handleId(row.handle)}`}>
              <button
                type="button"
                onClick={() => onSelect([row.handle])}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-ink transition-colors duration-150 ease-out-soft hover:bg-accent-soft"
              >
                <span className="truncate font-medium">{row.name}</span>
                <span className="flex-1" />
                <span className="shrink-0 text-[10px] uppercase tracking-wide text-ink-subtle">
                  {row.kind}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 border-t border-line pt-3 text-[11px] leading-relaxed text-ink-muted">
        {m.indexHelp}
      </p>
    </div>
  );
}
