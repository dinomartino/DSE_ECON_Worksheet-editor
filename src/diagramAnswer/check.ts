import { diagramLabels, labelsIn } from '@/diagramGen/labels';
import { checkLayout } from '@/diagramGen/layoutCheck';
import type { Diagram } from '@/model/diagram';
import { curveCrossing } from '@/model/diagramAnchors';
import type { Side } from '@/model/textSlots';
import { applySteps, familyOf, Names } from './apply';
import type { AnswerPiece, DrawResult, NoteCode, ProposalNote, Step, StepNote, StepOutcome } from './types';
import { allowedDirs, claimsIn, piecesFor } from './words';

/**
 * The checks between the model's steps and the teacher (plan §3 "Validation"), all in code:
 *  1. names exist (`apply.ts`: a step naming nothing fails);
 *  2. every label the answer names is on the figure afterwards (look);
 *  3. a shift's direction agrees with its sentence ("demand increases" → right) — or it fails;
 *  4. the new equilibrium agrees with "price rises / quantity falls" in the answer (look);
 *  5. a shade's roles resolve (`apply.ts`: presetStatus rules, ambiguous = fail);
 *  6. nothing on one spot (`apply.ts`: same line, an element already there);
 *  7. the student's copy unchanged (`apply.ts`; a proposal that breaks it is refused whole);
 *  8. the labels still fit (look).
 */

export interface DrawInput {
  diagram: Diagram;
  steps: readonly Step[];
  pieces: readonly AnswerPiece[];
  sides: readonly Side[];
  mint: () => string;
  /** The width the figure prints at (px). */
  widthPx: number;
  /** Steps the teacher left ticked; all when absent. */
  enabled?: ReadonlySet<number>;
}

const look = (code: NoteCode, vars: StepNote['vars'] = {}): ProposalNote => ({ level: 'look', code, vars });

/** Shift steps whose direction the words contradict, with the note to show. */
export function directionFailures(diagram: Diagram, steps: readonly Step[], pieces: readonly AnswerPiece[]): Map<number, StepNote> {
  const out = new Map<number, StepNote>();
  const names = new Names(diagram);
  steps.forEach((step, index) => {
    if (step.op !== 'shift') return;
    const curve = names.curve(step.curve);
    if (!curve) return;
    const family = familyOf(curve);
    if (!family) return;
    const texts = piecesFor(pieces, step.from).map((p) => p.text);
    for (const text of texts) {
      const allowed = allowedDirs(text, family, step.curve);
      if (allowed && !allowed.has(step.dir)) {
        out.set(index, { code: 'direction', vars: { name: step.curve, dir: step.dir, sentence: text } });
        return;
      }
    }
  });
  return out;
}

/** Draws the ticked steps and checks the result. */
export function drawAndCheck(input: DrawInput): DrawResult & { studentKept: boolean } {
  const { diagram, steps, pieces, sides, mint, widthPx } = input;
  const failures = directionFailures(diagram, steps, pieces);
  const enabled = new Set<number>();
  steps.forEach((_, i) => {
    if ((!input.enabled || input.enabled.has(i)) && !failures.has(i)) enabled.add(i);
  });
  const applied = applySteps(diagram, steps, { mint }, enabled);
  const byIndex = new Map(applied.outcomes.map((o) => [o.index, o]));
  const outcomes: StepOutcome[] = [];
  steps.forEach((step, index) => {
    const failure = failures.get(index);
    if (failure && (!input.enabled || input.enabled.has(index))) outcomes.push({ index, step, status: 'failed', notes: [failure], added: [] });
    else {
      const o = byIndex.get(index);
      if (o) outcomes.push(o);
    }
  });

  const after = applied.diagram;
  const notes: ProposalNote[] = [];

  // 4. The new equilibrium against the words, when exactly one meet makes one.
  const fresh = outcomes.filter((o) => o.step.op === 'meet' && o.status === 'ok');
  const moves = fresh.flatMap((o) => {
    const point = after.points.find((p) => o.added.includes(p.id));
    const cross = point?.anchor && 'cross' in point.anchor ? point.anchor.cross : null;
    if (!point || !cross) return [];
    const curves = cross.map((id) => after.curves.find((c) => c.id === id));
    const copy = curves.find((c) => c?.derive?.kind === 'shift');
    const other = curves.find((c) => c && c !== copy);
    if (!copy || !other || copy.derive?.kind !== 'shift') return [];
    const source = after.curves.find((c) => c.id === (copy.derive as { of: string }).of);
    const old = source ? curveCrossing(source, other) : null;
    return old ? [{ outcome: o, dx: point.at.x - old.x, dy: point.at.y - old.y }] : [];
  });
  if (moves.length === 1) {
    const [{ outcome, dx, dy }] = moves;
    const claims = claimsIn(pieces.map((p) => p.text));
    const against = (said: 'up' | 'down' | null, moved: number) => said !== null && Math.abs(moved) > 0.02 && (said === 'up') !== moved > 0;
    if (against(claims.price, dy)) outcome.notes.push({ code: 'priceClaim', vars: { said: claims.price! } });
    if (against(claims.quantity, dx)) outcome.notes.push({ code: 'quantityClaim', vars: { said: claims.quantity! } });
    if (outcome.notes.length && outcome.status === 'ok') outcome.status = 'look';
  }

  // 2. Every label the answer names is printed.
  const printed = diagramLabels(after);
  const named = [...new Set(pieces.flatMap((p) => labelsIn(p.text)))];
  const missing = named.filter((key) => !printed.has(key));
  if (missing.length) notes.push(look('labelMissing', { names: missing.join(', ') }));

  // 8. The labels still fit (only what the drawing added).
  if (after !== diagram) {
    const had = new Set(checkLayout(diagram, widthPx, sides).map((i) => i.code));
    const codes: Record<string, NoteCode> = { 'layout.clipped': 'layoutClipped', 'layout.nameAway': 'layoutNameAway', 'layout.namesTouch': 'layoutNamesTouch' };
    for (const issue of checkLayout(after, widthPx, sides)) {
      const code = codes[issue.code];
      if (code && !had.has(issue.code)) notes.push(look(code));
    }
  }

  // 7. Never expected: refuse the whole proposal rather than change the student's copy.
  if (!applied.studentKept) notes.push({ level: 'failed', code: 'studentChanged', vars: {} });
  return { diagram: applied.studentKept ? after : diagram, outcomes, notes, studentKept: applied.studentKept };
}

/** Failed steps worth one repair turn (an `already` step is not a failure). */
export function repairable(outcomes: readonly StepOutcome[]): StepOutcome[] {
  return outcomes.filter((o) => o.status === 'failed');
}
