import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@/registry';
import { createWorksheetFrom } from '@/model/newWorksheet';
import { bi } from '@/model/text';
import type { Worksheet } from '@/model/types';
import { sameSettings, settingsOf, worksheetFromSettings } from '@/model/worksheetSettings';
import {
  backupSettings,
  declineOffer,
  defaultSettings,
  listSettings,
  matchingSettings,
  MAX_SAVED_SETTINGS,
  openSettings,
  removeSettings,
  renameSettings,
  restoreSettings,
  SAVED_SETTINGS,
  saveSettings,
  setDefaultSettings,
  setSettingsOffer,
  shouldOffer,
  updateSettings,
  type SaveResult,
} from './savedSettings';
import { createSettingsStore, type SettingsStore } from './store';
import { WATERMARK_SETTINGS } from './watermarks';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const OTHER_PNG = 'data:image/png;base64,iVBORw0KGgoAAAA=';

/** localStorage as the browser gives it, with a quota. */
function fakeStorage(quota = Infinity) {
  const data: Record<string, string> = {};
  return {
    data,
    getItem: (key: string) => data[key] ?? null,
    setItem: (key: string, value: string) => {
      if (value.length > quota) throw new Error('QuotaExceededError');
      data[key] = value;
    },
  };
}

let storage: ReturnType<typeof fakeStorage>;
let store: SettingsStore;
const launch = () => createSettingsStore(() => storage, { desktop: true });
const use = (next: ReturnType<typeof fakeStorage>) => {
  storage = next;
  vi.stubGlobal('window', { localStorage: storage });
  store = launch();
};
beforeEach(() => {
  use(fakeStorage());
  return () => vi.unstubAllGlobals();
});

const quiz = (patch: Partial<Worksheet> = {}): Worksheet => ({
  ...createWorksheetFrom({ documentType: 'classroom', name: 'S5 Quiz 3 Demand' }),
  watermark: { on: true, src: PNG, widthPx: 200, heightPx: 100, name: 'Crest', libraryId: 'wm-1' },
  lineSpacing: 1.15,
  ...patch,
});
const section = () => store.read(SAVED_SETTINGS);
const saved = (result: SaveResult) => {
  if (!result.ok) throw new Error(result.reason);
  return result.entry;
};
const save = (name: string, paper = quiz()) => saved(saveSettings(name, settingsOf(paper), 'bilingual', store));

describe('saving', () => {
  it('a set survives a relaunch, with its name, language and settings', () => {
    const entry = save('  S5 quiz ');
    store = launch();
    const [again] = listSettings(section());
    expect(again).toMatchObject({ id: entry.id, name: 'S5 quiz', language: 'bilingual' });
    expect(sameSettings(openSettings(section(), again)!, settingsOf(quiz()))).toBe(true);
  });

  it('a set keeps its watermark when the saved watermark is deleted', () => {
    store.write(WATERMARK_SETTINGS, { library: [{ id: 'wm-1', name: 'Crest', kind: 'image', src: PNG, widthPx: 200, heightPx: 100, createdAt: '' }] });
    const entry = save('S5 quiz');
    store.write(WATERMARK_SETTINGS, { library: [], lastUsedId: '' });
    store = launch();
    const paper = worksheetFromSettings(openSettings(section(), section().sets[entry.id])!);
    expect(paper.watermark).toMatchObject({ on: true, src: PNG });
  });

  it('a lost picture costs the watermark, never the set', () => {
    const entry = save('S5 quiz');
    store.write(SAVED_SETTINGS, { pictures: {} });
    const settings = openSettings(section(), section().sets[entry.id])!;
    expect(settings.values.watermark).toBeUndefined();
    expect(settings.values.lineSpacing).toBe(1.15);
  });

  it('one picture is stored once however many sets use it, and goes with the last of them', () => {
    const a = save('A');
    const b = save('B', quiz({ lineSpacing: 2 }));
    expect(Object.values(section().pictures)).toEqual([PNG]);
    removeSettings(a.id, store);
    expect(Object.values(section().pictures)).toEqual([PNG]);
    removeSettings(b.id, store);
    expect(section().pictures).toEqual({});
  });

  it('says when it did not fit, and leaves what was there', () => {
    const first = save('First');
    use(Object.assign(fakeStorage(storage.data[SAVED_SETTINGS.storageKey].length + 50), { data: storage.data }));
    storage.getItem = (key) => storage.data[key] ?? null;
    const result = saveSettings('Second', settingsOf(quiz({ lineSpacing: 2 })), 'en', store);
    expect(result).toEqual({ ok: false, reason: 'storage' });
    expect(listSettings(section()).map((entry) => entry.id)).toEqual([first.id]);
    expect(listSettings(launch().read(SAVED_SETTINGS)).map((entry) => entry.id)).toEqual([first.id]);
  });

  it('stops at the limit', () => {
    for (let n = 0; n < MAX_SAVED_SETTINGS; n += 1) save(`Set ${n}`);
    expect(saveSettings('One more', settingsOf(quiz()), 'en', store)).toEqual({ ok: false, reason: 'full' });
  });
});

describe('managing', () => {
  it('renames without touching the settings, and never to nothing', () => {
    const entry = save('Old');
    renameSettings(entry.id, 'New', store);
    renameSettings(entry.id, '   ', store);
    expect(section().sets[entry.id]).toEqual({ ...entry, name: 'New' });
  });

  it('Update replaces the settings and keeps the name and the default; undo puts the old ones back', () => {
    const entry = save('S5 quiz');
    setDefaultSettings(entry.id, store);
    const backup = backupSettings(entry.id, store)!;
    const next = quiz({ lineSpacing: 2, watermark: { on: true, src: OTHER_PNG, widthPx: 10, heightPx: 10 } });
    saved(updateSettings(entry.id, settingsOf(next), 'zh', store));
    expect(section().sets[entry.id]).toMatchObject({ name: 'S5 quiz', language: 'zh' });
    expect(sameSettings(openSettings(section(), section().sets[entry.id])!, settingsOf(next))).toBe(true);
    expect(defaultSettings(section())?.id).toBe(entry.id);
    expect(Object.values(section().pictures)).toEqual([OTHER_PNG]);

    restoreSettings(backup, store);
    expect(sameSettings(openSettings(section(), section().sets[entry.id])!, settingsOf(quiz()))).toBe(true);
    expect(Object.values(section().pictures)).toEqual([PNG]);
  });

  it('deleting the default leaves none; undo makes it the default again', () => {
    const entry = save('S5 quiz');
    setDefaultSettings(entry.id, store);
    const backup = backupSettings(entry.id, store)!;
    removeSettings(entry.id, store);
    expect(section()).toMatchObject({ sets: {}, defaultId: '' });
    expect(defaultSettings(section())).toBeUndefined();
    restoreSettings(backup, store);
    expect(defaultSettings(section())).toEqual(entry);
  });

  it('changing a worksheet made from a set never changes the set', () => {
    const entry = save('S5 quiz');
    const before = storage.data[SAVED_SETTINGS.storageKey];
    const paper = worksheetFromSettings(openSettings(section(), entry)!);
    paper.pageSetup!.margins.top = 1;
    paper.watermark!.on = false;
    paper.footer!.bands = [];
    expect(JSON.stringify(section().sets[entry.id])).toBe(JSON.stringify(entry));
    expect(storage.data[SAVED_SETTINGS.storageKey]).toBe(before);
  });
});

describe('what this build cannot read', () => {
  it('is left out of the list, never hides another set, and is written back untouched', () => {
    const entry = save('Good');
    const raw = JSON.parse(storage.data[SAVED_SETTINGS.storageKey]);
    const newer = { ...entry, id: 'newer', stored: { ...entry.stored, doc: { ...entry.stored.doc, schemaVersion: 99 } } };
    raw.sets = { ...raw.sets, newer, broken: { id: 'broken', stored: 7 } };
    storage.data[SAVED_SETTINGS.storageKey] = JSON.stringify(raw);
    store = launch();
    expect(listSettings(section()).map((one) => one.id)).toEqual([entry.id]);
    // Deleting the last set we can read keeps the picture the newer one may need.
    renameSettings(entry.id, 'Renamed', store);
    const after = JSON.parse(storage.data[SAVED_SETTINGS.storageKey]);
    expect(after.sets).toMatchObject({ newer, broken: { id: 'broken', stored: 7 }, [entry.id]: { name: 'Renamed' } });
  });

  it('keeps a field a newer build added to a set, through a rename', () => {
    const entry = save('S5 quiz');
    const raw = JSON.parse(storage.data[SAVED_SETTINGS.storageKey]);
    raw.sets[entry.id].colour = 'teal';
    storage.data[SAVED_SETTINGS.storageKey] = JSON.stringify(raw);
    store = launch();
    renameSettings(entry.id, 'S6 quiz', store);
    expect(JSON.parse(storage.data[SAVED_SETTINGS.storageKey]).sets[entry.id]).toMatchObject({ name: 'S6 quiz', colour: 'teal' });
  });
});

describe('the offer after an export', () => {
  it('is made for settings nobody saved', () => expect(shouldOffer(section(), settingsOf(quiz()))).toBe(true));

  it('is not made for a worksheet nobody set up', () => {
    expect(shouldOffer(section(), settingsOf(createWorksheetFrom({ documentType: 'classroom', name: 'Demand' })))).toBe(false);
  });

  it('is not made when a saved set matches, on any topic; it is again once a setting changes', () => {
    const header = (words: string): Partial<Worksheet> => ({
      header: { enabled: true, bands: [{ id: 'b', zones: { left: [{ kind: 'text', id: 'f', text: bi(words, '') }], center: [], right: [] } }] },
    });
    const entry = save('S5 quiz', quiz(header('Quiz 3: Demand')));
    expect(matchingSettings(section(), settingsOf(quiz(header('Quiz 4: Supply'))))?.id).toBe(entry.id);
    expect(shouldOffer(section(), settingsOf(quiz(header('Quiz 4: Supply'))))).toBe(false);
    expect(shouldOffer(section(), settingsOf(quiz({ ...header('Quiz 4: Supply'), lineSpacing: 2 })))).toBe(true);
  });

  it('is not made again for settings it was closed on, nor at all once turned off', () => {
    declineOffer(settingsOf(quiz()), store);
    expect(shouldOffer(section(), settingsOf(quiz()))).toBe(false);
    const other = settingsOf(quiz({ lineSpacing: 2 }));
    expect(shouldOffer(section(), other)).toBe(true);
    setSettingsOffer(false, store);
    expect(shouldOffer(section(), other)).toBe(false);
    setSettingsOffer(true, store);
    expect(shouldOffer(section(), other)).toBe(true);
  });
});
