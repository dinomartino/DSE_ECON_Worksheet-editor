import { thinkingRoom } from '@/ai/providers';
import { textTokens, type CreditJob } from '@/ai/credits';
import type { CompletionRequest, JsonSchema, ProviderPreset } from '@/ai/types';
import { describeDiagram } from '@/diagramGen/describe';
import { plainOf } from '@/diagramGen/text';
import type { Diagram } from '@/model/diagram';
import { curveSlopeSign } from '@/model/diagramAreas';
import { answerLayer } from '@/model/diagramAnswers';
import { shadePreset } from '@/model/diagramPresets';
import {
  LINE_KINDS,
  LINE_SIDES,
  ROLE_KEYS,
  STEP_DIRS,
  STEP_OPS,
  STEP_PRESETS,
  STEP_SIZES,
  type AnswerPiece,
  type AnswerReply,
  type Skipped,
  type Step,
  type StepNote,
  type StepOutcome,
  type StepRoles,
} from './types';

/**
 * The one call (feature `diagram.answer`): a fixed system prompt (cacheable, nothing per
 * call in it) and a JSON payload with the diagram in words, the names it prints, the
 * question and the answer's pieces. The reply is steps by name; `parseReply` re-checks
 * every field, since a rung that does not enforce the schema may send anything.
 */

export const PROMPT_VERSION = 'k0654.2';

const PRESET_LINES = STEP_PRESETS.map((id) => `${id} (${shadePreset(id).name})`).join('; ');

export function systemPrompt(): string {
  return `You draw a model answer onto an HKDSE Economics diagram, for a teacher. The diagram already prints the question's curves; you add only what the answer says the student should show on it (shifts, the new equilibrium, price lines, shaded areas, brackets, arrows, labels). You never give coordinates: you return steps by name, and the editor draws and checks each one.

You get: the diagram in words and the exact names it prints ("names"), what is already drawn as the answer ("answerDrawn"), the question, and the answer's pieces: sentences (ids a1, a2, …) and marking points (m1, m2, …).

STEPS (every field present; unused text "" and unused lists []; roles all "" unless needed):
- shift: a copy of curve "curve" moved "dir" (right | left | up | down) by "size" (small | medium | large; medium unless the answer says a little or a lot), named "label" (e.g. "D_1", "S_2", "S+t"). The shift arrow comes with it.
- meet: a marked point where curves "a" and "b" meet: "label" its name if the answer names it (e.g. "E_1", else ""), "xTick"/"yTick" the tick names on the axes (e.g. "Q_1", "P_1"; "" for none). Dashed lines drop to each ticked axis.
- line: a straight line, "kind" level (horizontal: a price, ceiling, floor, minimum wage, world price) or vertical (a quota), placed by "side": through | above | below (level) or through | left | right (vertical) the point named "of" (or beside the horizontal / vertical line named "of": P_w + t above P_w), by "size"; "label" its name (e.g. "P_c", "P_w + t", "Q_q").
- shade: a shaded area from the preset "preset"; "roles" names the curves where it could be read two ways (demand, supply, shifted = the supply after a tax or subsidy, mr, mc; control / world / raised = price lines or points); "label"/"labelZh" only to rename it.
- bracket: a bracket between the points "a" and "b" (a shortage Q_s–Q_d), "label"/"labelZh" its words.
- change: arrows along the axes from point "a" to point "b" ("axes": ["x"], ["y"] or both): P_1 → P_2.
- label: words "label"/"labelZh" beside the point or curve named "of".

PRESETS: ${PRESET_LINES}.

RULES
1. Name only what "names" lists, or what an earlier step of yours makes. Points may be named by a name or a tick ("E_0", "Q_0").
2. Draw only what the answer or marking points say to show on the diagram ("indicate in the figure", "shift", "new equilibrium", "shade", "label"). A point that is only words goes in "skipped" with a short reason.
3. Never redraw what the diagram already shows: if "answerDrawn" or "names" already has it, leave it out.
4. Direction: an increase in demand or supply is a shift right; a decrease, left. A per-unit tax on producers shifts supply up ("up"), a per-unit subsidy down ("down"). The same for AD, SRAS, LRAS. A movement along a curve (quantity demanded rises) is no shift.
5. After a shift, add the new equilibrium: a meet of the new curve and the curve it crosses, named and ticked as the answer names them; if the answer names nothing, number after the existing ones (P_0 → P_1, Q_0 → Q_1). If the answer names the first equilibrium (P_0, Y_0, E_0) and "names" has no such point, mark it first: a meet of the two original curves.
6. Price controls: a ceiling is a level line below the equilibrium point, a floor or minimum wage above it; then a meet of each curve with the line (xTick "Q_d" on demand, "Q_s" on supply, or the answer's names) and a bracket between them labelled "shortage"/"短缺" or "surplus"/"過剩" when the answer mentions it.
7. Labels: symbols use _ for subscripts ("Q_2", "P_c"). Give "labelZh" only for words (shortage → 短缺); leave it "" for symbols.
8. "from": the ids of the pieces each step draws.
9. If the answer says nothing to draw on a diagram, return no steps and put every piece in "skipped".

Return JSON only.`;
}

const str = { type: 'string' } as const;
const obj = (properties: Record<string, unknown>): JsonSchema => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const list = (items: unknown): JsonSchema => ({ type: 'array', items });
const oneOf = (values: readonly string[]) => ({ type: 'string', enum: [...values] });

export const DRAW_ANSWER_SCHEMA: JsonSchema = obj({
  steps: list(
    obj({
      op: oneOf(STEP_OPS),
      curve: str,
      dir: oneOf(STEP_DIRS),
      size: oneOf(STEP_SIZES),
      label: str,
      labelZh: str,
      a: str,
      b: str,
      xTick: str,
      yTick: str,
      kind: oneOf(LINE_KINDS),
      side: oneOf(LINE_SIDES),
      of: str,
      preset: oneOf([...STEP_PRESETS, '']),
      roles: obj(Object.fromEntries(ROLE_KEYS.map((k) => [k, str]))),
      axes: list(oneOf(['x', 'y'])),
      from: list(str),
    }),
  ),
  skipped: list(obj({ from: str, why: str })),
});

export const SHAPE_HINT =
  'Reply with one JSON object: {"steps": [{"op", "curve", "dir", "size", "label", "labelZh", "a", "b", "xTick", "yTick", "kind", "side", "of", "preset", "roles": {"demand", "supply", "shifted", "mr", "mc", "control", "world", "raised"}, "axes": [], "from": []}], "skipped": [{"from", "why"}]}. Every field present; "" for unused.';

/** The names a step may use: every printed curve and point name, with what it is. */
export function namesOf(diagram: Diagram): { curves: string[]; points: string[] } {
  const layer = answerLayer(diagram);
  const tag = (answer: boolean) => (answer ? ' (answer)' : '');
  const curves = diagram.curves.flatMap((c) => {
    const name = plainOf(c.label).trim();
    if (!name) return [];
    const d = c.derive;
    const what =
      d?.kind === 'level' ? 'horizontal line' : d?.kind === 'vertical' ? 'vertical line' : curveSlopeSign(c) < 0 ? 'falling' : curveSlopeSign(c) > 0 ? 'rising' : 'flat';
    return [`${name}: ${what}${tag(Boolean(layer?.curves.has(c.id)))}`];
  });
  const points = diagram.points.flatMap((p) => {
    const parts = [plainOf(p.label), plainOf(p.xTickLabel), plainOf(p.yTickLabel)].map((t) => t.trim()).filter(Boolean);
    if (!parts.length) return [];
    return [`${parts.join(' / ')}${tag(Boolean(layer?.points.has(p.id)))}`];
  });
  return { curves, points };
}

/** What is already drawn as the answer, in words. */
function answerDrawn(diagram: Diagram): string[] {
  const layer = answerLayer(diagram);
  if (!layer) return [];
  const out: string[] = [];
  for (const c of diagram.curves) if (layer.curves.has(c.id)) out.push(`curve ${plainOf(c.label) || '(unnamed)'}`);
  for (const p of diagram.points) if (layer.points.has(p.id)) out.push(`point ${[plainOf(p.label), plainOf(p.xTickLabel), plainOf(p.yTickLabel)].filter(Boolean).join(' / ') || '(unnamed)'}`);
  for (const a of diagram.areas ?? []) if (layer.areas.has(a.id)) out.push(`shaded area ${plainOf(a.label) || '(unlabelled)'}`);
  for (const s of diagram.spans ?? []) if (layer.spans.has(s.id)) out.push(`${s.style} ${plainOf(s.label) || ''}`.trim());
  for (const l of diagram.labels) if (layer.labels.has(l.id)) out.push(`words "${plainOf(l.text)}"`);
  if (diagram.arrows.some((a) => layer.arrows.has(a.id))) out.push('shift arrow(s)');
  return out;
}

export interface DrawAnswerPayload {
  version: string;
  language: 'en' | 'zh';
  diagram: { words: string; names: { curves: string[]; points: string[] }; answerDrawn: string[] };
  question: string;
  pieces: Array<{ id: string; text: string }>;
}

export function buildPayload(diagram: Diagram, question: string, pieces: readonly AnswerPiece[], language: 'en' | 'zh'): DrawAnswerPayload {
  return {
    version: PROMPT_VERSION,
    language,
    diagram: { words: describeDiagram(diagram), names: namesOf(diagram), answerDrawn: answerDrawn(diagram) },
    question: question.slice(0, 3000),
    pieces: pieces.map((p) => ({ id: p.id, text: p.text })),
  };
}

/** Room for the steps, plus a thinking allowance. */
export function maxOutputTokens(preset: ProviderPreset): number {
  const thinking = thinkingRoom(preset, 4096);
  return Math.min(preset.outputCap, 2000 + thinking);
}

export function buildRequest(payload: DrawAnswerPayload, preset: ProviderPreset, signal: AbortSignal): CompletionRequest {
  return {
    system: systemPrompt(),
    turns: [{ role: 'user', content: JSON.stringify(payload) }],
    schema: DRAW_ANSWER_SCHEMA,
    shapeHint: SHAPE_HINT,
    maxOutputTokens: maxOutputTokens(preset),
    feature: 'diagram.answer',
    signal,
  };
}

/** A failed step in words for the model (the repair turn; never shown to the teacher). */
export function noteForModel(note: StepNote): string {
  const v = (key: string) => {
    const value = note.vars[key];
    return typeof value === 'string' ? value : (value?.en ?? '');
  };
  switch (note.code) {
    case 'unknownName': return `"${v('name')}" is not a name on the diagram or made by an earlier step.`;
    case 'noCrossing': return `"${v('a')}" and "${v('b')}" do not meet on the diagram.`;
    case 'offPlot': return `"${v('name')}" would leave the plot: use a smaller size.`;
    case 'sameLine': return `"${v('name')}" would be drawn on top of "${v('other')}".`;
    case 'direction': return `The shift of "${v('name')}" goes ${v('dir')}, but the answer says otherwise: "${v('sentence')}".`;
    case 'presetBlocked': return `The preset "${v('preset')}" cannot be drawn with these curves: name its roles, or draw what it needs first (a shifted curve, a price line).`;
    case 'presetAmbiguous': return `The preset "${v('preset')}" could be read two ways here: name its roles.`;
    case 'noMove': return `"${v('a')}" and "${v('b')}" are on one spot: nothing to draw between them.`;
    default: return `This step could not be drawn (${note.code}).`;
  }
}

export function buildRepairRequest(first: CompletionRequest, reply: string, failed: readonly StepOutcome[]): CompletionRequest {
  const lines = failed.map((o) => `Step ${o.index + 1} (${o.step.op}): ${o.notes.map(noteForModel).join(' ')}`);
  return {
    ...first,
    turns: [
      ...first.turns,
      { role: 'assistant', content: reply },
      { role: 'user', content: `Some steps could not be drawn:\n${lines.join('\n')}\nReturn the whole reply again, fixed, in the same JSON shape. Keep the steps that worked.` },
    ],
  };
}

/** The estimate for one call (input from the prompt and payload, ~600 tokens out). */
export function diagramAnswerJob(payload: DrawAnswerPayload): CreditJob {
  return { inputTokens: textTokens(systemPrompt()) + textTokens(JSON.stringify(payload)), outputTokens: 600, feature: 'diagram.answer' };
}

// ── The reply ──────────────────────────────────────────────────────────────────

const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const pick = <T extends string>(v: unknown, values: readonly T[]): T | undefined => (values as readonly unknown[]).includes(v) ? (v as T) : undefined;
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : typeof v === 'string' && v ? [v] : []);

function stepOf(raw: unknown): Step | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const from = strings(r.from);
  const size = pick(r.size, ['small', 'medium', 'large'] as const) ?? 'medium';
  switch (r.op) {
    case 'shift': {
      const dir = pick(r.dir, ['right', 'left', 'up', 'down'] as const);
      if (!dir || !text(r.curve).trim()) return null;
      return { op: 'shift', curve: text(r.curve), dir, size, label: text(r.label), from };
    }
    case 'meet':
      if (!text(r.a).trim() || !text(r.b).trim()) return null;
      return { op: 'meet', a: text(r.a), b: text(r.b), label: text(r.label), xTick: text(r.xTick), yTick: text(r.yTick), from };
    case 'line': {
      const kind = pick(r.kind, ['level', 'vertical'] as const);
      const side = pick(r.side, ['through', 'above', 'below', 'left', 'right'] as const);
      if (!kind || !side || !text(r.of).trim()) return null;
      return { op: 'line', kind, side, of: text(r.of), size, label: text(r.label), from };
    }
    case 'shade': {
      const preset = pick(r.preset, STEP_PRESETS);
      if (!preset) return null;
      const rawRoles = (r.roles && typeof r.roles === 'object' ? r.roles : {}) as Record<string, unknown>;
      const roles: StepRoles = {};
      for (const key of ROLE_KEYS) if (text(rawRoles[key]).trim()) roles[key] = text(rawRoles[key]).trim();
      return { op: 'shade', preset, roles, label: text(r.label), labelZh: text(r.labelZh), from };
    }
    case 'bracket':
      if (!text(r.a).trim() || !text(r.b).trim()) return null;
      return { op: 'bracket', a: text(r.a), b: text(r.b), label: text(r.label), labelZh: text(r.labelZh), from };
    case 'change': {
      if (!text(r.a).trim() || !text(r.b).trim()) return null;
      const axes = (Array.isArray(r.axes) ? r.axes : []).filter((x): x is 'x' | 'y' => x === 'x' || x === 'y');
      return { op: 'change', a: text(r.a), b: text(r.b), axes: [...new Set(axes)], from };
    }
    case 'label':
      if (!text(r.of).trim() || !(text(r.label).trim() || text(r.labelZh).trim())) return null;
      return { op: 'label', of: text(r.of), label: text(r.label), labelZh: text(r.labelZh), from };
    default:
      return null;
  }
}

/** The reply as steps (unreadable steps dropped and counted), or null when it is not the JSON asked for. */
export function parseReply(raw: string): (AnswerReply & { dropped: number }) | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object' || !Array.isArray((data as { steps?: unknown }).steps)) return null;
  const rawSteps = (data as { steps: unknown[] }).steps.slice(0, 30);
  const steps = rawSteps.map(stepOf).filter((s): s is Step => s !== null);
  const skippedRaw = (data as { skipped?: unknown }).skipped;
  const skipped: Skipped[] = (Array.isArray(skippedRaw) ? skippedRaw : [])
    .map((s) => (s && typeof s === 'object' ? { from: text((s as Record<string, unknown>).from), why: text((s as Record<string, unknown>).why) } : null))
    .filter((s): s is Skipped => s !== null && Boolean(s.from || s.why));
  return { steps, skipped, dropped: rawSteps.length - steps.length };
}
