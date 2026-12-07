import { useSyncExternalStore, type ComponentType, type ReactNode } from 'react';
import type { UiText } from '@/i18n/catalogue';
import type { SettingsEnv, SettingsSectionId } from './types';

/**
 * The Settings section registry: a new tab is one file plus one import line. A section
 * file registers its metadata at module scope; its pane loads lazily through `load`.
 * Only registered, available sections render, so with none every entry point is absent.
 */

export interface SettingsSectionProps {
  env: SettingsEnv;
  /** Deep-link focus inside the section, e.g. 'key' | 'model'. The field scrolls into view. */
  focus?: string;
  /** Deep-link parameters, e.g. { provider: 'deepseek', reason: 'region' }. */
  params?: Readonly<Record<string, string>>;
  /** Something typed but not committed (AI: a pasted key). Done, Escape, ✕ and the
   *  scrim then ask first instead of closing. null clears it. */
  setCloseGuard(guard: CloseGuard | null): void;
  /** The parts shown inside this tab, each already under its sub-heading. Passed only to a
   *  tab whose def `placesParts`; any other tab gets its parts after its own pane. */
  parts?: readonly SettingsPartSlot[];
}
export interface SettingsPartSlot {
  id: SettingsSectionId;
  /** The sub-heading, resolved: for an "On this page" link. */
  label: string;
  node: ReactNode;
}
export interface CloseGuard {
  /** "You haven't saved this key." */
  message: string;
  /** "Save & test"; true → the close proceeds. */
  save: { label: string; run: () => Promise<boolean> };
}
export interface SettingsSectionDef {
  /** Unique; also the deep-link name. */
  id: SettingsSectionId;
  /** Rail label: 'AI & translation', or a catalogue entry. */
  label: UiText;
  /** Rail sub-line: 'Provider, key, model'. */
  hint?: UiText;
  /** One line under the section heading. */
  description: UiText;
  order: number;
  /** Fills the panel's width (a long list). Otherwise the pane keeps a form's width. */
  wide?: boolean;
  /** e.g. a desktop-only section. */
  available?: (env: SettingsEnv) => boolean;
  /** The pane, loaded only when the dialog shows this section (React.lazy). */
  load: () => Promise<{ default: ComponentType<SettingsSectionProps> }>;
  /** Shown inside that tab, under its own sub-heading (`label`, then `description`), instead
   *  of as a tab of its own (k-0765). Its id still deep-links: that tab opens, scrolled to it.
   *  `hint` and `wide` apply to the part; `order` orders the parts within the tab. */
  within?: SettingsSectionId;
  /** This tab's pane puts its parts where they belong (`SettingsSectionProps.parts`). */
  placesParts?: boolean;
  /** Mounted by AppSettingsHost for every available section, dialog open or not (a theme
   *  applies app-wide). It is in first load, so keep it tiny. */
  Effect?: ComponentType<{ env: SettingsEnv }>;
}

const registry = new Map<SettingsSectionId, SettingsSectionDef>();
const listeners = new Set<() => void>();
/** Sorted lists per environment, dropped on every registration so snapshots stay stable. */
const snapshots = new Map<boolean, readonly SettingsSectionDef[]>();

/** Replaces a def with the same id (Next Fast Refresh re-evaluates section modules); ids stay unique. */
export function registerSettingsSection(def: SettingsSectionDef): void {
  registry.set(def.id, def);
  snapshots.clear();
  for (const listener of [...listeners]) listener();
}

/** The def's own pane is available here (a tab may still show for its parts alone). */
export function ownPaneAvailable(def: SettingsSectionDef, env: SettingsEnv): boolean {
  return def.available?.(env) ?? true;
}

/** The parts shown inside a tab (`within`), sorted by order, available only. */
export function settingsParts(tab: SettingsSectionId, env: SettingsEnv): SettingsSectionDef[] {
  return [...registry.values()]
    .filter((def) => def.within === tab && ownPaneAvailable(def, env))
    .sort((a, b) => a.order - b.order);
}

/**
 * The tabs, sorted by order: a section that is not a part, shown when it is available or
 * when any of its parts is (Your AI app alone still shows the AI tab).
 */
export function settingsSections(env: SettingsEnv): SettingsSectionDef[] {
  return [...registry.values()]
    .filter((def) => def.within === undefined && (ownPaneAvailable(def, env) || settingsParts(def.id, env).length > 0))
    .sort((a, b) => a.order - b.order);
}

/** A deep link's tab and part: a part's id opens its tab at the part; anything else is a tab id. */
export function settingsTarget(requested: string | undefined): { tab?: SettingsSectionId; part?: SettingsSectionId } {
  const def = requested === undefined ? undefined : registry.get(requested);
  if (def?.within !== undefined) return { tab: def.within, part: def.id };
  return { tab: requested };
}

/** Every available def with an Effect: tabs' own and parts' (a part's Effect applies app-wide too). */
export function settingsEffects(env: SettingsEnv): SettingsSectionDef[] {
  return [...registry.values()].filter((def) => def.Effect !== undefined && ownPaneAvailable(def, env));
}

function snapshot(env: SettingsEnv): readonly SettingsSectionDef[] {
  let list = snapshots.get(env.desktop);
  if (!list) {
    list = settingsSections(env);
    snapshots.set(env.desktop, list);
  }
  return list;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Re-renders when a section registers, so an entry point never depends on import order. */
export function useSettingsSections(env: SettingsEnv): readonly SettingsSectionDef[] {
  const read = () => snapshot(env);
  return useSyncExternalStore(subscribe, read, read);
}
