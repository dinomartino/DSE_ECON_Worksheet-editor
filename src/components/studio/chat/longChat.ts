import { aiErrorInfo } from '@/ai/errors';
import type { AiClient, AiErrorInfo } from '@/ai/types';
import { checkDraft, changeSize, draftQuestion, exampleParts, layoutLocally, outline, sameOutline, draftSize, MAX_BANK_EXAMPLES, MAX_MINE_EXAMPLES, questionText, requestSize, topicKeyPoints, repeatedMc, repeatedQuestion, sureTopicOfTags, topicOfCode, topicOfTags, type DraftNote, type DraftSize, type LqDraft, type LqChangeHow, type LqDraftDeps, type LqExample, type TopicReference } from '@/lqDraft';
import { sidesOf } from '@/questionStudio/session';
import type { TurnPart } from '@/questionStudio/understand';
import { MAX_EXAMPLES } from '@/questionStudio/types';
import { drqsOf, type AiTurn, type Chat, type ChatRef, type LongChatDraft, type LongRef, type Note, type Step, type Turn } from './chatTypes';
import { referenceOfExample, referenceOfSource } from '@/questionChat/references';
import type { CorpusDoc } from '@/questionStudio/nearCopy';
import { asksNewFigures, onlyHowToWrite } from '@/questionStudio/sameQuestion';
import { questionMarks } from '@/model/marks';
import type { KeyPick } from './engine';
import type { LongEngine } from './longEngine';

/**
 * Long questions in the ✦ Write chat (k-0827: k-0797's Draft an LQ moved out of its dialog).
 * With ⚙ set to LQ a message writes one whole long question: the AI picks the topic, reading the
 * teacher's references with their words (or it is the references' own, when the words say nothing
 * but how to write it, u-e05m), real long questions on it
 * are found (the teacher's picks first), and one request writes it with its scheme. It shows as
 * a card in the reply and as a dashed draft on the page; Accept puts it in, one ⌘Z. Try again
 * keeps the card and makes a new version (the last one sent, so it differs); a changed key point
 * finds real long questions on it again. Each message is a new request: the engine writes, it
 * does not edit (that is step 3's Modify).
 */

/** What the long-question and DRQ actions use of the chat store (its closure's helpers). */
export interface WriterContext {
  active(): Chat;
  chat(chatId: string): Chat | undefined;
  edit(chatId: string, fn: (chat: Chat) => Chat): void;
  editTurn(chatId: string, turnId: string, fn: (turn: AiTurn) => AiTurn): void;
  setStep(chatId: string, turnId: string, step: Step): void;
  addNote(chatId: string, turnId: string, note: Note): void;
  pushTurns(chatId: string, ...turns: Turn[]): void;
  aiTurn(): AiTurn;
  newId(): string;
  running(): boolean;
  exclusive(chatId: string, turnId: string, count: number, body: (signal: AbortSignal) => Promise<void>): Promise<void>;
  failTurn(chatId: string, turnId: string, error: AiErrorInfo): void;
  settle(chatId: string, turnId: string): void;
  noteGrounded(chatId: string, turnId: string, passages: number): void;
  /** The client as the review record wraps it (k-0598), or itself. */
  traced(chatId: string, turnId: string, client: AiClient, provider: string): AiClient;
  /** Retry for a reply: what to run again. */
  remember(turnId: string, again: () => Promise<void>): void;
}

export interface LongContext extends WriterContext {
  engine: LongEngine;
}

/**
 * The references a planned New run was sent with (k-0901): taken out of the box at Go, so the
 * run (and its Try again) reads them from here. `topic`: "one more like Q3 (draft)" on an LQ
 * draft, written on that draft's topic with no pick request.
 */
export interface SentRefs {
  refs: ChatRef[];
  longRefs: LongRef[];
  topic?: string;
  /** Which of the LQs one Go writes this is, from 0: "two like these, change the numbers" repeats each reference in turn (u-e05m). */
  at?: number;
}

/**
 * An LQ draft as a long question to write like (k-0901, "one more like Q3 (draft)"): its question
 * and scheme as Accept would put it on the paper, the teacher's own, under `label` (the plan's name for it).
 */
export function longRefOfDraft(draft: LongChatDraft, label: string): LongRef {
  const question = draftQuestion(draft.draft, { keyPoint: draft.keyPoints[0], ...(draft.topic ? { topic: draft.topic } : {}), answerSpace: false });
  const example: LqExample = { id: `draft:${draft.id}`, from: 'mine', label, question, marks: questionMarks(question), ...(draft.topic ? { topic: draft.topic } : {}) };
  return { example, who: 'you', ...(draft.keyPoints[0] ? { keyPoint: draft.keyPoints[0] } : {}) };
}

export interface LongActions {
  /** False when already there or the chat holds `MAX_EXAMPLES` references. */
  addLongReference(example: LqExample, keyPoint?: string): boolean;
  /** A new LQ request in the open chat. Empty words write one like the LQ reference (none: nothing). */
  sendLong(text: string, sent?: SentRefs): Promise<void>;
  /** Another try at an LQ draft: a new version of its card. */
  tryAgainLong(draftId: string): Promise<void>;
  /** The teacher's key point for the newest LQ (never required): asks before writing again. */
  changeLongPick(draftId: string, code: string): void;
  /**
   * The chat's change to an LQ draft (k-0906), as an MC draft's: the words (and how, and what they
   * touch) change this draft, and it gets a new version. One write request; no pick, no search.
   */
  changeLong(draftId: string, text: string, how: LqChangeHow, parts: readonly TurnPart[]): Promise<void>;
}

/** The most examples one LQ request carries: the teacher's picks first, then the finder's. */
export const MAX_LONG_EXAMPLES = MAX_BANK_EXAMPLES + MAX_MINE_EXAMPLES;

/** The next draft number, counting MC, LQ and DRQ drafts alike ("Draft 4"), never reused. */
export const nextDraftNo = (chat: Chat): number => Math.max(0, ...chat.drafts.map((d) => d.no), ...(chat.longDrafts ?? []).map((d) => d.no), ...drqsOf(chat).map((d) => d.no)) + 1;

/** An LQ draft still on offer (open, or accepted and not yet in the paper). */
export const longAcceptable = (d: LongChatDraft): boolean => d.state === 'open' || d.state === 'accepted';

/** The words the AI picks a key point from when the teacher typed none: their reference's question. */
// k-0970: as the writer is shown it, an excerpt's empty part over sub-parts opened out (`lqDraft/layout.ts:exampleParts`).
const refWords = (refs: readonly LongRef[], sides: readonly ('en' | 'zh')[]) =>
  refs.map((r) => questionText({ ...r.example.question, parts: exampleParts(r.example) }, sides[0] ?? 'en')).join('\n\n');

/** The same for MC references (u-hojd: an LQ may be drafted from MC references alone). */
const mcWords = (refs: readonly ChatRef[], sides: readonly ('en' | 'zh')[]) => refs.map((r) => Object.values(referenceOfSource(r.source, sides.slice(0, 1)).text).join('\n')).join('\n\n');

/**
 * A long reference's tags, its own and its parts' (k-0841's view reads the LQ topic from them):
 * after its bank topic file and the key point it was picked with (k-0840).
 */
const tagsOf = (ref: LongRef): string[] => [...(ref.example.question.tags ?? []), ...ref.example.question.parts.flatMap((p) => p.tags ?? [])];

/** A picked question as the topic decision knows it: its topic, whether that is certain, and what the AI reads. */
interface PickedQuestion {
  topic?: string;
  sure: boolean;
  read(sides: readonly ('en' | 'zh')[]): TopicReference;
}

/**
 * A question's topic from the key point it was picked with, else its tags. Several topics may
 * share a key point (B.costs: three), so it is `sure` only when one of the two names that topic alone.
 */
function topicOfPick(point: readonly string[], tags: readonly string[]): Pick<PickedQuestion, 'topic' | 'sure'> {
  const topic = topicOfTags(point) ?? topicOfTags(tags);
  return topic ? { topic, sure: [sureTopicOfTags(point), sureTopicOfTags(tags)].includes(topic) } : { sure: false };
}

const pickedLong = (r: LongRef): PickedQuestion => {
  const at = r.example.topic ? { topic: r.example.topic, sure: true } : topicOfPick(r.keyPoint ? [r.keyPoint] : [], tagsOf(r));
  return { ...at, read: (sides) => ({ ...(at.sure ? { topic: at.topic } : {}), text: referenceOfExample(r.example, sides.slice(0, 1)).text }) };
};

const pickedMc = (r: ChatRef): PickedQuestion => {
  const at = topicOfPick(r.keyPoint ? [r.keyPoint] : [], []);
  return { ...at, read: (sides) => ({ ...(at.sure ? { topic: at.topic } : {}), text: referenceOfSource(r.source, sides.slice(0, 1)).text }) };
};

/** The topic the picked questions agree on; undefined when one has none or they differ (then the AI reads them). `certain`: guesses don't count. */
function agreedTopic(picked: readonly PickedQuestion[], certain: boolean): string | undefined {
  const topics = new Set(picked.map((p) => (certain && !p.sure ? undefined : p.topic)));
  return topics.size === 1 ? [...topics][0] : undefined;
}

/** The teacher's MC references (u-hojd: mixed references): they go with an LQ request too. */
const mcRefsOf = (chat: Chat): ChatRef[] => chat.refs.filter((r) => r.who === 'you');
const labelsFrom = (examples: readonly LqExample[], from: LqExample['from']): string[] => examples.filter((e) => e.from === from).map((e) => e.label);

export function longActions(ctx: LongContext): LongActions {
  /** The real long questions each draft was last written with (this session only: Try again reuses them). */
  const examplesOf = new Map<string, LqExample[]>();
  /** The MC references each draft was written with (this session only: Try again sends them again). */
  const mcOf = new Map<string, ChatRef[]>();
  /** The size each draft was written to, how many of its examples the teacher picked, and the question it repeats with new figures (Try again keeps them). */
  const sizeOf = new Map<string, { size: DraftSize; picked: number; repeats?: readonly CorpusDoc[] }>();

  async function resolve(chatId: string, turnId: string, signal: AbortSignal): Promise<LqDraftDeps | undefined> {
    const resolved = await ctx.engine.resolve();
    if (signal.aborted) return undefined;
    if (!resolved.ok) {
      ctx.editTurn(chatId, turnId, (t) => ({ ...t, error: resolved.error }));
      return undefined;
    }
    const client = ctx.traced(chatId, turnId, resolved.deps.client, resolved.deps.preset.id);
    return client === resolved.deps.client ? resolved.deps : { ...resolved.deps, client };
  }

  const stopped = (chatId: string, turnId: string) => {
    ctx.editTurn(chatId, turnId, (t) => ({ ...t, steps: t.steps.map((s) => (s.state === 'run' ? { ...s, state: 'fail' } : s)) }));
    ctx.addNote(chatId, turnId, { kind: 'stopped' });
  };

  /**
   * Pick (unless known), find, write. `target`: Try again on that draft (a new version, the
   * last one sent); else a new draft from the chat's request and LQ references.
   */
  async function write(chatId: string, turnId: string, text: string, signal: AbortSignal, target?: LongChatDraft, sent?: SentRefs) {
    const chat = ctx.chat(chatId);
    if (!chat) return;
    let refs = target ? [] : (sent?.longRefs ?? chat.longRefs ?? []);
    let mcRefs = target ? (mcOf.get(target.id) ?? []) : (sent?.refs ?? mcRefsOf(chat));
    const marks = target ? target.marks : chat.settings.marks;
    const parts = target ? target.parts : chat.settings.parts;
    // u-28of: the size is the teacher's typed words, else ⚙, else their picked LQs' shape; Any alone is no size.
    let kept = target ? sizeOf.get(target.id) : undefined;
    let fromItself = false;
    // u-e05m: a version of a question with new figures, tried again after the app was closed: its
    // reference is gone, so the draft itself (the same question) is the one to repeat.
    if (target?.text && !target.pickChanged && !kept && asksNewFigures(target.text) && onlyHowToWrite(target.text)) {
      const self = longRefOfDraft(target, '').example;
      examplesOf.set(target.id, [self]);
      fromItself = true;
      kept = { size: draftSize('', {}, [self]), picked: 1, repeats: [repeatedQuestion(self)] };
    }
    const sides = target ? target.sides : sidesOf(chat.settings.language);
    // What the AI reads: the teacher's words, else (one like my reference) the references themselves.
    const asked = target ? (target.text ?? text) : text.trim() || refWords(refs, sides) || mcWords(mcRefs, sides);
    const deps = await resolve(chatId, turnId, signal);
    if (!deps) return;

    // k-0840: the draft is on one of our LQ topics (`@lq:<key>`), its EDB key points underneath.
    // A draft from before k-0840 has key points only and keeps them.
    let topic = target ? target.topic : undefined;
    let keyPoints = target?.keyPoints ?? [];
    let picks: KeyPick[] = target ? [{ code: topic ?? keyPoints[0] ?? '', reason: '', reasonZh: '' }] : [];
    // ⚙'s topic, else (one more like an LQ draft, k-0901) that draft's.
    const setTopic = !target ? (chat.settings.topic ?? sent?.topic) : undefined;
    // u-e05m: the topic is the references' unless the words name another. `follow` is the one a
    // "change the number" is about: the LQ picked first (each in turn when several are written), else the MC.
    const words = target ? '' : text.trim();
    const at = sent?.at ?? 0;
    const followLong = refs.length ? refs[at % refs.length] : undefined;
    const followMc = !followLong && mcRefs.length ? mcRefs[at % mcRefs.length] : undefined;
    const follow = target ? undefined : followLong ? pickedLong(followLong) : followMc ? pickedMc(followMc) : undefined;
    const howOnly = onlyHowToWrite(words);
    const newFigures = Boolean(follow && words && asksNewFigures(words));
    /** Whether this is the followed question again with new figures. */
    let again = newFigures && (howOnly || (setTopic !== undefined && setTopic === follow?.topic));
    const about = !follow ? [] : again ? [follow] : [...refs.map(pickedLong), ...mcRefs.map(pickedMc)];
    // Words that only say how to write it leave the topic to the references, when they say it for certain (an empty box: as they say it).
    const refTopic = howOnly ? agreedTopic(about, words !== '') : undefined;
    if (target) {
      ctx.setStep(chatId, turnId, { kind: 'pick', state: 'done', picks, by: target.pickChanged ? 'you' : 'draft' });
    } else if (setTopic && topicOfCode(setTopic) && !(again && refTopic)) {
      // The teacher set the topic in ⚙: no request for it.
      picks = [{ code: setTopic, reason: '', reasonZh: '' }];
      ctx.setStep(chatId, turnId, { kind: 'pick', state: 'done', picks, by: chat.settings.topic ? 'you' : 'draft' });
    } else if (refTopic) {
      // "One like my reference", "change the number": its own topic, no request for it.
      picks = [{ code: refTopic, reason: '', reasonZh: '' }];
      ctx.setStep(chatId, turnId, { kind: 'pick', state: 'done', picks, by: 'computer' });
    } else {
      ctx.setStep(chatId, turnId, { kind: 'pick', state: 'run', picks: [], by: 'ai' });
      const picked = await ctx.engine.pick(words, deps, signal, about.map((p) => p.read(sides)));
      if (signal.aborted) return stopped(chatId, turnId);
      if (!picked.ok) return ctx.failTurn(chatId, turnId, picked.error);
      picks = picked.picks;
      // Loose words ("recreate this for my class, other numbers"): the AI says whether they want the
      // same question; never on another topic than that question's.
      if (!again && follow && words) again = (picked.sameQuestion ?? newFigures) && (!follow.sure || picks.some((p) => p.code === follow.topic));
      if (again && follow?.sure) picks = picks.filter((p) => p.code === follow.topic).concat(picks.filter((p) => p.code !== follow.topic));
      ctx.setStep(chatId, turnId, { kind: 'pick', state: 'done', picks, by: 'ai' });
    }
    // The same question again (u-e05m): only the followed one goes to the writer, in its own size
    // (the words' own size still wins), so nothing pulls the draft to another case.
    const repeats: readonly CorpusDoc[] = target
      ? target.pickChanged ? [] : (kept?.repeats ?? [])
      : !again ? [] : followLong ? [repeatedQuestion(followLong.example)] : followMc ? [repeatedMc(followMc.source)] : [];
    if (!target && repeats.length) {
      refs = followLong ? [followLong] : [];
      mcRefs = followMc ? [followMc] : [];
    }
    const set = !target && followLong && repeats.length ? {} : { marks, parts };
    const size = kept?.size ?? (target ? requestSize({ marks, parts }) : draftSize(text, set, refs.map((r) => r.example)));
    if (!target) {
      topic = picks.map((p) => p.code).find((code) => topicOfCode(code));
      keyPoints = topic ? topicKeyPoints(topic) : [];
    }
    if (!topic && !keyPoints.length) {
      ctx.settle(chatId, turnId);
      ctx.addNote(chatId, turnId, { kind: 'noPick' });
      return;
    }

    let examples = target && !target.pickChanged ? examplesOf.get(target.id) : !target && followLong && repeats.length ? [followLong.example] : undefined;
    // Examples found again for a changed topic are the finder's, none of them the teacher's pick.
    const picked = target ? (examples ? (kept?.picked ?? 0) : 0) : refs.length;
    if (!examples) {
      ctx.setStep(chatId, turnId, { kind: 'refs', state: 'run', labels: [], long: true });
      const mine = refs.map((r) => r.example);
      const found = await ctx.engine.examples(keyPoints, size.marks, { signal, exclude: new Set(mine.map((e) => e.id)), ...(topic ? { topic } : {}) });
      if (signal.aborted) return stopped(chatId, turnId);
      const chosen = found.slice(0, Math.max(0, MAX_LONG_EXAMPLES - mine.length));
      examples = [...mine, ...chosen];
      const foundOwn = labelsFrom(chosen, 'mine');
      ctx.setStep(chatId, turnId, { kind: 'refs', state: 'done', labels: labelsFrom(chosen, 'bank'), long: true, ...(foundOwn.length ? { own: foundOwn } : {}) });
    }

    ctx.setStep(chatId, turnId, { kind: 'write', state: 'run', count: 1, long: true });
    // The same question asked for again: the last version of it, so the figures differ from that too.
    const earlier = repeats.length ? [...(ctx.chat(chatId)?.longDrafts ?? [])].reverse().find((d) => sizeOf.get(d.id)?.repeats?.[0]?.id === repeats[0].id) : undefined;
    const previous: LqDraft | undefined = target?.draft ?? earlier?.draft;
    const mcReferences = mcRefs.map((r) => ({ text: referenceOfSource(r.source, sides).text }));
    const { out, grounded } = await ctx.engine.write(
      { text: asked, marks, ...(parts ? { parts } : {}), size, ...(picked ? { picked } : {}), ...(topic ? { topic } : {}), keyPoints, sides, examples, ...(mcReferences.length ? { mcReferences } : {}), ...(repeats.length ? { repeats } : {}), ...(previous ? { previous } : {}) },
      deps,
      signal,
    );
    if (signal.aborted || (!out.ok && 'error' in out && out.error.kind === 'cancelled')) return stopped(chatId, turnId);
    if (!out.ok) {
      if ('fails' in out) {
        ctx.addNote(chatId, turnId, { kind: 'longFailed', fails: out.fails });
        return ctx.failTurn(chatId, turnId, aiErrorInfo('badOutput', deps.preset.id));
      }
      return ctx.failTurn(chatId, turnId, out.error);
    }
    ctx.setStep(chatId, turnId, { kind: 'write', state: 'done', count: 1, long: true });
    ctx.noteGrounded(chatId, turnId, grounded);
    ctx.settle(chatId, turnId);
    // Real = the Past paper bank's; the teacher's own LQ and MC references are named apart (k-0827 live run).
    const labels = target && fromItself ? target.examples : labelsFrom(examples, 'bank');
    const ownLabels = target && fromItself ? (target.own ?? []) : [...labelsFrom(examples, 'mine'), ...mcRefs.map((r) => r.source.label)];
    const own = ownLabels.length ? { own: ownLabels } : {};
    if (target) {
      examplesOf.set(target.id, examples);
      mcOf.set(target.id, mcRefs);
      sizeOf.set(target.id, { size, picked, ...(repeats.length ? { repeats } : {}) });
      let version = 1;
      ctx.edit(chatId, (c) => ({
        ...c,
        longDrafts: (c.longDrafts ?? []).map((d) => {
          if (d.id !== target.id) return d;
          const { pickChanged: _was, own: _own, ...rest } = d;
          void _was;
          void _own;
          const older = [...d.older, d.draft];
          version = older.length + 1;
          return { ...rest, draft: out.draft, older, notes: out.notes, ...(topic ? { topic } : {}), keyPoints, examples: labels, ...own, state: 'open' };
        }),
      }));
      ctx.editTurn(chatId, turnId, (t) => ({ ...t, longIds: [target.id] }));
      ctx.addNote(chatId, turnId, { kind: 'changed', draftNo: target.no, version });
      return;
    }
    const id = ctx.newId();
    examplesOf.set(id, examples);
    mcOf.set(id, mcRefs);
    sizeOf.set(id, { size, picked, ...(repeats.length ? { repeats } : {}) });
    let no = 0;
    ctx.edit(chatId, (c) => {
      no = nextDraftNo(c);
      const made: LongChatDraft = { id, no, text: asked, draft: out.draft, older: [], notes: out.notes, ...(topic ? { topic } : {}), keyPoints, ...(marks ? { marks } : {}), ...(parts ? { parts } : {}), sides, examples: labels, ...own, state: 'open', turnId };
      return { ...c, lastText: text, longDrafts: [...(c.longDrafts ?? []), made] };
    });
    ctx.editTurn(chatId, turnId, (t) => ({ ...t, longIds: [id] }));
    ctx.addNote(chatId, turnId, { kind: 'longReady', draftNo: no, notes: out.notes.length });
  }

  /**
   * A change (k-0906): the draft as it is now goes to the writer with the teacher's words, and
   * comes back as its next version. Its topic and key points stay; its size stays unless the
   * words state one. A reply that can't be built leaves the draft as it was.
   */
  async function change(chatId: string, turnId: string, target: LongChatDraft, text: string, how: LqChangeHow, parts: readonly TurnPart[], signal: AbortSignal) {
    // k-0970: a layout asked alone ("make it (a) and (b) only", "swap (a) and (b)", "remove (c)") is made here: no AI, the words, marks and schemes moved as they are.
    const local = layoutLocally(target.draft, text);
    if (local) return keepChange(chatId, turnId, target, local);
    const deps = await resolve(chatId, turnId, signal);
    if (!deps) return;
    ctx.setStep(chatId, turnId, { kind: 'write', state: 'run', count: 1, long: true });
    const size = changeSize(text, target.draft);
    const { out, grounded } = await ctx.engine.write(
      { text, size, ...(target.topic ? { topic: target.topic } : {}), keyPoints: target.keyPoints, sides: target.sides, examples: [], edit: { question: target.draft, how, parts } },
      deps,
      signal,
    );
    if (signal.aborted || (!out.ok && 'error' in out && out.error.kind === 'cancelled')) return stopped(chatId, turnId);
    if (!out.ok) {
      if ('fails' in out) {
        ctx.addNote(chatId, turnId, { kind: 'longFailed', fails: out.fails });
        return ctx.failTurn(chatId, turnId, aiErrorInfo('badOutput', deps.preset.id));
      }
      return ctx.failTurn(chatId, turnId, out.error);
    }
    ctx.setStep(chatId, turnId, { kind: 'write', state: 'done', count: 1, long: true });
    ctx.noteGrounded(chatId, turnId, grounded);
    ctx.settle(chatId, turnId);
    keepChange(chatId, turnId, target, out.draft, out.notes);
  }

  /**
   * The changed draft as the card's next version. A layout change made here (`notes` absent) is
   * checked again for its shape (its parts' letters moved); the notes on its words (terms, a near
   * copy) still hold, since no word changed.
   */
  function keepChange(chatId: string, turnId: string, target: LongChatDraft, draft: LqDraft, notes?: DraftNote[]) {
    if (!notes) {
      // Made on this computer: no "Wrote the LQ" step, since nothing was written.
      const shape = checkDraft(draft, { sides: target.sides, size: changeSize('', draft), glossary: null, corpus: null }).notes;
      notes = [...shape, ...target.notes.filter((n) => n.code === 'term' || n.code === 'nearCopy')];
    }
    const kept = notes;
    let version = 1;
    ctx.edit(chatId, (c) => ({
      ...c,
      longDrafts: (c.longDrafts ?? []).map((d) => {
        if (d.id !== target.id) return d;
        const older = [...d.older, d.draft];
        version = older.length + 1;
        return { ...d, draft, older, notes: kept, state: 'open' };
      }),
    }));
    ctx.editTurn(chatId, turnId, (t) => ({ ...t, longIds: [target.id] }));
    // k-0970: a change of layout shows it before and after, leaf by leaf with marks.
    const before = outline(target.draft);
    const after = outline(draft);
    ctx.addNote(chatId, turnId, { kind: 'changed', draftNo: target.no, version, ...(sameOutline(before, after) ? {} : { layout: { before, after } }) });
  }

  const actions: LongActions = {
    addLongReference(example, keyPoint) {
      const chat = ctx.active();
      const long = chat.longRefs ?? [];
      const mc = chat.refs.filter((r) => r.who === 'you').length;
      if (long.some((r) => r.example.id === example.id) || long.length + mc >= MAX_EXAMPLES) return false;
      ctx.edit(chat.id, (c) => ({ ...c, longRefs: [...(c.longRefs ?? []), { example, who: 'you', ...(keyPoint ? { keyPoint } : {}) }] }));
      return true;
    },

    async sendLong(text, sent) {
      if (ctx.running()) return;
      const chat = ctx.active();
      // References of either kind (u-hojd): an LQ may follow MC references too. As sent, when a plan took them out of the box (k-0901).
      const labels = [...(sent?.longRefs ?? chat.longRefs ?? []).map((r) => r.example.label), ...(sent?.refs ?? mcRefsOf(chat)).map((r) => r.source.label)];
      const words = text.trim();
      if (!words && labels.length === 0) return;
      const chatId = chat.id;
      const user: Turn = { id: ctx.newId(), role: 'user', text: words, refs: labels };
      const ai = ctx.aiTurn();
      ctx.pushTurns(chatId, user, ai);
      ctx.remember(ai.id, () => actions.sendLong(text, sent));
      await ctx.exclusive(chatId, ai.id, 0, async (signal) => {
        if (labels.length) ctx.setStep(chatId, ai.id, { kind: 'read', state: 'done', labels });
        await write(chatId, ai.id, words, signal, undefined, sent);
      });
    },

    async tryAgainLong(draftId) {
      if (ctx.running()) return;
      const chat = ctx.active();
      const target = chat.longDrafts?.find((d) => d.id === draftId);
      if (!target || target.state === 'added') return;
      const ai = ctx.aiTurn();
      ctx.pushTurns(chat.id, ai);
      ctx.remember(ai.id, () => actions.tryAgainLong(draftId));
      await ctx.exclusive(chat.id, ai.id, 0, async (signal) => {
        // The draft as it is now (a key point changed since the button was pressed, too).
        const now = ctx.chat(chat.id)?.longDrafts?.find((d) => d.id === draftId) ?? target;
        await write(chat.id, ai.id, '', signal, now);
      });
    },

    async changeLong(draftId, text, how, parts) {
      if (ctx.running()) return;
      const chat = ctx.active();
      const target = chat.longDrafts?.find((d) => d.id === draftId);
      // A draft added to the paper is a question of the paper now: the question chat changes it.
      if (!target || target.state === 'added') return;
      const words = text.trim();
      const user: Turn = { id: ctx.newId(), role: 'user', text: words, refs: [], draftNo: target.no };
      const ai = ctx.aiTurn();
      ctx.pushTurns(chat.id, user, ai);
      ctx.remember(ai.id, () => actions.changeLong(draftId, text, how, parts));
      await ctx.exclusive(chat.id, ai.id, 0, async (signal) => {
        const now = ctx.chat(chat.id)?.longDrafts?.find((d) => d.id === draftId) ?? target;
        await change(chat.id, ai.id, now, words, how, parts, signal);
      });
    },

    changeLongPick(draftId, code) {
      const chat = ctx.active();
      const target = chat.longDrafts?.find((d) => d.id === draftId);
      if (!target || (target.topic ?? target.keyPoints[0]) === code) return;
      // k-0840: an LQ topic brings its key points; a key point (a draft from before) stays one.
      const on = topicOfCode(code) ? { topic: code, keyPoints: topicKeyPoints(code) } : { keyPoints: [code] };
      ctx.edit(chat.id, (c) => ({ ...c, longDrafts: (c.longDrafts ?? []).map((d) => (d.id === draftId ? { ...d, ...on, pickChanged: true } : d)) }));
      const open = target.state !== 'added' && target.state !== 'rejected';
      const turn: AiTurn = { ...ctx.aiTurn(), notes: [{ kind: 'pickChanged', code }], ...(open ? { ask: { kind: 'rewrite', code, long: draftId } } : {}) };
      ctx.pushTurns(chat.id, turn);
    },
  };
  return actions;
}
