import { beforeEach, describe, expect, it } from 'vitest';
import { parsePicks } from '@/coverage/prompt';
import { COVERAGE_MARKER, systemCoverage } from '@/coverage/promptText';
import { paperFingerprint } from '@/coverage/questions';
import { coverageFromSaved, toSavedResults } from '@/coverage/result';
import { validatePicks } from '@/coverage/run';
import { coverageQuestions } from '@/coverage/questions';
import { savedCoverageReports } from '@/model/coverageReports';
import type { SavedCoverageReport, Worksheet } from '@/model/types';
import { keepCoverageReport } from '@/store/coverageReports';
import { useWorksheetStore } from '@/store/worksheetStore';
import { SYLLABUS } from '@/syllabus';
import { openInStore, samplePaper } from '../testKit';
import type { McpChange, ToolContext, ToolResult } from '../types';
import { coverageInputs, saveCoverage } from './coverage';

// The text every client reads (the same object as `structuredContent`).
const json = (r: ToolResult) => JSON.parse(r.content[0]!.text);
const C = SYLLABUS.topics.find((t) => t.code === 'C')!;
const KP = C.keyPoints[0]!;
const POINT = KP.points.at(-1)!;

function withKeeper(ws: Worksheet) {
  const kept: SavedCoverageReport[] = [];
  const changes: McpChange[] = [];
  const ctx: ToolContext = {
    ...openInStore(ws),
    coverage: { keep: async (record) => (kept.push(record), true) },
    onChange: (change) => changes.push(change),
  };
  return { ctx, kept, changes };
}

describe('coverage_inputs', () => {
  it('gives the paid check\'s own questions, units and instructions, and the paper\'s fingerprint', async () => {
    const ws = samplePaper();
    const ctx = openInStore(ws);
    const out = json(await coverageInputs.run({}, ctx));
    expect(out.fingerprint).toBe(paperFingerprint(ws));
    expect(out.instructions).toBe(systemCoverage(out.whyLanguage));
    expect(out.instructions).toContain(COVERAGE_MARKER);
    expect(out.instructions).toContain(KP.code);
    expect(out.questions.map((q: { key: string }) => q.key)).toEqual(['q1', 'q2']);
    expect(out.questions[0].units).toEqual([{ key: 'q1', label: 'whole question', marks: expect.any(Number) }]);
    expect(out.questions[0].entries[0].text).toContain('public good');
    expect(out.topicScope).toBe('all topics');
  });
});

describe('save_coverage', () => {
  beforeEach(() => useWorksheetStore.getState().replaceWorksheet(samplePaper()));

  it('validates picks exactly as the paid path does, keeps the record, and reports the headline', async () => {
    const ws = samplePaper();
    const { ctx, kept, changes } = withKeeper(ws);
    const items = [
      { key: 'q1', code: POINT.code, weight: 'main', band: 'know', conf: 'high', why: 'Public goods.', outside: '' },
      { key: 'q1', code: 'Z.nope', weight: 'also', band: 'know', conf: 'low', why: '', outside: '' },
      { key: 'q9', code: KP.code, weight: 'main', band: 'apply', conf: 'high', why: '', outside: '' },
    ];
    const before = useWorksheetStore.getState().worksheet;
    const out = json(await saveCoverage.run({ fingerprint: paperFingerprint(ws), items }, ctx));
    expect(out.saved).toBe(true);
    expect(out.itemsDropped).toBe(2);
    expect(out.notAnalysed).toEqual(['2']);
    expect(out.keyPoints.tested).toBe(1);
    expect(kept).toHaveLength(1);
    const record = kept[0]!;
    expect(record.scope).toBe('paper');
    expect(record.runs[0]!.worksheetId).toBe(ws.id);
    expect(record.runs[0]!.fingerprint).toBe(paperFingerprint(ws));
    // Same picks as the paid check's own validation of the same reply.
    const questions = coverageQuestions({ worksheet: ws, scope: { kind: 'paper' } });
    const raw = parsePicks(JSON.stringify({ items }))!;
    const paid = toSavedResults(questions.map((q, i) => ({ questionId: q.question.questionId, number: q.number, ok: i === 0, units: validatePicks(raw, q) })));
    expect(record.runs[0]!.results).toEqual(paid);
    expect(coverageFromSaved(record).report.breadth.keyPoints.hit).toBe(1);
    expect(changes).toEqual([{ kind: 'coverage', record, hit: 1, of: out.keyPoints.of }]);
    // The questions are never touched.
    expect(useWorksheetStore.getState().worksheet).toBe(before);
  });

  it('refuses a changed paper, a read-only paper, no codes at all, and no keeper', async () => {
    const ws = samplePaper();
    const good = [{ key: 'q1', code: KP.code }];
    const { ctx, kept } = withKeeper(ws);
    expect((await saveCoverage.run({ fingerprint: 'old', items: good }, ctx)).isError).toBe(true);
    expect((await saveCoverage.run({ fingerprint: paperFingerprint(ws), items: [{ key: 'q1', code: 'nope' }] }, ctx)).isError).toBe(true);
    expect((await saveCoverage.run({ fingerprint: paperFingerprint(ws), items: [] }, ctx)).isError).toBe(true);
    expect((await saveCoverage.run({ fingerprint: paperFingerprint(ws), items: good }, { ...ctx, coverage: undefined })).isError).toBe(true);
    useWorksheetStore.setState({ readOnly: true });
    const ro = await saveCoverage.run({ fingerprint: paperFingerprint(ws), items: good }, ctx);
    useWorksheetStore.setState({ readOnly: false });
    expect(ro.isError).toBe(true);
    expect(kept).toHaveLength(0);
  });

  it('with the real keeper the open paper holds the check, outside undo', async () => {
    const ws = samplePaper();
    const ctx: ToolContext = {
      ...openInStore(ws),
      coverage: { keep: (record) => keepCoverageReport(record, { load: async () => ws, save: async () => undefined }) },
    };
    const out = json(await saveCoverage.run({ fingerprint: paperFingerprint(ws), items: [{ key: 'q1', code: KP.code, weight: 'main' }] }, ctx));
    expect(out.storedOnDisk).toBe(true);
    const reports = savedCoverageReports(useWorksheetStore.getState().worksheet);
    expect(reports).toHaveLength(1);
    expect(coverageFromSaved(reports[0]!).report.breadth.keyPoints.hit).toBe(1);
  });
});
