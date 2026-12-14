import type { Messages } from '@/i18n/catalogue';
import type { WRITE_PANEL_MESSAGES } from './panel.messages';

/**
 * The ✦ Write chat's "Now" line (k-0876 step 1, DESIGN.md § 2): what the chat is doing, in plain
 * words, always on screen under its header. Worked out from what is open and running, never
 * stored. One line wins, in this order: a rewrite of several questions, a question being drafted
 * or changed, new questions being written, drafts on the page waiting, a chat with work in it,
 * nothing yet.
 */

export type NowTone = 'idle' | 'run' | 'wait' | 'done';

export interface NowInput {
  /** Several questions in the chat (Rewrite): its phase, how many, and how many cards still wait. */
  rewrite?: { phase: 'ask' | 'running' | 'review' | 'error'; count: number; waiting: number };
  /** One question in the chat: where it is ("Question 3"), Draft or Modify, a reply writing, a proposal waiting. */
  question?: { where: string; mode: 'draft' | 'modify'; working: boolean; waiting: boolean };
  /** The paper chat is writing new questions (`long`: an LQ). */
  writing?: { long: boolean };
  /** Drafts on the page not yet accepted or rejected. */
  drafts: number;
  /** The chat has anything in it. */
  used: boolean;
}

export interface Now {
  tone: NowTone;
  text: string;
  /** What Stop stops, while something runs. */
  stop?: 'rewrite' | 'question' | 'paper';
}

export function nowOf(input: NowInput, m: Messages<typeof WRITE_PANEL_MESSAGES>): Now {
  const { rewrite, question, writing } = input;
  if (rewrite) {
    if (rewrite.phase === 'running') return { tone: 'run', text: m.whereRewriting(rewrite.count), stop: 'rewrite' };
    if (rewrite.phase === 'review') return rewrite.waiting > 0 ? { tone: 'wait', text: m.nowRewriteReview(rewrite.waiting) } : { tone: 'done', text: m.nowDone };
    return { tone: 'wait', text: m.whereRewriting(rewrite.count) };
  }
  if (question) {
    const doing = (question.mode === 'draft' ? m.whereDrafting : m.whereModifying)(question.where);
    if (question.working) return { tone: 'run', text: doing, stop: 'question' };
    if (question.waiting) return { tone: 'wait', text: m.nowProposal(question.where) };
    return { tone: 'idle', text: doing };
  }
  if (writing) return { tone: 'run', text: writing.long ? m.nowWritingLong : m.nowWriting, stop: 'paper' };
  if (input.drafts > 0) return { tone: 'wait', text: m.nowDrafts(input.drafts) };
  return input.used ? { tone: 'done', text: m.nowDone } : { tone: 'idle', text: m.nowIdle };
}
