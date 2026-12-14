// k-0860 v3, Take A "the teacher demo" on chat v2 (k-0876, one ✦ chat with plan cards), hero scenes S1–S8 (0–46.8 s). v3 replaces only the shots
// the new chat changes. The teacher opens ✦ Write (the empty chat), types what they need, points at a real past paper question (HKDSE 2018
// Paper 1 Q18), Sends: the chat READS the message first and answers with a PLAN CARD ("Write 1 new MC like …", Go · about N), the teacher
// taps Go, the Studio picks, writes, draws and checks and the draft appears dashed on the page. They Accept it (Q2), then type "make Q2 harder"
// in the same chat (the plan line under the box shows what will happen BEFORE Send), Send, and accept the only-changes card.
//
// A take of the real app (a release-flag build of develop in $FILM_APP/out), the Past paper bank served from the store (capture/fetch-bank.mjs).
// Every AI call is PARKED until the recording lets it go (env.step): each call's waiting is composed and the last Studio call's answer lands ON THE
// MUSIC'S LIFT (bar 16 = 29.77 s). Nothing is typed into the app by the job except the two messages; the AI's text is never edited.
//
//   --ai=stand-in (default; made-up answers from v3-common.mjs, 0 credits; Mentor's /ai/decide answers 404 as in k-0876's dry run)
//   FILM_APP=<release-flag build> node scripts/film3/capture/v3-write.mjs --out=<dir> --ai=stand-in [--dpr=2] [--dry-frames] [--no-video]
//   --stills=<dir>  also write PNG stills of the beats (debugShot) into <dir> as a-NN-*.png
//   then (live, later) copy <out>/take1 → <store>/assets/clips/v3-write and <out>/take1.json → <store>/assets/clips/v3-write.json.
import fs from 'node:fs';
import path from 'node:path';
import { BAR, REF_MC, REQUEST_A, TITLE, clickAtSure, dismissHint, mentorDry, newQuestionId, paperA, reveal, standInAnswerV3 } from './v3-common.mjs';
import { callsOk, runJob } from './common.mjs';

/** Where each beat sits in the film (seconds from the take's first frame = the hero's first frame; the music's bars × BAR). */
const B = {
  writeTab: 4.5, // S2: the ✦ Write tab is clicked, the empty chat is held
  composer: 7.0, // S3: the box is clicked and the request typed
  addRef: 10.2, // S4: "+ Reference", the picker (compressed by about 1.8 s against v2)
  part: 11.2,
  topic: 12.0,
  card: 13.8,
  use: 16.2,
  send: 17.9, // S5: Send; the chat reads; the plan card
  go: 22.6, // the card is held ≥ 2.5 s, then Go
  lift: 16 * BAR, // 29.77 s: the last Studio call lands
  accept: 35.2, // S7: Accept on the page
  chipX: 37.0, // S8: the past paper reference chip's ✕ (it stays after Go: it would go out again with the change request)
  typeChange: 38.0, // S8: the box is clicked, "make Q2 harder" typed
  send2: 41.0,
  accept2: 46.3,
  end: 46.8,
};
/** How long the app shows each call working (seconds); the solve call is held until the lift. */
const WORKING = { 'studio.pick': 1.8, 'studio.write': 2.4, 'studio.diagram': 1.4 };
const REQUEST_B = 'make Q2 harder';

const inPicker = (page, sel) => page.locator(`[data-reference-picker] ${sel}`);
const STILLS = process.argv.find((a) => a.startsWith('--stills='))?.slice(9);
if (STILLS) fs.mkdirSync(STILLS, { recursive: true });
const OUT_DIR = (() => { const o = process.argv.find((a) => a.startsWith('--out='))?.slice(6); return o ? path.resolve(o) : null; })();

await runJob({
  id: 'v3-write',
  port: Number(process.env.FILM_PORT ?? 3971),
  think: 1.5,
  title: TITLE,
  language: 'en',
  balance: 487.4,
  about: 'the teacher demo on chat v2, Take A: open ✦ Write, say it, pick a past paper question, Send, the plan card, Go, the draft, Accept, "make Q2 harder"',
  paper: paperA,
  answer: standInAnswerV3(),
  mentor: mentorDry,
  async setup({ page }) {
    await dismissHint(page);
  },
  async record(env) {
    const { page, r, relay, marks, rect } = env;
    const lastEvent = () => r.events.at(-1).t;
    const panel = page.locator('aside [data-write-panel]');
    const composer = panel.locator('[data-chat-input]');
    const send = page.locator('aside [data-chat-send]').first();
    const line = panel.locator('[data-chat-composer] [data-plan-line]');
    const planCard = page.locator('aside [data-plan-card]');
    const stopped = async (p) => (await p.locator('aside [data-chat-stop]').count()) === 0;
    const draftReady = async (p) => (await stopped(p)) && (await p.locator('aside [data-write-draft="1"]').count()) > 0;
    const text = async (loc) => (await loc.first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
    const still = async (name) => {
      if (STILLS) await env.debugShot(name);
      if (STILLS) fs.copyFileSync(path.join(path.dirname(path.resolve(process.argv.find((a) => a.startsWith('--out='))?.slice(6) ?? '.', 'x')), `debug-${name}.png`), path.join(STILLS, `${name}.png`));
    };
    const note = async (key, loc) => { marks[key] = await text(loc); };

    // ---- S1: the problem ----
    await rect('paper', page.locator('#print-root .paper'));
    await rect('q1', page.locator('#print-root [data-question-id="q1"]'));
    await r.until(1.0);
    await rect('writeTab', page.locator('[data-sidebar-tab="write"]'));
    // ---- S2: open ✦ Write: the new, empty chat ----
    await clickAtSure(r, B.writeTab, page.locator('[data-sidebar-tab="write"]').first(), { dur: 0.7, label: '✦ Write' });
    marks.writeTab = lastEvent();
    await r.hold(0.9);
    marks.panelOpen = (await panel.count()) === 1;
    await rect('panel', panel);
    await rect('composer', composer);
    await rect('pickBtn', panel.locator('[data-write-pick]'));
    await note('panelText', panel);
    await note('nowStrip', page.locator('aside [data-chat-now]'));
    await still('a-02-chat-open');
    // ---- S3: say it in plain words ----
    await clickAtSure(r, B.composer, composer.first(), { dur: 0.6, label: 'composer' });
    marks.composer = lastEvent();
    await r.hold(0.3);
    marks.typingFrom = r.frames / 60;
    await r.type(REQUEST_A, { cps: 16 });
    marks.typingTo = r.frames / 60;
    await r.hold(0.5);
    await rect('typed', composer);
    await rect('addRef', page.locator('[data-add-reference]'));
    await rect('line', line);
    marks.lineKind = await line.first().getAttribute('data-plan-line').catch(() => null);
    await note('lineTyped', line);
    await still('a-03-typed-line');
    // ---- S4: pick a past paper question to write like ----
    await clickAtSure(r, B.addRef, page.locator('[data-add-reference]').first(), { dur: 0.5, label: '+ Reference' });
    marks.addRef = lastEvent();
    await r.hold(0.7);
    marks.pickerOpen = (await page.locator('[data-reference-picker]').count()) === 1;
    await rect('picker', page.locator('[data-reference-picker]'));
    await clickAtSure(r, B.part, page.locator('[data-reference-picker]').getByText('Market and Price', { exact: true }).first(), { dur: 0.45, label: 'Market and Price' });
    marks.part = lastEvent();
    await r.hold(0.2);
    const topicEl = inPicker(page, '[data-pastpaper-topic="price-ceiling"]').first();
    await reveal(r, topicEl, { dur: 0.5 });
    await clickAtSure(r, B.topic, topicEl, { dur: 0.4, label: 'Price Ceiling' });
    marks.topic = lastEvent();
    await r.hold(0.4);
    const card = inPicker(page, `[data-reference-card="${REF_MC}"]`).first();
    for (let i = 0; i < 600 && !(await card.count()); i++) await r.frame();
    const scroller = await reveal(r, card, { dur: 0.7, margin: 12, align: 'top' });
    marks.cardInView = r.frames / 60;
    await rect('cardList', page.locator(scroller));
    await clickAtSure(r, B.card, card, { dur: 0.5, label: 'HKDSE 2018 Paper 1 Q18' });
    marks.card = lastEvent();
    await r.hold(0.3);
    await rect('card', card);
    await rect('useBtn', page.locator('[data-reference-picker]').getByRole('button', { name: 'Use as reference' }));
    await clickAtSure(r, B.use, page.locator('[data-reference-picker]').getByRole('button', { name: 'Use as reference' }), { dur: 0.5, label: 'Use as reference' });
    marks.use = lastEvent();
    await r.hold(0.5);
    marks.chipShown = (await page.locator(`[data-ref-chip="${REF_MC}"]`).count()) === 1;
    await rect('chip', page.locator(`[data-ref-chip="${REF_MC}"]`));
    await rect('composerRef', composer);
    await rect('send', send);
    await rect('lineRef', line);
    await note('lineWithChip', line);
    await still('a-04-reference-chip');
    // ---- S5: Send. The chat reads first: a plan card; the teacher taps Go ----
    await clickAtSure(r, B.send, send, { dur: 0.5, label: 'Send' });
    marks.send = lastEvent();
    const waiting = async (p) => (await p.locator('aside [data-plan-card][data-plan-state="waiting"], aside [data-plan-card][data-plan-state="ask"]').count()) > 0;
    await env.step({ name: 'read', wait: 1.3, drawn: waiting, done: waiting });
    marks.readFeature = marks.readFeature ?? null;
    marks.cardShownAt = r.frames / 60;
    marks.planState = await planCard.last().getAttribute('data-plan-state').catch(() => null);
    marks.planCard = await text(planCard.last());
    await rect('planCard', planCard.last());
    const go = page.locator('aside [data-plan-card][data-plan-state="waiting"] [data-plan-go]').last();
    marks.goText = await text(go);
    await rect('go', go);
    await rect('notThat', page.locator('aside [data-plan-card] [data-plan-not-that]'));
    await r.hold(0.4);
    await still('a-05-plan-card');
    marks.nowAfterCard = await text(page.locator('aside [data-chat-now]'));
    if (marks.planState === 'waiting') {
      await clickAtSure(r, B.go, go, { dur: 0.6, label: 'Go' });
      marks.go = lastEvent();
    }
    let calls = 0;
    for (let over = false; !over && calls < 6;) {
      calls += 1;
      over = await env.step({
        name: `call${calls}`,
        wait: (feature, now) => (/solve/.test(feature ?? '') ? Math.max(0.5, B.lift - 1 / 60 - now) : WORKING[feature] ?? 1.3),
        drawn: draftReady,
        done: draftReady,
      });
      if (calls === 1) {
        await rect('steps', page.locator('aside [data-chat-steps]'));
        marks.chipAfterGo = (await page.locator(`[data-ref-chip="${REF_MC}"]`).count()) === 1;
        await still('a-06-steps-working');
      }
    }
    marks.calls = calls;
    marks.lift = B.lift;
    marks.draftLanded = marks[`call${calls}Lands`];
    marks.stepsShown = (await page.locator('aside [data-chat-steps] [data-step]').count()) > 0;
    // ---- S6: the draft, dashed on the page; the chat says what it cost ----
    await rect('ghost', page.locator('#print-root [data-ai-ghost]'));
    await rect('ghostHead', page.locator('#print-root [data-ai-ghost-head]'));
    await rect('ghostAccept', page.locator('#print-root [data-ghost-accept]'));
    await rect('draftCard', page.locator('aside [data-write-draft="1"]'));
    await rect('stepsDone', page.locator('aside [data-chat-steps]'));
    await rect('spent', page.locator('aside [data-spent]').last());
    marks.draftOnPage = (await page.locator('#print-root [data-ai-ghost]').count()) >= 1;
    marks.spentText = await text(page.locator('aside [data-spent]').last());
    marks.ghostHeadText = await text(page.locator('#print-root [data-ai-ghost-head]'));
    marks.draftCardText = await text(page.locator('aside [data-write-draft="1"]'));
    marks.chipAfterDraft = (await page.locator(`[data-ref-chip="${REF_MC}"]`).count()) === 1;
    marks.nowAfterDraft = await text(page.locator('aside [data-chat-now]'));
    await r.hold(0.5);
    await still('a-07-draft-landed');
    await r.until(B.lift + 2.0);
    await r.moveTo(page.locator('#print-root [data-ai-ghost-head]').first(), { dur: 0.9, fx: 0.3, fy: 0.5 });
    // ---- S7: nothing changes until you accept ----
    await clickAtSure(r, B.accept, page.locator('#print-root [data-ghost-accept]').first(), { dur: 0.7, label: 'Accept' });
    marks.accept = lastEvent();
    await r.hold(0.5);
    const qid = await newQuestionId(page);
    marks.questionId = qid;
    marks.accepted = Boolean(qid);
    await rect('q2', page.locator(`#print-root [data-question-id="${qid}"]`));
    marks.q2Number = await text(page.locator(`#print-root [data-question-id="${qid}"]`).locator('xpath=.').first()).then((s) => s.slice(0, 60));
    marks.chipAfterAccept = (await page.locator(`[data-ref-chip="${REF_MC}"]`).count()) === 1;
    marks.nowAfterAccept = await text(page.locator('aside [data-chat-now]'));
    marks.chatAfterAccept = await text(panel);
    await still('a-08-accepted-q2');
    // ---- S8: not right? say so in the same chat. First the reference leaves (one click on its ✕): it was for the new question. ----
    const refChip = page.locator(`aside [data-chat-composer] [data-ref-chip="${REF_MC}"]`);
    if (await refChip.count()) {
      const x = refChip.first().locator('button').last();
      await rect('chipX', x);
      await clickAtSure(r, B.chipX, x, { dur: 0.6, label: 'remove the reference' });
      marks.chipX = lastEvent();
      await r.hold(0.3);
    }
    marks.chipGoneBeforeChange = (await refChip.count()) === 0;
    await clickAtSure(r, B.typeChange, composer.first(), { dur: 0.7, label: 'composer' });
    marks.composer2 = lastEvent();
    await r.hold(0.3);
    marks.typing2From = r.frames / 60;
    await r.type(REQUEST_B, { cps: 16 });
    marks.typing2To = r.frames / 60;
    await r.hold(0.6);
    await rect('line2', line);
    marks.line2Kind = await line.first().getAttribute('data-plan-line').catch(() => null);
    await note('lineHarder', line);
    marks.composerChipsBeforeSend2 = (await page.locator('aside [data-chat-composer] [data-ref-chip], aside [data-chat-composer] [data-attached-chip]').count());
    await still('a-09-harder-line');
    await clickAtSure(r, B.send2, send, { dur: 0.5, label: 'Send' });
    marks.send2 = lastEvent();
    const proposal = async (p) => (await p.locator('[data-proposal="modify"] [data-chat-accept]').count()) > 0;
    await env.step({ name: 'modify', wait: 1.3, drawn: proposal, done: proposal });
    marks.modifyShown = await proposal(page);
    const change = page.locator('[data-proposal="modify"]').last();
    const acceptBtn = page.locator('[data-proposal="modify"] [data-chat-accept]').last();
    await rect('proposal', change);
    await rect('changeList', page.locator('[data-change-list]').last());
    marks.proposalText = (await text(change)).slice(0, 600);
    await r.hold(0.25);
    await reveal(r, change, { dur: 0.7, margin: 16, align: 'top' });
    marks.proposalTop = r.frames / 60;
    await rect('proposalTop', change);
    await r.hold(0.4);
    await still('a-10-only-changes');
    await r.hold(1.2);
    await reveal(r, acceptBtn, { dur: 0.7, margin: 60 });
    marks.proposalFoot = r.frames / 60;
    await rect('accept2', acceptBtn);
    await clickAtSure(r, B.accept2, acceptBtn, { dur: 0.5, label: 'Accept' });
    marks.accept2 = lastEvent();
    await r.hold(0.5);
    await rect('q2after', page.locator(`#print-root [data-question-id="${qid}"]`));
    marks.chipAfterAccept2 = (await page.locator(`[data-ref-chip="${REF_MC}"]`).count()) === 1;
    await r.until(B.end);
    // The chat lives in the browser (localStorage), not in the paper: hand it to Take B (v3-long --chats=<out>/chats-final.json).
    const chats = await page.evaluate(() => localStorage.getItem('econgen.paperChats.v1'));
    marks.chatsSaved = Boolean(chats);
    if (chats && OUT_DIR) fs.writeFileSync(path.join(OUT_DIR, 'chats-final.json'), chats);
    marks.end = r.frames / 60;
    await still('a-11-end');
    relay.note = 'record() ran to the end';
  },
  check: (env) => {
    const m = env.marks;
    return m.panelOpen && m.pickerOpen && m.chipShown && m.planState === 'waiting' && Boolean(m.go) && m.stepsShown && m.draftOnPage && m.accepted && m.modifyShown && Boolean(m.accept2) && m.chipGoneBeforeChange && callsOk(env);
  },
});
