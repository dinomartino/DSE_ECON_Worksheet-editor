import { MAIN_BUILD, RELEASE_BUILD } from '@/platform/buildChannel';

/**
 * ✦ Recreate as diagram is built and on `develop` only (k-0670, as k-0666's own-key ✦ AI):
 * hidden in a release build and in any build made from `main`. Inside a develop build it
 * also follows the Question studio's switch (`questionStudio/trial.ts`), like ✦ Draw the
 * answer. Shipping it = making this `true`, plus the dialog's doors stay as they are.
 */
export const RECREATE_AVAILABLE: boolean = !RELEASE_BUILD && !MAIN_BUILD;
