// k-0860 v3 (chat v2, k-0876): what v3's take jobs share. The paper, the request and the references are v2's; v3 adds the made-up stand-in
// answers for the one ✦ chat (the intent read, the Studio's pick/write/solve, the change) so a dry run has the right shape for each engine.
// Stand-in only (a dry run, 0 credits); the film's footage is the live run. Never edited into the app: these are the AI's answers.
import { standInAnswer as v2StandIn } from './v2-common.mjs';

export * from './v2-common.mjs';

/** The made-up question the stand-in "Studio" writes: a price ceiling read from a table (the request asks for "a table"). */
export const DRAFT = {
  stem: {
    en: 'The table shows the demand and supply schedules for flats in a district. The government sets a maximum monthly rent of $15 000.\nMonthly rent ($000) | Quantity demanded (flats) | Quantity supplied (flats)\n10 | 120 | 40\n15 | 100 | 60\n20 | 80 | 80\n25 | 60 | 100\nWhat happens in the market for flats?',
    zh: '',
  },
  options: [
    { en: 'A surplus of 40 flats.', zh: '' },
    { en: 'A shortage of 40 flats.', zh: '' },
    { en: 'A shortage of 20 flats.', zh: '' },
    { en: 'The market stays at equilibrium.', zh: '' },
  ],
  answer: 1,
  explanation: { en: 'At $15 000 the quantity demanded is 100 and the quantity supplied is 60: a shortage of 40 flats.', zh: '' },
};

const completion = (text) => ({ text, charged: 11 });
const userPayload = (raw) => {
  try {
    const outer = JSON.parse(raw);
    const body = outer.request ?? outer;
    const user = (body.contents ?? []).at(-1)?.parts?.map((p) => p.text ?? '').join('') ?? '';
    return JSON.parse(user.slice(user.indexOf('{')));
  } catch {
    return {};
  }
};

/** The intent-only read (readMain.ts, one small JSON object): "a price ceiling question with a table" is one new MC, written like the reference. */
export function intentRead(raw) {
  const p = userPayload(raw);
  const text = String(p.request ?? '');
  const r = (kind, extra = {}) => JSON.stringify({ kind, targets: [], like: 0, count: 0, qkind: 'auto', how: 'change', parts: [], others: [], ...extra });
  if (/harder/i.test(text)) return r('change', { targets: [2], how: 'harder' });
  return r('new', { count: 1, qkind: 'mc', others: [{ kind: 'change', targets: [1], like: 0 }] });
}

/** Every field of the question the change call was given: objects with an id and an `en` text, whatever the nesting. */
function fieldsOf(node, out = []) {
  if (Array.isArray(node)) node.forEach((x) => fieldsOf(x, out));
  else if (node && typeof node === 'object') {
    if (typeof node.id === 'string' && typeof node.en === 'string') out.push(node);
    Object.values(node).forEach((x) => fieldsOf(x, out));
  }
  return out;
}

/**
 * "make Q2 harder" (Task: question-modify): the stem asks for more than a read-off (the shortage as a share of the demand), the key
 * and the explanation follow. Ids are the ones the call was given, so the app applies it as it would a real answer.
 */
export function modifyHarder(raw) {
  const fields = fieldsOf(userPayload(raw));
  const stem = fields.find((f) => f.role === 'stem') ?? fields[0];
  const explanation = fields.find((f) => f.role === 'explanation');
  const out = [];
  if (stem) out.push({ id: stem.id, en: stem.en.replace('What happens in the market for flats?', 'By how much does the quantity demanded exceed the quantity supplied, as a percentage of the quantity supplied?'), zh: '' });
  const opts = fields.filter((f) => f.role === 'option');
  const harder = ['A shortage of 40 flats, or 67% of the quantity supplied.', 'A shortage of 40 flats, or 40% of the quantity supplied.', 'A shortage of 20 flats, or 33% of the quantity supplied.', 'A surplus of 40 flats, or 40% of the quantity supplied.'];
  opts.slice(0, 4).forEach((o, i) => out.push({ id: o.id, en: harder[i], zh: '' }));
  if (explanation) out.push({ id: explanation.id, en: 'At $15 000 the shortage is 100 − 60 = 40 flats, and 40 ÷ 60 is about 67% of the quantity supplied.', zh: '' });
  return JSON.stringify({ fields: out, answer: 'A', tables: [], diagrams: [], marks: [], summary: { en: 'Made it harder: students now work out the shortage as a percentage of the quantity supplied.', zh: '' } });
}

/** The v3 stand-in: the app's own mock server (v2) with the chat's reads, a table question, its solve and the change. */
export function standInAnswerV3() {
  const rest = v2StandIn();
  return async (body, n, raw) => {
    if (raw.includes('Task: chat-intent-read.')) return completion(intentRead(raw));
    if (raw.includes('Task: question-modify.')) return completion(modifyHarder(raw));
    if (raw.includes('Task: question-studio-write.')) {
      return completion(JSON.stringify({ questions: [{ ...DRAFT, statements: [], angle: 'a price ceiling read from a table' }] }));
    }
    if (raw.includes('Task: question-studio-solve.')) {
      const p = userPayload(raw);
      return completion(JSON.stringify({ answers: (p.questions ?? []).map((q) => ({ id: q.id, working: 'Read off the table at $15 000.', answer: DRAFT.answer, ambiguous: false, tests: '', onTopic: true })) }));
    }
    return rest(body, n, raw);
  };
}

/** Mentor's /ai/decide (Jev) answers 404 in a dry run, as k-0876's dry run did: the read falls through to the main model's read. */
export const mentorDry = async (p) => (p === '/ai/decide' ? { status: 404, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '{"error":"not_found"}' } : null);
