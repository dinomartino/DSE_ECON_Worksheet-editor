/**
 * The one switch for Encrypted cloud (k-0857, PLAN § 8: "each phase lands on develop behind a
 * develop-only flag"). On in every build since the user's call to ship it with 1.0.0 (k-0885,
 * u-538g "make cloud go with 1.0.0", u-khnd; on Windows too, u-6oh4), which reversed u-y26t.
 * The Storage tab's third choice, the wizard and the sync source (`librarySync.ts`) all ask this,
 * and the two `import()` gates that load the cloud's code still spell the test out
 * (`app/EditorHost.tsx`, `storageSection/StorageSection.tsx`; `flag.test.ts` holds them together),
 * so switching it off again is one line. The desktop's Rust commands have no switch of their own any
 * more (`src-tauri/src/vault_app.rs`). The cloud runs only in the desktop app (`isDesktop()`).
 */
export const ENCRYPTED_CLOUD_ENABLED: boolean = true;
