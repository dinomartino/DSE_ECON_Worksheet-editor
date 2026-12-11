'use client';

import { useCloudView } from '@/encryptedCloud/cloudView';
import { useMessages } from '@/i18n/language';
import { useSyncView } from '@/sync/syncView';
import { STORAGE_MESSAGES } from './messages';
import { LIVE_CLOUD_ACTIONS, StorageChoices } from './StorageChoices';
import { ACTIONS, NeedsAttention, StorageSectionView } from './StorageSection';

/** Settings → Storage with Encrypted cloud (develop builds only, k-0857): loaded by `StorageSection`. */
export default function StorageWithCloud() {
  const view = useSyncView();
  const m = useMessages(STORAGE_MESSAGES);
  return (
    <StorageChoices
      view={view}
      cloud={useCloudView()}
      cloudActions={LIVE_CLOUD_ACTIONS}
      folderPane={<StorageSectionView view={view} actions={ACTIONS} />}
      attention={<NeedsAttention items={view.attention} m={m} cloud />}
    />
  );
}
