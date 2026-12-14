// k-0860 v3, Take B "the long question" (hero scene S9, 15.8 s; replaces v2's Take B): the teacher stays in the ONE ✦ AI chat (k-0876) and asks for a long question in
// plain words. No ⚙ and no past paper picked: the line under the box already says what the AI will do ("→ Write a new LQ · about N") before Send, Auto turns
// the words into one long question, the Studio's steps run, and the card shows its parts with their marks, "Marking scheme ▸" (opened), "Written like N real
// LQ: …" and the label "Its marking scheme is the AI's, not HKEAA's". The teacher Accepts.
//
// Starts from the paper Take A ended with: --paper=<A's paper-final.json> (a stand-in rehearsal uses v2's made-up one). The chat of Take A is kept by the app in
// the browser's localStorage (`econgen.paperChats.v1`), NOT in the paper file, so a fresh take does not get it back by itself: setup() seeds a chat like Take A's
// (a request with a past paper reference, a written draft, "Make Q2 harder") and reloads the app, so the chat reopens with its history and the reference chip
// still attached; the take's first beat clicks the chip's ✕. (A live Take A and Take B in ONE browser would not need the seed.) HKEAA's own marking scheme is
// never drawn (common.mjs strips it from the picker's sheets; no picker is opened here); only the AI's own card shows a scheme, labelled as the AI's.
//
//   FILM_APP=<release-flag build> node scripts/film3/capture/v3-long.mjs --out=<dir> --ai=stand-in [--paper=<A's paper-final.json>] [--dpr=2] [--dry-frames] [--no-video]
//   then <out>/paper-final.json starts Take C (v2-export.mjs). Stand-in answers only (made up, 0 credits); a live run would need its own fixture and ledger.
import fs from 'node:fs';
import path from 'node:path';
import { TITLE, clickAtSure, dismissHint, openWriteTab, paperAfterA, reveal } from './v2-common.mjs';
import { pathToFileURL } from 'node:url';
import { APP, DOC_ID, callsOk, runJob } from './common.mjs';

/** Seconds from the take's first frame (= the hero's 46.51 s; the act is 9 bars = 16.74 s, so the take runs to 16.9 s). Targets: a step that runs late pushes the next one later, never earlier. */
const B = {
  chip: 0.7, // the earlier reference chip's ✕ (only if it is still attached)
  box: 1.4, // click the box
  type: 1.9, // typing starts (16 cps: about 1.9 s)
  line: 4.4, // the line under the box has the plan; held about 1 s
  send: 5.8, // Send
  lands: 9.6, // the draft lands (the last call's answer)
  scheme: 11.3, // "Marking scheme ▸"
  accept: 14.6, // Accept
  end: 16.9, // the take ends 1.6 s or more after Accept (the app saves 1.2 s after the last change; common.mjs also flushes on leave)
};
const WORDS = 'write an 8-mark LQ on price ceilings';

// ---- stand-in answers (made up; the shapes the real engines return) ------------------------------------------------------------
const pt = (en, marks) => ({ text: { en, zh: '' }, marks, alternatives: [] });
const group = (points) => ({ groups: [{ heading: { en: '', zh: '' }, each: 0, take: 0, max: 0, points }] });
const TOPIC_PICK = JSON.stringify({ picks: [{ topic: 'government-intervention', reason: 'Price ceilings and their effects.', reasonZh: '價格上限及其影響。' }] });
const LQ = JSON.stringify({
  stem: { en: 'The government sets a price ceiling on rice, below the equilibrium price.', zh: '' },
  parts: [
    { text: { en: 'Explain why a shortage of rice arises.', zh: '' }, marks: 3, scheme: group([pt('The ceiling is below the equilibrium price', 1), pt('Quantity demanded rises', 1), pt('Quantity supplied falls, so there is a shortage', 1)]), subParts: [] },
    { text: { en: 'Explain ONE way in which rice may be allocated under the price ceiling.', zh: '' }, marks: 3, scheme: group([pt('Price cannot ration the rice', 1), pt('Queuing or first come, first served', 2)]), subParts: [] },
    { text: { en: 'Explain whether sellers are better off.', zh: '' }, marks: 2, scheme: group([pt('Lower price and a smaller quantity sold', 1), pt('Total revenue falls, so sellers are worse off', 1)]), subParts: [] },
  ],
});
let mock;
async function mockReply(body) {
  mock ??= (await import(pathToFileURL(path.join(APP, 'scripts/ai-mock-server.mjs')).href)).reply;
  const req = body.request ?? body;
  const system = (req.systemInstruction?.parts ?? []).map((p) => p.text ?? '').join('');
  const user = (req.contents ?? []).at(-1)?.parts?.map((p) => p.text ?? '').join('') ?? '';
  return mock({ messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }).choices[0].message.content;
}
const standIn = () => async (body, n, raw) => {
  const text = raw.includes('long-question-topic-pick') ? TOPIC_PICK : raw.includes('long-question-draft') ? LQ : await mockReply(JSON.parse(raw));
  return { text, charged: raw.includes('long-question-topic-pick') ? 2 : 17 };
};

// ---- the chat Take A left (seeded: the app keeps chats in localStorage, not in the paper) ---------------------------------------
const bi = (en) => ({ en, zh: '' });
function chatA() {
  const now = '2026-09-29T02:00:00.000Z';
  return {
    v: 1, id: 'film-chat-a', createdAt: now, updatedAt: now, paper: DOC_ID,
    refs: [{ who: 'you', source: { id: 'DSE2018/P1/Q18', label: 'HKDSE 2018 Paper 1 Q18', stem: bi('(past paper question)'), statements: [], options: ['A', 'B', 'C', 'D'].map(bi), answerIndex: 0, hasFigure: false } }],
    turns: [
      { id: 'ta1', role: 'user', text: 'A price ceiling question with a table', refs: ['HKDSE 2018 Paper 1 Q18'] },
      { id: 'ta2', role: 'ai', steps: [{ kind: 'pick', state: 'done', picks: [], by: 'ai' }, { kind: 'write', state: 'done', count: 1 }], notes: [{ kind: 'written', ok: 1, look: 0, failed: 0 }], draftIds: [] },
      { id: 'ta3', role: 'user', text: 'Make Q2 harder', refs: [] },
      { id: 'ta4', role: 'ai', steps: [{ kind: 'change', state: 'done', draftNo: 1, how: 'harder' }], notes: [{ kind: 'changed', draftNo: 1, version: 2 }], draftIds: [] },
    ],
    drafts: [], picks: [], settings: { count: 1, level: 'same', language: 'en' }, lastText: 'Make Q2 harder',
  };
}

const args = process.argv.slice(2);
const arg = (k) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const CHATS = arg('chats');
const STILLS = arg('stills') ?? '/home/workspace/Outbox/k-0860/v3/stills';

await runJob({
  id: 'v3-long',
  port: 3972,
  think: 1.5,
  title: TITLE,
  language: 'en',
  balance: 480,
  about: 'v3 Take B: the one chat, "write an 8-mark LQ on price ceilings", the plan line, the card and its marking scheme, Accept',
  paper: paperAfterA,
  answer: standIn(),
  async setup({ page }) {
    await dismissHint(page);
    // The chat Take A left: write it, reload, reopen the paper.
    // --chats=<Take A's chats-final.json>: the real chat Take A left (a live chain); else a made-up one like it (a stand-in rehearsal).
    const chats = CHATS ? fs.readFileSync(CHATS, 'utf8') : JSON.stringify([chatA()]);
    await page.evaluate((c) => localStorage.setItem('econgen.paperChats.v1', c), chats);
    await page.reload({ waitUntil: 'networkidle' });
    await page.evaluate(() => window.__vt.auto(true));
    await page.getByRole('button', { name: new RegExp(TITLE) }).first().click();
    await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
    await page.waitForTimeout(1500);
    await dismissHint(page);
    await openWriteTab(page);
    await dismissHint(page);
  },
  async record(env) {
    const { page, r, relay, marks, rect } = env;
    const lastEvent = () => r.events.at(-1).t;
    const panel = page.locator('aside [data-write-panel]');
    const composer = panel.locator('[data-chat-composer]');
    const box = composer.locator('[data-chat-input]');
    const send = composer.locator('[data-chat-send]').first();
    const draft = page.locator('aside [data-long-draft]');
    const chip = composer.locator('[data-ref-chip]');
    const draftReady = async (p) => (await p.locator('aside [data-long-draft]').count()) > 0 && (await p.locator('aside [data-chat-stop]').count()) === 0;
    const shot = async (name) => {
      if (args.includes('--dry-frames')) return;
      fs.mkdirSync(STILLS, { recursive: true });
      await page.screenshot({ path: path.join(STILLS, name) });
    };

    await rect('paper', page.locator('#print-root .paper'));
    await rect('panel', panel);
    await rect('composer', composer);
    marks.chatText = (await panel.innerText()).replace(/\s+/g, ' ').slice(0, 700);
    marks.chatTurns = await panel.locator('[data-chat-ai]').count();
    marks.chipAtOpen = (await chip.count()) > 0;
    marks.chipLabel = marks.chipAtOpen ? await chip.first().innerText() : null;
    await shot('b-01-chat-reopened.png');
    // ---- the earlier reference chip goes (only if it is there) ----
    if (marks.chipAtOpen) {
      const x = chip.first().locator('button').last();
      await rect('chipX', x);
      await clickAtSure(r, B.chip, x, { dur: 0.6, label: 'remove the reference' });
      marks.chipClick = lastEvent();
      await r.hold(0.4);
    }
    marks.chipGone = (await chip.count()) === 0;
    // ---- the words, and the plan under the box before Send ----
    await rect('box', box);
    await clickAtSure(r, B.box, box, { dur: 0.6, label: 'the box' });
    marks.box = lastEvent();
    await r.until(Math.max(r.frames / 60, B.type));
    await r.type(WORDS, { cps: 16 });
    marks.typed = r.frames / 60;
    await r.until(Math.max(r.frames / 60 + 0.25, B.line - 0.6));
    await r.hold(0.4);
    const line = composer.locator('[data-plan-line]').first();
    await r.until(Math.max(r.frames / 60, B.line));
    marks.lineKind = (await line.getAttribute('data-plan-line').catch(() => null)) ?? null;
    marks.line = (await line.innerText().catch(() => '')).replace(/\s+/g, ' ');
    marks.settingsSummary = await composer.locator('[data-chat-settings-summary]').first().innerText().catch(() => '');
    await rect('planLine', line);
    await rect('composerTyped', composer);
    await shot('b-02-lq-request-line.png');
    await r.hold(1.0);
    // ---- Send; the Studio's steps ----
    await rect('send', send);
    await clickAtSure(r, B.send, send, { dur: 0.55, label: 'Send' });
    marks.send = lastEvent();
    let calls = 0;
    marks.features = [];
    for (let over = false; !over && calls < 6;) {
      calls += 1;
      over = await env.step({
        name: `call${calls}`,
        wait: (feature, now) => (/pick|topic|read/.test(feature ?? '') ? 1.5 : Math.max(0.5, B.lands - now)),
        drawn: draftReady,
        done: draftReady,
      });
      marks.features.push(marks[`call${calls}Feature`]);
      if (calls === 1) await rect('working', panel);
    }
    marks.calls = calls;
    marks.draftLanded = marks[`call${calls}Lands`];
    marks.draftShown = (await draft.count()) === 1;
    await rect('draft', draft);
    await rect('draftSheet', page.locator('aside [data-long-sheet]'));
    marks.examples = await page.locator('aside [data-long-examples]').first().innerText().catch(() => '');
    marks.draftHead = (await draft.locator('header').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
    marks.cardText = (await draft.first().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 900);
    marks.notHkeaa = /not HKEAA/i.test(marks.cardText);
    marks.spent = await panel.locator('[data-spent]').last().innerText().catch(() => '');
    marks.working = (await panel.locator('[data-chat-ai]').last().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300);
    // ---- the marking scheme, then Accept ----
    await r.until(Math.max(r.frames / 60, B.scheme - 1.4));
    await reveal(r, page.locator('aside [data-long-scheme]').first(), { dur: 0.7, margin: 150 });
    await rect('schemeBtn', page.locator('aside [data-long-scheme]'));
    await clickAtSure(r, B.scheme, page.locator('aside [data-long-scheme]').first(), { dur: 0.6, label: 'Marking scheme' });
    marks.scheme = lastEvent();
    await r.hold(0.5);
    // The sheet is drawn in a shadow root (innerText does not reach it): the scheme is open when its lines are in the sheet's text.
    marks.schemeText = await draft.first().evaluate((el) => [...el.querySelectorAll('*')].map((e) => e.shadowRoot?.textContent ?? '').join(' ').replace(/\s+/g, ' '));
    // Open = the toggle now says it hides the scheme (the app's own label), not a word from any one answer.
    marks.schemeOpen = /Hide marking scheme/i.test(await page.locator('aside [data-long-scheme]').first().innerText().catch(() => ''));
    marks.schemeText = marks.schemeText.replace(/^.*\}\s*/, '').slice(0, 300);
    await rect('draftOpen', draft);
    await shot('b-03-lq-card-scheme.png');
    await reveal(r, page.locator('aside [data-long-accept]').first(), { dur: 0.8, margin: 90 });
    await rect('accept', page.locator('aside [data-long-accept]'));
    await clickAtSure(r, B.accept, page.locator('aside [data-long-accept]').first(), { dur: 0.6, label: 'Accept' });
    marks.accept = lastEvent();
    await r.hold(0.6);
    marks.accepted = (await page.locator('aside [data-long-draft][data-state="added"]').count()) === 1;
    await rect('paperAfter', page.locator('#print-root .paper').last());
    await shot('b-04-accepted.png');
    await r.until(B.end);
    marks.end = r.frames / 60;
    relay.note = 'record() ran to the end';
  },
  check: (env) => {
    const m = env.marks;
    return Boolean(m.chatTurns > 0 && m.chipGone && m.lineKind === 'sure' && /LQ/.test(m.line ?? '') && m.draftShown && m.notHkeaa && m.schemeOpen && m.accepted && m.calls >= 2 && callsOk(env));
  },
});
