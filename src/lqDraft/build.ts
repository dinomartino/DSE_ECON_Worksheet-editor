import { answerSpaceFor } from '@/generate/recipe';
import { toRuns } from '@/generate/validate';
import { createParagraphBlock, createPart, createStructuredQuestion, createSubPart } from '@/model/factories';
import { createMarkGroup, createMarkPoint, createMarkRoute } from '@/model/markScheme';
import type { MarkGroup, MarkScheme } from '@/model/markSchemeTypes';
import type { BiText, Question, QuestionPart, QuestionSubPart, StructuredQuestion } from '@/model/types';
import { stemBlocks } from '@/questionStudio/stemTable';
import type { QuestionBuild } from '@/store/worksheetStore';
import { topicTags } from './topic';
import type { BiDraft, GroupDraft, LqDraft, PartDraft, SchemeDraft } from './types';

/**
 * A checked draft → the editor's own `structured` question (k-0797): the stem's words and
 * tables (`stemTable.ts`, as the studio draws a pipe-row table), each part and sub-part with
 * its marks and its scheme as a `MarkScheme` (one route; a group's `n@`, "any N" and `max`
 * kept as rules, so totals stay derived, never stored), dotted answer space when asked,
 * the key point as its topic tag, and `aiMade` until the teacher presses Checked (as every
 * studio question). Nothing here touches a paper: the store inserts what this returns.
 */

const biText = (draft: BiDraft): BiText => ({ en: toRuns(draft.en), zh: toRuns(draft.zh) });
const hasWords = (draft: BiDraft) => draft.en.trim() !== '' || draft.zh.trim() !== '';

function groupOf(draft: GroupDraft): MarkGroup {
  const points = draft.points.map((p) => ({
    ...createMarkPoint(p.marks),
    text: biText(p.text),
    ...(p.alternatives.some(hasWords) ? { alternatives: p.alternatives.filter(hasWords).map(biText) } : {}),
  }));
  return {
    ...createMarkGroup(points),
    ...(hasWords(draft.heading) ? { heading: biText(draft.heading) } : {}),
    ...(draft.each > 0 ? { each: draft.each } : {}),
    ...(draft.take > 0 ? { take: draft.take } : {}),
    ...(draft.max > 0 ? { max: draft.max } : {}),
  };
}

/** The draft's scheme as the editor holds one; undefined when it has no point. */
export function schemeOf(draft: SchemeDraft): MarkScheme | undefined {
  const groups = draft.groups.filter((g) => g.points.length > 0).map(groupOf);
  if (!groups.length) return undefined;
  return { routes: [{ ...createMarkRoute(), groups }] };
}

export interface BuildOptions {
  /** The key point the question tests (its topic tag); none when absent. A draft from before k-0840. */
  keyPoint?: string;
  /** Our LQ topic (k-0840, `@lq:<key>`): tagged with its EDB codes plus the topic where they do not say it (`./topic.ts:topicTags`); wins over `keyPoint`. */
  topic?: string;
  /** Dotted lines from its marks under each answer leaf (the ✦ chat: every paper but a Paper 1, `generate/recipe.ts:aiLongAnswerSpace`). */
  answerSpace: boolean;
}

/**
 * The draft's parts as the editor's parts, each one kept as a part (a lone part stays "(a)").
 * `fillDraft` folds a lone part into the stem; DRQ's point-marked part lists use this as is.
 */
export function draftParts(parts: readonly PartDraft[], opts: Pick<BuildOptions, 'answerSpace'>): QuestionPart[] {
  const leaf = <L extends QuestionPart | QuestionSubPart>(base: L, text: BiDraft, marks: number, scheme: SchemeDraft): L => {
    const built = schemeOf(scheme);
    return {
      ...base,
      blocks: [createParagraphBlock(biText(text))],
      marks,
      ...(built ? { scheme: built } : {}),
      ...(opts.answerSpace ? { answerSpace: answerSpaceFor(marks) } : {}),
    };
  };
  return parts.map((p): QuestionPart => {
    if (!p.subParts.length) return leaf(createPart(), p.text, p.marks, p.scheme);
    // A part with sub-parts carries no marks of its own: its total is derived from theirs.
    const { marks: _own, ...base } = createPart();
    void _own;
    return {
      ...base,
      blocks: [createParagraphBlock(biText(p.text))],
      subParts: p.subParts.map((s) => leaf(createSubPart(), s.text, s.marks, s.scheme)),
    };
  });
}

/** The draft's tags: its LQ topic's (k-0840), else its key point (an older draft), else none. */
function tagsOf(opts: Pick<BuildOptions, 'keyPoint' | 'topic'>): { tags?: string[] } {
  const tags = opts.topic ? topicTags(opts.topic) : [];
  if (tags.length) return { tags };
  return opts.keyPoint ? { tags: [opts.keyPoint] } : {};
}

/** The question filled into `fresh` (the store's own `create()` for `structured`). */
export function fillDraft(draft: LqDraft, opts: BuildOptions): (fresh: Question) => Question {
  return (fresh) => {
    const q = fresh as StructuredQuestion;
    // u-28of: one part without sub-parts is the whole task, as on a real paper: written under
    // the stem with its marks and scheme on the question, never a lone "(a)".
    const only = draft.parts.length === 1 && !draft.parts[0].subParts.length ? draft.parts[0] : undefined;
    if (only) {
      const built = schemeOf(only.scheme);
      return {
        ...q,
        blocks: [...stemBlocks(draft.stem), createParagraphBlock(biText(only.text))],
        parts: [],
        marks: only.marks,
        ...(built ? { scheme: built } : {}),
        ...(opts.answerSpace ? { answerSpace: answerSpaceFor(only.marks) } : {}),
        ...tagsOf(opts),
        aiMade: true,
      } satisfies StructuredQuestion;
    }
    const parts = draftParts(draft.parts, opts);
    return {
      ...q,
      blocks: stemBlocks(draft.stem),
      parts,
      ...tagsOf(opts),
      aiMade: true,
    } satisfies StructuredQuestion;
  };
}

/** What `insertQuestionBatch` takes: one structured question. */
export function draftBuild(draft: LqDraft, opts: BuildOptions): QuestionBuild {
  return { typeId: 'structured', fill: fillDraft(draft, opts) };
}

/** The draft as a question in memory, for the preview (never saved; ids are throwaway). */
export function draftQuestion(draft: LqDraft, opts: BuildOptions): StructuredQuestion {
  return fillDraft(draft, opts)(createStructuredQuestion()) as StructuredQuestion;
}
