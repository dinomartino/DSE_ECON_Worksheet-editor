import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import { documentName } from '@/model/text';
import type { LanguageMode, Worksheet } from '@/model/types';
import { settingsOf, suggestedSettingsName } from '@/model/worksheetSettings';
import {
  declineOffer,
  listSettings,
  MAX_SAVED_SETTINGS,
  SAVED_SETTINGS,
  saveSettings,
  setSettingsOffer,
  SETTINGS_NAME_MAX,
  shouldOffer,
  type SaveResult,
} from '@/settings/savedSettings';
import { appSettings } from '@/settings/store';
import type { NoticeInput } from '@/store/notices';
import { SAVED_SETTINGS_MESSAGES } from './messages';

/** One id, so the next export's offer replaces this one instead of stacking on it. */
export const OFFER_NOTICE = 'saved-settings-offer';

const words = () => resolveMessages(SAVED_SETTINGS_MESSAGES, uiLanguage());

/** Why a save did not happen, in the teacher's words. */
export function saveProblem(result: Extract<SaveResult, { ok: false }>): string {
  return result.reason === 'full' ? words().full(MAX_SAVED_SETTINGS) : words().storageFull;
}

/** The name to fill in for this paper's settings (`suggestedSettingsName`), none taken twice. */
export function nameFor(worksheet: Worksheet): string {
  const taken = listSettings(appSettings.read(SAVED_SETTINGS)).map((entry) => entry.name);
  return suggestedSettingsName(documentName(worksheet) ?? '', words().fallbackName, taken);
}

/**
 * After an export that worked: one quiet notice offering to save the paper's settings, its name
 * filled in (k-0998). Nothing when it should not ask (`shouldOffer`). It stays until answered,
 * as every notice with a decision does, and goes with the editor. Closing it means no for
 * these settings; Don't ask again turns the offer off (Setup → Saved settings turns it on).
 */
export function offerToSaveSettings(
  worksheet: Worksheet,
  language: LanguageMode,
  notify: (input: NoticeInput) => unknown,
): void {
  const settings = settingsOf(worksheet);
  if (!shouldOffer(appSettings.read(SAVED_SETTINGS), settings)) return;
  const m = words();
  const suggested = nameFor(worksheet);
  let name = suggested;
  notify({
    id: OFFER_NOTICE,
    tone: 'info',
    title: m.offerTitle,
    body: m.offerBody,
    field: { label: m.name, value: suggested, maxLength: SETTINGS_NAME_MAX, onChange: (value) => (name = value) },
    actions: [
      {
        label: m.save,
        primary: true,
        run: () => {
          const result = saveSettings(name.trim() || suggested, settings, language);
          notify(
            result.ok
              ? { id: OFFER_NOTICE, tone: 'success', body: words().savedAs(result.entry.name) }
              : { id: OFFER_NOTICE, tone: 'error', body: saveProblem(result) },
          );
        },
      },
      {
        label: m.dontAsk,
        run: () => {
          setSettingsOffer(false);
          notify({ id: OFFER_NOTICE, tone: 'info', body: words().offerOff });
        },
      },
    ],
    onDismiss: () => declineOffer(settings),
  });
}
