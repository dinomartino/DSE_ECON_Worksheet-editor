/**
 * ✦ Draft this question / ✦ Modify this question (u-x2xl): a chat about the selected question
 * whose every reply is a proposal for that same question, written in place on Accept. The
 * verbs are `assist/verbs/questionChat.ts`; the ✦ Write tab's pane is `components/questionChat`.
 */
export { applyDraft, applyModify, type ApplyResult } from './apply';
export { baselineOf, figuresOf, readChatQuestion, readQuickQuestion } from './context';
export { DRAFT_MARKER, MODIFY_MARKER, QUESTION_CHAT_PROMPT_VERSION, buildDraftRequest, buildModifyRequest, briefPayload, type DraftSetting } from './prompt';
export { draftOnce, modifyOnce, quickOnce } from './run';
export { chatGrounding, tagKeyPoints } from './grounding';
export type * from './types';
export { referenceOfExample, referenceOfSource, sourceText } from './references';
