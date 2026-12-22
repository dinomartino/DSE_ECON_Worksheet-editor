'use client';

import { useRef, useState } from 'react';
import { CheckField, Segmented, SelectField } from '@/components/ui';
import { Field } from '@/components/ui/Dialog';
import { FONT_PRESETS } from '@/model/factories';
import {
  createWorksheetFrom,
  type DocumentType,
  type NewWorksheetOptions,
} from '@/model/newWorksheet';
import { academicYear } from '@/model/cover';
import { createMockSet } from '@/model/mockSet';
import { partnerPaperName, suggestedSetName } from '@/model/paperSet';
import { MARGIN_PRESETS } from '@/model/page';
import type { LanguageMode, PageMargins, PaperSize, Worksheet } from '@/model/types';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage, useMessages, useUiLanguage } from '@/i18n/language';
import type { UiLanguage } from '@/settings/language';
import { paperLanguage } from '@/settings/paperLanguage';
import { PaperSketch } from './PaperSketch';
import { TOPIC_SCOPE_MESSAGES } from '@/components/topicScope/messages';
import { isNothingPicked, TopicScopeField } from '@/components/topicScope/TopicScopeField';
import { topicNamesFor } from '@/model/topics';
import { DOCUMENT_SETTINGS_MESSAGES, MARGIN_PRESET_KEYS } from '@/components/editor/DocumentSettings.messages';
import { NEW_FORM_MESSAGES } from './screen.messages';
import { Collapsible } from '@/components/ui/Collapsible';
import { describeSettings } from '@/components/savedSettings/describe';
import { SAVED_SETTINGS_MESSAGES } from '@/components/savedSettings/messages';
import { SettingsPicker } from '@/components/savedSettings/SettingsPicker';
import { useSavedSettings, type OpenedSettings } from '@/components/savedSettings/useSavedSettings';
import { WordFields } from '@/components/savedSettings/WordFields';
import { settingWords, worksheetFromSettings, type WordEdits } from '@/model/worksheetSettings';
import { kindText, readLastSchool, START_KINDS, writeLastKind, writeLastSchool } from './startKinds';

/**
 * The once-per-document decisions, asked before the first question exists.
 *
 * A **form, not a wizard of steps**: everything fits on one screen. Only the name must
 * be typed; every other field has a working default.
 *
 * The **document type leads** and everything else follows from it. It used to be the
 * other way around — the cover was one question, sections another — which made the
 * teacher assemble a booklet out of parts the form could have derived: choosing
 * "Paper 2 cover" and "sections" *was* choosing the QAB, but nothing said so, and the
 * plain LQ worksheet (answer space with no exam apparatus) was not reachable at all.
 * One card up front answers cover, sections, furniture and seeding in a stroke; the
 * rest of the form is page properties.
 */
/**
 * Id linking the form to its submit button.
 *
 * The Create button lives in `Dialog`'s pinned `footer`, outside the scrolling body that
 * holds the fields — actions rendered *inside* the body scroll with the form and get cut
 * in half by the panel edge on a laptop-height window, which is how this shipped first.
 * `form="…"` is the platform's own way to submit across that DOM boundary, so Enter in a
 * field and a click on Create take the identical path.
 */
export const NEW_WORKSHEET_FORM_ID = 'new-worksheet-form';

/** A realistic filing name per type, shown as the Name field's placeholder. */
export function namePlaceholder(type: DocumentType, now?: Date, lang: UiLanguage = uiLanguage()): string {
  const m = resolveMessages(NEW_FORM_MESSAGES, lang);
  const year = academicYear(now).short;
  switch (type) {
    case 'classroom':
      return m.placeholderClassroom;
    case 'lqWorksheet':
      return m.placeholderLq;
    case 'paper1':
      return m.placeholderPaper1(year);
    case 'lqMock':
      return m.placeholderPaper2(year);
  }
}

/** The name to create under, or undefined when nothing but whitespace was typed. */
export function newWorksheetName(typed: string): string | undefined {
  return typed.trim() || undefined;
}

export const NAME_REQUIRED_MESSAGE = NEW_FORM_MESSAGES.nameRequired.en;
const NAME_ERROR_ID = 'new-worksheet-name-error';

/** Which types carry a mock-exam cover, and so ask for its fields. */
const HAS_COVER: Record<DocumentType, boolean> = {
  classroom: false,
  lqWorksheet: false,
  paper1: true,
  lqMock: true,
};

/**
 * Which types offer the section-headings choice (the others decide it themselves).
 *
 * Only the classroom worksheet genuinely has the choice. The three exam-shaped documents
 * each *are* a shape: the booklet's Sections A–C are its structure, a plain LQ set has
 * none, and an MCQ paper runs as one unbroken sequence of questions between its lead-in
 * and "END OF PAPER" — the reference (DSE 2021 P1) carries no section heading anywhere.
 */
export const ASKS_SECTIONS: Record<DocumentType, boolean> = {
  classroom: true,
  lqWorksheet: false,
  paper1: false,
  lqMock: false,
};

/** What an exam paper's Make choice builds (k-0311): the paper alone, or a mock set. */
export type MakeChoice = 'paper' | 'set';

export function NewWorksheetForm({
  /** Preselected document type: the card pressed, or the last type created. */
  initialType,
  kindChosen = false,
  onCreate,
  onMakeChange,
}: {
  initialType?: DocumentType;
  /**
   * The teacher pressed a kind of paper, so the form opens on Standard with it, not on the
   * default saved settings (k-0998), which could be another kind.
   */
  kindChosen?: boolean;
  /**
   * The document to open. A mock set also hands over `blank`, the other paper, already in
   * the same set: the caller saves it beside the one it opens.
   */
  onCreate: (worksheet: Worksheet, language: LanguageMode, blank?: Worksheet) => void;
  /** Whether the form will make a mock set, so the dialog's button can say so. */
  onMakeChange?: (choice: MakeChoice) => void;
}) {
  const m = useMessages(NEW_FORM_MESSAGES);
  const tm = useMessages(TOPIC_SCOPE_MESSAGES);
  const marginNames = useMessages(DOCUMENT_SETTINGS_MESSAGES);
  const lang = useUiLanguage();
  const [documentType, setDocumentType] = useState<DocumentType>(initialType ?? 'classroom');
  const [name, setName] = useState('');
  const [nameMissing, setNameMissing] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  // Saved settings (k-0998): '' = Standard, the form below. A set decides the kind of paper
  // and everything about its look, so only its words, the language and the topics are asked.
  const { section: savedSection, sets: savedSets } = useSavedSettings();
  const [pickedId, setPickedId] = useState(kindChosen ? '' : savedSection.defaultId);
  const picked = savedSets.find((one) => one.entry.id === pickedId);
  const [words, setWords] = useState<WordEdits>({});
  const [language, setLanguage] = useState<LanguageMode>(() => picked?.entry.language ?? paperLanguage());
  const [paper, setPaper] = useState<PaperSize>('A4');
  const [marginIndex, setMarginIndex] = useState(0);
  const [fontIndex, setFontIndex] = useState(0);
  const [sections, setSections] = useState(true);
  // Only shown once the type carries a cover: they are that cover's own fields, and
  // boxes for a document that will have no cover is a form asking about something that
  // does not exist.
  // The school the last exam paper was made with (`readLastSchool`): the same on Paper 2.
  const [school, setSchool] = useState(readLastSchool);
  const [examName, setExamName] = useState('');
  // Paper 1 or Paper 2 only: the paper alone (the default), or a mock set with a blank partner.
  const [make, setMake] = useState<MakeChoice>('paper');
  // The paper's topic scope (k-0689): all topics until the teacher narrows it, for a mock
  // set too (both papers get it).
  const [topicScope, setTopicScope] = useState<string[] | undefined>(undefined);
  const scopeRef = useRef<HTMLDivElement>(null);
  const isExam = documentType === 'paper1' || documentType === 'lqMock';
  const makesSet = !picked && isExam && make === 'set';
  const chooseMake = (next: MakeChoice) => {
    setMake(next);
    onMakeChange?.(next);
  };
  const chooseType = (next: DocumentType) => {
    setDocumentType(next);
    const exam = next === 'paper1' || next === 'lqMock';
    onMakeChange?.(exam ? make : 'paper');
  };

  const pickSettings = (id: string) => {
    if (id === (picked?.entry.id ?? '')) return;
    const next = savedSets.find((one) => one.entry.id === id);
    setPickedId(id);
    setWords({});
    setLanguage(next?.entry.language ?? paperLanguage());
    onMakeChange?.(!next && isExam ? make : 'paper');
  };

  const submit = () => {
    const filingName = newWorksheetName(name);
    if (!filingName) {
      setNameMissing(true);
      nameRef.current?.focus();
      return;
    }
    // Nothing ticked (k-0766) is not all topics: the field already says to pick one.
    if (isNothingPicked(topicScope)) {
      scopeRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }
    if (picked) {
      onCreate(worksheetFromSettings(picked.settings, { name: filingName, topicScope, words }), language);
      return;
    }
    const options: NewWorksheetOptions = {
      documentType,
      name: filingName,
      paper,
      margins: MARGIN_PRESETS[marginIndex]?.margins as PageMargins,
      fonts: {
        latin: FONT_PRESETS[fontIndex].latin,
        eastAsia: FONT_PRESETS[fontIndex].eastAsia,
      },
      sections,
      ...(topicScope ? { topicScope } : {}),
      ...(HAS_COVER[documentType] ? { coverDetails: { school, examName } } : {}),
    };
    writeLastKind(documentType);
    if (HAS_COVER[documentType]) writeLastSchool(school);
    if (makesSet && (documentType === 'paper1' || documentType === 'lqMock')) {
      const { chosen, blank } = createMockSet({ ...options, documentType, name: filingName });
      onCreate(chosen, language, blank);
      return;
    }
    onCreate(createWorksheetFrom(options), language);
  };

  return (
    <form
      id={NEW_WORKSHEET_FORM_ID}
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Field label={m.name} hint={m.nameHint}>
        <input
          ref={nameRef}
          type="text"
          value={name}
          autoFocus
          placeholder={namePlaceholder(picked?.settings.shape ?? documentType, undefined, lang)}
          aria-label={m.name}
          aria-invalid={nameMissing}
          aria-describedby={nameMissing ? NAME_ERROR_ID : undefined}
          className={`h-9 w-full rounded-lg border bg-surface px-2.5 text-[13px] text-ink outline-none transition-colors duration-150 ease-out-soft placeholder:text-ink-subtle focus:ring-2 ${
            nameMissing
              ? 'border-danger focus:border-danger focus:ring-danger/25'
              : 'border-line focus:border-accent focus:ring-accent/25'
          }`}
          onChange={(event) => {
            setName(event.target.value);
            if (nameMissing && newWorksheetName(event.target.value)) setNameMissing(false);
          }}
        />
        {nameMissing && (
          <p id={NAME_ERROR_ID} role="alert" className="animate-fade-in text-xs text-danger-ink">
            {m.nameRequired}
          </p>
        )}
      </Field>

      {savedSets.length > 0 && (
        <SettingsPicker
          sets={savedSets}
          value={picked?.entry.id ?? ''}
          defaultId={savedSection.defaultId}
          onChange={pickSettings}
        />
      )}

      {picked && (
        <PickedSettings key={picked.entry.id} set={picked} words={words} onWords={setWords} language={language} />
      )}

      {!picked && (
      <>
      <Field label={m.documentType} hint={m.documentTypeHint}>
        {/* A gallery of first pages, the empty desk's own sketches: a teacher knows a
            paper by its shape sooner than by its name. */}
        <div role="radiogroup" aria-label={m.documentType} className="grid grid-cols-4 gap-3">
          {START_KINDS.map((kind) => {
            const selected = documentType === kind.type;
            const words = kindText(kind.type, lang);
            return (
              <button
                key={kind.type}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => chooseType(kind.type)}
                className="group flex min-w-0 cursor-pointer flex-col text-left focus-visible:outline-none"
              >
                {/* Selected crossfades: border and fill ease, and the ring is a layer that
                    fades in, since the focus ring shares `box-shadow` and must not. */}
                <span
                  className={`relative flex justify-center rounded-lg border px-[21%] py-2.5 transition-colors duration-150 ease-out-soft group-focus-visible:ring-2 group-focus-visible:ring-accent ${
                    selected
                      ? 'border-accent bg-accent/5'
                      : 'border-line bg-surface-sunken group-hover:bg-surface-hover'
                  }`}
                >
                  <span
                    aria-hidden
                    className={`pointer-events-none absolute -inset-px rounded-lg ring-1 ring-accent transition-opacity duration-150 ease-out-soft ${
                      selected ? 'opacity-100' : 'opacity-0'
                    }`}
                  />
                  <span className="block w-full overflow-hidden rounded-[2px] shadow-[0_1px_2px_rgba(0,0,0,0.16),0_3px_8px_rgba(0,0,0,0.10)] ring-1 ring-black/5 transition-transform duration-[180ms] ease-out-soft group-active:scale-[0.985] group-active:duration-100">
                    <PaperSketch type={kind.type} />
                  </span>
                </span>
                <span
                  className={`mt-1.5 block text-[12px] font-medium leading-snug transition-colors duration-150 ease-out-soft ${
                    selected ? 'text-accent-ink' : 'text-ink group-hover:text-accent-ink'
                  }`}
                >
                  {words.title}
                </span>
                {words.bilingual && (
                  <span lang="zh-HK" className="block text-[11px] leading-snug text-ink-subtle">
                    {kind.titleZh}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {/* What the chosen type includes. Keyed, so it fades to the new wording. */}
        <p key={documentType} className="animate-fade-in text-[11px] leading-snug text-ink-muted">
          {kindText(documentType, lang).hint}
        </p>
      </Field>

      {/* Indented under the type they belong to, rather than floating as top-level
          boxes: they appear and disappear with it, and at the same level they read as
          document fields that happen to vanish. */}
      {HAS_COVER[documentType] && (
        <div className="ml-0.5 grid animate-fade-in gap-3 border-l-2 border-accent/25 pl-3 sm:grid-cols-2">
          <TextField
            label={m.school}
            value={school}
            onChange={setSchool}
            placeholder="SCHOOL NAME"
          />
          <TextField
            label={m.examination}
            value={examName}
            onChange={setExamName}
            // Shortened from the cover's own full default: a placeholder that truncates
            // mid-word teaches the shape of the value worse than a shorter one that fits.
            // The year is still derived, so it never advertises a stale one.
            placeholder={`S.6 MOCK EXAM ${academicYear().short}`}
          />
        </div>
      )}

      {isExam && (
        <MakeField
          documentType={documentType}
          value={make}
          onChange={chooseMake}
          name={newWorksheetName(name) ?? namePlaceholder(documentType, undefined, lang)}
        />
      )}

      {ASKS_SECTIONS[documentType] ? (
        <CheckField
          label={m.sectionsCheck}
          checked={sections}
          onChange={setSections}
        />
      ) : (
        // The types that decide sections for themselves say what they decided, so the
        // vanished checkbox does not read as an option quietly taken away.
        // Keyed by type, so the sentence fades to its new wording instead of snapping.
        <p key={documentType} className="animate-fade-in text-[11px] text-ink-subtle">
          {documentType === 'lqMock' ? m.startsLqMock : documentType === 'paper1' ? m.startsPaper1 : m.startsLq}
        </p>
      )}

      </>
      )}

      {/* No title field: the Name above is `Worksheet.name`, which never prints. The
          printed heading is typed onto the page, where it is seen. */}
      <Field label={m.language} hint={m.languageHint}>
        <Segmented
          label={m.language}
          value={language}
          onChange={setLanguage}
          options={[
            { value: 'en', label: 'EN', title: m.onlyEnglish },
            { value: 'zh', label: '中文', title: m.onlyChinese },
            { value: 'bilingual', label: 'EN+中', title: m.bilingual },
          ]}
        />
      </Field>

      <Field label={tm.label} hint={makesSet ? `${tm.hint} ${tm.setHint}` : tm.hint}>
        <div ref={scopeRef}>
          <TopicScopeField value={topicScope} onChange={setTopicScope} names={topicNamesFor(language, 'wide')} />
        </div>
      </Field>

      {!picked && (
      <>
      {/* The three page selects on one row. Each on its own line spent a third of the
          dialog's height on three dropdowns, which is what pushed the form into
          scrolling on a laptop screen — and they are the same kind of choice, so they
          read as a group rather than as three unrelated decisions.

          Unequal columns, because the labels are unequal: "A4" needs almost nothing
          while "Times New Roman / 新細明體" is the longest string in the dialog. At
          even thirds the font name truncated under its own chevron, which is the one
          thing a select must never do — the value is the whole point of the control. */}
      <div className="grid gap-3 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.1fr)_minmax(0,1.5fr)]">
        <Field label={m.paper}>
          <SelectField
            value={paper}
            onChange={setPaper}
            options={[
              { value: 'A4' as PaperSize, label: 'A4' },
              { value: 'Letter' as PaperSize, label: 'Letter' }, // i18n-ignore: paper size names
              { value: 'A3' as PaperSize, label: 'A3' },
              { value: 'Legal' as PaperSize, label: 'Legal' }, // i18n-ignore: paper size names
            ]}
          />
        </Field>
        <Field label={m.margins}>
          {documentType === 'lqMock' || documentType === 'paper1' ? (
            // Both exam papers print on the reference's own margins — the booklet's
            // frame, dotted pitch and lines-per-page were measured against that
            // column, and the MCQ paper's indent scheme was measured against the
            // same one — so the answer is fixed rather than offered (§ `QAB_MARGINS`).
            <p className="flex h-9 items-center rounded-lg border border-line bg-surface-sunken px-2.5 text-[12px] text-ink-muted">
              {documentType === 'lqMock' ? m.bookletFixed : m.examFixed}
            </p>
          ) : (
            <SelectField
              value={marginIndex}
              onChange={setMarginIndex}
              options={MARGIN_PRESETS.map((preset, index) => ({
                value: index,
                label: MARGIN_PRESET_KEYS[index] ? marginNames[MARGIN_PRESET_KEYS[index]] : preset.label,
              }))}
            />
          )}
        </Field>
        <Field label={m.fonts}>
          <SelectField
            value={fontIndex}
            onChange={setFontIndex}
            options={FONT_PRESETS.map((preset, index) => ({
              value: index,
              label: preset.label,
            }))}
          />
        </Field>
      </div>
      </>
      )}
    </form>
  );
}

/**
 * What the picked saved settings bring, in a line, and their words to retype: the ones likely
 * to change (title, topic, quiz number, date) in the open, the rest folded away.
 */
function PickedSettings({
  set,
  words,
  onWords,
  language,
}: {
  set: OpenedSettings;
  words: WordEdits;
  onWords: (next: WordEdits) => void;
  language: LanguageMode;
}) {
  const m = useMessages(SAVED_SETTINGS_MESSAGES);
  const setup = useMessages(DOCUMENT_SETTINGS_MESSAGES);
  const { settings } = set;
  const all = settingWords(settings);
  // The title leads: it is the one every new topic retypes.
  const changing = all
    .filter((word) => settings.changing.includes(word.path))
    .sort((a, b) => Number(b.place === 'title') - Number(a.place === 'title'));
  const others = all.filter((word) => !settings.changing.includes(word.path));
  return (
    <div className="animate-fade-in space-y-5" data-picked-settings={set.entry.id}>
      <p className="text-[11px] leading-snug text-ink-muted">
        {describeSettings(settings, m, setup)}
        <span className="block">{m.changeLater}</span>
      </p>
      {changing.length > 0 && (
        <Field label={m.changing} hint={m.changingHint}>
          <WordFields words={changing} edits={words} onChange={onWords} language={language} />
        </Field>
      )}
      {others.length > 0 && (
        <Collapsible title={m.otherWords(others.length)} defaultOpen={false} plain>
          <WordFields words={others} edits={words} onChange={onWords} language={language} />
        </Collapsible>
      )}
    </div>
  );
}

/**
 * Paper 1 or Paper 2: make the paper alone, or a mock set (k-0311). Two big choices rather
 * than a checkbox, so "Mock set" is something a teacher sees before creating, not a step
 * found later on the start screen. While a set is chosen it says what will be made, by name.
 * Stacked on a phone, side by side from `sm`.
 */
function MakeField({
  documentType,
  value,
  onChange,
  name,
}: {
  documentType: 'paper1' | 'lqMock';
  value: MakeChoice;
  onChange: (next: MakeChoice) => void;
  /** The name typed, or the placeholder: what the preview line calls the papers. */
  name: string;
}) {
  const m = useMessages(NEW_FORM_MESSAGES);
  const role = documentType === 'paper1' ? 'paper1' : 'paper2';
  const own = role === 'paper1' ? m.paper1 : m.paper2;
  const other = role === 'paper1' ? m.paper2 : m.paper1;
  const options: { value: MakeChoice; title: string; hint: string }[] = [
    { value: 'paper', title: m.justThisPaper, hint: m.justThisPaperHint(own) },
    { value: 'set', title: m.mockSet, hint: m.mockSetHint(other) },
  ];
  return (
    <Field label={m.make} hint={m.makeHint}>
      <div role="radiogroup" aria-label={m.make} className="grid animate-fade-in gap-2 sm:grid-cols-2">
        {options.map((option) => {
          const selected = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              data-make={option.value}
              onClick={() => onChange(option.value)}
              className={`flex min-w-0 cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors duration-150 ease-out-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                selected ? 'border-accent bg-accent/5' : 'border-line bg-surface hover:bg-surface-hover'
              }`}
            >
              <span
                aria-hidden
                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors duration-150 ease-out-soft ${
                  selected ? 'border-accent' : 'border-line-strong'
                }`}
              >
                <span className={`h-2 w-2 rounded-full bg-accent transition-opacity duration-150 ${selected ? 'opacity-100' : 'opacity-0'}`} />
              </span>
              <span className="min-w-0">
                <span className={`block text-[12.5px] font-medium leading-snug ${selected ? 'text-accent-ink' : 'text-ink'}`}>
                  {option.title}
                </span>
                <span className="mt-0.5 block text-[11px] leading-snug text-ink-muted">{option.hint}</span>
              </span>
            </button>
          );
        })}
      </div>
      {value === 'set' && (
        <p data-mock-set-preview className="animate-fade-in text-[11px] leading-snug text-ink-muted">
          {m.mockSetMakes(name, partnerPaperName(name, role), suggestedSetName(name))}
        </p>
      )}
    </Field>
  );
}

function TextField({
  label,
  value,
  onChange,
  placeholder,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  autoFocus?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1.5 text-[13px]">
      <span className="font-medium text-ink">{label}</span>
      <input
        type="text"
        value={value}
        placeholder={placeholder}
        autoFocus={autoFocus}
        className="h-9 rounded-lg border border-line bg-surface px-2.5 text-[13px] text-ink outline-none transition-colors duration-150 ease-out-soft placeholder:text-ink-subtle focus:border-accent focus:ring-2 focus:ring-accent/25"
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}
