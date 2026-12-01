import { diagramLabels } from '@/diagramGen/labels';
import { tickKey } from '@/diagramGen/compile';
import type { DrawAnswerInput } from './run';
import type { DrawResult } from './types';
import { answerPieces } from './words';
import type { Diagram } from '@/model/diagram';
import { setAnswer, questionLayer } from '@/model/diagramAnswers';
import { buildFromTemplate } from '@/model/diagramTemplates';
import type { Step } from './types';

/**
 * The eval set for ✦ Draw the answer (k-0654 plan §5.4): HKDSE-style "Indicate in the
 * figure" items, written for this set (not copied from a paper), one per v1 figure kind:
 * a demand shift, a per-unit tax, a price ceiling, a quota, a tariff, an AD shift, and a
 * words-only answer. Each has a good reply (steps as a model should send them), so the
 * whole pipeline runs offline in `npm test`; `evals/diagramAnswer.eval.ts` sends the same
 * cases to a real model and checks its reply with the same `expect`.
 */

export interface EvalCase {
  id: string;
  diagram: () => Diagram;
  question: string;
  answer: string;
  points: string[];
  /** A reply that draws the answer right. */
  good: { steps: Step[]; skipped: Array<{ from: string; why: string }> };
  /** What any right reply must draw: labels printed afterwards, and how many answer elements at least. */
  expect: { labels: string[]; minAdded: number; nothing?: true };
}

const from = (...ids: string[]) => ids;

/** The tariff figure before the tariff: free trade at Pw (the template's Pw + t taken off). */
function freeTrade(): Diagram {
  const d = buildFromTemplate('tariff');
  const raised = d.curves.filter((c) => c.derive?.kind === 'shift').map((c) => c.id);
  const bare = questionLayer(setAnswer(d, raised, true));
  return { ...bare, areas: [], spans: [] };
}

export const EVAL_CASES: EvalCase[] = [
  {
    id: 'demand-rise',
    diagram: () => buildFromTemplate('supply-demand'),
    question: 'The figure shows the market for coffee. (a) With the help of the figure, explain the effect of a rise in consumers\' income on the equilibrium price and quantity of coffee. Coffee is a normal good. (4 marks)',
    answer: 'Coffee is a normal good. As income rises, the demand for coffee increases and the demand curve shifts rightward from D to D1. At the new equilibrium E1, the equilibrium price rises from P0 to P1 and the equilibrium quantity rises from Q0 to Q1.',
    points: ['Indicate in the figure: D shifts rightward to D1', 'Indicate in the figure: the new equilibrium price P1 and quantity Q1'],
    good: {
      steps: [
        { op: 'shift', curve: 'D', dir: 'right', size: 'medium', label: 'D_1', from: from('a2', 'm1') },
        { op: 'meet', a: 'D_1', b: 'S', label: 'E_1', xTick: 'Q_1', yTick: 'P_1', from: from('a3', 'm2') },
      ],
      skipped: [{ from: 'a1', why: 'a reason in words' }],
    },
    expect: { labels: ['D1', 'E1', 'P1', 'Q1'], minAdded: 3 },
  },
  {
    id: 'unit-tax',
    diagram: () => buildFromTemplate('supply-demand'),
    question: 'The government imposes a per-unit tax on the sellers of cigarettes. Using the figure, show the tax revenue and the deadweight loss. (4 marks)',
    answer: 'A per-unit tax raises the cost of production, so supply decreases and the supply curve shifts upward from S to S+t. The new equilibrium price rises to P1 and the quantity falls to Q1. Tax revenue is shaded; the deadweight loss is the triangle between Q1 and Q0.',
    points: ['Indicate in the figure: S shifts upward to S+t', 'Indicate in the figure: tax revenue', 'Indicate in the figure: deadweight loss'],
    good: {
      steps: [
        { op: 'shift', curve: 'S', dir: 'up', size: 'medium', label: 'S+t', from: from('a1', 'm1') },
        { op: 'meet', a: 'S+t', b: 'D', label: '', xTick: 'Q_1', yTick: 'P_1', from: from('a2') },
        { op: 'shade', preset: 'taxRevenue', roles: {}, label: '', labelZh: '', from: from('a3', 'm2') },
        { op: 'shade', preset: 'deadweightLoss', roles: {}, label: '', labelZh: '', from: from('a3', 'm3') },
      ],
      skipped: [],
    },
    expect: { labels: ['S+T', 'P1', 'Q1'], minAdded: 5 },
  },
  {
    id: 'price-ceiling',
    diagram: () => buildFromTemplate('supply-demand'),
    question: 'The government sets an effective price ceiling on rice. With the aid of a diagram, explain why a shortage results. (4 marks)',
    answer: 'An effective price ceiling Pc is set below the equilibrium price. At Pc the quantity demanded is Qd and the quantity supplied is Qs. As Qd is greater than Qs, there is a shortage of QsQd.',
    points: ['Indicate in the figure: the price ceiling Pc below the equilibrium price', 'Indicate in the figure: the shortage QsQd'],
    good: {
      steps: [
        { op: 'line', kind: 'level', side: 'below', of: 'P_0', size: 'medium', label: 'P_c', from: from('a1', 'm1') },
        { op: 'meet', a: 'D', b: 'P_c', label: '', xTick: 'Q_d', yTick: '', from: from('a2') },
        { op: 'meet', a: 'S', b: 'P_c', label: '', xTick: 'Q_s', yTick: '', from: from('a2') },
        { op: 'bracket', a: 'Q_s', b: 'Q_d', label: 'shortage', labelZh: '短缺', from: from('a3', 'm2') },
      ],
      skipped: [],
    },
    expect: { labels: ['PC', 'QD', 'QS'], minAdded: 4 },
  },
  {
    id: 'quota',
    diagram: () => buildFromTemplate('supply-demand'),
    question: 'The government restricts the output of a good to a quota below the equilibrium quantity. Show the effect on the market price in the figure. (3 marks)',
    answer: 'The quota Qq is set below the equilibrium quantity Q0. Supply becomes vertical at Qq, so the market price rises from P0 to Pq.',
    points: ['Indicate in the figure: the quota Qq', 'Indicate in the figure: the new price Pq'],
    good: {
      steps: [
        { op: 'line', kind: 'vertical', side: 'left', of: 'Q_0', size: 'medium', label: 'Q_q', from: from('a1', 'm1') },
        { op: 'meet', a: 'Q_q', b: 'D', label: '', xTick: '', yTick: 'P_q', from: from('a2', 'm2') },
      ],
      skipped: [],
    },
    expect: { labels: ['QQ', 'PQ'], minAdded: 2 },
  },
  {
    id: 'tariff',
    diagram: freeTrade,
    question: 'Hong Kong is a small importing economy. The government imposes a per-unit tariff t on imported beef. Show the tariff revenue in the figure. (3 marks)',
    answer: 'The tariff raises the domestic price from Pw to Pw + t. Domestic output rises and consumption falls, so imports fall. Tariff revenue is t times the imports after the tariff.',
    points: ['Indicate in the figure: the domestic price Pw + t', 'Indicate in the figure: tariff revenue'],
    good: {
      steps: [
        { op: 'shift', curve: 'Pw', dir: 'up', size: 'small', label: 'Pw + t', from: from('a1', 'm1') },
        { op: 'meet', a: 'S', b: 'Pw + t', label: '', xTick: 'Q_3', yTick: '', from: from('a2') },
        { op: 'meet', a: 'D', b: 'Pw + t', label: '', xTick: 'Q_4', yTick: '', from: from('a2') },
        { op: 'shade', preset: 'tariffRevenue', roles: { world: 'Pw', raised: 'Pw + t' }, label: '', labelZh: '', from: from('a3', 'm2') },
      ],
      skipped: [],
    },
    expect: { labels: ['PW+T'], minAdded: 2 },
  },
  {
    id: 'ad-rise',
    diagram: () => buildFromTemplate('ad-as'),
    question: 'Government spending increases. Using an AD-AS diagram, explain the effect on the price level and real output in the short run. (4 marks)',
    answer: 'An increase in government spending increases aggregate demand, so AD shifts to the right to AD1. In the short run, the price level rises from P0 to P1 and real output rises from Y0 to Y1.',
    points: ['Indicate in the figure: AD shifts to AD1', 'Indicate in the figure: P1 and Y1'],
    good: {
      steps: [
        { op: 'meet', a: 'AD', b: 'SRAS', label: '', xTick: 'Y_0', yTick: 'P_0', from: from('a2') },
        { op: 'shift', curve: 'AD', dir: 'right', size: 'medium', label: 'AD_1', from: from('a1', 'm1') },
        { op: 'meet', a: 'AD_1', b: 'SRAS', label: '', xTick: 'Y_1', yTick: 'P_1', from: from('a2', 'm2') },
      ],
      skipped: [],
    },
    expect: { labels: ['AD1', 'P1', 'Y1', 'P0', 'Y0'], minAdded: 4 },
  },
  {
    id: 'words-only',
    diagram: () => buildFromTemplate('supply-demand'),
    question: 'Explain why the government might want to raise the price of cigarettes. (2 marks)',
    answer: 'Smoking imposes external costs on others. A higher price reduces the quantity of cigarettes consumed.',
    points: ['External cost of smoking', 'Lower consumption'],
    good: { steps: [], skipped: [{ from: 'a1', why: 'words only' }, { from: 'a2', why: 'words only' }] },
    expect: { labels: [], minAdded: 0, nothing: true },
  },
];

// ── Running and judging a case (the offline test and the live eval share these) ──


const textOf = (en: string) => ({ en: [{ text: en }], zh: [] });

export function caseInput(c: EvalCase, mint: () => string): DrawAnswerInput {
  const scheme = { routes: [{ id: 'r', groups: [{ id: 'g', points: c.points.map((text, i) => ({ id: `p${i}`, text: textOf(text), marks: 1 })) }] }] };
  return { diagram: c.diagram(), question: c.question, pieces: answerPieces(textOf(c.answer), scheme, 'en'), sides: ['en'], language: 'en', widthPx: 360, mint };
}

/** What is wrong with a result for this case ([] = right). */
export function judgeCase(c: EvalCase, before: Diagram, result: DrawResult & { studentKept: boolean }): string[] {
  const problems: string[] = [];
  if (!result.studentKept) problems.push('changed the student copy');
  const added = result.outcomes.reduce((n, o) => n + o.added.length, 0);
  if (c.expect.nothing && added > 0) problems.push(`drew ${added} element(s) for a words-only answer`);
  if (added < c.expect.minAdded) problems.push(`drew ${added} element(s), expected at least ${c.expect.minAdded}`);
  const printed = diagramLabels(result.diagram);
  const missing = c.expect.labels.filter((l) => !printed.has(tickKey(l)));
  if (missing.length) problems.push(`missing labels ${missing.join(', ')}`);
  const failed = result.outcomes.filter((o) => o.status === 'failed');
  if (failed.length) problems.push(`failed steps: ${failed.map((o) => `${o.index + 1} ${o.step.op} (${o.notes.map((n) => n.code).join(', ')})`).join('; ')}`);
  if (before === result.diagram && !c.expect.nothing) problems.push('drew nothing');
  return problems;
}
