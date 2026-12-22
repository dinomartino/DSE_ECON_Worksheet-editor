'use client';

import { useMemo, useState } from 'react';
import { Button, CheckField, IconButton } from '@/components/ui';
import { TrashIcon } from '@/components/ui/icons';
import { isImeKeydown } from '@/components/ui/ime';
import { useNotices } from '@/components/ui/NoticeLayer';
import { DOCUMENT_SETTINGS_MESSAGES } from '@/components/editor/DocumentSettings.messages';
import { useMessages } from '@/i18n/language';
import { plain } from '@/model/text';
import { keepsOwnShape, sameSettings, settingsOf, wordsForApplying, type WordEdits } from '@/model/worksheetSettings';
import { renameSettings, setDefaultSettings, setSettingsOffer, SETTINGS_NAME_MAX } from '@/settings/savedSettings';
import { useWorksheetStore } from '@/store/worksheetStore';
import { describeSettings } from './describe';
import { SAVED_SETTINGS_MESSAGES } from './messages';
import { nameFor } from './offer';
import { applyToOpenWorksheet, deleteWithUndo, saveOpenWorksheet, updateFromOpenWorksheet } from './settingsActions';
import { SettingsThumb } from './SettingsThumb';
import { useSavedSettings, type OpenedSettings } from './useSavedSettings';
import { WordFields } from './WordFields';

const INPUT =
  'h-9 min-w-0 rounded-lg border border-line bg-surface px-2.5 text-[13px] text-ink outline-none transition-colors duration-150 ease-out-soft focus:border-accent focus:ring-2 focus:ring-accent/25';

/**
 * Setup → Saved settings (k-0998): save this worksheet's look under a name, put a saved one on
 * it, and look after the list. Saved sets are the app's, not the document's: nothing here but
 * Use on this worksheet changes the paper.
 */
export function SavedSettingsTab() {
  const m = useMessages(SAVED_SETTINGS_MESSAGES);
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const notices = useNotices();
  const { section, sets } = useSavedSettings();
  const current = useMemo(() => settingsOf(worksheet), [worksheet]);
  const match = useMemo(() => sets.find((one) => sameSettings(current, one.settings)), [sets, current]);
  // Not typed yet: the suggested name, which moves on once a set takes it.
  const [typed, setTyped] = useState<string>();
  const name = typed ?? nameFor(worksheet);
  const save = () => {
    if (name.trim() && saveOpenWorksheet(name, notices.notify)) setTyped(undefined);
  };

  return (
    <div className="space-y-6" data-testid="saved-settings">
      <section className="space-y-2.5">
        <div className="space-y-0.5">
          <h3 className="text-[13px] font-semibold text-ink">{m.saveHeading}</h3>
          <p className="text-[11px] leading-snug text-ink-muted">{m.saveHint}</p>
        </div>
        {match ? (
          <p className="text-[12px] text-ink-muted" data-settings-match={match.entry.id}>
            {m.alreadySaved(match.entry.name || m.untitled)}
          </p>
        ) : (
          <div className="flex gap-2">
            <input
              type="text"
              value={name}
              maxLength={SETTINGS_NAME_MAX}
              aria-label={m.name}
              className={`${INPUT} flex-1`}
              onChange={(event) => setTyped(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !isImeKeydown(event.nativeEvent)) save();
              }}
            />
            <Button variant="primary" disabled={!name.trim()} onClick={save}>
              {m.save}
            </Button>
          </div>
        )}
      </section>

      <section className="space-y-2.5 border-t border-line pt-4">
        <h3 className="text-[13px] font-semibold text-ink">{m.listHeading}</h3>
        {sets.length === 0 ? (
          <p className="text-[12px] leading-snug text-ink-muted">{m.empty}</p>
        ) : (
          <ul className="space-y-2.5">
            {sets.map((one) => (
              <SavedRow
                key={one.entry.id}
                set={one}
                isDefault={section.defaultId === one.entry.id}
                matches={one === match}
                notify={notices.notify}
              />
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2.5 border-t border-line pt-4">
        <CheckField label={m.offerSwitch} checked={section.offer} onChange={(offer) => setSettingsOffer(offer)} />
        <p className="text-[11px] leading-snug text-ink-muted">{m.onThisComputer}</p>
      </section>
    </div>
  );
}

function SavedRow({
  set,
  isDefault,
  matches,
  notify,
}: {
  set: OpenedSettings;
  isDefault: boolean;
  /** This worksheet is already set up like it, so there is nothing to apply or update. */
  matches: boolean;
  notify: ReturnType<typeof useNotices>['notify'];
}) {
  const m = useMessages(SAVED_SETTINGS_MESSAGES);
  const setup = useMessages(DOCUMENT_SETTINGS_MESSAGES);
  const { entry, settings } = set;
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const language = useWorksheetStore((s) => s.mode.language);
  const [name, setName] = useState(entry.name);
  const [applying, setApplying] = useState(false);
  const [edits, setEdits] = useState<WordEdits>({});
  const words = useMemo(() => wordsForApplying(worksheet, settings), [worksheet, settings]);
  const otherShape = keepsOwnShape(worksheet, settings);

  const rename = () => {
    if (name.trim()) renameSettings(entry.id, name);
    else setName(entry.name);
  };
  const apply = () => {
    // The words shown are what this paper says now, so they go in even when left as they are.
    const all: WordEdits = Object.fromEntries(
      words.map(({ path, text }) => [path, { en: edits[path]?.en ?? plain(text.en), zh: edits[path]?.zh ?? plain(text.zh) }]),
    );
    applyToOpenWorksheet(set, all, notify);
    setApplying(false);
    setEdits({});
  };

  return (
    <li className="rounded-xl border border-line bg-surface p-3" data-saved-settings={entry.id}>
      <div className="flex gap-3">
        <SettingsThumb settings={settings} language={entry.language} width={64} />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={name}
              maxLength={SETTINGS_NAME_MAX}
              aria-label={m.name}
              title={name}
              className="-ml-1.5 h-7 min-w-0 flex-1 text-ellipsis rounded-md border border-transparent bg-transparent px-1.5 text-[13px] font-medium text-ink outline-none transition-colors duration-150 ease-out-soft hover:border-line focus:border-accent focus:bg-surface focus:ring-2 focus:ring-accent/25"
              onChange={(event) => setName(event.target.value)}
              onBlur={rename}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !isImeKeydown(event.nativeEvent)) event.currentTarget.blur();
              }}
            />
            <IconButton label={m.removeNamed(entry.name || m.untitled)} onClick={() => deleteWithUndo(entry.id, notify)}>
              <TrashIcon />
            </IconButton>
          </div>
          <p className="text-[11px] leading-snug text-ink-muted">{describeSettings(settings, m, setup)}</p>
          <CheckField label={m.makeDefault} checked={isDefault} onChange={(on) => setDefaultSettings(on ? entry.id : '')} />
          {!matches && !applying && (
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                size="sm"
                title={m.applyTitle}
                onClick={() => (words.length > 0 || otherShape ? setApplying(true) : apply())}
              >
                {m.apply}
              </Button>
              <Button size="sm" variant="subtle" title={m.updateTitle} onClick={() => updateFromOpenWorksheet(entry.id, notify)}>
                {m.update}
              </Button>
            </div>
          )}
        </div>
      </div>
      {applying && !matches && (
        <div className="mt-3 animate-fade-in space-y-3 border-t border-line pt-3" data-settings-applying>
          <p className="text-[12px] leading-snug text-ink-muted">
            {otherShape ? m.keepsShape : m.applyHint}
          </p>
          {words.length > 0 && <WordFields words={words} edits={edits} onChange={setEdits} language={language} />}
          <div className="flex gap-2">
            <Button size="sm" variant="primary" onClick={apply}>
              {m.applyNow}
            </Button>
            <Button size="sm" variant="subtle" onClick={() => setApplying(false)}>
              {m.cancel}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}
