import { addJobs, questionDraftJob, rewriteJob, studioJob, type CreditJob } from '@/ai/credits';
import { chatQuestionNow } from '@/components/questionChat/chatStore';
import { lqChangeJob, lqDraftJob } from '@/lqDraft/estimate';
import type { LanguageMode } from '@/model/types';
import { questionText } from '@/rewrite/prompt';
import { notesOn } from '@/settings/grounding';
import { quickVerbJob } from '../panel/quickVerbs';
import { MAX_PLANNED_LQS } from '../chat/chatStore';
import { drqsOf, type Chat } from '../chat/chatTypes';
import { drqEditJob, drqPlanJob } from '@/drqDraft';
import { activePaperChat, drqOfQuestion } from '../panel/paperChat';
import { answerJob } from './answer';
import type { Plan, Target } from './types';

/**
 * What a plan would spend (k-0876 step 3, DESIGN.md § 3: every path shows the cost before credits
 * are spent): the same estimates the engines' own buttons show, so "Go · about 10" on a card and
 * "Harder ~10" on a suggestion agree. An answer is priced as the answer read it sends
 * (`answer.ts`); null when nothing is known to price. `chat`: whose drafts an answer is about (the
 * full-screen studio's, k-0905); absent = the ✦ Write tab's open chat.
 */
export function planJob(plan: Plan, opts: { language: LanguageMode; text?: string; chat?: Pick<Chat, 'drafts'> }): CreditJob | null {
  const sides = opts.language === 'bilingual' ? 2 : 1;
  const one = (t: Target): CreditJob | null => {
    if (t.kind === 'draft') return studioJob({ questions: 1, sides });
    // An LQ draft's change (k-0906): one write with the draft in; no pick, no real LQ.
    if (t.kind === 'longDraft') return drqsOf(activePaperChat()).some((d) => d.id === t.draftId) ? drqEditJob(sides, 0, notesOn()) : lqChangeJob(sides);
    if (drqOfQuestion(t.questionId)) return drqEditJob(sides, 0, notesOn());
    const q = chatQuestionNow(t.questionId);
    if (!q) return null;
    return q.rewrite ? rewriteJob([{ mc: q.mc, text: questionText(q.rewrite) }]) : questionDraftJob(q.mc, q.paperSides.length, '');
  };
  const many = (targets: readonly Target[]): CreditJob | null => {
    const jobs = targets.map(one).filter((j): j is CreditJob => j !== null);
    return jobs.length ? addJobs(...jobs) : null;
  };
  const ids = (targets: readonly Target[]) => targets.filter((t) => t.kind === 'question').map((t) => (t as Extract<Target, { kind: 'question' }>).questionId);
  switch (plan.kind) {
    case 'new': {
      // A DRQ's Go makes only its plan (k-1029); the plan card says what the writing costs.
      if (plan.drq) return drqPlanJob(sides, 2, 0, notesOn());
      if (plan.qtype === 'mc') return studioJob({ questions: Math.max(1, plan.count), sides });
      // LQs are written one after another, at most `MAX_PLANNED_LQS`.
      const lqs = Math.min(MAX_PLANNED_LQS, Math.max(1, plan.count));
      return addJobs(...Array.from({ length: lqs }, () => lqDraftJob(sides)));
    }
    case 'change':
      return one(plan.target);
    case 'rewrite':
      return many(plan.targets);
    case 'explanation':
    case 'wording': {
      const paper = ids(plan.targets);
      if (paper.length) return quickVerbJob(plan.kind === 'explanation' ? 'write.explanation' : 'check.wording', paper);
      // Drafts: a new version each.
      return many(plan.targets);
    }
    case 'answer':
      return answerJob(plan.targets, opts.chat ?? activePaperChat(), opts.text);
  }
}
