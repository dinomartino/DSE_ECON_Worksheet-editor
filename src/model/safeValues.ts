import { MAX_ANSWER_LINES } from './flow';
import type { Worksheet } from './types';

/**
 * The check a paper from outside gets as it is opened: `migrate` runs it on every document,
 * because TypeScript's types say nothing about JSON someone else wrote. Later code puts a
 * stored colour, size or alignment straight into CSS, HTML and Word XML, and loops as many
 * times as a stored count says, so those fields must hold what the types claim.
 *
 * Rules for changing it:
 *  - **Never refuse a paper and never touch its words.** A bad value goes, field by field.
 *  - **Copy on write.** A paper with nothing wrong comes back as the same object, so opening
 *    one changes nothing in it (the frozen corpus pins this).
 *  - **Check the form, not the list of values.** A one-word alignment or colour this build
 *    does not know passes: a newer build may have written it, and it can do no harm.
 *  - `null` is left alone: it is how JSON stores a number that was not finite.
 */

type Rec = Record<string, unknown>;

const isRec = (value: unknown): value is Rec => !!value && typeof value === 'object' && !Array.isArray(value);

/** One plain word: a colour's hex digits, an alignment, a paper size. Nothing CSS, HTML or XML reads as more. */
const WORD = /^#?[0-9A-Za-z-]{1,40}$/;

/** Fields holding one such word. */
const WORD_KEYS = new Set([
  'color', 'answerColor', 'shading', 'align', 'vAlign', 'vertAlign', 'optionAlign', 'statementAlign', 'leader',
  'borders', 'captionPlacement', 'tableSide', 'fraction', 'optionLayout', 'instructionMarker', 'pattern', 'paper',
  'orientation', 'questionSourceFormat',
]);

/** Fields holding a count something loops over, with the most each may say. */
const COUNT_LIMITS: Record<string, number> = {
  lines: MAX_ANSWER_LINES,
  answerSpace: MAX_ANSWER_LINES,
  gapBefore: 100,
  gapAfter: 100,
  examGapLines: 100,
  longGapLines: 100,
  colSpan: 200,
  rowSpan: 1000,
  widthCh: 500,
  panelBoxes: 200,
};

/** Every other field holding a number. A required one says what stands in when it is unusable. */
const NUMBER_KEYS: Record<string, number | undefined> = {
  fontSize: undefined, spaceBefore: undefined, spaceAfter: undefined, baseFontSize: undefined,
  sectionHeadingSize: undefined, lineSpacing: undefined, width: undefined, indent: undefined, hanging: undefined,
  headerRows: undefined, minHeight: undefined, naturalWidthPx: undefined, naturalHeightPx: undefined,
  marks: undefined, answerCount: undefined, targetMarks: undefined, span: undefined, valueAt: undefined,
  columns: undefined, answerIndex: 0, contentMax: undefined, each: undefined, take: undefined,
  top: undefined, right: undefined, bottom: undefined, left: undefined,
  widthPx: 200, heightPx: 150, heightPt: 12, pos: 0, min: 0, max: undefined,
};

/** A page margin has no "absent": an unusable one is Word's one inch. */
const DEFAULT_MARGIN = 1440;

/** Fields holding words in two languages. */
const BITEXT_KEYS = new Set([
  'text', 'title', 'instructions', 'altText', 'caption', 'label', 'footnote', 'prefix', 'suffix', 'value', 'answer',
  'explanation', 'rationale', 'provenance', 'heading', 'descriptor', 'yTitle', 'xTitle', 'subtitle', 'marginNote',
  'instructionsHeading', 'panelNote', 'panelFieldLabel', 'footNote', 'mcComments', 'sqComments',
]);

/** Lists of objects: anything else in one stops the page. */
const LIST_KEYS = new Set([
  'questions', 'layout', 'flow', 'blocks', 'blocksBefore', 'answerBlocks', 'parts', 'subParts', 'options', 'rows',
  'cells', 'routes', 'groups', 'points', 'levels', 'descriptors', 'bands', 'cornerLines', 'headLines', 'footLines',
  'tabStops',
]);

/** Lists of plain text. */
const TEXT_LIST_KEYS = new Set(['tags', 'classes', 'topicScope', 'pictureWords']);

/** Kept as they are: another module checks them where they are read, or nothing prints them. */
const SKIP_KEYS = new Set([
  '__unknown', 'coverageReports', 'examResults', 'watermark', 'lineage', 'versions', 'target', 'pictureLines',
]);

/** Pieces of a paper that hold their words in `text`, and pictures, which must hold `altText`. */
const NEEDS_TEXT = new Set(['paragraph', 'heading', 'text', 'partHeader', 'section']);
const NEEDS_ALT = new Set(['image', 'diagram']);

/**
 * A picture is stored inside the paper (`data:`). An address would be fetched each time the paper
 * is drawn, telling whoever wrote it when and where it was looked at.
 */
const PICTURE = /^\s*data:image\/[a-z0-9.+-]+[;,]/i;

/** A font's name, as Word spells one: no quote marks or tags, which end the attribute it is put in. */
// eslint-disable-next-line no-control-regex
const NOT_A_FONT = /["<>;{}\\\u0000-\u001f]/;

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** A word where a number is expected (`AnswerGraph.width: 'half'`), but never one that reads as a number. */
const wordNotNumber = (value: unknown) =>
  typeof value === 'string' && WORD.test(value) && !/^[#\d-]/.test(value) && Number.isNaN(Number(value));

const DROP = Symbol('drop');

function safeField(key: string, value: unknown, parentKey: string): unknown {
  if (value === undefined) return value;
  if (LIST_KEYS.has(key) && !Array.isArray(value)) return [];
  if (value === null) return value;
  if (WORD_KEYS.has(key)) return typeof value === 'string' && WORD.test(value) ? value : value === '' ? value : DROP;
  if (Object.hasOwn(COUNT_LIMITS, key)) {
    if (!finite(value)) return key === 'lines' ? 1 : DROP;
    return value > COUNT_LIMITS[key] ? COUNT_LIMITS[key] : value;
  }
  if (Object.hasOwn(NUMBER_KEYS, key) && typeof value !== 'object') {
    if (finite(value) || wordNotNumber(value)) return value;
    const standIn = parentKey === 'margins' ? DEFAULT_MARGIN : NUMBER_KEYS[key];
    return standIn === undefined ? DROP : standIn;
  }
  if (key === 'columnWidths') return Array.isArray(value) && value.every((w) => w === null || finite(w)) ? value : DROP;
  if (key === 'src' || key === 'srcZh') {
    if (typeof value === 'string' && (value === '' || PICTURE.test(value))) return value;
    return key === 'src' ? '' : DROP;
  }
  if (key === 'fonts') return safeFonts(value);
  // A plain string here is another field of the same name (a run's own `text`), checked with its run.
  if (BITEXT_KEYS.has(key) && typeof value !== 'string' && !Array.isArray(value)) return safeBiText(value);
  if (TEXT_LIST_KEYS.has(key)) {
    if (!Array.isArray(value)) return DROP;
    return value.every((item) => typeof item === 'string') ? value : value.filter((item) => typeof item === 'string');
  }
  if (LIST_KEYS.has(key)) {
    return safeList((value as unknown[]).every(isRec) ? (value as unknown[]) : (value as unknown[]).filter(isRec), key);
  }
  if (key === 'diagram') return pictureSourcesOnly(value);
  if (Array.isArray(value)) return safeList(value, key);
  return isRec(value) ? safeRecord(value, key) : value;
}

function safeFonts(value: unknown): unknown {
  if (!isRec(value)) return DROP;
  const good = (name: unknown) => typeof name === 'string' && name.length <= 100 && !NOT_A_FONT.test(name);
  if (good(value.latin) && good(value.eastAsia)) return value;
  return {
    ...value,
    latin: good(value.latin) ? value.latin : 'Times New Roman',
    eastAsia: good(value.eastAsia) ? value.eastAsia : 'PMingLiU',
  };
}

function safeBiText(value: unknown): unknown {
  if (!isRec(value)) return { en: [], zh: [] };
  const en = safeRuns(value.en);
  const zh = safeRuns(value.zh);
  return en === value.en && zh === value.zh ? value : { ...value, en, zh };
}

function safeRuns(value: unknown): unknown {
  if (typeof value === 'string') return value ? [{ text: value }] : [];
  if (!Array.isArray(value)) return [];
  const usable = value.every((run) => isRec(run) && typeof run.text === 'string')
    ? value
    : value.filter(isRec).map((run) =>
        typeof run.text === 'string' ? run : { ...run, text: typeof run.text === 'number' ? String(run.text) : '' },
      );
  return safeList(usable, 'runs');
}

function safeList(list: unknown[], key: string): unknown[] {
  let next: unknown[] | undefined;
  list.forEach((item, index) => {
    const safe = Array.isArray(item) ? safeList(item, key) : isRec(item) ? safeRecord(item, key) : item;
    if (safe === item) return;
    next ??= [...list];
    next[index] = safe;
  });
  return next ?? list;
}

function safeRecord(record: Rec, parentKey: string): Rec {
  let next: Rec | undefined;
  for (const key of Object.keys(record)) {
    if (SKIP_KEYS.has(key)) continue;
    const safe = safeField(key, record[key], parentKey);
    if (safe === record[key]) continue;
    next ??= { ...record };
    if (safe === DROP) delete next[key];
    else next[key] = safe;
  }
  const missing = missingWords(record, parentKey);
  return missing ? { ...(next ?? record), ...missing } : (next ?? record);
}

/** What a piece of a paper is read with and does not hold: its words, or a picture's description. */
function missingWords(record: Rec, parentKey: string): Rec | undefined {
  if (parentKey === 'questions') {
    const list = record.type === 'mcq' ? 'options' : 'parts';
    if (record.blocks === undefined || record[list] === undefined) return { blocks: record.blocks ?? [], [list]: record[list] ?? [] };
  }
  if ((parentKey === 'parts' || parentKey === 'subParts') && record.blocks === undefined) return { blocks: [] };
  const kind = typeof record.kind === 'string' ? record.kind : '';
  if (NEEDS_ALT.has(kind) && !isRec(record.altText)) return { altText: { en: [], zh: [] } };
  // A figure grid's cells hold a `figure`, a table's hold words.
  const isCell = parentKey === 'cells' && record.figure === undefined;
  if ((NEEDS_TEXT.has(kind) || isCell) && !isRec(record.text)) return { text: { en: [], zh: [] } };
  if (parentKey === 'image' && !isRec(record.altText)) return { altText: { en: [], zh: [] } };
  return undefined;
}

/** A diagram has its own field names and escapes what it draws; only its pictures are checked here. */
function pictureSourcesOnly(value: unknown): unknown {
  if (Array.isArray(value)) {
    const next = value.map(pictureSourcesOnly);
    return next.some((item, index) => item !== value[index]) ? next : value;
  }
  if (!isRec(value)) return value;
  let next: Rec | undefined;
  for (const [key, held] of Object.entries(value)) {
    const safe =
      key === 'src' && typeof held === 'string' && held !== '' && !PICTURE.test(held) ? '' : pictureSourcesOnly(held);
    if (safe !== held) (next ??= { ...value })[key] = safe;
  }
  return next ?? value;
}

/** `worksheet` with every unusable value replaced or dropped; the same object when there is none. */
export function withSafeValues(worksheet: Worksheet): Worksheet {
  const record = worksheet as unknown as Rec;
  let next = safeRecord(record, '');
  // Only for something that is a paper: any other JSON must still be refused as "not a worksheet".
  if (!isRec(record.title) && (record.title !== undefined || Array.isArray(record.questions))) {
    next = { ...next, title: { en: [], zh: [] } };
  }
  if (record.name !== undefined && typeof record.name !== 'string') {
    next = { ...next };
    delete next.name;
  }
  return next as unknown as Worksheet;
}

/**
 * One value for a CSS declaration or a markup attribute, where the text is built by hand: whatever
 * could end it is left out. Every number, colour and alignment the app stores comes back unchanged.
 */
export function plainValue(value: unknown): string {
  return String(value).replace(/[^\w#.%+-]/g, '');
}
