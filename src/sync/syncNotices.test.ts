import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetNoticesForTest, useNoticeStore } from '@/store/notices';
import type { SyncReport } from './run';
import { resolveMessages } from '@/i18n/catalogue';
import { SYNC_MESSAGES } from './messages';
import { isCloudReason, reasonText, syncNotices } from './syncNotices';

const notices = () => useNoticeStore.getState().notices;

function report(extra: Partial<SyncReport> = {}): SyncReport {
  return {
    status: 'ok',
    remoteWasEmpty: false,
    counts: {} as SyncReport['counts'],
    conflicts: [],
    held: [],
    errors: [],
    ...extra,
  };
}

beforeEach(() => resetNoticesForTest());

describe('syncNotices', () => {
  it('an unreachable folder warns once per outage, with a plain reason, and the first good run clears it', () => {
    const n = syncNotices();
    n.onStatus({ state: 'unavailable', reason: 'root-missing' });
    n.onStatus({ state: 'running' });
    n.onStatus({ state: 'unavailable', reason: 'root-missing' });
    expect(notices()).toHaveLength(1);
    expect(notices()[0]).toMatchObject({
      id: 'sync-unreachable',
      tone: 'warning',
      body: "Can't reach the storage folder. Your edits are kept on this computer and will be saved there when it is back.",
      details: ['The folder is not there. Your cloud drive may be signed out or still starting.'],
    });
    // A scheduler's first idle (nothing run yet) is not "back".
    n.onStatus({ state: 'idle' });
    expect(notices()).toHaveLength(1);
    n.onStatus({ state: 'idle', lastReport: report(), lastSyncedAt: 1 });
    expect(notices()).toHaveLength(0);
    n.onStatus({ state: 'unavailable', reason: 'error' });
    expect(notices()[0].details).toEqual(['Something went wrong while syncing. It will try again.']);
    n.reset();
    expect(notices()).toHaveLength(0);
  });

  it('conflict copies: one is named in the body; several are listed; Review opens the list', () => {
    const review = vi.fn();
    const n = syncNotices(review);
    const one = report({ conflicts: [{ id: 'a', copyId: 'a2', name: 'Mock (Home Mac, 5 Oct 14:32)' }] });
    n.onReport(one, ['Mock (Home Mac, 5 Oct 14:32)']);
    expect(notices()[0]).toMatchObject({
      id: 'sync-conflicts',
      tone: 'warning',
      body: 'A worksheet was changed on both computers. Both versions are kept; the copy is named “Mock (Home Mac, 5 Oct 14:32)”.',
    });
    n.onReport(report({ conflicts: [{ id: 'b', copyId: 'b2', name: 'Quiz (Home Mac)' }] }), ['Mock (Home Mac, 5 Oct 14:32)', 'Quiz (Home Mac)']);
    expect(notices()).toHaveLength(1);
    expect(notices()[0].body).toMatch(/^2 worksheets were changed on both computers/);
    expect(notices()[0].details).toEqual(['Mock (Home Mac, 5 Oct 14:32)', 'Quiz (Home Mac)']);
    notices()[0].actions![0].run();
    expect(review).toHaveBeenCalled();
    // A run with no new copies says nothing more.
    n.onReport(report(), ['Mock (Home Mac, 5 Oct 14:32)', 'Quiz (Home Mac)']);
    expect(notices()).toHaveLength(1);
  });

  it('an emptied cloud copy refilled from this computer is said once, as info', () => {
    const n = syncNotices();
    n.onReport(report({ remoteWasEmpty: true }), []);
    n.onReport(report({ remoteWasEmpty: true }), []);
    expect(notices()).toEqual([
      expect.objectContaining({ id: 'sync-refilled', tone: 'info', body: 'The cloud copy was empty, so it was refilled from this computer.' }),
    ]);
  });

  it('a folder Econ Studio did not set up says what to choose instead', () => {
    expect(reasonText(resolveMessages(SYNC_MESSAGES, 'en'), 'no-marker')).toBe(
      'This folder was not set up by Econ Studio. Choose the Econ Studio folder inside it, or choose a folder again.',
    );
    const zh = reasonText(resolveMessages(SYNC_MESSAGES, 'zh-HK'), 'no-marker');
    expect(zh).toContain('Econ Studio 資料夾');
    expect(zh).not.toContain('.json');
  });

  it('Encrypted cloud (k-0857) speaks of the cloud, never of a folder, and has words for each reason', () => {
    const n = syncNotices();
    n.onStatus({ state: 'unavailable', reason: 'signed_out' });
    expect(notices()[0]).toMatchObject({
      id: 'sync-unreachable',
      body: "Can't reach Encrypted cloud. Your edits are kept on this computer and will be uploaded when it is back.",
    });
    expect(notices()[0].details?.[0]).toMatch(/Sign in again/);
    const m = resolveMessages(SYNC_MESSAGES, 'en');
    const cloud = ['offline', 'signed_out', 'off', 'no_vault', 'server', 'busy', 'quota', 'untrusted', 'relock'];
    const texts = cloud.map((reason) => reasonText(m, reason));
    expect(new Set(texts).size).toBe(cloud.length);
    expect(texts).not.toContain(m.reasonError);
    expect(cloud.every(isCloudReason)).toBe(true);
    expect(['root-missing', 'io', undefined].some(isCloudReason)).toBe(false);
  });

  it('a key changed on another computer (k-0858) offers Open Storage, where the new password is typed', () => {
    const opened = vi.fn();
    const m = resolveMessages(SYNC_MESSAGES, 'en');
    syncNotices(opened).onStatus({ state: 'unavailable', reason: 'relock' });
    const action = notices()[0].actions?.[0];
    expect(action?.label).toBe(m.openCloudStorage);
    action?.run();
    expect(opened).toHaveBeenCalledTimes(1);
    resetNoticesForTest();
    syncNotices(opened).onStatus({ state: 'unavailable', reason: 'offline' });
    expect(notices()[0].actions).toBeUndefined();
  });

  it('Mentor lost the key that seals its records (k-0858, Mentor docs/VAULT.md § 13): its own words, and Open Storage', () => {
    const m = resolveMessages(SYNC_MESSAGES, 'en');
    expect(isCloudReason('reseal')).toBe(true);
    expect(reasonText(m, 'reseal')).toBe(m.cloudReseal);
    expect(reasonText(m, 'reseal')).not.toBe(reasonText(m, 'relock'));
    syncNotices(vi.fn()).onStatus({ state: 'unavailable', reason: 'reseal' });
    expect(notices()[0].details).toEqual([m.cloudReseal]);
    expect(notices()[0].actions?.[0].label).toBe(m.openCloudStorage);
  });

  it('another reason replaces the notice; offline and a busy server are one outage', () => {
    const n = syncNotices();
    const m = resolveMessages(SYNC_MESSAGES, 'en');
    n.onStatus({ state: 'unavailable', reason: 'offline' });
    n.onStatus({ state: 'unavailable', reason: 'server' });
    expect(notices()[0].details).toEqual([m.cloudOffline]);
    for (const reason of ['quota', 'untrusted', 'relock', 'removed']) {
      n.onStatus({ state: 'unavailable', reason });
      expect(notices()).toHaveLength(1);
      expect(notices()[0].details).toEqual([reasonText(m, reason)]);
      expect(notices()[0].body, 'no promise that it uploads by itself').toBe(m.stoppedCloud);
    }
    n.onStatus({ state: 'unavailable', reason: 'offline' });
    expect(notices()[0].body).toBe(m.unreachableCloud);
  });
});
