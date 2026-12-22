import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@/registry';
import { createMcqQuestion } from '@/model/factories';
import { createWorksheetFrom } from '@/model/newWorksheet';
import { bi } from '@/model/text';
import type { Worksheet } from '@/model/types';
import { settingsOf } from '@/model/worksheetSettings';
import { listSettings, openSettings, SAVED_SETTINGS, saveSettings, setDefaultSettings } from '@/settings/savedSettings';
import { appSettings } from '@/settings/store';
import type { NoticeInput } from '@/store/notices';
import { useWorksheetStore } from '@/store/worksheetStore';
import { memoryStorage } from '@/test/memoryStorage';
import { applyToOpenWorksheet, deleteWithUndo, saveOpenWorksheet, updateFromOpenWorksheet } from './settingsActions';

const initial = useWorksheetStore.getState();
const section = () => appSettings.read(SAVED_SETTINGS);
const only = () => listSettings(section())[0];
const opened = () => ({ entry: only(), settings: openSettings(section(), only())! });
const paper = () => useWorksheetStore.getState().worksheet;

const question = createMcqQuestion();
const OPEN: Worksheet = {
  ...createWorksheetFrom({ documentType: 'classroom', name: 'S5 Supply quiz' }),
  title: bi('Supply quiz', ''),
  questions: [question],
  flow: [{ type: 'question', id: question.id }],
};
const SAVED: Worksheet = {
  ...createWorksheetFrom({ documentType: 'classroom', name: 'S5 Demand quiz' }),
  fonts: { latin: 'Arial', eastAsia: 'Microsoft JhengHei' },
  lineSpacing: 1.5,
};

let last: NoticeInput;
const notify = (input: NoticeInput) => (last = input);
const undo = () => last.actions![0];

beforeEach(() => {
  vi.stubGlobal('window', { localStorage: memoryStorage() });
  appSettings.reset(SAVED_SETTINGS);
  useWorksheetStore.setState({ ...initial, worksheet: OPEN, readOnly: false }, true);
  return () => {
    appSettings.reset(SAVED_SETTINGS);
    useWorksheetStore.setState(initial, true);
    vi.unstubAllGlobals();
  };
});

describe('Setup → Saved settings', () => {
  it('saves the open worksheet’s settings and leaves the worksheet alone', () => {
    expect(saveOpenWorksheet('S5 quiz', notify)).toBe(true);
    expect(only().name).toBe('S5 quiz');
    expect(last.tone).toBe('success');
    expect(paper()).toBe(OPEN);
  });

  it('applies a set in one step, questions and title kept, with an Undo until the next edit', () => {
    saveSettings('S5 quiz', settingsOf(SAVED), 'en');
    applyToOpenWorksheet(opened(), {}, notify);
    expect(paper()).toMatchObject({ lineSpacing: 1.5, fonts: SAVED.fonts, title: OPEN.title, name: OPEN.name, questions: OPEN.questions });
    expect(undo().live!()).toBe(true);
    undo().run();
    expect(paper().lineSpacing).toBeUndefined();

    applyToOpenWorksheet(opened(), {}, notify);
    useWorksheetStore.getState().updateWorksheet({ lineSpacing: 2 });
    expect(undo().live!()).toBe(false);
    undo().run();
    expect(paper().lineSpacing).toBe(2);
  });

  it('editing the worksheet after applying never changes the set', () => {
    saveSettings('S5 quiz', settingsOf(SAVED), 'en');
    const before = JSON.stringify(section());
    applyToOpenWorksheet(opened(), {}, notify);
    useWorksheetStore.getState().updateWorksheet({ lineSpacing: 2, header: { ...paper().header!, rule: true } });
    expect(JSON.stringify(section())).toBe(before);
  });

  it('does nothing to a read-only worksheet', () => {
    saveSettings('S5 quiz', settingsOf(SAVED), 'en');
    useWorksheetStore.setState({ readOnly: true });
    applyToOpenWorksheet(opened(), {}, notify);
    expect(paper()).toBe(OPEN);
  });

  it('Update takes this worksheet’s settings, keeps the name, and can be undone', () => {
    saveSettings('S5 quiz', settingsOf(SAVED), 'en');
    const { id } = only();
    updateFromOpenWorksheet(id, notify);
    expect(opened().settings.values.lineSpacing).toBeUndefined();
    expect(only().name).toBe('S5 quiz');
    undo().run();
    expect(opened().settings.values.lineSpacing).toBe(1.5);
  });

  it('Delete can be undone, the default with it', () => {
    saveSettings('S5 quiz', settingsOf(SAVED), 'en');
    const { id } = only();
    setDefaultSettings(id);
    deleteWithUndo(id, notify);
    expect(listSettings(section())).toHaveLength(0);
    expect(section().defaultId).toBe('');
    undo().run();
    expect(only().id).toBe(id);
    expect(section().defaultId).toBe(id);
  });
});
