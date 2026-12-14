'use client';

import { useState } from 'react';
import { useCloudView } from '@/encryptedCloud/cloudView';
import { useMessages } from '@/i18n/language';
import { syncFolderOnce } from '@/sync/librarySync';
import { useSyncView } from '@/sync/syncView';
import { STORAGE_MESSAGES } from './messages';
import type { CloudActions } from './cloudActions';
import { LIVE_CLOUD_ACTIONS, StorageChoices } from './StorageChoices';
import { ACTIONS, NeedsAttention, StorageSectionView } from './StorageSection';

/**
 * Dev builds only (Next inlines NODE_ENV, so production drops it): `scripts/cloud-storage-shot.mjs`
 * puts fake actions on `window.__econCloudActionsOverride` to photograph states that need a second
 * computer or a real vault.
 */
function actionsForThisBuild(): CloudActions {
  if (process.env.NODE_ENV !== 'development' || typeof window === 'undefined') return LIVE_CLOUD_ACTIONS;
  const override = (window as { __econCloudActionsOverride?: Partial<CloudActions> }).__econCloudActionsOverride;
  return override ? { ...LIVE_CLOUD_ACTIONS, ...override } : LIVE_CLOUD_ACTIONS;
}

/** Settings → Storage with Encrypted cloud (develop builds only, k-0857): loaded by `StorageSection`. */
export default function StorageWithCloud() {
  const view = useSyncView();
  const [actions] = useState(actionsForThisBuild);
  const m = useMessages(STORAGE_MESSAGES);
  return (
    <StorageChoices
      view={view}
      cloud={useCloudView()}
      cloudActions={actions}
      folderPane={<StorageSectionView view={view} actions={ACTIONS} />}
      stopFolder={ACTIONS.stop}
      syncFolder={syncFolderOnce}
      attention={<NeedsAttention items={view.attention} m={m} cloud />}
    />
  );
}
