'use client';

import { FittedName } from '@/components/ui/FittedName';
import { TOPIC_SCOPE_MESSAGES } from '@/components/topicScope/messages';
import { outsideScope } from '@/model/topicScope';
import { derivedTags } from '@/model/tagSlots';
import { stringTags, topicHeading, topicNamesFor } from '@/model/topics';
import { useViewLanguage } from '@/settings/paperLanguage';
import { tagTitle, typeLabel } from '@/components/bank/BankRow';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { copyForWord, questionClipboardHtml } from '@/export/clipboard';
import { renderDiagramImages } from '@/export/diagramImage';
import {
  createAnswerLinesElement,
  createDividerElement,
  createHeadingElement,
  createLabelListElement,
  createPageBreakElement,
  createPartHeaderElement,
  createSectionElement,
  createSpacerElement,
  createTextElement,
} from '@/model/flow';
import { questionMarks } from '@/model/marks';
import type { NumberingPlan } from '@/model/numbering';
import { resolveFlow } from '@/model/flow';
import { bi, documentName, plain } from '@/model/text';
import { questionExcerpt } from '@/model/excerpt';
import type { LanguageMode, LayoutElement, Question, Worksheet } from '@/model/types';
import { listQuestionTypes, requireQuestionType } from '@/registry';
import { useWorksheetStore } from '@/store/worksheetStore';
import type { PageComposition } from '@/components/preview/pagination';
import { Button, IconButton, Pill } from '@/components/ui';
import { DragGhost, hideNativeDragImage } from '@/components/ui/DragGhost';
import {
  AnswerLinesIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  DividerIcon,
  GripIcon,
  HeadingIcon,
  LabelListIcon,
  LAYOUT_ICON,
  McqIcon,
  PageBreakIcon,
  PartHeaderIcon,
  PlusIcon,
  SectionIcon,
  PageSetupIcon,
  SheetIcon,
  SparkleIcon,
  SpacerIcon,
  StructuredIcon,
  TextIcon,
  TrashIcon,
} from '@/components/ui/icons';
import { Menu, type MenuItem } from '@/components/ui/Menu';
import { useBankActions } from './BankActions';
import { useShownTags, useShownTagState } from './sharedTopics';
import { outlineTagLine, topicNames } from './partTopicView';
import type { Messages } from '@/i18n/catalogue';
import { useMessages, useUiLanguage } from '@/i18n/language';
import type { UiLanguage } from '@/settings/language';
import { AI_MADE_MESSAGES } from './AiMade.messages';
import { OUTLINE_MESSAGES } from './Outline.messages';
import { schemeFor } from '@/model/topicSchemes';
import { LAYOUT_KIND_MESSAGES } from './layoutKind.messages';
import { OutlinePageBreak } from './OutlinePageBreak';

/**
 * The question navigator.
 *
 * The row is the thing this screen is really made of, so it gets the redesign:
 * previously eight controls shared ~380px and the stem excerpt — the only part that
 * identifies a question — was truncated to about ten characters. Now the label takes
 * the width, and everything except drag-reorder lives behind an overflow menu that
 * appears on hover or keyboard focus.
 */

/**
 * The type as the rest of the app names it (the 題庫 tab, the bank, the paper summary):
 * the registry's short label, "MCQ", "LQ", never a branch on the id.
 */
function typeBadge(question: Question): string {
  return typeLabel(question.type);
}

/* `LAYOUT_NAME` comes from `model/flow` — the rail, this outline and the add rail's
   destination label all name the same nine kinds, and separate copies would drift. */

type DropEdge = 'before' | 'after';

/**
 * Which side of a row a drag lands on: the half the pointer is over, as on the page.
 * Rows used to take every drop *before* themselves, so the slot after a page's last
 * item — before the break that ends it — could not be reached (GitHub #4).
 */
export function dropEdge(event: DragEvent<HTMLElement>): DropEdge {
  const bounds = event.currentTarget.getBoundingClientRect();
  return event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after';
}

/** The accent line on the edge a drop will land on. */
const DROP_LINE: Record<DropEdge, string> = {
  before: 'before:absolute before:inset-x-1 before:-top-px before:h-0.5 before:rounded before:bg-accent',
  after: 'before:absolute before:inset-x-1 before:-bottom-px before:h-0.5 before:rounded before:bg-accent',
};

/** The row's selection bar. Always mounted so it grows in rather than popping. */
function SelectionBar({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={`absolute inset-y-1 left-0 w-0.5 rounded-full bg-accent transition-[opacity,transform,scale] duration-150 ease-out-soft ${
        on ? 'scale-y-100 opacity-100' : 'scale-y-50 opacity-0'
      }`}
    />
  );
}

/**
 * A non-question row in the outline.
 *
 * It shares the question row's drag affordance so the two reorder as one list — the
 * whole point of the flow is that a divider can be dragged between two questions.
 */
function LayoutRow({ element }: { element: LayoutElement }) {
  const m = useMessages(OUTLINE_MESSAGES);
  const kinds = useMessages(LAYOUT_KIND_MESSAGES);
  const mode = useWorksheetStore((s) => s.mode);
  const removeLayoutElement = useWorksheetStore((s) => s.removeLayoutElement);
  const updateLayoutElement = useWorksheetStore((s) => s.updateLayoutElement);
  const nudgeFlowItem = useWorksheetStore((s) => s.nudgeFlowItem);
  const reorderFlowItem = useWorksheetStore((s) => s.reorderFlowItem);
  const dragId = useWorksheetStore((s) => s.dragQuestionId);
  const setDragId = useWorksheetStore((s) => s.setDragQuestionId);
  // Mirrored from the preview's own layout selection — the outline reflects it, like
  // the question rows do, so clicking an element on the page lights its row here too.
  const isSelected = useWorksheetStore((s) => s.selectedElementId === element.id);

  const [isOver, setIsOver] = useState<DropEdge>();
  const rowRef = useRef<HTMLLIElement>(null);

  // Selection arrives from the preview, so keep the matching row on screen.
  useEffect(() => {
    if (isSelected) rowRef.current?.scrollIntoView({ block: 'nearest' });
  }, [isSelected]);

  const name = kinds[element.kind];
  const Icon = LAYOUT_ICON[element.kind];
  const isSection = element.kind === 'section';

  // Headings, sections and notes show their text; the rest describe their own size.
  const detail =
    element.kind === 'heading' ||
    element.kind === 'text' ||
    element.kind === 'partHeader' ||
    element.kind === 'section'
      ? plain(mode.language === 'zh' ? element.text.zh : element.text.en) ||
        plain(element.text.en) ||
        plain(element.text.zh)
      : element.kind === 'labelList'
        ? m.rows(element.rows.length)
        : element.kind === 'stimulus'
          ? m.blocks(element.blocks.length)
          : '';

  // Answer lines and blank space describe themselves by their size. The outline is
  // navigation, so the row *reports* the size; it is edited by dragging on the page
  // or in the element's panel — one editing place per number, not three.
  const stepper =
    element.kind === 'answerSpace' && element.fill ? (
      // A fill element's count is derived by the paginator, so the row reports the
      // state instead of a number the next resolution would overwrite.
      <Pill>{m.fillsPage}</Pill>
    ) : element.kind === 'answerLines' || element.kind === 'answerSpace' ? (
      <Pill>{m.lines(element.lines)}</Pill>
    ) : element.kind === 'spacer' ? (
      <Pill>{`${element.heightPt} pt`}</Pill>
    ) : undefined;

  const sizeItems =
    element.kind === 'section'
      ? [
          {
            // The one control a section really needs, on the row that *is* the
            // section — rather than on a container header the page never showed.
            label: element.restartNumbering ? m.continueNumbering : m.restartNumbering,
            onSelect: () =>
              updateLayoutElement(element.id, { restartNumbering: !element.restartNumbering }),
          },
        ]
      : [];
  const leadingItems = sizeItems;

  return (
    <li
      ref={rowRef}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move';
        hideNativeDragImage(event);
        setDragId(element.id);
      }}
      onDragEnd={() => {
        setDragId(undefined);
        setIsOver(undefined);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        if (dragId && dragId !== element.id) setIsOver(dropEdge(event));
      }}
      onDragLeave={() => setIsOver(undefined)}
      onDrop={(event) => {
        event.preventDefault();
        if (dragId && dragId !== element.id) reorderFlowItem(dragId, element.id, dropEdge(event));
        setDragId(undefined);
        setIsOver(undefined);
      }}
      className={`group relative flex items-center gap-1.5 rounded-lg py-1.5 pl-1 pr-1.5 transition-colors duration-150 ease-out-soft ${
        isSelected ? 'bg-surface-hover' : 'hover:bg-surface-hover'
      } ${isOver ? DROP_LINE[isOver] : ''} ${dragId === element.id ? 'opacity-40' : ''} ${
        // A section names the run beneath it, so it is weighted to read as a divider in
        // the list rather than as one more item in it.
        isSection ? 'mt-1 border-t border-line bg-surface-sunken/50 pt-2 first:mt-0 first:border-t-0' : ''
      }`}
    >
      {/* The same accent bar the question rows use, so both kinds answer a page
          selection identically. */}
      <SelectionBar on={isSelected} />
      <span
        aria-hidden
        className="cursor-grab text-ink-subtle/50 transition-colors duration-150 ease-out-soft group-hover:text-ink-subtle active:cursor-grabbing"
        title={m.dragToReorder}
      >
        <GripIcon size={14} />
      </span>
      <span className="shrink-0 text-ink-subtle" title={name}>
        <Icon size={14} />
      </span>
      {stepper ?? (
        <span
          className={`min-w-0 flex-1 truncate ${
            isSection ? 'text-[11px] font-semibold text-ink' : 'text-xs text-ink-muted'
          }`}
        >
          {detail || <span className="text-ink-subtle">{name}</span>}
        </span>
      )}
      {isSection && element.kind === 'section' && element.restartNumbering && (
        <span
          className="shrink-0 rounded bg-surface-hover px-1 text-[9px] font-medium text-ink-subtle"
          title={m.restartsHere}
        >
          ↻1
        </span>
      )}

      <span className="flex shrink-0 items-center opacity-0 transition-opacity duration-150 ease-out-soft focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
        <IconButton label={m.moveUp} onClick={() => nudgeFlowItem(element.id, -1)}>
          <ChevronUpIcon size={14} />
        </IconButton>
        <IconButton label={m.moveDown} onClick={() => nudgeFlowItem(element.id, 1)}>
          <ChevronDownIcon size={14} />
        </IconButton>
        <Menu
          label={m.actionsFor(name)}
          items={[
            ...leadingItems,
            {
              label: m.deleteKind(name),
              onSelect: () => removeLayoutElement(element.id),
              danger: true,
              separated: leadingItems.length > 0,
              icon: <TrashIcon size={15} />,
            },
          ]}
        />
      </span>
    </li>
  );
}

function QuestionRow({
  question,
  numbering,
  isSelected,
  onSelect,
}: {
  question: Question;
  numbering: NumberingPlan;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const m = useMessages(OUTLINE_MESSAGES);
  const ai = useMessages(AI_MADE_MESSAGES);
  const lang = useUiLanguage();
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const mode = useWorksheetStore((s) => s.mode);
  const removeQuestion = useWorksheetStore((s) => s.removeQuestion);
  const duplicateQuestion = useWorksheetStore((s) => s.duplicateQuestion);
  const moveQuestion = useWorksheetStore((s) => s.moveQuestion);
  const reorderFlowItem = useWorksheetStore((s) => s.reorderFlowItem);
  const dragId = useWorksheetStore((s) => s.dragQuestionId);
  const setDragId = useWorksheetStore((s) => s.setDragQuestionId);

  const [isOver, setIsOver] = useState<DropEdge>();
  const rowRef = useRef<HTMLLIElement>(null);

  // Selection can arrive from the preview, so keep the matching row on screen.
  useEffect(() => {
    if (isSelected) rowRef.current?.scrollIntoView({ block: 'nearest' });
  }, [isSelected]);

  const number = numbering.byQuestionId.get(question.id)?.number;
  const excerpt = questionExcerpt(question, mode.language);

  // "Move to section" is now "move to the head of that section's run": a section owns
  // nothing, so the destination is a position after its heading rather than a container
  // to be put inside. Sections other than the one this question already sits under.
  const currentSectionId = numbering.byQuestionId.get(question.id)?.sectionId;
  const otherSections = worksheet.layout.filter(
    (element): element is Extract<LayoutElement, { kind: 'section' }> =>
      element.kind === 'section' && element.id !== currentSectionId,
  );

  const view = useViewLanguage();
  const topicSide = topicNamesFor(view);
  const scopeWords = useMessages(TOPIC_SCOPE_MESSAGES);
  const bank = useBankActions(question);
  // The question's one topic set across copies (newest change wins), as the Topic row shows it.
  const tags = stringTags(useShownTags(question));
  // Tagged per part: each part's names after its label when the parts differ; the tooltip goes part by part.
  const shownState = useShownTagState(question);
  // Topics as the bank reads them (the teacher's MCQ topics, k-0569; a long question's LQ topics, k-0841), then free tags and 題型.
  const scheme = schemeFor(question.type);
  const byPart =
    shownState && shownState.slots.length > 0 ? outlineTagLine(shownState, topicSide, { noTopic: m.noTopicYet, tags: m.tagsLabel }, scheme) : undefined;
  const tagLine = byPart ?? (tags.length > 0 ? { text: topicNames(tags, topicSide, scheme), title: tagTitle(tags, view, scheme) } : undefined);
  // Tagged outside the paper's topic scope (k-0689): a small mark, the words in its tooltip.
  const topicScope = useWorksheetStore((s) => s.worksheet.topicScope);
  const outside = outsideScope(topicScope, shownState && shownState.slots.length > 0 ? derivedTags(shownState) : tags);

  const menuItems: MenuItem[] = [
    { label: m.duplicate, onSelect: () => duplicateQuestion(question.id) },
    {
      label: m.copyForWord,
      onSelect: () => {
        // Rasterize first, so a question containing a diagram pastes it as one image
        // rather than dropping it.
        void renderDiagramImages(worksheet, mode).then((diagramImages) =>
          copyForWord(questionClipboardHtml(worksheet, question.id, mode, diagramImages), excerpt),
        );
      },
    },
    ...bank.items,
    ...otherSections.map((candidate, index) => ({
      label: m.moveTo(plain(candidate.text.en) || plain(candidate.text.zh) || m.sectionN(index + 1)),
      onSelect: () => reorderFlowItem(question.id, candidate.id, 'after'),
      separated: index === 0,
    })),
    {
      label: m.deleteQuestion,
      onSelect: () => removeQuestion(question.id),
      danger: true,
      separated: true,
      icon: <TrashIcon size={15} />,
    },
  ];

  return (
    <li
      ref={rowRef}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move';
        hideNativeDragImage(event);
        setDragId(question.id);
      }}
      onDragEnd={() => {
        setDragId(undefined);
        setIsOver(undefined);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        if (dragId && dragId !== question.id) setIsOver(dropEdge(event));
      }}
      onDragLeave={() => setIsOver(undefined)}
      onDrop={(event) => {
        event.preventDefault();
        // One route for every case. With a single document flow there is no "across"
        // to handle: landing next to this row is the whole move, and which section the
        // item ends up in follows from which heading it lands after.
        if (dragId && dragId !== question.id) {
          reorderFlowItem(dragId, question.id, dropEdge(event));
        }
        setDragId(undefined);
        setIsOver(undefined);
      }}
      className={`group relative flex items-center gap-1.5 rounded-md py-2 pl-1.5 pr-1.5 transition-colors duration-150 ease-out-soft ${
        isSelected ? 'bg-surface-hover' : 'hover:bg-surface-hover'
      } ${isOver ? DROP_LINE[isOver] : ''} ${
        dragId === question.id ? 'opacity-40' : ''
      }`}
    >
      {/* Selection is the accent bar, the same gesture as everywhere else in the
          chrome — not a tinted, ringed, chip-filled row. */}
      <SelectionBar on={isSelected} />
      <span
        aria-hidden
        className="cursor-grab text-ink-subtle/50 transition-colors duration-150 ease-out-soft group-hover:text-ink-subtle active:cursor-grabbing"
        title={m.dragToReorder}
      >
        <GripIcon size={14} />
      </span>

      <button
        type="button"
        onClick={onSelect}
        aria-current={isSelected}
        className="flex min-w-0 flex-1 cursor-pointer items-baseline gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1"
      >
        <span
          className={`w-4 shrink-0 text-right text-[11px] font-semibold tabular-nums transition-colors duration-150 ease-out-soft ${
            isSelected ? 'text-accent-ink' : 'text-ink-muted'
          }`}
        >
          {number ?? '–'}
        </span>
        <span className="truncate text-xs text-ink" title={excerpt}>
          {excerpt || <span className="text-ink-subtle">{m.untitledQuestion}</span>}
        </span>
      </button>

      {/* Facts as quiet text, not a chip parade: the type code and the marks share
          one muted line of tabular figures. */}
      {question.aiMade === true && (
        // Written by the Question studio and not checked yet (cleared by Checked in the Edit panel).
        <span className="shrink-0 text-accent-ink" role="img" title={ai.outlineMark} aria-label={ai.outlineMark}>
          <SparkleIcon size={11} />
        </span>
      )}
      <span
        className="shrink-0 text-[10px] font-medium tracking-wide text-ink-subtle"
        title={plain(requireQuestionType(question).displayName[lang === 'en' ? 'en' : 'zh'])}
      >
        {typeBadge(question)}
      </span>
      {tagLine && (
        <span className="max-w-[72px] shrink-0 truncate text-[10px] text-ink-subtle" title={tagLine.title}>
          {tagLine.text}
        </span>
      )}
      {outside.length > 0 && (
        <span
          data-outside-scope
          role="img"
          aria-label={scopeWords.outsideShort}
          title={scopeWords.outsideNote(outside.map((code) => topicHeading(code, topicSide)).join(', '))}
          className="h-1.5 w-1.5 shrink-0 rounded-full bg-warn-ink"
        />
      )}
      <span className="shrink-0 text-[10px] tabular-nums text-ink-subtle">
        {m.marksShort(questionMarks(question))}
      </span>

      {/* Row actions stay hidden until the row is hovered or focused within. */}
      <span className="flex shrink-0 items-center opacity-0 transition-opacity duration-150 ease-out-soft focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
        <IconButton label={m.moveUp} onClick={() => moveQuestion(question.id, -1)}>
          <ChevronUpIcon size={14} />
        </IconButton>
        <IconButton label={m.moveDown} onClick={() => moveQuestion(question.id, 1)}>
          <ChevronDownIcon size={14} />
        </IconButton>
        <Menu items={menuItems} label={m.actionsForQuestion(String(number ?? ''))} onOpen={bank.onOpen} />
      </span>
      {bank.dialog}
    </li>
  );
}

/**
 * The tab that heads a page's items.
 *
 * A page break used to appear in the outline as an ordinary row — an item *between*
 * two questions — which is a faithful description of the model and a poor description
 * of what a teacher made. They added a page; the row said "Page break" and sat in the
 * list looking like a divider, giving no clue which of the questions below it were on
 * that page. So the break became the heading of the run it opens, and its delete action
 * removes the page rather than "the element".
 *
 * Every sheet gets a tab, the automatic ones too, so a tab alone did not say which pages a
 * teacher's break opened (k-0818, u-2169). The break is drawn again above the tab it opens,
 * as `OutlinePageBreak`, the way its marker sits above the sheet; the tab itself carries a
 * plain sheet icon, so the break's glyph means only a teacher's break.
 *
 * It is also a drop target: dropping a question on the tab moves it to the **start** of
 * that page, which is the one position the rows underneath cannot express (they can
 * only land something before or after themselves).
 */
function PageGroupHeader({
  group,
  open,
  onToggle,
}: {
  group: PageGroup;
  open: boolean;
  onToggle: () => void;
}) {
  const m = useMessages(OUTLINE_MESSAGES);
  const removeLayoutElement = useWorksheetStore((s) => s.removeLayoutElement);
  const removeMany = useWorksheetStore((s) => s.removeMany);
  const reorderFlowItem = useWorksheetStore((s) => s.reorderFlowItem);
  const dragId = useWorksheetStore((s) => s.dragQuestionId);
  const setDragId = useWorksheetStore((s) => s.setDragQuestionId);
  const [isOver, setIsOver] = useState(false);

  const count = group.items.length;
  const label =
    group.pageNumber === undefined
      ? m.notPlaced
      : group.lastPageNumber
        ? m.pages(group.pageNumber, group.lastPageNumber)
        : m.page(group.pageNumber);

  // Dropping onto the tab lands the item at the head of the page. With no items to
  // aim at, the break itself is the anchor — the same rule the blank sheet follows.
  const anchor = group.items[0]?.id ?? group.breakId;

  return (
    <div
      onDragOver={(event) => {
        if (!dragId || !anchor || dragId === anchor) return;
        event.preventDefault();
        setIsOver(true);
      }}
      onDragLeave={() => setIsOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setIsOver(false);
        if (!dragId || !anchor || dragId === anchor) return;
        // `before` the first item puts it at the top of the page; with only a break to
        // aim at, `after` the break is what lands it on the sheet the break opened.
        reorderFlowItem(dragId, anchor, group.items.length > 0 ? 'before' : 'after');
        setDragId(undefined);
      }}
      className={`group/page relative mt-1.5 flex items-center gap-1 rounded-md px-1.5 py-1 first:mt-0 ${
        isOver ? 'bg-accent-soft ring-1 ring-accent/40' : ''
      }`}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-1 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        {/* One chevron that turns, rather than two glyphs swapped. */}
        <span className="shrink-0 text-ink-subtle" aria-hidden>
          <ChevronRightIcon
            size={11}
            className={`transition-transform duration-150 ease-out-soft ${open ? 'rotate-90' : ''}`}
          />
        </span>
        <span className="shrink-0 text-ink-subtle" aria-hidden>
          <SheetIcon size={12} />
        </span>
        <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-ink-muted transition-colors duration-150 ease-out-soft group-hover/page:text-ink">
          {label}
        </span>
        {/* The count is what a collapsed tab is for — it has to say what is inside
            without being opened. */}
        <span className="truncate text-[10px] text-ink-subtle">
          {count === 0 ? m.emptyGroup : m.items(count)}
        </span>
      </button>

      {/* Only a page a break actually opened can be deleted: the first page of the
          document is not something the teacher added, so there is nothing to remove. */}
      {group.breakId && (
        <span className="shrink-0 opacity-0 transition-opacity duration-150 ease-out-soft focus-within:opacity-100 group-hover/page:opacity-100 pointer-coarse:opacity-100">
          <Menu
            label={m.actionsFor(label)}
            items={[
              {
                label: m.removeBreak,
                onSelect: () => removeLayoutElement(group.breakId!),
              },
              {
                label: count === 0 ? m.deletePage : m.deletePageAnd(count),
                onSelect: () => removeMany([group.breakId!, ...group.items.map((i) => i.id)]),
                danger: true,
                separated: true,
                icon: <TrashIcon size={15} />,
              },
            ]}
          />
        </span>
      )}
    </div>
  );
}

/** What the drag chip should say for whatever id is in hand. */
function dragLabelFor(
  worksheet: Worksheet,
  numbering: NumberingPlan,
  dragId: string | undefined,
  m: Messages<typeof OUTLINE_MESSAGES>,
  kinds: Messages<typeof LAYOUT_KIND_MESSAGES>,
  lang: UiLanguage,
  view: LanguageMode,
) {
  if (!dragId) return undefined;

  const question = worksheet.questions.find((q) => q.id === dragId);
  if (question) {
    const number = numbering.byQuestionId.get(dragId)?.number;
    const excerpt = questionExcerpt(question, view);
    return {
      label: m.dragQuestion(number ? String(number) : ''),
      // The type's own name comes from the registry, so a new type labels its ghost
      // without this file learning about it (§9).
      detail: excerpt || plain(requireQuestionType(question).displayName[lang === 'en' ? 'en' : 'zh']),
    };
  }

  const element = worksheet.layout.find((e) => e.id === dragId);
  if (element) return { label: kinds[element.kind], detail: m.dragElement };
  return { label: m.dragItem };
}

/**
 * A section's items, cut into the sheets they landed on.
 *
 * A page is **measured, not modelled** — there is no `Page` in the document — so this
 * groups by what the paginator reported rather than by anything stored. Two consequences
 * follow, and they are the whole reason this is a view over `resolveFlow` rather than a
 * container in the model:
 *
 * - **A group is a result, not a promise.** Adding a question to a full page pushes
 *   whatever no longer fits onto the next one, exactly as the printed document behaves.
 *   The groups re-cut themselves on the next measurement; nothing pins them.
 * - **A section can start mid-sheet**, so the same page number can appear under two
 *   sections. The page's number is used as a label, never as a key.
 *
 * Items the composition does not mention — anything added since the last measurement,
 * or everything at all before the first one — land in a trailing group with no page
 * number. That keeps a new question visible in the outline for the frame before the
 * paginator catches up, rather than having it vanish until measurement lands.
 */
interface PageGroup {
  /** 1-based page number, or undefined for items not yet measured onto a sheet. */
  pageNumber?: number;
  /**
   * The last sheet this group's content runs onto, when its last item is cut across
   * sheets that hold nothing else (a long question's tail, before a Page break or a
   * question that starts one). Those sheets have no item of their own to group, so
   * without this the outline went from Page 1 to Page 3.
   */
  lastPageNumber?: number;
  /** The page break that opened this sheet, if one did — what makes it deletable. */
  breakId?: string;
  items: ReturnType<typeof resolveFlow>;
}

export function groupByPage(
  items: ReturnType<typeof resolveFlow>,
  pages: PageComposition[],
): PageGroup[] {
  // Which sheet each id landed on, and which sheet each break opened.
  const pageOf = new Map<string, number>();
  for (const page of pages) {
    for (const id of page.flowIds) pageOf.set(id, page.index);
  }

  const groups: PageGroup[] = [];
  let current: PageGroup | undefined;

  for (const item of items) {
    const index = pageOf.get(item.id);
    // A run continues while the page number holds. `undefined` (not yet measured) is
    // its own run, so unmeasured items do not silently join the last real page.
    if (!current || current.pageNumber !== (index === undefined ? undefined : index + 1)) {
      current = {
        pageNumber: index === undefined ? undefined : index + 1,
        breakId: index === undefined ? undefined : pages[index]?.breakId,
        items: [],
      };
      groups.push(current);
    }
    current.items.push(item);
  }

  // A sheet that holds only the tail of the item before it — no content id, no break —
  // belongs to the group that item ends, which then names the sheets it spans. Only
  // the group holding the sheet's last item: a page number can head two groups.
  for (const group of groups) {
    if (group.pageNumber === undefined) continue;
    const sheet = pages[group.pageNumber - 1];
    const lastId = group.items[group.items.length - 1]?.id;
    if (!sheet || !lastId || sheet.flowIds[sheet.flowIds.length - 1] !== lastId) continue;
    let next = group.pageNumber;
    // `flowIds` is empty only on such a sheet: one a break opened lists its break.
    while (pages[next]?.flowIds.length === 0) next += 1;
    if (next > group.pageNumber) group.lastPageNumber = next;
  }

  // A page the teacher added but has not filled has no items at all, so nothing above
  // creates a group for it — yet it is the one page most in need of being visible and
  // droppable. Insert it at the position its break occupies in the flow.
  for (const page of pages) {
    if (!page.breakId || page.flowIds.length > 1) continue;
    if (groups.some((group) => group.pageNumber === page.index + 1)) continue;
    const at = groups.findIndex(
      (group) => group.pageNumber !== undefined && group.pageNumber > page.index + 1,
    );
    const empty: PageGroup = {
      pageNumber: page.index + 1,
      breakId: page.breakId,
      items: [],
    };
    if (at < 0) groups.push(empty);
    else groups.splice(at, 0, empty);
  }

  return groups;
}

/**
 * Where the Content list draws each page break (k-0818, u-2169).
 *
 * A break the page has measured opened a sheet (`PageComposition.breakId`), so it heads that
 * sheet's group and is drawn above the group's tab (`aboveTab`), out of the rows. A break the
 * page has not measured yet (added since the last measurement, or none has run) stays in the
 * rows at its place in the flow, so it never vanishes for a frame.
 */
export function placeBreaks(
  items: ReturnType<typeof resolveFlow>,
  pages: PageComposition[],
): { rows: ReturnType<typeof resolveFlow>; aboveTab: Set<string> } {
  const opened = new Set(pages.flatMap((page) => (page.breakId ? [page.breakId] : [])));
  const isBreak = (item: ReturnType<typeof resolveFlow>[number]) =>
    item.type === 'layout' && item.element.kind === 'pageBreak';
  return {
    rows: items.filter((item) => !(isBreak(item) && opened.has(item.id))),
    aboveTab: new Set(items.filter((item) => isBreak(item) && opened.has(item.id)).map((item) => item.id)),
  };
}

export function Outline({
  numbering,
  pages,
  onOpenSettings,
}: {
  numbering: NumberingPlan;
  pages: PageComposition[];
  onOpenSettings: () => void;
}) {
  const m = useMessages(OUTLINE_MESSAGES);
  const kinds = useMessages(LAYOUT_KIND_MESSAGES);
  const lang = useUiLanguage();
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const selectedQuestionId = useWorksheetStore((s) => s.selectedQuestionId);
  const select = useWorksheetStore((s) => s.select);
  const addQuestion = useWorksheetStore((s) => s.addQuestion);
  const addLayoutElement = useWorksheetStore((s) => s.addLayoutElement);
  const removeLayoutElement = useWorksheetStore((s) => s.removeLayoutElement);
  const requestElementSelect = useWorksheetStore((s) => s.requestElementSelect);
  const selectedElementId = useWorksheetStore((s) => s.selectedElementId);
  const dragQuestionId = useWorksheetStore((s) => s.dragQuestionId);
  const view = useWorksheetStore((s) => s.mode.language);

  /*
   * Which page groups are folded away, by group key.
   *
   * Collapsed rather than expanded is stored, so a page is open by default — a grouping
   * nobody has seen before must not start by hiding the content it is grouping. Keyed by
   * page number rather than by index, so adding a question above does not fold a
   * different page than the one the teacher folded.
   */
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  const ghost = dragLabelFor(worksheet, numbering, dragQuestionId, m, kinds, lang, view);

  // The shared chain, so the outline, the toolbar, the file list and the `.docx`
  // filename give one answer to "what is this document called". Spelling the fallback
  // out here again is how this header kept naming the document by its *printed* title
  // after a rename had given it a different name everywhere else.
  const title = documentName(worksheet) ?? m.untitled;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <DragGhost label={ghost?.label} detail={ghost?.detail} />

      {/* The document's own name and the way into its settings. This is where a user
          looks for "where do I change the title?" — next to the title, rather than
          behind an accordion labelled in 10px capitals. */}
      <div className="flex items-center gap-2 border-b border-line px-3 py-2.5">
        {/* Shortened in the middle, as on the bar (k-0762): the end tells papers apart. */}
        <FittedName text={title} className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink" />
        <Button size="sm" variant="subtle" onClick={onOpenSettings} title={m.setupTitle}>
          <PageSetupIcon size={14} />
          {m.setup}
        </Button>
      </div>

      <div className="scroll-slim min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {(() => {
          const items = resolveFlow(worksheet);
          if (items.length === 0) {
            return (
              <p className="px-2 py-2.5 text-[11px] text-ink-subtle">
                {m.empty}
              </p>
            );
          }

          /*
           * A measured page break is not listed as an item — it heads the run it opened
           * (§`PageGroupHeader`) and is drawn above that run's tab (§`placeBreaks`).
           * Taking it out here rather than inside the grouping keeps `groupByPage` a pure
           * cut of whatever it is handed, and so testable without knowing which kinds are
           * drawn.
           */
          const { rows: visible, aboveTab } = placeBreaks(items, pages);
          const groups = groupByPage(visible, pages);

          const breakRow = (breakId: string, as: 'li' | 'div') => (
            <OutlinePageBreak
              key={`break-${breakId}`}
              breakId={breakId}
              as={as}
              selected={selectedElementId === breakId}
              onSelect={() => requestElementSelect(breakId)}
              onRemove={() => removeLayoutElement(breakId)}
            />
          );
          // A break heads one group; drawn once even if its page number heads two.
          const drawn = new Set<string>();

          const renderItems = (group: PageGroup) =>
            group.items.map((item) =>
              item.type === 'layout' && item.element.kind === 'pageBreak' ? (
                breakRow(item.id, 'li')
              ) : item.type === 'question' ? (
                <QuestionRow
                  key={item.id}
                  question={item.question}
                  numbering={numbering}
                  isSelected={selectedQuestionId === item.question.id}
                  onSelect={() => select(item.question.id)}
                />
              ) : (
                <LayoutRow key={item.id} element={item.element} />
              ),
            );

          // Before the first measurement there is one unnumbered group holding
          // everything; heading it "Not yet placed" would be noise on a document that
          // simply has not been measured yet, so the rows render bare.
          if (groups.length === 1 && groups[0].pageNumber === undefined) {
            return <ul className="space-y-px">{renderItems(groups[0])}</ul>;
          }

          /*
           * Pages are the top level, and a section heading is a row inside one.
           *
           * This is the fix the whole flattening was for. Groups used to nest inside a
           * per-section loop, so a sheet shared by two sections — which every real
           * paper has, since Section B starts where Section A ends rather than on a
           * fresh page — was drawn twice: once under each section, each copy holding
           * only that section's half and each offering its own drop targets for the
           * same physical page. One sheet is now one group, and the section marker
           * appears in it at the point the printed page shows it.
           */
          return groups.map((group, groupIndex) => {
            const key = `${group.pageNumber ?? 'unplaced'}-${groupIndex}`;
            const open = !collapsed.has(key);
            const breakId = group.breakId && aboveTab.has(group.breakId) && !drawn.has(group.breakId) ? group.breakId : undefined;
            if (breakId) drawn.add(breakId);
            return (
              <div key={key}>
                {breakId && breakRow(breakId, 'div')}
                <PageGroupHeader
                  group={group}
                  open={open}
                  onToggle={() =>
                    setCollapsed((prev) => {
                      const next = new Set(prev);
                      if (next.has(key)) next.delete(key);
                      else next.add(key);
                      return next;
                    })
                  }
                />
                {open && (
                  <ul className="space-y-px border-l border-line pl-1.5 ml-2">
                    {group.items.length === 0 ? (
                      <li className="py-1.5 pl-1 text-[11px] text-ink-subtle">
                        {m.emptyPage}
                      </li>
                    ) : (
                      renderItems(group)
                    )}
                  </ul>
                )}
              </div>
            );
          });
        })()}

        {/* One add affordance for the document, not one per section.
            The add rail on the left is the primary way to insert anything; this row
            exists for adding at the end without first clearing the selection. Question
            types come from the registry, which keeps this an extension point (§5.3, §9). */}
        <div className="mt-1 px-1">
          <Menu
            align="left"
            label={m.addToWorksheet}
            trigger={
              <span className="flex items-center gap-1.5 text-[11px]">
                <PlusIcon size={13} />
                {m.addHere}
              </span>
            }
            items={[
              ...listQuestionTypes().map((definition) => ({
                label: plain(definition.displayName[lang === 'en' ? 'en' : 'zh']),
                onSelect: () => addQuestion(definition.id),
                icon:
                  definition.id === 'mcq' ? <McqIcon size={15} /> : <StructuredIcon size={15} />,
              })),
              {
                label: m.addSection,
                onSelect: () => addLayoutElement(createSectionElement()),
                icon: <SectionIcon size={15} />,
                separated: true,
              },
              {
                label: m.addPartHeader,
                onSelect: () =>
                  addLayoutElement(
                    createPartHeaderElement(
                      bi('Part A: Multiple-choice questions', '甲部：多項選擇題'),
                    ),
                  ),
                icon: <PartHeaderIcon size={15} />,
              },
              {
                label: kinds.heading,
                onSelect: () => addLayoutElement(createHeadingElement()),
                icon: <HeadingIcon size={15} />,
              },
              {
                label: kinds.labelList,
                onSelect: () => addLayoutElement(createLabelListElement()),
                icon: <LabelListIcon size={15} />,
              },
              {
                label: m.addText,
                onSelect: () => addLayoutElement(createTextElement()),
                icon: <TextIcon size={15} />,
              },
              {
                label: kinds.answerLines,
                onSelect: () => addLayoutElement(createAnswerLinesElement()),
                icon: <AnswerLinesIcon size={15} />,
              },
              {
                label: kinds.spacer,
                onSelect: () => addLayoutElement(createSpacerElement()),
                icon: <SpacerIcon size={15} />,
              },
              {
                label: kinds.divider,
                onSelect: () => addLayoutElement(createDividerElement()),
                icon: <DividerIcon size={15} />,
              },
              {
                label: kinds.pageBreak,
                onSelect: () => addLayoutElement(createPageBreakElement()),
                icon: <PageBreakIcon size={15} />,
                separated: true,
              },
            ]}
          />
        </div>
      </div>
    </div>
  );
}
