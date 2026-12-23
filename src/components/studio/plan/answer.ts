import { textTokens, type CreditJob } from '@/ai/credits';
import { chatQuestionNow } from '@/components/questionChat/chatStore';
import { plain } from '@/model/text';
import type { BiText } from '@/model/types';
import type { Side } from '@/model/textSlots';
import { buildUnderstandRequest, type DraftBrief, type TurnRead } from '@/questionStudio/understand';
import { presetFor } from '@/ai/providers';
import type { LqDraft } from '@/lqDraft';
import { drqQuestion, drqText } from '@/drqDraft';
import { drqShown, drqsOf, type Chat, type DrqChatDraft, type LongChatDraft } from '../chat/chatTypes';
import { briefsOf } from '../chat/intent';
import type { Plan, Target } from './types';

/**
 * An answer about questions, nothing changed (k-0876 step 4, DESIGN.md § 3 "Answer"): what the
 * answer read is given. It is the read a draft's question already gets ("why is B wrong?",
 * `understand.ts` with `picks: false`: no key point, no syllabus, billed as `studio.pick`), so
 * the paper's own questions go to it in the same shape: by the number on the page, state
 * `added`, the one asked about with its key and explanation.
 */

/** Its page number as the read's number (a number that isn't one, such as "A1": its place). */
const noOf = (t: Target, at: number): number => (/^\d+$/.test(t.number.trim()) ? Number(t.number) : at + 1);

/** A paper question as the answer read sees it; null when it is no longer on the paper. */
export function paperBrief(questionId: string, no: number, full: boolean): DraftBrief | null {
  const q = chatQuestionNow(questionId);
  if (!q) return null;
  const rq = q.rewrite;
  if (!rq) return { no, stem: '', statements: [], options: [], answer: '', table: false, diagram: q.figures > 0, state: 'added' };
  const side: Side = rq.sides[0] ?? q.paperSides[0] ?? 'en';
  const say = (t: BiText) => plain(t[side]).trim() || plain(t.en).trim() || plain(t.zh).trim();
  const stem = rq.fields
    .filter((f) => f.kind === 'stem' || f.kind === 'part')
    .map((f) => (f.kind === 'part' ? `${f.label} ${say(f.text)}` : say(f.text)))
    .filter(Boolean)
    .join('\n');
  // The teacher's own words about the key: Modify's key fields (the explanation, a model answer,
  // marking points) and the read-only key lines.
  const key = [
    ...rq.fields.filter((f) => f.kind === 'key').map((f) => `${f.label}: ${say(f.text)}`),
    ...rq.key.map((k) => `${k.where}: ${(side === 'zh' ? k.zh || k.en : k.en || k.zh).trim()}`),
  ].filter((line) => !line.endsWith(':'));
  return {
    no,
    stem,
    statements: rq.fields.filter((f) => f.kind === 'statement').map((f) => say(f.text)),
    options: rq.fields.filter((f) => f.kind === 'option').map((f) => say(f.text)),
    answer: rq.answer ?? '',
    table: Object.values(rq.table).some((rows) => (rows?.length ?? 0) > 0),
    diagram: q.figures > 0,
    state: 'added',
    ...(full && key.length ? { explanation: key.join('\n') } : {}),
  };
}

const LETTERS = 'abcdefghij';
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi'];
const marksWords = (n: number) => `(${n} ${n === 1 ? 'mark' : 'marks'})`;

/** A leaf's scheme in HKEAA notation, one line a point, its group's rules spelled out. */
function schemeLines(scheme: LqDraft['parts'][number]['scheme'], say: (t: { en: string; zh: string }) => string): string[] {
  return scheme.groups.flatMap((g) => {
    const rules = [...(g.take ? [`any ${g.take}`] : []), ...(g.each ? [`${g.each}@`] : []), ...(g.max ? [`max: ${g.max}`] : [])];
    const heading = say(g.heading);
    const head = heading || rules.length ? [`  ${[heading, rules.length ? `[${rules.join('; ')}]` : ''].filter(Boolean).join(' ')}`] : [];
    const points = g.points.map((p) => `  - ${[say(p.text), ...p.alternatives.map(say)].filter(Boolean).join(' / ')}${g.each ? '' : ` (${p.marks})`}`);
    return [...head, ...points];
  });
}

/**
 * An LQ draft of the chat as the answer read sees it (k-0906): its case, then each part and
 * sub-part with its marks, in the stem; its marking scheme, leaf by leaf, as the explanation of
 * the one asked about. In the draft's first language (the other side when that one is empty).
 */
export function longBrief(draft: LongChatDraft, no: number, full: boolean): DraftBrief {
  const side: Side = draft.sides[0] ?? 'en';
  const say = (t: { en: string; zh: string }) => (t[side] || t.en || t.zh).trim();
  const parts = draft.draft.parts;
  // One part is the task under the stem (no letter), as the paper prints it.
  const letter = (i: number) => (parts.length > 1 ? `(${LETTERS[i] ?? i + 1})` : '');
  const stem: string[] = [say(draft.draft.stem)];
  const scheme: string[] = ['Marking scheme:'];
  parts.forEach((p, i) => {
    if (p.subParts.length) {
      stem.push(`${letter(i)} ${say(p.text)}`.trim());
      p.subParts.forEach((sub, j) => {
        const roman = `(${ROMAN[j] ?? j + 1})`;
        stem.push(`  ${roman} ${say(sub.text)} ${marksWords(sub.marks)}`);
        scheme.push(`${letter(i)}${roman} ${marksWords(sub.marks)}`, ...schemeLines(sub.scheme, say));
      });
      return;
    }
    stem.push(`${letter(i)} ${say(p.text)} ${marksWords(p.marks)}`.trim());
    scheme.push([letter(i), marksWords(p.marks)].filter(Boolean).join(' '), ...schemeLines(p.scheme, say));
  });
  return {
    no,
    stem: stem.filter(Boolean).join('\n'),
    statements: [],
    options: [],
    answer: '',
    table: /^\s*\|/m.test(say(draft.draft.stem)),
    diagram: false,
    state: draft.state,
    long: true,
    ...(full ? { explanation: scheme.join('\n') } : {}),
  };
}

/** A DRQ of the chat as the answer read sees it (k-1029): its Sources, parts and schemes as the page has them, in its first language. */
function drqBrief(d: DrqChatDraft, no: number): DraftBrief | undefined {
  const shown = drqShown(d);
  if (!shown) return undefined;
  return { no, stem: drqText(drqQuestion(shown.draft, { answerSpace: false }), d.sides[0] ?? 'en'), statements: [], options: [], answer: '', table: true, diagram: false, state: d.state, long: true };
}

/**
 * The questions an answer is about, as the read's "drafts", and the one it is about first. A
 * draft of the chat is told as it is (`intent.ts:briefsOf`), under its page number; an LQ draft
 * with its parts, marks and scheme (`longBrief`, k-0906). Null when none is left.
 */
export function answerAbout(targets: readonly Target[], chat: Pick<Chat, 'drafts' | 'longDrafts'> & Partial<Pick<Chat, 'turns'>>): { about: DraftBrief[]; target: number } | null {
  const about: DraftBrief[] = [];
  targets.forEach((t, i) => {
    const no = noOf(t, i);
    const full = about.length === 0;
    if (t.kind === 'question') {
      const brief = paperBrief(t.questionId, no, full);
      if (brief) about.push(brief);
    } else if (t.kind === 'draft') {
      const draft = chat.drafts.find((d) => d.id === t.draftId);
      const brief = draft ? briefsOf({ drafts: [draft] }, full ? draft.no : undefined)[0] : undefined;
      if (brief) about.push({ ...brief, no });
    } else {
      const draft = chat.longDrafts?.find((d) => d.id === t.draftId);
      const drq = draft ? undefined : drqsOf({ turns: chat.turns ?? [] }).find((d) => d.id === t.draftId);
      const brief = draft ? longBrief(draft, no, full) : drq && drqBrief(drq, no);
      if (brief) about.push(brief);
    }
  });
  return about.length ? { about, target: about[0].no } : null;
}

/** About what the answer read's reply is: two to four sentences, and the model's thinking; about an LQ, a paragraph a part (k-0906). */
const ANSWER_OUT_TOKENS = 550;
const LONG_ANSWER_OUT_TOKENS = 1400;

/** What the answer costs: the request as it would be sent (`studio.pick`), and a short reply. */
export function answerJob(targets: readonly Target[], chat: Pick<Chat, 'drafts' | 'longDrafts'> & Partial<Pick<Chat, 'turns'>>, text = ''): CreditJob | null {
  const read = answerAbout(targets, chat);
  const preset = presetFor('mentor');
  if (!read || !preset) return null;
  const req = buildUnderstandRequest({ text: text || '?', examples: [], drafts: read.about, recent: [], target: read.target, picks: false }, preset, new AbortController().signal);
  const input = textTokens(req.system) + textTokens(req.turns.map((t) => t.content).join('\n'));
  return { inputTokens: input, outputTokens: read.about.some((b) => b.long) ? LONG_ANSWER_OUT_TOKENS : ANSWER_OUT_TOKENS, feature: 'studio.pick' };
}

/**
 * An answer read that says the words want a change, not an answer (k-0964): the 18 Dec export's
 * "Help me to modify the option D text too…" was planned as an answer, the read said `edit`
 * (options, explanation) and the chat showed "No answer came back". The plan the read names
 * instead, on the question it names (else the first asked about): a change with its parts, or
 * one more like it. Undefined for an answer (or no read): the reply stands.
 */
export function planOfAnswerRead(targets: readonly Target[], about: readonly DraftBrief[], turn: TurnRead | undefined): Plan | undefined {
  if (!turn || (turn.intent !== 'edit' && turn.intent !== 'another')) return undefined;
  const brief = about.find((b) => turn.drafts.includes(b.no)) ?? about[0];
  const target = (brief ? targets.find((t, i) => noOf(t, i) === brief.no) : undefined) ?? targets[0];
  if (!target) return undefined;
  if (turn.intent === 'another') return { kind: 'new', qtype: brief?.long ? 'lq' : 'mc', count: 1, like: target };
  return { kind: 'change', target, how: turn.how, parts: [...turn.parts] };
}
