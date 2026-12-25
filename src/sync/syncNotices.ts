import { resolveMessages, type Messages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import { useAppDialogs } from '@/store/appDialogs';
import { dismiss, notify } from '@/store/notices';
import { SYNC_MESSAGES } from './messages';
import type { SyncReport } from './run';
import type { SyncStatus } from './scheduler';

/**
 * Sync's notices (`library-folder.md` § 1.4), each under a stable id so a later one replaces it:
 * conflict copies made (warning, every copy of the session listed), an empty remote refilled
 * (info), and the folder unreachable: one warning per outage and per kind of reason, never one per backoff, taken
 * down by the first good run. A missing folder at launch is that same warning, not a screen.
 */

export const NOTICE_IDS = { conflicts: 'sync-conflicts', refilled: 'sync-refilled', unreachable: 'sync-unreachable', keyUnread: 'sync-key-unread' } as const;

type SyncMessages = Messages<typeof SYNC_MESSAGES>;

/** A plain reason for an unusable folder or a failed run. */
export function reasonText(m: SyncMessages, reason: string | undefined): string {
  switch (reason) {
    case 'root-missing':
    case 'no-location':
      return m.reasonRootMissing;
    case 'not-a-folder':
      return m.reasonNotAFolder;
    case 'no-marker':
      return m.reasonNoMarker;
    case 'newer-format':
      return m.reasonNewerFormat;
    case 'io':
      return m.reasonIo;
    case 'offline':
      return m.cloudOffline;
    case 'signed_out':
      return m.cloudSignedOut;
    case 'off':
      return m.cloudOff;
    case 'no_vault':
      return m.cloudNoVault;
    case 'server':
      return m.cloudServer;
    case 'busy':
      return m.cloudBusy;
    case 'quota':
      return m.cloudQuota;
    case 'untrusted':
      return m.cloudUntrusted;
    case 'relock':
      return m.cloudRelock;
    case 'reseal':
      return m.cloudReseal;
    case 'removed':
      return m.cloudRemoved;
    default:
      return m.reasonError;
  }
}

/** Encrypted cloud's reasons (`encryptedCloud/source.ts`); a folder's never use these words. */
const CLOUD_REASONS: ReadonlySet<string> = new Set(['offline', 'signed_out', 'off', 'no_vault', 'server', 'busy', 'quota', 'untrusted', 'relock', 'reseal', 'removed']);
export const isCloudReason = (reason: string | undefined): boolean => reason !== undefined && CLOUD_REASONS.has(reason);

/** Reasons that pass by themselves: one outage, whichever of them it is at the moment. */
const PASSING: ReadonlySet<string> = new Set(['offline', 'server', 'busy']);
/** Reasons that wait for the teacher: "uploaded when it is back" would be a promise nothing keeps. */
const STOPPED: ReadonlySet<string> = new Set(['no_vault', 'quota', 'untrusted', 'relock', 'reseal', 'removed']);
const outageOf = (reason: string | undefined): string => (reason !== undefined && PASSING.has(reason) ? 'passing' : (reason ?? 'error'));

export interface SyncNotices {
  onStatus(status: SyncStatus): void;
  /** `copies`: every conflict copy's name made this session, newest last. */
  onReport(report: SyncReport, copies: readonly string[]): void;
  /** Syncing stopped on purpose (stop, a new folder, Clear): no outage to report. */
  reset(): void;
}

export function syncNotices(openReview: () => void = () => useAppDialogs.getState().openSettings({ section: 'storage' })): SyncNotices {
  /** The outage on screen: a different one (offline, then signed out) replaces its notice. */
  let outage: string | undefined;
  const m = () => resolveMessages(SYNC_MESSAGES, uiLanguage());
  return {
    onStatus(status) {
      if (status.state === 'unavailable') {
        const now = outageOf(status.reason);
        if (outage === now) return;
        outage = now;
        const text = m();
        const waits = status.reason !== undefined && STOPPED.has(status.reason);
        const body = waits ? text.stoppedCloud : isCloudReason(status.reason) ? text.unreachableCloud : text.unreachable;
        notify({
          id: NOTICE_IDS.unreachable,
          tone: 'warning',
          body,
          details: [reasonText(text, status.reason)],
          // A key changed elsewhere (k-0858) is fixed in Settings → Storage: take the teacher there.
          ...(status.reason === 'relock' || status.reason === 'reseal' || status.reason === 'removed' ? { actions: [{ label: text.openCloudStorage, run: openReview, primary: true }] } : {}),
        });
      } else if (status.state === 'idle' && status.lastReport?.status === 'ok' && outage !== undefined) {
        outage = undefined;
        dismiss(NOTICE_IDS.unreachable);
      }
    },
    onReport(report, copies) {
      const text = m();
      if (report.remoteWasEmpty) notify({ id: NOTICE_IDS.refilled, tone: 'info', body: text.refilled });
      if (report.conflicts.length > 0 && copies.length > 0) {
        notify({
          id: NOTICE_IDS.conflicts,
          tone: 'warning',
          body: text.conflicts(copies.length, copies[copies.length - 1]),
          ...(copies.length > 1 ? { details: copies } : {}),
          actions: [{ label: text.review, run: openReview }],
        });
      }
    },
    reset() {
      outage = undefined;
      dismiss(NOTICE_IDS.unreachable);
    },
  };
}
