import { newId } from '@/model/factories';
import type { Worksheet } from '@/model/types';
import type { UiLanguage } from '@/settings/language';
import { isPaperId, stringifyWorksheet, worksheetTitle } from './document';
import type { WorksheetStore } from './types';

/**
 * What a worksheet file opens as. A file never replaces a paper that is here, the rule a backup's
 * restore keeps (`backup.ts:restoreBackup`): Monday's download opened on Friday would put a week's
 * work back to Monday, and sync would send that on. When its id is already stored:
 * - with the same content, the stored paper itself opens;
 * - with anything else (edited since, in Trash, or stored but unreadable), the file opens as a
 *   copy under a new id, its list name saying where it came from. The printed title is untouched.
 */
export interface OpenedFile {
  worksheet: Worksheet;
  as: 'new' | 'stored' | 'copy';
}

export async function openedFile(
  file: Worksheet,
  store: Pick<WorksheetStore, 'list' | 'listTrash' | 'load'>,
  { makeId = newId, lang = 'en' }: { makeId?: () => string; lang?: UiLanguage } = {},
): Promise<OpenedFile> {
  if (typeof file.id !== 'string' || file.id === '') return { worksheet: { ...file, id: makeId() }, as: 'new' };
  const live = (await store.list()).some((row) => row.id === file.id);
  const trashed = !live && (await store.listTrash()).some((row) => row.id === file.id);
  // A document with no row is still someone's paper: only "nothing stored" is free to write.
  const stored = await store.load(file.id).catch(() => 'unreadable' as const);
  if (!live && !trashed && stored === undefined) return { worksheet: isPaperId(file.id) ? file : { ...file, id: makeId() }, as: 'new' };
  if (live && stored && stored !== 'unreadable' && stringifyWorksheet(stored) === stringifyWorksheet(file)) {
    return { worksheet: stored, as: 'stored' };
  }
  const name = `${worksheetTitle(file)}${lang === 'zh-HK' ? '（來自檔案）' : ' (from file)'}`;
  return { worksheet: { ...file, id: makeId(), name }, as: 'copy' };
}
