import { LQ_TOPIC_ROWS } from './lqTopics';
import { MCQ_SECTION_ROWS } from './mcqTopics';
import { parentCode } from './topics';

/**
 * **Topic schemes** (k-0569, the k-0569 notes (outside the repo) § 4): the lists a question bank groups
 * by, beside the EDB codes a question stores (`model/topics.ts`). Two exist: the teacher's
 * **MCQ topics** (DSEcon Mentor's 72, `mcqTopics.ts`) and, for long questions (k-0841), the
 * **LQ topics** (the Past paper bank's ~50, `lqTopics.ts`), which merge some MCQ topics
 * (`from`) and add the electives. `schemeFor` is the one place that picks.
 *
 * A scheme topic is stored on a question only as a **system tag** (`@mcq:<key>`, `@lq:<key>`,
 * the `@` namespace `topics.ts` reserved), beside the EDB codes it stands for, and only where
 * those codes alone do not already say it (`model/mcqView.ts`). On a long question the tags
 * sit per part, where its topics do (`model/tagSlots.ts`).
 */

export type TopicSchemeId = 'mcq' | 'lq';

export interface SchemeTopic {
  /** Frozen slug (Mentor's `key`), the part after the tag prefix. */
  key: string;
  en: string;
  zh: string;
  /** 'A'…'J' (an LQ scheme may add 'EL1'/'EL2'). */
  section: string;
  /** The EDB codes it stands for. */
  edb: readonly string[];
  /** LQ only: the MCQ keys a merged heading takes in. */
  from?: readonly string[];
}

export interface SchemeSection {
  key: string;
  en: string;
  zh: string;
}

export interface TopicScheme {
  id: TopicSchemeId;
  tagPrefix: string;
  sections: readonly SchemeSection[];
  /** In the list's own order. */
  topics: readonly SchemeTopic[];
}

export const MCQ_TAG_PREFIX = '@mcq:';

export const MCQ_SCHEME: TopicScheme = {
  id: 'mcq',
  tagPrefix: MCQ_TAG_PREFIX,
  sections: MCQ_SECTION_ROWS.map(({ key, en, zh }) => ({ key, en, zh })),
  topics: MCQ_SECTION_ROWS.flatMap((section) =>
    section.topics.map((topic) => ({ key: topic.key, en: topic.en, zh: topic.zh, section: section.key, edb: topic.edb })),
  ),
};

/** The question type whose topics read in the LQ list (k-0841): long (structured) questions. */
export const LQ_SCHEME_TYPE = 'structured';

/**
 * The scheme a question's topics are read in: long (structured) questions the LQ topics
 * (k-0841, u-y58u); every other type the MCQ topics (the user, D2 of k-0569).
 */
export function schemeFor(type?: string): TopicSchemeId {
  return type === LQ_SCHEME_TYPE ? 'lq' : 'mcq';
}

const BY_KEY = new Map(MCQ_SCHEME.topics.map((topic) => [topic.key, topic]));

/** The MCQ topic a key names; undefined for a key this build does not list. */
export function mcqTopic(key: string): SchemeTopic | undefined {
  return BY_KEY.get(key);
}

/** `@mcq:per-unit-tax` → 'per-unit-tax'; undefined for any other tag. Known or not. */
export function mcqTagKey(tag: unknown): string | undefined {
  if (typeof tag !== 'string' || !tag.startsWith(MCQ_TAG_PREFIX)) return undefined;
  const key = tag.slice(MCQ_TAG_PREFIX.length);
  return /^[a-z0-9-]+$/.test(key) ? key : undefined;
}

/** A tag in the `@mcq:` form, known to this build or not. */
export const isMcqTag = (tag: unknown): tag is string => mcqTagKey(tag) !== undefined;

/** The tag that stores an MCQ topic. */
export const mcqTag = (key: string): string => `${MCQ_TAG_PREFIX}${key}`;

/* ------------------------------------------------------------------------------------ */
/* The LQ topics (k-0841)                                                               */
/* ------------------------------------------------------------------------------------ */

export const LQ_TAG_PREFIX = '@lq:';

/**
 * The MCQ topics an LQ topic takes in beyond its own key (an MCQ topic with the LQ topic's
 * key is always the same topic: the bank gives an LQ topic its MCQ namesake's id). Read
 * only where a long question still carries an `@mcq:` tag a released build let the teacher
 * pick (k-0569 filed long questions by MCQ topic): that tag then names this LQ topic.
 * Only merges whose meaning is plain; an MCQ topic left out (Scarcity, M1/M2/M3…) reads
 * through its EDB codes alone.
 */
export const LQ_FROM_MCQ: Readonly<Record<string, readonly string[]>> = {
  'relative-price': ['relative-price-law-of-demand'],
  'government-intervention': ['price-ceiling', 'price-floor', 'quota', 'per-unit-tax', 'per-unit-subsidy'],
  'gdp-gnp-gni': ['gdp', 'gnp-gni'],
  money: ['problems-of-barter', 'function-of-money', 'properties-of-good-money'],
  tax: ['principles-of-taxation', 'progressive-regressive-proportional-tax', 'tax-base-tax-net-effects-of-tax-changes'],
  'in-trade': ['in-trade-calculation', 'in-trade-concept'],
  'exchange-rate': ['linked-exchange-rate'],
};

/** A topic's section: its first code's coarse letter ('C.ped' → 'C', 'EL1' → 'EL1'). */
const sectionOfCodes = (edb: readonly string[]) => parentCode(edb[0]) ?? edb[0];

/** The sections A–J take the MCQ list's names (one bank, one set of headings); the electives the guide's. */
export const LQ_SCHEME: TopicScheme = {
  id: 'lq',
  tagPrefix: LQ_TAG_PREFIX,
  sections: MCQ_SCHEME.sections,
  topics: LQ_TOPIC_ROWS.map((row) => ({
    key: row.key,
    en: row.en,
    zh: row.zh,
    section: sectionOfCodes(row.edb),
    edb: row.edb,
    ...(LQ_FROM_MCQ[row.key] ? { from: LQ_FROM_MCQ[row.key] } : {}),
  })),
};

const LQ_BY_KEY = new Map(LQ_SCHEME.topics.map((topic) => [topic.key, topic]));

/** The LQ topic a key names; undefined for a key this build does not list. */
export function lqTopic(key: string): SchemeTopic | undefined {
  return LQ_BY_KEY.get(key);
}

/** `@lq:tax` → 'tax'; undefined for any other tag. Known or not. */
export function lqTagKey(tag: unknown): string | undefined {
  if (typeof tag !== 'string' || !tag.startsWith(LQ_TAG_PREFIX)) return undefined;
  const key = tag.slice(LQ_TAG_PREFIX.length);
  return /^[a-z0-9-]+$/.test(key) ? key : undefined;
}

/** A tag in the `@lq:` form, known to this build or not. */
export const isLqTag = (tag: unknown): tag is string => lqTagKey(tag) !== undefined;

/** The tag that stores an LQ topic. */
export const lqTag = (key: string): string => `${LQ_TAG_PREFIX}${key}`;

const LQ_BY_MCQ = new Map<string, string>();
for (const topic of LQ_SCHEME.topics) {
  if (mcqTopic(topic.key)) LQ_BY_MCQ.set(topic.key, topic.key);
  for (const from of topic.from ?? []) LQ_BY_MCQ.set(from, topic.key);
}

/** The LQ topic an MCQ topic key stands for on a long question (its namesake, or a merge's `from`); undefined for none. */
export function lqKeyOfMcq(key: string): string | undefined {
  return LQ_BY_MCQ.get(key);
}

/** A topic of either list by its tag (`@mcq:quota`, `@lq:tax`); undefined for anything else. */
export function schemeTopicOfTag(tag: string): { scheme: TopicSchemeId; topic: SchemeTopic } | undefined {
  const mcq = mcqTagKey(tag);
  if (mcq !== undefined) {
    const topic = mcqTopic(mcq);
    return topic ? { scheme: 'mcq', topic } : undefined;
  }
  const lq = lqTagKey(tag);
  const topic = lq !== undefined ? lqTopic(lq) : undefined;
  return topic ? { scheme: 'lq', topic } : undefined;
}
