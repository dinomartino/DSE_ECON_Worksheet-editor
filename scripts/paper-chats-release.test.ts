/**
 * Not a unit test (k-0876 step 1): run deliberately, inside a release tag's own checkout, so what
 * it records is that release's own code. Two records, for the ✦ Write chat's saved list
 * (`econgen.paperChats.v1`, shipped in v1.0.0-beta.1):
 *
 *  1. `src/test/corpus/paper-chats-<tag>.json`: chats **saved by that release**: an MC chat (three
 *     drafts: one added to the paper, one changed to version 2, a "Which draft?" question back) and
 *     an LQ chat (one long question). Written once and frozen: the script refuses to overwrite it.
 *     It is the evidence a later build opens them (`chatStore.test.ts`); never regenerate it to make
 *     a test pass.
 *  2. `src/test/corpus/paper-chats-release-reads.json` (merged by tag): what the release does with
 *     a chat a newer build saved with kept question and rewrite threads
 *     (`src/test/corpus/paper-chat-threads-k0876.json`): which turns it keeps, whether each kept
 *     thread survives its read untouched (so its own next save writes it back), and what its chat
 *     log shows for them; the same for a chat with step 3's plan cards
 *     (`src/test/corpus/paper-chat-plans-k0876.json`, under `plans`).
 *
 *   git worktree add --detach /tmp/rel v1.0.0-beta.1 && ln -s <repo>/node_modules /tmp/rel/
 *   cp scripts/paper-chats-release.test.ts /tmp/rel/scripts/
 *   cp src/test/corpus/paper-chat-threads-k0876.json src/test/corpus/paper-chat-plans-k0876.json /tmp/rel/src/test/corpus/
 *   cp src/test/corpus/paper-chats-release-reads.json /tmp/rel/src/test/corpus/   (when it exists)
 *   (cd /tmp/rel && RELEASE_PAPER_CHATS=1 npx vitest run scripts/paper-chats-release.test.ts)
 *   cp /tmp/rel/src/test/corpus/paper-chats-*.json src/test/corpus/
 *
 * Self-contained: it imports only what v1.0.0-beta.1 has. The copied files are untracked, so the
 * checkout stays clean.
 */
import '@/registry';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { it } from 'vitest';
import { PRESETS, presetFor } from '@/ai/providers';
import { localChatStorage, PAPER_CHATS_KEY, readChat } from '@/components/studio/chat/chatStorage';
import { createChatStore } from '@/components/studio/chat/chatStore';
import { ChatTurns } from '@/components/studio/chat/ChatTurns';
import { computerPick, type StudioEngine } from '@/components/studio/chat/engine';
import { setLongEnv } from '@/components/studio/chat/longEngine';
import { activePaperChat, setChatKind, usePaperChat } from '@/components/studio/panel/paperChat';
import { createWorksheetFrom } from '@/model/newWorksheet';
import { parseManifest, parseTopic, type Manifest } from '@/pastpapers/pack';
import { okOutcome, studioDraft } from '@/questionStudio/fixtures';
import { EMPTY_CORPUS } from '@/questionStudio/nearCopy';
import type { StudioEnv } from '@/questionStudio/session';
import { useWorksheetStore } from '@/store/worksheetStore';
import { buildLqPack } from '@/test/pastpaperLqFixture';
import { scriptedClient } from '@/translate/testKit';

const RELEASES = ['v1.0.0-beta.1'];
const SAMPLE = 'src/test/corpus/paper-chat-threads-k0876.json';
/** Plan cards and a question back, as k-0876 step 3 saves them inside AI turns. */
const PLANS = 'src/test/corpus/paper-chat-plans-k0876.json';
const RECORD = 'src/test/corpus/paper-chats-release-reads.json';

const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
};

/** Chats as this release writes them: an MC chat and an LQ chat, saved by its own storage. */
async function savedChats(): Promise<unknown[]> {
  let n = 0;
  const engine: StudioEngine = {
    pick: async (input) => computerPick(input),
    write: async (request) => okOutcome(Array.from({ length: request.count }, () => studioDraft(`d${++n}`))),
    refine: async () => okOutcome([studioDraft(`r${++n}`)]),
  };
  const env: StudioEnv = {
    resolve: async () => ({ ok: true, deps: { client: {} as never, preset: presetFor('gemini'), glossary: null, corpus: EMPTY_CORPUS }, compared: { past: 10, mine: 0 } }),
    references: async () => [],
  };
  const mc = createChatStore({ env, engine, storage: localChatStorage(memory(), PAPER_CHATS_KEY), language: () => 'en', initialSettings: { count: 3 } });
  const open = () => mc.getState().chats.find((c) => c.id === mc.getState().activeId)!;
  mc.getState().openPaper('release-paper-mc');
  await mc.getState().send('Write 3 MC questions on price elasticity of demand');
  const [a, b] = open().drafts;
  mc.getState().delivered([a.id]);
  mc.getState().setDraftState(b.id, 'rejected');
  await mc.getState().change(open().drafts[2].id, 'harder');
  mc.getState().setDraftState(b.id, 'open');
  await mc.getState().send('change the options');
  await mc.getState().send('make draft 7 harder');

  const pack = buildLqPack();
  const manifest = parseManifest(JSON.parse(pack['manifest.json'])) as Manifest;
  const point = (en: string, marks: number) => ({ text: { en, zh: '' }, marks, alternatives: [] });
  const scheme = (...points: ReturnType<typeof point>[]) => ({ groups: [{ heading: { en: '', zh: '' }, each: 0, take: 0, max: 0, points }] });
  const pick = JSON.stringify({ picks: [{ topic: 'in-trade', reason: 'It asks about trade.', reasonZh: '題目關於貿易。' }] });
  const draft = JSON.stringify({
    stem: { en: 'Country A and Country B produce rice and cloth.', zh: '' },
    parts: [
      { text: { en: 'State one gain from trade.', zh: '' }, marks: 1, scheme: scheme(point('Lower prices', 1)), subParts: [] },
      { text: { en: 'Explain which country should export cloth.', zh: '' }, marks: 4, scheme: scheme(point('Cost of cloth in A', 1), point('Cost of cloth in B', 1), point('B has the lower cost', 2)), subParts: [] },
    ],
  });
  setLongEnv({
    resolve: async () => ({ ok: true, deps: { client: scriptedClient([pick, draft]), preset: PRESETS.gemini, glossary: null } }),
    bank: {
      open: async () => undefined,
      lq: () => manifest.lq,
      items: async (id) => {
        const entry = manifest.lq!.topics.find((t) => t.id === id);
        return entry ? parseTopic(JSON.parse(pack[entry.file]), entry)!.items : undefined;
      },
    },
    own: { rows: async () => [], load: async () => null },
    corpus: async () => null,
  });
  useWorksheetStore.getState().replaceWorksheet({ ...createWorksheetFrom({ documentType: 'lqMock' }), id: 'release-paper-lq' });
  usePaperChat.getState().openPaper('release-paper-lq');
  setChatKind('lq');
  await usePaperChat.getState().send('One LQ on comparative advantage');
  const lq = activePaperChat();
  if (!lq.longDrafts?.length) throw new Error('The LQ chat wrote no long question.');

  const out = memory();
  localChatStorage(out, PAPER_CHATS_KEY).save([...mc.getState().chats.filter((c) => c.turns.length > 0), lq]);
  return JSON.parse(out.data.get(PAPER_CHATS_KEY)!) as unknown[];
}

/** What this release does with the newer build's chat: turns kept, threads untouched, words shown. */
function reads(): Record<string, unknown> {
  const sample = JSON.parse(readFileSync(SAMPLE, 'utf8')) as Array<{ turns: Array<{ id: string; thread?: unknown }> }>;
  const raw = sample[0];
  const chat = readChat(raw);
  if (!chat) return { opens: false };
  const html = renderToStaticMarkup(
    createElement(ChatTurns, { chat, language: 'en', onJump: () => {}, onRetry: () => {}, onDismiss: () => {}, onChangePick: () => {}, onAnswer: () => {} }),
  );
  const threads = raw.turns.filter((t) => t.thread !== undefined);
  return {
    opens: true,
    turns: chat.turns.map((t) => t.id),
    threadsKept: threads.map((t) => isDeepStrictEqual((chat.turns.find((each) => each.id === t.id) as { thread?: unknown } | undefined)?.thread, t.thread)),
    shows: ['Two on elasticity', 'Question 3: changed', 'Rewrote 2 questions: 1 accepted'].filter((words) => html.includes(words)),
  };
}

/** What this release does with step 3's plan turns: turns kept, each plan untouched, its words shown. */
function readsPlans(): Record<string, unknown> {
  if (!existsSync(PLANS)) return { opens: false };
  const raw = (JSON.parse(readFileSync(PLANS, 'utf8')) as Array<{ turns: Array<{ id: string; plan?: unknown; notes?: Array<{ text: string }> }> }>)[0];
  const chat = readChat(raw);
  if (!chat) return { opens: false };
  const html = renderToStaticMarkup(
    createElement(ChatTurns, { chat, language: 'en', onJump: () => {}, onRetry: () => {}, onDismiss: () => {}, onChangePick: () => {}, onAnswer: () => {} }),
  );
  const plans = raw.turns.filter((t) => t.plan !== undefined);
  return {
    opens: true,
    turns: chat.turns.map((t) => t.id),
    plansKept: plans.map((t) => isDeepStrictEqual((chat.turns.find((each) => each.id === t.id) as { plan?: unknown } | undefined)?.plan, t.plan)),
    shows: plans.map((t) => t.notes?.[0]?.text ?? '').filter((words) => words && html.includes(words.replace(/'/g, '&#x27;'))),
  };
}

it('records what a release saves and reads in the ✦ Write chat list', async () => {
  if (process.env.RELEASE_PAPER_CHATS !== '1') return;
  const tag = execSync('git describe --tags --exact-match HEAD', { encoding: 'utf8' }).trim();
  const dirty = execSync('git status --porcelain --untracked-files=no', { encoding: 'utf8' }).trim();
  if (!RELEASES.includes(tag) || dirty) throw new Error(`Refusing: run at a clean checkout of ${RELEASES.join(', ')} (HEAD is ${tag || 'untagged'}).`);
  const frozen = `src/test/corpus/paper-chats-${tag}.json`;
  if (!existsSync(frozen)) writeFileSync(frozen, `${JSON.stringify(await savedChats(), null, 2)}\n`);
  const record = existsSync(RECORD)
    ? (JSON.parse(readFileSync(RECORD, 'utf8')) as { releases: Array<{ tag: string }> })
    : { note: 'Written by scripts/paper-chats-release.test.ts inside each release tag’s own checkout (k-0876). Never edit by hand.', releases: [] };
  const releases = [...record.releases.filter((r) => r.tag !== tag), { tag, ...reads(), plans: readsPlans() }].sort((x, y) => RELEASES.indexOf(x.tag) - RELEASES.indexOf(y.tag));
  writeFileSync(RECORD, `${JSON.stringify({ ...record, releases }, null, 1)}\n`);
});
