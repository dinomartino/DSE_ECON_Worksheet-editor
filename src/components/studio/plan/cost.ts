import { addJobs, questionDraftJob, rewriteJob, studioJob, type CreditJob } from '@/ai/credits';
import { chatQuestionNow } from '@/components/questionChat/chatStore';
import { lqDraftJob } from '@/lqDraft/estimate';
import type { LanguageMode } from '@/model/types';
import { questionText } from '@/rewrite/prompt';
import { quickVerbJob } from '../panel/quickVerbs';
import type { Plan, Target } from './types';

/**
 * What a plan would spend (k-0876 step 3, DESIGN.md § 3: every path shows the cost before credits
 * are spent): the same estimates the engines' own buttons show, so "Go · about 10" on a card and
 * "Harder ~10" on a suggestion agree. Null when nothing is known to price (an answer: step 4).
 */
export function planJob(plan: Plan, opts: { language: LanguageMode }): CreditJob | null {
  const sides = opts.language === 'bilingual' ? 2 : 1;
  const one = (t: Target): CreditJob | null => {
    if (t.kind === 'draft') return studioJob({ questions: 1, sides });
    if (t.kind === 'longDraft') return lqDraftJob(sides);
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
    case 'new':
      return plan.qtype === 'lq' ? addJobs(...Array.from({ length: Math.max(1, plan.count) }, () => lqDraftJob(sides))) : studioJob({ questions: Math.max(1, plan.count), sides });
    case 'change':
      return one(plan.target);
    case 'rewrite':
      return many(plan.targets);
    case 'explanation':
      return plan.target.kind === 'question' ? quickVerbJob('write.explanation', [plan.target.questionId]) : one(plan.target);
    case 'wording':
      return ids(plan.targets).length ? quickVerbJob('check.wording', ids(plan.targets)) : null;
    case 'answer':
      return null;
  }
}
