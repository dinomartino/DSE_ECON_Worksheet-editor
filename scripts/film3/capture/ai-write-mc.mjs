// k-0860 stages 2 and 3: the R1 clip again (`ai-write-mc`), on the shared harness (capture/common.mjs). The same
// made-up paper and the same choreography as capture/ai-proof.mjs up to the moment the answer lands (the
// frames before it are the take the user approved), with the footage the hero and the Reels cut need AFTER
// it: a dwell of 3.7 s (two bars of the music) on the proposal before Accept, and a tail of 3.9 s on the new
// question (the act is four bars, 7.4 s, from the reply).
// Stage 3: `--ai=stand-in` (the default: the made-up answer below, no credit spent), `--ai=live` (ONE real call to the dev Mentor on this
// machine, dev credits only: capture/ai-relay.mjs, the ledger in Outbox/k-0860/, the answer kept in capture/fixtures/ai-write-mc.json) or
// `--ai=replay` (that saved answer, free). The film's footage is the live run, played back; FILM_APP names the release-flag build to record.
//
//   FILM_APP=<worktree> node scripts/film3/capture/ai-write-mc.mjs [--out=/tmp/k0860-work/capture/ai-write-mc] [--port=3872] [--twice]
//        [--ai=stand-in|live|replay] [--again] [--max-calls=4] [--max-credits=60]
//   then copy <out>/take1 → <store>/assets/clips/ai-write-mc and <out>/take1.json → ….json
import { basePaper, callsOk, empty, runJob, t } from './common.mjs';

const TITLE = 'S4 Elasticity quiz';
/** Accept lands this long after the reply: two bars at 129 BPM (the reply anchors on the lift). */
const DWELL_FRAMES = 223;
/** What the stand-in AI writes for the empty question (an invented MC, both languages; a live or replayed take uses the real answer). */
const DRAFT = JSON.stringify({
  stem: { en: 'Which of the following will increase the demand for rice in Hong Kong?', zh: '下列哪項會令香港的白米需求增加？' },
  statements: [],
  options: [
    { en: 'A rise in household income, if rice is a normal good.', zh: '若白米是正常物品，家庭收入上升。' },
    { en: 'A fall in the price of rice.', zh: '白米價格下跌。' },
    { en: 'A rise in the cost of producing rice.', zh: '生產白米的成本上升。' },
    { en: 'A subsidy to rice farmers.', zh: '政府資助米農。' },
  ],
  answer: 0,
  explanation: { en: 'Rice is a normal good: a rise in income raises its demand.', zh: '白米是正常物品：收入上升令其需求增加。' },
  parts: [],
  summary: { en: 'Wrote a question on what shifts demand.', zh: '擬寫了一條關於需求移動因素的題目。' },
});

await runJob({
  id: 'ai-write-mc',
  title: TITLE,
  port: 3872,
  about: 'R1: ✦ Write drafts the empty MC; Accept writes it',
  paper: () => ({
    ...basePaper(),
    name: TITLE,
    title: t(TITLE, 'S4 彈性小測'),
    questions: [
      {
        id: 'q1', type: 'mcq', marks: 1,
        blocks: [{ kind: 'paragraph', id: 'q1b', text: t('A taxi company raises its fares by 6% and the number of trips falls by 3%. The price elasticity of demand for its trips is', '一間的士公司把車資提高 6%，載客次數減少 3%。其載客服務的需求價格彈性為') }],
        options: ['0.5', '2', '3', '9'].map((x, i) => ({ id: `q1o${i}`, text: t(x) })),
        answerIndex: 0,
      },
      {
        id: 'q2', type: 'mcq', marks: 1,
        blocks: [{ kind: 'paragraph', id: 'q2b', text: empty() }],
        options: ['a', 'b', 'c', 'd'].map((id) => ({ id: `q2${id}`, text: empty() })),
        answerIndex: 0,
      },
    ],
    layout: [],
    flow: [{ type: 'question', id: 'q1' }, { type: 'question', id: 'q2' }],
  }),
  answer: () => ({ text: DRAFT, charged: 12 }),

  async record(env) {
    const { page, r, marks, land, think, rect } = env;
    const q2 = page.locator('#print-root [data-question-id="q2"]').first();
    const chip = page.locator('#print-root [data-question-ai="q2"]').first();
    const writeRow = page.locator('[data-verb="write.chat"]').first();
    const pane = page.locator('aside [data-write-panel]:has([data-question-draft="q2"])');
    const working = '[data-turn="ai"][data-status="working"]';

    await r.hold(0.4);
    await rect('question', q2);
    await r.click(q2, { fx: 0.5, fy: 0.5, dur: 0.6, label: 'select the empty question' });
    await r.hold(0.5);
    marks.chipVisible = (await chip.count()) === 1;
    await r.click(chip, { dur: 0.5, label: '✦ AI' });
    await r.hold(0.6);
    marks.menuHasWriteRow = (await writeRow.count()) === 1;
    await r.click(writeRow, { dur: 0.45, label: 'Write with AI…' });
    await r.hold(0.7);
    marks.paneOpen = (await pane.count()) === 1;
    await rect('panel', pane);
    await rect('composer', pane.locator('[data-chat-input]'));
    await r.click(pane.locator('[data-chat-input]'), { dur: 0.5, label: 'composer' });
    await r.type('A harder one, on what shifts the demand for rice', { cps: 22 });
    await r.hold(0.35);
    marks.sendAt = r.frames;
    await rect('send', pane.locator('[data-chat-send]'));
    await r.click(pane.locator('[data-chat-send]'), { dur: 0.45, label: 'Send' });
    // The app's own working state, `think` seconds of it; then the answer lands inside one frame.
    await r.hold(think);
    marks.workingShown = (await page.locator(working).count()) > 0;
    await land((p) => p.evaluate((w) => !document.querySelector(w) && Boolean(document.querySelector('[data-proposal="draft"] [data-draft-preview="mc"]')), working));
    marks.workingGone = (await page.locator(working).count()) === 0;
    marks.proposalShown = (await pane.locator('[data-proposal="draft"] [data-draft-preview="mc"]').count()) === 1;
    await rect('proposal', pane.locator('[data-proposal="draft"]').last());
    await rect('accept', pane.locator('[data-chat-accept]').last());
    // The dwell: Accept is clicked DWELL_FRAMES after the reply (the click event is 38 frames after the hold ends).
    const replyFrame = r.frames;
    await r.hold((DWELL_FRAMES - 38) / 60);
    await r.click(pane.locator('[data-chat-accept]').last(), { dur: 0.5, label: 'Accept' });
    marks.acceptDwellFrames = r.frames - replyFrame;
    await r.hold(3.9);
    await rect('result', q2);
    marks.questionFilled = await page.evaluate(() => {
      try { return JSON.parse(localStorage.getItem('econ-worksheet:film-proof') ?? '{}').questions?.[1]?.options?.[0]?.text?.en?.length > 0; } catch { return false; }
    });
  },

  // Stand-in: the one call; live and replay: at least one (the app's own steps for a question), none failed.
  check: (env) => callsOk(env) && env.marks.chipVisible && env.marks.menuHasWriteRow && env.marks.paneOpen && env.marks.workingShown && env.marks.workingGone && env.marks.proposalShown && env.marks.questionFilled,
});
