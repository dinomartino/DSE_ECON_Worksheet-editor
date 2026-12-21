import { appSettings } from '@/settings/store';
import type { SettingsSchema } from '@/settings/types';
import { bool } from '@/settings/validators';

/**
 * The Twin set's choices kept on this computer between sets (k-0983, u-khma): whether to write
 * straight away after the concept cards are read (off = stop at Set up and show them, the user's
 * pick), and the two Keep switches. Not in any document.
 */
export interface TwinSettings {
  /** "Write straight away next time": skip the stop at Set up once the cards are read. */
  writeAtOnce: boolean;
  /** Draw a diagram where the original has one. */
  diagrams: boolean;
  /** Keep the slip behind each wrong option. */
  traps: boolean;
}

export const TWIN_SETTINGS: SettingsSchema<TwinSettings> = {
  section: 'twinSet',
  version: 1,
  storageKey: 'econgen.settings.twinSet',
  defaults: () => ({ writeAtOnce: false, diagrams: true, traps: true }),
  fields: { writeAtOnce: bool, diagrams: bool, traps: bool },
};

export const readTwinSettings = (): TwinSettings => appSettings.read(TWIN_SETTINGS);

export const writeTwinSettings = (patch: Partial<TwinSettings>): void => {
  appSettings.write(TWIN_SETTINGS, { ...readTwinSettings(), ...patch });
};
