import { registerSettingsSection } from '@/settings/sections';
import { LanguageEffect } from './languageSection/LanguageEffect';
import { SECTION_MESSAGES as m } from './messages';

/** Settings → Language & terms: the two languages, then the term list (a part, `terms.ts`). The Effect keeps `<html lang>` in step. */
registerSettingsSection({
  id: 'language',
  label: m.languageLabel,
  hint: m.languageHint,
  description: m.languageDescription,
  order: 20,
  load: () => import('./languageSection/LanguageSection'),
  Effect: LanguageEffect,
});
