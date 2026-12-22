import { DEFAULT_COVER_COLUMNS } from './cover';
import type { CoverPage } from './coverTypes';
import { documentShape, type DocumentShape } from './documentShape';
import { newId } from './factories';
import { resolveFlow } from './flow';
import { CURRENT_SCHEMA_VERSION, KNOWN_KEYS, migrate, serializeWorksheet } from './migrations';
import { createWorksheetFrom } from './newWorksheet';
import { defaultFooter, defaultHeader, headerFooterOf, PAPER_SIZES, pageSetupOf } from './page';
import { sharedLines } from './setDetails';
import { emptyBiText, isBiTextEmpty, plain } from './text';
import { TOPICS } from './topics';
import type { Band, BandField, BiText, HeaderFooter, LanguageMode, LayoutElement, RichText, Worksheet } from './types';
import { newVersionSeed, versionCount } from './versions';
import { watermarkOf } from './watermark';

/**
 * A worksheet's settings, taken off one paper and put on another (k-0998, user u-l0y9): the
 * teacher's saved settings (`settings/savedSettings.ts`), so a new worksheet starts with the
 * watermark, header, footer and layout of the last one.
 *
 * **The rule for what is saved: how the paper looks, never what it is about.** `SETTING_KEYS`
 * is the first list and `NOT_SAVED` the second, with a reason each; a test makes every
 * document field be on one of them, so a new field cannot be forgotten.
 *
 * **Words that change.** A header is layout, but it often names the topic, the quiz number or
 * the date. Those words are kept (they show the shape and are quicker to change than to type)
 * and marked (`changing`, found by `isChangingText`), so the form can put them in front of the
 * teacher, and a paper that differs from a saved set only in them still counts as the same.
 *
 * Everything here is a copy with fresh ids: a paper never points at the set it came from.
 */

export const SETTING_KEYS = [
  'titleFormat',
  'instructions',
  'instructionsFormat',
  'fonts',
  'baseFontSize',
  'sectionHeadingSize',
  'justifyText',
  'answerColor',
  'lineSpacing',
  'startEveryQuestionOnNewPage',
  'showQuestionSources',
  'questionSourceFormat',
  'examGapLines',
  'longGapLines',
  'bands',
  'cover',
  'pageFurniture',
  'watermark',
  'pageSetup',
  'header',
  'footer',
  'versions',
  'answerKeyLayout',
] as const satisfies readonly (keyof Worksheet)[];
export type SettingKey = (typeof SETTING_KEYS)[number];
export type SettingValues = Partial<Pick<Worksheet, SettingKey>>;

/** Every other document field, and why a saved set leaves it out. */
export const NOT_SAVED: Readonly<Record<string, string>> = {
  schemaVersion: 'kept beside the settings, for the migrations',
  id: 'this paper alone',
  name: 'this paper alone',
  title: 'changes with the topic; its last wording is kept as a starting point (`WorksheetSettings.title`)',
  questions: 'content',
  layout: 'content; only the section headings are kept (`WorksheetSettings.sections`)',
  flow: 'content',
  target: 'what the paper is for (Setup, Paper plan)',
  kind: 'a question bank is not a paper',
  classes: 'who sat this paper',
  satOn: 'when this paper was sat',
  bankHidden: 'this paper alone',
  paperSet: 'this paper alone',
  topicScope: 'what the paper is about; asked in New worksheet',
  examResults: 'how this paper went',
  coverageReports: 'about this paper',
  originId: 'this document alone',
  createdAt: 'this paper alone',
  updatedAt: 'this paper alone',
  __unknown: 'a newer version’s fields, not ours to copy',
};

type SectionElement = Extract<LayoutElement, { kind: 'section' }>;

export interface WorksheetSettings {
  /** The kind of paper it came from: decides what a new one is built as, and what may be applied to another. */
  shape: DocumentShape;
  values: SettingValues;
  /** The section headings in order, with their numbering, on a paper that chooses its own. */
  sections: SectionElement[];
  /** The printed title as it last read; the new paper's is the teacher's to change. */
  title: BiText;
  /** Paths (`settingWords`) of the words that change from paper to paper. */
  changing: string[];
}

/* ---------------------------------------------------------------- taking them off a paper */

const clone = <T>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T));

/** The settings of `worksheet`, as a copy that shares nothing with it. */
export function settingsOf(worksheet: Worksheet): WorksheetSettings {
  const values: SettingValues = {};
  const put = <K extends SettingKey>(key: K, value: Worksheet[K] | undefined) => {
    if (value !== undefined) values[key] = clone(value);
  };
  for (const key of SETTING_KEYS) put(key, worksheet[key]);
  // Read through the model's own defaults, so an older paper with a field missing saves what it prints.
  put('pageSetup', pageSetupOf(worksheet));
  put('header', headerFooterOf(worksheet.header, defaultHeader));
  put('footer', headerFooterOf(worksheet.footer, defaultFooter));

  // The watermark without its page-by-page choices: they name this paper's own items.
  delete values.watermark;
  const mark = watermarkOf(worksheet);
  if (mark && (mark.on || mark.cover)) {
    const { pages: _pages, ...rest } = mark;
    void _pages;
    put('watermark', rest);
  }
  // How many versions, not this paper's shuffle.
  delete values.versions;
  const versions = versionCount(worksheet);
  if (versions > 1) values.versions = { count: versions, seed: 0 };
  // The key's own title names this paper; without it the key is titled from the paper's name.
  if (values.answerKeyLayout) {
    delete values.answerKeyLayout.title;
    if (Object.keys(values.answerKeyLayout).length === 0) delete values.answerKeyLayout;
  }

  const shape = documentShape(worksheet);
  const settings: WorksheetSettings = {
    shape,
    values,
    sections: shape === 'classroom' ? sectionsOf(worksheet) : [],
    title: clone(worksheet.title ?? emptyBiText()),
    changing: [],
  };
  const about = [worksheet.title, worksheet.name ? { en: [{ text: worksheet.name }], zh: [] } : undefined];
  settings.changing = settingWords(settings)
    .filter((word) => word.path === 'title' || isChangingText(word.text, about))
    .map((word) => word.path);
  return settings;
}

function sectionsOf(worksheet: Worksheet): SectionElement[] {
  return resolveFlow(worksheet).flatMap((item) => {
    if (item.type !== 'layout' || item.element.kind !== 'section') return [];
    // The marks this paper's section should reach are its plan, not its look.
    const { targetMarks: _target, ...section } = item.element;
    void _target;
    return [clone(section)];
  });
}

/* ---------------------------------------------------------------- the words in them */

/** Where a word sits, for its label in the interface. */
export type WordPlace = 'title' | 'instructions' | 'titleBlock' | 'header' | 'footer' | 'cover' | 'section' | 'key';

export interface SettingWord {
  path: string;
  place: WordPlace;
  text: BiText;
}

/** What a teacher typed for a word, a side at a time; an absent side keeps what it said. */
export type WordEdits = Readonly<Record<string, { en?: string; zh?: string }>>;

type Visit = (path: string, place: WordPlace, text: BiText) => BiText;

function mapBands(bands: Band[] | undefined, at: string, place: WordPlace, visit: Visit): Band[] | undefined {
  return bands?.map((band, row) => {
    const zone = (name: 'left' | 'center' | 'right') =>
      (band.zones?.[name] ?? []).map((field, index): BandField => {
        const path = `${at}/${row}/${name}/${index}`;
        if (field.kind === 'text') return { ...field, text: visit(path, place, field.text) };
        // The words around a page number, a total or a rule ("Quiz 3, page 2").
        const next = { ...field };
        if (next.prefix) next.prefix = visit(`${path}/prefix`, place, next.prefix);
        if (next.suffix) next.suffix = visit(`${path}/suffix`, place, next.suffix);
        return next;
      });
    return { ...band, zones: { left: zone('left'), center: zone('center'), right: zone('right') } };
  });
}

function mapEdge(edge: HeaderFooter | undefined, at: 'header' | 'footer', visit: Visit): HeaderFooter | undefined {
  if (!edge) return edge;
  return {
    ...edge,
    bands: mapBands(edge.bands, at, at, visit) ?? [],
    ...(edge.firstPage
      ? { firstPage: { ...edge.firstPage, bands: mapBands(edge.firstPage.bands, `${at}1`, at, visit) ?? [] } }
      : {}),
  };
}

/** A cover's words: the examination line (both its copies as one), and the lines that are not the school's. */
function mapCover(cover: CoverPage, visit: Visit): CoverPage {
  const school = new Set(sharedLines(cover, 'school').map((line) => line.id));
  const exam = sharedLines(cover, 'exam');
  const examIds = new Set(exam.map((line) => line.id));
  const examText = exam[0] ? visit('cover/exam', 'cover', exam[0].text) : undefined;
  const lines = (region: 'cornerLines' | 'headLines' | 'footLines') =>
    cover[region]?.map((line, index) => {
      if (examIds.has(line.id)) return { ...line, text: examText ?? line.text };
      if (school.has(line.id)) return line;
      return { ...line, text: visit(`cover/${region}/${index}`, 'cover', line.text) };
    });
  const cornerLines = lines('cornerLines');
  const headLines = lines('headLines');
  const footLines = lines('footLines');
  return {
    ...cover,
    ...(cornerLines ? { cornerLines } : {}),
    ...(headLines ? { headLines } : {}),
    ...(footLines ? { footLines } : {}),
  };
}

/** `settings` with every word passed through `visit`, in the order the page prints them. */
function mapWords(settings: WorksheetSettings, visit: Visit): WorksheetSettings {
  const v = settings.values;
  const values: SettingValues = { ...v };
  if (v.cover) values.cover = mapCover(v.cover, visit);
  if (v.header) values.header = mapEdge(v.header, 'header', visit);
  // A title block prints in the title's place, so then the plain title is not asked for.
  const blocks = (v.bands ?? []).length > 0;
  const title = blocks ? settings.title : visit('title', 'title', settings.title);
  if (v.bands) values.bands = mapBands(v.bands, 'bands', 'titleBlock', visit);
  if (v.instructions) values.instructions = visit('instructions', 'instructions', v.instructions);
  const sections = settings.sections.map((section, index) => ({
    ...section,
    text: visit(`sections/${index}`, 'section', section.text),
  }));
  if (v.footer) values.footer = mapEdge(v.footer, 'footer', visit);
  if (v.answerKeyLayout?.subtitle) {
    values.answerKeyLayout = { ...v.answerKeyLayout, subtitle: visit('key/subtitle', 'key', v.answerKeyLayout.subtitle) };
  }
  return { ...settings, title, values, sections };
}

/** Every worded piece of the settings, in printed order; empty ones and bare labels ("Name:") too. */
export function settingWords(settings: WorksheetSettings): SettingWord[] {
  const out: SettingWord[] = [];
  mapWords(settings, (path, place, text) => {
    if (!isBiTextEmpty(text)) out.push({ path, place, text });
    return text;
  });
  return out;
}

/** One side retyped: the first run's look kept, and untouched when it says the same. */
function retype(runs: RichText, next: string | undefined): RichText {
  if (next === undefined || next === plain(runs)) return runs;
  if (next === '') return [];
  const { fraction: _fraction, ...look } = runs[0] ?? { text: '' };
  void _fraction;
  return [{ ...look, text: next }];
}

export function withWords(settings: WorksheetSettings, edits: WordEdits): WorksheetSettings {
  return mapWords(settings, (path, _place, text) => {
    const edit = edits[path];
    return edit ? { en: retype(text.en ?? [], edit.en), zh: retype(text.zh ?? [], edit.zh) } : text;
  });
}

/* ---------------------------------------------------------------- which words change */

/** Words of the topic names too common to name a topic. */
const COMMON = new Set(
  ('economics economic basic concepts types stages three social science statements general recent trends services ' +
    'their role theory extension centre performance concerns functions hong kong problems choice structure output level').split(' '),
);
/** 「多項選擇題」 is a heading on every paper, though 「選擇」 is in a topic's name. */
const COMMON_ZH = new Set(['選擇', '經濟', '香港', '概念', '類型']);
const EN_TOPIC_WORDS = [
  ...new Set(
    TOPICS.flatMap((topic) => [topic.en, ...topic.children.map((sub) => sub.en)])
      .flatMap((name) => name.toLowerCase().split(/[^a-z-]+/))
      .filter((word) => word.length >= 5 && !COMMON.has(word)),
  ),
  'elasticities', 'ped', 'pes', 'gdp', 'ppf', 'tariff', 'tariffs', 'quota', 'quotas', 'tax', 'taxes', 'subsidy',
];
const ZH_TOPIC_WORDS = [
  ...new Set(
    TOPICS.flatMap((topic) => [topic.zh, ...topic.children.map((sub) => sub.zh)])
      .flatMap((name) => name.split(/[及與和、，/]/))
      .filter((word) => word.length >= 2 && !COMMON_ZH.has(word)),
  ),
  '需求', '供應', '彈性', '均衡', '稀少性', '機會成本', '生產', '成本', '盈餘', '競爭', '壟斷', '效率', '公平',
  '失業', '通脹', '通縮', '貨幣', '銀行', '利率', '貿易', '匯率', '關稅', '配額', '稅', '津貼', '本地生產總值',
].sort((a, b) => b.length - a.length);

const EN_TOPIC = `(?:${[...EN_TOPIC_WORDS].sort((a, b) => b.length - a.length).join('|')})`;
const EN_LINK = String.raw`(?:\s*(?:,|&|-)\s*|\s+(?:(?:and|of|the|for|in|vs)\s+)*)`;
const ZH_TOPIC = `(?:${ZH_TOPIC_WORDS.join('|')})`;
const topicWords = () => [
  // A whole phrase, so "Demand and supply" goes as one.
  new RegExp(String.raw`\b${EN_TOPIC}(?:${EN_LINK}${EN_TOPIC})*\b`, 'gi'),
  new RegExp(`${ZH_TOPIC}(?:[及與和、的]?${ZH_TOPIC})*`, 'g'),
];
const ZH_NUMBER = '[一二三四五六七八九十百\\d]+';
const numbered = () => [
  /\b(quiz|test|assessment|exercise|chapter|unit|topic|lesson|worksheet|week|homework|assignment|ch|hw|ws)\s*(?:no\.?|#|\.)?\s*\d+\b/gi,
  new RegExp(`(小測|測驗|練習|功課|工作紙|課題|單元)\\s*${ZH_NUMBER}`, 'g'),
  new RegExp(`()第\\s*${ZH_NUMBER}\\s*[課章節單次週周回]元?`, 'g'),
];
const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\\.?';
const dates = () => [
  /\b\d{4}-\d{2}-\d{2}\b/g,
  /\b\d{1,2}[/.]\d{1,2}[/.]\d{2,4}\b/g,
  new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH}(?:,?\\s+\\d{4})?(?![a-z])`, 'gi'),
  new RegExp(`\\b${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?\\b(?:,?\\s+\\d{4})?`, 'gi'),
  /(?:\d{2,4}\s*年\s*)?\d{1,2}\s*月(?:\s*\d{1,2}\s*日)?/g,
];

/**
 * Whether a printed text is likely to change on the next paper: it repeats the paper's own
 * title or name (`about`), names a syllabus topic, carries a number of its own ("Quiz 3",
 * 「第三課」) or a date. A school year ("2025-26") is none of these. Only a guess, used to
 * choose what the form shows first; every word stays editable whatever it says.
 */
export function isChangingText(text: BiText, about: ReadonlyArray<BiText | undefined> = []): boolean {
  const sides = [plain(text.en), plain(text.zh)].filter((side) => side.trim());
  const names = about.flatMap((name) => (name ? [plain(name.en), plain(name.zh)] : [])).map((name) => name.trim().toLowerCase());
  return sides.some(
    (side) =>
      names.some((name) => name.length >= 4 && side.toLowerCase().includes(name)) ||
      [...topicWords(), ...numbered(), ...dates()].some((pattern) => pattern.test(side)),
  );
}

/**
 * A name for a set saved from a paper called `from`: that name without its topic, number and
 * date ("S5 Demand and supply quiz 3" gives "S5 quiz"), else `fallback`, and never one of `taken`.
 */
export function suggestedSettingsName(from: string, fallback: string, taken: readonly string[] = []): string {
  let name = from;
  for (const pattern of dates()) name = name.replace(pattern, ' ');
  for (const pattern of numbered()) name = name.replace(pattern, '$1');
  for (const pattern of topicWords()) name = name.replace(pattern, ' ');
  name = name
    .replace(/[(（[【]\s*[)）\]】]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/(?:\s*[-–—:：|,，、_/·]\s*)+$/g, '')
    .replace(/^(?:\s*[-–—:：|,，、_/·]\s*)+/g, '')
    .replace(/\s*([-–—:：|])\s*(?:[-–—:：|]\s*)+/g, ' $1 ')
    .replace(/\s+(?:on|of|for|and|the)$/i, '')
    .trim();
  const base = (/[\p{L}]{2}/u.test(name) ? name : fallback).slice(0, 60).trim();
  const used = new Set(taken.map((one) => one.trim().toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  for (let n = 2; ; n += 1) if (!used.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}

/* ---------------------------------------------------------------- comparing */

/** Keys in order, ids and absent values left out: what two equal settings write the same. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, entry]) => key !== 'id' && entry !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, entry]) => [key, canonical(entry)]),
  );
}

/**
 * The settings as one string, for telling whether two papers are set up alike. Left out: ids,
 * the watermark's name in the saved list, the title, the section headings (a paper drops
 * Section B when it has no long question; that is its content) and the words in `ignoring`.
 */
export function settingsFingerprint(settings: WorksheetSettings, ignoring: readonly string[] = settings.changing): string {
  const skip = new Set(ignoring);
  const { values, shape } = mapWords(settings, (path, _place, text) => (skip.has(path) ? emptyBiText() : text));
  const { watermark, ...rest } = values;
  const { name: _name, libraryId: _library, ...mark } = watermark ?? ({} as NonNullable<typeof watermark>);
  void _name;
  void _library;
  return JSON.stringify(canonical({ shape, ...rest, ...(watermark ? { watermark: mark } : {}) }));
}

/** Whether a paper set up as `current` is already covered by the set `saved` (its changing words aside). */
export function sameSettings(current: WorksheetSettings, saved: WorksheetSettings): boolean {
  return settingsFingerprint(current, saved.changing) === settingsFingerprint(saved, saved.changing);
}

/** Nothing set: exactly what New worksheet gives for that kind of paper, so nothing worth saving. */
export function isUntouchedSettings(settings: WorksheetSettings): boolean {
  return sameSettings(settings, settingsOf(createWorksheetFrom({ documentType: settings.shape, seedSample: false })));
}

/* ---------------------------------------------------------------- putting them on a paper */

/** A copy whose every `id` is new, so two papers made from one set share none. */
function withFreshIds<T>(value: T): T {
  if (Array.isArray(value)) return value.map(withFreshIds) as T;
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, key === 'id' && typeof entry === 'string' ? newId() : withFreshIds(entry)]),
  ) as T;
}

export interface FromSettingsOptions {
  name?: string;
  topicScope?: readonly string[];
  words?: WordEdits;
}

/** A new, empty paper with the settings applied: its kind, its look, its section headings, no question. */
export function worksheetFromSettings(settings: WorksheetSettings, options: FromSettingsOptions = {}): Worksheet {
  const worded = options.words ? withWords(settings, options.words) : settings;
  const base = createWorksheetFrom({
    documentType: worded.shape,
    seedSample: false,
    sections: false,
    ...(options.name ? { name: options.name } : {}),
    ...(options.topicScope ? { topicScope: options.topicScope } : {}),
  });
  const sections = withFreshIds(worded.sections);
  const values = withFreshIds(worded.values);
  const out: Worksheet = { ...base };
  for (const key of SETTING_KEYS) delete out[key];
  return {
    ...out,
    ...values,
    fonts: values.fonts ?? base.fonts,
    title: clone(worded.title),
    ...(values.versions ? { versions: { count: values.versions.count, seed: newVersionSeed() } } : {}),
    // The exam papers' own skeleton (lead-in, END OF PAPER, Sections A to C) comes with the kind.
    ...(worded.shape === 'classroom'
      ? { layout: sections, flow: sections.map((section) => ({ type: 'layout' as const, id: section.id })) }
      : {}),
  };
}

/** What stays as it is when the set came from another kind of paper: what that kind decides. */
const SHAPE_KEYS: readonly SettingKey[] = [
  'cover', 'pageFurniture', 'pageSetup', 'header', 'footer', 'bands', 'instructions', 'instructionsFormat', 'baseFontSize',
];

/** Whether applying `settings` to `worksheet` leaves its cover, page and header alone. */
export function keepsOwnShape(worksheet: Worksheet, settings: WorksheetSettings): boolean {
  return documentShape(worksheet) !== settings.shape;
}

/**
 * `worksheet` with the settings on it; its questions, headings, title and everything it is
 * about stay. A setting the set does not have goes back to its default, except a cover: a set
 * without one never takes the teacher's away. On a different kind of paper, what that kind
 * decides stays (`SHAPE_KEYS`).
 */
export function applySettings(worksheet: Worksheet, settings: WorksheetSettings, words: WordEdits = {}): Worksheet {
  const values = withFreshIds(withWords(settings, words).values);
  const keep = new Set<SettingKey>(keepsOwnShape(worksheet, settings) ? SHAPE_KEYS : []);
  if (!values.cover) keep.add('cover');
  const out: Worksheet = { ...worksheet };
  for (const key of SETTING_KEYS) {
    if (keep.has(key)) continue;
    delete out[key];
    if (values[key] !== undefined) Object.assign(out, { [key]: values[key] });
  }
  out.fonts ??= worksheet.fonts;
  if (values.versions) {
    out.versions = { count: values.versions.count, seed: worksheet.versions?.seed ?? newVersionSeed() };
  }
  const keyTitle = worksheet.answerKeyLayout?.title;
  if (keyTitle) out.answerKeyLayout = { ...out.answerKeyLayout, title: keyTitle };
  return out;
}

/**
 * The changing words to offer when applying to a paper that has its own: where it already
 * prints something in the same place, that; else what the set says.
 */
export function wordsForApplying(worksheet: Worksheet, settings: WorksheetSettings): SettingWord[] {
  if (keepsOwnShape(worksheet, settings)) return [];
  const own = new Map(settingWords(settingsOf(worksheet)).map((word) => [word.path, word.text]));
  const changing = new Set(settings.changing);
  return settingWords(settings)
    // The title and the section headings are the paper's own and are not applied.
    .filter((word) => changing.has(word.path) && word.place !== 'title' && word.place !== 'section')
    .map((word) => ({ ...word, text: own.get(word.path) ?? word.text }));
}

/* ---------------------------------------------------------------- storing */

/**
 * The settings as stored: a worksheet document with no questions, holding only these fields.
 * So a set is read back through the same `migrate` as a teacher's papers, and a set saved by
 * an older version keeps working however the document format moves on.
 */
export interface StoredSettings {
  shape: string;
  changing: string[];
  doc: Record<string, unknown>;
}

export function storeSettings(settings: WorksheetSettings): StoredSettings {
  const at = '1970-01-01T00:00:00.000Z';
  const doc = serializeWorksheet({
    ...settings.values,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    id: 'settings',
    title: settings.title,
    fonts: settings.values.fonts ?? { latin: 'Times New Roman', eastAsia: 'PMingLiU' },
    questions: [],
    layout: settings.sections,
    flow: settings.sections.map((section) => ({ type: 'layout', id: section.id })),
    createdAt: at,
    updatedAt: at,
  });
  for (const key of ['id', 'questions', 'flow', 'createdAt', 'updatedAt']) delete doc[key];
  return { shape: settings.shape, changing: [...settings.changing], doc };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isRuns = (value: unknown) => Array.isArray(value) && value.every((run) => isRecord(run) && typeof run.text === 'string');
const isBi = (value: unknown): value is BiText => isRecord(value) && isRuns(value.en) && isRuns(value.zh);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const optional = (value: unknown, ok: (value: unknown) => boolean) => value === undefined || ok(value);
const FIELD_KINDS = ['text', 'totalMarks', 'fillIn', 'pageNumber'];
const isField = (value: unknown) =>
  isRecord(value) &&
  FIELD_KINDS.includes(value.kind as string) &&
  (value.kind === 'text' ? isBi(value.text) : optional(value.prefix, isBi) && optional(value.suffix, isBi) && optional(value.label, isBi));
const isBands = (value: unknown) =>
  Array.isArray(value) &&
  value.every(
    (band) => isRecord(band) && isRecord(band.zones) && Object.values(band.zones).every((zone) => Array.isArray(zone) && zone.every(isField)),
  );
const isEdge = (value: unknown) =>
  isRecord(value) && isBands(value.bands) && optional(value.firstPage, (first) => isRecord(first) && isBands(first.bands));
const isLines = (value: unknown) => Array.isArray(value) && value.every((line) => isRecord(line) && isBi(line.text));
const isColumns = (value: unknown) =>
  isRecord(value) && Object.keys(DEFAULT_COVER_COLUMNS).every((key) => isNumber(value[key]));
const isCover = (value: unknown) =>
  isRecord(value) &&
  ['cornerLines', 'headLines', 'instructions', 'footLines'].every((key) => optional(value[key], isLines)) &&
  ['instructionsHeading', 'panelNote', 'panelFieldLabel', 'footNote'].every((key) => optional(value[key], isBi)) &&
  optional(value.columns, isColumns);
const isPageSetup = (value: unknown) =>
  isRecord(value) &&
  typeof value.paper === 'string' &&
  value.paper in PAPER_SIZES &&
  isRecord(value.margins) &&
  ['top', 'right', 'bottom', 'left'].every((edge) => isNumber((value.margins as Record<string, unknown>)[edge]));

/** Whether a stored setting can be used; one that cannot is left out and the rest of the set stays. */
const USABLE: Record<SettingKey, (value: unknown) => boolean> = {
  titleFormat: isRecord,
  instructions: isBi,
  instructionsFormat: isRecord,
  fonts: (value) => isRecord(value) && typeof value.latin === 'string' && typeof value.eastAsia === 'string',
  baseFontSize: isNumber,
  sectionHeadingSize: isNumber,
  justifyText: (value) => typeof value === 'boolean',
  answerColor: (value) => typeof value === 'string',
  lineSpacing: isNumber,
  startEveryQuestionOnNewPage: (value) => typeof value === 'boolean',
  showQuestionSources: (value) => typeof value === 'boolean',
  questionSourceFormat: (value) => typeof value === 'string',
  examGapLines: isNumber,
  longGapLines: isNumber,
  bands: isBands,
  cover: isCover,
  pageFurniture: (value) => isRecord(value) && optional(value.marginNote, isBi),
  watermark: (value) => watermarkOf({ watermark: value as Worksheet['watermark'] }) !== undefined,
  pageSetup: isPageSetup,
  header: isEdge,
  footer: isEdge,
  versions: (value) => isRecord(value) && isNumber(value.count),
  answerKeyLayout: isRecord,
};

const SHAPES: readonly DocumentShape[] = ['classroom', 'paper1', 'lqMock'];

/** A stored set ready to use, or undefined when this build cannot (damaged, or saved by a newer one). */
export function readSettings(stored: unknown): WorksheetSettings | undefined {
  if (!isRecord(stored) || !isRecord(stored.doc)) return undefined;
  const shape = SHAPES.find((one) => one === stored.shape);
  if (!shape) return undefined;
  if (isNumber(stored.doc.schemaVersion) && stored.doc.schemaVersion > CURRENT_SCHEMA_VERSION) return undefined;
  // `migrate` trusts a document's outline, so what cannot be read goes first.
  const doc = Object.fromEntries(
    Object.entries(stored.doc).filter(([key, value]) => {
      if (!KNOWN_KEYS.has(key)) return false;
      return !(key in USABLE) || USABLE[key as SettingKey](value);
    }),
  );
  const layout = Array.isArray(stored.doc.layout) ? stored.doc.layout.filter((one) => isRecord(one) && isBi(one.text)) : [];
  let paper: Worksheet;
  try {
    paper = migrate({ ...doc, layout, questions: [], flow: [] });
  } catch {
    return undefined;
  }
  const values: SettingValues = {};
  for (const key of SETTING_KEYS) if (paper[key] !== undefined) Object.assign(values, { [key]: paper[key] });
  return {
    shape,
    values,
    sections: paper.layout.filter((element): element is SectionElement => element.kind === 'section'),
    title: isBi(paper.title) ? paper.title : emptyBiText(),
    changing: Array.isArray(stored.changing) ? stored.changing.filter((path): path is string => typeof path === 'string') : [],
  };
}

/** The languages a set remembers a paper being shown in. */
export const isLanguageMode = (value: unknown): value is LanguageMode => value === 'en' || value === 'zh' || value === 'bilingual';
