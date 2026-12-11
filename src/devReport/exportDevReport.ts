import pkg from '../../package.json';
import { uiLanguage } from '@/i18n/language';
import { chooseSaveTarget, isDesktop, SET_ZIP_FILTERS, type SavedTo } from '@/platform';
import { RELEASE_BUILD } from '@/platform/buildChannel';
import { paperLanguage } from '@/settings/paperLanguage';
import { worksheetStore } from '@/storage';
import { useWorksheetStore } from '@/store/worksheetStore';
import { buildDevReport, type BuiltDevReport, type DevReportInput } from './files';
import { devLog, recordDev } from './log';
import { editorStateOf, liveDom, liveEnvironment, liveSettings, scrubDocument, type DomFacts } from './snapshot';

/**
 * Export for troubleshooting (u-tu9w): ask where the .zip goes (first, so a browser still
 * counts the click), read the editor as it is now, build the files (`files.ts`) and zip them
 * under one folder, the screenshot beside them when one was attached.
 * Develop builds only: `available.ts`.
 */

export interface DevScreenshot {
  png: Blob;
  width: number;
  height: number;
}

/** Everything one export needs, read from the running editor. */
export async function gatherDevReport(
  note: string,
  screenshot: DevScreenshot | undefined,
  { now = new Date(), dom = liveDom() }: { now?: Date; dom?: DomFacts } = {},
): Promise<{ input: DevReportInput; built: BuiltDevReport }> {
  const state = useWorksheetStore.getState();
  let saved: unknown;
  try {
    const stored = await worksheetStore.load(state.worksheet.id);
    saved = stored ? scrubDocument(stored) : undefined;
  } catch (cause) {
    recordDev('warning', 'troubleshoot export', `the stored document could not be read: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
  const log = devLog();
  const input: DevReportInput = {
    exportedAt: now.toISOString(),
    note,
    environment: liveEnvironment({ version: pkg.version, release: RELEASE_BUILD, desktop: isDesktop(), uiLanguage: uiLanguage(), paperLanguage: paperLanguage() }),
    state: editorStateOf(state),
    dom,
    settings: liveSettings(),
    log: log.list(),
    logStartedAt: log.startedAt,
    worksheet: scrubDocument(state.worksheet),
    saved,
    ...(screenshot ? { screenshot: { width: screenshot.width, height: screenshot.height, kb: Math.round(screenshot.png.size / 1024) } } : {}),
  };
  return { input, built: buildDevReport(input) };
}

export async function zipDevReport(built: BuiltDevReport, screenshot?: DevScreenshot): Promise<Uint8Array> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const root = zip.folder(built.folder) ?? zip;
  for (const [path, text] of built.files) root.file(path, text);
  if (screenshot) root.file('screenshot.png', new Uint8Array(await screenshot.png.arrayBuffer()));
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

const stamp = (d: Date) => d.toISOString().slice(0, 16).replace('T', '-').replace(':', '');

/** The whole export, from the click. `undefined` = the save sheet was cancelled. */
export async function exportDevReport(
  note: string,
  screenshot?: DevScreenshot,
  { now = new Date(), dom }: { now?: Date; dom?: DomFacts } = {},
): Promise<{ saved: SavedTo; built: BuiltDevReport } | undefined> {
  const target = await chooseSaveTarget(`editor-troubleshoot-${stamp(now)}.zip`, SET_ZIP_FILTERS);
  if (!target) return undefined;
  const { built } = await gatherDevReport(note, screenshot, { now, ...(dom ? { dom } : {}) });
  const saved = await target.write(await zipDevReport(built, screenshot));
  recordDev('info', 'troubleshoot export saved', saved.name ?? saved.path ?? 'download');
  return { saved, built };
}
