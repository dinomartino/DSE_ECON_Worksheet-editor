'use client';

import { SelectField } from '@/components/ui';
import { Field } from '@/components/ui/Dialog';
import { useMessages } from '@/i18n/language';
import { documentShape, paperKind } from '@/model/documentShape';
import { startsEveryQuestion } from '@/render/pageFlow';
import { DEFAULT_GAP_LINES, defaultGapLines, isLongQuestion } from '@/render/questionGap';
import { useWorksheetStore } from '@/store/worksheetStore';
import { DOCUMENT_SETTINGS_MESSAGES } from './DocumentSettings.messages';

/** The MCQ paper's measured gap, for the label of "Default" while the paper has no question to ask. */
const PAPER1_EMPTY_GAP_LINES = 3;

/** The most blank lines the paper-wide choice offers; a single question can ask for more. */
const PAPER_GAP_CHOICES = [1, 2, 3, 4, 5, 6];

/**
 * Setup → Page → Between MC questions and Between long questions: the blank lines (on the
 * fixed 12pt grid) that separate two questions of one kind, on every paper shape. Two
 * numbers since k-0835 (u-sgko), so spacing out the MC run never pushes long questions
 * apart, nor the other way round (§ `paperGapLines`).
 *
 * "Default" is stored as absence. For MC it keeps tracking the shape's own number — the MCQ
 * paper's measured three, a single line anywhere else — and a chosen number is
 * `Worksheet.examGapLines`. For long questions it is one line on every shape, so the next
 * question starts a line under the answer lines of the one before; a chosen number is
 * `Worksheet.longGapLines`. Each counts straight under a question of the same kind
 * (§ `boundaryGapLines`), which the hints say. A select shows while the paper holds that
 * kind, or nothing yet that it would not offer, or a number of its own (so it can be
 * cleared). While "Start every question on a new page" is on, every such question opens a
 * sheet and gets no gap, so a line says the numbers are idle rather than leaving a choice
 * that quietly does nothing.
 */
export function BetweenQuestionsField() {
  const m = useMessages(DOCUMENT_SETTINGS_MESSAGES);
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const setExamGapLines = useWorksheetStore((s) => s.setExamGapLines);
  const setLongGapLines = useWorksheetStore((s) => s.setLongGapLines);
  const shape = documentShape(worksheet);
  const kind = paperKind(worksheet);
  const idle = startsEveryQuestion(worksheet);

  const firstMc = worksheet.questions.find((question) => !isLongQuestion(question));
  const hasLong = worksheet.questions.some(isLongQuestion);
  const empty = worksheet.questions.length === 0;
  const showMc = firstMc !== undefined || worksheet.examGapLines !== undefined || (empty && kind !== 'lqWorksheet' && kind !== 'lqMock');
  const showLong = hasLong || worksheet.longGapLines !== undefined || (empty && kind !== 'paper1');

  // What "Default" means for the MC run: read off its first MC (a Paper 1 holds one kind), or
  // the MCQ paper's measured three while it has none; a single line elsewhere.
  const mcDefault = firstMc
    ? defaultGapLines(shape, firstMc)
    : shape === 'paper1'
      ? PAPER1_EMPTY_GAP_LINES
      : DEFAULT_GAP_LINES;

  return (
    <>
      {showMc && (
        <Field label={m.betweenQuestions} hint={m.betweenQuestionsHint}>
          <SelectField<number>
            value={worksheet.examGapLines ?? 0}
            options={[
              {
                value: 0,
                label: shape === 'paper1' ? m.gapDefault(mcDefault) : m.gapDefaultOrdinary(mcDefault),
              },
              ...PAPER_GAP_CHOICES.map((lines) => ({ value: lines, label: m.gapLines(lines) })),
            ]}
            onChange={(lines) => setExamGapLines(lines === 0 ? undefined : lines)}
          />
        </Field>
      )}
      {showLong && (
        <Field label={m.betweenLong} hint={m.betweenLongHint}>
          <SelectField<number>
            // One line is the default itself (the floor), so it is not offered twice.
            value={worksheet.longGapLines !== undefined && worksheet.longGapLines > DEFAULT_GAP_LINES ? worksheet.longGapLines : 0}
            options={[
              { value: 0, label: m.gapDefaultOrdinary(DEFAULT_GAP_LINES) },
              ...PAPER_GAP_CHOICES.filter((lines) => lines > DEFAULT_GAP_LINES).map((lines) => ({
                value: lines,
                label: m.gapLines(lines),
              })),
            ]}
            onChange={(lines) => setLongGapLines(lines === 0 ? undefined : lines)}
          />
        </Field>
      )}
      {idle && (showMc || showLong) && (
        <p className="text-[11px] leading-relaxed text-ink-subtle" data-testid="between-questions-idle">
          {m.betweenQuestionsIdle}
        </p>
      )}
    </>
  );
}
