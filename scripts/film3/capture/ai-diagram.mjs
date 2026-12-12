// k-0860 stages 2 and 3, act R4 "Diagrams drawn for you": one continuous take of the real app, on the shared harness
// (capture/common.mjs). A made-up question needs a supply-and-demand figure it does not have:
//   1. ⌘K, "Make diagrams for this question" -> the app's own working state -> a figure proposal -> Accept,
//   2. the part's answer says a maximum rent below the market rent: "✦ Draw on the diagram" -> working ->
//      the answer drawn in red on the same axes (the ceiling, Qs, Qd, the shortage) -> Accept.
// The first call answers the figure's spec (feature studio.diagram), the second the answer's steps (feature diagram.answer). Each
// is held until the recording releases it on a frame.
// Stage 3: `--ai=stand-in` (the default: the made-up answer below, no credit spent), `--ai=live` (ONE real call to the dev Mentor on this
// machine, dev credits only: capture/ai-relay.mjs, the ledger in Outbox/k-0860/, the answer kept in capture/fixtures/ai-diagram.json) or
// `--ai=replay` (that saved answer, free). The film's footage is the live run, played back; FILM_APP names the release-flag build to record.
//
//   FILM_APP=<worktree> node scripts/film3/capture/ai-diagram.mjs [--out=/tmp/k0860-work/capture/ai-diagram] [--port=3863] [--think=1.2] [--twice]
//        [--ai=stand-in|live|replay] [--again]
//        [--balance=8787]   stand-in only: the made-up credit balance the chip shows when the take starts (a live take shows the dev account's)
//   then copy <out>/take1 -> <store>/assets/clips/ai-diagram and <out>/take1.json -> ….json
//
// Moments (clip seconds): palette (⌘K), typing [a, b], send (the row click), reply (the figure lands), accept
// (Accept on the figure), close (Esc), send2 (Draw on the diagram), reply2 (the red answer lands), accept2, end.
import { basePaper, callsOk, runJob, t } from './common.mjs';

const TITLE = 'S5 Rent control test';
const para = (id, en, zh) => ({ kind: 'paragraph', id, text: t(en, zh) });
const text = (en, zh = '') => ({ en, zh });

/** The figure the stand-in draws (a live or replayed take uses the real one) for "Figure 1 shows the market for subdivided flats": demand, supply, E and P0. */
const FIGURE = {
  kind: 'curves', reason: '', placement: 'question', template: '', title: text(''),
  xAxis: text('Quantity of flats', '單位數量'), yAxis: text('Monthly rent ($)', '每月租金 ($)'),
  curves: [
    { id: 'd', role: 'demand', slope: 'normal', place: 'mid', label: 'D', shape: 'none', rise: 'rising', start: 'none', cap: 'none', through: [] },
    { id: 's', role: 'supply', slope: 'normal', place: 'mid', label: 'S', shape: 'none', rise: 'rising', start: 'none', cap: 'none', through: [] },
  ],
  shifts: [], levels: [], points: [{ a: 'd', b: 's', name: 'E', xTick: '', yTick: 'P_0' }], gaps: [], brackets: [], bands: [], shades: [], marks: [], changeArrows: false,
};

/** The answer's drawing: the ceiling below E, where it meets S and D, and the shortage between (all in red). */
const NO_ROLES = { demand: '', supply: '', shifted: '', mr: '', mc: '', control: '', world: '', raised: '' };
const step = (o) => ({ op: '', curve: '', dir: '', size: '', label: '', labelZh: '', a: '', b: '', xTick: '', yTick: '', kind: '', side: '', of: '', preset: '', roles: NO_ROLES, axes: [], from: [], ...o });
const STEPS = {
  steps: [
    step({ op: 'line', kind: 'level', side: 'below', of: 'E', size: 'medium', label: 'P_max', from: ['a1'] }),
    step({ op: 'meet', a: 'P_max', b: 'S', xTick: 'Q_s', from: ['a2'] }),
    step({ op: 'meet', a: 'P_max', b: 'D', xTick: 'Q_d', from: ['a2'] }),
    step({ op: 'bracket', a: 'Q_s', b: 'Q_d', label: 'Shortage', labelZh: '短缺', from: ['a3'] }),
  ],
  skipped: [],
};

// The post-reply schedule, in seconds after the figure lands (R): the act has 7.44 s after its reply.
const FIGURE_DWELL = 2.5; // the figure on screen before Accept is pressed
const CLOSE_AFTER = 0.2; // Esc this long after Accept (the card reads "Accepted" meanwhile)
const DRAW_AT = 3.2; // the press on "✦ Draw on the diagram"
const THINK2 = 1.0; // the app's own working state before the red answer lands
const ANSWER_DWELL = 2.0; // the red answer on screen before Accept is pressed
const TAIL = 1.3; // the finished page after the second Accept
/** Where the Draw button is put (viewport y) when the figure has pushed it down the panel. */
const DRAW_Y = 600;

await runJob({
  id: 'ai-diagram',
  title: TITLE,
  port: 3863,
  think: 1.2,
  balance: Number(process.argv.find((a) => a.startsWith('--balance='))?.slice('--balance='.length) ?? 8787),
  language: 'bilingual',
  about: 'R4: Make diagrams (figure), then Draw on the diagram (the red answer)',
  paper: () => ({
    ...basePaper(),
    name: TITLE,
    title: t(TITLE, 'S5 租金管制小測'),
    instructions: t('Answer ALL questions.', '回答全部問題。'),
    questions: [
      {
        id: 'q1', type: 'structured',
        blocks: [
          para('q1a', 'The government sets a maximum monthly rent for subdivided flats in Hong Kong. The maximum rent is below the market rent.', '政府為香港的分間單位訂立每月最高租金。最高租金低於市場租金。'),
          para('q1b', 'Figure 1 shows the market for subdivided flats before the maximum rent is set.', '圖 1 顯示在訂立最高租金前，分間單位的市場。'),
        ],
        parts: [
          {
            id: 'q1p1',
            blocks: [para('q1p1a', 'Explain why the maximum rent leads to a shortage of subdivided flats.', '試解釋為何最高租金會令分間單位出現短缺。')],
            marks: 4,
            answer: t(
              'The maximum rent is set below the market rent, so it is binding. At this rent the quantity of flats demanded is greater than the quantity supplied. A shortage of subdivided flats results.',
              '最高租金定於市場租金之下，因此具有約束力。在此租金水平，單位的需求量大於供應量，分間單位出現短缺。',
            ),
          },
        ],
      },
    ],
    layout: [],
    flow: [{ type: 'question', id: 'q1' }],
  }),
  answer: (body) => {
    if (body.feature === 'studio.diagram') return { text: JSON.stringify(FIGURE), charged: 9 };
    if (body.feature === 'diagram.answer') return { text: JSON.stringify(STEPS), charged: 6 };
    return { text: '{}', charged: 0 }; // any other call would show in relay.generates and fail the check
  },

  async setup(env) {
    const { page } = env;
    // Animations the page starts are paused on the spot, at time 0. The virtual clock (film/capture/vtime.mjs) seeks
    // every animation it SEES to the frame's time, but one that starts and runs in real time before the frame's own
    // sync (a dialog loaded on first use, a transition an Accept sets off) can finish unseen: its opening animation is
    // skipped in one take and played in the next. Paused at creation, it starts from 0 on the first frame that syncs.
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
    // The Teacher version shows the red answer layer; the question is selected so the palette's row has its scope.
    await page.getByRole('radio', { name: 'Teacher', exact: true }).first().click();
    await page.waitForTimeout(800);
    // The app's one-time hint ("Click any text to type") is dismissed off camera.
    const hint = page.locator('div.pointer-events-auto', { hasText: 'Click any text to type' }).first();
    if (await hint.count()) {
      await hint.getByRole('button').first().click();
      await page.waitForTimeout(600);
    }
    await page.locator('#print-root [data-question-id="q1"]').first().click({ position: { x: 200, y: 20 } });
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    // The focus goes back to the page itself (Escape leaves it in whatever the click focused), so every take starts
    // ⌘K from the same focus; the question stays selected (that is the app's own state, not the focus).
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    await page.waitForTimeout(300);
  },

  async record(env) {
    const { page, r, marks, land, think, rect } = env;
    const q = page.locator('#print-root [data-question-id="q1"]').first();
    const pageFigure = page.locator('#print-root [data-question-id="q1"] svg').first();
    const palette = page.getByRole('dialog', { name: 'Search commands' });
    const row = page.getByRole('option', { name: /Make diagrams for this question/ }).first();
    const make = page.locator('[data-testid="make-diagrams"]');
    const card = page.locator('[data-testid="make-card"]');
    const acceptFigure = card.getByRole('button', { name: 'Accept', exact: true });
    const draw = page.getByRole('button', { name: /Draw on the diagram/ }).first();
    const proposal = page.locator('[data-testid="draw-answer-proposal"]'); // the dialog's body: the footer is its sibling
    const proposalDialog = page.getByRole('dialog').filter({ has: proposal });
    const acceptAnswer = proposalDialog.getByRole('button', { name: 'Accept', exact: true });
    const pressAt = () => (r.frames - 1) / 60; // the press frame of the click or key just made
    // A click like r.click, except that what it opens (a dialog loaded on first use) is awaited INSIDE the press
    // frame, in real time, before the frame's virtual time passes: its opening animation then starts on the same
    // frame in every take (the Recorder's own click leaves that to a race with the chunk's arrival).
    const clickOpening = async (target, label, { dur, dwell = 0.1 }, opened) => {
      const to = await r.moveTo(target, { dur });
      await r.hold(dwell);
      await r.frame(async () => {
        await r.pointerTo(to.x, to.y);
        r.event('click', label, to);
        await page.mouse.down();
        await page.mouse.up();
        await opened.waitFor({ state: 'attached' });
      });
    };
    // No third-party model name, web address or e-mail may be on screen: the page's text is scanned at each beat.
    const FORBIDDEN = /gemini|hydrogen|google|openai|gpt-?\d|claude|deepseek|qwen|https?:|www\.|\.com\b|@[a-z]+\./i;
    marks.forbidden = [];
    const scan = async (where) => {
      const hit = await page.evaluate((src) => (document.body.innerText.match(new RegExp(src, 'ig')) ?? []).slice(0, 5), FORBIDDEN.source);
      if (hit.length) marks.forbidden.push({ where, hit });
    };

    // ---- 1. Make diagrams ---------------------------------------------------------------------
    await r.hold(0.5);
    marks.selectedAtStart = (await page.locator('#print-root [data-question-ai="q1"]').count()) === 1;
    await rect('question', q);
    await rect('panel', page.locator('aside'));
    await r.press('Control+k');
    marks.palette = pressAt();
    await r.hold(0.2);
    marks.typing = [r.t];
    await r.type('make diagrams', { cps: 22 });
    marks.typing.push(r.t);
    await r.hold(0.15); // the typed command is on screen a moment before the glide to its row: the act's first frame has it
    await rect('palette', palette);
    await rect('row', row);
    await scan('palette');
    await clickOpening(row, 'Make diagrams for this question', { dur: 0.55 }, make);
    marks.send = pressAt();
    // The app's own working state, `think` seconds of it; then the figure lands inside one frame.
    await r.hold(think);
    marks.workingShown = (await make.count()) === 1 && (await card.first().getAttribute('data-state')) !== 'ready';
    await rect('working', make);
    await scan('working');
    await land((p) => p.evaluate(() => Boolean(document.querySelector('[data-testid="make-card"][data-state="ready"]'))));
    marks.reply = marks.releaseAt / 60;
    const first = { releaseAt: marks.releaseAt, replyAt: marks.replyAt, heldRequests: marks.heldRequests }; // the registry's `reply` is the figure's
    const R = marks.reply;
    marks.figureReady = (await card.first().getAttribute('data-state')) === 'ready';
    await r.hold(0.4); // the dialog's own pop to full height settles
    await rect('proposal', card);
    await rect('dialog', make);
    await rect('figure', card.locator('svg'));
    await rect('accept', acceptFigure);
    await scan('figure');
    await r.clickAt(R + FIGURE_DWELL, acceptFigure, { dur: 0.55, dwell: 0.1, label: 'Accept' });
    marks.accept = pressAt();
    // The figure is on the page behind the dialog; the panel (blurred behind it) is moved so the Draw button
    // sits in view when the dialog closes, as a person would have scrolled there.
    for (let i = 0; i < 8; i++) await r.frame();
    marks.drawFound = await page.evaluate(() => Boolean([...document.querySelectorAll('aside button')].find((b) => /Draw on the diagram/.test(b.textContent ?? ''))));
    await r.frame(() => page.evaluate((y) => {
      const btn = [...document.querySelectorAll('aside button')].find((b) => /Draw on the diagram/.test(b.textContent ?? ''));
      let box = btn?.parentElement;
      while (box && !(getComputedStyle(box).overflowY === 'auto' && box.scrollHeight > box.clientHeight)) box = box.parentElement;
      if (btn && box) box.scrollTop += Math.round(btn.getBoundingClientRect().y - y);
    }, DRAW_Y));
    await r.until(marks.accept + CLOSE_AFTER);
    await r.press('Escape');
    marks.close = pressAt();
    marks.figureOnPage = (await page.locator('#print-root [data-question-id="q1"] svg').count()) === 1;
    marks.figureMarkupBefore = (await pageFigure.innerHTML()).length; // the figure alone, before the red layer
    await rect('page', q);
    await rect('result', pageFigure);
    await rect('draw', draw);
    await scan('page');
    const drawBox = await draw.boundingBox();
    marks.drawInView = Boolean(drawBox) && drawBox.y > 160 && drawBox.y + drawBox.height < 890;

    // ---- 2. Draw on the diagram -----------------------------------------------------------------
    await r.until(R + DRAW_AT - 0.3 - 0.1);
    await clickOpening(draw, 'Draw on the diagram', { dur: 0.3 }, page.getByText('Reading the answer and drawing it'));
    marks.send2 = pressAt();
    await r.hold(THINK2);
    marks.working2Shown = (await page.getByText('Reading the answer and drawing it').count()) > 0;
    await rect('working2', page.getByRole('dialog').filter({ hasText: 'Reading the answer and drawing it' }));
    await land((p) => p.evaluate(() => Boolean(document.querySelector('[data-testid="draw-answer-proposal"]'))));
    marks.reply2 = marks.releaseAt / 60;
    Object.assign(marks, { releaseAt2: marks.releaseAt, replyAt2: marks.replyAt, heldRequests2: marks.heldRequests }, first);
    const R2 = marks.reply2;
    await r.hold(0.4);
    await rect('proposal2', proposalDialog);
    await rect('figure2', proposal.locator('svg').first());
    await rect('steps2', proposal.locator('ol'));
    await scan('answer');
    await rect('accept2', acceptAnswer);
    marks.stepCount = await proposal.locator('input[type="checkbox"]').count();
    await r.clickAt(R2 + ANSWER_DWELL, acceptAnswer, { dur: 0.45, dwell: 0.1, label: 'Accept' });
    marks.accept2 = pressAt();
    await r.hold(TAIL);
    await rect('result2', pageFigure);
    await rect('page2', q);
    await scan('end');
    marks.figureMarkupAfter = (await pageFigure.innerHTML()).length;
    // The stand-in's red layer names "Shortage"; a live take's words are the model's, so there the figure has grown by the red layer.
    marks.answerOnPage = env.ai.mode === 'stand-in' ? (await pageFigure.getByText('Shortage').count()) > 0 : marks.figureMarkupAfter > marks.figureMarkupBefore;
    marks.proposalClosed = (await proposal.count()) === 0;
    marks.end = (r.frames - 1) / 60;
  },

  check: (env) => {
    const { marks, relay } = env;
    return callsOk(env, ['studio.diagram', 'diagram.answer'])
    && relay.other.length === 0 && marks.selectedAtStart && marks.workingShown && marks.figureReady && marks.figureOnPage && marks.drawFound && marks.drawInView
    && marks.working2Shown && (env.ai.mode === 'stand-in' ? marks.stepCount === 4 : marks.stepCount >= 1) && marks.answerOnPage && marks.proposalClosed && marks.forbidden.length === 0;
  },
});
