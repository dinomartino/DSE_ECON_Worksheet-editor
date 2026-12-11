import { MAIN_BUILD, RELEASE_BUILD } from './buildChannel';

/**
 * The one switch for the own-key ✦ AI (k-0597, u-a587, u-u4av): the ✦ AI menu and its
 * toolbar button, ⌘J / Ctrl+J, the command-palette entry, the right-click and selection
 * "AI" doors, the per-field Translate / Fill buttons, the bank's ✦ menu, the import review's
 * AI row, and the "AI & translation" Settings section (key, provider, model). Built and
 * kept; on in a develop build, hidden in a release build and in any build made from `main`
 * until the joint launch with Mentor AI credits (u-7hag, k-0666, u-exr0): the same channel
 * rule as the Question studio (`platform/buildChannel.ts`: RELEASE_BUILD, MAIN_BUILD).
 *
 * Joint launch = change the value to `true`. Nothing else.
 *
 * Not behind it: the Question studio (Mentor credits, `questionStudio/trial.ts`), which has
 * its own build-channel switch. It reads the same Settings section for sign-in and keys, so
 * that section stays reachable while the studio is on (`settings/sections/ai.ts`).
 */
export const OWN_KEY_AI_ENABLED: boolean = !RELEASE_BUILD && !MAIN_BUILD;
