/**
 * Self-updates, when running inside the Tauri shell.
 *
 * Every Tauri API is reached by `import()` *inside* a function. A top-level import
 * would put `@tauri-apps/*` in the web bundle, where those modules throw on load.
 * Nothing here ever throws at the caller: a failed check is not worth a broken editor.
 */

/** True only inside the desktop shell; the web build has no `__TAURI_INTERNALS__`. */
export function isDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export interface AvailableUpdate {
  version: string;
  notes?: string;
  /** Fetch the package in the background; nothing changes until `installAndRestart`. */
  download: () => Promise<void>;
  /**
   * Install the downloaded package and relaunch into it. Call after `download`. `beforeRelaunch`
   * runs between the two (macOS): the install takes seconds, and the page can be typed into. If
   * it fails there is no relaunch; called again, the install is not repeated.
   */
  installAndRestart: (beforeRelaunch?: () => Promise<void>) => Promise<void>;
}

/**
 * What a check found. `failed` is kept apart from `none` so a teacher who asks is never
 * told "up to date" when the check never reached GitHub (offline, blocked network).
 */
export type UpdateCheck =
  | { kind: 'none' }
  | { kind: 'available'; update: AvailableUpdate }
  | { kind: 'failed' };

/** Ask the release feed for a newer version. Always `none` on the web. */
export async function checkForUpdate(): Promise<UpdateCheck> {
  if (!isDesktop()) return { kind: 'none' };

  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check();
    if (!update) return { kind: 'none' };
    let installed = false;

    return {
      kind: 'available',
      update: {
        version: update.version,
        notes: update.body,
        download: () => update.download(),
        installAndRestart: async (beforeRelaunch) => {
          // Windows exits here to run its installer; macOS needs the explicit relaunch.
          if (!installed) await update.install();
          installed = true;
          await beforeRelaunch?.();
          const { relaunch } = await import('@tauri-apps/plugin-process');
          await relaunch();
        },
      },
    };
  } catch (error) {
    console.warn('Update check failed', error);
    return { kind: 'failed' };
  }
}

/** The running app's version, or null on the web. */
export async function currentVersion(): Promise<string | null> {
  if (!isDesktop()) return null;

  try {
    const { getVersion } = await import('@tauri-apps/api/app');
    return await getVersion();
  } catch (error) {
    console.warn('Could not read the app version', error);
    return null;
  }
}
