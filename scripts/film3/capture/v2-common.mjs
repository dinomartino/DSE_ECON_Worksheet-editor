// k-0860 v2 (the teacher demo): what the three take jobs share: the teacher's paper, the made-up stand-in answers (a dry run
// only; the film's footage is the live run), the request and the references, and small page helpers.
//
//   Take A  v2-write.mjs   open ✦ Write, say it, pick a past paper question, Send, the draft, Accept, ask for a change
//   Take B  v2-long.mjs    a long question like a past paper one, its marking scheme, Accept  (starts from A's paper)
//   Take C  v2-export.mjs  the Export dialog, then the real .docx's pages (starts from B's paper; no AI call)
//
// A take of the real app (a release-flag build of develop in $FILM_APP/out): nothing leaves the machine but the live calls
// to the dev Mentor on this machine (capture/ai-relay.mjs, dev credits only, the v2 ledger).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { APP, basePaper, empty, t } from './common.mjs';

export const TITLE = 'S5 Price controls quiz';
/** What the teacher types in Take A. */
export const REQUEST_A = 'A price ceiling question with a table';
/** The past paper MC the teacher points at (Market and Price → Price Ceiling): HKDSE 2018 Paper 1 Q18. */
export const REF_MC = 'DSE2018/P1/Q18';
/** The long question the teacher points at (Market and Price → Government Intervention): HKDSE 2012 Paper 2 Q5(a), "an effective price ceiling". */
export const REF_LQ = 'DSE2012/P2/Q5';

/** The bar of the music the film is cut to: 129 BPM, 4 beats (music.mjs). */
export const BAR = 4 * (60 / 129);

/** The paper Take A starts from: one MC question about a price floor (invented; correct HKDSE Economics, key A). */
export function paperA() {
  return {
    ...basePaper(),
    title: t(TITLE, '中五價格管制小測'),
    questions: [
      {
        id: 'q1', type: 'mcq', marks: 1,
        blocks: [{ kind: 'paragraph', id: 'q1b', text: t('A price floor is set above the equilibrium price. Which of the following is a likely result?') }],
        options: ['A surplus', 'A shortage', 'No change in quantity traded', 'A fall in price'].map((x, i) => ({ id: `q1o${i}`, text: t(x) })),
        answerIndex: 0,
      },
    ],
    layout: [],
    flow: [{ type: 'question', id: 'q1' }],
  };
}

/**
 * Stand-in only (a dry run with no credits): the paper Take A would leave, so Take B and C can be rehearsed alone. A live run chains
 * through --paper=<A's paper-final.json> instead.
 */
export function paperAfterA() {
  const doc = paperA();
  doc.questions.push({
    id: 'q2', type: 'mcq', marks: 1,
    blocks: [{ kind: 'paragraph', id: 'q2b', text: t('The price of a flat is capped below the equilibrium price. Which of the following is a likely result?') }],
    options: ['A surplus of flats', 'A shortage of flats', 'A rise in rent', 'A fall in demand'].map((x, i) => ({ id: `q2o${i}`, text: t(x) })),
    answerIndex: 1,
  });
  doc.flow.push({ type: 'question', id: 'q2' });
  return doc;
}

/** Stand-in only: the paper Take B would leave (an LQ under the two MC). */
export function paperAfterB() {
  const doc = paperAfterA();
  const parts = ['a', 'b'].map((p) => ({ id: `q3${p}`, blocks: [{ kind: 'paragraph', id: `q3${p}b`, text: t(p === 'a' ? 'Explain why a shortage of flats arises.' : 'Explain ONE way to allocate the flats.') }], marks: 3 }));
  doc.questions.push({ id: 'q3', type: 'structured', blocks: [{ kind: 'paragraph', id: 'q3b', text: t('The government sets a rent ceiling below the equilibrium rent.') }], parts });
  doc.flow.push({ type: 'question', id: 'q3' });
  return doc;
}

// ---- stand-in answers (made up; a dry run only needs the page to move on) ------------------------------------------------------
const pt = (en, marks) => ({ text: { en, zh: '' }, marks, alternatives: [] });
const TOPIC_PICK = JSON.stringify({ picks: [{ topic: 'government-intervention', reason: 'Price controls.', reasonZh: '價格管制。' }] });
const SHORT_LQ = JSON.stringify({
  stem: { en: 'The government sets a rent ceiling below the equilibrium rent.', zh: '' },
  parts: [
    { text: { en: 'Explain ONE effect on the quantity of flats rented.', zh: '' }, marks: 3, scheme: { groups: [{ heading: { en: '', zh: '' }, each: 0, take: 0, max: 0, points: [pt('Rent below equilibrium', 1), pt('Fewer flats rented', 2)] }] }, subParts: [] },
    { text: { en: 'Explain ONE way to allocate the flats.', zh: '' }, marks: 3, scheme: { groups: [{ heading: { en: '', zh: '' }, each: 0, take: 0, max: 0, points: [pt('Queuing or a lottery', 1), pt('Not decided by price', 2)] }] }, subParts: [] },
  ],
});
const MODIFY = JSON.stringify({ fields: [{ id: 'stem1', en: 'Which of the following will most likely result from the price ceiling?', zh: '' }], answer: '', marks: [], summary: { en: 'Made it harder.', zh: '' } });

let mock;
async function mockReply(body) {
  mock ??= (await import(pathToFileURL(path.join(APP, 'scripts/ai-mock-server.mjs')).href)).reply;
  const req = body.request ?? body;
  const system = (req.systemInstruction?.parts ?? []).map((p) => p.text ?? '').join('');
  const user = (req.contents ?? []).at(-1)?.parts?.map((p) => p.text ?? '').join('') ?? '';
  return mock({ messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }).choices[0].message.content;
}

/** The stand-in AI: the app's own mock server for the Studio's calls, made-up answers for the long question and the change. */
export function standInAnswer() {
  return async (body, n, raw) => {
    const text = raw.includes('long-question-topic-pick') ? TOPIC_PICK : raw.includes('long-question-draft') ? SHORT_LQ : raw.includes('Task: question-modify.') ? MODIFY : await mockReply(JSON.parse(raw));
    return { text, charged: 11 };
  };
}

// ---- page helpers ----------------------------------------------------------------------------------------------------------------
/** The app's hint toast "Click any text to type" (bottom centre) is closed before the take starts, outside every camera window. */
export async function dismissHint(page) {
  const hint = page.getByText('Click any text to type').first();
  if (await hint.count()) await hint.locator('xpath=ancestor::*[.//button][1]').locator('button').first().click({ timeout: 2000 }).catch(() => {});
  const closes = await page.locator('[data-notice] button[aria-label="Dismiss notification"]').all();
  for (const c of closes) await c.click({ timeout: 1500 }).catch(() => {});
  await page.waitForTimeout(300);
}

/** Opens the ✦ Write tab (off camera) and waits for its composer. */
export async function openWriteTab(page) {
  await page.locator('[data-sidebar-tab="write"]').first().click();
  await page.locator('aside [data-write-panel] [data-chat-input]').first().waitFor({ state: 'visible' });
  await page.waitForTimeout(500);
}

/** Tags the nearest scrolling ancestor of `locator` `data-film-scroller` (an attribute only: no pixel changes) and returns its selector. */
export async function tagScroller(locator, attr = 'data-film-scroller') {
  await locator.first().evaluate((el, a) => {
    let n = el.parentElement;
    while (n && !(n.scrollHeight > n.clientHeight + 20 && /(auto|scroll)/.test(getComputedStyle(n).overflowY))) n = n.parentElement;
    if (!n) throw new Error('no scroll box above the card');
    document.querySelectorAll(`[${a}]`).forEach((e) => e.removeAttribute(a));
    n.setAttribute(a, '');
  }, attr);
  return `[${attr}]`;
}

/**
 * Scrolls the scroll box above `locator` (smoothly, on the recording's frames) until the element is inside it with `margin` px to spare:
 * a pointer that glides to an element below the fold clicks whatever is there instead. `align: 'top'` puts the element's top `margin` px
 * under the box's top instead (when it is not already there). Lazy lists grow as their sheets are drawn, so each pass is measured again
 * (up to 3 passes, each a shorter scroll): the eye sees one flick and a settle. Returns the box's selector.
 */
export async function reveal(r, locator, { dur = 0.7, margin = 70, align = 'visible' } = {}) {
  const sel = await tagScroller(locator);
  for (let pass = 0; pass < 3; pass++) {
    const y = await locator.first().evaluate((el, [s, m, a]) => {
      const box = document.querySelector(s);
      const b = box.getBoundingClientRect();
      const e = el.getBoundingClientRect();
      if (a === 'top') return Math.abs(e.top - b.top - m) > 8 ? box.scrollTop + e.top - b.top - m : null;
      if (e.top < b.top + m) return box.scrollTop + e.top - b.top - m;
      if (e.bottom > b.bottom - m) return box.scrollTop + e.bottom - b.bottom + m;
      return null;
    }, [sel, margin, align]);
    if (y === null) break;
    const y0 = await r.page.evaluate((s) => document.querySelector(s).scrollTop, sel);
    if (Math.abs(Math.max(0, y) - y0) < 2) break;
    await r.scrollTo(sel, Math.max(0, y), { dur: pass === 0 ? dur : Math.max(0.25, dur / 2) });
    await r.hold(0.12);
  }
  return sel;
}

/**
 * Click at film time `t` on an element that may move while the pointer is on its way (a menu row that grows when it is hovered, a list that
 * draws its sheets): glide there, let the layout settle under the pointer, aim again from where the element now is, then press.
 * Without it the press lands on the position the element had when the glide began.
 */
export async function clickAtSure(r, t, locator, { dur = 0.5, label } = {}) {
  await r.until(Math.max(r.frames / 60, t - dur - 0.2));
  await r.moveTo(locator.first(), { dur });
  await r.hold(0.1);
  return r.click(locator.first(), { label, dur: 0.15, dwell: 0.04 });
}

/** The new question's id after Accept (the one that is neither q1 nor a draft). */
export const newQuestionId = (page, known = ['q1']) => page.evaluate((k) => [...document.querySelectorAll('#print-root [data-question-id]')].map((e) => e.getAttribute('data-question-id')).find((x) => !k.includes(x) && !x.startsWith('ai-draft')), known);

export { empty, t };
export const fileExists = (p) => fs.existsSync(p);
