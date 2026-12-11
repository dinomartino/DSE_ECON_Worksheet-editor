import { pagePictureOf } from '@/components/diagramRecreate/pagePictures';
import { findingText, skipReason } from '@/components/diagramMake/findingText';
import { sidesOf } from '@/components/diagramMake/makeStore';
import { MAKE_MESSAGES } from '@/components/diagramMake/messages';
import { DRAW_ANSWER_MESSAGES } from '@/components/diagramAnswer/messages';
import { RECREATE_MESSAGES } from '@/components/diagramRecreate/messages';
import { FORMATS, formatInstructions, runFromApp, type AppReplies, type AppRequest, type Format } from '@/diagramMake/fromApp';
import { sideOf, triageQuestion } from '@/diagramMake/triage';
import type { Job, Proposal, Triage } from '@/diagramMake/types';
import type { NumberedQuestion } from '@/model/numbering';
import type { Side } from '@/model/textSlots';
import { writeProposals } from '@/diagramMake/write';
import { resolveMessages } from '@/i18n/catalogue';
import { newId } from '@/model/factories';
import { data, failure } from '../results';
import type { EditorState, ImageContent, McpTool, ToolContext, ToolResult } from '../types';
import { findQuestion, QUESTION_REF_SCHEMA, questionRefOf } from './find';
import { changed, OTHER_PAPER, refusal, UNDO_NOTE } from './write';

/**
 * ✦ Make diagrams with the teacher's own AI app (k-0764 step 4, plan §6), shaped like the coverage
 * pair: `diagram_inputs` hands the AI what the in-app button's engines would send (the free
 * reading's jobs, each engine's request word for word, the pictures), and `add_diagrams` runs the
 * AI's replies through the same engines and checks (`diagramMake/fromApp.ts`). An item that fails
 * a check is refused with the reasons; the rest are written at once, in one ⌘Z step, with the
 * notice (u-ql9k), not kept as proposals as the button's are. No Mentor credits are used.
 */

const en = {
  make: resolveMessages(MAKE_MESSAGES, 'en'),
  recreate: resolveMessages(RECREATE_MESSAGES, 'en'),
  answer: resolveMessages(DRAW_ANSWER_MESSAGES, 'en'),
};

const NO_QUESTION = {
  none: failure('Give the question number or id.', '請提供題號或題目 id。'),
  missing: failure('There is no such question in the open paper. Call get_paper for the list.', '開啟中的試卷沒有這一題。請先用 get_paper 查看題目列表。'),
  ambiguous: failure('More than one question has that number (numbering restarts by section). Use the id from get_paper.', '多於一題使用此題號（各部分重新編號）。請使用 get_paper 提供的 id。'),
};

/** What each format's reply is, for the AI (its instructions say the rest). */
const FORMAT_USE: Record<Format, string> = {
  recreate: 'an editable copy of a picture of a diagram: look at the picture and reply with the copy',
  diagram: 'a diagram the question or its answer needs: the diagram maker\'s spec',
  steps: 'the answer drawn in red on a diagram: steps that shift, mark and label what is drawn',
};

const JOB_USE: Record<Job['kind'], string> = {
  recreate: 'A picture of a diagram in the paper, to replace with an editable copy (format "recreate"; the picture is attached).',
  figure: 'A figure the question refers to but the paper does not print, drawn as the question\'s own figure (format "diagram").',
  answer: 'This part\'s answer drawn in red on its figure (format "steps"; "diagram" when the figure is printed only in part, and add_diagrams says so).',
  model: 'A model answer diagram for the marking scheme, put in the part\'s answer (format "diagram"; when your spec is not a scene, add_diagrams asks for "steps" too, the change drawn on it).',
};

/** A `data:image/…;base64,` URL as MCP image content. Read by its comma, not a regex: a page picture can be megabytes. */
function imageOf(dataUrl: string): ImageContent | null {
  const comma = dataUrl.indexOf(',');
  const head = comma > 0 ? dataUrl.slice(0, comma) : '';
  const m = /^data:(image\/[a-z+.-]+);base64$/i.exec(head);
  return m && comma < dataUrl.length - 1 ? { type: 'image', mimeType: m[1], data: dataUrl.slice(comma + 1) } : null;
}

/** The requests as the AI reads them, their pictures numbered across the reply ("picture 1", attached in that order). */
function withPictures(requests: readonly AppRequest[], pictures: string[]) {
  return requests.map((r) => {
    const numbers = r.images.map((url) => {
      const at = pictures.indexOf(url);
      if (at >= 0) return at + 1;
      pictures.push(url);
      return pictures.length;
    });
    return { format: r.format, request: r.request, ...(numbers.length ? { pictures: numbers } : {}) };
  });
}

/** Pictures in one reply, at most (base64): the app's channel refuses a line over 16 MB (`src-tauri/src/mcp/line.rs`). */
export const PICTURE_BUDGET = 8 * 1024 * 1024;

/** The pictures after the text, each labelled with its number, until the budget is spent; the ones left out are said. */
function attach(result: ToolResult, pictures: readonly string[]): ToolResult {
  const images: NonNullable<ToolResult['images']> = [];
  const left: number[] = [];
  let used = 0;
  pictures.forEach((url, i) => {
    const image = imageOf(url);
    if (image && used + image.data.length <= PICTURE_BUDGET) {
      used += image.data.length;
      images.push({ label: `Picture ${i + 1}`, image });
    } else left.push(i + 1);
  });
  const note = left.length
    ? [{ type: 'text' as const, text: `Picture${left.length > 1 ? 's' : ''} ${left.join(', ')} could not be attached (too large, or not an image).` }]
    : [];
  return { ...result, content: [...result.content, ...note], ...(images.length ? { images } : {}) };
}

const whereOf = (job: Job): Record<string, unknown> =>
  job.kind === 'answer' ? { on: job.on.kind === 'job' ? { job: job.on.jobId } : { diagram: job.on.blockId } } : job.kind === 'recreate' ? { picture: job.pictureId } : {};

type Found = { state: EditorState; found: NumberedQuestion; sides: Side[]; triage: Triage };

function questionFor(ctx: ToolContext, args: Record<string, unknown>): Found | { error: ToolResult } {
  const state = ctx.state();
  const found = findQuestion(state.worksheet, questionRefOf(args));
  if (found === 'none' || found === 'missing' || found === 'ambiguous') return { error: NO_QUESTION[found] };
  const sides = sidesOf(state.mode.language);
  const triage = triageQuestion(state.worksheet, found.question.id, sides);
  if (!triage) return { error: NO_QUESTION.missing };
  return { state, found, sides, triage };
}

export const diagramInputs: McpTool = {
  name: 'diagram_inputs',
  title: 'Get what making a question\'s diagrams reads',
  description:
    'Which diagrams one question of the open paper needs, read from its words, answers and marking points (no AI): editable copies ' +
    'of its pictures of diagrams, a figure it refers to but lacks, the answer drawn in red on a figure, a model answer diagram. ' +
    'For each job: its id, what it is, and the request Econ Studio\'s own engine would send, word for word (the pictures are attached ' +
    'as images, numbered in order). Each job is answered in one of three formats; call this tool once with `format` ("recreate", ' +
    '"diagram" or "steps") for that format\'s instructions and JSON schema, also word for word. Then call add_diagrams with your ' +
    'replies. Uses no credits.',
  inputSchema: {
    type: 'object',
    properties: {
      ...QUESTION_REF_SCHEMA,
      format: { type: 'string', enum: [...FORMATS], description: 'Instead of the jobs: the instructions and JSON schema of one reply format.' },
    },
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  needsPaper: true,
  run: async (args, ctx) => {
    if (typeof args.format === 'string') {
      const format = args.format as Format;
      if (!FORMATS.includes(format)) return failure('format is "recreate", "diagram" or "steps".', 'format 須為 "recreate"、"diagram" 或 "steps"。');
      const { system, schema, shapeHint } = formatInstructions(format);
      // Plain text, not JSON: the instructions are long (~17k tokens with the schema), and escaping
      // them or sending them twice (structuredContent) would push an app's tool-reply limit.
      const text = [
        `Format "${format}": ${FORMAT_USE[format]}.`,
        `Instead of replying with the JSON object, put it (an object or its JSON text) as "${format}" in that job's add_diagrams item.`,
        '=== Instructions (word for word, as Econ Studio\'s engine sends them) ===',
        system,
        '=== The reply\'s JSON schema ===',
        JSON.stringify(schema),
        shapeHint,
      ].join('\n\n');
      return { content: [{ type: 'text', text }] };
    }
    const got = questionFor(ctx, args);
    if ('error' in got) return got.error;
    const { state, found, sides, triage } = got;
    const skipped = triage.skips.map((s) => ({ part: s.part, why: skipReason(s, en.make) }));
    if (!triage.jobs.length) return data({ number: found.number, id: found.question.id, jobs: [], skipped, note: 'Nothing to draw for this question.' });
    // Every job stops at its first call: what it would send is all that is kept.
    const run = await runFromApp(state.worksheet, triage, sides, new Map(), (key) => pagePictureOf(key));
    const pictures: string[] = [];
    const jobs = triage.jobs.map((job) => {
      const asked = run.asked.get(job.id) ?? [];
      const base = job.kind === 'answer' && job.on.kind === 'job' ? job.on.jobId : undefined;
      return {
        id: job.id,
        kind: job.kind,
        part: job.part || null,
        what: JOB_USE[job.kind],
        ...whereOf(job),
        ...(asked.length
          ? { requests: withPictures(asked, pictures) }
          : base
            ? { requests: [], after: base, note: `Drawn on the copy job ${base} makes. Send ${base} first: add_diagrams then returns this job's request under "next".` }
            : { requests: [], note: 'Nothing to send for this job now.' }),
      };
    });
    const formats = [...new Set(jobs.flatMap((j) => j.requests.map((r) => r.format)))];
    return attach(
      data({
        number: found.number,
        id: found.question.id,
        language: sideOf(sides),
        jobs,
        skipped,
        formats,
        then:
          'For each format listed, call diagram_inputs with that format once for its instructions. Answer each job\'s request as ' +
          'they say, then call add_diagrams with items [{job, <format>: your reply}]. A job may be left out. Each picture follows ' +
          'its label ("Picture 1") after this text.',
      }),
      pictures,
    );
  },
};

const ITEM_SCHEMA = {
  type: 'object',
  properties: {
    job: { type: 'string', description: 'A job id from diagram_inputs.' },
    recreate: { description: 'Your reply in format "recreate" (an object, or its JSON text).' },
    diagram: { description: 'Your reply in format "diagram".' },
    steps: { description: 'Your reply in format "steps".' },
  },
  required: ['job'],
};

const replyText = (value: unknown): string | undefined => (value === undefined || value === null ? undefined : typeof value === 'string' ? value : JSON.stringify(value));

/** Why a proposal is refused, in English, for the AI to fix. */
function reasons(p: Proposal): string[] {
  if (p.state === 'error') {
    // The app's own reply is the only thing called: a reply that would not parse is the usual cause.
    if (!p.error || p.error.kind === 'badOutput') return ['Your reply could not be read as the JSON object its format asks for.'];
    return [`${p.error.kind}: ${p.error.message}`];
  }
  if (p.state === 'notDrawn') {
    const why = p.why;
    if (why?.kind === 'picture') {
      // "notSupported": the reply said "yes" (or nothing) but carried no spec that draws.
      if (why.drawable === 'notSupported' || why.drawable === 'empty') return ['Nothing was drawn: your reply has no diagram spec that draws (see the format\'s instructions and schema).'];
      return [`Nothing was drawn: your reply says the picture is not a drawable diagram ("drawable": "${why.drawable}"). Leave the job out if that is right.`];
    }
    if (why?.kind === 'nothing') return ['Nothing was drawn: the reply drew nothing.'];
    if (why?.kind === 'noFigure') return ['Nothing was drawn: the figure it goes on was not drawn.'];
    if (why?.kind === 'unsupportedKind') return ['The figure it goes on has no red answer layer (Lorenz, flow, pie or chart).'];
    return ['What it goes on is no longer in the paper. Call diagram_inputs again.'];
  }
  return p.findings.filter((f) => f.level === 'error').map((f) => findingText(f, en.make, 'en', en.recreate, en.answer));
}

const notes = (p: Proposal): string[] => p.findings.filter((f) => f.level === 'look').map((f) => findingText(f, en.make, 'en', en.recreate, en.answer));

export const addDiagrams: McpTool = {
  name: 'add_diagrams',
  title: 'Add diagrams to a question',
  description:
    'Draws your replies to diagram_inputs\' requests into one question of the open paper, through Econ Studio\'s own engines and ' +
    'checks. Each item names a job and gives your reply in its format. An item that fails a check is refused with the reasons ' +
    '(fix it and send it again); the rest are written at once, in one step the teacher can undo. Answer drawings print in red, ' +
    'only in the teacher\'s version and the marking scheme. When a job needs another reply first (a drawing on the copy you just ' +
    'sent, or steps on your model diagram), its request comes back under "next".',
  inputSchema: {
    type: 'object',
    properties: { ...QUESTION_REF_SCHEMA, items: { type: 'array', items: ITEM_SCHEMA, minItems: 1, maxItems: 12 } },
    required: ['items'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  needsPaper: true,
  run: async (args, ctx) => {
    const refused = refusal(ctx.state());
    if (refused) return refused;
    const got = questionFor(ctx, args);
    if ('error' in got) return got.error;
    const { state, found, sides, triage } = got;
    const startedWith = state.worksheet;
    const known = new Map(triage.jobs.map((j) => [j.id, j]));
    const replies = new Map<string, AppReplies>();
    const unknown: string[] = [];
    for (const raw of Array.isArray(args.items) ? args.items : []) {
      const item = (raw ?? {}) as Record<string, unknown>;
      const id = typeof item.job === 'string' ? item.job : '';
      if (!known.has(id)) {
        unknown.push(id || '(no job)');
        continue;
      }
      const reply: AppReplies = {};
      for (const format of FORMATS) {
        const text = replyText(item[format]);
        if (text !== undefined) reply[format] = text;
      }
      replies.set(id, reply);
    }
    if (!replies.size) {
      return failure(
        `No item named a job of this question${unknown.length ? ` (${unknown.join(', ')})` : ''}. Call diagram_inputs for its jobs.`,
        `沒有項目指明這題的工作${unknown.length ? `（${unknown.join('、')}）` : ''}。請用 diagram_inputs 取得工作列表。`,
      );
    }
    // The named jobs, and what is drawn on them (their requests come back as "next").
    const named = new Set(replies.keys());
    const jobs = triage.jobs.filter((j) => named.has(j.id) || (j.kind === 'answer' && j.on.kind === 'job' && named.has(j.on.jobId)));
    const run = await runFromApp(startedWith, { ...triage, jobs }, sides, replies, (key) => pagePictureOf(key));

    const byId = new Map(run.proposals.map((p) => [p.job.id, p]));
    const passes = (p: Proposal | undefined): boolean => !!p && named.has(p.job.id) && p.state === 'ready' && p.status !== 'failed' && !run.missing.has(p.job.id);
    const write = run.proposals.filter((p) => passes(p) && (!p.dependsOn || passes(byId.get(p.dependsOn))));
    const pictures: string[] = [];
    const refusedItems = run.proposals
      .filter((p) => named.has(p.job.id) && !write.includes(p))
      .map((p) => {
        const missing = run.missing.get(p.job.id);
        if (missing) {
          const asked = (run.asked.get(p.job.id) ?? []).filter((r) => r.format === missing);
          return { job: p.job.id, needs: missing, why: [`This job also needs a reply in format "${missing}". Its request is below; send the item again with both replies.`], requests: withPictures(asked, pictures) };
        }
        const base = p.dependsOn && !passes(byId.get(p.dependsOn)) ? [`It goes on ${p.dependsOn}, which was not written.`] : [];
        return { job: p.job.id, why: [...base, ...reasons(p)], ...(notes(p).length ? { notes: notes(p) } : {}) };
      });
    const next = run.proposals
      .filter((p) => !named.has(p.job.id) && run.missing.has(p.job.id) && (!p.dependsOn || write.some((w) => w.job.id === p.dependsOn)))
      .map((p) => ({ job: p.job.id, needs: run.missing.get(p.job.id), requests: withPictures((run.asked.get(p.job.id) ?? []).filter((r) => r.format === run.missing.get(p.job.id)), pictures) }));

    let written: Array<{ job: string; blockId: string; notes?: string[] }> = [];
    if (write.length) {
      const store = ctx.state();
      if (store.worksheet.id !== startedWith.id) return OTHER_PAPER;
      const side = sideOf(sides);
      const copyIds = new Map(write.map((p) => [p.job.id, newId()]));
      const check = writeProposals(store.worksheet, write, side, byId, copyIds);
      if ('stale' in check) {
        return failure('The question changed while drawing; nothing was written. Call diagram_inputs again.', '繪畫期間這題有改動，未有寫入。請再次使用 diagram_inputs。');
      }
      // One commit = one ⌘Z.
      store.commit((draft) => {
        const done = writeProposals(draft, write, side, byId, copyIds);
        return 'worksheet' in done ? done.worksheet : draft;
      });
      const committed = ctx.state().worksheet;
      written = write.map((p) => ({ job: p.job.id, blockId: check.blocks.get(p.job.id) ?? '', ...(notes(p).length ? { notes: notes(p) } : {}) }));
      changed(ctx, { kind: 'diagrams', number: found.number, count: write.length }, committed);
    }
    const result = data({
      number: found.number,
      written,
      refused: refusedItems,
      ...(unknown.length ? { unknownJobs: unknown } : {}),
      ...(next.length ? { next } : {}),
      note: written.length
        ? `${UNDO_NOTE} Answer drawings print in red only in the teacher's version and the marking scheme.`
        : 'Nothing was written.',
    });
    return attach(written.length ? result : { ...result, isError: !next.length }, pictures);
  },
};
