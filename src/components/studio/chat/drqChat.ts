import { aiErrorInfo } from '@/ai/errors';
import type { AiErrorInfo } from '@/ai/types';
import { cameThrough, comparedNotes, drqQuestion, type DrqDraft, MAX_DRQ_EXAMPLES, type DrqArticle, type DrqDeps, type DrqExample, type DrqPlan, type DrqRequest } from '@/drqDraft';
import type { Glossary } from '@/glossary/types';
import { questionMarks } from '@/model/marks';
import { sidesOf } from '@/questionStudio/session';
import { changeSaid, planKeyPoints, setsMarks, planOfDraft, planTotal } from '../drq/drqEdit';
import { drqShown, drqsOf, withDrqs, type AiTurn, type Chat, type DrqChatDraft, type DrqNewsFact, type DrqVersion, type LongRef, type Turn } from './chatTypes';
import { tagsOf, type DrqEngine } from './drqEngine';
import { nextDraftNo, type SentRefs, type WriterContext } from './longChat';

/**
 * Whole data-response questions in the ✦ Write chat (k-1029, plan k-0830 § 2 Phase 2c). Two paid
 * steps with the teacher between them: the first reply is a plan (Sources, parts, key points,
 * marks) that costs little and that they may edit; Write makes the whole DRQ of it. Try again
 * sends the last one so the next differs; a change in words writes only the pieces it touches
 * (k-1037), and the reply says which. Every write is a new version of the one card. Nothing reaches the paper before Accept.
 */

/** What a DRQ is started from: a message, or a news brief (`panel/drqStart.ts`). */
export interface DrqStart {
  text: string;
  brief?: string[];
  /** The facts the teacher confirmed from the news: all the writer is told of it, and all that is saved. */
  news?: DrqNewsFact[];
  /** The articles those came from, while they are open: only compared with what is written, here, and never sent or saved (k-1038). */
  articles?: DrqArticle[];
  marks?: number;
  keyPoints?: string[];
}

export interface DrqActions {
  /** A new DRQ, planned. `sent`: the references it goes with (`like`: "one more like Q12", first). */
  planDrq(start: DrqStart, sent?: SentRefs): Promise<void>;
  /** The teacher's edit of the plan. */
  setDrqPlan(id: string, plan: DrqPlan): void;
  /** Another plan for the same request, in place of this one. */
  planDrqAgain(id: string): Promise<void>;
  /** The DRQ written from the plan as it is now: its first version, or a new one. */
  writeDrq(id: string): Promise<void>;
  /** Another try on the same plan, clearly different. */
  tryAgainDrq(id: string): Promise<void>;
  /** The DRQ on the card changed as the words say; one on the paper too, whose question waits for Put it in (k-1058). */
  changeDrq(id: string, text: string): Promise<void>;
  /** The news article given again as text: every version not compared with it is, on this computer (k-1038). `glossary`: its terms are nobody's own words. */
  compareDrq(id: string, article: string, glossary?: Glossary | null): void;
  /** Shows another version: the page and Accept follow. */
  showDrqVersion(id: string, at: number): void;
}

/** A DRQ Accept can put into the paper: written, and open or accepted. */
export const drqAcceptable = (d: DrqChatDraft): boolean => (d.state === 'open' || d.state === 'accepted') && drqShown(d) !== undefined;
/** A plan the teacher has still to write or discard. */
export const drqWaiting = (d: DrqChatDraft): boolean => d.versions.length === 0 && d.state === 'open';

/** A long question with lettered Sources: a DRQ, whose shape a new one can follow. */
const isDrqRef = (r: LongRef): boolean => r.example.question.blocks.some((b) => b.kind === 'source');
const exampleOf = ({ example }: LongRef): DrqExample => ({ id: example.id, label: example.label, question: example.question, marks: example.marks });

/** A DRQ of the chat as a question to write like, under its plan's name for it ("Q3 (draft)"). */
export function refOfDrq(d: DrqChatDraft, label: string): LongRef | undefined {
  const shown = drqShown(d);
  if (!shown) return undefined;
  const question = drqQuestion(shown.draft, { answerSpace: false });
  return { who: 'you', example: { id: `draft:${d.id}`, label, question, marks: questionMarks(question), from: 'mine' } };
}

/** The confirmed facts as the writer gets them: one entry an outlet and date, for its credit. */
export function confirmedArticles(news: readonly DrqNewsFact[]): DrqArticle[] {
  const facts = new Map<string, string[]>();
  for (const f of news) {
    const label = [f.outlet, f.date].filter(Boolean).join(', ');
    facts.set(label, [...(facts.get(label) ?? []), f.text]);
  }
  return [...facts].map(([label, lines]) => ({ label, text: lines.join('\n'), confirmed: true }));
}

/** The words of each change asked of this DRQ before the reply `turnId`. */
function changesSaid(turns: readonly Turn[], d: DrqChatDraft, turnId: string): string[] {
  return turns.flatMap((t, i) => {
    const reply = turns[i + 1];
    return t.role === 'user' && t.draftNo === d.no && reply?.role === 'ai' && reply.drqId === d.id && reply.id !== turnId ? [t.text] : [];
  });
}

/** What the chat knows of an accepted DRQ's question in the open paper (`panel/drqPaper.ts`); undefined when it is gone, or no longer has its Sources and parts. */
export type DrqPaper = (d: DrqChatDraft) => { question: string; at: number; reads: DrqDraft; self: string } | undefined;

export function drqActions(ctx: WriterContext & { engine: DrqEngine; paper: DrqPaper }): DrqActions {
  /** The teacher's own DRQs each was asked to be like, and every whole DRQ its writer saw (this session only). */
  const ownOf = new Map<string, DrqExample[]>();
  const seenBy = new Map<string, DrqExample[]>();
  /** The news articles each was started from: this session only, never in the chat, which is saved (k-1038). */
  const articlesOf = new Map<string, DrqArticle[]>();

  const find = (chatId: string, id: string): DrqChatDraft | undefined => drqsOf(ctx.chat(chatId) ?? { turns: [] }).find((d) => d.id === id);
  const editDrq = (chatId: string, id: string, fn: (d: DrqChatDraft) => DrqChatDraft) => ctx.edit(chatId, (c) => withDrqs(c, (d) => (d.id === id ? fn(d) : d)));
  /** What the writer is asked: the teacher's words, else what their references say. */
  const asks = (text: string) => text || 'One more whole DRQ like the examples, on a different case with different figures.';
  /** What the teacher gave: their facts, those confirmed from the news, and its articles to compare with while they are open. */
  const given = (d: Pick<DrqChatDraft, 'brief' | 'news'>, id?: string): Pick<DrqRequest, 'brief' | 'articles' | 'neverCopy'> => {
    const open = (id && articlesOf.get(id)) || (d.news?.every((f) => f.table) ? [] : undefined);
    return { ...(d.brief ? { brief: d.brief } : {}), ...(d.news?.length ? { articles: confirmedArticles(d.news), ...(open ? { neverCopy: open } : {}) } : {}) };
  };
  const requestOf = (d: DrqChatDraft) => ({ sides: d.sides, ...given(d, d.id), ...(d.keyPoints?.length ? { keyPoints: d.keyPoints } : {}) });

  async function resolve(chatId: string, turnId: string, signal: AbortSignal): Promise<DrqDeps | undefined> {
    const resolved = await ctx.engine.resolve();
    if (signal.aborted) return void stopped(chatId, turnId);
    if (!resolved.ok) return void ctx.failTurn(chatId, turnId, resolved.error);
    return { ...resolved.deps, client: ctx.traced(chatId, turnId, resolved.deps.client, resolved.deps.preset.id) };
  }

  const stopped = (chatId: string, turnId: string) => {
    ctx.editTurn(chatId, turnId, (t) => ({ ...t, steps: t.steps.map((s) => (s.state === 'run' ? { ...s, state: 'fail' } : s)) }));
    ctx.addNote(chatId, turnId, { kind: 'stopped' });
  };

  /** A reply that could not be used, said on its turn; the DRQ stays as it was. */
  function failed(chatId: string, turnId: string, out: { error: AiErrorInfo } | { fails: string[]; failsZh: string[] }, deps: DrqDeps): void {
    if ('error' in out) return out.error.kind === 'cancelled' ? stopped(chatId, turnId) : ctx.failTurn(chatId, turnId, out.error);
    ctx.addNote(chatId, turnId, { kind: 'longFailed', fails: out.fails, failsZh: out.failsZh });
    ctx.failTurn(chatId, turnId, aiErrorInfo('badOutput', deps.preset.id));
  }

  /** The whole DRQs a call goes with: the teacher's own first, then the bank's. */
  async function examplesFor(chatId: string, turnId: string, own: readonly DrqExample[], keyPoints: readonly string[], signal: AbortSignal): Promise<{ all: DrqExample[]; bank: string[] }> {
    ctx.setStep(chatId, turnId, { kind: 'refs', state: 'run', labels: [], long: true, drq: true });
    const found = await ctx.engine.examples(keyPoints, { signal, limit: MAX_DRQ_EXAMPLES - own.length, exclude: new Set(own.map((e) => e.id)) });
    const bank = found.map((e) => e.label);
    if (!signal.aborted) ctx.setStep(chatId, turnId, { kind: 'refs', state: 'done', labels: bank, long: true, drq: true, ...(own.length ? { own: own.map((e) => e.label) } : {}) });
    return { all: [...own, ...found], bank };
  }

  /** The first call: the plan for `d`, put on it (or on the new one `keep` makes). */
  async function plan(chatId: string, turnId: string, d: Omit<DrqChatDraft, 'id' | 'no' | 'plan' | 'state' | 'versions' | 'at' | 'examples'>, own: readonly DrqExample[], keep: (plan: DrqPlan) => void, signal: AbortSignal) {
    const deps = await resolve(chatId, turnId, signal);
    if (!deps) return;
    const { all } = await examplesFor(chatId, turnId, own, d.keyPoints ?? [], signal);
    if (signal.aborted) return stopped(chatId, turnId);
    ctx.setStep(chatId, turnId, { kind: 'write', state: 'run', count: 1, long: true, drq: 'plan' });
    const { keyPoints } = d;
    const { out, grounded } = await ctx.engine.plan(
      { text: asks(d.text), sides: d.sides, examples: all, ...(d.marks ? { marks: d.marks } : {}), ...given(d), ...(keyPoints?.length ? { keyPoints } : {}) },
      deps,
      signal,
      // "One more like Q12", no words: the notes are looked up by what Q12 tests.
      { text: d.text, keyPoints: keyPoints?.length ? keyPoints : own.flatMap((e) => tagsOf(e.question)) },
    );
    if (signal.aborted) return stopped(chatId, turnId);
    if (!out.ok) return failed(chatId, turnId, out, deps);
    ctx.setStep(chatId, turnId, { kind: 'write', state: 'done', count: 1, long: true, drq: 'plan' });
    ctx.noteGrounded(chatId, turnId, grounded);
    ctx.settle(chatId, turnId);
    keep(out.plan);
  }

  /** The second call. `how`: from the plan, or another try. */
  async function write(chatId: string, turnId: string, id: string, how: { again?: true }, signal: AbortSignal) {
    const d = find(chatId, id);
    if (!d) return;
    const shown = drqShown(d);
    const deps = await resolve(chatId, turnId, signal);
    if (!deps) return;
    // Another try is on the plan of the version it follows. Otherwise the plan as edited.
    const on = how.again && shown ? shown.plan : d.plan;
    const keyPoints = planKeyPoints(on);
    const { all, bank } = await examplesFor(chatId, turnId, ownOf.get(id) ?? [], keyPoints, signal);
    if (signal.aborted) return stopped(chatId, turnId);
    ctx.setStep(chatId, turnId, { kind: 'write', state: 'run', count: 1, long: true, drq: 'write' });
    const total = planTotal(on);
    const asked = { text: d.text, ...(d.marks ? { marks: d.marks } : {}), examples: all };
    const { out, grounded } = await ctx.engine.write(
      // The total of the plan the teacher left, so an edited plan is not told two totals; the checks still read the one asked for.
      { ...requestOf(d), text: asks(d.text), marks: total, examples: all, plan: on, ...(how.again && shown ? { previous: shown.draft } : {}) },
      deps,
      signal,
      { keyPoints, check: asked },
    );
    if (signal.aborted) return stopped(chatId, turnId);
    if (!out.ok) return failed(chatId, turnId, out, deps);
    ctx.setStep(chatId, turnId, { kind: 'write', state: 'done', count: 1, long: true, drq: 'write' });
    ctx.noteGrounded(chatId, turnId, grounded);
    ctx.settle(chatId, turnId);
    seenBy.set(id, all);
    const own = (ownOf.get(id) ?? []).map((e) => e.label);
    const version = keepVersion(chatId, id, { draft: out.draft, notes: out.notes, plan: planOfDraft(out.draft, on) }, { examples: bank, own });
    ctx.addNote(chatId, turnId, version === 1 ? { kind: 'longReady', draftNo: d.no, notes: out.notes.length, drq: true } : { kind: 'changed', draftNo: d.no, version });
  }

  /** The DRQ on the card changed as `words` say: the pieces they touch and no others (`drqDraft/edit.ts`). */
  async function change(chatId: string, turnId: string, id: string, words: string, signal: AbortSignal) {
    const d = find(chatId, id);
    const shown = d && drqShown(d);
    if (!d || !shown) return;
    // On the paper (k-1058): from what the teacher reads there now, or on top of a change still waiting to go in.
    const on = d.state === 'added' ? ctx.paper(d) : undefined;
    const before = on && on.at === d.at ? on.reads : shown.draft;
    const deps = await resolve(chatId, turnId, signal);
    if (!deps) return;
    ctx.setStep(chatId, turnId, { kind: 'write', state: 'run', count: 1, long: true, drq: 'change' });
    // What earlier changes asked for is the teacher's own too: a figure they gave there is theirs.
    const told = [d.text, ...changesSaid(ctx.chat(chatId)?.turns ?? [], d, turnId)];
    const marks = [...told.slice(1), words].some(setsMarks) ? undefined : d.marks;
    // No models of shape are sent, but it must still never copy those it was written like.
    const { out, grounded } = await ctx.engine.edit(
      { text: told.join('\n'), words, draft: before, sides: d.sides, ...(marks ? { marks } : {}), ...given(d, id), examples: seenBy.get(id) ?? [], ...(on ? { self: on.self } : {}) },
      deps,
      signal,
      { keyPoints: planKeyPoints(shown.plan) },
    );
    if (signal.aborted) return stopped(chatId, turnId);
    if (!out.ok) return failed(chatId, turnId, out, deps);
    ctx.setStep(chatId, turnId, { kind: 'write', state: 'done', count: 1, long: true, drq: 'change' });
    ctx.noteGrounded(chatId, turnId, grounded);
    ctx.settle(chatId, turnId);
    const said = changeSaid(words, before, out.draft);
    // Nothing came out different: no version that reads the same as the last.
    if (!said.places.length && !said.also) return ctx.addNote(chatId, turnId, { kind: 'changed', draftNo: d.no, version: d.at + 1, places: [] });
    const since = on && on.at !== d.at ? shown.paper : undefined;
    const paper = on && (on.at === d.at ? { at: on.at, base: before, ...out.came } : since?.at === on.at ? { ...since, ...cameThrough(since, out.came) } : undefined);
    const version = keepVersion(chatId, id, { draft: out.draft, notes: out.notes, plan: planOfDraft(out.draft, shown.plan, before), from: d.at, ...(paper ? { paper } : {}) }, { examples: d.examples, own: d.own ?? [] }, on);
    ctx.addNote(chatId, turnId, { kind: 'changed', draftNo: d.no, version, ...said });
  }

  /** A new version on the card, shown; its number. */
  function keepVersion(chatId: string, id: string, made: DrqVersion, like: { examples: string[]; own: string[] }, on?: { question: string; at: number }): number {
    let version = 1;
    editDrq(chatId, id, (now) => {
      const versions = [...now.versions, made];
      version = versions.length;
      const { own: _own, ...rest } = now;
      void _own;
      return { ...rest, plan: made.plan, versions, at: version - 1, examples: like.examples, ...(like.own.length ? { own: like.own } : {}), ...(on ? { state: 'added', inPaper: { question: on.question, at: on.at } } : { state: 'open' }) };
    });
    return version;
  }

  /** One reply about a DRQ that is there: its turn, the run, and Try again on a failure. */
  async function reply(id: string, usable: (d: DrqChatDraft) => boolean, again: () => Promise<void>, body: (chat: Chat, d: DrqChatDraft, turnId: string, signal: AbortSignal) => Promise<void>, said?: string) {
    if (ctx.running()) return;
    const chat = ctx.active();
    const d = find(chat.id, id);
    if (!d || !usable(d)) return;
    const ai: AiTurn = { ...ctx.aiTurn(), drqId: id };
    const user: Turn[] = said === undefined ? [] : [{ id: ctx.newId(), role: 'user', text: said, refs: [], draftNo: d.no }];
    ctx.pushTurns(chat.id, ...user, ai);
    ctx.remember(ai.id, again);
    await ctx.exclusive(chat.id, ai.id, 0, (signal) => body(chat, d, ai.id, signal));
  }

  const off = (d: DrqChatDraft) => d.state !== 'added';
  const written = (d: DrqChatDraft) => off(d) && drqShown(d) !== undefined;

  const actions: DrqActions = {
    async planDrq(start, sent) {
      const text = start.text.trim();
      if (ctx.running() || (!text && !start.news?.length && !start.brief?.length && !sent?.longRefs.length)) return;
      const chat = ctx.active();
      const own = (sent?.longRefs ?? []).filter(isDrqRef).slice(0, MAX_DRQ_EXAMPLES).map(exampleOf);
      // A reference that is no DRQ gives its key point, not its shape.
      const hinted = [...(sent?.longRefs ?? []).filter((r) => !isDrqRef(r)), ...(sent?.refs ?? [])].flatMap((r) => r.keyPoint ?? []);
      const keyPoints = [...new Set([...(start.keyPoints ?? []), ...hinted])];
      const labels = [...(sent?.longRefs ?? []).map((r) => r.example.label), ...(sent?.refs ?? []).map((r) => r.source.label)];
      const user: Turn = { id: ctx.newId(), role: 'user', text, refs: labels };
      const ai = ctx.aiTurn();
      ctx.pushTurns(chat.id, user, ai);
      ctx.remember(ai.id, () => actions.planDrq(start, sent));
      const base = {
        text,
        sides: sidesOf(chat.settings.language),
        ...(start.brief?.length ? { brief: start.brief } : {}),
        ...(start.news?.length ? { news: start.news } : {}),
        ...(start.marks ? { marks: start.marks } : {}),
        ...(keyPoints.length ? { keyPoints } : {}),
      };
      await ctx.exclusive(chat.id, ai.id, 0, async (signal) => {
        if (labels.length) ctx.setStep(chat.id, ai.id, { kind: 'read', state: 'done', labels });
        await plan(
          chat.id,
          ai.id,
          base,
          own,
          (made) => {
            const id = ctx.newId();
            if (own.length) ownOf.set(id, own);
            if (start.articles?.length) articlesOf.set(id, start.articles);
            ctx.edit(chat.id, (c) => {
              const drq: DrqChatDraft = { id, no: nextDraftNo(c), ...base, plan: made, versions: [], at: 0, examples: [], state: 'open' };
              return { ...c, lastText: text, turns: c.turns.map((t) => (t.id === ai.id && t.role === 'ai' ? { ...t, drq, drqId: id } : t)) };
            });
          },
          signal,
        );
      });
    },

    setDrqPlan(id, next) {
      editDrq(ctx.active().id, id, (d) => (d.state === 'added' ? d : { ...d, plan: next }));
    },

    planDrqAgain: (id) =>
      reply(id, off, () => actions.planDrqAgain(id), (chat, d, turnId, signal) => plan(chat.id, turnId, d, ownOf.get(id) ?? [], (made) => editDrq(chat.id, id, (now) => ({ ...now, plan: made })), signal)),

    writeDrq: (id) => reply(id, off, () => actions.writeDrq(id), (chat, _d, turnId, signal) => write(chat.id, turnId, id, {}, signal)),

    tryAgainDrq: (id) => reply(id, written, () => actions.tryAgainDrq(id), (chat, _d, turnId, signal) => write(chat.id, turnId, id, { again: true }, signal)),

    changeDrq: (id, text) => reply(id, (d) => written(d) || (drqShown(d) !== undefined && ctx.paper(d) !== undefined), () => actions.changeDrq(id, text), (chat, _d, turnId, signal) => change(chat.id, turnId, id, text.trim(), signal), text.trim()),

    compareDrq(id, article, glossary) {
      const chat = ctx.active();
      const d = find(chat.id, id);
      if (ctx.running() || !d?.news?.length || !article.trim()) return;
      const open = [{ label: confirmedArticles(d.news.filter((f) => !f.table)).map((a) => a.label).join('; '), text: article }];
      articlesOf.set(id, open);
      editDrq(chat.id, id, (now) => ({ ...now, versions: now.versions.map((v) => ({ ...v, notes: comparedNotes(v.draft, v.notes, open, glossary) })) }));
    },

    showDrqVersion(id, at) {
      editDrq(ctx.active().id, id, (d) => (!d.versions[at] || d.at === at ? d : { ...d, at, plan: d.versions[at].plan }));
    },
  };
  return actions;
}
