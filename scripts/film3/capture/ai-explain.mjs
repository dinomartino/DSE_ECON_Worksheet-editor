// k-0860 stages 2 and 3, act R5 "A new explanation in one tap": one continuous take of the real app, on the shared harness
// (capture/common.mjs). A made-up MC question has a thin explanation ("52 − 40 = 12."); its ✦ Write pane is open on it.
//   1. One tap on "✦ New explanation" in the pane's quick row: the page's dark bar says "Writing the explanation again",
//   2. the new explanation comes back as a card by the page's own text (the words out and in, English and 中文) and the
//      credits chip in the pane drops by what the run cost,
//   3. Accept writes it; Done on the bar closes the review; the cursor rests on the credits chip.
// The one call (feature `answers`) is answered by the recording on a frame, so the app's own working state lasts exactly --think
// seconds.
// Stage 3: `--ai=stand-in` (the default: the made-up answer below, no credit spent), `--ai=live` (ONE real call to the dev Mentor on this
// machine, dev credits only: capture/ai-relay.mjs, the ledger in Outbox/k-0860/, the answer kept in capture/fixtures/ai-explain.json) or
// `--ai=replay` (that saved answer, free). The film's footage is the live run, played back; FILM_APP names the release-flag build to record.
//
//   FILM_APP=<worktree> node scripts/film3/capture/ai-explain.mjs [--out=/tmp/k0860-work/capture/ai-explain] [--port=3864] [--think=1.2] [--twice]
//        [--ai=stand-in|live|replay] [--again]
//        [--balance=8787]   stand-in only: the made-up credit balance the chip shows when the take starts (a live take shows the dev account's)
//   then copy <out>/take1 -> <store>/assets/clips/ai-explain and <out>/take1.json -> ….json
//
// Moments (clip seconds): send (the tap on New explanation), reply (the card lands), accept (Accept on the card),
// done (Done on the bar), chip (the cursor rests on the credits chip), end.
import { basePaper, callsOk, runJob, t } from './common.mjs';

const TITLE = 'S5 Production quiz';
const PAGE = '[data-film-scroller]';
const CHARGED = 10; // what the stand-in "charges": the figure the pane's cost line says when the button is tapped ("Uses about 10 credits")
const BALANCE = Number(process.argv.find((a) => a.startsWith('--balance='))?.slice('--balance='.length) ?? 8787);

const para = (id, en, zh) => ({ kind: 'paragraph', id, text: t(en, zh) });
const mc = (id, stem, options, answerIndex, explanation) => ({
  id,
  type: 'mcq',
  marks: 1,
  blocks: [para(`${id}b`, ...stem)],
  options: options.map(([en, zh], i) => ({ id: `${id}o${i}`, text: t(en, zh) })),
  answerIndex,
  explanation: t(...explanation),
});

/** What the stand-in AI writes for the key's explanation (both languages). */
const NEW = {
  en: 'Marginal product is the extra output from employing one more worker: 52 − 40 = 12 lessons per week.',
  zh: '邊際產量是多聘用一名工人所增加的產量：每星期 52 − 40 = 12 節課。',
};
/** The reply the answers engine reads: the key's rationale (option A is the key) becomes the explanation. */
const REPLY = JSON.stringify({ items: [{ key: 'a1', answerEn: '', answerZh: '', points: [], rationales: [{ option: 'A', en: NEW.en, zh: NEW.zh }] }] });

/** Q1 has a good explanation; Q2's is the thin one this act rewrites. */
const paper = () => ({
  ...basePaper(),
  title: t(TITLE, 'S5 生產小測'),
  instructions: t('Answer ALL questions.', '回答全部問題。'),
  questions: [
    mc('q1', ['Which of the following is a fixed cost for a bakery?', '下列哪項是麵包店的固定成本？'], [
      ['The flour used each day.', '每日使用的麵粉。'],
      ['The monthly rent of the shop.', '店舖的每月租金。'],
      ['The electricity used by the ovens.', '焗爐使用的電力。'],
      ['The wages paid for each loaf baked.', '按每個麵包計算的工資。'],
    ], 1, ['Rent stays the same whatever the number of loaves baked, so it is a fixed cost.', '無論烘焗多少個麵包，租金都不變，因此屬固定成本。']),
    // A one-line stem in each language keeps the question short, so the page's review room (the card, the bar) fits under it.
    mc('q2', ['One more tutor lifts weekly output from 40 to 52 lessons. The tutor’s marginal product is', '多聘用一名導師，每星期產量由 40 節課增至 52 節課。這名導師的邊際產量是'], [
      ['12 lessons.', '12 節課。'],
      ['40 lessons.', '40 節課。'],
      ['52 lessons.', '52 節課。'],
      ['92 lessons.', '92 節課。'],
    ], 0, ['52 − 40 = 12.', '52 − 40 = 12。']),
  ],
  layout: [],
  flow: [{ type: 'question', id: 'q1' }, { type: 'question', id: 'q2' }],
});

// The post-reply schedule, in seconds after the card lands (R): the act has 3.72 s after its reply.
const ACCEPT_AT = 1.85; // the card dwells this long before Accept is pressed
const DONE_AT = 2.35; // Done on the bar: the review closes, the page shows only the new explanation
const CHIP_GLIDE = 0.45; // the pointer's glide to the credits chip after Done
const END_AT = 3.85; // the take's end

/**
 * The credits chip: the stand-in's made-up balance drops by exactly what it "charged"; a live or replayed take shows the
 * dev account's real balance, which went down by what the run cost (whatever the number).
 */
const chipNumber = (text) => Number(String(text).replace(/[^\d.]/g, ''));
function chipOk(env, marks) {
  if (env.ai.mode === 'stand-in') return marks.chipBefore === `AI credits ${BALANCE.toLocaleString('en-US')}` && marks.chipAfter === `AI credits ${(BALANCE - CHARGED).toLocaleString('en-US')}`;
  return /^AI credits [\d,.]+$/.test(marks.chipBefore) && /^AI credits [\d,.]+$/.test(marks.chipAfter) && chipNumber(marks.chipAfter) < chipNumber(marks.chipBefore);
}

await runJob({
  id: 'ai-explain',
  title: TITLE,
  port: 3864,
  think: 1.2,
  balance: BALANCE,
  language: 'bilingual',
  about: 'R5: New explanation in one tap (card by the page text, Accept, Done), the credits chip',
  paper,
  answer: (body) => (body.feature === 'answers' ? { text: REPLY, charged: CHARGED } : { text: '{}', charged: 0 }), // any other call would show in relay.generates and fail the check

  async setup(env) {
    const { page } = env;
    // Animations the page starts are paused on the spot, at time 0 (see capture/ai-diagram.mjs: the virtual clock seeks
    // the animations it SEES; one that starts and finishes in real time before the frame's sync would otherwise be
    // skipped in one take and played in the next).
    await page.evaluate(() => {
      new MutationObserver(() => {
        for (const a of document.getAnimations()) {
          if (a.playState === 'running') {
            a.pause();
            a.currentTime = 0;
          }
        }
      }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    });
    // The Teacher version shows the explanations; the app's one-time hint ("Click any text to type") is dismissed off camera.
    await page.getByRole('radio', { name: 'Teacher', exact: true }).first().click();
    await page.waitForTimeout(800);
    await page.locator('[data-edit-hint] button').click();
    await page.waitForTimeout(500);
    // Question 2 is selected and its ✦ Write pane opened, as the teacher would have before this act.
    await page.locator('#print-root [data-question-id="q2"]').first().click({ position: { x: 200, y: 12 } });
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    await page.locator('#print-root [data-question-ai="q2"]').first().click();
    await page.waitForTimeout(500);
    await page.locator('[data-verb="write.chat"]').first().click();
    await page.locator('aside [data-write-panel]').waitFor({ state: 'attached' });
    await page.waitForTimeout(900);
    // The paper's scroll box (the nearest scrolling ancestor of the sheets) is tagged and scrolled so that the
    // explanation stands in the middle of the window: that is where the app itself puts the text it opens a card
    // for, so the page does not move when the card lands.
    await page.evaluate(([attr]) => {
      let el = document.querySelector('#print-root');
      while (el && !(el.scrollHeight > el.clientHeight + 40 && /(auto|scroll)/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
      if (!el) throw new Error('the paper has no scroll box');
      el.setAttribute(attr, '');
    }, [PAGE.slice(1, -1)]);
    await page.waitForTimeout(300);
    const [en, zh] = ['52 − 40 = 12.', '52 − 40 = 12。'].map((text) => page.locator('#print-root [data-question-id="q2"]').getByText(text, { exact: true }).first());
    const [a, b, box] = await Promise.all([en.boundingBox(), zh.boundingBox(), page.locator(PAGE).boundingBox()]);
    if (!a || !b || !box) throw new Error('the explanation or the paper box is not on screen');
    const middle = (a.y + b.y + b.height) / 2;
    await page.evaluate(([sel, dy]) => { document.querySelector(sel).scrollTop += dy; }, [PAGE, middle - (box.y + box.height / 2)]);
    await page.waitForTimeout(500);
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    await page.waitForTimeout(300);
  },

  async record(env) {
    const { page, r, relay, marks, rect, land, think } = env;
    const q2 = page.locator('#print-root [data-question-id="q2"]').first();
    const pane = page.locator('aside [data-write-panel]');
    const pill = pane.locator('[data-quick="explanation"]');
    const chip = pane.locator('[data-ai-chip]');
    const bar = page.getByRole('status', { name: 'AI' });
    const card = page.locator('[role="dialog"]').filter({ has: page.locator('[data-diff]') });
    const accept = card.getByRole('button', { name: 'Accept', exact: true });
    const barDone = bar.getByRole('button', { name: 'Done' });
    const lastEvent = () => r.events.at(-1).t;
    const scrollTop = () => page.evaluate((sel) => document.querySelector(sel).scrollTop, PAGE);
    // No third-party model name, web address or e-mail may be on screen: the page's text is scanned at each beat.
    const FORBIDDEN = /gemini|hydrogen|google|openai|gpt-?\d|claude|deepseek|qwen|https?:|www\.|\.com\b|@[a-z]+\./i;
    marks.forbidden = [];
    const scan = async (where) => {
      const hit = await page.evaluate((src) => (document.body.innerText.match(new RegExp(src, 'ig')) ?? []).slice(0, 5), FORBIDDEN.source);
      if (hit.length) marks.forbidden.push({ where, hit });
    };

    // ---- 1. one tap on New explanation --------------------------------------------------------
    await r.hold(0.5);
    marks.selectedAtStart = (await page.locator('#print-root [data-question-ai="q2"]').count()) === 1 && (await pane.locator('[data-question-composer="q2"]').count()) === 1;
    marks.pillThere = (await pill.count()) === 1;
    marks.scrollBefore = await scrollTop();
    await rect('question', q2);
    await rect('panel', pane);
    await rect('quickRow', pane.locator('[data-quick-actions]'));
    await rect('pill', pill);
    await rect('chip', chip);
    await rect('chipRow', pane.locator('[data-chat-ai-status]'));
    await rect('composer', pane.locator('[data-chat-input]'));
    marks.chipBefore = (await chip.innerText()).trim();
    await scan('start');
    await r.click(pill, { dur: 0.6, dwell: 0.1, label: 'New explanation' });
    marks.send = lastEvent();
    // The app's own working state, `think` seconds of it; then the answer lands inside one frame.
    await r.hold(think);
    marks.workingShown = /Writing the explanation/.test((await bar.innerText().catch(() => '')) ?? '');
    await rect('barWorking', bar);
    await scan('working');
    await land((p) => p.evaluate(() => /compare it with the old one/.test(document.querySelector('[role="status"][aria-label="AI"]')?.textContent ?? '') && Boolean(document.querySelector('[role="dialog"] [data-diff]'))));
    marks.reply = marks.releaseAt / 60;
    const R = marks.reply;
    marks.cardShown = (await card.count()) === 1;
    marks.scrollAfter = await scrollTop();
    marks.scrollStill = Math.abs(marks.scrollAfter - marks.scrollBefore) < 1;
    await r.hold(0.4); // the card's own pop settles
    marks.scrollSettled = Math.abs((await scrollTop()) - marks.scrollBefore) < 1;
    await rect('card', card);
    await rect('accept', accept);
    await rect('bar', bar);
    await rect('questionCard', q2);
    marks.barText = (await bar.innerText()).replace(/\s+/g, ' ').trim();
    marks.chipAfter = (await chip.innerText()).trim();
    // The new explanation's English words, off the card: what stays (same) and what is put in (ins), not what is struck (del).
    // The stand-in's words or the real model's: the page and the checks never name them.
    marks.newExplanation = await card.locator('[data-diff="en"] p').first().evaluate((p) => [...p.childNodes].filter((n) => n.nodeName !== 'DEL').map((n) => n.textContent).join('').replace(/\s+/g, ' ').trim());
    await scan('card');

    // ---- 2. Accept, Done -------------------------------------------------------------------------
    await r.clickAt(R + ACCEPT_AT, accept, { dur: 0.7, dwell: 0.1, label: 'Accept' });
    marks.accept = lastEvent();
    await r.hold(0.2);
    marks.barAfterAccept = (await bar.innerText()).replace(/\s+/g, ' ').trim();
    await rect('barAccepted', bar);
    await rect('barDone', barDone);
    await r.clickAt(R + DONE_AT, barDone, { dur: 0.3, dwell: 0.05, label: 'Done' });
    marks.done = lastEvent();
    await r.hold(0.2);
    marks.reviewClosed = (await card.count()) === 0 && (await bar.count()) === 0;
    await rect('result', q2);
    await rect('explanation', q2.getByText(marks.newExplanation.slice(0, 24)).first());
    marks.pageText = (await q2.innerText()).replace(/\s+/g, ' ').trim();
    marks.explanationOnPage = marks.newExplanation.length > 0 && marks.pageText.includes(marks.newExplanation);

    // ---- 3. the credits chip ---------------------------------------------------------------------
    // The pointer rests on the chip's right end, so its arrow does not cover the number it points at.
    await r.moveTo(chip, { dur: CHIP_GLIDE, fx: 0.96, fy: 0.3 });
    marks.chip = (r.frames - 1) / 60;
    await rect('chipAfter', chip);
    marks.chipText = (await chip.innerText()).trim();
    marks.costLine = (await pane.locator('[data-chat-ai-status]').innerText()).replace(/\s+/g, ' ').trim();
    await scan('chip');
    await r.until(R + END_AT);
    marks.end = r.frames / 60;
    relay.note = 'record() ran to the end';
  },

  check: (env) => {
    const { marks, relay } = env;
    return callsOk(env, ['answers']) && relay.other.length === 0
    && marks.selectedAtStart && marks.pillThere && marks.workingShown && marks.cardShown && marks.scrollStill && marks.scrollSettled
    && marks.explanationOnPage && marks.reviewClosed
    && chipOk(env, marks) && marks.chipText === marks.chipAfter
    && marks.forbidden.length === 0;
  },
});
