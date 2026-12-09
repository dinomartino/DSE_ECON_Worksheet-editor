import { toLowerLetter, toLowerRoman } from '@/model/numbering';
import type { MarkScheme } from '@/model/markSchemeTypes';
import type { Question, QuestionPart, QuestionSubPart, Worksheet } from '@/model/types';

/**
 * A long question's marks as the AI may change them (u-x2xl, u-qjry): each part's and
 * sub-part's stored marks, and each marking point's own mark. Shared by the question chat's
 * Modify and open to any LQ tool (k-0797): read with `marksOf`, sent by request-local ids
 * ("m1"…), written back with `applyMarks`, each change guarded by the mark it replaces.
 *
 * Only marks that are stored are offered: a part whose total comes from its sub-parts, a point
 * with no mark, or a point in an `n@` group (whose mark the group sets) is left alone. Totals
 * are derived, never stored, so they follow.
 */

export type MarkOwner = 'part' | 'subPart' | 'point';

export interface MarkSlot {
  /** Request-local: "m1", "m2"… Never an app id. */
  key: string;
  of: MarkOwner;
  /** "(a)", "(b)(ii)", "(a) marking point 2": where it sits, as the review shows it (English). */
  where: string;
  /** Part label "(a)" / "(b)(ii)"; with `point`, its number in the leaf's scheme. */
  label: string;
  point?: number;
  marks: number;
  /** App ids, to write it back. */
  partId: string;
  subPartId?: string;
  pointId?: string;
}

export interface MarkChange {
  key: string;
  of: MarkOwner;
  label: string;
  point?: number;
  from: number;
  to: number;
  partId: string;
  subPartId?: string;
  pointId?: string;
}

function pointsOf(scheme: MarkScheme | undefined): Array<{ id: string; marks: number }> {
  const out: Array<{ id: string; marks: number }> = [];
  for (const route of scheme?.routes ?? []) {
    for (const group of route.groups) {
      if (group.each !== undefined) continue;
      for (const point of group.points) if (typeof point.marks === 'number') out.push({ id: point.id, marks: point.marks });
    }
  }
  return out;
}

/** Every stored mark of a long question, in printed order; [] for an MC one. */
export function marksOf(question: Question): MarkSlot[] {
  if (question.type !== 'structured') return [];
  const out: MarkSlot[] = [];
  const push = (slot: Omit<MarkSlot, 'key'>) => out.push({ ...slot, key: `m${out.length + 1}` });
  const leaf = (label: string, owner: QuestionPart | QuestionSubPart, ids: { partId: string; subPartId?: string }, of: 'part' | 'subPart') => {
    if (typeof owner.marks === 'number') push({ of, where: label, label, marks: owner.marks, ...ids });
    pointsOf(owner.scheme).forEach((p, i) => push({ of: 'point', where: `${label} marking point ${i + 1}`, label, point: i + 1, marks: p.marks, ...ids, pointId: p.id }));
  };
  question.parts.forEach((part, i) => {
    const label = `(${toLowerLetter(i)})`;
    leaf(label, part, { partId: part.id }, 'part');
    (part.subParts ?? []).forEach((sub, j) => leaf(`${label}(${toLowerRoman(j + 1)})`, sub, { partId: part.id, subPartId: sub.id }, 'subPart'));
  });
  return out;
}

/** The changes a reply asks for: known keys, whole numbers 0–99, different from now. */
export function markChanges(slots: readonly MarkSlot[], reply: ReadonlyArray<{ id: string; marks: number }>): MarkChange[] {
  const byKey = new Map(slots.map((s) => [s.key.toLowerCase(), s]));
  const seen = new Set<string>();
  const out: MarkChange[] = [];
  for (const r of reply) {
    const slot = byKey.get(r.id.trim().toLowerCase());
    if (!slot || seen.has(slot.key) || !Number.isInteger(r.marks) || r.marks < 0 || r.marks > 99 || r.marks === slot.marks) continue;
    seen.add(slot.key);
    out.push({
      key: slot.key,
      of: slot.of,
      label: slot.label,
      ...(slot.point !== undefined ? { point: slot.point } : {}),
      from: slot.marks,
      to: r.marks,
      partId: slot.partId,
      ...(slot.subPartId ? { subPartId: slot.subPartId } : {}),
      ...(slot.pointId ? { pointId: slot.pointId } : {}),
    });
  }
  return out;
}

function setPoint(scheme: MarkScheme | undefined, pointId: string, from: number, to: number, ok: { n: number }): MarkScheme | undefined {
  if (!scheme) return scheme;
  return {
    ...scheme,
    routes: scheme.routes.map((route) => ({
      ...route,
      groups: route.groups.map((group) => ({
        ...group,
        points: group.points.map((point) => {
          if (point.id !== pointId || point.marks !== from) return point;
          ok.n += 1;
          return { ...point, marks: to };
        }),
      })),
    })),
  };
}

/** The marks written, each only while it still reads its `from`; `applied` counts them. */
export function applyMarks(ws: Worksheet, questionId: string, changes: readonly MarkChange[]): { worksheet: Worksheet; applied: number } {
  if (!changes.length) return { worksheet: ws, applied: 0 };
  const ok = { n: 0 };
  const leaf = <T extends QuestionPart | QuestionSubPart>(owner: T, partId: string, subPartId: string | undefined): T => {
    let next = owner;
    for (const c of changes) {
      if (c.partId !== partId || c.subPartId !== subPartId) continue;
      if (c.of === 'point' && c.pointId) next = { ...next, scheme: setPoint(next.scheme, c.pointId, c.from, c.to, ok) };
      else if ((c.of === 'part' || c.of === 'subPart') && next.marks === c.from) {
        next = { ...next, marks: c.to };
        ok.n += 1;
      }
    }
    return next;
  };
  const questions = ws.questions.map((q) => {
    if (q.id !== questionId || q.type !== 'structured') return q;
    return {
      ...q,
      parts: q.parts.map((part) => {
        const own = leaf(part, part.id, undefined);
        return own.subParts ? { ...own, subParts: own.subParts.map((sub) => leaf(sub, part.id, sub.id)) } : own;
      }),
    };
  });
  return ok.n ? { worksheet: { ...ws, questions }, applied: ok.n } : { worksheet: ws, applied: 0 };
}
