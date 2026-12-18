import type { JsonSchema } from '@/ai/types';
import type { Glossary } from '@/glossary/types';
import { groupMax, groupPoints, pointValue, routeGroups, routeMax, schemeMax, schemeRoutes } from '@/model/markScheme';
import { newId } from '@/model/factories';
import type { MarkGroup, MarkPoint, MarkRoute, MarkScheme } from '@/model/markSchemeTypes';
import { isBiTextEmpty, plain } from '@/model/text';
import type { Side } from '@/model/textSlots';
import type { BiText } from '@/model/types';
import { finishText, missingSides, onSides } from './validate';

/**
 * A marking scheme as the answer chat sends and reads it (k-0971 follow-up, u-ud5k): the
 * editor's own layout (`model/markSchemeTypes.ts`), flat enough for every provider's schema
 * subset. Routes ("OR"), groups (heading, `n@`, "any N", first N only, `max: N`), points
 * (marks, "/" alternatives). What it awards is the editor's own count (`model/markScheme.ts`),
 * checked before the teacher sees it: every route the same, the total the part's marks, a
 * group's rules that can be met.
 */

export interface PointJson {
  en: string;
  zh: string;
  marks: number;
  alternatives: Array<{ en: string; zh: string }>;
}

export interface GroupJson {
  heading: { en: string; zh: string };
  each: number;
  take: number;
  firstOnly: boolean;
  max: number;
  points: PointJson[];
}

export interface SchemeJson {
  routes: Array<{ groups: GroupJson[] }>;
}

const BI: JsonSchema = {
  type: 'object',
  properties: { en: { type: 'string' }, zh: { type: 'string' } },
  required: ['en', 'zh'],
  additionalProperties: false,
};

const POINT: JsonSchema = {
  type: 'object',
  properties: { en: { type: 'string' }, zh: { type: 'string' }, marks: { type: 'integer' }, alternatives: { type: 'array', items: BI } },
  required: ['en', 'zh', 'marks', 'alternatives'],
  additionalProperties: false,
};

const GROUP: JsonSchema = {
  type: 'object',
  properties: {
    heading: BI,
    each: { type: 'integer' },
    take: { type: 'integer' },
    firstOnly: { type: 'boolean' },
    max: { type: 'integer' },
    points: { type: 'array', items: POINT },
  },
  required: ['heading', 'each', 'take', 'firstOnly', 'max', 'points'],
  additionalProperties: false,
};

export const SCHEME_JSON_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    routes: {
      type: 'array',
      items: { type: 'object', properties: { groups: { type: 'array', items: GROUP } }, required: ['groups'], additionalProperties: false },
    },
  },
  required: ['routes'],
  additionalProperties: false,
};

const side = (text: BiText | undefined, s: Side) => (text ? plain(text[s]).trim() : '');
const sidesOf = (text: BiText | undefined) => ({ en: side(text, 'en'), zh: side(text, 'zh') });
const positive = (n: number | undefined) => (typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : 0);

/** A stored scheme as the model reads it ("current", "previous"); levels and EC are never sent (such a part is not changed). */
export function schemeJsonOf(scheme: MarkScheme | undefined): SchemeJson {
  return {
    routes: schemeRoutes(scheme).map((route) => ({
      groups: routeGroups(route).map((group) => ({
        heading: sidesOf(group.heading),
        each: positive(group.each),
        take: positive(group.take),
        firstOnly: group.firstOnly === true,
        max: positive(group.max),
        points: groupPoints(group).map((point) => ({
          ...sidesOf(point.text),
          marks: positive(point.marks),
          alternatives: (point.alternatives ?? []).map(sidesOf),
        })),
      })),
    })),
  };
}

const str = (x: unknown) => (typeof x === 'string' ? x : '');
const obj = (x: unknown) => (typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : {});
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
/** A rule: 0 (none) for anything not a whole number above 0. */
const rule = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) && x > 0 ? x : 0);
/** Keeps a mark that is not a whole number visible to the checks (as NaN). */
const int = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) ? x : Number.NaN);
const biOf = (x: unknown) => ({ en: str(obj(x).en), zh: str(obj(x).zh) });

/** The reply's scheme, read leniently: a missing field reads as empty or 0. */
export function readSchemeJson(raw: unknown): SchemeJson {
  return {
    routes: list(obj(raw).routes).map((r) => ({
      groups: list(obj(r).groups).map((g) => {
        const group = obj(g);
        return {
          heading: biOf(group.heading),
          each: rule(group.each),
          take: rule(group.take),
          firstOnly: group.firstOnly === true,
          max: rule(group.max),
          points: list(group.points).map((p) => {
            const point = obj(p);
            return { en: str(point.en), zh: str(point.zh), marks: int(point.marks), alternatives: list(point.alternatives).map(biOf) };
          }),
        };
      }),
    })),
  };
}

const ORDINAL = (n: number) => `group ${n}`;

/**
 * What is wrong with a scheme for a part of `marks`, in words the model is asked to fix (and
 * the teacher reads when it still isn't right). Empty = the scheme can be offered.
 */
export function schemeErrors(scheme: MarkScheme, marks: number, where: string): string[] {
  const errors: string[] = [];
  const routes = schemeRoutes(scheme);
  if (routes.length === 0) return [`${where}: the marking scheme has no points`];
  routes.forEach((route, r) => {
    const at = routes.length > 1 ? `${where} route ${r + 1}` : where;
    routeGroups(route).forEach((group, g) => {
      const name = `${at} ${ORDINAL(g + 1)}`;
      const points = groupPoints(group);
      if (points.length === 0) errors.push(`${name} has no points`);
      if (points.some((p) => pointValue(group, p) === 0)) errors.push(`${name}: every point needs whole marks of 1 or more`);
      if (group.take !== undefined && group.take > points.length) errors.push(`${name}: "any ${group.take}" but only ${points.length} point${points.length === 1 ? '' : 's'}`);
      if (group.max !== undefined) {
        const uncapped = groupMax({ ...group, max: undefined });
        if (group.max > uncapped) errors.push(`${name}: max ${group.max} is more than its points can earn (${uncapped})`);
      }
    });
  });
  const totals = routes.map(routeMax);
  if (new Set(totals).size > 1) errors.push(`${where}: the OR routes award different totals (${totals.join(', ')}); each must award ${marks}`);
  const total = schemeMax(scheme);
  if (total !== marks) errors.push(`${where}: the marking scheme awards ${total} marks, the part carries ${marks}`);
  return errors;
}

/**
 * The reply's scheme as the editor holds one, its words finished as every AI text is (HK forms,
 * punctuation, the glossary; notes for an off-glossary term), and what is wrong with it.
 */
export function schemeFromJson(json: SchemeJson, marks: number, where: string, sides: readonly Side[], glossary: Glossary | null, notes: string[]): { scheme?: MarkScheme; errors: string[] } {
  const errors: string[] = [];
  const text = (en: string, zh: string): BiText => onSides(finishText(en, zh, glossary, notes), sides);
  const routes: MarkRoute[] = [];
  for (const route of json.routes) {
    const groups: MarkGroup[] = [];
    for (const group of route.groups) {
      const points: MarkPoint[] = [];
      for (const point of group.points) {
        const words = text(point.en, point.zh);
        if (missingSides(words, sides).length === sides.length) continue;
        if (missingSides(words, sides).length > 0) errors.push(`${where}: a marking point has no ${missingSides(words, sides).map((s) => (s === 'en' ? 'English' : '中文')).join(' or ')}`);
        const alternatives = point.alternatives.map((a) => text(a.en, a.zh)).filter((a) => !isBiTextEmpty(a));
        points.push({
          id: newId(),
          text: words,
          ...(Number.isInteger(point.marks) && point.marks > 0 ? { marks: point.marks } : group.each > 0 ? {} : { marks: 0 }),
          ...(alternatives.length ? { alternatives } : {}),
        });
      }
      if (points.length === 0) continue;
      const heading = text(group.heading.en, group.heading.zh);
      groups.push({
        id: newId(),
        ...(isBiTextEmpty(heading) ? {} : { heading }),
        points,
        ...(group.each > 0 ? { each: group.each } : {}),
        ...(group.take > 0 ? { take: group.take } : {}),
        // "[Mark the FIRST N only]" says nothing without "any N".
        ...(group.take > 0 && group.firstOnly ? { firstOnly: true } : {}),
        ...(group.max > 0 ? { max: group.max } : {}),
      });
    }
    if (groups.length) routes.push({ id: newId(), groups });
  }
  if (routes.length === 0) return { errors: [`${where}: the marking scheme came back with no points`] };
  const scheme: MarkScheme = { routes };
  return { scheme, errors: [...errors, ...schemeErrors(scheme, marks, where)] };
}

/**
 * Marking notation in a model answer ("Any ONE", "max. 2", "2@", "(2 marks)"): it should read as
 * one strong candidate's prose. "Any ONE" as HKEAA prints it (upper case), so prose like "any one
 * partner" is not caught.
 */
const NOTATION = [/\b[Aa]ny\s+(ONE|TWO|THREE|FOUR|\d)\b/, /\bmax(imum)?\.?\s*:?\s*\d/i, /\b\d+\s*@/, /\(\s*\d+\s*marks?\s*\)/i, /最高\s*[:：]?\s*\d/, /任何[一二三四五兩\d]項/];

export function answerReadsLikeScheme(answer: BiText): boolean {
  const text = `${plain(answer.en)}\n${plain(answer.zh)}`;
  return NOTATION.some((re) => re.test(text));
}
