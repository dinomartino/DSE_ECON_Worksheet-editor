'use client';

import { useState } from 'react';
import type { CloudView } from '@/encryptedCloud/cloudView';
import { useMessages } from '@/i18n/language';
import { openExternal } from '@/platform';
import { syncNow } from '@/sync/librarySync';
import type { SyncView } from '@/sync/syncView';
import { CLOUD_MESSAGES } from './cloud.messages';
import type { CloudActions } from './cloudActions';
import { EncryptedCloudPanel, type CloudStep } from './EncryptedCloudPanel';

/**
 * Settings → Storage with Encrypted cloud (k-0857, develop builds only; PLAN § 1): where the papers
 * are kept. They always stay on this computer, plus at most one copy elsewhere: This device · My own
 * cloud folder · Encrypted cloud (we can't read it). The one in use is chosen; the others wait until
 * it is stopped, so a folder and the cloud are never on together. The choice only shows its pane:
 * nothing starts or stops until a step inside it is taken.
 */

export type StorageChoice = 'device' | 'folder' | 'cloud';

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
  removeBackupCode: () => controller().then((c) => c.removeBackupCode()),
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
  joinByApproval: (hooks, signal) => controller().then((c) => c.joinByApprovalAndTurnOn(hooks, signal)),
  approveComputer: (hooks, signal) => controller().then((c) => c.approveCloudComputer(hooks, signal)),
};

function current(view: SyncView, cloud: CloudView): StorageChoice {
  if (cloud.on) return 'cloud';
  return view.location?.root ? 'folder' : 'device';
}

export function StorageChoices({
  view,
  cloud,
  cloudActions,
  folderPane,
  attention,
  initialChoice,
  initialCloudStep,
  initialProblem,
}: {
  view: SyncView;
  cloud: CloudView;
  cloudActions: CloudActions;
  /** The folder's own pane (today's Sync folder tab). */
  folderPane: React.ReactNode;
  /** Needs attention for the cloud. */
  attention: React.ReactNode;
  /** Screenshots: a pane already open, a step already reached. */
  initialChoice?: StorageChoice;
  initialCloudStep?: CloudStep;
  initialProblem?: string | null;
}) {
  const m = useMessages(CLOUD_MESSAGES);
  const inUse = current(view, cloud);
  const [picked, setPicked] = useState<StorageChoice>(initialChoice ?? inUse);
  // A copy turned on or off (here, or by Clear saved documents) moves the choice with it.
  const [seen, setSeen] = useState(inUse);
  if (seen !== inUse) {
    setSeen(inUse);
    setPicked(inUse);
  }
  const locked = inUse !== 'device';

  const options: { id: StorageChoice; label: string; hint: string; badge?: string }[] = [
    { id: 'device', label: m.choiceDevice, hint: m.choiceDeviceHint },
    { id: 'folder', label: m.choiceFolder, hint: m.choiceFolderHint },
    { id: 'cloud', label: m.choiceCloud, hint: m.choiceCloudHint, badge: m.devBadge },
  ];

  return (
    <div className="space-y-4">
      <fieldset className="space-y-2">
        <legend className="text-[13px] font-semibold text-ink">{m.whereTitle}</legend>
        <div className="space-y-1.5 pt-1">
          {options.map((option) => {
            const disabled = locked && option.id !== inUse;
            const on = picked === option.id;
            return (
              <label
                key={option.id}
                className={`flex min-h-[44px] items-start gap-2.5 rounded-xl border px-3 py-2 transition-colors duration-150 ease-out-soft ${
                  on ? 'border-accent/60 bg-accent-soft/50' : 'border-line bg-surface'
                } ${disabled ? 'cursor-not-allowed opacity-55' : 'cursor-pointer hover:border-line-strong'}`}
              >
                <input
                  type="radio"
                  name="storage-choice"
                  value={option.id}
                  checked={on}
                  disabled={disabled}
                  onChange={() => setPicked(option.id)}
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
        {locked && <p className="text-[11px] text-ink-muted">{m.oneAtATime}</p>}
      </fieldset>

      {picked === 'device' && <p className="text-[13px] leading-relaxed text-ink">{m.deviceOnly}</p>}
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
