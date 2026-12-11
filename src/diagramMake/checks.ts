import { familyOf } from '@/diagramAnswer/apply';
import type { AnswerPiece } from '@/diagramAnswer/types';
import { allowedDirs } from '@/diagramAnswer/words';
import { diagramLabels, labelsIn } from '@/diagramGen/labels';
import { plainOf } from '@/diagramGen/text';
import type { Diagram } from '@/model/diagram';
import type { Finding } from './types';

/**
 * k-0654's checks that read a drawing itself, run on every drawn answer (plan §1; on step
 * drawings too since k-0764 step 3): every label the answer names is on it (look), every area or
 * gap a marking point asks to show is named on it (look), a return to full employment ends on
 * LRAS (look), and a curve the answer layer shifts moves the way the answer says (red).
 */
export function checkDrawnAnswer(diagram: Diagram, pieces: readonly AnswerPiece[]): Finding[] {
  const out: Finding[] = [];
  const printed = diagramLabels(diagram);
  const missing = [...new Set([...pieces.flatMap((p) => labelsIn(p.text)).filter((key) => !printed.has(key)), ...missingConcepts(diagram, pieces)])];
  if (missing.length) out.push({ level: 'look', from: 'make', code: 'labelMissing', vars: { names: missing.join(', ') } });
  if (offLras(diagram, pieces)) out.push({ level: 'look', from: 'make', code: 'offLras' });
  const twice = labelsTwice(diagram);
  if (twice.length) out.push({ level: 'look', from: 'make', code: 'labelTwice', vars: { names: twice.join(', ') } });
  for (const curve of diagram.curves) {
    if (!curve.answer || curve.derive?.kind !== 'shift') continue;
    const by = curve.derive.by;
    const source = diagram.curves.find((c) => c.id === (curve.derive as { of: string }).of);
    if (!source) continue;
    const family = familyOf(source);
    if (!family) continue;
    const dir = Math.abs(by.x) >= Math.abs(by.y) ? (by.x > 0 ? 'right' : 'left') : by.y > 0 ? 'up' : 'down';
    const name = plainOf(source.label).trim();
    for (const piece of pieces) {
      const allowed = allowedDirs(piece.text, family, name);
      if (allowed && !allowed.has(dir)) {
        out.push({ level: 'error', from: 'make', code: 'direction', vars: { name, dir, sentence: piece.text } });
        break;
      }
    }
  }
  return out;
}

/** A marking point that asks for something to be shown on the diagram ("Correct indication of…", "Diagram: …", "標示…"). */
const SHOW = /indicat|shad|label|\bmark|\barea\b|position|diagram|illustrat|標示|指出|陰影|面積|圖/i;

/** Areas and gaps a marking point names, and the words on a drawing that show them. */
const CONCEPTS: ReadonlyArray<{ asks: RegExp; shown: RegExp }> = [
  { asks: /total social surplus|\bsocial surplus|\bTSS\b|社會盈餘/i, shown: /social surplus|\bTSS\b|社會盈餘/i },
  { asks: /dead[- ]?weight loss|\bDWL\b|welfare loss|無謂損失|福利損失/i, shown: /dead[- ]?weight|\bDWL\b|welfare loss|無謂損失|福利損失/i },
  { asks: /consumer surplus|消費者盈餘/i, shown: /consumer surplus|\bCS\b|消費者盈餘/i },
  { asks: /producer surplus|生產者盈餘/i, shown: /producer surplus|\bPS\b|生產者盈餘/i },
  // EDB 2025 says 差距 where older papers say 缺口 (k-0336).
  { asks: /(?:deflationary|inflationary|recessionary|output)\s*(?:\(output\)\s*)?gap|(?:通縮|通脹|產出|衰退)\s*(?:[（(]產出[）)]\s*)?(?:缺口|差距)/i, shown: /\bgap\b|缺口|差距/i },
];

/** Every word printed on a drawing, both languages. */
function drawnWords(diagram: Diagram): string {
  const texts = [
    diagram.title,
    ...diagram.curves.map((c) => c.label),
    ...diagram.points.map((p) => p.label),
    ...diagram.labels.map((l) => l.text),
    ...(diagram.areas ?? []).map((a) => a.label),
    ...(diagram.spans ?? []).map((s) => s.label),
  ];
  return texts.map((t) => `${plainOf(t, 'en')} ${plainOf(t, 'zh')}`).join(' ');
}

/** The areas and gaps marking points ask to show that the drawing does not name, in the points' own words. */
export function missingConcepts(diagram: Diagram, pieces: readonly AnswerPiece[]): string[] {
  const words = drawnWords(diagram);
  const out = new Set<string>();
  for (const piece of pieces) {
    if (!SHOW.test(piece.text)) continue;
    for (const c of CONCEPTS) {
      const asked = piece.text.match(c.asks);
      if (asked && !c.shown.test(words)) out.add(asked[0]);
    }
  }
  return [...out];
}

const FULL_EMPLOYMENT = /full[- ]employment|\bY_?f\b|充分就業/i;
const RETURNS = /restor|return|back to|eliminat|clos|until|reach|回復|恢復|消除|回到/i;

/**
 * The answer brings the economy back to full employment, the drawing has a vertical LRAS, but no
 * point the answer layer adds lies on it (SFCC-style "market forces restore Yf", drawn with too
 * small a shift).
 */
export function offLras(diagram: Diagram, pieces: readonly AnswerPiece[]): boolean {
  if (!pieces.some((p) => FULL_EMPLOYMENT.test(p.text) && RETURNS.test(p.text))) return false;
  const lras = diagram.curves.filter((c) => /^LRAS/i.test(plainOf(c.label).trim())).map(verticalX).filter((x): x is number => x !== null);
  const added = diagram.points.filter((p) => p.answer);
  if (!lras.length || !added.length) return false;
  const xs = diagram.curves.flatMap((c) => c.points.map((pt) => pt.x));
  const room = 0.03 * (Math.max(...xs) - Math.min(...xs) || 1);
  return !added.some((p) => lras.some((x) => Math.abs(p.at.x - x) <= room));
}

/** Where a vertical curve stands: its drawn points, else its rule. */
function verticalX(curve: Diagram['curves'][number]): number | null {
  if (curve.points.length >= 2 && curve.points.every((pt) => Math.abs(pt.x - curve.points[0].x) < 1e-6)) return curve.points[0].x;
  return curve.derive?.kind === 'vertical' && typeof curve.derive.x === 'number' ? curve.derive.x : null;
}

/** Labels printed twice on one drawing ("P₂" as a tick and again as a label, k-0764 live set); a multi-panel figure is left alone. */
export function labelsTwice(diagram: Diagram): string[] {
  if (diagram.flow || diagram.pie || diagram.chart || diagram.forum || diagram.stakeholder || diagram.axes === 'none') return [];
  const texts = [
    ...diagram.curves.map((c) => c.label),
    ...diagram.points.flatMap((p) => [p.label, p.xTickLabel, p.yTickLabel]),
    ...diagram.labels.map((l) => l.text),
  ]
    .map((t) => (plainOf(t, 'en') || plainOf(t, 'zh')).trim())
    .filter(Boolean);
  const seen = new Map<string, number>();
  for (const t of texts) seen.set(t, (seen.get(t) ?? 0) + 1);
  return [...seen].filter(([, n]) => n > 1).map(([t]) => t);
}
