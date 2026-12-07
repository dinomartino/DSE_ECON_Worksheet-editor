import { registerSettingsSection } from '@/settings/sections';
import { SECTION_MESSAGES as m } from './messages';

/** Settings → Sync folder 同步資料夾 (was Storage location; id kept for deep links). Desktop only; the pane loads on demand. */
registerSettingsSection({
  id: 'storage',
  label: m.storageLabel,
  hint: m.storageHint,
  description: m.storageDescription,
  order: 60,
  available: (env) => env.desktop,
  load: () => import('./storageSection/StorageSection'),
});
