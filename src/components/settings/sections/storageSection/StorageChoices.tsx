'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui';
import type { CloudView } from '@/encryptedCloud/cloudView';
import { isImeKeydown } from '@/components/ui/ime';
import { resolveMessages } from '@/i18n/catalogue';
import { useMessages, useUiLanguage } from '@/i18n/language';
import { openExternal } from '@/platform';
import { syncNow } from '@/sync/librarySync';
import { SYNC_MESSAGES } from '@/sync/messages';
import type { SyncOnce } from '@/sync/syncOnce';
import { reasonText } from '@/sync/syncNotices';
import type { SyncView } from '@/sync/syncView';
import { CLOUD_MESSAGES } from './cloud.messages';
import type { CloudActions } from './cloudActions';
import { EncryptedCloudPanel, type CloudStep } from './EncryptedCloudPanel';
import { afterInUseChange, folderName, switchFrom, tapChoice, type StorageChoice, type Switched } from './storageSwitch';
import { SWITCH_MESSAGES } from './switch.messages';

/**
 * Settings → Storage with Encrypted cloud (k-0857, develop builds only; PLAN § 1): where the papers
 * are kept. They always stay on this computer, plus at most one copy elsewhere: This device · My own
 * cloud folder · Encrypted cloud (we can't read it). The one in use is chosen, so a folder and the
 * cloud are never on together. Every choice can be picked at any time (k-0903, u-605x, u-apzt):
 * picking another while one is in use opens a pop-up over the tab naming the one on now, and its
 * Turn off and switch stops that one here (the folder's Stop syncing, or the cloud's Turn off; no file is
 * deleted or moved), then opens the new one's setup. Until that setup ends, the papers are kept only
 * on this computer, and a line says so. Otherwise the choice only shows its pane: nothing starts or
 * stops until a step inside it is taken.
 */

export type { StorageChoice } from './storageSwitch';

const controller = () => import('@/encryptedCloud/controller');

/** The live wiring: every call loads the controller on demand (the meter and word list too). */
export const LIVE_CLOUD_ACTIONS: CloudActions = {
  signIn: (show, signal) => controller().then((c) => c.signInForVault(show, signal)),
  check: () => controller().then((c) => c.checkVault()),
  create: (password, show, making, signal) => controller().then((c) => c.createAndTurnOn({ password }, show, making, signal)),
  unlock: (password) => controller().then((c) => c.unlockAndTurnOn({ password })),
  turnOff: () => controller().then((c) => c.turnOffHere()),
  syncNow,
  open: (url) => openExternal(url),
  meter: () => import('@/encryptedCloud/strength').then((s) => s.loadMeter()),
  suggest: () => import('@/encryptedCloud/passphrase').then((p) => p.suggestPassphrase()),
  overview: () => controller().then((c) => c.cloudOverview()),
  changePassword: (input) => controller().then((c) => c.changeCloudPassword(input)),
  forgotPassword: (next, show, signal) => controller().then((c) => c.forgotCloudPassword({ next }, show, signal)),
  makeBackupCode: () => controller().then((c) => c.makeBackupCode()),
  removeComputer: (deviceId) => controller().then((c) => c.removeCloudComputer(deviceId)),
  changeKey: (input, show, signal) => controller().then((c) => c.changeCloudKey(input, show, signal)),
  unlockAgain: (input) => controller().then((c) => c.unlockCloudAgain(input)),
  unlockByCode: (code) => controller().then((c) => c.unlockByCodeAndTurnOn({ code })),
  startOver: (withProof, show, signal) => controller().then((c) => c.startOverCloud({ withProof }, show, signal)),
  checkRecords: () => controller().then((c) => c.checkCloudRecords()),
  rememberDue: () => controller().then((c) => c.cloudRememberDue()),
  checkRemember: (password) => controller().then((c) => c.checkCloudRemember(password)),
  skipRemember: (forever) => controller().then((c) => c.skipCloudRemember(forever)),
  reseal: (password, show, signal) => controller().then((c) => c.resealCloud({ password }, show, signal)),
  republish: (show, signal) => controller().then((c) => c.republishCloud(show, signal)),
  joinByApproval: (hooks, signal) => controller().then((c) => c.joinByApprovalAndTurnOn(hooks, signal)),
  approveComputer: (hooks, signal) => controller().then((c) => c.approveCloudComputer(hooks, signal)),
};

/** The pop-up's step: asking, syncing the folder first, stopping, or the folder's sync failed. */
export type Phase = { kind: 'ask' } | { kind: 'syncing' } | { kind: 'stopping' } | { kind: 'syncFailed'; reason?: string };

const BTN = 'max-sm:min-h-[44px] pointer-coarse:min-h-11';

function current(view: SyncView, cloud: CloudView): StorageChoice {
  if (cloud.on) return 'cloud';
  return view.location?.root ? 'folder' : 'device';
}

export function StorageChoices({
  view,
  cloud,
  cloudActions,
  folderPane,
  stopFolder,
  syncFolder,
  attention,
  initialChoice,
  initialCloudStep,
  initialProblem,
  initialAsking,
  initialSwitched,
  initialPhase,
}: {
  view: SyncView;
  cloud: CloudView;
  cloudActions: CloudActions;
  /** The folder's own pane (today's Sync folder tab). */
  folderPane: React.ReactNode;
  /** The folder pane's own Stop syncing (`stopSyncing`), for Switch. */
  stopFolder(): Promise<void>;
  /** One whole folder sync, waited for (`syncFolderOnce`): Switch runs it before stopping the folder. */
  syncFolder(): Promise<SyncOnce>;
  /** Needs attention for the cloud. */
  attention: React.ReactNode;
  /** Screenshots: a pane already open, a step already reached. */
  initialChoice?: StorageChoice;
  initialCloudStep?: CloudStep;
  initialProblem?: string | null;
  /** Screenshots and tests: the Switch question already asked, or a switch already made. */
  initialAsking?: StorageChoice;
  initialSwitched?: Switched;
  /** Screenshots and tests: the pop-up already at a later step. */
  initialPhase?: Phase;
}) {
  const m = useMessages(CLOUD_MESSAGES);
  const sw = useMessages(SWITCH_MESSAGES);
  const inUse = current(view, cloud);
  const [picked, setPicked] = useState<StorageChoice>(initialChoice ?? inUse);
  /** The choice waiting on Switch / Cancel. */
  const [asking, setAsking] = useState<StorageChoice | null>(initialAsking ?? null);
  const [switched, setSwitched] = useState<Switched | null>(initialSwitched ?? null);
  const [phase, setPhase] = useState<Phase>(initialPhase ?? { kind: 'ask' });
  const [problem, setProblem] = useState(false);
  const busy = phase.kind === 'syncing' || phase.kind === 'stopping';
  const lang = useUiLanguage();
  // A copy turned on or off (here, by Switch, or by Clear saved documents) moves the choice with it.
  // Switch stopping the one in use keeps the teacher on the setup they asked for.
  const [seen, setSeen] = useState(inUse);
  if (seen !== inUse) {
    setSeen(inUse);
    const next = afterInUseChange(inUse, switched);
    setPicked(next.picked);
    setSwitched(next.switched);
    setAsking(null);
    setPhase({ kind: 'ask' });
  }

  const root = view.location?.root ?? null;
  const pick = (choice: StorageChoice) => {
    setProblem(false);
    const tap = tapChoice(inUse, choice);
    if ('ask' in tap) {
      setPhase({ kind: 'ask' });
      return setAsking(tap.ask);
    }
    setAsking(null);
    setPicked(tap.show);
  };
  /** `skipSync`: Switch anyway, after the folder's last sync failed. */
  const doSwitch = async (to: StorageChoice, skipSync = false) => {
    if (inUse === 'device') return;
    setProblem(false);
    setPhase({ kind: inUse === 'folder' && !skipSync ? 'syncing' : 'stopping' });
    const from = inUse;
    const folder = root ? folderName(root) : '';
    try {
      const out = await switchFrom(
        from,
        {
          syncFolder,
          // Set before stopping: the view can move to This device before the stop resolves.
          stopFolder: () => {
            setPhase({ kind: 'stopping' });
            setSwitched({ from, folder, to });
            return stopFolder();
          },
          turnOffCloud: () => {
            setSwitched({ from, folder, to });
            return cloudActions.turnOff();
          },
        },
        { skipSync },
      );
      if (out.status === 'syncFailed') return setPhase({ kind: 'syncFailed', reason: out.reason });
      setAsking(null);
      setPhase({ kind: 'ask' });
      setPicked(to);
    } catch {
      setSwitched(null);
      setProblem(true);
      setPhase({ kind: 'ask' });
    }
  };
  const closeAsk = () => {
    setAsking(null);
    setProblem(false);
    setPhase({ kind: 'ask' });
  };
  // The pop-up takes Escape before Settings does (its listener is on window, bubbling).
  const askOpen = asking !== null && inUse !== 'device';
  useEffect(() => {
    if (!askOpen || busy) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || isImeKeydown(event)) return;
      event.stopPropagation();
      setAsking(null);
      setProblem(false);
      setPhase({ kind: 'ask' });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [askOpen, busy]);
  const stoppedLine =
    switched && inUse === 'device' ? (switched.from === 'folder' ? sw.stoppedFolder(switched.folder) : sw.stoppedCloud) : null;

  const options: { id: StorageChoice; label: string; hint: string; badge?: string }[] = [
    { id: 'device', label: m.choiceDevice, hint: m.choiceDeviceHint },
    { id: 'folder', label: m.choiceFolder, hint: m.choiceFolderHint },
    { id: 'cloud', label: m.choiceCloud, hint: m.choiceCloudHint, badge: m.devBadge },
  ];

  return (
    <div className={`relative space-y-4 ${askOpen ? 'min-h-[300px]' : ''}`}>
      <fieldset className="space-y-2">
        <legend className="text-[13px] font-semibold text-ink">{m.whereTitle}</legend>
        <div className="space-y-1.5 pt-1">
          {options.map((option) => {
            // Another copy is in use: greyed, but still tappable (it asks to switch).
            const waiting = inUse !== 'device' && option.id !== inUse;
            const on = picked === option.id;
            return (
              <label
                key={option.id}
                className={`flex min-h-[44px] items-start gap-2.5 rounded-xl border px-3 py-2 transition-colors duration-150 ease-out-soft ${
                  on ? 'border-accent/60 bg-accent-soft/50' : 'border-line bg-surface'
                } ${waiting && asking !== option.id ? 'opacity-55' : ''} cursor-pointer hover:border-line-strong`}
              >
                <input
                  type="radio"
                  name="storage-choice"
                  value={option.id}
                  checked={on}
                  disabled={busy}
                  onChange={() => pick(option.id)}
                  className="mt-[3px] size-4 shrink-0 accent-accent"
                />
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-1.5 text-[13px] font-medium text-ink">
                    {option.label}
                    {option.badge && (
                      <span className="rounded-full bg-surface-sunken px-1.5 py-px text-[10px] font-medium uppercase tracking-wide text-ink-muted">
                        {option.badge}
                      </span>
                    )}
                  </span>
                  <span className="block text-[12px] leading-snug text-ink-muted">{option.hint}</span>
                </span>
              </label>
            );
          })}
        </div>
        {inUse !== 'device' && <p className="text-[11px] text-ink-muted">{sw.oneAtATime}</p>}
      </fieldset>

      {askOpen && asking && (
        <div className="absolute inset-0 z-20 flex items-start justify-center px-3 pt-10" data-print-hide>
          <div className="absolute inset-0 bg-surface/70 backdrop-blur-[1px]" onClick={busy ? undefined : closeAsk} aria-hidden />
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="storage-switch-title"
            aria-describedby="storage-switch-body"
            className="relative w-full max-w-[440px] space-y-2.5 rounded-xl border border-line bg-surface px-4 py-3.5 shadow-lg"
            data-storage-switch={asking}
          >
            {phase.kind === 'syncFailed' ? (
              <>
                <h3 id="storage-switch-title" className="text-[14px] font-semibold text-ink">
                  {sw.syncFailedTitle(root ? folderName(root) : '')}
                </h3>
                <p id="storage-switch-body" role="alert" className="text-[12px] leading-snug text-ink">
                  {sw.join(phase.reason === 'timeout' ? sw.syncTimeout : reasonText(resolveMessages(SYNC_MESSAGES, lang), phase.reason), sw.syncFailedBody)}
                </p>
                <p className="text-[12px] leading-snug text-ink-muted">{sw.anywayNote}</p>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <Button variant="primary" className={BTN} autoFocus onClick={() => void doSwitch(asking)}>
                    {sw.tryAgain}
                  </Button>
                  <Button className={BTN} onClick={() => void doSwitch(asking, true)}>
                    {sw.switchAnyway}
                  </Button>
                  <Button variant="subtle" className={BTN} onClick={closeAsk}>
                    {sw.cancel}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <h3 id="storage-switch-title" className="text-[14px] font-semibold text-ink">
                  {{ device: sw.toDevice, folder: sw.toFolder, cloud: sw.toCloud }[asking]}
                </h3>
                <p className="text-[12px] text-ink">
                  <span className="text-ink-muted">{sw.onNow}</span>
                  {lang === 'en' ? ' ' : ''}
                  <span className="font-medium">{inUse === 'folder' ? m.choiceFolder : m.choiceCloud}</span>
                </p>
                <p id="storage-switch-body" className="text-[12px] leading-snug text-ink-muted">
                  {(() => {
                    const stops = inUse === 'folder' ? sw.fromFolder(root ? folderName(root) : '') : sw.fromCloud;
                    return asking === 'device' ? stops : sw.join(stops, asking === 'folder' ? sw.nextFolder : sw.nextCloud);
                  })()}
                </p>
                {phase.kind === 'syncing' && (
                  <p role="status" className="text-[12px] leading-snug text-ink">
                    {sw.syncingFirst(root ? folderName(root) : '')}
                  </p>
                )}
                {problem && <p role="alert" className="text-[12px] leading-snug text-danger">{sw.failed}</p>}
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <Button variant="primary" disabled={busy} className={BTN} onClick={() => void doSwitch(asking)}>
                    {busy ? sw.switching : sw.switch}
                  </Button>
                  <Button variant="subtle" disabled={busy} className={BTN} autoFocus onClick={closeAsk}>
                    {sw.cancel}
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {stoppedLine && !askOpen && <p role="status" className="text-[13px] leading-relaxed text-ink">{stoppedLine}</p>}
      {picked === 'device' && !stoppedLine && <p className="text-[13px] leading-relaxed text-ink">{m.deviceOnly}</p>}
      {picked === 'folder' && folderPane}
      {picked === 'cloud' && (
        <EncryptedCloudPanel
          view={view}
          cloud={cloud}
          actions={cloudActions}
          attention={attention}
          initialStep={initialCloudStep}
          initialProblem={initialProblem ?? null}
          onLeave={() => setPicked(inUse)}
        />
      )}
    </div>
  );
}
