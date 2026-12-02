import { aiErrorInfo, mapThrown } from '@/ai/errors';
import { supportsImages } from '@/ai/providers';
import type { AiClient, CompletionRequest, CompletionResult, ProviderPreset } from '@/ai/types';
import { blockOf, evaluateSpec, languageOf } from '@/diagramGen/run';
import type { DiagramIssue } from '@/diagramGen/types';
import { checkLines, checkWords } from './check';
import { buildPayload, buildRepairRequest, buildRequest, parseReply } from './prompt';
import type { LineCheck, RecreateInput, RecreateIssue, RecreateOutcome, RecreateReply } from './types';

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
}

const errors = (issues: readonly DiagramIssue[]) => issues.filter((i) => i.level === 'error').length;

/** A reply checked end to end: compiled at the picture's width, diagramGen's checks, then the picture's words and lines. */
export function checkReply(text: string, input: RecreateInput): Checked | null {
  const parsed = parseReply(text);
  if (!parsed) return null;
  const { reply } = parsed;
  if (!reply.spec) return { reply, issues: [], block: null, lines: { state: input.pictureLines ? 'noLines' : 'notPdf' } };
  const spec = { ...reply.spec, placement: input.placement };
  // The drawing's own checks only (it compiles, nothing on one spot, names by their curves,
  // nothing cut off). Not diagramGen's question checks: they take the question's words as
  // the truth and drop letters the words never name, where here the picture is the truth
  // and its words are checked below.
  const evaluated = evaluateSpec(spec, { sides: input.sides, key: '', question: '', widthPx: input.widthPx }, parsed.issues);
  const issues: RecreateIssue[] = [...evaluated.issues];
  const diagram = evaluated.compiled.diagram;
  // A picture with no arrows gets none: code adds one to every shift (live run: three copies had arrows their pictures did not).
  if (diagram && !reply.arrows) diagram.arrows = [];
  let lines: LineCheck = { state: input.pictureLines ? 'noLines' : 'notPdf' };
  if (diagram) {
    const language = languageOf(input.sides);
    issues.push(...checkWords(diagram, input.pictureWords, reply.seen, language));
    const checked = checkLines(diagram, input.pictureLines, language, input.widthPx);
    issues.push(...checked.issues);
    lines = checked.lines;
  }
  return { reply: { ...reply, spec }, issues, block: blockOf(evaluated, input.sides, input.widthPx), lines };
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
  const ask = async (req: CompletionRequest): Promise<{ text: string } | { error: ReturnType<typeof aiErrorInfo> }> => {
    try {
      const res = await call(req);
      if (res.finish === 'length') return { error: aiErrorInfo('truncated', provider) };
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

  const drawnButWrong = best?.reply.spec && (!best.block || errors(best.issues) > 0);
  if (!best || drawnButWrong) {
    const issues = best?.issues.length ? best.issues : [{ level: 'error' as const, code: best ? 'diagram.empty' : 'spec.json', text: best ? 'Nothing could be drawn from that spec.' : 'The reply was not the JSON object asked for.' }];
    const second = await ask(buildRepairRequest(first, got.text, issues));
    if (signal.aborted) return { kind: 'error', error: aiErrorInfo('cancelled', provider), ...withCharge() };
    if ('error' in second) {
      if (!best) return { kind: 'error', error: second.error, ...withCharge() };
    } else {
      const again = checkReply(second.text, input);
      const kept = better(best, again);
      repaired = kept !== best;
      best = kept;
    }
  }
  if (!best) return { kind: 'error', error: aiErrorInfo('badOutput', provider), ...withCharge() };
  if (!best.reply.spec) return { kind: 'notDrawable', reply: best.reply, calls, ...withCharge() };
  if (!best.block) return { kind: 'empty', reply: best.reply, issues: best.issues, calls, ...withCharge() };
  const status = errors(best.issues) ? 'failed' : best.issues.length ? 'look' : 'ok';
  return { kind: 'drawn', status, block: best.block, spec: best.reply.spec, issues: best.issues, lines: best.lines, reply: best.reply, calls, repaired, ...withCharge() };
}
