// k-0860 v2, Take A "the teacher demo" (hero scenes S1–S8, 0–47.4 s): a teacher is one question short for Monday's quiz. They open ✦ Write,
// say what they need in plain words, point at a real past paper question to write like (HKDSE 2018 Paper 1 Q18, picked in the Past
// paper bank), Send: the Studio reads the reference, picks the key point, writes, draws, checks and the draft appears dashed on the page.
// They Accept it, then ask for a change (✦ AI → the question's chat → Harder) and accept the change.
//
// A take of the real app (a release-flag build of develop in $FILM_APP/out), the Past paper bank served from the store (capture/fetch-bank.mjs).
// Every AI call is PARKED until the recording lets it go (env.step): each call's waiting is composed (the film shows 1.5–2.5 s of the app's
// own working state, never the real 6–30 s) and the last call's answer lands ON THE MUSIC'S LIFT (bar 16 = 29.77 s). Nothing is typed into the
// app by the job except the request; the AI's text is never edited.
//
//   --ai=stand-in (default; made-up answers, a dry run) | --ai=live (dev Mentor on this machine, dev credits, the v2 ledger) | --ai=replay
//   FILM_APP=<release-flag build> FILM_LEDGER=<Outbox/k-0860/v2/credits-ledger-v2.jsonl> node scripts/film3/capture/v2-write.mjs --out=<dir>
//        [--ai=live --budget=150 --max-credits=60 --max-calls=6] [--dpr=2] [--dry-frames] [--no-video]
//   then copy <out>/take1 → <store>/assets/clips/v2-write and <out>/take1.json → <store>/assets/clips/v2-write.json; <out>/paper-final.json starts Take B.
import { BAR, REF_MC, REQUEST_A, TITLE, clickAtSure, dismissHint, newQuestionId, paperA, reveal, standInAnswer } from './v2-common.mjs';
import { callsOk, runJob } from './common.mjs';

/** Where each beat sits in the film (seconds from the take's first frame = the hero's first frame; the music's bars × BAR). */
const B = {
  writeTab: 4.5, // S2 (bars 2–3.5): the ✦ Write tab is clicked
  composer: 7.0, // S3 (3.5–6): the box is clicked and the request typed
  addRef: 11.4, // S4 (6–11): "+ Reference", the picker, Market and Price → Price Ceiling, the past paper question, "Use as reference"
  part: 12.5,
  topic: 13.4,
  card: 15.9,
  use: 19.2,
  send: 21.0, // S5 (11–16): Send; the Studio's steps; the last answer lands on the lift
  lift: 16 * BAR, // 29.77 s
  accept: 35.2, // S7 (18.5–20: 34.42–37.21): Accept on the page (S6 = bars 16–18.5: the draft is read)
  chipAI: 37.3, // S8 (20–25: 37.21–46.51): ✦ AI → Write with AI… → Harder → the change, read from the top → Accept
  menuRow: 38.3,
  harder: 39.5,
  accept2: 45.2,
  end: 46.8, // bar 25 = 46.51 s; the take runs on a little past it
};
/** How long the app shows each Studio call working (seconds); the last call (solve) is held until the lift. */
const WORKING = { 'studio.pick': 2.2, 'studio.write': 2.8, 'studio.diagram': 1.6 };

const inPicker = (page, sel) => page.locator(`[data-reference-picker] ${sel}`);

await runJob({
  id: 'v2-write',
  port: 3871,
  think: 1.5,
  title: TITLE,
  language: 'en',
  balance: 487.4,
  about: 'the teacher demo, Take A: open ✦ Write, say it, pick a past paper question, Send, the draft, Accept, ask for a change',
  paper: paperA,
  answer: standInAnswer(),
  async setup({ page }) {
    await dismissHint(page);
  },
  async record(env) {
    const { page, r, relay, marks, rect } = env;
    const lastEvent = () => r.events.at(-1).t;
    const panel = page.locator('aside [data-write-panel]');
    const composer = panel.locator('[data-chat-input]');
    const send = page.locator('aside [data-chat-send]').first();
    const stopped = async (p) => (await p.locator('aside [data-chat-stop]').count()) === 0;
    const draftReady = async (p) => (await stopped(p)) && (await p.locator('aside [data-write-draft="1"]').count()) > 0;

    // ---- S1: the problem. The paper as the teacher left it: one question, the quiz needs another. ----
    await rect('paper', page.locator('#print-root .paper'));
    await rect('q1', page.locator('#print-root [data-question-id="q1"]'));
    await r.until(1.0);
    await rect('writeTab', page.locator('[data-sidebar-tab="write"]'));
    // ---- S2: open ✦ Write ----
    await clickAtSure(r, B.writeTab, page.locator('[data-sidebar-tab="write"]').first(), { dur: 0.7, label: '✦ Write' });
    marks.writeTab = lastEvent();
    await r.hold(0.9);
    marks.panelOpen = (await panel.count()) === 1;
    await rect('panel', panel);
    await rect('composer', composer);
    await rect('pickBtn', panel.locator('[data-write-pick]'));
    // ---- S3: say it in plain words ----
    await clickAtSure(r, B.composer, composer.first(), { dur: 0.6, label: 'composer' });
    marks.composer = lastEvent();
    await r.hold(0.3);
    marks.typingFrom = r.frames / 60;
    await r.type(REQUEST_A, { cps: 16 });
    marks.typingTo = r.frames / 60;
    await rect('typed', composer);
    await rect('addRef', page.locator('[data-add-reference]'));
    // ---- S4: pick a past paper question to write like ----
    await clickAtSure(r, B.addRef, page.locator('[data-add-reference]').first(), { dur: 0.6, label: '+ Reference' });
    marks.addRef = lastEvent();
    await r.hold(0.9);
    marks.pickerOpen = (await page.locator('[data-reference-picker]').count()) === 1;
    await rect('picker', page.locator('[data-reference-picker]'));
    await clickAtSure(r, B.part, page.locator('[data-reference-picker]').getByText('Market and Price', { exact: true }).first(), { dur: 0.55, label: 'Market and Price' });
    marks.part = lastEvent();
    await r.hold(0.3);
    const topicEl = inPicker(page, '[data-pastpaper-topic="price-ceiling"]').first();
    await reveal(r, topicEl, { dur: 0.6 });
    await clickAtSure(r, B.topic, topicEl, { dur: 0.5, label: 'Price Ceiling' });
    marks.topic = lastEvent();
    await r.hold(0.5);
    const card = inPicker(page, `[data-reference-card="${REF_MC}"]`).first();
    // The clock is virtual in a take: a wait is frames, not Playwright's rAF polling.
    for (let i = 0; i < 600 && !(await card.count()); i++) await r.frame();
    const scroller = await reveal(r, card, { dur: 0.8, margin: 12, align: 'top' });
    marks.cardInView = r.frames / 60;
    await rect('cardList', page.locator(scroller));
    await clickAtSure(r, B.card, card, { dur: 0.6, label: 'HKDSE 2018 Paper 1 Q18' });
    marks.card = lastEvent();
    await r.hold(0.4);
    await rect('card', card);
    await rect('useBtn', page.locator('[data-reference-picker]').getByRole('button', { name: 'Use as reference' }));
    await clickAtSure(r, B.use, page.locator('[data-reference-picker]').getByRole('button', { name: 'Use as reference' }), { dur: 0.6, label: 'Use as reference' });
    marks.use = lastEvent();
    await r.hold(0.5);
    marks.chipShown = (await page.locator(`[data-ref-chip="${REF_MC}"]`).count()) === 1;
    await rect('chip', page.locator(`[data-ref-chip="${REF_MC}"]`));
    await rect('composerRef', composer);
    await rect('send', send);
    // ---- S5: Send. The Studio's steps, each call's waiting composed; the last answer lands on the lift. ----
    await clickAtSure(r, B.send, send, { dur: 0.55, label: 'Send' });
    marks.send = lastEvent();
    let calls = 0;
    for (let over = false; !over && calls < 6;) {
      calls += 1;
      over = await env.step({
        name: `call${calls}`,
        wait: (feature, now) => (/solve/.test(feature ?? '') ? Math.max(0.5, B.lift - 1 / 60 - now) : WORKING[feature] ?? 1.5),
        drawn: draftReady,
        done: draftReady,
      });
      if (calls === 1) await rect('steps', page.locator('aside [data-chat-steps]'));
    }
    marks.calls = calls;
    marks.lift = B.lift;
    marks.draftLanded = marks[`call${calls}Lands`];
    marks.stepsShown = (await page.locator('aside [data-chat-steps] [data-step]').count()) > 0;
    // ---- S6: the draft, dashed on the page and in the chat ----
    await rect('ghost', page.locator('#print-root [data-ai-ghost]'));
    await rect('ghostHead', page.locator('#print-root [data-ai-ghost-head]'));
    await rect('ghostAccept', page.locator('#print-root [data-ghost-accept]'));
    await rect('draftCard', page.locator('aside [data-write-draft="1"]'));
    await rect('stepsDone', page.locator('aside [data-chat-steps]'));
    marks.draftOnPage = (await page.locator('#print-root [data-ai-ghost]').count()) >= 1;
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
    await rect('chipAI', page.locator(`#print-root [data-question-ai="${qid}"]`));
    // ---- S8: not right? ask for a change ----
    await clickAtSure(r, B.chipAI, page.locator(`#print-root [data-question-ai="${qid}"]`).first(), { dur: 0.7, label: '✦ AI' });
    marks.chipAI = lastEvent();
    await r.hold(0.4);
    await rect('menuRow', page.locator('[data-verb="write.chat"]'));
    await clickAtSure(r, B.menuRow, page.locator('[data-verb="write.chat"]').first(), { dur: 0.5, label: 'Write with AI…' });
    marks.menuRow = lastEvent();
    await r.hold(0.6);
    marks.questionChat = (await page.locator(`[data-question-chat="${qid}"]`).count()) === 1;
    await rect('qchat', page.locator(`[data-question-chat="${qid}"]`));
    await rect('harder', page.locator('button[data-quick="harder"]'));
    await clickAtSure(r, B.harder, page.locator('button[data-quick="harder"]').first(), { dur: 0.55, label: 'Harder' });
    marks.harder = lastEvent();
    const proposal = async (p) => (await p.locator('[data-proposal="modify"] [data-chat-accept]').count()) > 0;
    await env.step({ name: 'modify', wait: 1.3, drawn: proposal, done: proposal });
    marks.modifyShown = await proposal(page);
    const change = page.locator('[data-proposal="modify"]').last();
    const acceptBtn = page.locator('[data-proposal="modify"] [data-chat-accept]').last();
    await rect('proposal', change);
    await rect('changeList', page.locator('[data-change-list]').last());
    // The card is taller than the chat and the app scrolls it to its foot (the explanation, Discard, Accept). The teacher reads it from the top, where the
    // question's own words change (struck out, then the new words), and goes back down to Accept.
    await r.hold(0.25);
    await reveal(r, change, { dur: 0.7, margin: 16, align: 'top' });
    marks.proposalTop = r.frames / 60;
    await rect('proposalTop', change);
    await r.hold(1.6);
    await reveal(r, acceptBtn, { dur: 0.7, margin: 60 });
    marks.proposalFoot = r.frames / 60;
    await rect('accept2', acceptBtn);
    await clickAtSure(r, B.accept2, acceptBtn, { dur: 0.5, label: 'Accept' });
    marks.accept2 = lastEvent();
    await r.hold(0.5);
    await rect('q2after', page.locator(`#print-root [data-question-id="${qid}"]`));
    await r.until(B.end);
    marks.end = r.frames / 60;
    relay.note = 'record() ran to the end';
  },
  check: (env) => {
    const m = env.marks;
    return m.panelOpen && m.pickerOpen && m.chipShown && m.stepsShown && m.draftOnPage && m.accepted && m.questionChat && m.modifyShown && callsOk(env);
  },
});
