import { dedupeIds } from '@/model/dedupeIds';
import { CURRENT_SCHEMA_VERSION, isNewerThanBuild, migrate, serializeWorksheet } from '@/model/migrations';
import { worksheetMarks } from '@/model/marks';
import { documentName } from '@/model/text';
import type { Worksheet } from '@/model/types';
import type { UiLanguage } from '@/settings/language';
import { sha256 } from '@/sync/hash';
import type { AdoptExpect, WorksheetSummary } from './types';
import { dateText, INDEX_ROW_REV, rowFacts } from './summaries';

/** Reading, writing and naming a document — the parts no store implementation owns. */

/**
 * Round-trip through the migration chain so a load always yields a current doc. Every
 * load goes through here, so it is also where ids held twice are repaired (`dedupeIds`).
 */
export function parseWorksheet(json: string): Worksheet {
  return dedupeIds(migrate(JSON.parse(json)));
}

/**
 * An id this app could have made. A paper's id names its file (`worksheets/<id>.worksheet.json`)
 * and its row in the list, so a file from outside with any other one is given a new id: a number
 * or no id was saved and never listed, and a slash or a very long one could not be saved.
 */
export const isPaperId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id);

export function stringifyWorksheet(worksheet: Worksheet): string {
  return JSON.stringify(serializeWorksheet(worksheet), null, 2);
}

/**
 * Refused: overwriting a document a newer build saved (§ `isNewerThanBuild`).
 *
 * Both stores throw it from `save()` when the incoming worksheet is newer than this
 * build and something is already stored under its id. A newer document may still be
 * written where nothing is — an import, a duplicate — because that destroys nothing.
 */
export class NewerDocumentError extends Error {
  constructor() {
    super('This worksheet was saved by a newer version of Econ Studio. Update to change it.');
    this.name = 'NewerDocumentError';
  }
}

/**
 * `adopt()`'s one refusal: writing `incoming` over `stored` (the text under the same id)
 * would replace a newer build's document with an older schema. A newer or equal
 * schema may replace it — that is the other computer's newer build updating its own
 * document. Stored text that cannot be read is never replaced: its version is unknown.
 */
export function adoptRefused(stored: string, incoming: Pick<Worksheet, 'schemaVersion'>): boolean {
  let version: unknown;
  try {
    version = (JSON.parse(stored) as { schemaVersion?: unknown }).schemaVersion;
  } catch {
    return true;
  }
  if (typeof version !== 'number') return true;
  return isNewerThanBuild({ schemaVersion: version }) && incoming.schemaVersion < version;
}

/**
 * `adopt(…, expect)`'s check: what is stored under the id (`null`: nothing) is what the sync
 * engine planned against. Text that will not parse never matches.
 */
export function holdsExpected(stored: { place: 'live' | 'trash'; text: string } | null, expect: AdoptExpect): boolean {
  if (!stored || !expect) return stored === expect;
  if (stored.place !== expect.place) return false;
  try {
    return sha256(stringifyWorksheet(parseWorksheet(stored.text))) === expect.hash;
  } catch {
    return false;
  }
}

/**
 * What to call this document when something other than the page has to name it.
 *
 * The chain itself is `documentName` (`model/text.ts`), shared with the `.docx`
 * filename — the file list and the download must agree, or renaming a document appears
 * not to have taken effect. This adds only the list's own fallback word.
 */
export function worksheetTitle(worksheet: Worksheet): string {
  return documentName(worksheet) ?? 'Untitled';
}

/** The index entry for a document — the shape the file list reads. */
export function summarize(worksheet: Worksheet): WorksheetSummary {
  return {
    id: worksheet.id,
    title: worksheetTitle(worksheet),
    updatedAt: dateText(worksheet.updatedAt),
    questionCount: worksheet.questions.length,
    hasCover: Boolean(worksheet.cover),
    ...totalMarksOf(worksheet),
    // Kind, set and exam paper, each only when set (§ rowFacts).
    ...rowFacts(worksheet),
    // Says an absent fact above means "none" (§ INDEX_ROW_REV).
    indexRev: INDEX_ROW_REV,
  };
}

/**
 * The row's `totalMarks`: the derivation the cover and running header print, never a
 * count of its own. A document it cannot total (a shape this build half-knows) gets no
 * figure rather than a failed save — the row matters more than the number on it.
 */
function totalMarksOf(worksheet: Worksheet): Pick<WorksheetSummary, 'totalMarks'> {
  try {
    const totalMarks = worksheetMarks(worksheet);
    return Number.isFinite(totalMarks) ? { totalMarks } : {};
  } catch {
    return {};
  }
}

/**
 * A copy of a document, saved beside the original.
 *
 * Only the **document** id changes. Every id *inside* it addresses something within
 * this one document — questions, blocks, flow entries, band fields — so they stay
 * unique after the copy and re-iding them would be work with no observable effect.
 * (This is the opposite of duplicating a question *inside* a document, where the clone
 * lands in the same id space as its original and must be re-idded.)
 *
 * `createdAt` is reset because the copy is new; `updatedAt` is what the list sorts on,
 * so a fresh one puts the copy where the teacher is looking for it. Who sat the original
 * (`classes`, `satOn`) is not copied, nor how they did (`examResults`): nobody has sat the copy yet. Nor are its saved coverage checks
 * (`coverageReports`): the copy is a new paper, checked afresh. Nor is its set
 * (`paperSet`, k-0299): a copy of Paper 1 in the set would make two Paper 1s of one exam, so
 * it leaves the set (the user's call); a whole set is copied as a set, never paper by paper.
 *
 * The list name's suffix is in the interface language (`lang`): "(copy)", "（副本）". The
 * printed title keeps each side's own: " (copy)" on an English title, and "（副本）" on a 中文
 * one only when there is no English title to name it in the list.
 */
export function duplicateWorksheet(worksheet: Worksheet, id: string, lang: UiLanguage = 'en'): Worksheet {
  const now = new Date().toISOString();
  const hasEnglish = worksheet.title.en.length > 0;
  const copy: Worksheet = {
    ...worksheet,
    id,
    title: {
      en: hasEnglish ? appendCopy(worksheet.title.en, ' (copy)') : worksheet.title.en,
      zh: !hasEnglish && worksheet.title.zh.length > 0 ? appendCopy(worksheet.title.zh, '（副本）') : worksheet.title.zh,
    },
    // Named apart in the file list, which shows `name` before the printed title.
    ...(worksheet.name ? { name: `${worksheet.name}${lang === 'zh-HK' ? '（副本）' : ' (copy)'}` } : {}),
    createdAt: now,
    updatedAt: now,
  };
  delete copy.classes;
  delete copy.satOn;
  delete copy.paperSet;
  delete copy.examResults;
  delete copy.coverageReports;
  // A copy is a new worksheet: its exports get an origin id of their own (k-0558).
  delete copy.originId;
  return copy;
}

/**
 * An editable copy of a document a newer build saved: a duplicate under a new id,
 * downgraded to this build's schema.
 *
 * The top-level fields this build does not know (`__unknown`) are left out of the copy:
 * spliced back into a document labelled with the older version, a newer build would
 * migrate them a second time. The original, and everything in it, is never touched.
 */
export function editableCopy(worksheet: Worksheet, id: string, lang: UiLanguage = 'en'): Worksheet {
  const copy: Worksheet = {
    ...duplicateWorksheet(worksheet, id, lang),
    schemaVersion: CURRENT_SCHEMA_VERSION,
  };
  delete copy.__unknown;
  return copy;
}

/**
 * Mark a title as a copy, on the last run so it inherits that run's formatting.
 *
 * Appending a bare run would leave " (copy)" unformatted beside a bolded title, which
 * prints as a visibly different suffix on the page rather than as part of the name.
 */
function appendCopy(runs: Worksheet['title']['en'], suffix: string): Worksheet['title']['en'] {
  const last = runs.at(-1);
  if (!last) return runs;
  return [...runs.slice(0, -1), { ...last, text: `${last.text}${suffix}` }];
}
