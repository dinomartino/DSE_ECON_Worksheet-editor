/**
 * ✦ Rewrite question (k-0687): a question written again, about something else or in other
 * words, offered beside the original. The editor's verb is `assist/verbs/rewrite.ts`; the
 * dialog is `components/rewrite`. Accepting writes through `polish/apply.ts`.
 */
export { applyPolishEdits as applyRewrite } from '@/polish/apply';
export { rewriteQuestions, type CollectOptions } from './collect';
export { applyMarks, markChanges, marksOf, type MarkChange, type MarkOwner, type MarkSlot } from './marks';
export { REWRITE_MARKER, REWRITE_PROMPT_VERSION, SYSTEM_REWRITE_LONG, SYSTEM_REWRITE_MC, buildRequest, glossaryLines, parseRewriteReply, questionText } from './prompt';
export { proposalOf, rewordChecks, rewriteOne, runRewrite, termsOf, type RewriteRun } from './run';
export type * from './types';
