import { keyPointHours, lookupCode, SYLLABUS, type SyllabusTopic } from '@/syllabus';
import { BANDS, CONFIDENCES, type Band, type Confidence, type QuestionResult } from './types';

/**
 * The coverage report (the C13 grid, IDEAS § C), built from the per-question results once
 * the run is over. Pure: no AI, no storage. Denominators are named (design § 8.2): breadth
 * by count (key points, points) and by lesson hours (a topic's hours spread over its key
 * points by their point counts), over the Compulsory Part plus at most one Elective Part.
 */

export type ElectiveCode = 'EL1' | 'EL2';
/** 'auto': the elective part with more marks, when the paper has any. */
export type ElectiveChoice = 'auto' | ElectiveCode;

type ByBand = Record<Band, number>;
const noBands = (): ByBand => ({ know: 0, apply: 0, evaluate: 0 });

export interface PointRow {
  code: string;
  en: string;
  zh: string;
  marks: number;
}

export interface KeyPointRow {
  code: string;
  en: string;
  zh: string;
  /** Its share of the topic's lesson hours. */
  hours: number;
  marks: number;
  bands: ByBand;
  /** Any unit tests it (marks may still be 0 on a paper without marks). */
  hit: boolean;
  /** Points inside it that were tested, in guide order. */
  points: PointRow[];
  /** The units that test it, in print order. */
  where: Where[];
  /**
   * Inside the paper's topic scope (k-0689); present only on a report built with one. A key
   * point outside it is shown where tested but never counted, and is never a gap.
   */
  counted?: boolean;
}

/**
 * A place on the paper: "3", "12(b)(ii)" (`at`), and in a whole set's report the paper it is
 * on (`paper`, 1-based: Paper 1, Paper 2). How it reads is the reader's (`whereText`).
 */
export interface Where {
  paper?: number;
  at: string;
}

export interface TopicRow {
  code: string;
  en: string;
  zh: string;
  elective: boolean;
  /** False for an Elective Part that is shown but not counted. */
  counted: boolean;
  hours: number;
  /** Its lesson hours ÷ the scope's; null when not counted. */
  hoursShare: number | null;
  marks: number;
  /** Its marks ÷ every analysed mark on the paper; null when the paper has no marks. */
  marksShare: number | null;
  bands: ByBand;
  keyPoints: KeyPointRow[];
}

export interface Ratio {
  hit: number;
  of: number;
}

export interface UnitRow {
  where: Where;
  marks: number;
  ok: boolean;
  picks: Array<{ code: string; main: boolean; band: Band; conf: Confidence; why: string }>;
}

export interface CoverageReport {
  syllabus: string;
  /** Questions sent, and those whose result came back. */
  questions: number;
  analysed: number;
  marks: {
    /** Marks of every unit with a result (tagged or not). */
    total: number;
    /** On units the AI could not tag (no valid code) or whose request failed. */
    untagged: number;
  };
  /** Questions with no result: the run stopped or their request failed. */
  missing: number;
  elective: { found: ElectiveCode[]; counted: ElectiveCode | null };
  breadth: { keyPoints: Ratio; points: Ratio; hours: Ratio };
  bands: ByBand;
  confidence: Record<Confidence, number>;
  topics: TopicRow[];
  units: UnitRow[];
  /**
   * The paper's topic scope the counts were made within (k-0689): its key points, in guide
   * order. Absent = the usual rule (the Compulsory Part plus one Elective Part).
   */
  scope?: string[];
  /** With a scope: the places whose main pick is outside it, in print order. */
  outside?: Where[];
}

const where = (result: QuestionResult, label: string): Where => ({
  ...(result.paper !== undefined ? { paper: result.paper } : {}),
  at: `${result.number}${label.replace(/\s+/g, '')}`,
});

/**
 * `scope` (k-0689): the key points the paper is meant to cover. Given, it replaces the usual
 * rule exactly as the coverage skill's `--scope` does (`dsecov.py build_report`): only those
 * key points are counted, hours add up their own, a topic outside it that the paper still
 * tests is shown "not counted", and a place whose main pick falls outside is listed.
 */
export function buildReport(results: QuestionResult[], sent: number, choice: ElectiveChoice = 'auto', scope?: ReadonlySet<string>): CoverageReport {
  const keyPointMarks = new Map<string, { marks: number; bands: ByBand; hit: boolean; where: Where[] }>();
  const pointMarks = new Map<string, number>();
  const topicMarks = new Map<string, number>();
  const bands = noBands();
  const confidence: Record<Confidence, number> = { high: 0, medium: 0, low: 0 };
  let total = 0;
  let untagged = 0;
  const units: UnitRow[] = [];

  for (const result of results) {
    for (const unit of result.units) {
      total += unit.marks;
      const picks = result.ok ? unit.picks.filter((p) => lookupCode(p.code)) : [];
      units.push({
        where: where(result, unit.label),
        marks: unit.marks,
        ok: result.ok,
        picks: picks.map((p) => ({ code: p.code, main: p.w === 2, band: p.band, conf: p.conf, why: p.why })),
      });
      if (picks.length === 0) {
        untagged += unit.marks;
        continue;
      }
      const weight = picks.reduce((n, p) => n + p.w, 0);
      const seenKeyPoint = new Set<string>();
      for (const pick of picks) {
        const hit = lookupCode(pick.code)!;
        const share = (unit.marks * pick.w) / weight;
        const keyPoint = keyPointMarks.get(hit.keyPoint.code) ?? { marks: 0, bands: noBands(), hit: false, where: [] };
        keyPoint.marks += share;
        keyPoint.bands[pick.band] += share;
        keyPoint.hit = true;
        if (!seenKeyPoint.has(hit.keyPoint.code)) keyPoint.where.push(where(result, unit.label));
        seenKeyPoint.add(hit.keyPoint.code);
        keyPointMarks.set(hit.keyPoint.code, keyPoint);
        if (hit.point) pointMarks.set(hit.point.code, (pointMarks.get(hit.point.code) ?? 0) + share);
        topicMarks.set(hit.topic.code, (topicMarks.get(hit.topic.code) ?? 0) + share);
        bands[pick.band] += share;
        confidence[pick.conf] += share;
      }
    }
  }

  const electiveMarks = (code: ElectiveCode) =>
    SYLLABUS.topics.find((t) => t.code === code)!.keyPoints.some((keyPoint) => keyPointMarks.get(keyPoint.code)?.hit) ? (topicMarks.get(code) ?? 0) : -1;
  const found = (['EL1', 'EL2'] as const).filter((code) => electiveMarks(code) >= 0);
  const counted: ElectiveCode | null =
    found.length === 0 ? null
      : choice !== 'auto' && found.includes(choice) ? choice
        : found.length === 1 ? found[0]
          : electiveMarks('EL2') > electiveMarks('EL1') ? 'EL2' : 'EL1';

  if (scope) return scopedReport(results, sent, scope, { keyPointMarks, pointMarks, topicMarks, bands, confidence, total, untagged, units, found });

  const inScope = (topic: SyllabusTopic) => topic.part === 'compulsory' || topic.code === counted;
  const scopeHours = SYLLABUS.hours.compulsory + (counted ? SYLLABUS.hours.elective : 0);
  const breadth = { keyPoints: { hit: 0, of: 0 }, points: { hit: 0, of: 0 }, hours: { hit: 0, of: scopeHours } };

  const topics: TopicRow[] = [];
  for (const topic of SYLLABUS.topics) {
    const shown = inScope(topic) || found.includes(topic.code as ElectiveCode);
    if (!shown) continue;
    const counts = inScope(topic);
    const keyPoints = topic.keyPoints.map((keyPoint): KeyPointRow => {
      const got = keyPointMarks.get(keyPoint.code);
      const hours = keyPointHours(topic, keyPoint);
      const points = keyPoint.points.filter((p) => pointMarks.has(p.code)).map((p) => ({ code: p.code, en: p.en, zh: p.zh, marks: pointMarks.get(p.code)! }));
      if (counts) {
        breadth.keyPoints.of += 1;
        breadth.points.of += keyPoint.points.length;
        breadth.points.hit += points.length;
        if (got?.hit) {
          breadth.keyPoints.hit += 1;
          breadth.hours.hit += hours;
        }
      }
      return { code: keyPoint.code, en: keyPoint.en, zh: keyPoint.zh, hours, marks: got?.marks ?? 0, bands: got?.bands ?? noBands(), hit: !!got?.hit, points, where: got?.where ?? [] };
    });
    const marks = topicMarks.get(topic.code) ?? 0;
    const topicBands = noBands();
    for (const keyPoint of keyPoints) for (const band of BANDS) topicBands[band] += keyPoint.bands[band];
    topics.push({
      code: topic.code,
      en: topic.en,
      zh: topic.zh,
      elective: topic.part === 'elective',
      counted: counts,
      hours: topic.hours,
      hoursShare: counts ? topic.hours / scopeHours : null,
      marks,
      marksShare: total > 0 ? marks / total : null,
      bands: topicBands,
      keyPoints,
    });
  }
  for (const c of CONFIDENCES) confidence[c] = round(confidence[c]);

  return {
    syllabus: SYLLABUS.id,
    questions: sent,
    analysed: results.filter((r) => r.ok).length,
    marks: { total, untagged },
    missing: Math.max(0, sent - results.filter((r) => r.ok).length),
    elective: { found, counted },
    breadth,
    bands,
    confidence,
    topics,
    units,
  };
}

const round = (n: number) => Math.round(n * 1000) / 1000;

interface Tally {
  keyPointMarks: Map<string, { marks: number; bands: ByBand; hit: boolean; where: Where[] }>;
  pointMarks: Map<string, number>;
  topicMarks: Map<string, number>;
  bands: ByBand;
  confidence: Record<Confidence, number>;
  total: number;
  untagged: number;
  units: UnitRow[];
  found: ElectiveCode[];
}

/** The report within a topic scope: the skill's scoped rule, line for line (`buildReport`). */
function scopedReport(results: QuestionResult[], sent: number, scope: ReadonlySet<string>, t: Tally): CoverageReport {
  const { keyPointMarks, pointMarks, topicMarks, bands, confidence, total, untagged, units, found } = t;
  const scopeHours = SYLLABUS.topics.reduce(
    (sum, topic) => sum + topic.keyPoints.reduce((n, keyPoint) => n + (scope.has(keyPoint.code) ? keyPointHours(topic, keyPoint) : 0), 0),
    0,
  );
  const counted =
    (['EL1', 'EL2'] as const).find((code) => SYLLABUS.topics.find((topic) => topic.code === code)!.keyPoints.some((keyPoint) => scope.has(keyPoint.code))) ?? null;
  const breadth = { keyPoints: { hit: 0, of: 0 }, points: { hit: 0, of: 0 }, hours: { hit: 0, of: scopeHours } };
  const topics: TopicRow[] = [];
  for (const topic of SYLLABUS.topics) {
    const counts = topic.keyPoints.some((keyPoint) => scope.has(keyPoint.code));
    const hitAny = topic.keyPoints.some((keyPoint) => keyPointMarks.get(keyPoint.code)?.hit);
    if (!(counts || (topic.part === 'elective' && found.includes(topic.code as ElectiveCode)) || hitAny)) continue;
    let topicHours = 0;
    const keyPoints = topic.keyPoints.map((keyPoint): KeyPointRow => {
      const got = keyPointMarks.get(keyPoint.code);
      const hours = keyPointHours(topic, keyPoint);
      const points = keyPoint.points.filter((p) => pointMarks.has(p.code)).map((p) => ({ code: p.code, en: p.en, zh: p.zh, marks: pointMarks.get(p.code)! }));
      const inside = scope.has(keyPoint.code);
      if (inside) {
        topicHours += hours;
        breadth.keyPoints.of += 1;
        breadth.points.of += keyPoint.points.length;
        breadth.points.hit += points.length;
        if (got?.hit) {
          breadth.keyPoints.hit += 1;
          breadth.hours.hit += hours;
        }
      }
      return {
        code: keyPoint.code,
        en: keyPoint.en,
        zh: keyPoint.zh,
        hours,
        marks: got?.marks ?? 0,
        bands: got?.bands ?? noBands(),
        hit: !!got?.hit,
        points,
        where: got?.where ?? [],
        counted: inside,
      };
    });
    const marks = topicMarks.get(topic.code) ?? 0;
    const topicBands = noBands();
    for (const keyPoint of keyPoints) for (const band of BANDS) topicBands[band] += keyPoint.bands[band];
    topics.push({
      code: topic.code,
      en: topic.en,
      zh: topic.zh,
      elective: topic.part === 'elective',
      counted: counts,
      hours: topic.hours,
      hoursShare: counts && scopeHours ? topicHours / scopeHours : null,
      marks,
      marksShare: total > 0 ? marks / total : null,
      bands: topicBands,
      keyPoints,
    });
  }
  for (const c of CONFIDENCES) confidence[c] = round(confidence[c]);
  // A place is outside the scope when its main pick (else its first) falls outside it.
  const outside = units.flatMap((unit) => {
    const lead = unit.picks.find((p) => p.main) ?? unit.picks[0];
    const keyPoint = lead ? lookupCode(lead.code)?.keyPoint.code : undefined;
    return keyPoint && !scope.has(keyPoint) ? [unit.where] : [];
  });
  return {
    syllabus: SYLLABUS.id,
    questions: sent,
    analysed: results.filter((r) => r.ok).length,
    marks: { total, untagged },
    missing: Math.max(0, sent - results.filter((r) => r.ok).length),
    elective: { found, counted },
    breadth,
    bands,
    confidence,
    topics,
    units,
    scope: SYLLABUS.topics.flatMap((topic) => topic.keyPoints.filter((keyPoint) => scope.has(keyPoint.code)).map((keyPoint) => keyPoint.code)),
    outside,
  };
}

/** 0.634 → "63%"; null → "—". */
export function percent(share: number | null): string {
  return share === null || !Number.isFinite(share) ? '—' : `${Math.round(share * 100)}%`;
}

/** Marks to one decimal, never false precision: 2 → "2", 0.6667 → "0.7". */
export function marksText(marks: number): string {
  const r = Math.round(marks * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/**
 * A topic's key points tested, of those counted: every one on the usual rule, only those in
 * the topic scope on a report built with one (k-0689); all of them for a topic wholly outside it.
 */
export function topicTally(topic: Pick<TopicRow, 'keyPoints'>): Ratio {
  const inScope = topic.keyPoints.filter((keyPoint) => keyPoint.counted !== false);
  // A topic wholly outside the scope (shown, not counted) reads like an Elective Part not
  // counted: its key points tested of all of them, never "0/0".
  const counted = inScope.length > 0 ? inScope : topic.keyPoints;
  return { hit: counted.filter((keyPoint) => keyPoint.hit).length, of: counted.length };
}

/** The key points in scope that no question tests, by topic, in guide order: the gaps. */
export function gaps(report: CoverageReport): Array<{ topic: TopicRow; keyPoints: KeyPointRow[] }> {
  return report.topics
    .filter((topic) => topic.counted)
    .map((topic) => ({ topic, keyPoints: topic.keyPoints.filter((keyPoint) => !keyPoint.hit && keyPoint.counted !== false) }))
    .filter((row) => row.keyPoints.length > 0);
}
