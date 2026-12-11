import { DSE_STYLE_PROFILE, DSE_STYLE_PROFILE_VERSION } from '@/dseStyle';
import type { McpTool } from '../types';

export const getStyleGuide: McpTool = {
  name: 'get_style_guide',
  title: 'HKDSE question style',
  description:
    'The house style of HKDSE Economics Paper 1 multiple-choice questions, measured on 725 past questions (2012-2026): ' +
    'question-line forms, stem length, combination items, options, numbers, English and Chinese wording. Read it before ' +
    'you write or reword a question; check_questions tests the rules that can be checked by rule.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  needsPaper: false,
  run: () => ({
    content: [{ type: 'text', text: DSE_STYLE_PROFILE }],
    structuredContent: { version: DSE_STYLE_PROFILE_VERSION },
  }),
};
