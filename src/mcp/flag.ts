/**
 * The one switch for "Let my AI app use Econ Studio" (k-0759, user u-ql9k: "build for dev
 * first"): the Settings section, the relay and every tool. Switched on for 1.0.0 (k-0859, the
 * user's "go with default first", u-87hs) **on the condition that the Mac check of the signed
 * beta passes**: if it fails, set this back to `!RELEASE_BUILD && !MAIN_BUILD` (develop builds
 * only, `platform/buildChannel.ts`) and take its CHANGELOG and README lines out with it
 * (`docs/STATUS.md` lists them).
 */
export const MCP_ENABLED: boolean = true;
