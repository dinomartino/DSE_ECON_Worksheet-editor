import { DRQ_CHAT } from '../drq/flag';
import type { Plan } from './types';

/** What a New plan writes: the plan card's switch. A DRQ is an LQ plan marked `drq` (k-1029). */
export type NewKind = 'mc' | 'lq' | 'drq';
export const NEW_KINDS: readonly NewKind[] = DRQ_CHAT ? ['mc', 'lq', 'drq'] : ['mc', 'lq'];
export const newKind = (plan: Extract<Plan, { kind: 'new' }>): NewKind => (plan.drq ? 'drq' : plan.qtype);
