import type { Diagram, DiagramAxis } from './diagram';
import { isSymbolOnly } from './symbols';
import { englishOnZh, mapSame, patch, type Side, type SlotKind } from './textSlots';
import type { BiText, LanguageMode, RichText } from './types';

type TextFn = (segment: string, text: BiText, kind: SlotKind) => BiText;

/** A list that may be absent (or malformed in an old file) maps to itself. */
const each = <T>(items: T[] | undefined, fn: (item: T) => T): T[] | undefined =>
  Array.isArray(items) ? mapSame(items, fn) : items;

function mapAxis(axis: DiagramAxis, name: 'x' | 'y', fn: TextFn): DiagramAxis {
  if (!axis) return axis;
  return patch(axis, {
    title: axis.title && fn(`${name}/title`, axis.title, 'axisTitle'),
    ticks: each(axis.ticks, (tick) => patch(tick, { label: fn(`${name}/tick:${tick.id}`, tick.label, 'tickLabel') })),
  });
}

/** A shaded area's label or a free text label: where a worded symbol (DWL) is a name,
 *  not a curve's letters. Matches the segments `mapDiagramTexts` gives them. */
export const isAreaOrFreeLabelPath = (path: string): boolean => /\/(?:area|label):[^/]+$/.test(path);

/**
 * Structural, identity-preserving map over every BiText in a Diagram, in drawing order.
 * Optional fields stay optional. `diagramText.test.ts` holds it to `handleText` parity.
 */
export function mapDiagramTexts(d: Diagram, fn: TextFn): Diagram {
  const opt = (segment: string, text: BiText | undefined): BiText | undefined =>
    text && fn(segment, text, 'diagramLabel');
  return patch(d, {
    title: d.title && fn('title', d.title, 'diagramTitle'),
    x: mapAxis(d.x, 'x', fn),
    y: mapAxis(d.y, 'y', fn),
    curves: each(d.curves, (c) => patch(c, { label: opt(`curve:${c.id}`, c.label) })),
    points: each(d.points, (p) =>
      patch(p, {
        label: opt(`point:${p.id}/label`, p.label),
        xTickLabel: opt(`point:${p.id}/xTick`, p.xTickLabel),
        yTickLabel: opt(`point:${p.id}/yTick`, p.yTickLabel),
      }),
    ),
    labels: each(d.labels, (l) => patch(l, { text: fn(`label:${l.id}`, l.text, 'diagramLabel') })),
    arrows: each(d.arrows, (a) => patch(a, { label: opt(`arrow:${a.id}`, a.label) })),
    spans: each(d.spans, (s) => patch(s, { label: opt(`span:${s.id}`, s.label) })),
    areas: each(d.areas, (a) => patch(a, { label: opt(`area:${a.id}`, a.label) })),
    pie: d.pie && patch(d.pie, {
      slices: each(d.pie.slices, (s) => patch(s, { label: fn(`pie/slice:${s.id}`, s.label, 'diagramLabel') })),
    }),
    flow: d.flow && patch(d.flow, {
      nodes: each(d.flow.nodes, (n) => patch(n, { label: fn(`flow/node:${n.id}`, n.label, 'flowNode') })),
      arrows: each(d.flow.arrows, (a) =>
        patch(a, {
          label: opt(`flow/arrow:${a.id}/label`, a.label),
          labelBelow: opt(`flow/arrow:${a.id}/below`, a.labelBelow),
        }),
      ),
      key: d.flow.key && patch(d.flow.key, {
        dashed: opt('flow/key/dashed', d.flow.key.dashed),
        solid: opt('flow/key/solid', d.flow.key.solid),
      }),
    }),
    forum: d.forum && patch(d.forum, {
      bubbles: each(d.forum.bubbles, (b) =>
        patch(b, {
          speaker: fn(`forum/bubble:${b.id}/speaker`, b.speaker, 'speaker'),
          text: fn(`forum/bubble:${b.id}/text`, b.text, 'bubble'),
        }),
      ),
    }),
    stakeholder: d.stakeholder && patch(d.stakeholder, {
      issue: d.stakeholder.issue && fn('stakeholder/issue', d.stakeholder.issue, 'flowNode'),
      stakeholders: each(d.stakeholder.stakeholders, (s) =>
        patch(s, {
          label: fn(`stakeholder/box:${s.id}/label`, s.label, 'speaker'),
          view: fn(`stakeholder/box:${s.id}/view`, s.view, 'bubble'),
        }),
      ),
    }),
    chart: d.chart && patch(d.chart, {
      categories: Array.isArray(d.chart.categories)
        ? mapSame(d.chart.categories, (c, i) => fn(`chart/category:${i}`, c, 'tickLabel'))
        : d.chart.categories,
      series: each(d.chart.series, (s) => patch(s, { label: fn(`chart/series:${s.id}/label`, s.label, 'diagramLabel') })),
      yTitle: d.chart.yTitle && fn('chart/yTitle', d.chart.yTitle, 'axisTitle'),
      xTitle: d.chart.xTitle && fn('chart/xTitle', d.chart.xTitle, 'axisTitle'),
    }),
  });
}

const other = (side: Side): Side => (side === 'en' ? 'zh' : 'en');
const hasWords = (runs: RichText | undefined): boolean => (runs ?? []).some((run) => run.text.trim() !== '');

/**
 * Whether a diagram word empty on one side draws the other side instead (k-0894, u-7vhh):
 * only a symbol ("D", "X", "E₀", "AD", "2021", `model/symbols.ts:isSymbolOnly`), which a
 * 中文 paper prints the same as an English one. Words never cross: an English-only
 * "Households" prints nothing on a 中文 paper, and a 中文-only 住戶 nothing on an English one.
 */
export const crossesLanguages = (runs: RichText | undefined): boolean => hasWords(runs) && isSymbolOnly(runs ?? []);

/**
 * What a diagram word draws on a one-language paper (`render/diagram.ts:pickSides`): its own
 * side, else the other side when that is a symbol (`crossesLanguages`), else nothing. An
 * editor opened on the words the teacher sees starts from this, not from the stored side
 * alone (k-0873).
 */
export function shownSide(text: BiText | undefined, side: Side): RichText {
  if (!text) return [];
  const own = text[side] ?? [];
  if (hasWords(own)) return own;
  const theirs = text[other(side)] ?? [];
  return crossesLanguages(theirs) ? theirs : [];
}

/**
 * One side of a diagram word, edited where only that side shows (k-0873, k-0894).
 *
 * Emptying the shown side leaves the other language's words alone (u-7vhh): a 中文 paper no
 * longer draws them. A symbol is the exception. The AI writes "X" into both sides
 * (`diagramGen/text.ts:phrase`), and an empty side draws the other side's symbol
 * (`shownSide`), so deleting "X" from one side alone left it on the page, in print and in
 * Word. Emptying a side whose other side is a symbol removes both. With both sides on screen
 * (bilingual) each box is its own, so only that side changes.
 */
export function editShownSide(text: BiText, side: Side, next: RichText, language: LanguageMode): BiText {
  if (language !== 'bilingual' && !hasWords(next) && crossesLanguages(text[other(side)])) return { en: [], zh: [] };
  return { ...text, [side]: next };
}

/**
 * The colour a placeholder run carries (`withPlaceholders`). Not a hex colour, so no stored
 * run can ever hold it; `render/diagram.ts` draws such a run faint and marked
 * `data-placeholder`.
 */
export const DIAGRAM_PLACEHOLDER = 'placeholder';

/** A word the paper's language would leave blank while the other side has words: the gap
 *  the editor marks with a placeholder. */
function isMissing(text: BiText, side: Side): boolean {
  return !hasWords(text[side]) && hasWords(text[other(side)]) && !crossesLanguages(text[other(side)]);
}

/**
 * The diagram as the editor shows it (k-0894): every word missing in the paper's language
 * (`isMissing`) drawn as a faint `placeholder` ("加入中文") instead of blank, so the teacher
 * can see and fill it. Editor-only: never stored, never printed, never exported. Identity
 * preserving: a diagram with nothing missing, or a bilingual paper, comes back unchanged.
 */
export function withPlaceholders(d: Diagram, language: LanguageMode, placeholder: string): Diagram {
  if (language === 'bilingual') return d;
  return mapDiagramTexts(d, (_segment, text) =>
    isMissing(text, language) ? { ...text, [language]: [{ text: placeholder, color: DIAGRAM_PLACEHOLDER }] } : text,
  );
}

/**
 * How many of a diagram's words "Make a 中文 version" would fill: no `side` yet while the other
 * side has words, or a 中文 side that only copies the English, which Fill writes over too
 * (`textSlots.ts:missingSide`, k-1096). The copy still draws, so it gets no placeholder. English
 * that differs from the English side is left by Fill (k-1095), so it is not counted.
 */
export function missingWords(d: Diagram, side: Side): number {
  let count = 0;
  mapDiagramTexts(d, (_segment, text) => {
    if (isMissing(text, side) || (side === 'zh' && englishOnZh(text))) count += 1;
    return text;
  });
  return count;
}
