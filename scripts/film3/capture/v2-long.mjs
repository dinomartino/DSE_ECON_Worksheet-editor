// k-0860 v2, Take B "the teacher demo" (hero scene S9, 15.8 s): a long question with its marking scheme. The teacher opens a NEW chat, points at a real
// HKDSE long question to write like (Market and Price → Government Intervention → HKDSE 2012 Paper 2 Q5(a), "an effective price ceiling"; the picker
// opens on long questions: the composer's kind is LQ) and sends it as it is. The Studio writes one long question: parts with their marks, a marking scheme under each part, and the
// real long questions it followed ("Written like N real long questions"). The teacher opens "Marking scheme ▸", then Accepts.
//
// Starts from the paper Take A ended with: --paper=<A's paper-final.json> (a stand-in rehearsal uses a made-up one). A take of the real app; every AI call is
// parked until the recording lets it go (env.step) and the draft lands at a chosen second. HKEAA's own marking scheme is never drawn: the picker's past paper
// sheets come out of common.mjs without it (the Answer-colour lines and their model diagram are removed as the sheet is drawn); only the AI's own draft card,
// which says so on its face ("AI-made · not checked"), shows a scheme.
//
//   FILM_APP=<release-flag build> FILM_LEDGER=<…/credits-ledger-v2.jsonl> node scripts/film3/capture/v2-long.mjs --out=<dir> --paper=<A's paper-final.json>
//        [--ai=live --budget=150 --max-credits=60 --max-calls=6] [--dpr=2] [--dry-frames] [--no-video]
//   then copy <out>/take1 → <store>/assets/clips/v2-long and <out>/take1.json → <store>/assets/clips/v2-long.json; <out>/paper-final.json starts Take C.
import { REF_LQ, TITLE, clickAtSure, dismissHint, openWriteTab, paperAfterA, reveal, standInAnswer } from './v2-common.mjs';
import { callsOk, runJob } from './common.mjs';

/** Seconds from the take's first frame (= the hero's bar 25, 46.51 s). Targets: a step that runs late (a scroll, a settle) pushes the next one later, never earlier. */
const B = {
  settings: 0.7, // the composer's ⚙ (1 question · Same level · English)
  kindOpt: 1.7, // Question type → LQ
  addRef: 2.8, // "+ Reference": the picker opens on long questions
  search: 3.8, // the picker's search box: "price ceiling"
  card: 5.8, // the long question
  use: 7.8, // "Use as reference"
  send: 8.6, // Send, as it is
  lands: 10.7, // the draft lands (the last call's answer)
  scheme: 11.2, // "Marking scheme ▸"
  accept: 13.4, // Accept
  end: 16.1, // the take ends 1.6 s or more after Accept (the app saves 1.2 s after the last change; common.mjs also flushes on leave)
};
const picker = (page) => page.locator('[data-reference-picker]');

await runJob({
  id: 'v2-long',
  port: 3872,
  think: 1.5,
  title: TITLE,
  language: 'en',
  balance: 480,
  about: 'the teacher demo, Take B: a long question like a past paper one, its marking scheme, Accept',
  paper: paperAfterA,
  answer: standInAnswer(),
  async setup({ page }) {
    await dismissHint(page);
    await openWriteTab(page);
    await dismissHint(page);
  },
  async record(env) {
    const { page, r, relay, marks, rect } = env;
    const lastEvent = () => r.events.at(-1).t;
    const panel = page.locator('aside [data-write-panel]');
    const composer = panel.locator('[data-chat-input]');
    const send = page.locator('aside [data-chat-send]').first();
    const draft = page.locator('aside [data-long-draft]');
    const draftReady = async (p) => (await p.locator('aside [data-long-draft]').count()) > 0 && (await p.locator('aside [data-chat-stop]').count()) === 0;

    await rect('paper', page.locator('#print-root .paper'));
    await rect('panel', panel);
    await rect('composer', composer);
    await rect('addRef', page.locator('[data-add-reference]'));
    // ---- the composer's kind: LQ (the box says "LQ · any marks · English") ----
    await rect('settings', page.locator('[data-chat-settings]'));
    await clickAtSure(r, B.settings, page.locator('[data-chat-settings]').first(), { dur: 0.6, label: 'settings' });
    marks.settings = lastEvent();
    await r.hold(0.5);
    await rect('settingsPop', page.locator('[data-chat-kind]'));
    await clickAtSure(r, B.kindOpt, page.locator('[data-chat-kind-option="lq"]').first(), { dur: 0.45, label: 'LQ' });
    marks.kindOpt = lastEvent();
    await r.hold(0.45);
    await r.press('Escape', { label: 'close' });
    await r.hold(0.3);
    marks.summaryLq = await page.locator('aside [data-chat-settings-summary]').first().innerText();
    // ---- pick a long question to write like ----
    await clickAtSure(r, B.addRef, page.locator('[data-add-reference]').first(), { dur: 0.6, label: '+ Reference' });
    marks.addRef = lastEvent();
    await r.hold(0.6);
    marks.pickerOpen = (await picker(page).count()) === 1;
    marks.pickerKind = (await page.locator('[data-picker-kind="lq"]').first().getAttribute('aria-pressed')) ?? (await page.locator('[data-picker-kind="lq"]').first().getAttribute('data-state'));
    await rect('picker', picker(page));
    // The search box finds it at once: "price ceiling" (Market and Price → Government Intervention → the card is the same pick, a longer way round).
    const search = picker(page).getByPlaceholder('Search every question…').first();
    await clickAtSure(r, B.search, search, { dur: 0.5, label: 'search' });
    await r.hold(0.1);
    await r.type('price ceiling', { cps: 18 });
    marks.searched = r.frames / 60;
    await r.hold(0.3);
    const card = picker(page).locator(`[data-reference-card="${REF_LQ}"]`).first();
    for (let i = 0; i < 600 && !(await card.count()); i++) await r.frame(); // the clock is virtual: a wait is frames
    await r.hold(0.25); // the results' sheets draw and the list settles before the pointer is aimed
    const scroller = await reveal(r, card, { dur: 0.7, margin: 90 }); // only if the card is not already in view
    marks.cardInView = r.frames / 60;
    await rect('cardList', page.locator(scroller));
    await clickAtSure(r, B.card, card, { dur: 0.6, label: 'HKDSE 2012 Paper 2 Q5(a)' });
    marks.card = lastEvent();
    await r.hold(0.4);
    await rect('card', card);
    marks.pickedCard = (await card.getAttribute('aria-pressed')) === 'true';
    const use = page.getByRole('button', { name: 'Use as reference' });
    await rect('useBtn', use);
    await clickAtSure(r, B.use, use, { dur: 0.6, label: 'Use as reference' });
    marks.use = lastEvent();
    await r.hold(0.5);
    marks.chipShown = (await page.locator('aside [data-ref-chip]').count()) === 1;
    marks.summary = await page.locator('aside [data-chat-settings-summary]').first().innerText();
    await rect('chip', page.locator('aside [data-ref-chip]'));
    await rect('composerRef', composer);
    await rect('send', send);
    // ---- Send, as it is ----
    await clickAtSure(r, B.send, send, { dur: 0.55, label: 'Send' });
    marks.send = lastEvent();
    let calls = 0;
    for (let over = false; !over && calls < 6;) {
      calls += 1;
      over = await env.step({
        name: `call${calls}`,
        wait: (feature, now) => (/pick|topic/.test(feature ?? '') ? 1.8 : Math.max(0.5, B.lands - now)),
        drawn: draftReady,
        done: draftReady,
      });
      if (calls === 1) await rect('working', panel);
    }
    marks.calls = calls;
    marks.draftLanded = marks[`call${calls}Lands`];
    marks.draftShown = (await draft.count()) === 1;
    await rect('draft', draft);
    await rect('draftSheet', page.locator('aside [data-long-sheet]'));
    await rect('examples', page.locator('aside [data-long-examples]'));
    marks.examples = await page.locator('aside [data-long-examples]').first().innerText().catch(() => '');
    marks.draftMarks = await draft.locator('header').first().innerText().catch(() => '');
    // ---- the marking scheme, then Accept ----
    await r.until(Math.max(r.frames / 60, B.scheme - 1.5));
    await reveal(r, page.locator('aside [data-long-scheme]').first(), { dur: 0.7, margin: 150 }); // the card is taller than the chat: scroll its foot into view
    await rect('schemeBtn', page.locator('aside [data-long-scheme]'));
    await clickAtSure(r, B.scheme, page.locator('aside [data-long-scheme]').first(), { dur: 0.6, label: 'Marking scheme' });
    marks.scheme = lastEvent();
    await r.hold(0.5);
    await rect('draftOpen', draft);
    await reveal(r, page.locator('aside [data-long-accept]').first(), { dur: 0.8, margin: 90 });
    await rect('accept', page.locator('aside [data-long-accept]'));
    await clickAtSure(r, B.accept, page.locator('aside [data-long-accept]').first(), { dur: 0.6, label: 'Accept' });
    marks.accept = lastEvent();
    await r.hold(0.6);
    marks.accepted = (await page.locator('aside [data-long-draft][data-state="added"]').count()) === 1;
    await rect('paperAfter', page.locator('#print-root .paper').last());
    await r.until(B.end);
    marks.end = r.frames / 60;
    relay.note = 'record() ran to the end';
  },
  check: (env) => {
    const m = env.marks;
    return m.pickerOpen && m.pickedCard && m.chipShown && m.draftShown && m.accepted && callsOk(env);
  },
});
