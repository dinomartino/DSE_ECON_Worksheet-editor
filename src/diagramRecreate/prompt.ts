import { IMAGE_TOKENS, textTokens, type CreditJob } from '@/ai/credits';
import type { ChatTurn, CompletionRequest, JsonSchema, ProviderPreset } from '@/ai/types';
import { DIAGRAM_SHAPE_HINT, DIAGRAM_SPEC_SCHEMA, parseSpec } from '@/diagramGen/schema';
import { systemPrompt as diagramSystemPrompt } from '@/diagramGen/prompt';
import type { DiagramIssue, SpecText } from '@/diagramGen/types';
import { linesSummary } from './lines';
import { DRAWABLE, type Drawable, type RecreateInput, type RecreateReply } from './types';

/**
 * The one call (feature `diagram.recreate`): diagramGen's own system prompt (its vocabulary,
 * economics and label rules), then the RECREATE rules below; the payload carries the
 * question, the words the PDF printed in the picture, and the placement; the picture goes
 * with the last user turn. Bump `PROMPT_VERSION` when the words change.
 */
export const PROMPT_VERSION = 'k0670b.1';

const RECREATE_RULES = `RECREATE (task "diagram-recreate")
- The attached picture IS a figure cut from a printed paper. Redraw it with the vocabulary above as an editable copy of the SAME figure: the same kind of diagram, the same curves with the same slopes and shifts, every label exactly as printed (curve names, point letters, ticks, area letters, axis titles, the title), the same shaded areas, numbers and categories. Add nothing the picture does not show; leave out nothing it shows. This overrides "draw only what the question gives": the picture is what is printed.
- "pictureWords" (when given) are the words printed inside the picture, read from the file itself: trust them over your reading of the picture. Every label among them is on your copy, spelt the same (D1 → D_1).
- "pictureLines" (when given) lists the lines the file itself draws in the picture (curves, slanted and level lines; not the axes or the guides): trust it over your reading of the picture. Your copy draws every one, in the same direction, a line from the origin from the origin. A line drawn on the picture with no name is still drawn (a ray from the origin, a level line).
- "page" (when "attached second"): the second picture is the whole page the figure was cut from, small, for context only: read a label the crop cut off, the question and its options, or a figure the scan blurred from it. Recreate only the figure in the first picture, never another figure on the page.
- "placement": use the one given. Never add the answer to a question's figure, and never take away what the picture shows.
- "question" is the question the picture belongs to: it says which labels matter and the paper's language. It is context, not the figure: draw the picture, not the question.
- "seen": every label, number and word printed on the picture, one per entry, as printed (subscripts as D_1, Q_{2}); [] for a picture with no words.
- "drawable": "yes" when the vocabulary above draws this figure faithfully. Otherwise kind "none", every other key empty, and drawable one of: photo (a photograph, cartoon or drawing of things), table (a table or a box of text drawn as a picture), text (only words or a formula), notEconomics (a map, a logo, a figure that is not an economics diagram), notSupported (an economics diagram the vocabulary cannot draw faithfully, such as AC/AVC/MC cost curves, an indifference map or a supply curve with a kink it has no recipe for). Never return a different diagram just to return one: a faithful "notSupported" is the right answer then.
- "arrows": true when the picture draws any arrow (a shift arrow beside a curve, arrows along the axes), false when it has none: the editor then leaves out the arrows it adds to shifts.
- "what": a few words on what the picture is, in English (en) and Hong Kong Traditional Chinese (zh), whether drawn or not: "supply and demand with a price ceiling" / "供求圖：價格上限", "a photograph of a shop" / "商店照片".
- An MCQ figure whose options name points, ticks or areas: set "asks" as for any question figure, so the editor can work the answer out from your copy.`;

export function systemPrompt(): string {
  return `${diagramSystemPrompt()}\n\n${RECREATE_RULES}`;
}

export interface RecreatePayload {
  task: 'diagram-recreate';
  languages: string[];
  placement: 'question' | 'answer';
  question: string;
  pictureWords?: string[];
  /** What the file draws in the picture (k-0670b): `linesSummary`. */
  pictureLines?: string;
  picture: 'attached';
  /** The whole page goes as a second picture (k-0670b). */
  page?: 'attached second: context only, recreate only the cropped figure';
}

export function buildPayload(input: Pick<RecreateInput, 'sides' | 'placement' | 'question' | 'pictureWords' | 'pictureLines'> & { page?: unknown }): RecreatePayload {
  const words = input.pictureWords.map((w) => w.trim()).filter(Boolean).slice(0, 80);
  const lines = linesSummary(input.pictureLines);
  return {
    task: 'diagram-recreate',
    languages: input.sides.map((s) => (s === 'en' ? 'en' : 'zh')),
    placement: input.placement,
    question: input.question.trim().slice(0, 4000),
    ...(words.length ? { pictureWords: words } : {}),
    ...(lines ? { pictureLines: lines } : {}),
    picture: 'attached',
    ...(input.page ? { page: 'attached second: context only, recreate only the cropped figure' as const } : {}),
  };
}

const TEXT: JsonSchema = {
  type: 'object',
  properties: { en: { type: 'string' }, zh: { type: 'string' } },
  required: ['en', 'zh'],
  additionalProperties: false,
};

/** diagramGen's spec plus what was read, whether it can be drawn, and what it is. */
export const RECREATE_SCHEMA: JsonSchema = {
  ...DIAGRAM_SPEC_SCHEMA,
  properties: {
    ...(DIAGRAM_SPEC_SCHEMA.properties as Record<string, unknown>),
    seen: { type: 'array', items: { type: 'string' } },
    drawable: { type: 'string', enum: [...DRAWABLE] },
    arrows: { type: 'boolean' },
    what: TEXT,
  },
  required: [...(DIAGRAM_SPEC_SCHEMA.required as string[]), 'seen', 'drawable', 'arrows', 'what'],
};

export const RECREATE_SHAPE_HINT = DIAGRAM_SHAPE_HINT.replace('changeArrows, asks, chart, scene, lorenz, flow', 'changeArrows, asks, chart, scene, lorenz, flow, seen, drawable, arrows, what');

/** Room for the spec, plus a thinking allowance on Gemini. */
export function maxOutputTokens(preset: ProviderPreset): number {
  const thinking = preset.family === 'gemini' ? 4096 : 0;
  return Math.min(preset.outputCap, 3500 + thinking);
}

export function buildRequest(payload: RecreatePayload, preset: ProviderPreset, signal: AbortSignal): CompletionRequest {
  return {
    system: systemPrompt(),
    turns: [{ role: 'user', content: JSON.stringify(payload) }],
    schema: RECREATE_SCHEMA,
    shapeHint: RECREATE_SHAPE_HINT,
    maxOutputTokens: maxOutputTokens(preset),
    feature: 'diagram.recreate',
    signal,
  };
}

/** The repair turn: the first reply, then what failed, asking for the whole reply again. */
export function buildRepairRequest(first: CompletionRequest, reply: string, issues: readonly DiagramIssue[]): CompletionRequest {
  const problems = issues.filter((i) => i.level === 'error').map((i) => `- ${i.text}`);
  const turns: ChatTurn[] = [
    ...first.turns,
    { role: 'assistant', content: reply },
    {
      role: 'user',
      content: `Your copy of the picture has these problems:\n${problems.join('\n')}\nLook at the picture again and return the whole corrected JSON, every key present. Copy the picture; if the vocabulary cannot draw it faithfully, say so with "drawable".`,
    },
  ];
  return { ...first, turns };
}

/**
 * The estimate for one call, uncached: the prompt, the reply's schema (Gemini counts it), the
 * payload and the picture in; ~1,500 tokens out (the spec and Gemini's thinking). Live run
 * (k-0670): ~23k tokens in a call, 37 credits cold, 8–21 with the prompt cached.
 */
export function recreateJob(payload: RecreatePayload): CreditJob {
  const text = textTokens(systemPrompt()) + textTokens(JSON.stringify(RECREATE_SCHEMA)) + textTokens(JSON.stringify(payload));
  // Gemini counted ~1.3× the 4-characters-a-token guess for this JSON-heavy prompt (23k against 17.8k).
  const input = Math.ceil(text * 1.3) + IMAGE_TOKENS * (payload.page ? 2 : 1);
  return { inputTokens: input, outputTokens: 1500, feature: 'diagram.recreate' };
}

// ── The reply ──────────────────────────────────────────────────────────────────

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The reply read, never throwing; null when it is not a JSON object at all. */
export function parseReply(reply: string): { reply: RecreateReply; issues: DiagramIssue[] } | null {
  const parsed = parseSpec(reply);
  if (!parsed) return null;
  let raw: Record<string, unknown> = {};
  try {
    const value: unknown = JSON.parse(reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1));
    if (value && typeof value === 'object' && !Array.isArray(value)) raw = value as Record<string, unknown>;
  } catch {
    // parseSpec read it, so this does not happen; the defaults stand.
  }
  const seen = Array.isArray(raw.seen) ? raw.seen.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean).slice(0, 80) : [];
  const drawable: Drawable = (DRAWABLE as readonly unknown[]).includes(raw.drawable) ? (raw.drawable as Drawable) : parsed.spec.kind === 'none' ? 'notSupported' : 'yes';
  const whatRaw = raw.what && typeof raw.what === 'object' ? (raw.what as Record<string, unknown>) : {};
  const what: SpecText = { en: str(whatRaw.en).trim().slice(0, 120), zh: str(whatRaw.zh).trim().slice(0, 60) };
  const drawn = drawable === 'yes' && parsed.spec.kind !== 'none';
  return {
    reply: { seen, drawable: drawn ? 'yes' : drawable === 'yes' ? 'notSupported' : drawable, arrows: raw.arrows !== false, what, spec: drawn ? parsed.spec : null },
    issues: parsed.issues,
  };
}
