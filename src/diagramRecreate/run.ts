import { aiErrorInfo, mapThrown } from '@/ai/errors';
import { supportsImages } from '@/ai/providers';
import type { AiClient, CompletionRequest, CompletionResult, ProviderPreset } from '@/ai/types';
import { checkLayout } from '@/diagramGen/layoutCheck';
import { blockOf, evaluateSpec, languageOf } from '@/diagramGen/run';
import { sceneDefOf } from '@/diagramGen/stageCatalogue';
import { phrase } from '@/diagramGen/text';
import type { DiagramIssue, DiagramSpec } from '@/diagramGen/types';
import { checkLines, checkWords } from './check';
import { buildPayload, buildRepairRequest, buildRequest, buildRetryRequest, parseReply } from './prompt';
import type { LineCheck, RecreateInput, SecondLook, RecreateIssue, RecreateOutcome, RecreateReply } from './types';

/**
 * One request with the picture, the checks, at most one repair turn when a check fails (as
 * the studio's diagram maker), and the better of the two replies. Never rejects; honours the
 * signal. Nothing here touches the document: the outcome is a proposal.
 */

export interface RecreateDeps {
  client: AiClient;
  preset: ProviderPreset;
}

interface Checked {
  reply: RecreateReply;
  issues: RecreateIssue[];
  block: ReturnType<typeof blockOf>;
  lines: LineCheck;
  /** The wider width the copy took so its names fit (k-0670e); absent: the picture's own. */
  widened?: number;
}

/**
 * diagramGen checks about what a question should show, not whether a copy matches its picture:
 * a picture that marks no equilibrium has none to copy (and one that does prints its letter, which
 * the word check holds the copy to); a chart's unit, or a control set where it does not bind, is
 * the paper's choice (k-0670d/e samples: these flagged right copies only).
 */
const NOT_FOR_COPIES: ReadonlySet<string> = new Set(['eq.none', 'chart.unit', 'level.nonbinding']);

/**
 * The widths a copy may take when its names do not fit at the picture's (k-0670e): labels keep
 * their type size, so a narrow picture's copy (a median 344 px, some under 200) prints names into
 * each other or off its edge. Never narrower than the picture; at most the widest here.
 */
export const WIDER_STEPS = [320, 360, 400, 440, 480] as const;

const errors = (issues: readonly DiagramIssue[]) => issues.filter((i) => i.level === 'error').length;
const hasLayout = (issues: readonly DiagramIssue[]) => issues.some((i) => i.code.startsWith('layout.'));

/**
 * A copy prints what its picture prints: a scene part the model did not name (a tick, a point
 * letter the catalogue prints by default) is left unlabelled, so no Pm, Qm or C_A appears that
 * the picture does not have (k-0670e); a name the picture has and the copy lacks is the word
 * check's to find. Curves keep their catalogue names, and a tick its number: that comes from the
 * reply's own values (a PPF's intercepts, read off the picture), so it is the picture's.
 */
function copyOfPicture(spec: DiagramSpec): DiagramSpec {
  if (spec.kind !== 'scene' || !spec.scene) return spec;
  const def = sceneDefOf(spec.scene);
  if (!def) return spec;
  const named = new Set(spec.scene.labels.map((l) => l.part.trim()));
  const unnamed = def.parts.filter((p) => p.kind !== 'curve' && !named.has(p.id) && !/^\d+(?:\.\d+)?$/.test(p.label)).map((p) => ({ part: p.id, label: '' }));
  return unnamed.length ? { ...spec, scene: { ...spec.scene, labels: [...spec.scene.labels, ...unnamed] } } : spec;
}

/** A reply checked end to end: compiled at the picture's width (or the first wider step its names fit), diagramGen's drawing checks, then the picture's words and lines. */
export function checkReply(text: string, input: RecreateInput): Checked | null {
  const parsed = parseReply(text);
  if (!parsed) return null;
  const { reply } = parsed;
  if (!reply.spec) return { reply, issues: [], block: null, lines: { state: input.pictureLines ? 'noLines' : 'notPdf' } };
  const spec = copyOfPicture({ ...reply.spec, placement: input.placement });
  const at = checkAt(reply, spec, parsed.issues, input, input.widthPx);
  if (!at.block || !hasLayout(at.issues)) return at;
  for (const width of WIDER_STEPS) {
    if (width <= input.widthPx) continue;
    const wider = checkAt(reply, spec, parsed.issues, input, width);
    if (wider.block && !hasLayout(wider.issues) && errors(wider.issues) <= errors(at.issues)) return { ...wider, widened: width };
  }
  return at;
}

function checkAt(reply: RecreateReply, spec: DiagramSpec, parseIssues: DiagramIssue[], input: RecreateInput, widthPx: number): Checked {
  // The drawing's own checks only (it compiles, nothing on one spot, names by their curves,
  // nothing cut off). Not diagramGen's question checks: they take the question's words as
  // the truth and drop letters the words never name, where here the picture is the truth
  // and its words are checked below.
  const evaluated = evaluateSpec(spec, { sides: input.sides, key: '', question: '', widthPx }, parseIssues);
  const diagram = evaluated.compiled.diagram;
  // A curve the picture has none of is checked against its lines, when the PDF drew them (an empty
  // pair of axes to draw on is a picture too: k-0670e). A scan's copy still needs one.
  let issues: RecreateIssue[] = evaluated.issues.filter((i) => !NOT_FOR_COPIES.has(i.code) && !(i.code === 'curve.none' && input.pictureLines));
  let relayout = false;
  // A scene's axes say what the picture's say ("$", "Q"), as a template's already do (k-0670e).
  if (diagram && spec.kind === 'scene') {
    const x = phrase(spec.xAxis);
    const y = phrase(spec.yAxis);
    if (x) diagram.x = { ...diagram.x, title: x };
    if (y) diagram.y = { ...diagram.y, title: y };
    relayout = !!(x || y);
  }
  // Only the arrows the picture draws: code adds one to every shift (k-0670 live run: three copies
  // had arrows their pictures did not). Per shift since k-0670c, and the layout checked again
  // after, so no finding is about an arrow that is gone.
  if (diagram && reply.arrows !== 'all') {
    const wanted = new Set(reply.arrows.map((id) => evaluated.compiled.curveIds.get(id) ?? id));
    const keep = diagram.arrows.filter((a) => (a.follows ? wanted.has(a.follows) : wanted.has('axes')));
    if (keep.length !== diagram.arrows.length) {
      diagram.arrows = keep;
      issues = issues.filter((i) => i.code !== 'shift.arrow');
      relayout = true;
    }
  }
  if (diagram && relayout) {
    issues = issues.filter((i) => !i.code.startsWith('layout.'));
    issues.push(...checkLayout(diagram, widthPx, input.sides));
  }
  let lines: LineCheck = { state: input.pictureLines ? 'noLines' : 'notPdf' };
  if (diagram) {
    const language = languageOf(input.sides);
    // A PDF's own words are clean (it has lines, empty or not); a scan's are recognised (k-0670c).
    issues.push(...checkWords(diagram, input.pictureWords, reply.seen, language, { clean: input.pictureLines !== undefined }));
    const checked = checkLines(diagram, input.pictureLines, language, widthPx);
    issues.push(...checked.issues);
    lines = checked.lines;
  }
  return { reply: { ...reply, spec }, issues, block: blockOf(evaluated, input.sides, widthPx), lines };
}

/** Which of two checked replies to keep: one that draws over one that does not, then fewer errors. */
function better(a: Checked | null, b: Checked | null): Checked | null {
  if (!a) return b;
  if (!b) return a;
  if (Boolean(a.block) !== Boolean(b.block)) return a.block ? a : b;
  return errors(b.issues) < errors(a.issues) ? b : a;
}

export async function recreateDiagram(input: RecreateInput, deps: RecreateDeps, signal: AbortSignal): Promise<RecreateOutcome> {
  const { client, preset } = deps;
  const provider = preset.id;
  // The picture is the whole input: a provider that cannot see it cannot do this.
  if (!supportsImages(preset)) return { kind: 'noVision' };
  let charged = 0;
  let calls = 0;
  const call = async (req: CompletionRequest): Promise<CompletionResult> => {
    calls += 1;
    // The whole page, when there is one, goes after the picture: context only (k-0670b).
    const res = await client.complete({ ...req, images: input.page ? [input.image, input.page] : [input.image] });
    if (typeof res.charged === 'number') charged += res.charged;
    return res;
  };
  const withCharge = () => (charged ? { charged } : {});
  const ask = async (req: CompletionRequest, retried = false): Promise<{ text: string } | { error: ReturnType<typeof aiErrorInfo> }> => {
    try {
      const res = await call(req);
      // Cut off at the output limit: asked once more, compact (k-0670c: it used to end the run).
      if (res.finish === 'length') return retried || signal.aborted ? { error: aiErrorInfo('truncated', provider) } : ask(buildRetryRequest(req), true);
      if (res.finish === 'safety') return { error: aiErrorInfo('safety', provider) };
      return { text: res.text };
    } catch (error) {
      return { error: mapThrown(provider, error, signal.aborted ? 'user' : null) };
    }
  };

  const first = buildRequest(buildPayload(input), preset, signal);
  const got = await ask(first);
  if ('error' in got) return { kind: 'error', error: got.error, ...withCharge() };
  if (signal.aborted) return { kind: 'error', error: aiErrorInfo('cancelled', provider), ...withCharge() };
  let best = checkReply(got.text, input);
  let repaired = false;
  let refusal: SecondLook | undefined;

  const drawnButWrong = best?.reply.spec && (!best.block || errors(best.issues) > 0);
  if (!best || drawnButWrong) {
    const issues = best?.issues.length ? best.issues : [{ level: 'error' as const, code: best ? 'diagram.empty' : 'spec.json', text: best ? 'Nothing could be drawn from that spec.' : 'The reply was not the JSON object asked for.' }];
    const second = await ask(buildRepairRequest(first, got.text, issues));
    if (signal.aborted) return { kind: 'error', error: aiErrorInfo('cancelled', provider), ...withCharge() };
    if ('error' in second) {
      if (!best) return { kind: 'error', error: second.error, ...withCharge() };
    } else {
      const again = checkReply(second.text, input);
      // An honest refusal on a second look is kept to show beside the failed copy (k-0670c, audit: it was thrown away).
      if (best?.block && again && !again.reply.spec && again.reply.drawable !== 'yes') refusal = { drawable: again.reply.drawable, what: again.reply.what };
      const kept = better(best, again);
      repaired = kept !== best;
      best = kept;
    }
  }
  if (!best) return { kind: 'error', error: aiErrorInfo('badOutput', provider), ...withCharge() };
  if (!best.reply.spec) return { kind: 'notDrawable', reply: best.reply, calls, ...withCharge() };
  if (!best.block) return { kind: 'empty', reply: best.reply, issues: best.issues, calls, ...withCharge() };
  const status = errors(best.issues) ? 'failed' : best.issues.length ? 'look' : 'ok';
  return {
    kind: 'drawn',
    status,
    block: best.block,
    spec: best.reply.spec,
    issues: best.issues,
    lines: best.lines,
    reply: best.reply,
    calls,
    repaired,
    ...(best.widened ? { widened: best.widened } : {}),
    ...(refusal ? { refusal } : {}),
    ...withCharge(),
  };
}
