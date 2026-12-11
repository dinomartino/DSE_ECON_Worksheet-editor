import { MAIN_BUILD, RELEASE_BUILD } from '@/platform/buildChannel';

/**
 * The one switch for "Let my AI app use Econ Studio" (k-0759, user u-ql9k: "build for dev
 * first"): the Settings section, the relay and every tool. On in a develop build, hidden in
 * a release build and in any build made from `main`, the same channel rule as the own-key
 * AI (`platform/ownKeyAi.ts`). Shipping it = change the value to `true`. Nothing else.
 */
export const MCP_ENABLED: boolean = !RELEASE_BUILD && !MAIN_BUILD;
