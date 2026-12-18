import type { TurnPart } from '@/questionStudio/understand';
import type { RewriteChange } from '@/rewrite/types';
import type { ChatScope, ModifyProposal, OutsideChange } from './types';

/**
 * What a Modify may touch when the teacher picked the parts (k-0964 B, the target chips): a change
 * outside them is left as it was, on this computer, whatever the model sent back. The model is not
 * told (no prompt change): its reply is cut to the parts picked, and the card names what was left.
 *
 * - Stem: the stem and the question's own paragraphs. Statements: the numbered statements.
 * - Options: the options picked by letter (all of them when none is named); the key letter and the
 *   explanation may follow, since a changed option can move the answer or its reasons.
 * - Key: the key letter and the answer slots. Explanation: the explanation and rationale slots.
 * - Numbers, language, a diagram or a table run through every field: no cut.
 */

const SPANS: readonly TurnPart[] = ['numbers', 'language', 'diagram', 'table'];
const LETTERS = 'ABCDEFGH';

/** Whether this scope cuts anything at all. */
export const cuts = (scope: ChatScope | undefined): scope is ChatScope => scope !== undefined && scope.parts.length > 0 && !scope.parts.some((p) => SPANS.includes(p));

const explanationSlot = (c: RewriteChange) => c.slotKind === 'explanation' || c.slotKind === 'rationale';

function inScope(c: RewriteChange, scope: ChatScope): boolean {
  const has = (p: TurnPart) => scope.parts.includes(p);
  switch (c.kind) {
    case 'stem':
    case 'part':
      return has('stem');
    case 'statement':
      return has('statements');
    case 'option': {
      if (!has('options')) return false;
      const picked = scope.options ?? [];
      return picked.length === 0 || picked.some((i) => LETTERS[i] === c.key);
    }
    case 'key':
      if (explanationSlot(c)) return has('explanation') || has('options') || has('answer');
      return has('answer') || has('options');
    default:
      // A table cell or a figure's words: only when the teacher asked for those.
      return false;
  }
}

/** The proposal cut to `scope`; `outside` names what was left as it was. Null when nothing is left to propose. */
export function scoped(proposal: ModifyProposal, scope: ChatScope | undefined): ModifyProposal | null {
  if (!cuts(scope)) return proposal;
  const keep = proposal.changes.filter((c) => inScope(c, scope));
  const left = proposal.changes.filter((c) => !inScope(c, scope));
  const answerOk = scope.parts.includes('answer') || scope.parts.includes('options');
  const answer = answerOk ? proposal.answer : undefined;
  const outside: OutsideChange[] = left.map((c) => ({ kind: c.kind, label: c.label, ...(c.slotKind ? { slotKind: c.slotKind } : {}) }));
  if (proposal.answer && !answerOk) outside.push({ kind: 'key', label: '', slotKind: 'answer' });
  // Tables and figures reshaped: outside any part a chip names.
  const { tables: _tables, diagrams: _diagrams, ...rest } = proposal;
  void _tables;
  void _diagrams;
  if (proposal.tables?.length) outside.push({ kind: 'cell', label: '' });
  if (proposal.diagrams?.length) outside.push({ kind: 'diagram', label: '' });
  if (outside.length === 0) return proposal;
  const { answer: _answer, ...base } = rest;
  void _answer;
  if (keep.length === 0 && !answer && proposal.marks.length === 0) return null;
  // A warning about a field left as it was says nothing about this proposal.
  const labels = new Set(keep.map((c) => c.label));
  const warnings = base.warnings.filter((w) => !('label' in w) || labels.has(w.label));
  return { ...base, changes: keep, ...(answer ? { answer } : {}), warnings, outside };
}
