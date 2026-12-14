/**
 * Settings → Storage: switching from the copy in use to another (k-0903, u-605x, u-apzt, u-g0n1), as plain steps
 * so they are tested without a screen. A folder and the cloud are never on together: Switch only
 * ever stops the one in use (the folder's Stop syncing, or the cloud's Turn off on this computer),
 * and the new one starts only through its own setup. Neither deletes or moves a file.
 */

import type { SyncOnce } from '@/sync/syncOnce';

export type StorageChoice = 'device' | 'folder' | 'cloud';

/** A switch under way or done: what stopped, and where the teacher is going. */
export interface Switched {
  from: 'folder' | 'cloud';
  /** The folder's name, for its lines ('' when the cloud stopped). */
  folder: string;
  to: StorageChoice;
}

/** The folder's own name, as Finder and Explorer show it: the last part of its path. */
export function folderName(root: string): string {
  const parts = root.split(/[\\/]+/).filter(Boolean);
  return parts.at(-1) ?? root;
}

/** A tap on a choice: with another copy in use, it asks first; else it just shows that pane. */
export function tapChoice(inUse: StorageChoice, choice: StorageChoice): { ask: StorageChoice } | { show: StorageChoice } {
  return inUse !== 'device' && choice !== inUse ? { ask: choice } : { show: choice };
}

/** What Switch needs: the folder's last sync and Stop syncing, and the cloud's Turn off on this computer. */
export interface SwitchStops {
  /** One whole folder sync, waited for (`syncFolderOnce`). */
  syncFolder(): Promise<SyncOnce>;
  stopFolder(): Promise<void>;
  turnOffCloud(): Promise<void>;
}

export type SwitchOutcome = { status: 'switched' } | { status: 'syncFailed'; reason?: string };

/**
 * The switch itself (u-g0n1). From the folder: one last sync first, so papers another computer put
 * there come along; a sync that fails stops here, nothing switched, for Try again / Switch anyway
 * (`skipSync`). Then it stops the one in use here, nothing else. Throws when that stop fails.
 */
export async function switchFrom(
  inUse: 'folder' | 'cloud',
  stops: SwitchStops,
  options: { skipSync?: boolean; onSyncing?: () => void } = {},
): Promise<SwitchOutcome> {
  if (inUse === 'cloud') {
    await stops.turnOffCloud();
    return { status: 'switched' };
  }
  if (!options.skipSync) {
    options.onSyncing?.();
    const synced = await stops.syncFolder().catch((): SyncOnce => ({ status: 'failed' }));
    if (synced.status !== 'ok') return { status: 'syncFailed', ...(synced.reason ? { reason: synced.reason } : {}) };
  }
  await stops.stopFolder();
  return { status: 'switched' };
}

/**
 * The copy in use changed (here, by Switch, or by Clear saved documents): which pane shows, and
 * whether the switch is still on its way. Switch stopping the old copy keeps the teacher on the
 * setup they asked for; anything else (a new copy on, or one stopped elsewhere) follows the change.
 */
export function afterInUseChange(inUse: StorageChoice, switched: Switched | null): { picked: StorageChoice; switched: Switched | null } {
  if (switched && inUse === 'device') return { picked: switched.to, switched };
  return { picked: inUse, switched: null };
}
