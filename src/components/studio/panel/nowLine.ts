import type { Messages } from '@/i18n/catalogue';
import type { WRITE_PANEL_MESSAGES } from './panel.messages';

/**
 * The ✦ Write chat's "Now" line (k-0876 step 1, DESIGN.md § 2): what the chat is doing, in plain
 * words, always on screen under its header. Worked out from what is open and running, never
 * stored. One line wins, in this order: a message being read (k-0876 step 3), a plan waiting for
 * Go when nothing runs, a rewrite of several questions, a question being drafted or changed, new
 * questions being written, drafts on the page waiting, a chat with work in it, nothing yet. With
 * one MC question in view (k-0964 A), the last two say messages change it unless they say "new".
 */

export type NowTone = 'idle' | 'run' | 'wait' | 'done';

export interface NowInput {
  /** Several questions in the chat (Rewrite): its phase, how many, and how many cards still wait. */
  rewrite?: { phase: 'ask' | 'running' | 'review' | 'error'; count: number; waiting: number };
  /** One question in the chat: where it is ("Question 3"), Draft or Modify, a reply writing, a proposal waiting. */
  question?: { where: string; mode: 'draft' | 'modify' | 'answer'; working: boolean; waiting: boolean };
  /** The paper chat is writing new questions (`long`: an LQ). */
  writing?: { long: boolean; drq?: 'plan' | 'write' | 'change' };
  /** A DRQ plan waiting for Write (k-1029). */
  drqPlan?: boolean;
  /** A changed DRQ waiting to go into its question (k-1058): "2", the question's number. */
  drqPutIn?: string;
  /** Drafts on the page not yet accepted or rejected. */
  drafts: number;
  /** The chat has anything in it. */
  used: boolean;
  /** A message being read, or a plan card / question back waiting for Go (k-0876 step 3; `sentence` absent = a question back). */
  plan?: { reading: boolean; sentence?: string };
  /** The one MC question or draft messages change now ("Q16 (draft)", k-0964 A), when there is one. */
  on?: string;
}

export interface Now {
  tone: NowTone;
  text: string;
  /** What Stop stops, while something runs. */
  stop?: 'rewrite' | 'question' | 'paper' | 'read';
}

export function nowOf(input: NowInput, m: Messages<typeof WRITE_PANEL_MESSAGES>): Now {
  const { rewrite, question, writing, plan } = input;
  if (plan?.reading) return { tone: 'run', text: m.nowReading, stop: 'read' };
  // A plan waiting for Go comes after anything running, before what merely waits.
  const running = rewrite?.phase === 'running' || question?.working || writing;
  if (plan && !running) return { tone: 'wait', text: plan.sentence ? m.nowPlan(plan.sentence) : m.nowAsk };
  if (rewrite) {
    if (rewrite.phase === 'running') return { tone: 'run', text: m.whereRewriting(rewrite.count), stop: 'rewrite' };
    if (rewrite.phase === 'review') return rewrite.waiting > 0 ? { tone: 'wait', text: m.nowRewriteReview(rewrite.waiting) } : { tone: 'done', text: m.nowDone };
    return { tone: 'wait', text: m.whereRewriting(rewrite.count) };
  }
  if (question) {
    const doing = (question.mode === 'draft' ? m.whereDrafting : question.mode === 'answer' ? m.whereAnswering : m.whereModifying)(question.where);
    if (question.working) return { tone: 'run', text: doing, stop: 'question' };
    if (question.waiting) return { tone: 'wait', text: m.nowProposal(question.where) };
    return { tone: 'idle', text: doing };
  }
  if (writing) return { tone: 'run', text: writing.drq === 'plan' ? m.nowPlanningDrq : writing.drq === 'change' ? m.nowChangingDrq : writing.drq ? m.nowWritingDrq : writing.long ? m.nowWritingLong : m.nowWriting, stop: 'paper' };
  if (input.drqPlan) return { tone: 'wait', text: m.nowDrqPlan };
  if (input.drqPutIn) return { tone: 'wait', text: m.nowDrqPutIn(input.drqPutIn) };
  // One question in view (k-0964 A): say that a message changes it unless it says "new".
  if (input.drafts > 0) return { tone: 'wait', text: input.on && input.drafts === 1 ? m.nowOn(input.on) : m.nowDrafts(input.drafts) };
  if (input.on) return { tone: 'idle', text: m.nowOn(input.on) };
  return input.used ? { tone: 'done', text: m.nowDone } : { tone: 'idle', text: m.nowIdle };
}
