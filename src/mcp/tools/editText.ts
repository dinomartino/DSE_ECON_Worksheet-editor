import { fromRuns, toRuns } from '@/generate/validate';
import { collectTexts } from '@/model/textWalk';
import type { InlineRun, RichText } from '@/model/types';
import { data, failure } from '../results';
import type { McpTool } from '../types';
import { changed, numberOf, OTHER_PAPER, refusal, UNDO_NOTE } from './write';

/**
 * A run's look that `**bold**` cannot say. The same value on every run (a whole paragraph in
 * 12 pt, or in italics) is carried onto the new text; a mix (one word in italics, a
 * subscript, a fraction) means the AI never saw it, so the edit is refused rather than lose it.
 */
const STYLE_KEYS = ['italic', 'underline', 'fontSize', 'color', 'fonts'] as const;
const INLINE_ONLY = ['vertAlign', 'fraction'] as const;

type Style = Partial<Pick<InlineRun, (typeof STYLE_KEYS)[number]>>;

export function carriedStyle(runs: RichText): Style | 'mixed' {
  const visible = runs.filter((r) => r.text !== '');
  if (visible.some((r) => INLINE_ONLY.some((k) => r[k] !== undefined))) return 'mixed';
  const style: Style = {};
  for (const key of STYLE_KEYS) {
    const values = new Set(visible.map((r) => JSON.stringify(r[key] ?? null)));
    if (values.size > 1) return 'mixed';
    const value = visible[0]?.[key];
    if (value !== undefined) Object.assign(style, { [key]: value });
  }
  return style;
}

export const editText: McpTool = {
  name: 'edit_text',
  title: 'Change one text',
  description:
    'Replaces one text of the open paper (one side: en or zh) in one step the teacher can undo. Give its `path` and ' +
    'the text exactly as get_question showed it (`expected`); if the teacher changed it since, nothing is written and ' +
    'you should read it again. **bold** is the only markup. A text with formatting you cannot see (a word in italics, ' +
    'a subscript, a fraction) is not changed; ask the teacher to edit that one by hand.',
  inputSchema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'From get_question.' },
      side: { type: 'string', enum: ['en', 'zh'] },
      expected: { type: 'string', description: 'The current text, exactly as get_question gave it.' },
      text: { type: 'string', description: 'The new text.' },
    },
    required: ['path', 'side', 'expected', 'text'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  needsPaper: true,
  run: (args, ctx) => {
    const state = ctx.state();
    const refused = refusal(state);
    if (refused) return refused;
    const { path, side, expected, text } = args;
    if (typeof path !== 'string' || (side !== 'en' && side !== 'zh') || typeof expected !== 'string' || typeof text !== 'string') {
      return failure('Give path, side (en or zh), expected and text.', '請提供 path、side（en 或 zh）、expected 及 text。');
    }
    const slot = collectTexts(state.worksheet).find((s) => s.path === path && !s.unprinted);
    if (!slot) return failure('There is no such text in the open paper. Call get_question again.', '開啟中的試卷沒有這段文字。請再次使用 get_question。');
    const current = slot.text[side];
    if (fromRuns(current) !== expected) {
      return failure('That text has changed since you read it; nothing was written. Call get_question again.', '這段文字在你讀取後已被修改，未有寫入。請再次使用 get_question。');
    }
    const style = carriedStyle(current);
    if (style === 'mixed') {
      return failure(
        'This text has formatting edit_text cannot keep (italics on some words, a subscript, a fraction or mixed sizes). Ask the teacher to change it by hand.',
        '這段文字含有 edit_text 無法保留的格式（部分斜體、下標、分數或不同字號）。請老師手動修改。',
      );
    }
    const next = toRuns(text).map((run) => ({ ...style, ...run }));
    if (fromRuns(next) === expected) return data({ changed: false, note: 'The new text is the same as the old.' });
    const other = side === 'en' ? 'zh' : 'en';
    const report = state.applyTranslations(
      [{ path, side, sourceSnapshot: slot.text[other], targetSnapshot: current, next }],
      { worksheetId: state.worksheet.id },
    );
    if (report.refused === 'otherDocument') return OTHER_PAPER;
    if (report.refused || report.applied !== 1) {
      return failure('That text changed while writing; nothing was written. Call get_question again.', '寫入時這段文字已改變，未有寫入。請再次使用 get_question。');
    }
    const committed = ctx.state().worksheet;
    const number = slot.questionId ? numberOf(committed, slot.questionId) : undefined;
    changed(ctx, { kind: 'edited', number, place: slot.label }, committed);
    return data({ changed: true, path, side, ...(number ? { number } : {}), note: UNDO_NOTE });
  },
};
