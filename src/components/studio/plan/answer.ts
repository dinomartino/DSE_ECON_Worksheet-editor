import { textTokens, type CreditJob } from '@/ai/credits';
import { chatQuestionNow } from '@/components/questionChat/chatStore';
import { plain } from '@/model/text';
import type { BiText } from '@/model/types';
import type { Side } from '@/model/textSlots';
import { buildUnderstandRequest, type DraftBrief } from '@/questionStudio/understand';
import { presetFor } from '@/ai/providers';
import type { Chat } from '../chat/chatTypes';
import { briefsOf } from '../chat/intent';
import type { Target } from './types';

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

/**
 * The questions an answer is about, as the read's "drafts", and the one it is about first. A
 * draft of the chat is told as it is (`intent.ts:briefsOf`), under its page number. A long
 * question draft is left out (the read knows MC drafts only). Null when none is left.
 */
export function answerAbout(targets: readonly Target[], chat: Pick<Chat, 'drafts'>): { about: DraftBrief[]; target: number } | null {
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
    }
  });
  return about.length ? { about, target: about[0].no } : null;
}

/** About what the answer read's reply is: two to four sentences, and the model's thinking. */
const ANSWER_OUT_TOKENS = 550;

/** What the answer costs: the request as it would be sent (`studio.pick`), and a short reply. */
export function answerJob(targets: readonly Target[], chat: Pick<Chat, 'drafts'>, text = ''): CreditJob | null {
  const read = answerAbout(targets, chat);
  const preset = presetFor('mentor');
  if (!read || !preset) return null;
  const req = buildUnderstandRequest({ text: text || '?', examples: [], drafts: read.about, recent: [], target: read.target, picks: false }, preset, new AbortController().signal);
  const input = textTokens(req.system) + textTokens(req.turns.map((t) => t.content).join('\n'));
  return { inputTokens: input, outputTokens: ANSWER_OUT_TOKENS, feature: 'studio.pick' };
}
