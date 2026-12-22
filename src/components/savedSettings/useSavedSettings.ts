'use client';

import { useMemo } from 'react';
import type { WorksheetSettings } from '@/model/worksheetSettings';
import { listSettings, openSettings, SAVED_SETTINGS, type SavedSettings } from '@/settings/savedSettings';
import { useSettings } from '@/settings/store';

/** A saved set with its settings opened, ready to draw or to use. */
export interface OpenedSettings {
  entry: SavedSettings;
  settings: WorksheetSettings;
}

/** The saved sets, opened once per change to them, and the section they sit in. */
export function useSavedSettings() {
  const [section] = useSettings(SAVED_SETTINGS);
  const sets = useMemo<OpenedSettings[]>(
    () =>
      listSettings(section).flatMap((entry) => {
        const settings = openSettings(section, entry);
        return settings ? [{ entry, settings }] : [];
      }),
    [section],
  );
  return { section, sets };
}
