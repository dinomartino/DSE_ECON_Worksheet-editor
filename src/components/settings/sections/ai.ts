import { OWN_KEY_AI_ENABLED } from '@/platform/ownKeyAi';
import { studioTrialOn } from '@/questionStudio/trial';
import { registerSettingsSection } from '@/settings/sections';
import { SECTION_MESSAGES as m } from './messages';

/**
 * Settings → AI: DSEcon Mentor credits, your own API key, Your AI app (a part, `mcp.ts`) and
 * translation (k-0765). Metadata only; the pane loads when the section is shown. The tab also
 * shows when only Your AI app is available.
 */
registerSettingsSection({
  id: 'ai',
  label: m.aiLabel,
  hint: m.aiHint,
  description: m.aiDescription,
  order: 10,
  placesParts: true,
  // Hidden with the own-key AI (platform/ownKeyAi.ts); the studio signs in here, so it keeps the door.
  available: () => OWN_KEY_AI_ENABLED || studioTrialOn(),
  load: () => import('./aiSection/AiSection'),
});
