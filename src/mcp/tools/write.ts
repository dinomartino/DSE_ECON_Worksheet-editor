import { computeNumbering } from '@/model/numbering';
import { unknownScopeCodes } from '@/model/topicScope';
import { isTopicCode as isTopicCodeShape } from '@/model/topics';
import type { Worksheet } from '@/model/types';
import { failure } from '../results';
import type { EditorState, McpChange, ToolContext, ToolResult } from '../types';

/**
 * What every write tool shares (k-0759, u-ql9k "tes with undo"): a read-only paper is
 * refused before anything is built; each write is one store commit, so one ⌘Z undoes it;
 * the editor shows a notice with Undo (`ctx.onChange`).
 */

export const READ_ONLY = failure(
  'This paper is open read-only (it was saved by a newer Econ Studio), so nothing can be changed.',
  '這份試卷以唯讀方式開啟（由較新版本的 Econ Studio 儲存），因此無法修改。',
);

export const OTHER_PAPER = failure(
  'The teacher opened another paper while you were working. Call get_paper again.',
  '老師在你處理期間開啟了另一份試卷。請再次使用 get_paper。',
);

export const UNDO_NOTE = 'The change is in the editor now; the teacher can undo it with Cmd/Ctrl+Z.';

export function refusal(state: EditorState): ToolResult | null {
  return state.readOnly ? READ_ONLY : null;
}

export function changed(ctx: ToolContext, change: McpChange, committed: Worksheet): void {
  ctx.onChange?.(change, committed);
}

export function numberOf(worksheet: Worksheet, questionId: string): number | undefined {
  return computeNumbering(worksheet).byQuestionId.get(questionId)?.number;
}

/** Topic codes the syllabus knows, and the rest (reported, never written). */
export { isTopicCode } from '@/model/topics';

/**
 * The codes in `given` this build's syllabus does not list. `unknownScopeCodes` alone misses a
 * code that is not even shaped like one ("Z9"): `normalizeTopicScope` drops it first, so a scope
 * of only such codes would quietly become "all topics".
 */
export function unknownTopicCodes(given: readonly string[]): string[] {
  return given.filter((code) => !isTopicCodeKnown(code));
}

function isTopicCodeKnown(code: string): boolean {
  return isTopicCodeShape(code) && unknownScopeCodes([code]).length === 0;
}
