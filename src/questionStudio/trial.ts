import { MAIN_BUILD, RELEASE_BUILD } from '@/platform/buildChannel';
import { appSettings, useSettings } from '@/settings/store';
import type { SettingsSchema } from '@/settings/types';
import { bool } from '@/settings/validators';

/**
 * The Question studio's trial switch (k-0499, decision 7a, u-x79v; "shown on develop, no
 * need to turn on", u-z4n3). The studio was built and on `develop` but not shipped until the
 * trial (about 20 requests from the teacher and 30 invented briefs on their own key) had
 * shown the questions good enough, so a release build hid it. 1.0.0 ships it without
 * finishing that trial (k-0859: the user's "go with default first", u-87hs, judged on the
 * live evidence so far), so what the switch reads before anyone has set it is **on, in every
 * build**: the Library row, the screen, the ✦ Write tab and "✦ Write like this".
 * Once a setting is given on this computer it wins: `?studio=trial` turns the studio on and
 * `?studio=off` turns it off (the address is cleaned afterwards). Reading a setting never
 * writes it, so a computer that never set it follows the default.
 * The trial kit stays a maker's tool, offered in develop builds only (`trialKitAvailable`).
 */

export interface StudioTrialSettings {
  on: boolean;
}

/** The studio ships with 1.0.0 (k-0859). `false` = hide it in a release build again, as before. */
const STUDIO_SHIPPED = true;

/**
 * What the switch reads before anyone has set it: on, in every build, now that the studio ships
 * (before: on in a develop build, off in a release build). `release` says which build is asked about.
 */
export const studioDefaultOn = (release: boolean = RELEASE_BUILD): boolean => STUDIO_SHIPPED || !release;

/**
 * Whether the trial kit (Settings → AI → Question studio trial: the invented briefs, drafts and
 * report) is offered: a develop build only. It is the maker's tool for judging the studio, not
 * something a teacher needs, so a release build and a build made from `main` hide it even though
 * the studio itself is on there (k-0859, "hide the trial kit block from teachers", u-87hs).
 */
export const trialKitAvailable = (release: boolean = RELEASE_BUILD, main: boolean = MAIN_BUILD): boolean => !release && !main;

export const STUDIO_TRIAL_SETTINGS: SettingsSchema<StudioTrialSettings> = {
  section: 'questionStudio',
  version: 1,
  storageKey: 'econgen.settings.questionStudio',
  defaults: () => ({ on: studioDefaultOn() }),
  fields: { on: bool },
};

export const studioTrialOn = (): boolean => appSettings.read(STUDIO_TRIAL_SETTINGS).on;

export const setStudioTrial = (on: boolean): void => {
  appSettings.write(STUDIO_TRIAL_SETTINGS, { on });
};

/** Re-renders when the switch changes. */
export function useStudioTrial(): boolean {
  return useSettings(STUDIO_TRIAL_SETTINGS)[0].on;
}

export interface TrialRequest {
  /** `on` / `off` when the address names the switch, else undefined. */
  request?: 'on' | 'off';
  /** The query without that parameter, `?a=b` or '' (what the address becomes). */
  search: string;
}

const PARAM = 'studio';

/** `?studio=trial` turns the studio on, `?studio=off` turns it off; any other value is left alone. */
export function readTrialRequest(search: string): TrialRequest {
  const params = new URLSearchParams(search);
  const value = params.get(PARAM);
  if (value !== 'trial' && value !== 'off') return { search };
  params.delete(PARAM);
  const rest = params.toString();
  return { request: value === 'trial' ? 'on' : 'off', search: rest ? `?${rest}` : '' };
}

/**
 * Applies the address's request once, and removes it from the address (so a reload or a
 * shared link never carries it). A no-op without `window`.
 */
export function applyTrialRequest(win: Pick<Window, 'location' | 'history'> | undefined = typeof window === 'undefined' ? undefined : window): boolean | undefined {
  if (!win) return undefined;
  const { request, search } = readTrialRequest(win.location.search);
  if (!request) return undefined;
  setStudioTrial(request === 'on');
  try {
    win.history.replaceState(win.history.state, '', `${win.location.pathname}${search}${win.location.hash}`);
  } catch {
    // A sandboxed frame: the switch is set, the address keeps its parameter.
  }
  return request === 'on';
}
