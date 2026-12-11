import { MAIN_BUILD, RELEASE_BUILD } from '@/platform/buildChannel';

/**
 * The one switch for Encrypted cloud (k-0857, PLAN § 8: "each phase lands on develop behind a
 * develop-only flag"). On in a develop build; hidden in a release build and in any build made
 * from `main`, the channel rule of the own-key AI and Your AI app (`mcp/flag.ts`). The user's
 * call (u-y26t, 2026-12-11): 1.0.0 ships without it. Nothing of it may show when this is false:
 * the Storage tab's third choice, the wizard, the sync source (`librarySync.ts`) all ask this.
 * Shipping it = change the value to `true`, after the outside review (PLAN § 8 phase 6), and the
 * two `import()` gates that spell the same test out so a release build drops the code behind them
 * (`app/EditorHost.tsx`, `storageSection/StorageSection.tsx`; `flag.test.ts` holds them together).
 */
export const ENCRYPTED_CLOUD_ENABLED: boolean = !RELEASE_BUILD && !MAIN_BUILD;
