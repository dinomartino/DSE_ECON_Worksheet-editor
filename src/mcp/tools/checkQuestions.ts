import { checkDseStyle, DSE_STYLE_MESSAGES, styleFindingText, styleItemOf, type StyleSide } from '@/dseStyle';
import { loadGlossary } from '@/glossary/load';
import { resolveMessages } from '@/i18n/catalogue';
import { computeNumbering } from '@/model/numbering';
import { collectTexts } from '@/model/textWalk';
import type { LanguageMode } from '@/model/types';
import { termResultFromSlots } from '@/translate/termCheck';
import { data, failure } from '../results';
import type { McpTool } from '../types';

const sidesOf = (language: LanguageMode): StyleSide[] => (language === 'bilingual' ? ['en', 'zh'] : [language]);

export const checkQuestions: McpTool = {
  name: 'check_questions',
  title: 'Check questions by rule',
  description:
    'Runs Econ Studio\'s own checks (no AI) on questions of the open paper: the HKDSE Paper 1 MC house style ' +
    '(question mark, NOT in capitals, combination options, option full stops, number order, Chinese punctuation, ' +
    'contractions, filler words, spelling, long sentences) and the EDB economics glossary (an English term whose ' +
    'Chinese is missing, not the EDB form, or the other way round). Give question numbers, or none for the whole paper. ' +
    'Each finding names the question, where, and what to change; nothing is changed.',
  inputSchema: {
    type: 'object',
    properties: {
      numbers: { type: 'array', items: { type: 'integer', minimum: 1 }, description: 'Question numbers as printed; omit for every question.' },
    },
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  needsPaper: true,
  run: async (args, ctx) => {
    const { worksheet, mode } = ctx.state();
    const wanted = Array.isArray(args.numbers) ? new Set(args.numbers.filter((n): n is number => Number.isInteger(n))) : null;
    const numbered = computeNumbering(worksheet).questions.filter((n) => !wanted || wanted.has(n.number));
    if (wanted && !numbered.length) return failure('None of those question numbers is in the open paper.', '開啟中的試卷沒有這些題號。');
    const sides = sidesOf(mode.language);
    const m = resolveMessages(DSE_STYLE_MESSAGES, 'en');
    const glossary = await loadGlossary();
    const slots = collectTexts(worksheet).filter((s) => !s.unprinted);
    const questions = numbered.map(({ question, number }) => {
      const style =
        question.type === 'mcq'
          ? checkDseStyle(styleItemOf(question), sides).map((finding) => ({ rule: finding.id, says: styleFindingText(finding, m) ?? finding.id }))
          : [];
      const mine = slots.filter((s) => s.questionId === question.id);
      const terms = termResultFromSlots(mine, glossary, { kind: 'questions', ids: [question.id] }).rows.flatMap((row) =>
        row.checks.map((check) => ({
          path: row.path,
          ...(row.slot.label ? { place: row.slot.label } : {}),
          term: check.en,
          expected: check.expected,
          ...(check.found ? { found: check.found.text } : {}),
          problem: check.state,
          severity: check.severity,
        })),
      );
      return { number, id: question.id, style, terms };
    });
    return data({
      language: mode.language,
      checked: questions.length,
      withFindings: questions.filter((q) => q.style.length || q.terms.length).length,
      questions: questions.filter((q) => q.style.length || q.terms.length),
    });
  },
};
