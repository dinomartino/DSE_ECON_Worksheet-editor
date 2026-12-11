import { registerSettingsSection } from '@/settings/sections';
import { SECTION_MESSAGES as m } from './messages';

/** Settings → Language & terms → 中文 wording (k-0765: a part, was its own tab). Metadata only; the pane (and the glossary) load when shown. `terms` still deep-links. */
registerSettingsSection({
  id: 'terms',
  label: m.termsLabel,
  hint: m.termsHint,
  description: m.termsDescription,
  order: 10,
  within: 'language',
  wide: true,
  load: () => import('./termsSection/TermsSection'),
});
