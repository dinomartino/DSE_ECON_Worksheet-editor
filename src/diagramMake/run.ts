import { aiErrorInfo } from '@/ai/errors';
import type { AiClient, AiErrorInfo, CompletionRequest, CompletionResult, ProviderPreset } from '@/ai/types';
import { drawAnswer } from '@/diagramAnswer/run';
import { canDraw, findLeaf, planForBlock, questionWords } from '@/diagramAnswer/target';
import type { AnswerPiece, DrawResult } from '@/diagramAnswer/types';
import { answerPieces, readingSide } from '@/diagramAnswer/words';
import { blockOf, evaluateSpec, generateDiagram } from '@/diagramGen/run';
import type { DiagramGenInput, DiagramIssue } from '@/diagramGen/types';
import { recreateDiagram } from '@/diagramRecreate/run';
import { pictureContext } from '@/diagramRecreate/target';
import { hasAnswerLayer, questionLayer } from '@/model/diagramAnswers';
import { findDiagramBlock } from '@/model/edits';
import { newId } from '@/model/factories';
import { partLabel, subPartLabel } from '@/model/numbering';
import { plain } from '@/model/text';
import type { Side } from '@/model/textSlots';
import type { Diagram } from '@/model/diagram';
import type { BiText, ContentBlock, DiagramBlock, Question, Worksheet } from '@/model/types';
import { checkDrawnAnswer } from './checks';
import { sideOf } from './triage';
import type { Finding, Job, Proposal, Triage } from './types';
import { answerStamp, leafStamp, paragraphStamp, pictureStamp } from './write';

/**
 * The run (plan §1): the triage's jobs one call at a time, in order (copies of pictures, then
 * missing figures, then what is drawn on them), each through the engine that already does it,
 * with that engine's own checks and repair turn. Pure over the injected AI client; never
 * rejects; honours the signal. Nothing here touches the paper: every result is a proposal.
 * A fatal error (no credits, no key, the month's cap) stops the run; what finished is kept.
 */

export interface MakeDeps {
  client: AiClient;
  preset: ProviderPreset;
  /** The page a picture was cut from (k-0670b); absent: the picture goes alone. */
  page?(key: string): Promise<string | undefined>;
}

export interface RunResult {
  proposals: Proposal[];
  /** The error that stopped the run (the rest are `notRun`). */
  fatal?: AiErrorInfo;
}

/** The note for the diagram maker when the question points at a figure the paper lacks (choice 1: the question's figure only). */
export function figureNote(job: Extract<Job, { kind: 'figure' }>): string {
  return `The question refers to ${job.label || 'a figure'} ("${job.words}") that the paper does not print. Draw it as the question's own figure: placement "question", only what the question gives, never what the student is asked to work out.`;
}

/**
 * The note for a model answer diagram (plan §1 C2). A typed scene draws the starting position as
 * what the figure "gives" and the rest as its red answer layer, in one call; any other figure is
 * drawn at its starting position only, and the answer is drawn on it afterwards (k-0654).
 */
export const MODEL_NOTE =
  'MODEL ANSWER for the marking scheme: the student is asked to draw this diagram. ' +
  'If it is a scene, draw it as A FIGURE THE STUDENT COMPLETES: placement "question", scene.given = the parts of the starting position before the change the answer explains (for example ["D","S"]), and everything the marking scheme rewards drawn on it as the answer layer. ' +
  'Any other axes figure: placement "question", draw ONLY the starting position before the change (the curves before any shift, the first equilibrium and its ticks); the change is drawn on it afterwards from the answer. ' +
  'A Lorenz curve, flow chart or data chart: draw the whole model answer, placement "answer".';

/** The note for a model answer on a figure that carries no answer layer (Lorenz, flow, chart): drawn whole (choice 6). */
export const WHOLE_NOTE =
  'MODEL ANSWER for the marking scheme, drawn whole: placement "answer". The question\'s figure (the reference) has no separate answer layer, so draw it again with everything the marking scheme rewards added.';

const textOf = (t: BiText | undefined, side: Side): string => {
  if (!t) return '';
  const other: Side = side === 'en' ? 'zh' : 'en';
  return (plain(t[side]) || plain(t[other])).trim();
};

/**
 * A figure the paper prints for the student to complete (k-0764 step 3, real papers): empty axes,
 * or axes with one curve (D alone, to add S or MC). The answer drawing only shifts and marks what
 * is already drawn, so the answer on such a figure is drawn whole by the diagram maker instead.
 */
export function isPartialFigure(diagram: Diagram): boolean {
  if (diagram.pie || diagram.flow || diagram.forum || diagram.stakeholder || diagram.chart || diagram.axes === 'none') return false;
  return diagram.curves.length < 2;
}

/** The note for the model answer on a partly drawn figure: what the paper prints, and how to draw on it. */
export function completeNote(diagram: Diagram, side: Side): string {
  const y = textOf(diagram.y.title, side);
  const x = textOf(diagram.x.title, side);
  const axes = y || x ? `y-axis "${y}", x-axis "${x}"` : 'untitled axes';
  const curves = diagram.curves.map((c) => textOf(c.label, side)).filter(Boolean);
  if (!diagram.curves.length) {
    return `MODEL ANSWER for the marking scheme: the paper prints EMPTY AXES (${axes}) for the student to draw this answer on. Draw the whole model answer on axes with exactly those titles: placement "answer".`;
  }
  return (
    `MODEL ANSWER for the marking scheme: the paper prints a figure for the student to complete, showing only ${curves.length ? curves.join(', ') : 'one curve'} (${axes}). ` +
    'If it is a scene, draw it as A FIGURE THE STUDENT COMPLETES: placement "question", scene.given = exactly the printed parts by part id, and everything the marking scheme rewards drawn as the answer layer. ' +
    'Any other axes figure: placement "question", draw the printed parts and the starting position the answer begins from; the change is drawn on it afterwards.'
  );
}


/** The question's own answers, for a missing figure's key: every part's answer and marking points, or the MC key. */
function questionKey(question: Question, side: Side): string {
  if (question.type === 'mcq') {
    const option = question.options[question.answerIndex];
    return `${'ABCDEFGH'[question.answerIndex] ?? ''}. ${option ? textOf(option.text, side) : ''}`.trim();
  }
  if (question.type !== 'structured') return '';
  const lines: string[] = [];
  const add = (label: string, owner: Parameters<typeof answerPieces>) => {
    const pieces = answerPieces(...owner).map((p) => p.text);
    if (pieces.length) lines.push(`${label} ${pieces.join(' ')}`.trim());
  };
  add('', [question.answer, question.scheme, side]);
  question.parts.forEach((part, i) => {
    add(partLabel(i), [part.answer, part.scheme, side]);
    (part.subParts ?? []).forEach((sub, j) => add(`${partLabel(i)}${subPartLabel(j)}`, [sub.answer, sub.scheme, side]));
  });
  return lines.join('\n');
}

/** An MC question's words and key, so the figure is checked against the keyed option (k-0534). */
function mcqOf(question: Question, side: Side): DiagramGenInput['mcq'] | undefined {
  if (question.type !== 'mcq') return undefined;
  const stem = question.blocks.flatMap((b) => (b.kind === 'paragraph' ? [textOf(b.text, side)] : [])).join('\n');
  return { stem, statements: (question.statements ?? []).map((s) => textOf(s, side)), options: question.options.map((o) => textOf(o.text, side)), answer: question.answerIndex };
}

const level = (l: 'error' | 'look'): 'error' | 'look' => l;
const fromIssues = (from: 'recreate' | 'diagram', issues: readonly DiagramIssue[]): Finding[] =>
  [...issues].sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1)).map((issue) => ({ level: level(issue.level), from, issue }) as Finding);

/** A step-drawing result's findings: failed steps (red), notes to read (amber). */
function fromSteps(result: DrawResult): Finding[] {
  const out: Finding[] = [];
  for (const o of result.outcomes) {
    if (o.status === 'failed') for (const note of o.notes) out.push({ level: 'error', from: 'answer', note });
    if (o.status === 'look') for (const note of o.notes) out.push({ level: 'look', from: 'answer', note });
  }
  for (const note of result.notes) out.push({ level: note.level === 'failed' ? 'error' : 'look', from: 'answer', note });
  return out;
}

/**
 * k-0764's drawn-answer checks after a step drawing: the steps engine already names the labels the
 * answer gives that the drawing lacks, so those names are not said twice (only the areas and gaps
 * it does not read stay in the make note).
 */
function afterSteps(stepFindings: readonly Finding[], drawn: readonly Finding[]): Finding[] {
  const named = new Set(
    stepFindings.flatMap((f) => (f.from === 'answer' && f.note.code === 'labelMissing' ? String(f.note.vars.names ?? '').split(', ') : [])),
  );
  if (!named.size) return [...drawn];
  return drawn.flatMap((f) => {
    if (f.from !== 'make' || f.code !== 'labelMissing') return [f];
    const rest = (f.vars?.names ?? '').split(', ').filter((name) => name && !named.has(name));
    return rest.length ? [{ ...f, vars: { ...f.vars, names: rest.join(', ') } }] : [];
  });
}

const statusOf = (findings: readonly Finding[]): 'ok' | 'look' | 'failed' =>
  findings.some((f) => f.level === 'error') ? 'failed' : findings.length ? 'look' : 'ok';

/** Counts what the relay charges a job's calls (`CompletionResult.charged`). */
function counting(client: AiClient): { client: AiClient; take(): number | undefined } {
  let charged = 0;
  const wrapped: AiClient = {
    ...client,
    complete: async (req: CompletionRequest): Promise<CompletionResult> => {
      const res = await client.complete(req);
      if (typeof res.charged === 'number') charged += res.charged;
      return res;
    },
  };
  return {
    client: wrapped,
    take() {
      const n = charged;
      charged = 0;
      return n ? n : undefined;
    },
  };
}

/** The three groups of a run, in order (plan §3): calls of one kind back to back reuse their cached instructions. */
export type JobGroup = 'pictures' | 'figures' | 'answers';
export const groupOf = (job: Job): JobGroup => (job.kind === 'recreate' ? 'pictures' : job.kind === 'answer' ? 'answers' : 'figures');
const GROUP_RANK: Record<JobGroup, number> = { pictures: 0, figures: 1, answers: 2 };

/**
 * One question's jobs in its own order; several questions' (the whole paper, step 2) grouped:
 * every picture first, then every missing figure and model diagram (the diagram maker's calls),
 * then every answer drawing, each group in paper order. A drawing always comes after what it
 * goes on, since that is a picture copy or a missing figure.
 */
export function runOrder(triages: readonly Triage[]): Job[] {
  if (triages.length === 1) return [...triages[0].jobs];
  const all = triages.flatMap((t, q) => t.jobs.map((job, i) => ({ job, q, i })));
  return all.sort((a, b) => GROUP_RANK[groupOf(a.job)] - GROUP_RANK[groupOf(b.job)] || a.q - b.q || a.i - b.i).map((x) => x.job);
}

/**
 * `prior`: proposals from an earlier run (Continue after a stop or a top-up, or kept from an
 * earlier day): a job drawn on one of them reads it; only the triages' jobs are run.
 */
export async function runJobs(
  worksheet: Worksheet,
  triages: Triage | readonly Triage[],
  sides: readonly Side[],
  deps: MakeDeps,
  signal: AbortSignal,
  onUpdate: (p: Proposal) => void = () => {},
  prior: readonly Proposal[] = [],
): Promise<RunResult> {
  const side = sideOf(sides);
  const counter = counting(deps.client);
  const engine = { client: counter.client, preset: deps.preset };
  const byJob = new Map<string, Proposal>(prior.map((p) => [p.job.id, p]));
  const list = Array.isArray(triages) ? (triages as readonly Triage[]) : [triages as Triage];
  const proposals: Proposal[] = runOrder(list).map((job) => {
    const p: Proposal = { job, state: 'waiting', findings: [] };
    byJob.set(job.id, p);
    return p;
  });
  const questionOf = (job: Job): Question | undefined => worksheet.questions.find((q) => q.id === job.questionId);
  let question: Question | undefined;
  let fatal: AiErrorInfo | undefined;

  const settle = (p: Proposal, next: Partial<Proposal>) => {
    Object.assign(p, next);
    const charged = counter.take();
    if (charged) p.charged = (p.charged ?? 0) + charged;
    onUpdate({ ...p });
  };
  const failWith = (p: Proposal, error: AiErrorInfo) => {
    settle(p, { state: 'error', error });
    if (error.fatal) fatal = error;
  };

  for (const p of proposals) {
    question = questionOf(p.job);
    if (fatal || signal.aborted || !question) {
      p.state = 'notRun';
      onUpdate({ ...p });
      continue;
    }
    p.state = 'running';
    onUpdate({ ...p });
    const job = p.job;
    try {
      if (job.kind === 'recreate') await runRecreate(p, job);
      else if (job.kind === 'figure') await runFigure(p, job);
      else if (job.kind === 'model') await runModel(p, job);
      else await runAnswer(p, job);
    } catch {
      failWith(p, aiErrorInfo('badOutput', deps.preset.id));
    }
    // Stopped: the call in progress was cut (charged only for what it used), so it is not made yet, not a failure.
    if (signal.aborted && (p.state === 'running' || (p.state === 'error' && !p.error?.fatal))) settle(p, { state: 'notRun', error: undefined });
  }
  return { proposals, ...(fatal ? { fatal } : {}) };

  async function runRecreate(p: Proposal, job: Extract<Job, { kind: 'recreate' }>) {
    const context = pictureContext(worksheet, job.pictureId, side);
    const stamp = pictureStamp(worksheet, job.pictureId);
    if (!context || !stamp) return settle(p, { state: 'notDrawn', why: { kind: 'baseNotDrawn' } });
    const key = context.block.pagePicture;
    const page = key && deps.page ? await deps.page(key).catch(() => undefined) : undefined;
    const outcome = await recreateDiagram(
      {
        image: { dataUrl: context.block.src },
        pictureWords: context.block.pictureWords ?? [],
        ...(context.block.pictureLines ? { pictureLines: context.block.pictureLines } : {}),
        ...(page ? { page: { dataUrl: page } } : {}),
        question: context.question,
        ...(context.place.part ? { part: context.place.part } : {}),
        sides,
        placement: context.placement,
        widthPx: context.block.widthPx,
      },
      engine,
      signal,
    );
    switch (outcome.kind) {
      case 'error':
        return failWith(p, outcome.error);
      case 'noVision':
        return settle(p, { state: 'notDrawn', why: { kind: 'noVision' } });
      case 'notDrawable':
        return settle(p, { state: 'notDrawn', why: { kind: 'picture', drawable: outcome.reply.drawable === 'yes' ? 'notSupported' : outcome.reply.drawable, what: outcome.reply.what } });
      case 'empty':
        return settle(p, { state: 'notDrawn', why: { kind: 'picture', drawable: 'empty' } });
      case 'drawn': {
        const findings = fromIssues('recreate', outcome.issues);
        return settle(p, { state: 'ready', status: outcome.status, block: outcome.block, findings, write: { kind: 'replacePicture', pictureId: job.pictureId, stamp } });
      }
    }
  }

  /** The diagram maker's call; a figure that fails its checks is still shown (red), as Recreate shows a failed copy. */
  async function draw(input: DiagramGenInput): Promise<{ block: DiagramBlock | null; findings: Finding[]; none: boolean } | { error: AiErrorInfo }> {
    const outcome = await generateDiagram(input, { client: engine.client, preset: engine.preset }, signal);
    if (!outcome.ok) return { error: outcome.error };
    if (outcome.status === 'none') return { block: null, findings: [], none: true };
    const block = outcome.block ?? blockOf(evaluateSpec(outcome.spec, input), input.sides, input.widthPx);
    return { block, findings: fromIssues('diagram', outcome.issues), none: false };
  }

  async function runFigure(p: Proposal, job: Extract<Job, { kind: 'figure' }>) {
    const stamp = paragraphStamp(worksheet, job.afterBlockId);
    if (!stamp || !question) return settle(p, { state: 'notDrawn', why: { kind: 'baseNotDrawn' } });
    const mcq = mcqOf(question, side);
    const got = await draw({ question: questionText(question, side), key: questionKey(question, side), sides, figure: figureNote(job), ...(mcq ? { mcq } : {}) });
    if ('error' in got) return failWith(p, got.error);
    if (!got.block) return settle(p, { state: 'notDrawn', why: { kind: got.none ? 'nothing' : 'noFigure' }, findings: got.findings });
    return settle(p, { state: 'ready', status: statusOf(got.findings), block: got.block, findings: got.findings, write: { kind: 'insertFigure', afterBlockId: job.afterBlockId, stamp } });
  }

  function leafInput(job: Extract<Job, { kind: 'model' | 'answer' }>): { pieces: AnswerPiece[]; words: string; language: Side; stamp: string } | null {
    const found = findLeaf(worksheet, job.leaf);
    const stamp = leafStamp(worksheet, job.leaf);
    if (!found || !stamp) return null;
    const language = readingSide(sides, [found.leaf.owner.answer]);
    return { pieces: answerPieces(found.leaf.owner.answer, found.leaf.owner.scheme, language), words: questionWords(found.question, found.leaf, language), language, stamp };
  }

  /** A model answer diagram; `printed`: the partly drawn figure the paper prints for it (an answer job routed here). */
  async function runModel(p: Proposal, job: Extract<Job, { kind: 'model' | 'answer' }>, printed?: Diagram) {
    const leaf = leafInput(job);
    if (!leaf) return settle(p, { state: 'notDrawn', why: { kind: 'baseNotDrawn' } });
    const reference = job.kind === 'model' && job.referenceId ? findDiagramBlock(worksheet, job.referenceId) : null;
    const got = await draw({
      question: leaf.words,
      key: leaf.pieces.map((x) => x.text).join('\n'),
      sides,
      figure: printed ? completeNote(printed, leaf.language) : reference ? WHOLE_NOTE : MODEL_NOTE,
      ...(reference ? { reference: { diagram: reference.diagram } } : {}),
    });
    if ('error' in got) return failWith(p, got.error);
    if (!got.block) return settle(p, { state: 'notDrawn', why: { kind: 'nothing' }, findings: got.findings });
    let block = got.block;
    const findings = [...got.findings];
    const write = { kind: 'model' as const, leaf: job.leaf, stamp: leaf.stamp };
    if (printed) findings.push({ level: 'look', from: 'make', code: 'completed' });
    if (reference || !canDraw(block.diagram)) {
      // Lorenz, flow, pie, chart: drawn whole, no red layer (choice 6).
      findings.push({ level: 'look', from: 'make', code: 'drawnWhole' });
    } else if (hasAnswerLayer(block.diagram) || (printed && !printed.curves.length)) {
      // A scene drew its starting position and the answer layer together (or the whole answer on
      // the paper's empty axes): k-0654's checks on what it drew.
      findings.push(...checkDrawnAnswer(block.diagram, leaf.pieces));
    } else {
      // The starting position: the answer drawn on it by steps (k-0654).
      const drawn = await drawAnswer({ diagram: block.diagram, question: leaf.words, pieces: leaf.pieces, sides, language: leaf.language, widthPx: block.widthPx, mint: newId }, engine, signal);
      if (drawn.kind === 'error') return failWith(p, drawn.error);
      if (drawn.reply.steps.length && drawn.result.studentKept) {
        block = { ...block, diagram: drawn.result.diagram };
        findings.push(...fromSteps(drawn.result));
      }
      if (!hasAnswerLayer(block.diagram)) findings.push({ level: 'look', from: 'make', code: 'noLayer' });
      else findings.push(...afterSteps(findings, checkDrawnAnswer(block.diagram, leaf.pieces)));
    }
    return settle(p, { state: 'ready', status: statusOf(findings), block, findings, write });
  }

  async function runAnswer(p: Proposal, job: Extract<Job, { kind: 'answer' }>) {
    const leaf = leafInput(job);
    if (!leaf) return settle(p, { state: 'notDrawn', why: { kind: 'baseNotDrawn' } });
    let baseBlock: DiagramBlock;
    let drawOn;
    let write: Proposal['write'];
    if (job.on.kind === 'diagram') {
      const printed = findDiagramBlock(worksheet, job.on.blockId);
      if (printed && isPartialFigure(questionLayer(printed.diagram))) return runModel(p, job, questionLayer(printed.diagram));
      const plan = planForBlock(worksheet, job.on.blockId, job.leaf, side);
      const stamp = answerStamp(worksheet, job.leaf, job.on.blockId);
      if (plan.kind !== 'ready' || !stamp) return settle(p, { state: 'notDrawn', why: { kind: 'baseNotDrawn' } });
      baseBlock = plan.block;
      drawOn = job.mode === 'copy' ? questionLayer(plan.block.diagram) : plan.base;
      write = { kind: 'answerOnDiagram', blockId: plan.block.id, leaf: job.leaf, mode: job.mode, stamp };
    } else {
      const base = byJob.get(job.on.jobId);
      p.dependsOn = job.on.jobId;
      if (!base || (base.state !== 'ready' && base.state !== 'accepted') || !base.block) return settle(p, { state: 'notDrawn', why: { kind: base?.why?.kind === 'nothing' ? 'noFigure' : 'baseNotDrawn' } });
      if (isPartialFigure(base.block.diagram)) {
        // Drawn whole into the answer: it stands alone, so discarding the copy keeps it.
        delete p.dependsOn;
        return runModel(p, job, base.block.diagram);
      }
      if (!canDraw(base.block.diagram)) return settle(p, { state: 'notDrawn', why: { kind: 'unsupportedKind' } });
      baseBlock = base.block;
      drawOn = job.mode === 'copy' ? questionLayer(base.block.diagram) : base.block.diagram;
      write = { kind: 'answerOnJob', baseJobId: base.job.id, leaf: job.leaf, mode: job.mode, stamp: leaf.stamp, base: base.block.diagram };
    }
    const drawn = await drawAnswer({ diagram: drawOn, question: leaf.words, pieces: leaf.pieces, sides, language: leaf.language, widthPx: baseBlock.widthPx, mint: newId }, engine, signal);
    if (drawn.kind === 'error') return failWith(p, drawn.error);
    if (!drawn.reply.steps.length) return settle(p, { state: 'notDrawn', why: { kind: 'nothing' } });
    const steps = fromSteps(drawn.result);
    const findings = [...steps, ...afterSteps(steps, checkDrawnAnswer(drawn.result.diagram, leaf.pieces))];
    const block: DiagramBlock = { ...baseBlock, id: job.mode === 'copy' ? newId() : baseBlock.id, diagram: drawn.result.diagram };
    if (job.mode === 'copy') delete block.fromPicture;
    return settle(p, { state: 'ready', status: statusOf(findings), block, findings, write });
  }
}

/** The question's words for the diagram maker: stem, statements, options, parts (as Recreate reads them). */
function questionText(question: Question, side: Side): string {
  const words = (blocks: readonly ContentBlock[] | undefined) => (blocks ?? []).flatMap((b) => (b.kind === 'paragraph' ? [textOf(b.text, side)] : [])).filter(Boolean);
  const lines = [...words(question.blocks)];
  if (question.type === 'mcq') {
    lines.push(...(question.statements ?? []).map((s, i) => `(${i + 1}) ${textOf(s, side)}`));
    lines.push(...question.options.map((o, i) => `${'ABCDEFGH'[i]}. ${textOf(o.text, side)}`));
  }
  if (question.type === 'structured') {
    question.parts.forEach((part, i) => {
      lines.push(`${partLabel(i)} ${[...words(part.blocksBefore), ...words(part.blocks)].join(' ')}`.trim());
      (part.subParts ?? []).forEach((sub, j) => lines.push(`${subPartLabel(j)} ${words(sub.blocks).join(' ')}`.trim()));
    });
  }
  return lines.filter(Boolean).join('\n');
}
