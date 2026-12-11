import type { LogEntry } from './log';
import { picturesIn, type DomFacts, type EditorState, type Environment } from './snapshot';

/**
 * Export for troubleshooting (u-tu9w): the files of one export, as text by path. Pure: the
 * button (`exportDevReport.ts`) gathers the inputs, adds the screenshot's bytes, and zips.
 *
 *   HOW-TO-READ.md        for the agent that reads it: layout, what each part means
 *   index.md              the note, the build, the state, the problems, the last actions
 *   log.md                the whole action log, oldest first
 *   worksheet.json        the open document (pictures by fingerprint)
 *   worksheet-saved.json  the document as stored, only when it differs from the open one
 *   raw.json              everything above in one object, for scripts
 *   screenshot.png        only when the person attached one
 *
 * English throughout (it is for agents, not teachers); the person's own note as written.
 * No keys (`redact.ts` via `snapshot.ts`), no picture data.
 */

export const DEV_REPORT_FORMAT = 'econ-editor-troubleshoot/1';

export interface DevReportInput {
  exportedAt: string;
  note: string;
  environment: Environment;
  state: EditorState;
  dom?: DomFacts;
  settings: Record<string, unknown>;
  log: readonly LogEntry[];
  logStartedAt?: string;
  /** The open document, scrubbed (`scrubDocument`). */
  worksheet: unknown;
  /** The stored document, scrubbed; undefined when it could not be read or was never saved. */
  saved?: unknown;
  screenshot?: { width: number; height: number; kb: number };
}

export interface BuiltDevReport {
  files: Map<string, string>;
  /** Lines in the log, and how many of them are errors or warnings. */
  logLines: number;
  problems: number;
  folder: string;
}

const stamp = (iso: string) => iso.slice(0, 16).replace('T', '-').replace(':', '');

const fence = (text: string, lang = '') => {
  const ticks = /```/.test(text) ? '````' : '```';
  return `${ticks}${lang}\n${text.replace(/\s+$/, '')}\n${ticks}`;
};

const quote = (text: string) =>
  text
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n');

const PROBLEM = (e: LogEntry) => e.kind === 'error' || e.kind === 'warning' || e.kind === 'export' || (e.kind === 'notice' && /^(error|warning):/.test(e.detail ?? ''));

/** One log entry as a line: `+12.3s action applyEdit ×14 — {…}`. */
export function logLine(e: LogEntry): string {
  const secs = (e.t / 1000).toFixed(1);
  const count = e.count && e.count > 1 ? ` ×${e.count}` : '';
  const detail = e.detail ? ` — ${e.detail.includes('\n') ? `\n${e.detail.replace(/^/gm, '    ')}` : e.detail}` : '';
  return `+${secs}s ${e.kind} ${e.name}${count}${detail}`;
}

const json = (value: unknown) => JSON.stringify(value, null, 2);

function howToRead(input: DevReportInput, files: readonly string[]): string {
  return `# How to read this export

An **Export for troubleshooting** from the Econ Worksheet editor (\`${DEV_REPORT_FORMAT}\`), made
in a develop build when something on a worksheet looked wrong. The person who made it wants
you to find out why. Start with their note (top of \`index.md\`), then the state, then the log.

## Files

${files.map((f) => `- \`${f}\``).join('\n')}

- \`index.md\`: the note, the build and device, the editor's state (view, selection, history),
  the settings that change how the page draws, every error/warning, the last 40 log lines.
- \`log.md\`: the whole action log, oldest first. Times are seconds since the log started
  (${input.logStartedAt ?? 'when the app opened'}). Kinds:
  - \`action\`: a worksheet-store action (\`src/store/worksheetStore.ts\`) by name with a short
    summary of its arguments; only the outermost call (an action calling \`commit\` is one line).
    \`×N\` = the same action N times in a row (typing, dragging).
  - \`command\`: a ⌘K command by id (\`src/components/editor/commands.ts\`).
  - \`menu\`: a menu item by its label (in the interface language).
  - \`error\` / \`warning\`: \`console.error\` / \`console.warn\`, window errors, unhandled
    rejections, an action that threw; with the first lines of the stack.
  - \`notice\`: every notice the app showed, \`tone: words\` (a failed export says so here).
  - \`export\`: an export that failed, with its cause.
  The log holds the last 300 lines, in memory only; it starts when the editor opens.
- \`worksheet.json\`: the open document as the editor holds it now (unsaved edits included),
  in the stored shape (\`src/model/types.ts\`, schema ${input.state.schemaVersion}; this build
  writes ${input.state.currentSchemaVersion}). Every picture is replaced by
  \`[picture <fingerprint>, <size> KB]\`: the bytes are not in the export.
  To reproduce, the document still opens once its pictures are put back or removed.
${input.saved !== undefined ? '- `worksheet-saved.json`: the document as stored, when it differs from the open one (unsaved edits, or the save failed).\n' : ''}- \`raw.json\`: all of the above in one object.
${input.screenshot ? '- `screenshot.png`: a picture of the screen the person attached on purpose.\n' : ''}
## What the state means

- \`view.mode\`: the paper language (\`en\`/\`zh\`/\`bilingual\`) and version (\`student\`/\`teacher\`);
  \`documentView\` \`paper\` or \`answerKey\` (the Marking scheme view); \`printPreview\`.
- \`selection\`: ids into \`worksheet.json\` (question, layout element, text target key,
  table cell). \`selectedQuestionIndex\` is 1-based in \`questions\`.
- \`rendering\`: every top-level worksheet field but the content lists, plus
  \`answerColourResolved\` (what the page should use). \`dom.paperAnswerColour\` is what the first
  paper page actually computes for \`--answer-colour\`; a mismatch is a rendering fault.
- \`dom\`: what was on screen: open dialogs, the focused element, pages drawn, scroll.
- \`settings\`: this computer's app settings (\`econgen.settings.*\` and a few view switches).

Nothing secret is in this export: no AI key, sign-in or token (dropped by name, and
key-shaped text is replaced by \`[redacted]\`), and no picture data unless the screenshot.
The same tool exists for the AI studio (Export for review, \`src/components/studio/review/\`).
`;
}

export function buildDevReport(input: DevReportInput): BuiltDevReport {
  const files = new Map<string, string>();
  const problems = input.log.filter(PROBLEM);
  const env = input.environment;
  const s = input.state;
  const sameAsSaved = input.saved !== undefined && json(input.saved) === json(input.worksheet);
  const savedFile = input.saved !== undefined && !sameAsSaved;
  const pictures = picturesIn(input.worksheet);

  const names = ['HOW-TO-READ.md', 'index.md', 'log.md', 'worksheet.json', ...(savedFile ? ['worksheet-saved.json'] : []), 'raw.json', ...(input.screenshot ? ['screenshot.png'] : [])];

  const index: string[] = [
    `# Troubleshooting export: ${s.title ?? s.worksheetId}`,
    '',
    `Exported ${input.exportedAt} · ${env.app} ${env.version} (${env.channel}, build ${env.build}) · ${env.platform} · ${env.system}`,
    '',
    '## What looks wrong (the person\'s note)',
    '',
    input.note.trim() ? quote(input.note.trim()) : '_No note written._',
    '',
    '## Build and device',
    '',
    `- Version ${env.version}, build \`${env.build}\`, ${env.channel} build, ${env.platform}`,
    `- ${env.system}; window ${env.window.width}×${env.window.height} @${env.window.devicePixelRatio}x${env.screen ? `, screen ${env.screen.width}×${env.screen.height}` : ''}`,
    `- Interface language ${env.uiLanguage}${env.paperLanguage ? `, paper language setting ${env.paperLanguage}` : ''}${env.timeZone ? `, ${env.timeZone}` : ''}`,
    `- User agent: \`${env.userAgent || 'unknown'}\``,
    '',
    '## The worksheet',
    '',
    `- id \`${s.worksheetId}\`, schema ${s.schemaVersion} (this build writes ${s.currentSchemaVersion})${s.readOnly ? ', **opened read-only**' : ''}`,
    `- ${s.counts.questions} questions, ${s.counts.layout} layout elements, ${s.counts.flow} flow items, ${pictures} picture(s) (by fingerprint)`,
    `- ${s.dirty ? '**Unsaved edits**' : 'Saved'}${s.lastSavedAt ? `, last saved ${s.lastSavedAt}` : ''}; ${savedFile ? 'the stored copy differs: `worksheet-saved.json`' : sameAsSaved ? 'the stored copy is the same' : 'the stored copy could not be read'}`,
    `- Undo ${s.history.undo}, redo ${s.history.redo}`,
    '',
    '## On screen',
    '',
    `- View: \`${JSON.stringify(s.view)}\``,
    `- Selection: ${Object.keys(s.selection).length ? `\`${JSON.stringify(s.selection)}\`` : 'nothing'}`,
    ...(input.dom
      ? [
          `- Dialogs open: ${input.dom.dialogs.length ? input.dom.dialogs.map((d) => `"${d}"`).join(', ') : 'none'}`,
          `- Focused: ${input.dom.focused ? `\`${input.dom.focused}\`` : 'nothing'}`,
          ...(input.dom.selected ? [`- Marked selected on the page: \`${input.dom.selected}\``] : []),
          `- ${input.dom.pages} paper page(s) drawn; scroll ${input.dom.scroll.x},${input.dom.scroll.y}`,
          `- Answer colour: document ${String(s.rendering.answerColor ?? '(default)')}, should draw ${String(s.rendering.answerColourResolved)}, page computes ${input.dom.paperAnswerColour ?? '(no paper on screen)'}`,
        ]
      : []),
    '',
    '## Settings that change how it draws',
    '',
    fence(json(s.rendering), 'json'),
    '',
    'This computer\'s app settings:',
    '',
    fence(json(input.settings), 'json'),
    '',
    `## Errors and warnings (${problems.length})`,
    '',
    problems.length ? fence(problems.map(logLine).join('\n')) : '_None logged._',
    '',
    `## Last actions (${Math.min(40, input.log.length)} of ${input.log.length}; all in \`log.md\`)`,
    '',
    input.log.length ? fence(input.log.slice(-40).map(logLine).join('\n')) : '_Nothing logged._',
    '',
  ];

  files.set('HOW-TO-READ.md', howToRead(input, names));
  files.set('index.md', index.join('\n'));
  files.set('log.md', `# Action log\n\nStarted ${input.logStartedAt ?? '?'}; ${input.log.length} line(s), oldest first.\n\n${input.log.length ? fence(input.log.map(logLine).join('\n')) : '_Nothing logged._'}\n`);
  files.set('worksheet.json', json(input.worksheet));
  if (savedFile) files.set('worksheet-saved.json', json(input.saved));
  files.set(
    'raw.json',
    json({
      format: DEV_REPORT_FORMAT,
      exportedAt: input.exportedAt,
      note: input.note,
      environment: env,
      state: s,
      dom: input.dom,
      settings: input.settings,
      log: { startedAt: input.logStartedAt, entries: input.log },
      worksheet: input.worksheet,
      saved: savedFile ? input.saved : sameAsSaved ? 'same as worksheet' : 'unavailable',
      ...(input.screenshot ? { screenshot: { file: 'screenshot.png', ...input.screenshot } } : {}),
    }),
  );
  return { files, logLines: input.log.length, problems: problems.length, folder: `editor-troubleshoot-${stamp(input.exportedAt)}` };
}
