import { describe, expect, it, vi } from 'vitest';
import type { SyncOnce } from '@/sync/syncOnce';
import { afterInUseChange, folderName, switchFrom, tapChoice, type Switched } from './storageSwitch';

/** Settings → Storage: switching copies in one step (k-0903, u-605x). */

/** Records the order things happen in; `sync` answers each folder sync in turn. */
function stops(...sync: SyncOnce[]) {
  const order: string[] = [];
  return {
    order,
    syncFolder: vi.fn(async () => {
      order.push('sync');
      return sync.shift() ?? { status: 'ok' as const };
    }),
    stopFolder: vi.fn(async () => void order.push('stopFolder')),
    turnOffCloud: vi.fn(async () => void order.push('turnOffCloud')),
  };
}

describe('storage switch', () => {
  it('a tap with nothing else in use just shows that pane; with a copy in use it asks first', () => {
    expect(tapChoice('device', 'cloud')).toEqual({ show: 'cloud' });
    expect(tapChoice('device', 'folder')).toEqual({ show: 'folder' });
    expect(tapChoice('folder', 'folder')).toEqual({ show: 'folder' });
    expect(tapChoice('folder', 'cloud')).toEqual({ ask: 'cloud' });
    expect(tapChoice('folder', 'device')).toEqual({ ask: 'device' });
    expect(tapChoice('cloud', 'folder')).toEqual({ ask: 'folder' });
    expect(tapChoice('cloud', 'device')).toEqual({ ask: 'device' });
    expect(tapChoice('cloud', 'cloud')).toEqual({ show: 'cloud' });
  });

  it('from the folder: one last sync, then the folder’s Stop syncing, and nothing else (u-g0n1)', async () => {
    const s = stops({ status: 'ok' });
    const onSyncing = vi.fn();
    expect(await switchFrom('folder', s, { onSyncing })).toEqual({ status: 'switched' });
    expect(s.order).toEqual(['sync', 'stopFolder']);
    expect(onSyncing).toHaveBeenCalledTimes(1);
  });

  it('the folder’s sync fails: nothing is stopped, the reason comes back; Try again syncs again, then switches', async () => {
    const s = stops({ status: 'failed', reason: 'root-missing' }, { status: 'ok' });
    expect(await switchFrom('folder', s)).toEqual({ status: 'syncFailed', reason: 'root-missing' });
    expect(s.order).toEqual(['sync']);
    expect(s.stopFolder).not.toHaveBeenCalled();
    // Try again
    expect(await switchFrom('folder', s)).toEqual({ status: 'switched' });
    expect(s.order).toEqual(['sync', 'sync', 'stopFolder']);
  });

  it('a sync that throws counts as failed, not as switched', async () => {
    const s = stops();
    s.syncFolder.mockRejectedValueOnce(new Error('gone'));
    expect(await switchFrom('folder', s)).toEqual({ status: 'syncFailed' });
    expect(s.stopFolder).not.toHaveBeenCalled();
  });

  it('Switch anyway: stops the folder without the sync', async () => {
    const s = stops({ status: 'failed', reason: 'timeout' });
    expect(await switchFrom('folder', s)).toEqual({ status: 'syncFailed', reason: 'timeout' });
    expect(await switchFrom('folder', s, { skipSync: true })).toEqual({ status: 'switched' });
    expect(s.order).toEqual(['sync', 'stopFolder']);
  });

  it('from the cloud: Turn off on this computer and nothing else (no folder sync)', async () => {
    const s = stops();
    expect(await switchFrom('cloud', s)).toEqual({ status: 'switched' });
    expect(s.order).toEqual(['turnOffCloud']);
  });

  it('a stop that fails is passed on, so the setup does not open', async () => {
    const s = stops();
    s.stopFolder.mockRejectedValueOnce(new Error('busy'));
    await expect(switchFrom('folder', s)).rejects.toThrow('busy');
    expect(s.turnOffCloud).not.toHaveBeenCalled();
  });

  it('once the old copy has stopped, the teacher stays on the setup they asked for', () => {
    const toCloud: Switched = { from: 'folder', folder: 'Econ Studio', to: 'cloud' };
    expect(afterInUseChange('device', toCloud)).toEqual({ picked: 'cloud', switched: toCloud });
    const toFolder: Switched = { from: 'cloud', folder: '', to: 'folder' };
    expect(afterInUseChange('device', toFolder)).toEqual({ picked: 'folder', switched: toFolder });
  });

  it('the new copy coming on ends the switch; with no switch, the choice follows the change', () => {
    expect(afterInUseChange('cloud', { from: 'folder', folder: 'Econ Studio', to: 'cloud' })).toEqual({ picked: 'cloud', switched: null });
    expect(afterInUseChange('device', null)).toEqual({ picked: 'device', switched: null });
    expect(afterInUseChange('folder', null)).toEqual({ picked: 'folder', switched: null });
  });

  it('names a folder by its last part, Mac or Windows', () => {
    expect(folderName('/Users/t/Library/CloudStorage/GoogleDrive-t/My Drive/Econ Studio')).toBe('Econ Studio');
    expect(folderName('C:\\Users\\t\\OneDrive\\Econ Studio\\')).toBe('Econ Studio');
    expect(folderName('/')).toBe('/');
  });
});
