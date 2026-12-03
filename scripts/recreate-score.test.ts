/**
 * Hand-run, local-only harness (k-0670c): saved ✦ Recreate replies scored against a hand rubric,
 * at no cost. Each reply is checked again with the code as it is now (so a check-only change is
 * re-scored for free), then the copy is held against the rubric.
 *
 *   RECREATE_SAMPLE=/root/mock-corpus/recreate/k0670c/sample.json \
 *   RECREATE_ROWS=/root/mock-corpus/recreate/k0670c/figures.json,/root/mock-corpus/recreate/k0670c/scans.json \
 *   RECREATE_RESULTS=<summary.json,…> npx vitest run scripts/recreate-score.test.ts
 *
 * The sample is `[{ id, kind, scan?, rubric: { drawable, curves, labels, points, areas, extras } }]`:
 * `curves` the lines a faithful copy draws (not the axes or guides; a chart's series), `labels`
 * every curve name, tick and axis symbol as printed (case kept, subscripts plain: S1), `points`
 * and `areas` their letters, `extras` a note. A copy is **right** when it prints every rubric
 * label, point and area letter and draws as many lines. Writes `<sample dir>/score.json`: per
 * picture the verdict, and the three numbers overall and by kind: silent-wrong rate (wrong, and
 * the dialog showed nothing to check), flagged-but-right rate (right, yet flagged), and credits
 * per accepted diagram. Without the variables the test skips. Real papers never enter the repo.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { labelKey, labelsOf, printedTexts } from '@/diagramRecreate/check';
import { checkReply } from '@/diagramRecreate/run';
import { screenPicture } from '@/diagramRecreate/screen';
import type { PictureLine } from '@/model/types';

const samplePath = process.env.RECREATE_SAMPLE ?? '';
const rowFiles = (process.env.RECREATE_ROWS ?? '').split(',').filter(Boolean);
const resultFiles = (process.env.RECREATE_RESULTS ?? '').split(',').filter(Boolean);

interface Rubric {
  drawable: boolean;
  curves: number;
  labels: string[];
  points: string[];
  areas: string[];
  extras?: string;
}
interface Sampled {
  id: string;
  kind: string;
  scan?: boolean;
  rubric: Rubric;
}
interface Row {
  id: string;
  words: string[];
  lines?: PictureLine[];
  scan?: boolean;
  box: { w: number; h: number };
  question: string;
  placement: 'question' | 'answer';
  widthPx: number;
}
type Verdict = 'right' | 'rightFlagged' | 'wrongFlagged' | 'wrongSilent' | 'notRun';

describe.skipIf(!samplePath || !existsSync(samplePath) || !rowFiles.length)('recreate sample scored against its rubric (local only)', () => {
  it('scores every saved reply of the sample', () => {
    const sample = JSON.parse(readFileSync(samplePath, 'utf8')) as Sampled[];
    const rows = new Map(rowFiles.flatMap((f) => (JSON.parse(readFileSync(f, 'utf8')) as Row[]).map((r) => [r.id, r] as const)));
    const saved = new Map<string, { replies?: string[]; charged?: number }>();
    for (const f of resultFiles) for (const r of JSON.parse(readFileSync(f, 'utf8')).results) if (r.replies?.length || !saved.has(r.id)) saved.set(r.id, r);
    const out: Array<{ id: string; kind: string; verdict: Verdict; status?: string; charged: number; missing?: string[]; curves?: [number, number] }> = [];
    for (const s of sample) {
      const row = rows.get(s.id);
      if (!row) continue;
      const block = {
        kind: 'image',
        id: s.id,
        src: '',
        widthPx: row.widthPx,
        heightPx: 1,
        pictureWords: row.words,
        ...(row.lines ? { pictureLines: row.lines, pictureSizePt: { w: row.box.w, h: row.box.h } } : {}),
      } as never;
      const screened = screenPicture(block);
      if (screened) {
        out.push({ id: s.id, kind: s.kind, verdict: s.rubric.drawable ? 'wrongFlagged' : 'right', status: `screened:${screened}`, charged: 0 });
        continue;
      }
      const result = saved.get(s.id);
      if (!result?.replies?.length) {
        out.push({ id: s.id, kind: s.kind, verdict: 'notRun', charged: 0 });
        continue;
      }
      const input = { image: { dataUrl: '' }, pictureWords: row.words, ...(row.lines ? { pictureLines: row.lines } : {}), question: row.question, sides: ['en' as const], placement: row.placement, widthPx: row.widthPx };
      const checked = result.replies.map((t) => checkReply(t, input));
      const errs = (c: (typeof checked)[number]) => c?.issues.filter((i) => i.level === 'error').length ?? 99;
      const kept = checked.filter((c) => c?.block).sort((a, b) => errs(a) - errs(b))[0] ?? checked.find((c) => c && !c.reply.spec);
      const charged = result.charged ?? 0;
      if (!kept?.block) {
        out.push({ id: s.id, kind: s.kind, verdict: s.rubric.drawable ? 'wrongFlagged' : 'right', status: 'notDrawn', charged });
        continue;
      }
      const status = errs(kept) ? 'failed' : kept.issues.length ? 'look' : 'ok';
      const diagram = kept.block.diagram;
      const printed = printedTexts(diagram, 'en', row.widthPx);
      const have = new Set([...labelsOf(printed), ...printed.map(labelKey)]);
      const want = [...s.rubric.labels, ...s.rubric.points, ...s.rubric.areas].map(labelKey);
      const missing = want.filter((k) => !have.has(k));
      // A Lorenz copy's curves include its boxes' sides and grids: count the economies' curves and the line of equality (k-0670e).
      const spec = kept.reply.spec;
      const drawnLines =
        spec?.kind === 'lorenz' && spec.lorenz
          ? spec.lorenz.panels.reduce((n, p) => n + p.curves.length + (spec.lorenz?.equality ? 1 : 0), 0)
          : diagram.chart
            ? diagram.chart.series.length
            : diagram.curves.filter((c) => c.stroke !== 'dashed').length;
      const right = s.rubric.drawable && !missing.length && drawnLines === s.rubric.curves;
      const verdict: Verdict = right ? (status === 'ok' ? 'right' : 'rightFlagged') : status === 'ok' ? 'wrongSilent' : 'wrongFlagged';
      out.push({ id: s.id, kind: s.kind, verdict, status, charged, missing, curves: [drawnLines, s.rubric.curves] });
    }
    const numbers = (list: typeof out) => {
      const run = list.filter((r) => r.verdict !== 'notRun');
      const right = run.filter((r) => r.verdict === 'right' || r.verdict === 'rightFlagged');
      const credits = run.reduce((n, r) => n + r.charged, 0);
      return {
        pictures: list.length,
        scored: run.length,
        silentWrong: run.length ? run.filter((r) => r.verdict === 'wrongSilent').length / run.length : null,
        flaggedButRight: right.length ? run.filter((r) => r.verdict === 'rightFlagged').length / right.length : null,
        creditsPerAccepted: right.length ? Math.round((credits / right.length) * 100) / 100 : null,
      };
    };
    const kinds = [...new Set(out.map((r) => r.kind))];
    const score = { overall: numbers(out), byKind: Object.fromEntries(kinds.map((k) => [k, numbers(out.filter((r) => r.kind === k))])), pictures: out };
    writeFileSync(path.join(path.dirname(samplePath), 'score.json'), JSON.stringify(score, null, 1));
    expect(out.length).toBeGreaterThan(0);
  });
});
