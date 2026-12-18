import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { PRESETS } from '@/ai/providers';
import { resolveMessages } from '@/i18n/catalogue';
import { EMPTY_CORPUS } from '@/questionStudio/nearCopy';
import { okOutcome, studioDraft } from '@/questionStudio/fixtures';
import type { StudioEnv } from '@/questionStudio/session';
import type { Refinement, StudioRequest } from '@/questionStudio/types';
import { localChatStorage, readChat, CHATS_KEY } from '../chat/chatStorage';
import { createChatStore } from '../chat/chatStore';
import type { AiTurn, Chat } from '../chat/chatTypes';
import type { StudioEngine } from '../chat/engine';
import { computerPick } from '../chat/engine';
import { setPaperChatReader, usePlanFlow } from '../panel/planFlow';
import { PlanCard } from './PlanCard';
import { PLAN_MESSAGES } from './plan.messages';
import { reader } from './read';
import { paperList } from './paperList';
import { createStudioPlans, studioItems, studioRunnable } from './studio';
import type { Plan, ReadContext, ReadResult, Target } from './types';

/**
 * Read first in the full-screen Question studio (k-0905, DESIGN.md Decision 8): the ✦ Write
 * tab's message box and plan card with no paper. The reader is given the studio's drafts by
 * their "draft n" numbers; only new MC and changes to those drafts run.
 */

const P = resolveMessages(PLAN_MESSAGES, 'en');
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function memory() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
}

function setup(pick?: StudioEngine['pick']) {
  const calls: { writes: StudioRequest[]; refines: Array<{ refinement: Refinement; target: string }> } = { writes: [], refines: [] };
  let n = 0;
  const engine: StudioEngine = {
    pick: async (input, deps, signal) => (pick ? pick(input, deps, signal) : computerPick(input)),
    write: async (request) => {
      calls.writes.push(request);
      return okOutcome(Array.from({ length: request.count }, () => studioDraft(`d${++n}`)));
    },
    refine: async (_request, target, refinement) => {
      calls.refines.push({ refinement, target: target.id });
      return okOutcome([studioDraft(`r${++n}`)]);
    },
  };
  const env: StudioEnv = {
    resolve: async () => ({ ok: true, deps: { client: {} as never, preset: PRESETS.gemini, glossary: null, corpus: EMPTY_CORPUS }, compared: { past: 10, mine: 0 } }),
    references: async () => [],
  };
  const store = memory();
  const useChat = createChatStore({ env, engine, storage: localChatStorage(store), language: () => 'en', initialSettings: { count: 3 } });
  const plans = createStudioPlans(useChat);
  const chat = () => useChat.getState().chats.find((c) => c.id === useChat.getState().activeId) as Chat;
  const aiTurns = () => chat().turns.filter((t): t is AiTurn => t.role === 'ai');
  return { useChat, plans, chat, aiTurns, calls, store };
}

/** Three drafts written by a first request (no reader set: the old path writes them). */
async function withDrafts(s: ReturnType<typeof setup>) {
  await s.useChat.getState().send('three on elasticity');
  expect(s.chat().drafts.map((d) => d.no)).toEqual([1, 2, 3]);
}

/** Until the studio's run is over. */
async function idle(s: ReturnType<typeof setup>) {
  for (let i = 0; i < 50 && (i === 0 || s.useChat.getState().run); i += 1) await settle();
}

const draftTarget = (chat: Chat, no: number): Target => ({ kind: 'draft', draftId: chat.drafts.find((d) => d.no === no)!.id, number: String(no) });

/** A fake reader for what the rules can't tell: its read is the test's. */
function fakeRead(result: (ctx: ReadContext) => ReadResult) {
  const seen: ReadContext[] = [];
  setPaperChatReader({
    reader: { rules: () => ({ sure: false, others: [] }), read: async (ctx) => (seen.push(ctx), result(ctx)), readJob: () => null },
    items: paperList,
    resolve: async () => ({ ok: true, deps: { client: {} as never, preset: PRESETS.mentor, jev: true } }),
  });
  return seen;
}

afterEach(() => setPaperChatReader({ reader, items: paperList }));

describe('the studio reads first (k-0905)', () => {
  it('the reader is given the studio’s drafts by their own numbers, MC only, the chip as attached, the last drafts as focus', async () => {
    const s = setup();
    await withDrafts(s);
    const chat = s.chat();
    s.useChat.getState().delivered([chat.drafts[2].id]);
    const ctx = s.plans.readContext('harder', chat.drafts[0].id, s.chat())!;
    // Added to a paper: no longer the studio's to change.
    expect(ctx.items.map((i) => i.target)).toEqual([draftTarget(chat, 1), draftTarget(chat, 2)]);
    expect(ctx.items.every((i) => i.mc && !i.empty && i.text.length > 0)).toBe(true);
    expect(ctx).toMatchObject({ text: 'harder', kind: 'mc', paper: 'paper1', cursorLq: false, refs: 0 });
    expect(ctx.attached).toEqual([draftTarget(chat, 1)]);
    expect(ctx.focus).toEqual([draftTarget(chat, 1), draftTarget(chat, 2)]);
    expect(studioItems({ drafts: [] })).toEqual([]);
    setPaperChatReader(undefined);
    expect(s.plans.readContext('harder', undefined)).toBeUndefined();
    expect(s.plans.send('make draft 1 harder', undefined)).toBe(false);
  });

  it('runs only new MC and changes to its own drafts', () => {
    const d: Target = { kind: 'draft', draftId: 'a', number: '1' };
    const q: Target = { kind: 'question', questionId: 'q', number: '1' };
    const yes: Plan[] = [
      { kind: 'new', qtype: 'mc', count: 3 },
      { kind: 'new', qtype: 'mc', count: 1, like: d },
      { kind: 'change', target: d, how: 'harder', parts: [] },
      { kind: 'rewrite', targets: [d, d], how: 'reword', parts: [] },
      { kind: 'explanation', targets: [d] },
      { kind: 'wording', targets: [d] },
      { kind: 'answer', targets: [d] },
    ];
    const no: Plan[] = [
      { kind: 'new', qtype: 'lq', count: 1 },
      { kind: 'new', qtype: 'mc', count: 1, like: q },
      { kind: 'change', target: q, how: 'harder', parts: [] },
      { kind: 'change', target: { kind: 'longDraft', draftId: 'l', number: '1' }, how: 'harder', parts: [] },
      { kind: 'rewrite', targets: [d, q], how: 'reword', parts: [] },
      { kind: 'explanation', targets: [] },
      { kind: 'answer', targets: [q] },
    ];
    expect(yes.map(studioRunnable)).toEqual(yes.map(() => true));
    expect(no.map(studioRunnable)).toEqual(no.map(() => false));
  });

  it('a sure plan runs at once on the studio’s drafts, said with its draft name; nothing is read', async () => {
    const s = setup();
    await withDrafts(s);
    const before = s.chat().drafts.find((d) => d.no === 2)!.entry.draft.id;
    expect(s.plans.send('make draft 2 harder', undefined)).toBe(true);
    await idle(s);
    const plan = s.aiTurns().find((t) => t.plan)!;
    expect(plan.plan).toMatchObject({ state: 'went', by: 'rules', plan: { kind: 'change', target: draftTarget(s.chat(), 2), how: 'harder' } });
    // An older build shows the reply note: the studio's own name for the draft, never a page number.
    expect(plan.notes[0].kind === 'reply' && plan.notes[0].text).toBe(P.wentWhat(P.harder('draft 2')));
    expect(s.calls.refines).toEqual([{ refinement: { kind: 'harder' }, target: before }]);
    // The words once, as the teacher typed them.
    expect(s.chat().turns.filter((t) => t.role === 'user' && t.text === 'make draft 2 harder')).toHaveLength(1);
  });

  it('new questions are MC whatever the words say: the studio writes no LQ', async () => {
    const s = setup();
    const ctx = s.plans.readContext('write 3 LQs on inflation', undefined)!;
    expect(reader.rules(ctx).plan).toMatchObject({ kind: 'new', qtype: 'mc', count: 3 });
  });

  it('an unsure message waits on a card; Go writes on the studio’s store, the count it read', async () => {
    const s = setup();
    const seen = fakeRead(() => ({ route: 'plan', plan: { kind: 'new', qtype: 'mc', count: 1 }, others: [], by: 'jev' }));
    expect(s.plans.send('price elasticity of demand', undefined)).toBe(true);
    expect(s.plans.useReading.getState().reading).toBeDefined();
    await settle();
    expect(seen).toHaveLength(1);
    expect(s.plans.useReading.getState().reading).toBeUndefined();
    const turn = s.aiTurns().at(-1)!;
    expect(turn.plan).toMatchObject({ state: 'waiting', by: 'jev', plan: { kind: 'new', qtype: 'mc', count: 1 } });
    expect(s.calls.writes).toHaveLength(0);
    s.plans.go(turn.id);
    await idle(s);
    expect(s.aiTurns().find((t) => t.id === turn.id)!.plan!.state).toBe('went');
    expect(s.calls.writes.map((w) => w.count)).toEqual([1]);
    expect(s.chat().settings.count).toBe(1);
    // The words once: Go adds only the reply.
    expect(s.chat().turns.filter((t) => t.role === 'user')).toHaveLength(1);
  });

  it('"for my weaker students": the studio writes that request easier, ⚙ left as set (k-0908)', async () => {
    const s = setup();
    const ctx = s.plans.readContext('write 2 MC on price elasticity for my weaker students', undefined)!;
    expect(reader.rules(ctx).plan).toMatchObject({ kind: 'new', qtype: 'mc', level: 'easier' });
    expect(s.plans.send('write 2 MC on price elasticity for my weaker students', undefined)).toBe(true);
    await idle(s);
    expect(s.calls.writes.map((w) => w.level)).toEqual(['easier']);
    expect(s.chat().settings.level).toBe('same');
  });

  it('a newer message drops the waiting card; Stop drops the reading one; Not that runs the other reading', async () => {
    const s = setup();
    await withDrafts(s);
    const d1 = draftTarget(s.chat(), 1);
    fakeRead(() => ({ route: 'plan', plan: { kind: 'change', target: d1, how: 'easier', parts: [] }, others: [{ kind: 'answer', targets: [d1] }], by: 'main' }));
    s.plans.send('hmm the first', undefined);
    await settle();
    const first = s.aiTurns().at(-1)!.id;
    s.plans.send('hmm again', undefined);
    expect(s.aiTurns().find((t) => t.id === first)!.plan!.state).toBe('dropped');
    const second = s.aiTurns().at(-1)!.id;
    s.plans.stop();
    expect(s.aiTurns().find((t) => t.id === second)!.plan!.state).toBe('dropped');
    s.plans.send('one more go', undefined);
    await settle();
    const third = s.aiTurns().at(-1)!;
    s.plans.choose(third.id, 0);
    await settle();
    expect(s.aiTurns().find((t) => t.id === third.id)!.plan).toMatchObject({ state: 'chosen', chosenAt: 0 });
    // The answer about draft 1 ran on the studio's chat (no refine, no write).
    expect(s.calls.refines).toHaveLength(0);
    expect(s.calls.writes).toHaveLength(1);
  });

  it('an answer whose read says it is a change (k-0964): its card waits for Go, and Go changes that draft with the read\'s parts', async () => {
    // The answer read (no key point) says edit, as the 18 Dec export's did; the first request's pick is the computer's.
    const s = setup(async (input) =>
      input.picks === false ? { ok: true, picks: [], usage: { input: 0, output: 0, thinking: 0 }, model: 'm', turn: { intent: 'edit', drafts: [2], how: 'change', parts: ['options'], reply: '' } } : computerPick(input),
    );
    await withDrafts(s);
    const d2 = draftTarget(s.chat(), 2);
    fakeRead(() => ({ route: 'plan', plan: { kind: 'answer', targets: [d2] }, others: [], by: 'main' }));
    s.plans.send('modify the option D text of draft 2 with a better distractor explain of producer good', undefined);
    await settle();
    s.plans.go(s.aiTurns().at(-1)!.id);
    await idle(s);
    const card = s.aiTurns().at(-1)!;
    expect(card.plan).toMatchObject({ state: 'waiting', by: 'main', plan: { kind: 'change', target: d2, how: 'change', parts: ['options'] } });
    expect(card.notes.map((n) => n.kind === 'reply' && n.text)).not.toContain(P.noAnswer);
    expect(s.calls.refines).toHaveLength(0);
    s.plans.go(card.id);
    await idle(s);
    expect(s.calls.refines).toEqual([{ refinement: expect.objectContaining({ kind: 'change', parts: ['options'] }), target: expect.any(String) }]);
  });

  it('a plan turn is saved in the studio’s chats as the ✦ Write tab saves its own', async () => {
    const s = setup();
    await withDrafts(s);
    s.plans.send('make draft 1 easier', undefined);
    await settle();
    const saved = (JSON.parse(s.store.data.get(CHATS_KEY) ?? '[]') as unknown[]).map(readChat).find((c) => c?.id === s.chat().id)!;
    expect(saved.turns.filter((t): t is AiTurn => t.role === 'ai' && t.plan !== undefined).map((t) => t.plan!.state)).toEqual(['went']);
  });
});

describe('the studio’s plan card (k-0905)', () => {
  const turn = (plan: Plan, others: Plan[] = []): AiTurn => ({ id: 't', role: 'ai', steps: [], notes: [], draftIds: [], plan: { text: 'x', attached: [], plan, others, by: 'jev', state: 'waiting' } });
  const card = (t: AiTurn, studio = true) =>
    renderToStaticMarkup(
      <PlanCard
        turn={t}
        language="en"
        where=""
        reading={false}
        busy={false}
        onGo={() => {}}
        onChoose={() => {}}
        onSomethingElse={() => {}}
        onStop={() => {}}
        onReadAgain={() => {}}
        {...(studio ? { studio: { runnable: studioRunnable, chat: { drafts: [] } } } : {})}
      />,
    );
  const d2: Target = { kind: 'draft', draftId: 'b', number: '2' };

  it('names a draft as the studio does, not by a page number', () => {
    const html = card(turn({ kind: 'change', target: d2, how: 'harder', parts: [] }));
    expect(html).toContain(P.harder('draft 2'));
    expect(html).not.toContain(P.qDraft('2'));
    // The ✦ Write tab's card names the same draft by the page.
    expect(card(turn({ kind: 'change', target: d2, how: 'harder', parts: [] }), false)).toContain(P.harder(P.qDraft('2')));
  });

  it('an LQ plan can’t Go in the studio, and no MC | LQ switch is offered', () => {
    const html = card(turn({ kind: 'new', qtype: 'lq', count: 1 }));
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-plan-go/);
    expect(html).toContain(P.notYet);
    expect(html).not.toContain('data-plan-kind-switch');
  });
});

// The reader the studio reads with is the ✦ Write tab's own, set from the start.
it('the studio reads with the ✦ Write tab’s reader', () => {
  expect(usePlanFlow.getState().hookup?.reader).toBe(reader);
});
