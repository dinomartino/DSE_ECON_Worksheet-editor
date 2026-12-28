import { aiErrorInfo, mapThrown } from '@/ai/errors';
import { supportsImages, supportsStreaming } from '@/ai/providers';
import { AiError, isAiError, type AiErrorInfo, type AiClient, type CompletionRequest, type CompletionResult } from '@/ai/types';
import type { McqDraft } from '@/generate/types';
import { toRuns } from '@/generate/validate';
import { plain } from '@/model/text';
import type { Side } from '@/model/textSlots';
import { makeBrief, referenceMode, type Brief } from './brief';
import { partialDrafts } from './partial';
import { lintBatch } from './lint';
import { withItsCopies, type CorpusDoc } from './nearCopy';
import {
  buildSolveRequest,
  buildWriteRequest,
  emptyJob,
  type DraftText,
  type SolveItem,
  type WriteJob,
} from './prompt';
import { corpusDocOfDraft, corpusDocOfSource, referenceFor } from './source';
import { gapParams, referenceGap, type ReferenceGap } from './referenceShape';
import type { DiagramGenInput, DiagramSpec, SolvedKey } from '@/diagramGen/types';
import { figureWords } from '@/diagramGen/words';
import type { FigureAsk, FigureAt } from '@/diagramGen/figureAt';
import type { CheckRow, DraftChange, DraftDiagram, DraftDiagramSet, Finding, Refinement, Stage, StudioEvent, SolveResult, StudioDeps, StudioDraft, StudioOutcome, StudioRequest, Usage } from './types';
import { MAX_NOTE_CHARS } from './types';
import { keepNote, keeps, unasked, type KeepScope } from './keep';
import { TURN_PARTS } from './understand';
import { cleanMcq, localChecks, parseWriteReply, statusOf, type CheckContext, type RawDraft } from './validate';

/**
 * One click → checked drafts, in at most five requests: write; one rewrite of drafts that
 * failed a hard local check; the blind solve of what is left; one rewrite of drafts the
 * solver disagreed with; its solve. Nothing is ever repaired by hand: a draft that still
 * fails is reported, never inserted. Pure over injected deps (like `src/generate/run.ts`):
 * never rejects, honours the signal, and never touches a paper.
 */

export type { Stage } from './types';

export interface RunHooks {
  signal: AbortSignal;
  /** `done` of `total` requests; `total` grows when a rewrite is needed. */
  progress?: (done: number, total: number, stage: Stage) => void;
  /** What the run shows as it works (streamed words, checked drafts, figures; `StudioEvent`). Absent = none, and no stream is asked for. */
  onEvent?: (event: StudioEvent) => void;
}

/** Changes the teacher asks of one draft, or drafts to differ from (the ones already on the sheet). */
export interface RunOptions {
  avoid?: readonly StudioDraft[];
  /** `only` (k-0964 C): what the change may touch; the rest is checked to stay word for word, and asked for once more if not. */
  rewrite?: { how: 'harder' | 'easier' | 'change'; target: StudioDraft; note?: string; only?: KeepScope };
  /**
   * The figure to start from (k-0534): `keep` = the spec a follow-up already edited, used as
   * it is when the new words fit it (no request); `base` = the replaced draft's figure, a
   * starting point the diagram maker may change.
   */
  figure?: { spec: DiagramSpec; mode: 'keep' | 'base' };
  /** A several-figure draft's figures to start from (k-0545: Harder, Easier, Another), by place. */
  figureSet?: { bases: Array<{ at: FigureAt; spec: DiagramSpec }> };
}

export const emptyUsage = (): Usage => ({ requests: 0, input: 0, output: 0, thinking: 0, ms: 0 });

let counter = 0;
const newId = () => `d${(counter += 1)}`;

interface Slot {
  id: string;
  draft: McqDraft;
  angle: string;
  changes: DraftChange[];
  attempt: 1 | 2;
  checks: CheckRow[];
  solve?: SolveResult;
  diagram?: DraftDiagram;
  /** The writer's note to the diagram maker; '' = no figure; undefined = an older reply that did not say. */
  figure?: string;
  /** Several figures asked for (k-0545), and what was drawn for them in one request. */
  figureSet?: FigureAsk[];
  diagramSet?: DraftDiagramSet;
}

type Asked = { ok: true; text: string; model: string } | { ok: false; error: AiErrorInfo };

const LETTERS = 'ABCD';
const letter = (index: number) => LETTERS[index] ?? '?';

const textOf = (slot: Slot | StudioDraft): DraftText => {
  const d = 'draft' in slot ? slot.draft : slot;
  const figure = slot.figure;
  const figureSet = slot.figureSet;
  return { stem: d.stem, statements: d.statements, options: d.options, answer: d.answerIndex, explanation: d.explanation, ...(figure ? { figure } : {}), ...(figureSet?.length ? { figureSet } : {}) };
};

/** The way a hard finding reads to the model: an instruction, in English whatever the paper's language. */
function problemOf(findings: readonly Finding[]): string {
  const parts = findings.map((f) => {
    if (f.id === 'copy.close') {
      return f.params?.verbatim
        ? 'It repeats a long passage of an existing question word for word. Write it again with new wording, a new context and different numbers.'
        : `It is too close to an existing question (${f.params?.percent ?? '?'}% of its wording is shared). Write it again with new wording, a new context and different numbers.`;
    }
    if (f.id === 'shape.optionCount') return `It has ${f.params?.count} options; it needs exactly 4.`;
    if (f.id === 'shape.keyRange') return '"answer" must be 0, 1, 2 or 3.';
    if (f.id === 'shape.optionsSame') return 'Two options say the same thing.';
    if (f.id === 'shape.tableRagged') return 'Its table has rows with different numbers of cells. Give every line the same number of cells; an empty top-left corner is an empty first cell (start the heading line with " | ").';
    if (f.id === 'shape.notCombination') return 'Its options do not combine its statements as "(1) and (2) only" does.';
    if (f.id === 'shape.statementCount') return 'A combination item has two to four statements.';
    if (f.id === 'shape.narrates')
      return `Its stem describes the diagram in words ("${f.params?.words ?? ''}"). An HKDSE stem only refers to the diagram ("Refer to the following diagram.") and states the situation; put what to draw in "figure" and keep the same options and key.`;
    if (f.id === 'shape.figuresSame') return `Its diagrams ${f.params?.a ?? ''} and ${f.params?.b ?? ''} came out the same. Write each "figures" note so it says plainly how that line differs from the others (where it starts, how it rises, where it levels off).`;
    if (f.id === 'shape.figureFailed') return 'Its diagram could not be drawn to match it. Keep the question, and write its "figures" note again so it says exactly which point each label marks and which label is the key.';
    if (f.id === 'shape.figureSet') {
      const p = f.params?.problem;
      return p === 'optionsAll'
        ? 'Some options have a diagram and some do not: give all four options A to D a figure, or none.'
        : p === 'gridStatements'
          ? 'A grid of diagrams (1)–(4) is labelled like statements: drop the statements, the diagrams are the items.'
          : p === 'gridNamed'
            ? 'The question names a diagram the grid does not have: name only (1) to the last cell.'
            : 'The grid of diagrams must be 2 to 4 cells numbered "(1)", "(2)", … in order.';
    }
    return 'It does not meet the format.';
  });
  return [...new Set(parts)].join(' ');
}

/** A client that adds every reply's tokens to `usage` (the diagram requests count like the rest). */
function countingClient(client: AiClient, usage: Usage): AiClient {
  return {
    listModels: (s) => client.listModels(s),
    complete: async (req) => {
      const res = await client.complete(req);
      usage.requests += 1;
      usage.input += res.usage?.input ?? 0;
      usage.output += res.usage?.output ?? 0;
      usage.thinking += res.usage?.thinking ?? 0;
      usage.ms += res.ms;
      return res;
    },
  };
}

/**
 * A run stops asking once the provider has taken too long (k-1039): the first timeout answers
 * every later request of the run too, with nothing sent. So a stream that timed out is never
 * asked for again as a whole reply, and drafts already written are given back as they stand.
 * Asking again is the teacher's (Try again).
 */
function stopAfterTimeout(client: AiClient): { client: AiClient; timedOut(): AiErrorInfo | undefined } {
  let timedOut: AiErrorInfo | undefined;
  const guarded = async <T,>(ask: () => Promise<T>): Promise<T> => {
    if (timedOut) throw new AiError(timedOut);
    try {
      return await ask();
    } catch (error) {
      if (isAiError(error) && error.info.kind === 'timeout') timedOut = error.info;
      throw error;
    }
  };
  const stream = client.stream?.bind(client);
  return {
    client: { ...client, complete: (req) => guarded(() => client.complete(req)), ...(stream ? { stream: (req, onText) => guarded(() => stream(req, onText)) } : {}) },
    timedOut: () => timedOut,
  };
}

/** The diagram issues that say the words are wrong about an area, not the figure (k-0600 follow-up). */
const CLAIM_CODES = new Set(['area.claim', 'area.statement']);
const claimIssues = (d: DraftDiagram | undefined) => (d && !d.edited ? d.issues.filter((i) => CLAIM_CODES.has(i.code)) : []);

/**
 * What the explanation or a statement says an area is, against the market on the drawing, on the
 * key's row (k-0600 follow-up): a statement the key treats wrongly is a red warning; an
 * explanation that misnames an area is one to read. Replaces the row's earlier verdict on it.
 */
export function applyAreaClaims(slot: { checks: CheckRow[]; diagram?: DraftDiagram }): void {
  const key = slot.checks.find((c) => c.id === 'key');
  if (!key) return;
  key.findings = key.findings.filter((f) => f.id !== 'key.areaClaim');
  const codes = new Set(claimIssues(slot.diagram).map((i) => i.code));
  const kinds = [codes.has('area.statement') ? 'statement' : '', codes.has('area.claim') ? 'explanation' : ''].filter(Boolean);
  for (const kind of kinds) key.findings.push({ id: 'key.areaClaim', params: { kind } });
  if (kinds.includes('statement')) key.state = 'fail';
  else if (kinds.length && (key.state === 'pass' || key.state === 'skipped')) key.state = 'look';
  else if (!kinds.length && !key.findings.length && key.state !== 'skipped') key.state = 'pass';
}

/** What the diagram maker reads of a draft: the question in one language (labels are the same in both), its key, the writer's note. */
function diagramInput(d: McqDraft, sides: readonly Side[], figure?: string): DiagramGenInput {
  const side: Side = sides.includes('en') ? 'en' : 'zh';
  const pick = (t: { en: string; zh: string }) => t[side] || t[side === 'en' ? 'zh' : 'en'];
  const question = [pick(d.stem), ...d.statements.map((t, i) => `(${i + 1}) ${pick(t)}`), ...d.options.map((t, i) => `${letter(i)}. ${pick(t)}`)].filter(Boolean).join('\n');
  const key = `Correct answer: ${letter(d.answerIndex)}. ${pick(d.options[d.answerIndex] ?? { en: '', zh: '' })}\n${pick(d.explanation)}`.trim();
  return {
    question,
    key,
    sides,
    ...(figure ? { figure } : {}),
    mcq: { stem: pick(d.stem), statements: d.statements.map(pick), options: d.options.map(pick), answer: d.answerIndex },
  };
}

/**
 * k-0544 step 7: a draft written close to a reference whose form the writer cannot follow yet
 * (several stem diagrams, a diagram or table under every option; `referenceShape.ts`) says so
 * on its format row (a "check this", not a failure), and the run says so once. Pattern mode
 * only: draft n follows example n. Added at the end, so it never asks for a rewrite.
 */
function markReferenceGaps(slots: Slot[], brief: Brief, notes: Finding[]): void {
  // A Twin set's draft follows its one original too (k-0983).
  const mode = referenceMode(brief.request);
  if (mode !== 'pattern' && mode !== 'numbers' && mode !== 'twin') return;
  const examples = brief.request.examples;
  if (!examples.length) return;
  let first: ReferenceGap | undefined;
  slots.forEach((slot, index) => {
    const gap = referenceGap(examples[index % examples.length]);
    // k-0545: a grid or option diagrams are written now; only what the draft did not follow is a gap.
    const set = slot.figureSet ?? [];
    const followsGrid = gap && gap.pictures >= 2 && set.filter((f) => /^\([1-4]\)$/.test(f.at)).length >= 2;
    const followsOptions = gap?.optionPictures && set.filter((f) => /^[A-D]$/.test(f.at)).length === 4;
    if (!gap || ((gap.pictures < 2 || followsGrid) && (!gap.optionPictures || followsOptions) && !gap.optionTables)) return;
    first ??= gap;
    const shape = slot.checks.find((c) => c.id === 'shape');
    if (!shape || shape.findings.some((f) => f.id === 'shape.referenceForm')) return;
    shape.findings = [...shape.findings, { id: 'shape.referenceForm', params: gapParams(gap) }];
    if (shape.state === 'pass') shape.state = 'look';
  });
  if (first && !notes.some((n) => n.id === 'run.referenceShape')) notes.push({ id: 'run.referenceShape', params: gapParams(first) });
}

/** A diagram outcome as the draft keeps it: the block, the spec a follow-up edits, and the figure in words for the blind solve. */
function figureOf(out: { status: DraftDiagram['status']; block: DraftDiagram['block']; spec: DiagramSpec; issues: DraftDiagram['issues']; solved: SolvedKey | null; imageSkipped?: boolean }): DraftDiagram {
  return {
    status: out.status,
    block: out.block,
    placement: out.block ? out.spec.placement : null,
    issues: out.issues,
    spec: out.spec,
    ...(out.block ? { figureWords: figureWords(out.spec, out.block.diagram) } : {}),
    ...(out.solved ? { solved: out.solved } : {}),
    ...(out.imageSkipped ? { imageSkipped: true } : {}),
  };
}

export async function writeDrafts(
  request: StudioRequest,
  deps: StudioDeps,
  hooks: RunHooks,
  opts: RunOptions = {},
): Promise<StudioOutcome> {
  const usage = emptyUsage();
  const provider = deps.preset.id;
  const { client, timedOut } = stopAfterTimeout(deps.client);
  const made = makeBrief(request, deps.random);
  if ('error' in made) return { ok: false, error: aiErrorInfo('badRequest', provider), usage };
  const brief: Brief = made;
  const { sides } = brief.request;
  const { signal } = hooks;
  let model = '';
  let total = 2;
  let done = 0;
  const step = (stage: Stage) => {
    hooks.progress?.(done, total, stage);
    emit({ type: 'stage', stage });
  };

  const account = (res: CompletionResult): Asked => {
    usage.requests += 1;
    usage.input += res.usage?.input ?? 0;
    usage.output += res.usage?.output ?? 0;
    usage.thinking += res.usage?.thinking ?? 0;
    usage.ms += res.ms;
    done += 1;
    if (typeof res.text !== 'string') return { ok: false, error: aiErrorInfo('badOutput', provider) };
    if (res.finish === 'length') return { ok: false, error: aiErrorInfo('truncated', provider) };
    if (res.finish === 'safety') return { ok: false, error: aiErrorInfo('safety', provider) };
    return { ok: true, text: res.text, model: res.model };
  };

  const ask = async (req: CompletionRequest): Promise<Asked> => {
    try {
      return account(await client.complete(req));
    } catch (error) {
      return { ok: false, error: mapThrown(provider, error, signal.aborted ? 'user' : null) };
    }
  };

  /** Streams only when someone listens, the provider streams and the client can; stream trouble that is not fatal falls back to the whole reply only while none of it has arrived: a reply cut off part-way may be charged, so asking again is the teacher's Try again (k-1132). Never after a timeout (`stopAfterTimeout`). */
  const canStream = Boolean(hooks.onEvent && client.stream && supportsStreaming(deps.preset));
  const askStreamed = async (req: CompletionRequest, onText: (reply: string) => void): Promise<Asked> => {
    let arrived = false;
    try {
      return account(
        await client.stream!(req, (reply) => {
          arrived ||= reply !== '';
          onText(reply);
        }),
      );
    } catch (error) {
      const info = mapThrown(provider, error, signal.aborted ? 'user' : null);
      if (info.fatal || signal.aborted || info.kind === 'cancelled' || info.cutOff || arrived) return { ok: false, error: info };
      return ask(req);
    }
  };

  const emit = (event: StudioEvent) => {
    try {
      hooks.onEvent?.(event);
    } catch {
      // A listener that throws must not take the run down.
    }
  };
  const draftOf = (s: Slot): StudioDraft => ({ id: s.id, draft: s.draft, angle: s.angle, changes: s.changes, attempt: s.attempt, checks: s.checks, ...(s.solve ? { solve: s.solve } : {}), ...(s.diagram ? { diagram: s.diagram } : {}), ...(s.figure ? { figure: s.figure } : {}), ...(s.figureSet?.length ? { figureSet: s.figureSet } : {}), ...(s.diagramSet ? { diagramSet: s.diagramSet } : {}), status: statusOf(s.checks) });
  const emitDrafts = (all: readonly Slot[]) => all.forEach((s, index) => emit({ type: 'draft', index, draft: draftOf(s) }));

  // What a draft must not copy: the examples, and the drafts already on the sheet.
  // Close to each picked example on purpose (strict mode): those are left out of the limit, not compared with.
  // The same question with new figures (u-e05m) repeats its example's words, so also every copy of
  // it (the teacher's, an accepted earlier version) and the other drafts made from it.
  const repeats = referenceMode(brief.request) === 'numbers';
  const picked = repeats || referenceMode(brief.request) === 'pattern' ? brief.request.examples.map(corpusDocOfSource) : [];
  const exempt: CorpusDoc[] = repeats ? withItsCopies(picked, deps.corpus) : picked;
  const baseExtra: CorpusDoc[] = [
    ...(exempt.length ? [] : brief.request.examples.map(corpusDocOfSource)),
    ...(repeats ? [] : (opts.avoid ?? []).map((d) => corpusDocOfDraft(d.id, d.draft))),
  ];
  /** Whether a draft gets a diagram request: diagrams on, and the writer asked for one (an older reply that did not say: always, as before k-0534). */
  const wantsFigure = (slot: Slot) => Boolean(deps.diagrams) && !slot.figureSet?.length && (slot.figure === undefined || slot.figure.length > 0);
  const wantsSet = (slot: Slot) => Boolean(deps.diagrams) && Boolean(slot.figureSet?.length);
  const assess = (raw: RawDraft, accepted: readonly CorpusDoc[], attempt: 1 | 2): Slot => {
    const draft = cleanMcq(raw.draft, sides);
    const figure = deps.diagrams ? raw.figure : undefined;
    const figureSet = deps.diagrams && raw.figureSet?.length ? raw.figureSet : undefined;
    const ctx: CheckContext = { sides, keyPoint: brief.keyPoint.code, asked: brief.request.shape, glossary: deps.glossary, corpus: deps.corpus, extra: [...baseExtra, ...accepted], exempt, figure: Boolean(figure), ...(figureSet ? { figureSet } : {}) };
    const id = newId();
    return { id, draft, angle: raw.angle, changes: raw.changes, attempt, checks: localChecks(draft, ctx), ...(figure !== undefined ? { figure } : {}), ...(figureSet ? { figureSet } : {}) };
  };
  const hardFailed = (slot: Slot) => slot.checks.some((c) => c.state === 'fail');
  const failingFindings = (slot: Slot) => slot.checks.filter((c) => c.state === 'fail').flatMap((c) => c.findings);
  const acceptedDocs = (slots: readonly Slot[]) => repeats ? [] : slots.filter((s) => !hardFailed(s)).map((s) => corpusDocOfDraft(s.id, s.draft));

  /** Assess a batch in order: each draft is compared with the ones before it. */
  const assessAll = (raws: readonly RawDraft[], attempt: 1 | 2, before: readonly Slot[] = []): Slot[] => {
    const out: Slot[] = [];
    for (const raw of raws) out.push(assess(raw, [...acceptedDocs(before), ...acceptedDocs(out)], attempt));
    return out;
  };

  const write = async (job: WriteJob, stage: Stage = 'write', slotOf: (k: number) => number = (k) => k): Promise<{ ok: true; drafts: RawDraft[] } | { ok: false; error: AiErrorInfo }> => {
    step(stage);
    const attempt: 1 | 2 = stage === 'write' ? 1 : 2;
    const request = buildWriteRequest(brief, job, deps.glossary, deps.preset, signal);
    emit({ type: 'write', mode: canStream ? 'streamed' : 'whole', attempt });
    // Words go out as they arrive: only a draft whose text changed since the last event.
    const sent = new Map<number, string>();
    const show = (text: string, finished: boolean) => {
      for (const partial of partialDrafts(text, finished)) {
        const key = JSON.stringify([partial.stem, partial.statements, partial.options, partial.answer, partial.explanation, partial.angle, partial.complete]);
        if (sent.get(partial.index) === key) continue;
        sent.set(partial.index, key);
        emit({ type: 'text', index: slotOf(partial.index), draft: { ...partial, index: slotOf(partial.index) }, attempt });
      }
    };
    const got = canStream ? await askStreamed(request, (reply) => show(reply, false)) : await ask(request);
    if (!got.ok) return got;
    if (!model) model = got.model;
    show(got.text, true);
    const parsed = parseWriteReply(got.text);
    if (!parsed) return { ok: false, error: aiErrorInfo('badOutput', provider) };
    return { ok: true, drafts: parsed };
  };

  /** The figure for one draft: its words, its key, the writer's note and the reference's figure. Never throws; a failed request is a `failed` figure. */
  const diagramFor = async (slot: Slot, index: number): Promise<DraftDiagram> => {
    const { generateDiagram, evaluateSpec, blockOf } = await import('@/diagramGen');
    const input = diagramInput(slot.draft, sides, slot.figure);
    // A follow-up's edited figure stands as it is when the new words fit it: no request.
    if (opts.figure?.mode === 'keep') {
      const kept = evaluateSpec(opts.figure.spec, input);
      if (!kept.issues.some((i) => i.level === 'error')) {
        return figureOf({ status: kept.issues.length ? 'look' : 'ok', block: blockOf(kept, sides), spec: kept.spec, issues: kept.issues, solved: kept.solved });
      }
    }
    const vision = supportsImages(deps.preset);
    try {
      const out = await generateDiagram(
        { ...input, reference: referenceFor(brief.request.examples, index, vision), ...(opts.figure ? { base: opts.figure.spec } : {}) },
        { client: countingClient(client, usage), preset: deps.preset, ...(vision ? { completeWithImages: (req, images) => countingClient(client, usage).complete({ ...req, images }) } : {}) },
        signal,
      );
      if (!out.ok) return { status: 'failed', block: null, placement: null, issues: [], error: out.error };
      return figureOf(out);
    } catch {
      return { status: 'failed', block: null, placement: null, issues: [], error: aiErrorInfo('badOutput', provider) };
    }
  };

  /**
   * A draft's several figures in ONE request (k-0545: a grid "(1)"–"(4)", option diagrams).
   * Never throws; a failed request leaves every figure `failed`. `bases`: the replaced draft's
   * figures (Harder, Easier, Another), a starting point.
   */
  const diagramSetFor = async (slot: Slot, index: number): Promise<DraftDiagramSet> => {
    const asked = slot.figureSet ?? [];
    const failedAll = (error?: AiErrorInfo): DraftDiagramSet => ({
      figures: asked.map((f) => ({ status: 'failed', block: null, placement: null, issues: [], at: f.at })),
      issues: [],
      ...(error ? { error } : {}),
    });
    try {
      const { generateDiagrams } = await import('@/diagramGen');
      const vision = supportsImages(deps.preset);
      const { figure: _note, ...input } = diagramInput(slot.draft, sides);
      void _note;
      const bases = (opts.figureSet?.bases ?? []).filter((b) => asked.some((f) => f.at === b.at));
      const out = await generateDiagrams(
        { ...input, figures: asked, reference: referenceFor(brief.request.examples, index, vision), ...(bases.length ? { bases } : {}) },
        { client: countingClient(client, usage), preset: deps.preset, ...(vision ? { completeWithImages: (req, images) => countingClient(client, usage).complete({ ...req, images }) } : {}) },
        signal,
      );
      if (!out.ok) return failedAll(out.error);
      return {
        figures: out.figures.map((f) => ({ ...figureOf({ status: f.status, block: f.block, spec: f.spec, issues: f.issues, solved: null, imageSkipped: out.imageSkipped }), at: f.at })),
        issues: out.issues,
        ...(out.solved ? { solved: out.solved } : {}),
      };
    } catch {
      return failedAll(aiErrorInfo('badOutput', provider));
    }
  };

  /** Figures for these drafts, one request each (a draft's several figures too), in order, each shown as it lands. A draft whose writer asked for a figure and got none is warned. */
  const drawFigures = async (which: ReadonlyArray<{ slot: Slot; index: number }>): Promise<boolean> => {
    const needing = which.filter(({ slot }) => wantsFigure(slot) || wantsSet(slot));
    if (!needing.length) return true;
    total += needing.length;
    step('diagram');
    for (const { slot, index } of needing) {
      if (signal.aborted) return false;
      emit({ type: 'diagram', index, state: 'working' });
      if (wantsSet(slot)) slot.diagramSet = await diagramSetFor(slot, index);
      else slot.diagram = await diagramFor(slot, index);
      // k-0554: two option diagrams (or grid cells) drawn alike leave the question with no answer: a red warning.
      const same = slot.diagramSet?.issues.find((i) => i.code === 'set.same' && i.at?.length === 2);
      if (same) {
        const shape = slot.checks.find((c) => c.id === 'shape');
        if (shape && !shape.findings.some((f) => f.id === 'shape.figuresSame')) {
          shape.findings = [...shape.findings, { id: 'shape.figuresSame', params: { a: same.at![0], b: same.at![1] } }];
          shape.state = 'fail';
        }
      }
      const missing = slot.diagramSet ? slot.diagramSet.figures.some((f) => !f.block) : Boolean(slot.figure && slot.diagram && !slot.diagram.block);
      if (missing) {
        const shape = slot.checks.find((c) => c.id === 'shape');
        if (shape && !shape.findings.some((f) => f.id === 'shape.figureFailed')) {
          shape.findings = [...shape.findings, { id: 'shape.figureFailed' }];
          shape.state = 'fail';
        }
      }
      done += 1;
      hooks.progress?.(done, total, 'diagram');
      emit({ type: 'draft', index, draft: draftOf(slot) });
      emit({ type: 'diagram', index, state: 'done' });
    }
    return true;
  };

  // 1. Write.
  const job: WriteJob = {
    ...emptyJob(brief),
    ...(deps.diagrams ? { figures: true } : {}),
    avoid: (opts.avoid ?? []).map(textOf),
    ...(opts.rewrite ? { rewrite: { how: opts.rewrite.how, draft: textOf(opts.rewrite.target), ...(opts.rewrite.note ? { note: opts.rewrite.note } : {}), ...(opts.rewrite.only ? { only: opts.rewrite.only } : {}) } } : {}),
  };
  const first = await write(job);
  if (!first.ok) return { ok: false, error: first.error, usage };
  const wanted = opts.rewrite ? 1 : brief.request.count;
  const slots = assessAll(first.drafts.slice(0, wanted), 1);
  emitDrafts(slots);

  // 1b. A change of some parts only (k-0964 C): anything else it moved is asked for once more,
  // word for word. The version with less moved stands; what still moved, the card names.
  const keep = opts.rewrite?.only;
  const kept = opts.rewrite?.target.draft;
  const moved = slots[0] && kept && keeps(keep) ? unasked(kept, slots[0].draft, sides, keep) : [];
  if (moved.length && job.rewrite && kept && !signal.aborted) {
    total += 1;
    const again = await write({ ...job, rewrite: { ...job.rewrite, note: [job.rewrite.note, keepNote(moved)].filter(Boolean).join('\n') } }, 'rewrite');
    const next = again.ok && again.drafts[0] ? assess(again.drafts[0], [], 2) : undefined;
    if (next && unasked(kept, next.draft, sides, keep).length < moved.length) {
      slots[0] = next;
      emitDrafts(slots);
    }
  }

  const notes: Finding[] = [];
  const finish = (): StudioOutcome => {
    markReferenceGaps(slots, brief, notes);
    const drafts: StudioDraft[] = slots.map(draftOf);
    // Every draft is shown, a warned one too (k-0531): fewer only when the model wrote fewer.
    if (drafts.length < wanted) notes.push({ id: 'run.fewer', params: { asked: wanted, got: drafts.length } });
    notes.push(...lintBatch(drafts.map((d) => d.draft.answerIndex)));
    const late = timedOut();
    return { ok: true, drafts, notes, model, usage, ...(late ? { timedOut: late } : {}) };
  };
  const stopped = () => {
    notes.push({ id: 'run.stopped' });
    return finish();
  };
  if (signal.aborted) return stopped();

  // 2. One rewrite of drafts that failed a hard local check (a copy, a broken shape).
  const failedAt = slots.flatMap((s, i) => (hardFailed(s) ? [i] : []));
  if (failedAt.length && !opts.rewrite) {
    total += 1;
    const redo = failedAt.map((i) => ({ problem: problemOf(failingFindings(slots[i])), draft: textOf(slots[i]) }));
    const again = await write({ ...job, count: redo.length, keys: failedAt.map((i) => brief.keys[i] ?? 0), redo }, 'rewrite', (k) => failedAt[k] ?? k);
    if (again.ok) {
      failedAt.forEach((at, k) => {
        const replacement = again.drafts[k];
        if (!replacement) return;
        const next = assess(replacement, acceptedDocs(slots.filter((_, j) => j !== at)), 2);
        // The new draft stands even when it fails too: its own findings are the latest.
        slots[at] = next;
      });
      emitDrafts(slots);
    }
    if (signal.aborted) return stopped();
  }

  // 3. A figure for each draft that asks for one (k-0534: before the solve, which reads it; no request for a draft without one).
  if (!(await drawFigures(slots.map((slot, index) => ({ slot, index }))))) return stopped();

  // 4. The blind solve of every draft (a warned one too: the teacher may still use it, k-0531).
  const solveSide: Side = sides.includes('en') ? 'en' : 'zh';
  const solveOf = async (which: ReadonlyArray<{ slot: Slot; at: number }>): Promise<Map<string, SolveResult> | AiErrorInfo> => {
    step('solve');
    const items: SolveItem[] = which.map(({ slot: s, at }) => {
      const concept = conceptFor(at);
      return {
        id: s.id,
        stem: s.draft.stem[solveSide] || s.draft.stem[solveSide === 'en' ? 'zh' : 'en'],
        statements: s.draft.statements.map((t) => t[solveSide] || t[solveSide === 'en' ? 'zh' : 'en']),
        options: s.draft.options.map((t) => t[solveSide] || t[solveSide === 'en' ? 'zh' : 'en']),
        ...solveFigures(s),
        ...(concept ? { concept } : {}),
      };
    });
    const got = await ask(buildSolveRequest(items, solveSide, deps.preset, signal));
    if (!got.ok) return got.error;
    return parseSolveReply(got.text) ?? aiErrorInfo('badOutput', provider);
  };
  /**
   * What the blind solve reads of a draft's figures (k-0545): one figure as before; several,
   * each after its label ("(1) …"), and an option's own figure as that option's words.
   */
  const solveFigures = (s: Slot): Partial<Pick<SolveItem, 'figure' | 'options'>> => {
    if (!s.diagramSet) return s.diagram?.figureWords ? { figure: s.diagram.figureWords } : {};
    const words = (at: string) => s.diagramSet!.figures.find((f) => f.at === at)?.figureWords ?? '';
    const options = s.draft.options.map((t, i) => {
      const own = t[solveSide] || t[solveSide === 'en' ? 'zh' : 'en'];
      const drawn = words(LETTERS[i]);
      return drawn ? [own, `[its diagram] ${drawn}`].filter(Boolean).join(' ') : own;
    });
    const stem = s.diagramSet.figures.filter((f) => f.at && !/^[A-D]$/.test(f.at) && f.figureWords).map((f) => (f.at === 'stem' ? f.figureWords! : `${f.at} ${f.figureWords}`));
    return { options, ...(stem.length ? { figure: stem.join('\n') } : {}) };
  };
  const applySolve = (slot: Slot, at: number, result: SolveResult | undefined) => {
    applyTopic(slot, at, result);
    const key = slot.checks.find((c) => c.id === 'key');
    if (!key) return;
    if (!result) {
      key.state = 'skipped';
      key.findings = [];
      delete slot.solve;
      applyAreaClaims(slot);
      return;
    }
    slot.solve = result;
    const findings: Finding[] = [];
    if (result.answer !== slot.draft.answerIndex) findings.push({ id: 'key.differs', params: { solver: letter(result.answer), key: letter(slot.draft.answerIndex) } });
    else if (result.ambiguous) findings.push({ id: 'key.ambiguous' });
    key.findings = findings;
    key.state = findings.length ? 'look' : 'pass';
    applyAreaClaims(slot);
  };

  /**
   * The idea draft `at` must test, for the blind solve to compare with (k-0554): the request's
   * concept (step 1 read it from the teacher's words or reference), else, for a draft written
   * close to the teacher's own reference with no words of theirs, that reference's question.
   * Undefined = no topic check (no reference of the teacher's, or words that may ask for another idea).
   */
  const conceptFor = (at: number): string | undefined => {
    const concept = brief.request.concept;
    if (concept) return concept[solveSide] || concept[solveSide === 'en' ? 'zh' : 'en'];
    const examples = brief.request.examples;
    const mode = referenceMode(brief.request);
    if ((mode !== 'pattern' && mode !== 'numbers' && mode !== 'twin') || !examples.length || brief.request.note) return undefined;
    const ex = examples[at % examples.length];
    const pick = (t: { en: string; zh: string }) => t[solveSide] || t[solveSide === 'en' ? 'zh' : 'en'];
    const words = [pick(ex.stem), ...ex.statements.map(pick), ...ex.options.map(pick)].filter((t) => t && t !== '[picture]').join(' / ');
    return words ? `the same idea as this past question: ${words.slice(0, 500)}` : undefined;
  };
  const offTopic = (s: Slot) => s.checks.some((c) => c.id === 'topic' && c.state === 'fail');
  const topicProblem = (s: Slot): string => {
    const tests = s.solve?.tests ? ` (it tests ${s.solve.tests})` : '';
    const concept = brief.request.concept?.en || brief.request.concept?.zh;
    return concept
      ? `It does not test the concept it must test${tests}. Write it again so that it tests exactly this: ${concept}. Keep the example's pattern; change only the scenario, wording and numbers.`
      : `It does not test the same concept as the example it follows${tests}. Write it again on exactly the idea that example asks about; change only the scenario, wording and numbers.`;
  };
  /** The concept row (k-0554), right after the key's, on a draft that had a concept to keep. */
  const applyTopic = (slot: Slot, at: number, result: SolveResult | undefined) => {
    if (!conceptFor(at)) return;
    const concept = brief.request.concept;
    const row: CheckRow =
      result?.onTopic === false
        ? { id: 'topic', state: 'fail', findings: [{ id: 'topic.off', params: { tests: result.tests ?? '', conceptEn: concept?.en ?? '', conceptZh: concept?.zh ?? '' } }] }
        : result?.onTopic === true
          ? { id: 'topic', state: 'pass', findings: [] }
          : { id: 'topic', state: 'skipped', findings: [{ id: 'topic.notChecked' }] };
    const others = slot.checks.filter((c) => c.id !== 'topic');
    const keyAt = others.findIndex((c) => c.id === 'key');
    slot.checks = [...others.slice(0, keyAt + 1), row, ...others.slice(keyAt + 1)];
  };

  const standing = [...slots];
  if (standing.length) {
    const solved = await solveOf(standing.map((slot, at) => ({ slot, at })));
    if (solved instanceof Map) standing.forEach((s, at) => applySolve(s, at, solved.get(s.id)));
    else {
      standing.forEach((s, at) => applyTopic(s, at, undefined));
      standing.forEach((s) => applyAreaClaims(s));
      if (!signal.aborted) notes.push({ id: 'run.keyNotChecked', params: { message: solved.message } });
    }
    emitDrafts(slots);
    if (signal.aborted) return stopped();

    // 5. One rewrite of drafts whose key the solver disagreed with, or that left their concept (k-0554), their figures, and their solve.
    const keyOff = (s: Slot) => Boolean(s.solve && s.solve.answer !== s.draft.answerIndex);
    // k-0600 follow-up: words that misname an area on the figure are rewritten too (the figure stays the plan).
    const claimOff = (s: Slot) => claimIssues(s.diagram).length > 0;
    const differing = solved instanceof Map ? standing.filter((s) => keyOff(s) || offTopic(s) || claimOff(s)) : standing.filter(claimOff);
    if (differing.length && !opts.rewrite) {
      total += 2;
      const redo = differing.map((s) => ({
        problem: [
          offTopic(s) ? topicProblem(s) : '',
          keyOff(s)
            ? `A student solving it from the text alone chose option ${letter(s.solve!.answer)}, but you marked option ${letter(s.draft.answerIndex)}. Their working: ${plain(toRuns(s.solve!.working)).slice(0, 300)} Make exactly one option correct and the others clearly wrong.`
            : '',
          claimOff(s) ? `On its diagram: ${claimIssues(s.diagram).map((i) => i.text).join(' ')}`.slice(0, 900) : '',
        ].filter(Boolean).join(' '),
        draft: textOf(s),
      }));
      const again = await write({ ...job, count: redo.length, keys: differing.map((s) => brief.keys[slots.indexOf(s)] ?? 0), redo }, 'rewrite', (k) => (differing[k] ? slots.indexOf(differing[k]) : k));
      if (again.ok) {
        const replaced: Array<{ at: number; slot: Slot }> = [];
        differing.forEach((s, k) => {
          const replacement = again.drafts[k];
          if (!replacement) return;
          const at = slots.indexOf(s);
          const next = assess(replacement, acceptedDocs(slots.filter((_, j) => j !== at)), 2);
          // A replacement stands only if it passes the hard checks; else the original stays, flagged.
          if (!hardFailed(next)) replaced.push({ at, slot: next });
        });
        if (replaced.length && !signal.aborted) {
          if (!(await drawFigures(replaced.map(({ at, slot }) => ({ slot, index: at }))))) return stopped();
          const solvedAgain = await solveOf(replaced.map(({ slot, at }) => ({ slot, at })));
          for (const { at, slot } of replaced) {
            if (solvedAgain instanceof Map) applySolve(slot, at, solvedAgain.get(slot.id));
            else {
              applyTopic(slot, at, undefined);
              applyAreaClaims(slot);
            }
            slots[at] = slot;
          }
        } else {
          for (const { at, slot } of replaced) slots[at] = slot;
        }
        emitDrafts(slots);
      }
      if (signal.aborted) return stopped();
    }
  }

  return finish();
}

/** The solver's replies by draft id; an entry with no usable answer is left out. */
export function parseSolveReply(text: string): Map<string, SolveResult> | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  let parsed: { answers?: unknown };
  try {
    parsed = JSON.parse(text.slice(start, end + 1)) as { answers?: unknown };
  } catch {
    return null;
  }
  if (!Array.isArray(parsed.answers)) return null;
  const out = new Map<string, SolveResult>();
  for (const entry of parsed.answers) {
    const e = (entry ?? {}) as { id?: unknown; answer?: unknown; working?: unknown; ambiguous?: unknown; tests?: unknown; onTopic?: unknown };
    if (typeof e.id !== 'string' || typeof e.answer !== 'number' || !Number.isInteger(e.answer) || e.answer < 0 || e.answer > 3) continue;
    const tests = typeof e.tests === 'string' ? e.tests.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
    out.set(e.id, {
      answer: e.answer,
      working: typeof e.working === 'string' ? e.working.trim().slice(0, 1500) : '',
      ambiguous: e.ambiguous === true,
      ...(tests ? { tests } : {}),
      ...(typeof e.onTopic === 'boolean' ? { onTopic: e.onTopic } : {}),
    });
  }
  return out;
}

/**
 * A change to one draft: Harder, Easier, or the Change line rewrite it in place (the same
 * checks run on the new one); Another writes one more beside the drafts already there.
 * The outcome's `drafts` holds the one new draft.
 */
export function refine(
  request: StudioRequest,
  target: StudioDraft,
  refinement: Refinement,
  others: readonly StudioDraft[],
  deps: StudioDeps,
  hooks: RunHooks,
): Promise<StudioOutcome> {
  // A draft with a figure keeps it as the starting point: its spec, not a new drawing (k-0534).
  const spec = deps.diagrams ? target.diagram?.spec : undefined;
  // What the words touch (k-0535's `parts`): absent = unknown. A change that touches the
  // diagram, or may, edits its spec; one that touches only the words keeps the figure when the
  // new words still fit it.
  const parts = refinement.kind === 'change' ? refinement.parts : undefined;
  // k-0964 C: a change of named parts keeps the rest word for word (absent parts = no check).
  const only: { only?: KeepScope } = refinement.kind === 'change' && parts?.length ? { only: { parts: TURN_PARTS.filter((p) => parts.includes(p)), ...(refinement.options?.length ? { options: refinement.options } : {}) } } : {};
  // A figure the teacher redrew by hand (k-0530) is not its spec any more: a change of the words
  // only keeps that drawing as it is, and asks for no new one. (A change of the diagram itself
  // starts from the spec; the hand-drawn version stays in the draft's version list.)
  const handDrawn = target.diagram?.edited && target.diagram.block ? target.diagram : undefined;
  if (handDrawn && refinement.kind === 'change' && parts && !parts.includes('diagram')) {
    return writeDrafts({ ...request, count: 1 }, { ...deps, diagrams: false }, hooks, { avoid: others, rewrite: { how: 'change', target, note: refinement.text.trim().slice(0, MAX_NOTE_CHARS), ...only } }).then((out) =>
      out.ok ? { ...out, drafts: out.drafts.map((d) => ({ ...d, diagram: handDrawn })) } : out,
    );
  }
  if (refinement.kind === 'change' && spec && (!parts || parts.includes('diagram'))) return changeWithFigure(request, target, refinement.text, spec, others, deps, hooks);
  // Several figures (k-0545): a change of the words only keeps them all as they are (no request
  // for figures); anything else redraws them in one request, from the old ones as a start.
  const set = deps.diagrams ? target.diagramSet : undefined;
  if (set && refinement.kind === 'change' && parts && !parts.includes('diagram')) {
    return writeDrafts({ ...request, count: 1 }, { ...deps, diagrams: false }, hooks, { avoid: others, rewrite: { how: 'change', target, note: refinement.text.trim().slice(0, MAX_NOTE_CHARS), ...only } }).then((out) =>
      out.ok ? { ...out, drafts: out.drafts.map((d) => ({ ...d, ...(target.figureSet ? { figureSet: target.figureSet } : {}), diagramSet: set })) } : out,
    );
  }
  const bases = set?.figures.flatMap((f) => (f.spec && f.at ? [{ at: f.at, spec: f.spec }] : [])) ?? [];
  const figure = spec
    ? { figure: { spec, mode: refinement.kind === 'change' ? ('keep' as const) : ('base' as const) } }
    : bases.length
      ? { figureSet: { bases } }
      : {};
  if (refinement.kind === 'another') {
    return writeDrafts({ ...request, count: 1, ...(refinement.level ? { level: refinement.level } : {}) }, deps, hooks, { avoid: [target, ...others], ...figure });
  }
  const how = refinement.kind === 'change' ? 'change' : refinement.kind;
  return writeDrafts(
    { ...request, count: 1, level: refinement.kind === 'harder' ? 'harder' : refinement.kind === 'easier' ? 'easier' : request.level },
    deps,
    hooks,
    { avoid: others, rewrite: { how, target, ...(refinement.kind === 'change' ? { note: refinement.text.trim().slice(0, MAX_NOTE_CHARS), ...only } : {}) }, ...figure },
  );
}

/**
 * A change in words to a draft with a figure (k-0534): "label Q1 and Q3", "move P1 up",
 * "make it a floor". One request edits the figure's spec and says whether the question's
 * words must change. When they need not, the draft's words stay exactly as they were and only
 * the figure is replaced (no text is rewritten to describe the figure). When they must (a
 * new policy, or the edit moved the answer), the writer rewrites the draft with that note and
 * the edited figure is kept if it fits the new words. The same checks run either way.
 */
async function changeWithFigure(
  request: StudioRequest,
  target: StudioDraft,
  note: string,
  spec: DiagramSpec,
  others: readonly StudioDraft[],
  deps: StudioDeps,
  hooks: RunHooks,
): Promise<StudioOutcome> {
  const usage = emptyUsage();
  const { client, timedOut } = stopAfterTimeout(deps.client);
  const emit = (event: StudioEvent) => {
    try {
      hooks.onEvent?.(event);
    } catch {
      // A listener that throws must not take the run down.
    }
  };
  const sides = request.sides;
  const { generateDiagram } = await import('@/diagramGen');
  emit({ type: 'stage', stage: 'diagram' });
  hooks.progress?.(0, 1, 'diagram');
  emit({ type: 'diagram', index: 0, state: 'working' });
  const input = diagramInput(target.draft, sides, target.figure);
  const out = await generateDiagram(
    { ...input, edit: { spec, note: note.trim().slice(0, MAX_NOTE_CHARS) } },
    { client: countingClient(client, usage), preset: deps.preset },
    hooks.signal,
  );
  if (!out.ok) return { ok: false, error: out.error, usage };
  const edited = figureOf(out);
  if (out.questionChange) {
    // The words must change too: the writer rewrites them; the edited figure is the one to keep.
    const rewritten = await writeDrafts({ ...request, count: 1 }, { ...deps, client }, hooks, {
      avoid: others,
      rewrite: { how: 'change', target, note: `${note.trim().slice(0, MAX_NOTE_CHARS)}\n${out.questionChange.slice(0, 900)}` },
      figure: { spec: out.spec, mode: 'keep' },
    });
    if (rewritten.ok) {
      rewritten.usage.requests += usage.requests;
      rewritten.usage.input += usage.input;
      rewritten.usage.output += usage.output;
      rewritten.usage.thinking += usage.thinking;
      rewritten.usage.ms += usage.ms;
    }
    return rewritten;
  }
  // Only the figure changed: the same words, checks and solve; a new figure.
  // An edit that could not be drawn leaves the figure as it was, with what went wrong to read.
  const checks = target.checks.map((row) => ({ ...row, findings: [...row.findings] }));
  const shape = checks.find((c) => c.id === 'shape');
  if (shape && edited.block && shape.findings.some((f) => f.id === 'shape.figureFailed')) {
    shape.findings = shape.findings.filter((f) => f.id !== 'shape.figureFailed');
    if (!shape.findings.length) shape.state = 'pass';
  }
  const diagram = edited.block || !target.diagram ? edited : { ...target.diagram, status: 'look' as const, issues: edited.issues };
  // The words against the new figure (k-0600 follow-up): an area they misname is said on the key's row.
  applyAreaClaims({ checks, diagram });
  const draft: StudioDraft = { ...target, id: newId(), checks, diagram, status: statusOf(checks) };
  emit({ type: 'draft', index: 0, draft });
  emit({ type: 'diagram', index: 0, state: 'done' });
  hooks.progress?.(1, 1, 'diagram');
  const late = timedOut();
  // Said plainly (k-0600): "draft 1 changed" over the same figure read as a redraw that worked.
  return { ok: true, drafts: [draft], notes: edited.block ? [] : [{ id: 'run.figureNotRedrawn' }], model: out.model, usage, ...(late ? { timedOut: late } : {}) };
}
