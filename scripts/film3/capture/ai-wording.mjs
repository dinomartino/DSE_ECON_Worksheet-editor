// k-0860 stages 2 and 3, R3 "Wording that reads like the exam": ✦ AI → Improve wording (HKDSE style) on the teacher's own
// MC question. The AI's suggestions come back as marks on the page and a bar ("3 suggested changes in 1 question ·
// HKDSE style notes 5 → 0"); a card beside the stem shows the words taken out and put in, in English and 中文, and
// the reason; Accept all writes them (bold NOT on the page). A take of the real app (a release-flag
// build of develop in out/): the answer is held and released on a frame count, so "Improving the wording…" lasts exactly --think
// seconds. The paper is made up; nothing leaves the machine but the one live call.
// Stage 3: `--ai=stand-in` (the default: the made-up answer below, no credit spent), `--ai=live` (ONE real call to the dev Mentor on this
// machine, dev credits only: capture/ai-relay.mjs, the ledger in Outbox/k-0860/, the answer kept in capture/fixtures/ai-wording.json) or
// `--ai=replay` (that saved answer, free). The film's footage is the live run, played back; FILM_APP names the release-flag build to record.
//
//   FILM_APP=<worktree> node scripts/film3/capture/ai-wording.mjs [--out=/tmp/k0860-work/capture/ai-wording] [--port=3862]
//        [--dpr=2] [--think=1.2] [--twice] [--no-video] [--ai=stand-in|live|replay] [--again]
//   then copy <out>/take1 → <store>/assets/clips/ai-wording and <out>/take1.json → <store>/assets/clips/ai-wording.json
import { basePaper, callsOk, runJob, t } from './common.mjs';

const TITLE = 'S5 Demand quiz';
const PAGE = '[data-film-scroller]';
const PAGE_SCROLL = 32; // px the paper is scrolled before the take: the app centres a question it opens a suggestion for, so this is where it already stands (the page does not move)

const mcq = (id, stem, options, answerIndex) => ({
  id,
  type: 'mcq',
  marks: 1,
  blocks: [{ kind: 'paragraph', id: `${id}b`, text: t(...stem) }],
  options: options.map(([en, zh], i) => ({ id: `${id}o${i}`, text: t(en, zh) })),
  answerIndex,
});

/**
 * Q1 is already in the exam's wording (the AI leaves it alone); Q2 is the teacher's own question (off the exam's
 * wording: "Which one of", a lower-case "not", a half-width ? in the 中文, one option in the past tense without a
 * full stop, a contraction). Both keys are C. Q2 sits lower on the page so that its suggestion card, the AI bar at the
 * foot of the page and the question's new wording all fit in one close-up.
 */
function paper() {
  return {
    ...basePaper(),
    title: t(TITLE, '中五需求小測'),
    questions: [
      mcq('q1', ['Which of the following will shift the supply curve of rice to the left?', '下列哪項會令米的供應曲線向左移動？'], [
        ['The price of rice rises.', '米的價格上升。'],
        ['More farmers enter the rice market.', '進入米市場的農民增加。'],
        ['The wage rate of farm workers rises.', '農業工人的工資率上升。'],
        ['A better farming technique is introduced.', '引入更先進的耕作技術。'],
      ], 2),
      mcq('q2', ['Which one of the following will not shift the demand curve for coffee?', '下面哪一個不會令咖啡的需求曲線移動?'], [
        ['The income of consumers rises.', '消費者的收入上升。'],
        ['The price of tea fell', '茶的價格下降了'],
        ['The price of coffee rises.', '咖啡的價格上升。'],
        ["Consumers don't like coffee as much", '消費者沒有那麼喜歡咖啡'],
      ], 2),
    ],
    layout: [],
    flow: [{ type: 'question', id: 'q1' }, { type: 'question', id: 'q2' }],
  };
}

/**
 * What the stand-in AI offers, by the teacher's own text (the wire text the app sends): the whole new text of the
 * line in both languages (`<b>` = bold on the page) and why, in both languages. Every other line is left out of
 * the reply, which the app reads as "nothing to change".
 */
const OFFER = new Map([
  ['Which one of the following will not shift the demand curve for coffee?', {
    en: 'Which of the following will <b>NOT</b> shift the demand curve for coffee?',
    zh: '下列哪項<b>不會</b>令咖啡的需求曲線移動？',
    why: {
      en: 'Exam wording: "Which of the following", with the negative in bold capitals.',
      zh: '依考試慣例：用「下列哪項」，否定字以粗體大楷標示。',
    },
  }],
  ['The price of tea fell', {
    en: 'The price of tea falls.',
    zh: '茶的價格下降。',
    why: { en: 'Options are sentences in the present tense, each ending with a full stop.', zh: '選項用現在式的完整句子，並以句號結尾。' },
  }],
  ["Consumers don't like coffee as much", {
    en: 'Consumers do not like coffee as much.',
    zh: '消費者沒有那麼喜歡咖啡。',
    why: { en: 'No contractions in exam questions; a full stop like the other options.', zh: '試題不用縮寫；與其他選項一樣以句號結尾。' },
  }],
]);

/** The question's reply: its changed lines only, the key as it was sent. */
function replyFor(request) {
  const outer = request.request ?? request;
  const user = (outer.contents ?? []).at(-1)?.parts?.map((p) => p.text ?? '').join('') ?? '';
  const payload = JSON.parse(user.slice(user.indexOf('{'), user.lastIndexOf('}') + 1));
  const items = (payload.questions ?? []).map((q) => ({
    q: q.q,
    answer: q.answer,
    fields: q.fields.flatMap((f) => {
      const offer = OFFER.get(String(f.en ?? '').trim());
      return offer ? [{ id: f.id, en: offer.en, zh: offer.zh, why: offer.why }] : [];
    }),
  }));
  return JSON.stringify({ items });
}

await runJob({
  id: 'ai-wording',
  port: 3862,
  think: 1.2,
  title: TITLE,
  language: 'bilingual',
  about: 'Improve wording (HKDSE style): marks on the page, a card with the words out and in, Accept all',
  paper,
  answer: (body) => ({ text: replyFor(body), charged: 9 }),
  async setup({ page, marks }) {
    // The app's first-visit hint ("Click any text to type") would sit under the bar for the whole take: dismissed off camera.
    await page.locator('[data-edit-hint] button').click();
    await page.waitForTimeout(500);
    marks.hintGone = (await page.locator('[data-edit-hint]').count()) === 0;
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
    const row = page.locator('[data-verb="check.wording"]').first();
    const bar = page.getByRole('status', { name: 'AI' });
    const next = bar.getByRole('button', { name: 'Next' });
    const acceptAll = bar.getByRole('button', { name: /^Accept all/ });
    const card = page.locator('[role="dialog"]').filter({ has: page.locator('[data-diff]') });
    const lastEvent = () => r.events.at(-1).t;

    await r.hold(0.4);
    await rect('question', q2);
    // The question's number, not its words: a click on the words would start typing in them.
    await r.click(q2, { fx: 0.035, fy: 0.12, dur: 0.6, label: 'select the question' });
    marks.select = lastEvent();
    await r.hold(0.5);
    marks.chipVisible = (await chip.count()) === 1;
    await rect('chip', chip);
    await r.click(chip, { dur: 0.5, label: '✦ AI' });
    marks.chip = lastEvent();
    await r.hold(0.8);
    marks.menuHasRow = (await row.count()) === 1;
    await rect('menu', row);
    await r.click(row, { dur: 0.5, label: 'Improve wording (HKDSE style)' });
    marks.send = lastEvent();
    // The app's own working state, `think` seconds of it; then the answer lands inside one frame.
    await r.hold(env.think);
    marks.workingShown = /Improving/.test((await bar.innerText().catch(() => '')) ?? '');
    await rect('barWorking', bar);
    await land((p) => p.evaluate(() => /suggested change/.test(document.querySelector('[role="status"][aria-label="AI"]')?.textContent ?? '')));
    marks.reply = marks.releaseAt / 60;
    const R = marks.releaseAt; // the landing frame
    const until = (s) => r.until((R + Math.round(s * 60)) / 60);
    marks.barText = (await bar.innerText()).replace(/\s+/g, ' ').trim();
    await rect('bar', bar);
    await rect('next', next);
    await rect('acceptAll', acceptAll);
    await rect('questionMarked', q2);
    // The teacher reads the summary, then walks to the first suggestion.
    await r.clickAt(R / 60 + 1.15, next, { dur: 0.55, label: 'Next suggestion' });
    marks.next = lastEvent();
    await r.hold(0.45);
    marks.cardShown = (await card.count()) === 1;
    await rect('card', card);
    await rect('diffEn', card.locator('[data-diff="en"]'));
    await rect('diffZh', card.locator('[data-diff="zh"]'));
    marks.diffOps = await card.locator('[data-diff-op]').count();
    await r.clickAt(R / 60 + 3.75, acceptAll, { dur: 0.45, label: 'Accept all' });
    marks.accept = lastEvent();
    marks.appears = marks.accept + 1 / 60;
    await until(6.1);
    await rect('result', q2);
    marks.pageText = (await q2.innerText()).replace(/\s+/g, ' ').trim();
    // The teacher's own stem is gone from the page (what replaced it is the AI's: the stand-in's, or the real model's).
    marks.questionChanged = marks.pageText.length > 0 && !marks.pageText.includes('Which one of the following will not shift the demand curve for coffee?');
    marks.end = r.frames / 60;
    relay.note = 'record() ran to the end';
  },
  check: (env) => env.marks.hintGone && env.marks.chipVisible && env.marks.menuHasRow && env.marks.workingShown && env.marks.cardShown && env.marks.questionChanged && callsOk(env, ['polish']),
});
