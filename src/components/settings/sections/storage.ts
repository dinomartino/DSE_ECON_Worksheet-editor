import { ENCRYPTED_CLOUD_ENABLED } from '@/encryptedCloud/flag';
import { registerSettingsSection } from '@/settings/sections';
import { SECTION_MESSAGES as m } from './messages';

/** Settings → Sync folder 同步資料夾 (was Storage location; id kept for deep links). Desktop only; the pane loads on demand. */
registerSettingsSection({
  id: 'storage',
  // Develop builds name it for the three choices (Encrypted cloud, k-0857); a release keeps Sync folder (u-y26t).
  label: ENCRYPTED_CLOUD_ENABLED ? m.storageCloudLabel : m.storageLabel,
  hint: ENCRYPTED_CLOUD_ENABLED ? m.storageCloudHint : m.storageHint,
  description: ENCRYPTED_CLOUD_ENABLED ? m.storageCloudDescription : m.storageDescription,
  order: 60,
  available: (env) => env.desktop,
  load: () => import('./storageSection/StorageSection'),
});
