import ferry from './fixtures/drq-ferry.json';
import type { DrqDraft, DrqPlan } from '@/drqDraft';

/**
 * A made-up DRQ on a ferry fare in an invented harbour (k-1029), as the writer's two calls reply
 * it: 4 Sources, 28 marks, EN and 中. Nothing from a real paper. Fresh copies, so a test may
 * change one. `scripts/drq-chat-verify.mjs` replies with the same file.
 */
export const ferryPlan = (): DrqPlan => structuredClone(ferry.plan) as DrqPlan;
export const ferryDraft = (): DrqDraft => structuredClone(ferry.draft) as unknown as DrqDraft;
