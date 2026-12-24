'use client';

import type { SourceQuestion } from '@/questionStudio/types';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { isModalLayerOpen } from '@/components/ui/modalLayer';
import { groupRows } from '@/library/group';
import {
  listPatterns,
  patternEdits,
  patternMix,
  patternNames,
  patternWrites,
  removePatternEdit,
  renamePatternEdit,
  rowPattern,
  sortIntoEdit,
  sortProgress,
  subTopicTallies,
  setPatternsEdit,
  topicsToSort,
  unsortEdit,
  thenEdit,
  type PatternId,
  type PatternItem,
} from '@/library/patterns';
import { isReadOnlyRegistry, registerPatterns, renameRegisteredPattern, retypeRegisteredPattern, unregisterPattern, usePatternRegistry } from '@/library/usePatterns';
import { holdsPatterns } from '@/model/patterns';
import type { BankGroup, BankRow } from '@/library/types';
import { bankRowsNow, useBank } from '@/library/useBank';
import { escapeClears } from '@/components/bank/escapeClears';
import { rowExcerpt } from '@/components/bank/bankText';
import { TOPICS, topicOf } from '@/model/topics';
import { derivedTags } from '@/model/tagSlots';
import { viewTopicOf } from '@/model/mcqView';
import { schemeFor } from '@/model/topicSchemes';
import { uiLanguage, useMessages, useUiLanguage } from '@/i18n/language';
import type { Messages } from '@/i18n/catalogue';
import { distinctDocLabels } from '@/library/docLabels';
import type { LanguageMode, VersionMode, Worksheet } from '@/model/types';
import { worksheetStore, type WorksheetSummary } from '@/storage';
import { useWorksheetStore } from '@/store/worksheetStore';
import { AI_SETTINGS } from '@/settings/aiSettings';
import { useSettings } from '@/settings/store';
import type { BankItemTone, BankReviewItem, BankUnit } from '@/assist/bankRun';
import { loadGlossary } from '@/glossary/load';
import { useGlossary } from '@/glossary/useGlossary';
import { rowText, textTopics } from '@/library/termTopics';
import { identicalCopies, type CopySkip } from '@/library/sameCopies';
import { isDesktop } from '@/platform';
import { createRunDeps } from '@/translate/deps';
import { paperLanguage, ViewLanguageProvider } from '@/settings/paperLanguage';
import { createBankAi } from './bankAi';
import { createAiTag, untaggedRows } from '@/components/bank/aiTag/aiTagStore';
import { AiTagPanel } from '@/components/bank/aiTag/AiTagPanel';
import type { BankVerbId } from './bankAiScopes';
import { BankAiBar, BankAiNote } from './BankAiBar';
import { BankAiMenu } from './BankAiMenu';
import { addPicksToOpenDocument, nothingAddedText, splitAlreadyInPaper } from './addToOpen';
import { afterOpen, firstThese, revealQuestion, tagLanding, useBankReturn, useKeptTarget } from './bankReturn';
import { LIST_CLEARED_NOTICE, listClearedNotice, useBankCart } from './bankCart';
import { SELECTION_TRAY_MESSAGES } from './SelectionTray.messages';
import { useNotices } from '@/components/ui/NoticeLayer';
import {
  activeFilters,
  bankCountLabel,
  classChoices,
  clearFilter,
  coverage as coverageOf,
  DEFAULT_FILTERS,
  filterRows,
  initialTargetChoice,
  paperTargets,
  resolveTarget,
  rootsInPaper,
  sortGroups,
  sortLabel,
  rowKey,
  targetChoiceOf,
  traySummary,
  typeName,
  type BankFilters,
  type NewTargetType,
} from './bankPage';
import {
  entryIndex,
  latestClassUsage,
  levelForSearch,
  levelUp,
  railOrder,
  railSections,
  readLevel,
  readRailHidden,
  suggestTopics,
  mcqTextTopics,
  pickCandidates,
  pickCodes,
  SUGGESTION_COUNT,
  termsByTopic,
  TOPICS_LEVEL,
  writeLevel,
  writeRailHidden,
  type BankLevel,
} from './bankScreen';
import { FilterPopover } from './FilterPopover';
import { paperForPicks, readPicks, worksheetFromPicks, type PickedQuestion } from './fromSelection';
import { ReviewPage, type StageAi } from './ReviewPage';
import { SelectionTray } from './SelectionTray';
import { TargetPicker } from './TargetPicker';
import { TagAsYouGo } from './TagAsYouGo';
import { CoverageBar } from './CoverageBar';
import { TopicCards } from './TopicCards';
import { PartTopicPickerDialog, TopicPickerDialog, type PickerPatterns } from './TopicPickerDialog';
import {
  applyDraft,
  changeAt,
  draftOf,
  everyCode,
  hasTopic,
  partLines,
  patternAt,
  patternCodeOf,
  patternEditAt,
  savedByPart,
  targetName,
  ticksAt,
  toggleAt,
  type PartTarget,
} from './partTopics';
import { stateOfRow } from '@/library/sharedTags';
import { PatternsPage } from './PatternsPage';
import { PatternSortBoard, type SortRequest, type UnsortRequest } from './PatternSortBoard';
import { BANK_SCREEN_MESSAGES } from './QuestionBankScreen.messages';
import { topicName, topicTitle } from './topicText';
import {
  bulkTopicEdit,
  copyWrites,
  everywhere,
  replaceTopics,
  withoutTags,
  thenState,
  wholeQuestion,
  writeTags,
  type BulkTopicMode,
  type StateEdit,
  type TagEdit,
  type TagWrite,
} from '@/library/tagWrites';

const NONE: ReadonlySet<string> = new Set();
/** How long landing on a just-imported question waits for the index at most. */
const LANDING_WAIT_MS = 5_000;

type Picker = { mode: 'edit'; row: BankRow } | { mode: 'bulk'; topicMode: BulkTopicMode } | { mode: 'tag'; rows: BankRow[] };

type Words = Messages<typeof BANK_SCREEN_MESSAGES>;

const bulkModes = (m: Words): { value: BulkTopicMode; label: string }[] => [
  { value: 'add', label: m.bulkAdd },
  { value: 'remove', label: m.bulkRemove },
  { value: 'replace', label: m.bulkReplace },
];

const bulkText = (m: Words): Record<BulkTopicMode, { description: string; confirm: (ticked: number) => string; done: (q: number, w: number) => string }> => ({
  add: { description: m.bulkAddDesc, confirm: () => m.bulkAddConfirm, done: m.bulkAddDone },
  remove: { description: m.bulkRemoveDesc, confirm: () => m.bulkRemoveConfirm, done: m.bulkRemoveDone },
  replace: {
    description: m.bulkReplaceDesc,
    confirm: (ticked) => (ticked === 0 ? m.bulkClearConfirm : m.bulkReplaceConfirm),
    done: m.bulkReplaceDone,
  },
});


/**
 * The Question bank 題庫 as its own screen, opened from the start screen and left by
 * ← Home. Three levels: all topics (cards), one topic or search results (a review page
 * with a large preview), and the untagged questions (tag as you go). Esc goes up one.
 *
 * Writes (topics) go straight into the owning documents. That is safe only because the
 * start screen, which hosts this screen, replaces the editor: no in-memory copy of any
 * document can be saved over the write (`src/library/tagWrites.ts`).
 */
export function QuestionBankScreen({
  summaries,
  loaded,
  settings,
  onHome,
  onOpenDocument,
  onOpenWorksheet,
  onDocumentsChanged,
  onWriteLike,
  onNotice,
  onError,
  onLeaveLevel,
  onStartNew,
}: {
  summaries: WorksheetSummary[];
  loaded: boolean;
  /** The Settings gear. */
  settings?: ReactNode;
  onHome: () => void;
  /** Open a saved document the start screen's way; `then` runs once it is in the editor's store. */
  onOpenDocument: (docId: string, then?: () => void) => void;
  /** Open a document built here (already complete; the host saves it on open), in the
   *  language the bank was read in. */
  onOpenWorksheet: (worksheet: Worksheet, language: LanguageMode) => void;
  /** Saved documents changed under the start screen: re-read the list. */
  onDocumentsChanged: () => void;
  /** "✦ Write like this" on a question (the Question studio trial, k-0499); absent = no button. */
  onWriteLike?: (source: SourceQuestion, keyPoint?: string) => void;
  /** A result or failure: the host raises it as a notice (`notify`), never inline. */
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  /** The level changed: a result notice from the last one is done. An error stays until dismissed. */
  onLeaveLevel?: () => void;
  onStartNew: () => void;
}) {
  const m = useMessages(BANK_SCREEN_MESSAGES);
  const lang = useUiLanguage();
  const BULK_TEXT = bulkText(m);
  const { rows, status } = useBank();
  const registry = usePatternRegistry();
  // Coming back from a worksheet opened from here: the same level, filters and question.
  const [back] = useState(() => useBankReturn.getState().saved);
  const [level, setLevelState] = useState<BankLevel>(() => back?.level ?? readLevel());
  const [filters, setFilters] = useState<BankFilters>(back?.filters ?? DEFAULT_FILTERS);
  const [focusKey, setFocusKey] = useState<string | undefined>(back?.focusKey);
  // Which heading the stage's question was reached under (`RailEntry.key`): a question listed
  // twice is highlighted for the heading it was stepped to or clicked under.
  const [focusEntry, setFocusEntry] = useState<string>();
  // The cart: kept per tab across Open in worksheet, Home and a reload (`bankCart.ts`).
  const cart = useBankCart();
  const picks = useMemo(() => cart.picks.map(rowKey), [cart.picks]);
  // Emptied (Clear, or the last question taken off): the tray closes and its Undo floats in
  // the notice stack until closed or used; any later change to the list retires it.
  const notices = useNotices();
  const tray = useMessages(SELECTION_TRAY_MESSAGES);
  const listCleared = cart.cleared !== null;
  useEffect(() => {
    if (!listCleared) {
      notices.dismiss(LIST_CLEARED_NOTICE);
      return;
    }
    notices.notify(listClearedNotice(tray, useBankCart.getState()));
  }, [listCleared, notices, tray]);
  // Leaving the bank forgets the Undo, as closing the emptied tray did.
  useEffect(() => () => useBankCart.getState().dismissUndo(), []);
  const [railHidden, setRailHiddenState] = useState(readRailHidden);
  const [language, setLanguage] = useState<LanguageMode>(paperLanguage);
  const [version, setVersion] = useState<VersionMode>('teacher');
  const [picker, setPicker] = useState<Picker>();
  const [busy, setBusy] = useState(false);
  // Tag as you go: where in the untagged list, what is ticked, and what was saved this visit
  // (gone from the list at once, before the index catches up).
  const [tagIndex, setTagIndex] = useState(0);
  // Back from a worksheet, or in from an import: the question to land on (`tagRoot`), and
  // the questions listed first (`tagFirst`, an import's in the file's order) for this visit.
  const [landing, setLanding] = useState(back?.level.kind === 'untagged' ? back.tagRoot : undefined);
  const [tagFirst] = useState(back?.level.kind === 'untagged' ? back.tagFirst : undefined);
  // The index has taken in every save so far (`bankRowsNow`): a question still missing is gone.
  const [caughtUp, setCaughtUp] = useState(false);
  // Each pick on the question on screen is an edit (`partTopics.ts`), replayed on every copy
  // when it is saved; `at` is where the keys tag now (the whole question, or one part).
  const [chosenFor, setChosenFor] = useState<TagPicks>(NO_PICKS);
  const [tagged, setTagged] = useState<ReadonlySet<string>>(new Set());
  // What tag as you go saved this visit, newest last: ⌫ or ⌘Z takes the last one back.
  const [tagHistory, setTagHistory] = useState<TagSave[]>([]);
  // A question whose tags were just taken back, shown until the list holds it again.
  const [restoring, setRestoring] = useState<{ group: BankGroup; settled: boolean }>();
  const searchRef = useRef<HTMLInputElement>(null);
  // Every document write this screen makes, one at a time: tagging fast, or tagging while a
  // ✦ run writes, must never load a document before the last save to it lands.
  const [writes] = useState(createWriteQueue);
  // ✦ AI: one run at a time, for this visit. Leaving the screen stops it and waits for
  // its last write, so no document is written once the editor may hold it.
  const [bankAi] = useState(() => createBankAi({ store: worksheetStore, createRunDeps, loadGlossary, desktop: isDesktop, exclusive: writes.run }));
  const aiPhase = bankAi((s) => s.phase);
  const aiRun = useRef<{ level: BankLevel; side?: 'en' | 'zh' }>(undefined);
  useEffect(() => () => void bankAi.getState().settle(), [bankAi]);
  // ✦ Tag topics (k-0560): suggestions reviewed in a panel; only Accept writes, through the same queue.
  const [aiTag] = useState(() =>
    createAiTag({
      store: worksheetStore,
      createRunDeps,
      desktop: isDesktop,
      exclusive: writes.run,
      whyLanguage: () => (uiLanguage() === 'en' ? 'en' : 'zh'),
    }),
  );
  useEffect(() => {
    aiTag.getState().bind({ rows, patterns: (typeId) => teacherPatterns(rows, registry, typeId), onWritten: onDocumentsChanged });
  });
  const aiTagStatus = aiTag((s) => s.status);
  useEffect(() => () => void aiTag.getState().close(), [aiTag]);
  /** Stop any ✦ run and let its last write land, then go. */
  const afterAi = useCallback((then: () => void) => void bankAi.getState().settle().then(then), [bankAi]);
  const goHome = useCallback(() => afterAi(onHome), [afterAi, onHome]);

  const setLevel = useCallback((next: BankLevel) => {
    setLevelState(next);
    setLanding(undefined);
    writeLevel(next);
    setFocusKey(undefined);
    // A 題型 filter belongs to the topic it was set in.
    setFilters((current) => (current.pattern ? { ...current, pattern: undefined } : current));
  }, []);
  const goUp = useCallback(() => {
    const up = levelUp(level);
    if (up === 'home') {
      goHome();
      return;
    }
    setFilters((current) => ({ ...current, text: '' }));
    setLevel(up);
  }, [level, goHome, setLevel]);
  // A notice belongs to the level it was made on: another kind of level or another topic
  // clears it (§ onLeaveLevel). Narrowing the 題型 page's scope does not.
  const levelKey = level.kind === 'review' ? `review:${level.topic}` : level.kind;
  const shownLevel = useRef(levelKey);
  useEffect(() => {
    if (shownLevel.current === levelKey) return;
    shownLevel.current = levelKey;
    // Tag as you go's Undo belongs to that visit.
    setTagHistory([]);
    setRestoring(undefined);
    onLeaveLevel?.();
  }, [levelKey, onLeaveLevel]);
  const setRailHidden = (hidden: boolean) => {
    setRailHiddenState(hidden);
    writeRailHidden(hidden);
  };

  /* ---------------------------------------------------------------------------------- */
  /* Derived                                                                            */
  /* ---------------------------------------------------------------------------------- */

  const byKey = useMemo(() => new Map(rows.map((row) => [rowKey(row), row])), [rows]);
  const fullGroups = useMemo(() => new Map(groupRows(rows).map((group) => [group.rootId, group])), [rows]);
  const docLabels = useMemo(() => distinctDocLabels(rows), [rows]);
  const cover = useMemo(() => coverageOf(rows), [rows]);
  const classes = useMemo(() => classChoices(rows), [rows]);
  const classUsage = useMemo(() => latestClassUsage(rows, lang), [rows, lang]);
  const patternItems = useMemo(() => listPatterns(rows, registry), [rows, registry]);
  const patternTallies = useMemo(() => subTopicTallies(rows), [rows]);
  const sorting = useMemo(() => sortProgress(rows), [rows]);
  /** Each coarse topic's 題型, for its card: every one the 題型 map lists there, used or not, so the two agree. */
  const patternsByTopic = useMemo(() => {
    const map = new Map<string, PatternItem[]>();
    for (const item of patternItems) {
      const coarse = topicOf(item.topic)?.parent ?? item.topic;
      map.set(coarse, [...(map.get(coarse) ?? []), item]);
    }
    return map;
  }, [patternItems]);

  const topic = level.kind === 'review' ? level.topic : 'all';
  // The Filter's 題型: those in use within the topic on screen.
  const filterPatterns = useMemo(
    () => (topic === 'untagged' ? [] : listPatterns(rows, registry, topic === 'all' ? {} : { topic }).filter((item) => item.count > 0)),
    [rows, registry, topic],
  );
  // Teacher text counts toward a missing language when the preview shows it or AI Settings include it (as ✦ Fill).
  const [aiSettings] = useSettings(AI_SETTINGS);
  const teacherText = version === 'teacher' || aiSettings.includeTeacherText;
  const aiItems = aiPhase.kind === 'review' ? aiPhase.items : NO_ITEMS;
  const aiTones = useMemo(() => reviewTones(aiItems), [aiItems]);
  const sections = useMemo(() => {
    if (level.kind !== 'review') return [];
    const admitted = filterRows(rows, { ...filters, topic }, undefined, { teacherText });
    // A ✦ fill under "Missing 中文" would empty the list it filled: reviewed questions stay.
    const kept =
      filters.missing && aiTones.size > 0
        ? filterRows(rows, { ...filters, topic, missing: undefined }, undefined, { teacherText }).filter((row) => aiTones.has(row.rootId) && !admitted.includes(row))
        : [];
    // Sorted before the headings: each heading keeps the order; uses and dates read every copy.
    return railSections(sortGroups(groupRows([...admitted, ...kept]), filters.sort, fullGroups), topic, lang, language);
  }, [rows, filters, topic, level.kind, teacherText, aiTones, lang, language, fullGroups]);
  const order = useMemo(() => railOrder(sections), [sections]);
  const candidate = focusKey ? byKey.get(focusKey) : undefined;
  const candidateAt = entryIndex(order, candidate?.rootId, focusEntry);
  const focused = candidate && candidateAt >= 0 ? candidate : order[0]?.group.rows[0];
  const index = candidate && candidateAt >= 0 ? candidateAt : 0;

  // Picking (k-0569): the questions whose EDB topic several MCQ topics share, none chosen yet.
  const pickMode = level.kind === 'untagged' && level.pick === true;
  const untagged = useMemo(
    () =>
      level.kind !== 'untagged'
        ? []
        : pickMode
          ? firstThese(groupRows(rows).filter((group) => pickCodes(group.rows[0]).length > 0 && !tagged.has(group.rootId)), tagFirst)
          : firstThese(groupRows(filterRows(rows, { ...DEFAULT_FILTERS, topic: 'untagged' })).filter((group) => !tagged.has(group.rootId)), tagFirst),
    [rows, tagged, level.kind, pickMode, tagFirst],
  );
  const tagPosition = Math.min(tagIndex, Math.max(0, untagged.length - 1));
  const restoredAt = restoring ? untagged.findIndex((group) => group.rootId === restoring.group.rootId) : -1;
  // None while landing: the keys must not tag a question that is about to be replaced.
  const tagGroup = landing !== undefined ? undefined : restoring ? (restoredAt >= 0 ? untagged[restoredAt] : restoring.group) : untagged[tagPosition];
  const tagRow = tagGroup?.rows[0];
  // The question's own words, through the EDB glossary (loaded once tagging starts).
  const glossary = useGlossary(level.kind === 'untagged');
  const textHits = useMemo(() => (tagRow && glossary ? mcqTextTopics(textTopics(rowText(tagRow, glossary), glossary), schemeFor(tagRow.typeId)) : []), [tagRow, glossary]);
  const suggestions = useMemo(
    () => (!tagRow ? [] : pickMode ? pickCandidates(tagRow).slice(0, SUGGESTION_COUNT) : suggestTopics(tagRow, rows, undefined, textHits)),
    [tagRow, rows, textHits, pickMode],
  );
  const fromText = useMemo(() => (pickMode ? new Map<string, string[]>() : termsByTopic(textHits, suggestions, glossary)), [textHits, suggestions, glossary, pickMode]);
  const tagRoot = tagGroup?.rootId;
  // Picks belong to one question: the next one starts with nothing ticked, on the whole question.
  const picksHere = chosenFor.root === tagRoot ? chosenFor : NO_PICKS;
  const tagBase = useMemo(() => (tagRow ? draftOf(stateOfRow(tagRow)) : undefined), [tagRow]);
  const tagScheme = schemeFor(tagRow?.typeId);
  const tagDraft = useMemo(
    () => tagBase && picksHere.edits.reduce((state, edit) => applyDraft(state, edit, tagScheme), tagBase),
    [tagBase, picksHere.edits, tagScheme],
  );
  const tagAt = tagDraft?.slots.some((slot) => slot.key === picksHere.at) ? picksHere.at : undefined;
  const tagTicks = useMemo(() => (tagDraft ? ticksAt(tagDraft, tagAt, tagScheme) : undefined), [tagDraft, tagAt, tagScheme]);
  const chosen = tagTicks?.ticked ?? NONE;
  const tagTargets: PartTarget[] = tagDraft ? [undefined, ...tagDraft.slots.map((slot) => slot.key)] : [undefined];

  const untaggedAll = useMemo(() => untaggedRows(rows), [rows]);
  const aiBusy = aiPhase.kind === 'running' || (aiPhase.kind === 'review' && Boolean(aiPhase.busy)) || aiTagStatus !== 'idle';
  const pickedRows = picks.map((key) => byKey.get(key)).filter((row): row is BankRow => row !== undefined);
  const partsPicked = new Map(cart.picks.map((pick) => [rowKey(pick), pick.parts] as const));
  // Picks are questions: two copies of one question picked are one, and share its topics.
  const pickedByRoot = [...new Map(pickedRows.map((row) => [row.rootId, row])).values()];
  const pickedRoots = new Set(pickedByRoot.map((row) => row.rootId));
  const pickedTypes = [...new Set(pickedByRoot.map((row) => row.typeId))];
  // The list the bulk picker offers: every question long, every one not, else both (k-0841).
  const pickedSchemes = new Set(pickedByRoot.map((row) => schemeFor(row.typeId)));
  const pickedListType = pickedSchemes.size > 1 ? undefined : pickedSchemes.has('lq') ? 'structured' : 'mcq';
  const pickedMix = new Map(traySummary(pickedByRoot).mix.map(({ code, count }) => [code, count] as const));
  const pickedPatternMix = patternMix(pickedByRoot);
  // The editor's store still holds the document open last in this session, unless it was
  // opened from here only to look. Pinned for the visit: a topic saved here moves that
  // paper to the top of the list, and "Add to" must not follow it there. The picker
  // ("Adding to") changes it; the choice lasts until another document is opened.
  const [targetChoice, setTargetChoice] = useState<string>();
  const firstChoice = initialTargetChoice(summaries, rows, useWorksheetStore.getState().worksheet.id, useKeptTarget.getState().kept);
  if (targetChoice === undefined && firstChoice) setTargetChoice(firstChoice);
  const target = resolveTarget(targetChoice ?? firstChoice, summaries, rows);
  const targetPaper = target.kind === 'paper' ? target.summary : undefined;
  const inTarget = useMemo(() => rootsInPaper(rows, targetPaper?.id), [rows, targetPaper?.id]);
  const targetPapers = useMemo(() => paperTargets(summaries, rows), [summaries, rows]);
  const chooseTarget = (choice: string) => {
    setTargetChoice(choice);
    useKeptTarget.getState().keep({ targetId: choice, lookedAt: useWorksheetStore.getState().worksheet.id });
  };

  /* ---------------------------------------------------------------------------------- */
  /* Actions                                                                            */
  /* ---------------------------------------------------------------------------------- */

  const step = useCallback(
    (delta: number) => {
      const next = order[Math.min(order.length - 1, Math.max(0, index + delta))];
      if (!next) return;
      setFocusKey(rowKey(next.group.rows[0]));
      setFocusEntry(next.key);
    },
    [order, index],
  );
  const setPickParts = useCallback((row: BankRow, parts: readonly string[] | undefined) => useBankCart.getState().setParts(row, (key) => byKey.get(key)?.rootId, parts), [byKey]);
  const togglePick = useCallback((row: BankRow) => useBankCart.getState().toggle(row, (key) => byKey.get(key)?.rootId), [byKey]);
  // A pick whose question is gone (deleted, trashed, hidden) leaves the list, once the index
  // has caught up with the saved documents; a scan still running proves nothing.
  const noticeRef = useRef(onNotice);
  useEffect(() => {
    noticeRef.current = onNotice;
  });
  useEffect(() => {
    if (status.state !== 'ready') return;
    const dropped = useBankCart.getState().prune((key) => byKey.has(key));
    if (dropped > 0) {
      noticeRef.current(dropped === 1 ? m.droppedOne : m.droppedMany(dropped));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the notice reads the language it fires in
  }, [status.state, byKey]);
  const setFilter = (next: BankFilters) => setFilters(next);
  const onSearch = (text: string) => {
    setFilters((current) => ({ ...current, text }));
    const next = levelForSearch(level, text);
    if (next !== level) {
      setLevelState(next);
      if (next.kind !== 'review' || !next.search) writeLevel(next);
      setFocusKey(undefined);
    }
  };

  /** Read the given rows' questions from their documents, in order, with the bank's topics; a DRQ picked by its parts gives those. */
  const readQuestions = (list: readonly BankRow[]): Promise<PickedQuestion[]> => readPicks(worksheetStore, list.map((row) => ({ ...row, parts: partsPicked.get(rowKey(row)) })));

  /** Copies left as they were, named; what did save is said first, so a partial write reads as one. */
  const report = (failed: { docId: string; reason: string }[], saved: number) => {
    const title = (id: string) => summaries.find((s) => s.id === id)?.title ?? m.aWorksheet;
    const lines = failed.map((f) => m.notChanged(title(f.docId), f.reason));
    onError([...(saved > 0 ? [m.savedIn(saved)] : []), ...lines].reduce(m.then));
  };

  /** One write at a time: tagging fast must never load a document before the last save lands. */
  const writeTopics = (list: TagWrite[], edit: TagEdit | StateEdit, done?: (saved: number) => string) => {
    const run = async () => {
      const result = await writeTags(worksheetStore, list, edit);
      if (result.saved.length > 0) onDocumentsChanged();
      if (result.failed.length > 0) report(result.failed, result.saved.length);
      else if (done && result.saved.length > 0) onNotice(done(result.saved.length));
    };
    return writes.run(run);
  };

  /** "New worksheet / Paper 1 / Paper 2 from these": a new document of the picker's type. */
  const newDocument = async (documentType: NewTargetType) => {
    await bankAi.getState().settle();
    setBusy(true);
    try {
      const picked = await readQuestions(pickedRows);
      if (picked.length === 0) {
        onError(m.noLongerSaved);
        return;
      }
      if (documentType === 'classroom') {
        onOpenWorksheet(worksheetFromPicks(picked, language), language);
        useBankCart.getState().reset();
        return;
      }
      // An exam paper opens empty, then takes the picks the way Add to does: each into the
      // section for its type, ahead of the closing line, one ⌘Z, the 題庫 review on them.
      onOpenWorksheet(paperForPicks(picked, documentType, language), language);
      const { inserted } = addPicksToOpenDocument(picked);
      if (inserted.length > 0) useBankCart.getState().reset();
      if (inserted[0]) revealQuestion(inserted[0]);
    } finally {
      setBusy(false);
    }
  };

  const addTo = async (list: readonly BankRow[], target: WorksheetSummary) => {
    await bankAi.getState().settle();
    setBusy(true);
    try {
      const picked = await readQuestions(list);
      if (picked.length === 0) {
        onError(m.noLongerSaved);
        return;
      }
      // All already there: stay here and say so. The open re-checks against what it loads.
      const saved = await worksheetStore.load(target.id).catch(() => undefined);
      const { fresh, skipped } = saved ? splitAlreadyInPaper(saved, picked) : { fresh: picked, skipped: [] };
      if (fresh.length === 0) {
        onNotice(nothingAddedText(skipped.length, target.title, lang));
        return;
      }
      // Opened the start screen's way, then inserted through the store (`addToOpen.ts`),
      // scrolled to the first copy once the sheets are laid out.
      onOpenDocument(target.id, () => {
        const { inserted } = addPicksToOpenDocument(picked);
        if (inserted.length > 0) useBankCart.getState().reset();
        if (inserted[0]) revealQuestion(inserted[0]);
      });
    } finally {
      setBusy(false);
    }
  };

  /**
   * Open the question where it sits in its worksheet; the editor's back button returns here.
   * Only to look: "Add to" keeps its target.
   */
  const openRow = (row: BankRow) =>
    afterAi(() => {
      const keep = { targetId: targetChoiceOf(target), lookedAt: row.docId };
      onOpenDocument(row.docId, () => {
        useKeptTarget.getState().keep(keep);
        afterOpen(row.questionId, { level, filters, focusKey: level.kind === 'review' ? rowKey(row) : undefined, ...(level.kind === 'untagged' ? { tagRoot, tagFirst } : {}) });
      });
    });

  // Land on that question once the list holds it. One an import just saved may not be
  // indexed yet (the stored rows come first), so wait for the index to catch up before
  // giving up on it; a list read before then would land on some other question.
  const landingAtStart = useRef(landing !== undefined);
  useEffect(() => {
    if (!landingAtStart.current) return;
    let live = true;
    const done = () => live && setCaughtUp(true);
    const stop = setTimeout(done, LANDING_WAIT_MS);
    void bankRowsNow().then(done, done);
    return () => {
      live = false;
      clearTimeout(stop);
    };
  }, []);
  const landAt = landing === undefined ? undefined : tagLanding(untagged.map((group) => group.rootId), landing, caughtUp);
  if (landAt !== undefined) {
    setTagIndex(landAt);
    setLanding(undefined);
  }

  /* ✦ AI: Fill missing 中文 / English and Check terms, over the shown copies. */
  const skippedReport = (skipped: CopySkip[], saved: number) => {
    const byDoc = new Map<string, string>();
    for (const skip of skipped) if (!byDoc.has(skip.docId)) byDoc.set(skip.docId, skip.reason);
    report([...byDoc].map(([docId, reason]) => ({ docId, reason })), saved);
  };
  const runAi = (verb: BankVerbId, list: BankRow[]) => {
    if (verb === 'tag' || verb === 'tag.again') {
      void aiTag.getState().start(list, { again: verb === 'tag.again' });
      return;
    }
    const snapshot = rows;
    const units = list.map((row) => unitOf(row, docLabels));
    const copiesOf = (unit: BankUnit) => identicalCopies(snapshot, unit);
    const hooks = { onWritten: onDocumentsChanged, onSkipped: skippedReport, onNotice };
    aiRun.current = { level, ...(verb === 'terms' ? {} : { side: verb === 'fill.zh' ? ('zh' as const) : ('en' as const) }) };
    void bankAi
      .getState()
      .start(verb === 'terms' ? { verb: 'terms', units, copiesOf } : { verb: 'fill', side: verb === 'fill.zh' ? 'zh' : 'en', includeTeacher: teacherText, units, copiesOf }, hooks);
  };

  /**
   * Tag as you go: every copy of the question on screen gets the picks (each part its own,
   * on a question with parts), then the next appears. `extra`: one more pick first (All topics).
   */
  const saveTags = (extra?: StateEdit) => {
    if (!tagGroup || !tagBase) return;
    const edits = extra ? [...picksHere.edits, extra] : picksHere.edits;
    const saved = edits.reduce((state, edit) => applyDraft(state, edit, tagScheme), tagBase);
    if (!hasTopic(saved, tagScheme)) return;
    const root = tagGroup.rootId;
    if (restoring) {
      if (restoredAt >= 0) setTagIndex(restoredAt);
      setRestoring(undefined);
    }
    setTagged((current) => new Set(current).add(root));
    // Exactly what this save added: a question being picked keeps the EDB codes it came with.
    const before = new Set(everyCode(tagBase));
    setTagHistory((current) => [...current, { group: tagGroup, codes: everyCode(saved).filter((code) => !before.has(code)), parts: savedByPart(saved, tagScheme) }]);
    void writeTopics(copyWrites(rows, [root]), thenState(...edits));
  };

  /**
   * Take the last save back: one write per copy, taking off exactly the topics it added,
   * from every part (and their 題型; the question had no topic before, or it would not
   * have been here). The question comes back on screen at once and stays until the list
   * holds it again.
   */
  const undoTagSave = () => {
    const last = tagHistory[tagHistory.length - 1];
    if (!last) return;
    const root = last.group.rootId;
    setTagHistory((current) => current.slice(0, -1));
    setTagged((current) => {
      const next = new Set(current);
      next.delete(root);
      return next;
    });
    setChosenFor({ root, edits: [], at: undefined });
    setRestoring({ group: last.group, settled: false });
    void writeTopics(copyWrites(rows, [root]), everywhere(withoutTags(last.codes))).then(() =>
      setRestoring((current) => (current?.group.rootId === root ? { ...current, settled: true } : current)),
    );
  };

  // Back in the list (the index has caught up with the undo): point at it there.
  if (restoring?.settled && restoredAt >= 0) {
    setTagIndex(restoredAt);
    setRestoring(undefined);
  }
  const stepTag = (delta: number) => {
    setRestoring(undefined);
    setTagIndex(Math.max(0, tagPosition + delta));
  };

  /** The 題型 picker for questions of one type; `initial` from a row's own 題型. */
  const pickerPatterns = (typeId: string, row?: BankRow): PickerPatterns => ({
    typeId,
    kind: typeName(typeId),
    names: (code) => patternNames(rows, registry, code, typeId),
    initial: row
      ? Object.fromEntries(
          row.tags.filter(holdsPatterns).flatMap((code) => {
            const name = rowPattern(row, code);
            return name ? [[code, name] as const] : [];
          }),
        )
      : undefined,
  });

  /* 題型 manage page: the registry, then every copy of every question using it. */
  const patternDone = (message: string) => (saved: number) => m.patternDone(message, saved);
  const createPattern = (pattern: PatternId) => {
    void registerPatterns([pattern]).then(() => onNotice(m.patternAdded(pattern.name)));
  };
  const renamePattern = (item: PatternItem, to: string) => {
    const list = patternWrites(rows, item);
    void renameRegisteredPattern(item, to);
    if (list.length === 0) onNotice(m.patternRenamed(to));
    else void writeTopics(list, renamePatternEdit(item.topic, item.name, to), patternDone(m.patternRenamed(to)));
  };
  // Only an empty 題型 changes kind (the map offers no other): the registry alone changes.
  const retypePattern = (item: PatternItem, typeId: string) => {
    void retypeRegisteredPattern(item, typeId).then(() => onNotice(m.patternRetyped(item.name, typeName(typeId))));
  };
  const mergePattern = (item: PatternItem, into: PatternItem) => {
    const list = patternWrites(rows, item);
    void renameRegisteredPattern(item, into.name);
    if (list.length === 0) onNotice(m.patternMerged(into.name));
    else void writeTopics(list, renamePatternEdit(item.topic, item.name, into.name), patternDone(m.patternMerged(into.name)));
  };
  const deletePattern = (item: PatternItem) => {
    const list = patternWrites(rows, item);
    void unregisterPattern(item);
    if (list.length === 0) onNotice(m.patternDeleted(item.name));
    else void writeTopics(list, removePatternEdit(item.topic, item.name), patternDone(m.patternDeleted(item.name)));
  };
  const showPattern = (item: PatternId) => {
    setLevel({ kind: 'review', topic: item.topic });
    setFilters((current) => ({ ...current, text: '', pattern: { topic: item.topic, typeId: item.typeId, name: item.name } }));
  };
  /**
   * The sort board: the 題型 is registered under each of the questions' types, then every
   * copy of each question takes it where it holds the sub-topic (`sortIntoEdit`). Undo
   * clears it again (they had none: only unsorted questions are on the board) and drops
   * the names that sort created.
   */
  const sortIntoPattern = (request: SortRequest) => {
    void registerPatterns(request.typeIds.map((typeId) => ({ topic: request.topic, typeId, name: request.name })));
    void writeTopics(copyWrites(rows, request.roots), wholeQuestion(sortIntoEdit(request.topic, request.name)));
  };
  const unsortPattern = (request: UnsortRequest) => {
    void writeTopics(copyWrites(rows, request.roots), everywhere(unsortEdit(request.topic))).then(() =>
      Promise.all(request.created.map((pattern) => unregisterPattern(pattern))),
    );
  };
  const toggleChosen = (code: string) => {
    if (!tagDraft) return;
    const edit = toggleAt(tagDraft, tagAt, code, !chosen.has(code));
    setChosenFor({ root: tagRoot, edits: [...picksHere.edits, edit], at: tagAt });
  };
  /** Where the keys tag: the whole question, or one part or sub-part. */
  const setTagAt = (at: PartTarget) => setChosenFor({ root: tagRoot, edits: picksHere.edits, at });
  const stepTagAt = (delta: number) => {
    const at = tagTargets.indexOf(tagAt);
    setTagAt(tagTargets[Math.min(tagTargets.length - 1, Math.max(0, at + delta))]);
  };

  // The review walks the stage: each item's question comes on screen, in the level the run
  // started from; a fill's review shows the side it wrote, as the editor's does.
  const aiIndex = aiPhase.kind === 'review' ? aiPhase.index : -1;
  const aiCurrent = aiPhase.kind === 'review' ? aiPhase.items[aiPhase.index] : undefined;
  const reviewing = aiPhase.kind === 'review';
  useEffect(() => {
    if (!reviewing || !aiRun.current) return;
    // Check terms reads the 中文 against the English: an English-only preview shows both.
    const side = aiRun.current.side;
    if (side) setLanguage((current) => (current === 'bilingual' || current === side ? current : side));
    else setLanguage((current) => (current === 'en' ? 'bilingual' : current));
  }, [reviewing]);
  const revealRef = useRef<(item: BankReviewItem) => void>(() => undefined);
  useEffect(() => {
    revealRef.current = (item) => {
      const origin = aiRun.current?.level;
      if (level.kind !== 'review' && origin?.kind === 'review') {
        setLevelState(origin);
        writeLevel(origin);
      }
      setFocusKey(rowKey(item.unit));
    };
  });
  useEffect(() => {
    if (aiCurrent) revealRef.current(aiCurrent);
  }, [aiCurrent, aiIndex]);

  /* ---------------------------------------------------------------------------------- */
  /* Keyboard                                                                           */
  /* ---------------------------------------------------------------------------------- */

  // One window listener reading the latest render. Every window key listener fires, so
  // this one stands down while any dialog or popover owns the keyboard, and never takes a
  // key from a text field or select (nor calls preventDefault on one).
  const keyRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  const handleKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || isModalLayerOpen() || picker) return;
    const target = event.target as HTMLElement | null;
    const typing = isTypingTarget(target);
    // Tag as you go: ⌫ or ⌘Z / Ctrl+Z takes the last save back.
    const undoChord = (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'z';
    const backspace = event.key === 'Backspace' && !event.metaKey && !event.ctrlKey && !event.altKey;
    if (level.kind === 'untagged' && !typing && (undoChord || backspace) && tagHistory.length > 0) {
      event.preventDefault();
      undoTagSave();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const tag = target?.tagName;
    // A focused button keeps Space and Enter for itself, except the preview toggles
    // (radios, where Space would re-pick the picked option), so Space still selects.
    const onButton =
      (tag === 'BUTTON' && target?.getAttribute('role') !== 'radio') ||
      (tag === 'INPUT' && (target as HTMLInputElement).type === 'checkbox');

    if (event.key === 'Escape') {
      // A field holding text took its Esc already (`escapeClears`); an empty one lets go.
      if (typing) (target as HTMLElement).blur();
      goUp();
      return;
    }
    if (typing) return;
    if (event.key === '/' && level.kind !== 'untagged' && level.kind !== 'patterns' && level.kind !== 'sort') {
      event.preventDefault();
      searchRef.current?.focus();
      return;
    }

    if (level.kind === 'review') {
      const down = event.key === 'ArrowDown' || event.key === 'ArrowRight' || event.key === 'j' || event.key === 'J';
      const up = event.key === 'ArrowUp' || event.key === 'ArrowLeft' || event.key === 'k' || event.key === 'K';
      if (down || up) {
        event.preventDefault();
        step(down ? 1 : -1);
        return;
      }
      if ((event.key === 'o' || event.key === 'O') && focused) {
        event.preventDefault();
        openRow(focused);
        return;
      }
      if (event.key === ' ' && !onButton && focused) {
        event.preventDefault();
        togglePick(focused);
      }
      return;
    }

    if (level.kind === 'untagged' && tagGroup) {
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        stepTag(event.key === 'ArrowRight' ? 1 : -1);
        return;
      }
      if ((event.key === 'o' || event.key === 'O') && tagRow) {
        event.preventDefault();
        openRow(tagRow);
        return;
      }
      // [ and ] move along the parts: the whole question, (a), (a)(i), … (b).
      if ((event.key === '[' || event.key === ']') && tagTargets.length > 1) {
        event.preventDefault();
        stepTagAt(event.key === ']' ? 1 : -1);
        return;
      }
      const digit = Number(event.key);
      if (Number.isInteger(digit) && digit >= 1 && digit <= suggestions.length + 1) {
        event.preventDefault();
        if (digit <= suggestions.length) toggleChosen(suggestions[digit - 1]);
        else setPicker({ mode: 'tag', rows: tagGroup.rows });
        return;
      }
      // Enter saves, except on a button that is not one of the keys or parts (its own click stands).
      const tagButton = target?.hasAttribute('data-tag-key') || target?.hasAttribute('data-tag-part') || target?.hasAttribute('data-tag-save');
      if (event.key === 'Enter' && (!onButton || tagButton)) {
        event.preventDefault();
        saveTags();
      }
    }
  };
  useEffect(() => {
    keyRef.current = handleKey;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => keyRef.current(event);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /* ---------------------------------------------------------------------------------- */
  /* Render                                                                             */
  /* ---------------------------------------------------------------------------------- */

  const stageAi = ((): StageAi | undefined => {
    if (!focused || aiItems.length === 0) return undefined;
    const mine = aiItems.filter((item) => item.unit.rootId === focused.rootId);
    if (mine.length === 0) return undefined;
    const item = aiCurrent && aiCurrent.unit.rootId === focused.rootId ? aiCurrent : mine[0];
    const at = aiItems.indexOf(item);
    const busyNow = aiPhase.kind === 'review' && Boolean(aiPhase.busy);
    return {
      note: <BankAiNote item={item} busy={busyNow} onFix={item.fix ? () => void bankAi.getState().applyItem(at) : undefined} />,
      marks: mine.flatMap((entry) => entry.marks),
    };
  })();

  const scanning = status.state === 'scanning';
  const reviewCount = order.length;
  const noDocuments = loaded && summaries.length === 0;

  const crumb = (() => {
    if (level.kind === 'topics') return <h1 className="font-display text-[19px] font-normal text-ink">{m.bankTitle}</h1>;
    if (level.kind === 'untagged') {
      return (
        <h1 className="text-[13.5px] text-ink-muted">
          <b className="font-semibold text-ink">{pickMode ? m.pickTitle : m.untagged}</b> · {m.leftBefore}<span className="tabular-nums">{untagged.length}</span>
          {m.leftAfter}
        </h1>
      );
    }
    if (level.kind === 'patterns') return <h1 className="text-[13.5px] font-semibold text-ink">{m.patternsTitle}</h1>;
    if (level.kind === 'sort') {
      return <h1 className="text-[13.5px] font-semibold text-ink">{m.sortTitle(level.topic, topicName(level.topic, language))}</h1>;
    }
    const found = level.topic === 'all' ? undefined : (viewTopicOf(level.topic) ?? viewTopicOf(level.topic, 'lq'));
    return (
      <h1 className="min-w-0 truncate text-[13.5px] text-ink-muted">
        {found ? (
          <>
            <b className="font-semibold text-ink">{found.parent ?? found.code}</b> {topicName(found.code, language, 'wide')}
          </>
        ) : (
          <b className="font-semibold text-ink">{level.search ? m.searchResults : m.allQuestionsTitle}</b>
        )}{' '}
        · <span className="tabular-nums">{reviewCount}</span>
      </h1>
    );
  })();

  const emptyReview = (() => {
    if (scanning && rows.length === 0) return <p role="status">{m.reading(status.done, status.total)}</p>;
    const active = activeFilters({ ...filters, topic: 'all' }, lang, language);
    const where = level.kind === 'review' && level.topic !== 'all' ? topicName(level.topic, language) : '';
    if (active.length === 0) return <p>{m.noQuestionsYet(where)}</p>;
    return (
      <>
        <p>
          {m.nothingMatches(where, active.map((filter) => filter.label).join(' · '))}
        </p>
        <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
          {active.map((filter) => (
            <TextButton key={filter.key} onClick={() => setFilters((current) => clearFilter(current, filter.key))}>
              {m.clearFilter(filter.label)}
            </TextButton>
          ))}
        </p>
      </>
    );
  })();

  return (
    <ViewLanguageProvider value={language}>
    <div className="zone-light flex h-full min-h-0 flex-col bg-surface text-ink">
      <header className="flex h-12 shrink-0 items-center gap-3.5 whitespace-nowrap border-b border-line bg-surface px-4">
        <button
          type="button"
          onClick={level.kind === 'topics' ? goHome : goUp}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-[13px] text-ink-muted transition-colors duration-150 ease-out-soft hover:bg-surface-sunken hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          ← {level.kind === 'topics' ? m.home : level.kind === 'patterns' ? m.bankBack : level.kind === 'sort' ? m.patternsBack : m.topicsBack}
        </button>
        {crumb}
        <span className="flex-1" />
        {level.kind === 'untagged' ? (
          <>
            <span className="text-[12px] text-ink-subtle">{m.tagHint}</span>
            <BankAiMenu
              question={tagRow}
              list={[]}
              shown={[]}
              untagged={untaggedAll}
              only={['tag']}
              teacherText={teacherText}
              disabled={aiBusy}
              onRun={runAi}
            />
          </>
        ) : level.kind === 'patterns' || level.kind === 'sort' ? null : (
          <label className="relative w-[min(340px,32vw)] min-w-[200px]">
            <span className="sr-only">{m.searchLabel}</span>
            <input
              ref={searchRef}
              type="search"
              value={filters.text}
              placeholder={
                level.kind === 'review' && level.topic !== 'all' ? m.searchIn(topicName(level.topic, language)) : m.searchAll
              }
              onChange={(event) => onSearch(event.target.value)}
              onKeyDown={(event) => {
                // Esc with text clears only; an empty field's Esc goes up a level (`handleKey`).
                if (escapeClears(event, filters.text, () => onSearch(''))) return;
                if (event.key === 'ArrowDown' && level.kind === 'review') {
                  // From the field straight into the list.
                  event.currentTarget.blur();
                }
              }}
              className="h-8 w-full rounded-lg border border-transparent bg-surface-sunken pl-8 pr-2.5 text-[12.5px] text-ink outline-none transition-colors placeholder:text-ink-subtle focus:border-accent focus:bg-surface focus:ring-2 focus:ring-accent/25"
            />
            <SearchGlyph />
          </label>
        )}
        {level.kind === 'review' && (
          <FilterPopover filters={filters} classes={classes} patterns={filterPatterns} scope={topic} onChange={setFilter} />
        )}
        {level.kind === 'review' && (
          <BankAiMenu
            question={focused}
            list={pickedByRoot}
            shown={[...new Map(order.map((entry) => [entry.group.rootId, entry.group.rows[0]])).values()]}
            untagged={untaggedAll}
            teacherText={teacherText}
            disabled={aiBusy}
            onRun={runAi}
          />
        )}
        {(level.kind === 'topics' || level.kind === 'review') && rows.length > 0 && (
          <button
            type="button"
            onClick={() => setLevel({ kind: 'patterns' })}
            title={m.patternsButtonTitle}
            className="shrink-0 cursor-pointer rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[12.5px] text-ink-muted transition-colors duration-150 ease-out-soft hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {m.patternsButton}
          </button>
        )}
        {level.kind === 'topics' && (
          <span className="text-[12px] tabular-nums text-ink-subtle" role={scanning ? 'status' : undefined}>
            {scanning ? m.reading(status.done, status.total) : bankCountLabel(cover, lang)}
          </span>
        )}
        {settings}
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col">
      {level.kind === 'topics' && !noDocuments && (
        <CoverageBar coverage={cover} onTopic={(code) => setLevel({ kind: 'review', topic: code })} />
      )}

      {level.kind === 'topics' && (
        <div className="scroll-slim min-h-0 flex-1 overflow-y-auto px-7 py-[22px]">
          {noDocuments ? (
            <div className="mx-auto max-w-[1280px]">
              <p className="max-w-md text-[13px] leading-relaxed text-ink-muted">{m.noDocuments}</p>
              <TextButton onClick={onStartNew}>{m.startClassroom}</TextButton>
            </div>
          ) : (
            <TopicCards
              coverage={cover}
              patterns={patternsByTopic}
              onPatterns={(code) => setLevel({ kind: 'patterns', topic: code })}
              classUsage={classUsage}
              onTopic={(code) => setLevel({ kind: 'review', topic: code })}
              onUntagged={() => {
                setTagIndex(0);
                setLevel({ kind: 'untagged' });
              }}
              onPick={() => {
                setTagIndex(0);
                setLevel({ kind: 'untagged', pick: true });
              }}
              onAll={() => setLevel({ kind: 'review', topic: 'all' })}
              onClassGap={(choice) => {
                setFilters({ ...DEFAULT_FILTERS, notUsedWith: choice });
                setLevel({ kind: 'review', topic: 'all' });
              }}
            />
          )}
        </div>
      )}

      {level.kind === 'review' && (
        <ReviewPage
          state={{
            sections,
            order,
            focused,
            index,
            picked: pickedRoots,
            pickedParts: new Map(pickedRows.map((row) => [row.rootId, partsPicked.get(rowKey(row))])),
            railHidden,
            language,
            version,
            usedWith: filters.notUsedWith,
            docLabels,
            aiTones,
            inTarget,
            ...(filters.sort && filters.sort !== 'newest' ? { sortedBy: sortLabel(filters.sort, lang) } : {}),
          }}
          targetPicker={<TargetPicker target={target} papers={targetPapers} labels={docLabels} onChoose={chooseTarget} />}
          stageAi={stageAi}
          fullGroup={focused ? fullGroups.get(focused.rootId) : undefined}
          empty={emptyReview}
          onFocus={(row, entry) => {
            setFocusKey(rowKey(row));
            if (entry) setFocusEntry(entry);
          }}
          onStep={step}
          onPick={togglePick}
          onPickParts={setPickParts}
          onRailHidden={setRailHidden}
          onLanguage={setLanguage}
          onVersion={setVersion}
          onEditTopics={(row) => setPicker({ mode: 'edit', row })}
          onWriteLike={onWriteLike}
          onPattern={showPattern}
          onOpen={openRow}
        />
      )}

      {/* Waiting to land: nothing yet, rather than a question that is about to be replaced. */}
      {level.kind === 'untagged' && landing !== undefined && <div className="min-h-0 flex-1 bg-[var(--chrome-sunken)]" />}

      {level.kind === 'untagged' && landing === undefined && (
        <TagAsYouGo
          row={tagRow}
          position={restoring && restoredAt < 0 ? 0 : restoring ? restoredAt : tagPosition}
          left={untagged.length + (restoring && restoredAt < 0 ? 1 : 0)}
          lastSaved={tagHistory.length > 0 ? tagSaveText(tagHistory[tagHistory.length - 1], m, language) : undefined}
          onUndo={undoTagSave}
          suggestions={suggestions}
          fromText={fromText}
          chosen={chosen}
          partial={tagTicks?.partial}
          canSave={tagDraft !== undefined && hasTopic(tagDraft, tagScheme)}
          parts={
            tagDraft && tagDraft.slots.length > 0
              ? { lines: partLines(tagDraft, tagScheme), at: tagAt, name: targetName(tagDraft, tagAt), onAt: setTagAt }
              : undefined
          }
          language={language}
          busy={false}
          mode={pickMode ? 'pick' : 'untagged'}
          onToggle={toggleChosen}
          onAllTopics={() => tagGroup && setPicker({ mode: 'tag', rows: tagGroup.rows })}
          onSave={() => saveTags()}
          onStep={stepTag}
          onDone={() => setLevel(TOPICS_LEVEL)}
          onOpen={() => tagRow && openRow(tagRow)}
        />
      )}

      {level.kind === 'patterns' && (
        <PatternsPage
          rows={rows}
          language={language}
          items={patternItems}
          tallies={patternTallies}
          progress={sorting}
          hasQuestions={rows.length > 0}
          scope={level.topic}
          busy={busy}
          readOnly={isReadOnlyRegistry(registry)}
          onScope={(scope) => setLevel({ kind: 'patterns', topic: scope })}
          onCreate={createPattern}
          onRename={renamePattern}
          onRetype={retypePattern}
          onMerge={mergePattern}
          onDelete={deletePattern}
          onShow={showPattern}
          onSort={(code) => setLevel({ kind: 'sort', topic: code })}
          onSortInto={sortIntoPattern}
          onUnsort={unsortPattern}
          onStartNew={onStartNew}
        />
      )}

      {level.kind === 'sort' && (
        <PatternSortBoard
          key={level.topic}
          topic={level.topic}
          rows={rows}
          items={patternItems}
          language={language}
          busy={busy}
          nextTopic={topicsToSort(sorting, 9).find((entry) => entry.topic !== level.topic)?.topic}
          onSortInto={sortIntoPattern}
          onUnsort={unsortPattern}
          onNext={(code) => setLevel({ kind: 'sort', topic: code })}
          onDone={() => setLevel({ kind: 'patterns' })}
        />
      )}
      <BankAiBar run={bankAi} left={level.kind === 'review' ? (railHidden ? 52 : 300) : 0} />
      {aiTagStatus !== 'idle' && (
        <AiTagPanel run={aiTag} language={language} patterns={(typeId) => pickerPatterns(typeId)} onClose={() => void aiTag.getState().close()} />
      )}
      </div>

      {pickedRows.length > 0 && level.kind !== 'untagged' && level.kind !== 'patterns' && level.kind !== 'sort' && (
        <SelectionTray
          rows={pickedRows}
          partsOf={(row) => partsPicked.get(rowKey(row))}
          target={target}
          busy={busy}
          onRemove={cart.remove}
          onMove={cart.move}
          onSortByType={() => cart.sortByType((key) => byKey.get(key)?.typeId)}
          onClear={cart.clear}
          onSetTopic={() => setPicker({ mode: 'bulk', topicMode: 'add' })}
          onAdd={() => void (target.kind === 'paper' ? addTo(pickedRows, target.summary) : newDocument(target.documentType))}
        />
      )}

      {picker?.mode === 'edit' && hasParts(picker.row) && (
        <PartTopicPickerDialog
          title={m.topics}
          description={m.partDescription(editDescription(picker.row, copyWrites(rows, [picker.row.rootId]).length, m))}
          state={draftOf(stateOfRow(picker.row))}
          typeId={picker.row.typeId}
          patterns={{ typeId: picker.row.typeId, kind: typeName(picker.row.typeId), names: (code) => patternNames(rows, registry, code, picker.row.typeId) }}
          confirmLabel={m.saveTopics}
          onClose={() => setPicker(undefined)}
          onDone={(edit) => {
            const row = picker.row;
            setPicker(undefined);
            if (edit) void writeTopics(copyWrites(rows, [row.rootId]), edit, () => m.topicsSaved);
          }}
        />
      )}
      {picker?.mode === 'edit' && !hasParts(picker.row) && (
        <TopicPickerDialog
          title={m.topics}
          description={editDescription(picker.row, copyWrites(rows, [picker.row.rootId]).length, m)}
          initial={picker.row.tags}
          typeId={picker.row.typeId}
          patterns={pickerPatterns(picker.row.typeId, picker.row)}
          confirmLabel={m.saveTopics}
          onClose={() => setPicker(undefined)}
          onDone={(codes, picked) => {
            const row = picker.row;
            setPicker(undefined);
            void writeTopics(
              copyWrites(rows, [row.rootId]),
              thenEdit(replaceTopics(codes), setPatternsEdit(patternEdits(picked.patterns, true))),
              () => m.topicsSaved,
            );
          }}
        />
      )}
      {picker?.mode === 'bulk' && (
        <TopicPickerDialog<BulkTopicMode>
          title={m.bulkTitle(pickedRoots.size)}
          description={m.bulkDescription(BULK_TEXT[picker.topicMode].description, pickedByRoot.some(hasParts))}
          initial={[]}
          typeId={pickedListType}
          modes={{
            label: m.bulkModes,
            value: picker.topicMode,
            options: bulkModes(m),
            onChange: (topicMode) => setPicker({ mode: 'bulk', topicMode }),
          }}
          present={pickedMix}
          allowEmpty={picker.topicMode === 'replace'}
          patterns={
            picker.topicMode === 'remove'
              ? undefined
              : pickedTypes.length === 1
                ? { ...pickerPatterns(pickedTypes[0]), clearable: true }
                : { kind: 'mixed', names: () => [], clearable: true, present: pickedPatternMix }
          }
          patternRemoval={picker.topicMode === 'remove' ? pickedPatternMix : undefined}
          patternNote={
            picker.topicMode !== 'remove' && pickedTypes.length > 1
              ? m.bulkPatternNote
              : undefined
          }
          confirmLabel={BULK_TEXT[picker.topicMode].confirm}
          onClose={() => setPicker(undefined)}
          onDone={(codes, picked) => {
            const mode = picker.topicMode;
            const count = pickedRoots.size;
            const patternChanges = patternEdits(picked.patterns);
            setPicker(undefined);
            if (codes.length === 0 && mode !== 'replace' && Object.keys(patternChanges).length === 0) return;
            const onlyPatterns = codes.length === 0 && mode !== 'replace';
            const edit = thenEdit(bulkTopicEdit(mode, codes), setPatternsEdit(patternChanges));
            void writeTopics(copyWrites(rows, pickedRoots), edit, (saved) =>
              onlyPatterns ? m.bulkPatternsDone(count, saved) : BULK_TEXT[mode].done(count, saved),
            );
          }}
        />
      )}
      {picker?.mode === 'tag' && tagDraft && (
        <TopicPickerDialog
          title={tagDraft.slots.length > 0 ? m.tagTitleParts(targetName(tagDraft, tagAt, lang)) : m.tagTitle}
          description={
            tagDraft.slots.length === 0
              ? m.tagDescOne
              : tagAt === undefined
                ? m.tagDescWhole
                : m.tagDescPart(targetName(tagDraft, tagAt, lang))
          }
          initial={[...chosen]}
          typeId={tagRow?.typeId}
          patterns={
            tagRow
              ? {
                  ...pickerPatterns(tagRow.typeId),
                  initial: Object.fromEntries(
                    [...chosen].flatMap((topic) => {
                      // A 題型 hangs on the topic's EDB sub-topic (k-0569).
                      const code = patternCodeOf(topic, derivedTags(tagDraft), tagScheme);
                      const name = code ? patternAt(tagDraft, tagAt, code).name : undefined;
                      return code && name ? [[code, name] as const] : [];
                    }),
                  ),
                }
              : undefined
          }
          confirmLabel={tagDraft.slots.length > 0 ? m.done : m.saveNext}
          onClose={() => setPicker(undefined)}
          onDone={(codes, picked) => {
            setPicker(undefined);
            const edit = thenState(
              changeAt(tagDraft, tagAt, [...chosen], codes),
              ...Object.entries(patternEdits(picked.patterns)).map(([code, name]) => patternEditAt(tagDraft, tagAt, code, name)),
            );
            // With parts, the picks stay on screen to refine; without, saving moves on, as the keys do.
            if (tagDraft.slots.length > 0) setChosenFor({ root: tagRoot, edits: [...picksHere.edits, edit], at: tagAt });
            else saveTags(edit);
          }}
        />
      )}
    </div>
    </ViewLanguageProvider>
  );
}

/** One tag-as-you-go save, kept so it can be taken back. */
interface TagSave {
  group: BankGroup;
  /** Every topic it put on any part: what Undo takes off again. */
  codes: string[];
  /** What went where (`savedByPart`), as the Undo line says it. */
  parts: { label?: string; codes: string[] }[];
}

/** Tag as you go's picks on one question: its edits so far, and where the keys tag. */
interface TagPicks {
  root?: string;
  edits: readonly StateEdit[];
  at: PartTarget;
}

const NO_PICKS: TagPicks = { edits: [], at: undefined };

/** A row tagged part by part (a question with parts). */
const hasParts = (row: BankRow) => (row.slots?.length ?? 0) > 0;

/** "“A progressive tax…” tagged C · Public Finance", or "tagged (a) C · …; (b) I · …": what Undo would take back. */
function tagSaveText({ group, parts }: TagSave, m: Words, view: LanguageMode): string {
  const lead = group.rows[0];
  const text = (lead && rowExcerpt(lead, view)) || m.questionFallback;
  const short = text.length > 48 ? `${text.slice(0, 47).trimEnd()}…` : text;
  const where = parts.map(({ label, codes }) => `${label ? `${label} ` : ''}${codes.map((code) => topicTitle(code, view)).join(m.sep)}`);
  return m.tagSaved(short, where.join(m.semi));
}

/** Where Edit topics writes: the one worksheet, or every copy. */
function editDescription(row: BankRow, copies: number, m: Words): string {
  if (copies > 1) return m.savedIntoCopies(copies);
  return m.savedIntoDoc(row.docTitle, row.number !== undefined ? ` · Q${row.number}` : '');
}

/** A field that owns its keys: text inputs, text areas, selects, editable text. Checkboxes are not. */
export function isTypingTarget(target: HTMLElement | null): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag !== 'INPUT') return false;
  const type = (target as HTMLInputElement).type;
  return type !== 'checkbox' && type !== 'radio' && type !== 'button';
}

function TextButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-3 cursor-pointer text-[12.5px] font-medium text-accent-ink underline decoration-line-strong underline-offset-4 transition-[text-decoration-color] duration-150 ease-out-soft hover:decoration-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      {children}
    </button>
  );
}

function SearchGlyph() {
  return (
    <svg
      aria-hidden
      focusable="false"
      width={14}
      height={14}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-subtle"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

const NO_ITEMS: readonly BankReviewItem[] = [];
const TONE_RANK: Record<BankItemTone, number> = { failed: 3, look: 2, finding: 1, inserted: 0 };

/** Each reviewed question's strongest tone, by `rootId`: failed over look over finding over filled. */
function reviewTones(items: readonly BankReviewItem[]): ReadonlyMap<string, BankItemTone> {
  const tones = new Map<string, BankItemTone>();
  for (const item of items) {
    const had = tones.get(item.unit.rootId);
    if (!had || TONE_RANK[item.tone] > TONE_RANK[had]) tones.set(item.unit.rootId, item.tone);
  }
  return tones;
}

/** A row as a ✦ run's unit: the copy read, and where it lives ("Mock 2026 Paper 1 · Q4"). */
function unitOf(row: BankRow, labels: ReadonlyMap<string, string>): BankUnit {
  const title = labels.get(row.docId) ?? row.docTitle;
  return {
    docId: row.docId,
    questionId: row.questionId,
    rootId: row.rootId,
    contentKey: row.contentKey,
    label: row.number !== undefined ? `${title} · Q${row.number}` : title,
  };
}

/** A queue of writes: each starts once the one before it has settled, whatever its outcome. */
function createWriteQueue() {
  let last: Promise<unknown> = Promise.resolve();
  return {
    run<T>(work: () => Promise<T>): Promise<T> {
      const next = last.then(work, work);
      last = next.catch(() => undefined);
      return next;
    },
  };
}

/** The teacher's 題型 names for one question type, by sub-topic, only where there are some (k-0560's request). */
function teacherPatterns(rows: readonly BankRow[], registry: ReturnType<typeof usePatternRegistry>, typeId: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const part of TOPICS) {
    for (const topic of part.children) {
      const names = patternNames(rows, registry, topic.code, typeId);
      if (names.length > 0) out[topic.code] = names;
    }
  }
  return out;
}
