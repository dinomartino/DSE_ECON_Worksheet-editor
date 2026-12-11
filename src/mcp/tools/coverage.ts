import { reportLanguage, type ReportLanguage } from '@/coverage/language';
import { buildPayload, leadSide, parsePicks } from '@/coverage/prompt';
import { systemCoverage } from '@/coverage/promptText';
import { coverageQuestions, paperFingerprint } from '@/coverage/questions';
import { gaps, percent } from '@/coverage/report';
import { coverageRecord, paperResult, titleIn, type CheckedPaper } from '@/coverage/result';
import { validatePicks } from '@/coverage/run';
import type { CoverageQuestion, QuestionResult } from '@/coverage/types';
import { newId } from '@/model/factories';
import { pageSetupOf } from '@/model/page';
import { topicScopeOf } from '@/model/topicScope';
import type { Worksheet } from '@/model/types';
import { data, failure } from '../results';
import type { EditorState, McpTool } from '../types';
import { changed, refusal } from './write';

/**
 * The syllabus coverage check, done by the teacher's own AI (k-0759 phase 3). The paid
 * check sends each question to a provider and validates the reply (`coverage/run.ts`);
 * here `coverage_inputs` hands the AI the same questions, units and syllabus list, and
 * `save_coverage` takes its picks through the same `validatePicks`, builds the same record
 * and keeps it with the paper (`keepCoverageReport`). The questions are never touched.
 */

const paperQuestions = (worksheet: Worksheet): CoverageQuestion[] => coverageQuestions({ worksheet, scope: { kind: 'paper' } });

const languageOf = (state: EditorState, questions: CoverageQuestion[]): ReportLanguage =>
  reportLanguage([questions], state.mode.language, state.mode.language === 'en' ? 'en' : 'zh');

const NO_QUESTIONS = failure('The paper has no questions with words to check.', '這份試卷沒有可檢查的題目。');

export const coverageInputs: McpTool = {
  name: 'coverage_inputs',
  title: 'Get what a coverage check reads',
  description:
    'Everything needed to check which HKDSE syllabus points the open paper tests: its questions with their marked units ' +
    '(keys like "q3" or "q3.(b)(ii)"), the instructions with the syllabus code list and what the guide excludes, and a fingerprint. ' +
    'Tag every unit, then call save_coverage with your items and the fingerprint; the report is kept with the paper.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  needsPaper: true,
  run: (_args, ctx) => {
    const state = ctx.state();
    const questions = paperQuestions(state.worksheet);
    if (!questions.length) return NO_QUESTIONS;
    const language = languageOf(state, questions);
    return data({
      paper: titleIn(state.worksheet, language),
      fingerprint: paperFingerprint(state.worksheet),
      whyLanguage: language,
      topicScope: topicScopeOf(state.worksheet) ?? 'all topics',
      // The paid check's own words (one source, so the two never drift), its reply step swapped for save_coverage.
      instructions: systemCoverage(language),
      then: 'Instead of replying with the JSON object, call save_coverage with {fingerprint, items}.',
      questions: buildPayload(questions, leadSide(questions)).questions,
    });
  },
};

const ITEM_SCHEMA = {
  type: 'object',
  properties: {
    key: { type: 'string' },
    code: { type: 'string' },
    weight: { type: 'string', enum: ['main', 'also'] },
    band: { type: 'string', enum: ['know', 'apply', 'evaluate'] },
    conf: { type: 'string', enum: ['high', 'medium', 'low'] },
    why: { type: 'string' },
    outside: { type: 'string' },
  },
  required: ['key', 'code'],
};

const norm = (key: string) => key.toLowerCase().replace(/\s+/g, '');

export const saveCoverage: McpTool = {
  name: 'save_coverage',
  title: 'Save a coverage check',
  description:
    'Saves your syllabus tags for the open paper (items as coverage_inputs\' instructions describe) as its coverage report. Unknown codes ' +
    'or keys are dropped, at most three codes per unit, exactly one main. Refused when the paper changed since ' +
    'coverage_inputs (call it again). Returns the headline: key points tested, and the key points not tested.',
  inputSchema: {
    type: 'object',
    properties: { fingerprint: { type: 'string' }, items: { type: 'array', items: ITEM_SCHEMA, maxItems: 600 } },
    required: ['fingerprint', 'items'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  needsPaper: true,
  run: async (args, ctx) => {
    const state = ctx.state();
    const refused = refusal(state);
    if (refused) return refused;
    if (!ctx.coverage) return failure('Saving a coverage check is not available here.', '這裏無法儲存課程覆蓋檢查。');
    const { worksheet } = state;
    if (args.fingerprint !== paperFingerprint(worksheet)) {
      return failure('The paper changed since coverage_inputs. Call it again.', '試卷在 coverage_inputs 之後有改動。請再次使用。');
    }
    const questions = paperQuestions(worksheet);
    if (!questions.length) return NO_QUESTIONS;
    const raw = parsePicks(JSON.stringify({ items: Array.isArray(args.items) ? args.items : [] })) ?? [];
    const given = new Set(raw.map((item) => norm(item.key)));
    const results: QuestionResult[] = questions.map((q) => ({
      questionId: q.question.questionId,
      number: q.number,
      // A question none of whose units got an item was not analysed: the report says so.
      ok: q.units.some((unit) => given.has(norm(unit.key))),
      units: validatePicks(raw, q),
    }));
    const kept = results.reduce((n, r) => n + r.units.reduce((m, u) => m + u.picks.length, 0), 0);
    if (kept === 0) {
      return failure(
        'No item had a unit key and a syllabus code from coverage_inputs, so nothing was saved.',
        '沒有項目同時具備 coverage_inputs 的單元代號及課程代號，因此沒有儲存。',
      );
    }
    const language = languageOf(state, questions);
    const scope = topicScopeOf(worksheet);
    const base = {
      language,
      title: titleIn(worksheet, language),
      scope: 'paper' as const,
      at: new Date().toISOString(),
      pageSize: pageSetupOf(worksheet).paper,
      ...(scope ? { topics: scope } : {}),
    };
    const coverage = paperResult(base, results, questions.length);
    const paper: CheckedPaper = { worksheetId: worksheet.id, title: base.title, sent: questions.length, fingerprint: paperFingerprint(worksheet), results };
    const record = coverageRecord({ ...base, id: newId() }, [paper]);
    const stored = await ctx.coverage.keep(record);
    const { hit, of } = coverage.report.breadth.keyPoints;
    changed(ctx, { kind: 'coverage', record, hit, of }, ctx.state().worksheet);
    return data({
      saved: true,
      storedOnDisk: stored,
      keyPoints: { tested: hit, of, percent: percent(of ? hit / of : null) },
      notAnalysed: results.filter((r) => !r.ok).map((r) => r.number),
      unitsWithoutCodes: results.flatMap((r) => r.units.filter((u) => u.picks.length === 0).map((u) => u.key)),
      itemsDropped: raw.length - kept,
      notTested: gaps(coverage.report).map(({ topic, keyPoints }) => ({ topic: topic.code, keyPoints: keyPoints.map((kp) => kp.code) })),
      note: 'Kept with the paper: the teacher sees it under ✦ AI → Check syllabus coverage, and can undo it from the notice.',
    });
  },
};
