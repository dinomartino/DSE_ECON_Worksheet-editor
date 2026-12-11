/**
 * ✦ Recreate as diagram (k-0670, as k-0666's own-key ✦ AI): shipped with 1.0.0 (k-0859, the
 * user's "go with default first", u-87hs), so on in every build. Before that it was on in
 * `develop` builds only and hidden in a release build and in any build made from `main`
 * (`platform/buildChannel.ts`). Inside any build it also follows the Question studio's switch
 * (`questionStudio/trial.ts`), like ✦ Draw the answer. Hiding it again = change this to `false`.
 */
export const RECREATE_AVAILABLE: boolean = true;
