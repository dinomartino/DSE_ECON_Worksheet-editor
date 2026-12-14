import type { Diagram, DiagramAxis } from './diagram';
import { isRichTextEmpty } from './text';
import { mapSame, patch, type Side, type SlotKind } from './textSlots';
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

/**
 * What a diagram label draws on a one-language paper: its own side, or the other side when
 * its own is empty (`render/diagram.ts:pickSides`). An editor opened on the words the
 * teacher sees starts from this, not from the stored side alone (k-0873).
 */
export function shownSide(text: BiText | undefined, side: Side): RichText {
  if (!text) return [];
  const own = text[side] ?? [];
  return isRichTextEmpty(own) ? (text[side === 'en' ? 'zh' : 'en'] ?? []) : own;
}

/**
 * One side of a diagram label, edited where only that side shows (k-0873).
 *
 * A diagram label falls back: an English paper draws the 中文 side when the English is empty
 * (`pickSides`), and the AI writes "X" into both sides (`diagramGen/text.ts:phrase`). So
 * emptying the one side on screen used to leave the other drawing in its place: the teacher
 * deleted "X" and "X" stayed, on the page, in print and in Word. Emptying the shown side in
 * a one-language view therefore removes the label, both sides. With both sides on screen
 * (bilingual) each box is its own, so only that side changes.
 */
export function editShownSide(text: BiText, side: Side, next: RichText, language: LanguageMode): BiText {
  if (language !== 'bilingual' && isRichTextEmpty(next)) return { en: [], zh: [] };
  return { ...text, [side]: next };
}
