// k-0860 stages 2 and 3, R2 "Long questions with their marking schemes": the ✦ Write chat drafts an EMPTY long question
// (a stem, parts (a) (b) (c) with their marks, a model answer and marking points for each) and Accept writes it.
// A take of the real app (a release-flag build of develop in out/): the answer is held and released on a frame
// count, so "Working…" lasts exactly --think seconds. The paper is made up; nothing leaves the machine but the one live call.
// Stage 3: `--ai=stand-in` (the default: the made-up answer below, no credit spent), `--ai=live` (ONE real call to the dev Mentor on this
// machine, dev credits only: capture/ai-relay.mjs, the ledger in Outbox/k-0860/, the answer kept in capture/fixtures/ai-write-lq.json) or
// `--ai=replay` (that saved answer, free). The film's footage is the live run, played back; FILM_APP names the release-flag build to record.
// `--show-balance=N` (replay only): the credits chip starts at N and every balance the page is told shifts by the same
// amount (the charges and the answer do not change): R2 is replayed with 572.891, where R1 leaves the balance.
//
//   FILM_APP=<worktree> node scripts/film3/capture/ai-write-lq.mjs [--out=/tmp/k0860-work/capture/ai-write-lq] [--port=3861]
//        [--dpr=2] [--think=1.2] [--twice] [--no-video] [--ai=stand-in|live|replay] [--show-balance=N] [--again]
//   then copy <out>/take1 → <store>/assets/clips/ai-write-lq and <out>/take1.json → <store>/assets/clips/ai-write-lq.json
import { cubicInOut } from '../../film/capture/recorder.mjs';
import { basePaper, callsOk, empty, runJob, t } from './common.mjs';

const TITLE = 'S5 Price controls quiz';

/**
 * The empty long question the chat will write: 3 empty parts of 2 marks each, alone on the paper. (Stage 2 had a finished
 * MC above it. The model's real answer is long, with a model answer for each part: below an MC the paper runs onto a second
 * page when Accept writes it, and the editor then shows its page rail and re-fits the zoom, a jump of the whole page. Alone,
 * the written question stays on page 1 and the page does not move.) Its id stays q2: the selectors and the registry know it.
 */
function paper() {
  return {
    ...basePaper(),
    title: t(TITLE, '中五價格管制小測'),
    questions: [
      {
        id: 'q2', type: 'structured',
        blocks: [{ kind: 'paragraph', id: 'q2b', text: empty() }],
        parts: ['a', 'b', 'c'].map((p) => ({ id: `q2${p}`, blocks: [{ kind: 'paragraph', id: `q2${p}b`, text: empty() }], marks: 2 })),
      },
    ],
    layout: [],
    flow: [{ type: 'question', id: 'q2' }],
  };
}

const point = (en, zh, marks = 1) => ({ text: { en, zh }, marks });
const none = { en: '', zh: '' };

/**
 * What the stand-in AI writes for the empty long question (an invented rent ceiling question, both languages; a live or replayed take uses the real answer):
 * a lead-in, three parts of 2 marks, and a marking scheme of two 1-mark points for each. No model answers, and
 * every line short enough for one line of the chat card, so the card shows the question and its scheme only.
 */
const DRAFT = {
  stem: {
    en: 'The government sets a rent ceiling below the equilibrium rent.',
    zh: '政府設定低於均衡租金的租金上限。',
  },
  statements: [],
  options: [],
  answer: 0,
  explanation: none,
  parts: [
    {
      stem: { en: 'Explain why a shortage of flats arises.', zh: '解釋為何出現住宅單位短缺。' },
      marks: 2,
      answer: none,
      points: [
        point('Qd > Qs at the rent ceiling', '在租金上限下，需求量大於供應量'),
        point('A shortage of flats arises', '出現住宅單位短缺'),
      ],
    },
    {
      stem: { en: 'Explain **ONE** non-price way to allocate flats.', zh: '解釋分配單位的**一個**非價格方法。' },
      marks: 2,
      answer: none,
      points: [
        point('A non-price method, e.g. queuing', '一個非價格方法，例如輪候'),
        point('Explains how it decides who gets a flat', '解釋如何決定誰得到單位'),
      ],
    },
    {
      stem: { en: 'Explain why the quality of flats may fall.', zh: '解釋為何住宅單位的質素可能下降。' },
      marks: 2,
      answer: none,
      points: [
        point('Rental income is capped', '租金收入受到限制'),
        point('Landlords spend less on maintenance', '業主減少維修開支'),
      ],
    },
  ],
  summary: { en: 'Wrote a rent ceiling question in three parts, with its marking scheme.', zh: '擬寫了一條租金上限題目，共三個分題，並附評卷參考。' },
};

const REQUEST = 'A 6-mark question on a rent ceiling, with its marking scheme';

/** The chat log (its own scroll box) in the page, for the recorder's scripted scroll. */
const LOG = 'aside [data-write-panel] [role="log"]';
/** The paper's scroll box, tagged in setup (an attribute only: no pixel changes). */
const PAGE = '[data-film-scroller]';
/**
 * The paper is scrolled this far before the take starts (stage 2: 135, under the MC above the slot). The slot is now the
 * first question, near the top of the page, and the written question (about 580 px with the model's answers) ends above the
 * zoom control (y 846) of the window without any scroll.
 */
const PAGE_SCROLL = 0;
/** Accept is clicked this long after the reply (two bars of the music at 129 BPM: 3.72 s), the dwell the scenes need. */
const ACCEPT_AFTER = 3.75;
/** The take ends this long after the reply: the new question stays on the page for the rest of the act. */
const END_AFTER = 6.1;

await runJob({
  id: 'ai-write-lq',
  port: 3861,
  think: 1.2,
  title: TITLE,
  language: 'bilingual',
  about: '✦ Write drafts an empty long question with its parts, marks and marking scheme; Accept writes it',
  paper,
  answer: () => ({ text: JSON.stringify(DRAFT), charged: 18 }),
  async setup({ page }) {
    // The Teacher version: the answer key and the marking points show on the page in the answer colour.
    await page.getByRole('radio', { name: 'Teacher', exact: true }).click();
    await page.waitForTimeout(600);
    // The paper's scroll box: the nearest scrolling ancestor of the sheets.
    await page.evaluate(([attr, y]) => {
      let el = document.querySelector('#print-root');
      while (el && !(el.scrollHeight > el.clientHeight + 40 && /(auto|scroll)/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
      if (!el) throw new Error('the paper has no scroll box');
      el.setAttribute(attr, '');
      el.scrollTop = y;
    }, [PAGE.slice(1, -1), PAGE_SCROLL]);
    await page.waitForTimeout(400);
  },
  async record(env) {
    const { page, r, relay, marks, rect, land } = env;
    const q2 = page.locator('#print-root [data-question-id="q2"]').first();
    const chip = page.locator('#print-root [data-question-ai="q2"]').first();
    const writeRow = page.locator('[data-verb="write.chat"]').first();
    const pane = page.locator('aside [data-write-panel]:has([data-question-draft="q2"])');
    const log = pane.locator('[role="log"]');
    const composer = pane.locator('[data-chat-input]');
    const send = pane.locator('[data-chat-send]');
    const accept = pane.locator('[data-chat-accept]').last();
    const proposal = pane.locator('[data-proposal="draft"]').last();
    const lastEvent = () => r.events.at(-1).t;

    await r.hold(0.4);
    await rect('question', q2);
    await r.click(q2, { fx: 0.5, fy: 0.5, dur: 0.6, label: 'select the empty long question' });
    marks.select = lastEvent();
    await r.hold(0.5);
    marks.chipVisible = (await chip.count()) === 1;
    await rect('chip', chip);
    await r.click(chip, { dur: 0.5, label: '✦ AI' });
    marks.chip = lastEvent();
    await r.hold(0.6);
    marks.menuHasWriteRow = (await writeRow.count()) === 1;
    await rect('menu', writeRow);
    await r.click(writeRow, { dur: 0.45, label: 'Write with AI…' });
    marks.pane = lastEvent();
    await r.hold(0.7);
    marks.paneOpen = (await pane.count()) === 1;
    await rect('panel', pane);
    await rect('log', log);
    await rect('composer', composer);
    await r.click(composer, { dur: 0.5, label: 'composer' });
    marks.composer = lastEvent();
    marks.typingFrom = r.frames / 60;
    await r.type(REQUEST, { cps: 22 });
    marks.typingTo = r.frames / 60;
    await r.hold(0.35);
    await rect('send', send);
    await r.click(send, { dur: 0.45, label: 'Send' });
    marks.send = lastEvent();
    // The app's own working state, `think` seconds of it; then the answer lands inside one frame.
    await r.hold(env.think);
    marks.workingShown = (await page.locator('[data-turn="ai"][data-status="working"]').count()) > 0;
    // The card lands with its first line at the top of the chat (the app's own scroll to the foot is replaced by
    // this one, so the first frame of the proposal shows the question and its first part, not its last).
    await land((p) => p.evaluate((sel) => {
      const done = !document.querySelector('[data-turn="ai"][data-status="working"]') && Boolean(document.querySelector('[data-proposal="draft"] [data-draft-preview="lq"]'));
      if (!done) return false;
      const box = document.querySelector(sel);
      const card = [...document.querySelectorAll('[data-proposal="draft"]')].at(-1);
      box.scrollTop = Math.max(0, card.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 12);
      return true;
    }, LOG));
    marks.reply = marks.releaseAt / 60;
    marks.proposalShown = (await pane.locator('[data-proposal="draft"] [data-draft-preview="lq"]').count()) === 1;
    const R = marks.releaseAt; // the landing frame
    const until = (s) => r.until((R + Math.round(s * 60)) / 60);
    await rect('proposalTop', proposal);
    const dims = await page.evaluate((sel) => { const el = document.querySelector(sel); return { client: el.clientHeight, scroll: el.scrollHeight, top: el.scrollTop }; }, LOG);
    marks.logBox = dims;
    const over = Math.max(0, dims.scroll - dims.client);
    // The teacher reads the card from its first line; the pointer rests over the chat, then the card scrolls to its foot.
    await until(1.0);
    await r.moveTo(log, { fx: 0.965, fy: 0.45, dur: 0.5 }); // beside the card, not over its words
    await until(1.6);
    // The card is long (the model's answers: ~1,700 px in a 584 px chat): read from its first line, then scrolled to its foot
    // over 1.5 s, so the words go by at a pace the eye follows (stage 2's short card: 0.85 s).
    if (over - dims.top > 4) await r.scrollTo(LOG, over, { dur: 1.5, ease: cubicInOut });
    await rect('proposalFoot', proposal);
    await rect('accept', accept);
    await r.clickAt(R / 60 + ACCEPT_AFTER, accept, { dur: 0.55, label: 'Accept' });
    marks.accept = lastEvent();
    marks.appears = marks.accept + 1 / 60;
    await until(END_AFTER);
    await rect('result', q2);
    marks.questionFilled = await page.evaluate(() => {
      try { return JSON.parse(localStorage.getItem('econ-worksheet:film-proof') ?? '{}').questions?.find((q) => q.id === 'q2')?.parts?.[0]?.blocks?.[0]?.text?.en?.length > 0; } catch { return false; }
    });
    marks.end = r.frames / 60;
    relay.note = 'record() ran to the end';
  },
  check: (env) => env.marks.chipVisible && env.marks.menuHasWriteRow && env.marks.paneOpen && env.marks.workingShown && env.marks.proposalShown && env.marks.questionFilled && callsOk(env),
});
