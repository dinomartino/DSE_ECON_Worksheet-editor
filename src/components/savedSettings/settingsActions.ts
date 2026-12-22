import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import { applySettings, settingsOf, type WordEdits } from '@/model/worksheetSettings';
import {
  backupSettings,
  removeSettings,
  restoreSettings,
  SAVED_SETTINGS,
  saveSettings,
  updateSettings,
} from '@/settings/savedSettings';
import { appSettings } from '@/settings/store';
import type { NoticeInput } from '@/store/notices';
import { useWorksheetStore } from '@/store/worksheetStore';
import { SAVED_SETTINGS_MESSAGES } from './messages';
import { saveProblem } from './offer';
import type { OpenedSettings } from './useSavedSettings';

/** One id, so each result in Setup → Saved settings replaces the last. */
const RESULT_NOTICE = 'saved-settings-result';

type Notify = (input: NoticeInput) => unknown;
const messages = () => resolveMessages(SAVED_SETTINGS_MESSAGES, uiLanguage());
const nameOf = ({ name }: { name: string }) => name || messages().untitled;

/** Save the open worksheet's settings as a new set called `name`. */
export function saveOpenWorksheet(name: string, notify: Notify): boolean {
  const { worksheet, mode } = useWorksheetStore.getState();
  const result = saveSettings(name, settingsOf(worksheet), mode.language);
  notify(
    result.ok
      ? { id: RESULT_NOTICE, tone: 'success', body: messages().savedAs(nameOf(result.entry)) }
      : { id: RESULT_NOTICE, tone: 'error', body: saveProblem(result) },
  );
  return result.ok;
}

/**
 * Put a set on the open worksheet in one commit (one ⌘Z), with an Undo that works only while
 * that commit is the latest (as `optionLayoutAction.ts`). The set itself is never touched.
 */
export function applyToOpenWorksheet({ entry, settings }: OpenedSettings, words: WordEdits, notify: Notify): void {
  const store = useWorksheetStore.getState();
  if (store.readOnly) return;
  store.commit((draft) => applySettings(draft, settings, words));
  const committed = useWorksheetStore.getState().worksheet;
  const live = () => useWorksheetStore.getState().worksheet === committed;
  notify({
    id: RESULT_NOTICE,
    tone: 'success',
    body: messages().applied(nameOf(entry)),
    autoHide: true,
    actions: [{ label: messages().undo, live, run: () => live() && useWorksheetStore.getState().undo() }],
  });
}

/** Replace what a set holds with the open worksheet's settings; Undo puts the old ones back. */
export function updateFromOpenWorksheet(id: string, notify: Notify): void {
  const backup = backupSettings(id);
  if (!backup) return;
  const { worksheet, mode } = useWorksheetStore.getState();
  const result = updateSettings(id, settingsOf(worksheet), mode.language);
  if (!result.ok) {
    notify({ id: RESULT_NOTICE, tone: 'error', body: saveProblem(result) });
    return;
  }
  const live = () => appSettings.read(SAVED_SETTINGS).sets[id]?.updatedAt === result.entry.updatedAt;
  notify({
    id: RESULT_NOTICE,
    tone: 'success',
    body: messages().updated(nameOf(result.entry)),
    autoHide: true,
    actions: [{ label: messages().undo, live, run: () => live() && restoreSettings(backup) }],
  });
}

/** Delete a set. No question first, as nothing made from it changes; Undo brings it back. */
export function deleteWithUndo(id: string, notify: Notify): void {
  const backup = backupSettings(id);
  if (!backup) return;
  removeSettings(id);
  const live = () => !appSettings.read(SAVED_SETTINGS).sets[id];
  notify({
    id: RESULT_NOTICE,
    tone: 'success',
    body: messages().removed(nameOf(backup.entry)),
    autoHide: true,
    actions: [{ label: messages().undo, live, run: () => live() && restoreSettings(backup) }],
  });
}
