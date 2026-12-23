import { thinkingRoom } from '@/ai/providers';
import { IMAGE_TOKENS, textTokens, type CreditJob } from '@/ai/credits';
import type { ChatTurn, CompletionRequest, JsonSchema, ProviderPreset } from '@/ai/types';
import { DIAGRAM_SHAPE_HINT, DIAGRAM_SPEC_SCHEMA, parseSpec } from '@/diagramGen/schema';
import { fillMenus, PROMPT_PARTS as P } from '@/diagramGen/prompt';
import type { DiagramIssue, SpecText } from '@/diagramGen/types';
import { linesSummary } from './lines';
import { DRAWABLE, type Drawable, type RecreateInput, type RecreateReply } from './types';

/**
 * The one call (feature `diagram.recreate`). Its own system prompt (k-0670c, audit item 2):
 * diagramGen's drawing vocabulary, economics and label rules, shared part by part
 * (`src/diagramGen/prompt.ts:PROMPT_PARTS`), without the question task's rules that contradict
 * copying a printed figure (always a scene, Q1 tick numbering, a shift arrow on each shift,
 * agreeing with an answer key, every key present). The payload carries the question, the words
 * and lines the file printed in the picture, and the placement; the picture goes with the last
 * user turn, the whole page after it. Bump `PROMPT_VERSION` when the words change.
 */
export const PROMPT_VERSION = 'k0670c.1';

const INTRO = `You copy a figure printed in an HKDSE Economics paper as an editable diagram, in the black-and-white HKEAA style.
You are given the picture of the figure and the question it belongs to. Describe the figure as JSON in the shape below. Never draw pixels or coordinates: name the parts and the editor draws them.`;

const DECIDE = [
  'DECIDE',
  '- Copy the picture: the same kind of diagram, the same curves and shifts, every label as printed.',
  `${P.KIND_SCENE_LINE} Use a scene only when it draws this picture as printed (the same curves, regions and labels); otherwise compose the figure with kind "curves".`,
  P.KIND_CURVES_LINE,
  P.KIND_CHART_LINE,
  P.KIND_FLOW_LINE,
  P.KIND_LORENZ_LINE,
  P.KIND_TEMPLATE_LINE,
  '- kind "none": the picture is not a figure the vocabulary draws faithfully (see "drawable" below).',
].join('\n');

const RECREATE_RULES = `RECREATE (task "diagram-recreate")
- The attached picture IS a figure cut from a printed paper. Copy it: every curve and line it draws (a ray from the origin, a level, an unnamed line too), every label exactly as printed (curve names, point letters, ticks, area letters, axis titles, the title, lower or upper case as printed), the same shaded areas, numbers and categories. Add nothing the picture does not show; leave out nothing it shows.
- "pictureWords" (when given) are the words printed inside the picture, read from the file itself (or recognised from a scan): trust them over your reading of the picture. Every label among them is on your copy, spelt the same (D1 → D_1).
- "pictureLines" (when given) lists the lines the file itself draws in the picture (curves, slanted and level lines; not the axes or the guides): trust it over your reading of the picture. Your copy draws every one, in the same direction, a line from the origin from the origin.
- "page" (when "attached second"): the second picture is the whole page the figure was cut from, small, for context only: read a label the crop cut off, the question and its options, or a figure the scan blurred from it. Recreate only the figure in the first picture, never another figure on the page.
- "placement": use the one given. Never add the answer to a question's figure, and never take away what the picture shows.
- "question" is the question the picture belongs to: it says which labels matter and the paper's language. It is context, not the figure: draw the picture, not the question.
- "seen": every label, number and word printed on the picture, one per entry, as printed (subscripts as D_1, Q_{2}); [] for a picture with no words.
- "drawable": "yes" when the vocabulary above draws this figure faithfully. Otherwise kind "none" and drawable one of: photo (a photograph, cartoon or drawing of things), table (a table or a box of text drawn as a picture), text (only words or a formula), notEconomics (a map, a logo, a figure that is not an economics diagram), notSupported (an economics diagram the vocabulary cannot draw faithfully, such as AC/AVC/MC cost curves, an indifference map or a supply curve with a kink it has no recipe for). Never return a different diagram just to return one: a faithful "notSupported" is the right answer then.
- "arrows": the ids of the shifts whose arrow the picture draws beside the curve, and "axes" when it draws arrows along the axes from one equilibrium to the other; [] when it draws none. A shift not listed is drawn without an arrow.
- "what": a few words on what the picture is, in English (en) and Hong Kong Traditional Chinese (zh), whether drawn or not: "supply and demand with a price ceiling" / "供求圖：價格上限", "a photograph of a shop" / "商店照片".
- A scene prints only the parts you name in "labels": name every tick and point letter the picture prints (a part not named prints nothing), and give xAxis and yAxis as the picture titles its axes ("$", "Q").
- A price line drawn across the plot and named at its end ("Controlled rent", "Pw"): a level labelled with that name, style "line" when the picture draws it solid, "dashed" when dashed; its tick on the price axis is a point's yTick.
- A trade figure (ppfTrade): trade true only for a country whose CPF the picture draws; a country drawn as a PPF alone has trade false (two PPFs and no CPF: both false).
- An MCQ figure whose options name points, ticks or areas: set "asks" as for any question figure, so the editor can work the answer out from your copy.

Reply with compact JSON on one line, no indentation. Leave out every key you do not use (an empty list, an unused kind's object); "kind", "seen", "drawable", "arrows" and "what" are always present.`;

/** Recreate's own prompt: shared vocabulary, no question-task rules. */
export function systemPrompt(): string {
  return fillMenus(
    [
      INTRO,
      DECIDE,
      P.SCENE_SECTION,
      P.SCENES_SECTION,
      P.TWO_STATES_SECTION,
      P.MONOPOLY_SECTION,
      P.TRADE_SECTION,
      P.IMPORT_QUOTA_SECTION,
      P.FLOW_SECTION,
      P.LORENZ_SECTION,
      P.CURVES_SECTION,
      P.ECONOMICS_FACTS,
      P.LABELS_SECTION,
      P.TEMPLATES_SECTION,
      RECREATE_RULES,
    ].join('\n\n'),
  );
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

/** The most of the question sent: a long paper's question is cut to its stem and the picture's own part. */
export const QUESTION_LIMIT = 4000;

/**
 * The question as sent: whole when it fits; otherwise its opening (the stem), the picture's
 * own part whole, and only the first words of each other part (k-0670c: the 38 corpus pictures
 * over the limit are long Paper 2 questions, not merged ones).
 */
export function fitQuestion(question: string, part?: string, limit = QUESTION_LIMIT): string {
  const text = question.trim();
  if (text.length <= limit) return text;
  const lines = text.split('\n');
  const isPart = (l: string) => /^\((?:[a-h]|i{1,3}|iv|vi{0,3})\)/.test(l.trim());
  const first = lines.findIndex(isPart);
  const stem = (first < 0 ? lines : lines.slice(0, first)).join('\n');
  const own = part ? part.replace(/\(([ivx]+)\)$/, '') : '';
  const parts = first < 0 ? [] : lines.slice(first).map((l) => (own && l.trim().startsWith(own) ? l : l.length > 160 ? `${l.slice(0, 160)} […]` : l));
  const head = stem.length > limit / 2 ? `${stem.slice(0, limit / 2)} […]` : stem;
  return [head, ...parts].join('\n').slice(0, limit);
}

export function buildPayload(
  input: Pick<RecreateInput, 'sides' | 'placement' | 'question' | 'pictureWords' | 'pictureLines'> & { page?: unknown; part?: string },
): RecreatePayload {
  const words = input.pictureWords.map((w) => w.trim()).filter(Boolean).slice(0, 80);
  const lines = linesSummary(input.pictureLines);
  return {
    task: 'diagram-recreate',
    languages: input.sides.map((s) => (s === 'en' ? 'en' : 'zh')),
    placement: input.placement,
    question: fitQuestion(input.question, input.part),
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

const RECREATE_KEYS = {
  seen: { type: 'array', items: { type: 'string' } },
  drawable: { type: 'string', enum: [...DRAWABLE] },
  arrows: { type: 'array', items: { type: 'string' } },
  what: TEXT,
};

/**
 * diagramGen's spec plus what was read, whether it can be drawn, which shifts have arrows and
 * what it is. Compact (k-0670c, audit item 3): only "kind" and the recreate keys are required,
 * so an unused kind's object is left out; `parseSpec` gives every missing key its default.
 */
export const RECREATE_SCHEMA: JsonSchema = {
  ...DIAGRAM_SPEC_SCHEMA,
  properties: { ...(DIAGRAM_SPEC_SCHEMA.properties as Record<string, unknown>), ...RECREATE_KEYS },
  required: ['kind', 'seen', 'drawable', 'arrows', 'what'],
};

/** Every key required, for OpenAI's strict mode, which allows no optional key. */
export const RECREATE_SCHEMA_STRICT: JsonSchema = {
  ...RECREATE_SCHEMA,
  required: [...(DIAGRAM_SPEC_SCHEMA.required as string[]), 'seen', 'drawable', 'arrows', 'what'],
};

export const RECREATE_SHAPE_HINT = DIAGRAM_SHAPE_HINT.replace('changeArrows, asks, chart, scene, lorenz, flow', 'changeArrows, asks, chart, scene, lorenz, flow, seen, drawable, arrows, what');

/** Room for the spec, plus a thinking allowance. */
export function maxOutputTokens(preset: ProviderPreset): number {
  const thinking = thinkingRoom(preset, 4096);
  return Math.min(preset.outputCap, 3500 + thinking);
}

export function buildRequest(payload: RecreatePayload, preset: ProviderPreset, signal: AbortSignal): CompletionRequest {
  return {
    system: systemPrompt(),
    turns: [{ role: 'user', content: JSON.stringify(payload) }],
    schema: preset.structured === 'json_schema' ? RECREATE_SCHEMA_STRICT : RECREATE_SCHEMA,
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
      content: `Your copy of the picture has these problems:\n${problems.join('\n')}\nLook at the picture again and return the whole corrected JSON. Copy the picture; if the vocabulary cannot draw it faithfully, say so with "drawable".`,
    },
  ];
  return { ...first, turns };
}

/** A reply cut off at the output limit is asked for once more, compact (k-0670c: it used to be an error). */
export function buildRetryRequest(first: CompletionRequest): CompletionRequest {
  const turns: ChatTurn[] = [
    ...first.turns.slice(0, -1),
    { ...first.turns[first.turns.length - 1], content: `${first.turns[first.turns.length - 1].content}\n\nYour last reply was cut off before it ended. Reply with compact JSON, leaving out every key you do not use.` },
  ];
  return { ...first, turns };
}

/** About one picture in three needs the repair turn (k-0670 live: 4 of 12). */
export const REPAIR_SHARE = 0.35;

/**
 * The estimate for a picture, uncached: the prompt, the reply's schema (Gemini counts it), the
 * payload and the pictures in; ~1,500 tokens out (the spec and Gemini's thinking); plus the
 * repair turn's share. Live run (k-0670): ~23k tokens in a call, 37 credits cold, 8–21 cached.
 */
export function recreateJob(payload: RecreatePayload): CreditJob {
  const text = textTokens(systemPrompt()) + textTokens(JSON.stringify(RECREATE_SCHEMA)) + textTokens(JSON.stringify(payload));
  // Gemini counted ~1.3× the 4-characters-a-token guess for this JSON-heavy prompt (23k against 17.8k).
  const input = Math.ceil(text * 1.3) + IMAGE_TOKENS * (payload.page ? 2 : 1);
  const output = 1500;
  // The repair turn resends the conversation and the issues, about one picture in three (k-0670c, audit).
  return { inputTokens: Math.ceil(input + REPAIR_SHARE * (input + output + 300)), outputTokens: Math.ceil(output * (1 + REPAIR_SHARE)), feature: 'diagram.recreate' };
}

// ── The reply ──────────────────────────────────────────────────────────────────

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Which arrows the picture draws: shift ids (and "axes"); a reply from before k-0670c said true (all) or false (none). */
function arrowsOf(v: unknown): RecreateReply['arrows'] {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean);
  return v === false ? [] : 'all';
}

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
    reply: { seen, drawable: drawn ? 'yes' : drawable === 'yes' ? 'notSupported' : drawable, arrows: arrowsOf(raw.arrows), what, spec: drawn ? parsed.spec : null },
    issues: parsed.issues,
  };
}
