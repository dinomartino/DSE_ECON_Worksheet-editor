import {
  isLanguageMode,
  isUntouchedSettings,
  readSettings,
  sameSettings,
  settingsFingerprint,
  storeSettings,
  type StoredSettings,
  type WorksheetSettings,
} from '@/model/worksheetSettings';
import type { LanguageMode } from '@/model/types';
import { appSettings, type SettingsStore } from './store';
import type { FieldValidator, SettingsSchema } from './types';
import { bool, text } from './validators';

/**
 * The teacher's saved worksheet settings (k-0998, user u-l0y9): named sets of a paper's look
 * (`model/worksheetSettings.ts`), picked in New worksheet and managed in Setup → Saved settings.
 *
 * Kept as the saved watermarks are (`settings/watermarks.ts`): in the app's settings on this
 * computer, never in a document, a backup or the encrypted cloud (which syncs papers only). A
 * paper takes a copy, so renaming, updating or deleting a set never changes a paper.
 *
 * **A set owns its watermark picture**, so deleting it under Settings → Watermarks changes
 * nothing here. The pictures sit beside the sets, one copy each however many sets use it
 * (`pictures`), because the browser's storage is small.
 *
 * **Nothing unreadable is thrown away**: `sets` is a record, whose entries this build cannot
 * read (damaged, or saved by a newer build) are left out of the list and written back as they
 * are (`store.ts:keepUnreadable`), and one never hides another.
 */

export interface SavedSettings {
  id: string;
  /** The teacher's name for it ("S5 quiz"). */
  name: string;
  /** The language the paper was shown in; New worksheet starts with it. */
  language: LanguageMode;
  createdAt: string;
  updatedAt: string;
  stored: StoredSettings;
}

export interface SavedSettingsSection {
  sets: Record<string, SavedSettings>;
  /** Watermark pictures by key (`pictureKey`); a stored watermark's `src` names one. */
  pictures: Record<string, string>;
  /** The set New worksheet starts on; '' = none. */
  defaultId: string;
  /** Offer to save a paper's settings after an export. */
  offer: boolean;
  /** Settings the teacher closed the offer on, so the same ones are not offered again. */
  declined: string[];
}

export const MAX_SAVED_SETTINGS = 30;
export const SETTINGS_NAME_MAX = 80;
const MAX_DECLINED = 50;
const PICTURE_REF = 'picture:';
const PICTURE_URL = /^data:image\/(png|jpe?g);base64,/i;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** One entry, kept whole: fields a newer build added stay when this one renames it. */
export const savedSettingsEntry: FieldValidator<SavedSettings> = (raw) => {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id) return undefined;
  // The picture is checked when the set is opened, so a lost one costs the watermark, not the set.
  if (!readSettings(raw.stored)) return undefined;
  return {
    ...raw,
    id: raw.id,
    name: typeof raw.name === 'string' ? raw.name.slice(0, SETTINGS_NAME_MAX) : '',
    language: isLanguageMode(raw.language) ? raw.language : 'en',
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    stored: raw.stored as StoredSettings,
  };
};

/** Every valid entry of a record, each judged alone. */
const recordOfAny =
  <V>(value: (raw: unknown, key: string) => V | undefined): FieldValidator<Record<string, V>> =>
  (raw) => {
    if (!isRecord(raw)) return undefined;
    const out: Record<string, V> = {};
    for (const [key, entry] of Object.entries(raw)) {
      const valid = value(entry, key);
      if (valid !== undefined) out[key] = valid;
    }
    return out;
  };

export const SAVED_SETTINGS: SettingsSchema<SavedSettingsSection> = {
  section: 'savedSettings',
  version: 1,
  storageKey: 'econgen.settings.savedSettings',
  defaults: () => ({ sets: {}, pictures: {}, defaultId: '', offer: true, declined: [] }),
  fields: {
    sets: recordOfAny((raw, key) => {
      const entry = savedSettingsEntry(raw);
      return entry?.id === key ? entry : undefined;
    }),
    pictures: recordOfAny((raw) => (typeof raw === 'string' && PICTURE_URL.test(raw) ? raw : undefined)),
    defaultId: text(200),
    offer: bool,
    declined: (raw) => (Array.isArray(raw) ? raw.filter((one): one is string => typeof one === 'string') : undefined),
  },
};

/* ---------------------------------------------------------------- reading */

/** Oldest first, as they were saved. */
export function listSettings(section: SavedSettingsSection): SavedSettings[] {
  return Object.values(section.sets).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

export function defaultSettings(section: SavedSettingsSection): SavedSettings | undefined {
  return section.sets[section.defaultId];
}

/** The set ready to put on a paper, its watermark's picture back in place (left out when it is gone). */
export function openSettings(section: SavedSettingsSection, entry: SavedSettings): WorksheetSettings | undefined {
  const mark = entry.stored.doc.watermark;
  let doc = entry.stored.doc;
  if (isRecord(mark) && typeof mark.src === 'string' && mark.src.startsWith(PICTURE_REF)) {
    const src = section.pictures[mark.src.slice(PICTURE_REF.length)];
    doc = { ...doc, watermark: src ? { ...mark, src } : undefined };
  }
  return readSettings({ ...entry.stored, doc });
}

/** 53-bit string hash (cyrb53), in base 36. Names a picture and a declined offer; not a secret. */
function hash53(value: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

const pictureKey = (src: string) => `${hash53(src)}-${src.length.toString(36)}`;

/** The set this paper's settings already match, if any. */
export function matchingSettings(section: SavedSettingsSection, current: WorksheetSettings): SavedSettings | undefined {
  return listSettings(section).find((entry) => {
    const saved = openSettings(section, entry);
    return saved !== undefined && sameSettings(current, saved);
  });
}

/* ---------------------------------------------------------------- changing */

export type SaveResult = { ok: true; entry: SavedSettings } | { ok: false; reason: 'full' | 'storage' };

const cleanName = (name: string) => name.trim().slice(0, SETTINGS_NAME_MAX);
const newSettingsId = () =>
  `ws-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : hash53(`${Date.now()}${Math.random()}`)}`;

/** The stored form, its picture moved beside the sets. */
function pack(settings: WorksheetSettings): { stored: StoredSettings; pictures: Record<string, string> } {
  const stored = storeSettings(settings);
  const src = settings.values.watermark?.src;
  if (!src) return { stored, pictures: {} };
  const key = pictureKey(src);
  const mark = stored.doc.watermark as Record<string, unknown>;
  return {
    stored: { ...stored, doc: { ...stored.doc, watermark: { ...mark, src: `${PICTURE_REF}${key}` } } },
    pictures: { [key]: src },
  };
}

const pictureOf = ({ stored }: SavedSettings): string | undefined => {
  const mark = stored.doc.watermark;
  return isRecord(mark) && typeof mark.src === 'string' ? mark.src.slice(PICTURE_REF.length) : undefined;
};

/**
 * `pictures` without the one `gone` used, unless another set still does. Only that one: a
 * picture no set here names may belong to a set this build cannot read.
 */
function withoutUnused(
  pictures: Record<string, string>,
  gone: SavedSettings,
  sets: Record<string, SavedSettings>,
): Record<string, string> {
  const key = pictureOf(gone);
  if (key === undefined || Object.values(sets).some((entry) => pictureOf(entry) === key)) return pictures;
  const { [key]: _gone, ...rest } = pictures;
  void _gone;
  return rest;
}

/**
 * Write the section, and check the browser really kept it: a full quota keeps a write in
 * memory only, and a set that is gone on the next launch is worse than one not saved. Then
 * everything is put back as it was.
 */
function writeChecked(store: SettingsStore, patch: Partial<SavedSettingsSection>, kept: string): boolean {
  const before = store.read(SAVED_SETTINGS);
  store.write(SAVED_SETTINGS, patch);
  let written = false;
  try {
    written = window.localStorage.getItem(SAVED_SETTINGS.storageKey)?.includes(JSON.stringify(kept)) ?? false;
  } catch {
    // Blocked storage: nothing was kept.
  }
  if (!written) store.write(SAVED_SETTINGS, before);
  return written;
}

/** A timestamp no earlier write used, so `writeChecked` can tell this write from the last. */
function stamp(after?: string): string {
  const now = Date.now();
  const last = after ? Date.parse(after) : NaN;
  return new Date(Number.isFinite(last) && last >= now ? last + 1 : now).toISOString();
}

export function saveSettings(
  name: string,
  settings: WorksheetSettings,
  language: LanguageMode,
  store: SettingsStore = appSettings,
): SaveResult {
  const section = store.read(SAVED_SETTINGS);
  if (Object.keys(section.sets).length >= MAX_SAVED_SETTINGS) return { ok: false, reason: 'full' };
  const { stored, pictures } = pack(settings);
  const at = stamp();
  const entry: SavedSettings = { id: newSettingsId(), name: cleanName(name), language, createdAt: at, updatedAt: at, stored };
  const ok = writeChecked(
    store,
    { sets: { ...section.sets, [entry.id]: entry }, pictures: { ...section.pictures, ...pictures } },
    entry.id,
  );
  return ok ? { ok: true, entry } : { ok: false, reason: 'storage' };
}

/** Replace what a set holds with `settings`; its name, id and place as the default stay. */
export function updateSettings(
  id: string,
  settings: WorksheetSettings,
  language: LanguageMode,
  store: SettingsStore = appSettings,
): SaveResult {
  const section = store.read(SAVED_SETTINGS);
  const old = section.sets[id];
  if (!old) return { ok: false, reason: 'storage' };
  const { stored, pictures } = pack(settings);
  const entry: SavedSettings = { ...old, language, updatedAt: stamp(old.updatedAt), stored };
  const sets = { ...section.sets, [id]: entry };
  const ok = writeChecked(store, { sets, pictures: withoutUnused({ ...section.pictures, ...pictures }, old, sets) }, entry.updatedAt);
  return ok ? { ok: true, entry } : { ok: false, reason: 'storage' };
}

export function renameSettings(id: string, name: string, store: SettingsStore = appSettings): void {
  const section = store.read(SAVED_SETTINGS);
  const old = section.sets[id];
  const next = cleanName(name);
  if (!old || !next || next === old.name) return;
  store.write(SAVED_SETTINGS, { sets: { ...section.sets, [id]: { ...old, name: next } } });
}

/** One set as it is now, to put back after an Update or a Delete (`restoreSettings`). */
export interface SettingsBackup {
  entry: SavedSettings;
  pictures: Record<string, string>;
  wasDefault: boolean;
}

export function backupSettings(id: string, store: SettingsStore = appSettings): SettingsBackup | undefined {
  const section = store.read(SAVED_SETTINGS);
  const entry = section.sets[id];
  if (!entry) return undefined;
  const key = pictureOf(entry);
  const src = key === undefined ? undefined : section.pictures[key];
  return { entry, pictures: key !== undefined && src ? { [key]: src } : {}, wasDefault: section.defaultId === id };
}

export function restoreSettings(backup: SettingsBackup, store: SettingsStore = appSettings): void {
  const section = store.read(SAVED_SETTINGS);
  const replaced = section.sets[backup.entry.id];
  const sets = { ...section.sets, [backup.entry.id]: backup.entry };
  const pictures = { ...section.pictures, ...backup.pictures };
  store.write(SAVED_SETTINGS, {
    sets,
    pictures: replaced ? withoutUnused(pictures, replaced, sets) : pictures,
    ...(backup.wasDefault ? { defaultId: backup.entry.id } : {}),
  });
}

export function removeSettings(id: string, store: SettingsStore = appSettings): void {
  const section = store.read(SAVED_SETTINGS);
  const { [id]: gone, ...sets } = section.sets;
  if (!gone) return;
  store.write(SAVED_SETTINGS, {
    sets,
    pictures: withoutUnused(section.pictures, gone, sets),
    ...(section.defaultId === id ? { defaultId: '' } : {}),
  });
}

/** The set New worksheet starts on; '' for none. */
export function setDefaultSettings(id: string, store: SettingsStore = appSettings): void {
  store.write(SAVED_SETTINGS, { defaultId: id });
}

/* ---------------------------------------------------------------- the offer after an export */

export function setSettingsOffer(offer: boolean, store: SettingsStore = appSettings): void {
  store.write(SAVED_SETTINGS, { offer });
}

const offerKey = (settings: WorksheetSettings) => hash53(settingsFingerprint(settings));

/**
 * Whether to offer saving these settings: the offer is on, there is room, something was set
 * at all, no saved set matches, and the teacher has not closed the offer on them before.
 */
export function shouldOffer(section: SavedSettingsSection, current: WorksheetSettings): boolean {
  if (!section.offer || Object.keys(section.sets).length >= MAX_SAVED_SETTINGS) return false;
  if (section.declined.includes(offerKey(current)) || isUntouchedSettings(current)) return false;
  return matchingSettings(section, current) === undefined;
}

export function declineOffer(settings: WorksheetSettings, store: SettingsStore = appSettings): void {
  const { declined } = store.read(SAVED_SETTINGS);
  const key = offerKey(settings);
  if (!declined.includes(key)) store.write(SAVED_SETTINGS, { declined: [...declined, key].slice(-MAX_DECLINED) });
}
