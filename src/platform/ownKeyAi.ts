/**
 * The one switch for the own-key ✦ AI (k-0597, u-a587, u-u4av): the ✦ AI menu and its
 * toolbar button, ⌘J / Ctrl+J, the command-palette entry, the right-click and selection
 * "AI" doors, the per-field Translate / Fill buttons, the bank's ✦ menu, the import review's
 * AI row, and the "AI & translation" Settings section (key, provider, model, DSEcon Mentor
 * sign-in and credits).
 *
 * Shipped with 1.0.0 (k-0859; the user's "go with default first", u-87hs, on the release
 * readiness list): on in every build, so a release shows it. Until then it was hidden in a
 * release build and in any build made from `main` (`platform/buildChannel.ts`: RELEASE_BUILD,
 * MAIN_BUILD; k-0597, k-0666). The switch stays as a constant, not removed: the code that
 * handles `false` is kept (the rules-only "Check" door of k-0693, `assist/paused.ts`), and its
 * tests set the value by mocking this module. Hiding the AI again = change the value to `false`.
 *
 * The Question studio (Mentor credits, `questionStudio/trial.ts`) has its own switch, also on.
 * It reads the same Settings section for sign-in and keys (`settings/sections/ai.ts`).
 */
export const OWN_KEY_AI_ENABLED: boolean = true;
