import JSZip from 'jszip';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/registry';
import { useNoticeStore, notify } from '@/store/notices';
import { useWorksheetStore } from '@/store/worksheetStore';
import { buildAcceptanceWorksheet } from '@/test/fixtures';
import { buildDevReport, DEV_REPORT_FORMAT, logLine, type DevReportInput } from './files';
import { zipDevReport } from './exportDevReport';
import { installDevLog } from './install';
import { createActionLog, devLog, recordDev, REPEAT_MS, summarise } from './log';
import { editorStateOf, liveSettings, picturesIn, scrubDocument, type Environment } from './snapshot';

const KEY = 'AIzaSyD-THIS-IS-A-FAKE-KEY-0123456789abc';
const PICTURE = `data:image/png;base64,${'iVBORw0KGgo'.repeat(200)}`;

describe('the action log', () => {
  it('keeps the last `cap` lines, oldest dropped first', () => {
    let t = 0;
    const log = createActionLog({ cap: 3, now: () => (t += REPEAT_MS + 1) });
    for (const name of ['a', 'b', 'c', 'd']) log.push('command', name);
    expect(log.list().map((e) => e.name)).toEqual(['b', 'c', 'd']);
  });

  it('folds an action repeated within REPEAT_MS into one counted line, keeping the latest detail', () => {
    let t = 0;
    const log = createActionLog({ now: () => (t += 100) });
    log.push('action', 'applyEdit', 'one');
    log.push('action', 'applyEdit', 'two');
    log.push('action', 'applyEdit', 'three');
    log.push('action', 'select', 'q1');
    t += REPEAT_MS * 2;
    log.push('action', 'select', 'q2');
    const lines = log.list();
    expect(lines.map((e) => [e.name, e.count ?? 1, e.detail])).toEqual([
      ['applyEdit', 3, 'three'],
      ['select', 1, 'q1'],
      ['select', 1, 'q2'],
    ]);
    // Errors never fold: each is its own line.
    log.push('error', 'x', 'boom');
    log.push('error', 'x', 'boom');
    expect(log.list().filter((e) => e.kind === 'error')).toHaveLength(2);
  });

  it('scrubs key-shaped text and cuts long details', () => {
    const log = createActionLog();
    log.push('notice', 'n', `failed with ${KEY}`);
    log.push('action', 'a', 'x'.repeat(1000));
    const [notice, action] = log.list();
    expect(notice.detail).not.toContain(KEY);
    expect(notice.detail).toContain('[redacted]');
    expect(action.detail!.length).toBeLessThanOrEqual(240);
  });

  it('summarises values shortly: strings cut, pictures named, objects by their first fields', () => {
    expect(summarise('x'.repeat(100))).toMatch(/^"x+…"$/);
    expect(summarise(PICTURE)).toMatch(/^\[data \d+ KB\]$/);
    expect(summarise({ answerColor: 'C00000' })).toBe('{answerColor: "C00000"}');
    expect(summarise({ a: { b: { c: 1 } } })).toBe('{a: {b: {…}}}');
    expect(summarise([1, 2, 3, 4])).toBe('[4]');
    expect(summarise(() => 1)).toBe('ƒ');
    expect(summarise(new Error('nope'))).toBe('Error: nope');
  });

  it('records nothing until the log is installed', () => {
    const before = devLog().list().length;
    recordDev('command', 'more:save');
    expect(devLog().list()).toHaveLength(before);
  });
});

describe('installDevLog', () => {
  let undo: (() => void) | undefined;
  afterEach(() => {
    undo?.();
    undo = undefined;
  });

  it('logs store actions by name (only the outermost), errors, notices and commands, and puts everything back', () => {
    useWorksheetStore.setState({ worksheet: buildAcceptanceWorksheet(), readOnly: false });
    const originalSelect = useWorksheetStore.getState().select;
    const originalError = console.error;
    const seen: unknown[] = [];
    console.error = (...args: unknown[]) => void seen.push(args);
    try {
      undo = installDevLog();
      devLog().clear();
      const store = useWorksheetStore.getState();
      const id = store.worksheet.questions[0].id;
      store.select(id);
      // updateWorksheet commits inside: still one line.
      store.updateWorksheet({ answerColor: 'C00000' });
      recordDev('command', 'more:save');
      console.error('render failed', new Error('bad table'));
      notify({ tone: 'error', body: 'The export could not be saved.' });

      const lines = devLog().list();
      expect(lines.map((e) => `${e.kind} ${e.name}`)).toEqual([
        'action select',
        'action updateWorksheet',
        'command more:save',
        'error console.error',
        expect.stringMatching(/^notice /),
      ]);
      expect(lines[0].detail).toBe(JSON.stringify(id));
      expect(lines[1].detail).toBe('{answerColor: "C00000"}');
      expect(lines[3].detail).toContain('bad table');
      expect(lines[4].detail).toBe('error: The export could not be saved.');
      // The app's console still gets the call.
      expect(seen).toHaveLength(1);
      // And the action did what it does.
      expect(useWorksheetStore.getState().selectedQuestionId).toBe(id);
      expect(useWorksheetStore.getState().worksheet.answerColor).toBe('C00000');
    } finally {
      undo?.();
      undo = undefined;
      console.error = originalError;
      useNoticeStore.setState({ notices: [] });
    }
    expect(useWorksheetStore.getState().select).toBe(originalSelect);
    expect(console.error).toBe(originalError);
  });

  it('an action that throws is logged and still throws', () => {
    const boom = () => {
      throw new Error('broken action');
    };
    useWorksheetStore.setState({ removeQuestion: boom } as never);
    undo = installDevLog();
    devLog().clear();
    expect(() => useWorksheetStore.getState().removeQuestion('q')).toThrow('broken action');
    expect(devLog().list().map((e) => `${e.kind} ${e.name}`)).toEqual(['action removeQuestion', 'error action removeQuestion']);
  });
});

describe('what the export takes from the editor', () => {
  it('names pictures by fingerprint, keeps content fields called key, scrubs key-shaped text', () => {
    const doc = { picture: PICTURE, svg: 'data:image/svg+xml;utf8,<svg/>', key: [{ label: 'A' }], text: `paste ${KEY}`, n: 3 };
    const out = scrubDocument<Record<string, unknown>>(doc);
    expect(out.picture).toMatch(/^\[picture [^,]+, \d+ KB\]$/);
    expect(out.svg).toMatch(/^\[picture /);
    expect(out.key).toEqual([{ label: 'A' }]);
    expect(out.text).toBe('paste [redacted]');
    expect(out.n).toBe(3);
    expect(picturesIn(out)).toBe(2);
  });

  it('reads the state that matters: view, selection, history, rendering settings', () => {
    const worksheet = { ...buildAcceptanceWorksheet(), answerColor: 'C00000' };
    useWorksheetStore.setState({ worksheet, readOnly: false, selectedQuestionId: worksheet.questions[1].id, past: [worksheet], future: [] });
    const state = editorStateOf(useWorksheetStore.getState());
    expect(state.selection.selectedQuestionIndex).toBe(2);
    expect(state.history).toEqual({ undo: 1, redo: 0 });
    expect(state.rendering.answerColor).toBe('C00000');
    expect(state.rendering.answerColourResolved).toBe('#C00000');
    expect(state.rendering).not.toHaveProperty('questions');
    expect(state.rendering).not.toHaveProperty('title');
    expect(state.title).not.toContain('[object Object]');
    expect(state.counts.questions).toBe(worksheet.questions.length);
  });

  it("takes this computer's settings, never a secret or the bank cart", () => {
    const data = new Map<string, string>([
      ['econgen.settings.language', JSON.stringify({ ui: 'zh-HK' })],
      ['econgen.settings.ai', JSON.stringify({ provider: 'gemini', apiKey: KEY })],
      ['econgen.secret.ai:gemini', KEY],
      ['econgen.bankCart', '[1,2]'],
      ['econ-worksheet:abc', '{}'],
      ['econgen.rulerOpen', 'true'],
    ]);
    const keys = [...data.keys()];
    const settings = liveSettings({ length: keys.length, key: (i) => keys[i] ?? null, getItem: (k) => data.get(k) ?? null });
    expect(Object.keys(settings).sort()).toEqual(['rulerOpen', 'settings.ai', 'settings.language']);
    expect(JSON.stringify(settings)).not.toContain(KEY);
    expect(settings['settings.language']).toEqual({ ui: 'zh-HK' });
  });
});

const ENV: Environment = {
  app: 'Econ Worksheet editor',
  version: '0.10.1',
  build: 'abc1234567',
  channel: 'develop',
  platform: 'desktop',
  system: 'macOS',
  userAgent: 'test',
  window: { width: 1440, height: 900, devicePixelRatio: 2 },
  uiLanguage: 'en',
};

function input(extra: Partial<DevReportInput> = {}): DevReportInput {
  const worksheet = { ...buildAcceptanceWorksheet(), answerColor: 'C00000' };
  useWorksheetStore.setState({ worksheet, readOnly: false, selectedQuestionId: undefined, past: [], future: [] });
  const log = createActionLog();
  log.push('action', 'updateWorksheet', '{answerColor: "C00000"}');
  log.push('error', 'console.error', 'TypeError: x is undefined\n    at Table (Table.tsx:12)');
  return {
    exportedAt: '2026-11-30T10:15:00.000Z',
    note: 'The answer table is not in the answer colour.',
    environment: ENV,
    state: editorStateOf(useWorksheetStore.getState()),
    dom: { dialogs: [], pages: 2, paperAnswerColour: '#4A30C2', scroll: { x: 0, y: 0 } },
    settings: {},
    log: log.list(),
    logStartedAt: log.startedAt,
    worksheet: scrubDocument({ ...worksheet, logo: PICTURE }),
    ...extra,
  };
}

describe('the export files', () => {
  it('holds HOW-TO-READ, index, log, worksheet and raw.json; the saved copy only when it differs', () => {
    const same = input();
    const built = buildDevReport({ ...same, saved: same.worksheet });
    expect([...built.files.keys()]).toEqual(['HOW-TO-READ.md', 'index.md', 'log.md', 'worksheet.json', 'raw.json']);
    expect(built.folder).toBe('editor-troubleshoot-2026-11-30-1015');
    expect(built.problems).toBe(1);

    const differs = buildDevReport({ ...same, saved: { ...(same.worksheet as object), answerColor: undefined } });
    expect([...differs.files.keys()]).toContain('worksheet-saved.json');
    expect(differs.files.get('HOW-TO-READ.md')).toContain('worksheet-saved.json');
  });

  it('puts the note first, names the answer-colour mismatch, lists the problems', () => {
    const index = buildDevReport(input()).files.get('index.md')!;
    expect(index.indexOf('The answer table is not in the answer colour.')).toBeLessThan(index.indexOf('## Build and device'));
    expect(index).toContain('Answer colour: document C00000, should draw #C00000, page computes #4A30C2');
    expect(index).toContain('## Errors and warnings (1)');
    expect(index).toContain('build `abc1234567`');
  });

  it('raw.json carries everything, with no picture data and no key', () => {
    const built = buildDevReport(input({ note: `my key was ${KEY}`.replace(KEY, '[redacted]') }));
    const raw = JSON.parse(built.files.get('raw.json')!);
    expect(raw.format).toBe(DEV_REPORT_FORMAT);
    expect(raw.log.entries).toHaveLength(2);
    expect(raw.saved).toBe('unavailable');
    for (const text of built.files.values()) {
      expect(text).not.toMatch(/data:image\/png;base64/);
      expect(text).not.toContain(KEY);
    }
  });

  it('prints a log line with its time, count and indented stack', () => {
    expect(logLine({ t: 12345, at: '', kind: 'action', name: 'applyEdit', count: 14, detail: 'q1' })).toBe('+12.3s action applyEdit ×14 — q1');
    expect(logLine({ t: 0, at: '', kind: 'error', name: 'window', detail: 'Error: a\n  at b' })).toBe('+0.0s error window — \n    Error: a\n      at b');
  });

  it('zips under one folder, the screenshot beside the files when attached', async () => {
    const built = buildDevReport(input({ screenshot: { width: 2, height: 1, kb: 1 } }));
    const png = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
    const zip = await JSZip.loadAsync(await zipDevReport(built, { png, width: 2, height: 1 }));
    const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
    expect(names.sort()).toEqual(
      ['HOW-TO-READ.md', 'index.md', 'log.md', 'raw.json', 'screenshot.png', 'worksheet.json'].map((n) => `${built.folder}/${n}`).sort(),
    );
    expect(await zip.file(`${built.folder}/HOW-TO-READ.md`)!.async('string')).toContain('screenshot.png');
  });
});

describe('only in a develop build', () => {
  it('⌘K offers Export for troubleshooting only where the studio review tools show', async () => {
    const { buildCommands } = await import('@/components/editor/commands');
    const ids = () => buildCommands({ worksheet: useWorksheetStore.getState().worksheet, readOnly: false, labelFor: () => 'Q1' }).map((c) => c.id);
    expect(ids()).not.toContain('more:devReport');
    const store = new Map([['econgen.studioReview.web', '1']]);
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => store.get(k) ?? null } });
    try {
      expect(ids()).toContain('more:devReport');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
