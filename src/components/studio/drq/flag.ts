import { MAIN_BUILD, RELEASE_BUILD } from '@/platform/buildChannel';

/**
 * Whole data-response questions in the ✦ Write chat (k-1029, plan k-0830 § 2 Phase 2c): a DRQ
 * plan, its editable plan card and the DRQ card. Develop builds only: the writer has not been
 * tried live yet. Off, the chat reads "DRQ" as it always did (a long question), and a chat
 * saved by a develop build shows its words without the cards; its DRQ is kept as saved.
 */
export const DRQ_CHAT: boolean = !RELEASE_BUILD && !MAIN_BUILD;
