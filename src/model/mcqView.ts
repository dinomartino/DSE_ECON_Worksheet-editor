import {
  isLqTag,
  isMcqTag,
  LQ_SCHEME,
  LQ_SCHEME_TYPE,
  lqKeyOfMcq,
  lqTag,
  lqTagKey,
  lqTopic,
  MCQ_SCHEME,
  mcqTag,
  mcqTagKey,
  mcqTopic,
  type SchemeTopic,
  type TopicScheme,
  type TopicSchemeId,
} from './topicSchemes';
import { isPatternTag, parsePatternTag } from './patterns';
import { isSubTopicCode, isTopicCode, matchesTopic, parentCode, topicDisplay, topicHeading, topicOf, TOPICS, type Topic, type TopicNames } from './topics';

/**
 * **The topic views** of a question's tags (k-0569, the k-0569 notes (outside the repo) § 3;
 * k-0841 for long questions): which of the teacher's list topics it is under, read from the
 * EDB codes it stores plus any list tag. One view per list (`TopicSchemeId`): the **MCQ view**
 * (`@mcq:<key>`, DSEcon Mentor's 72 MCQ topics) and the **LQ view** (`@lq:<key>`, the Past
 * paper bank's LQ topics), built by the same code. Every export takes the list as its last
 * argument, the MCQ topics when left out; `topicSchemes.ts:schemeFor` says which a question
 * type reads in. Nothing is migrated: a saved paper's tags are read as they are, every time.
 *
 * A **view code** is one of:
 *  - a section ('A'…'J', or 'EL1'/'EL2'): somewhere in it, no finer topic ("General");
 *  - a list topic, `@mcq:<key>` / `@lq:<key>` (the same string as the tag that may store it);
 *  - an EDB fine code of kind `pick` ('C.intervention'): several list topics fit, none chosen;
 *  - an EDB fine code of kind `edb` ('E.policy'): no list topic stands for it.
 *
 * How tags read (in this order):
 *  1. a list tag counts while it **agrees**: the list has no topic code, or one it covers
 *     (its own EDB codes, a gap code it is the home of, or their section letter). So a stale
 *     one, left after an older build re-tagged C.intervention as C.ped, is ignored. In the LQ
 *     view an `@mcq:` tag (released builds filed long questions by MCQ topic) counts as the LQ
 *     topic it stands for (`lqKeyOfMcq`), by the same rule;
 *  2. each EDB code it does not cover: one list topic → that topic; a gap with a home
 *     (`GAP_HOMES`, `LQ_GAP_HOMES`) → the home; several → `pick` (unless one of them is already
 *     placed); none → `edb`; a section letter → its only topic (D, G) or the section itself;
 *  3. a later build's 'C.new' reads as 'C'; free tags and 題型 never count.
 */

/** EDB codes no MCQ topic names, filed under the closest one (the user, D3 of k-0569). */
export const GAP_HOMES: Readonly<Record<string, string>> = {
  'C.individual-demand': 'basic-supply-demand',
  'C.market-demand': 'basic-supply-demand',
  'C.individual-supply': 'basic-supply-demand',
  'C.market-supply': 'basic-supply-demand',
  'A.specialization': 'division-of-labour',
  'F.unemployment': 'unemployment',
  'G.ad': 'adas',
  'G.as': 'adas',
  'G.equilibrium': 'adas',
};

/**
 * EDB codes no LQ topic names, filed under the closest one (k-0841): the MCQ list's homes
 * where the LQ list has the same topic, and each elective's points under its one LQ topic.
 * The rest (Circular flow, Money supply, Policy concerns…) stay their own EDB nodes.
 */
export const LQ_GAP_HOMES: Readonly<Record<string, string>> = {
  ...GAP_HOMES,
  'EL1.pricing': 'elective-1',
  'EL1.competition-policy': 'elective-1',
  'EL2.trade-theory': 'elective-2',
  'EL2.growth': 'elective-2',
};

export type ViewKind = 'section' | 'mcq' | 'lq' | 'pick' | 'edb';

/** A node of a view: `Topic`'s shape (so names, parents and children read alike) plus its kind. */
export interface ViewTopic extends Topic {
  kind: ViewKind;
  /** On `mcq` / `lq`: the topic's key in its list. */
  key?: string;
  /** On `pick`: the list keys that fit, in list order. */
  candidates?: readonly string[];
  children: ViewTopic[];
}

/** A list topic's node, of either list (`mcq` or `lq`). */
export const isListTopic = (node: ViewTopic | undefined): boolean => node?.kind === 'mcq' || node?.kind === 'lq';

const ELECTIVES = TOPICS.filter((topic) => topic.code.startsWith('EL'));

interface ViewConfig {
  id: TopicSchemeId;
  scheme: TopicScheme;
  gapHomes: Readonly<Record<string, string>>;
  topicByKey: (key: string) => SchemeTopic | undefined;
  /** The key of one of this list's own tags, known or not. */
  tagKey: (tag: unknown) => string | undefined;
  tagOf: (key: string) => string;
  /** Another list's tag read as one of this list's keys (the LQ view's `@mcq:`); undefined for none. */
  hintKey: (tag: string) => string | undefined;
}

/** The view of one list: every reading and writing function, over that list's topics. */
function createView(config: ViewConfig) {
  const { id, scheme, gapHomes, topicByKey, tagKey, tagOf, hintKey } = config;

  const topicNode = (topic: SchemeTopic): ViewTopic => ({
    code: tagOf(topic.key),
    en: topic.en,
    zh: topic.zh,
    parent: topic.section,
    kind: id,
    key: topic.key,
    children: [],
  });

  /**
   * The sections in order (Mentor's A–J, then the EDB electives), each with the list's
   * topics as `children`. `pick`/`edb` nodes are not listed: `topicOfCode` makes them for a
   * row that needs one.
   */
  const sections: readonly ViewTopic[] = [
    ...scheme.sections.map((section) => ({
      code: section.key,
      en: section.en,
      zh: section.zh,
      kind: 'section' as const,
      children: scheme.topics.filter((topic) => topic.section === section.key).map(topicNode),
    })),
    ...ELECTIVES.map((topic) => ({
      code: topic.code,
      en: topic.en,
      zh: topic.zh,
      kind: 'section' as const,
      children: scheme.topics.filter((own) => own.section === topic.code).map(topicNode),
    })),
  ];

  const sectionByCode = new Map(sections.map((section) => [section.code, section]));
  const topicByCode = new Map(sections.flatMap((section) => section.children.map((child) => [child.code, child] as const)));

  /** EDB fine code → the keys that name it (by `edb`), in list order. */
  const edbToKeys = new Map<string, string[]>();
  for (const topic of scheme.topics) {
    for (const code of topic.edb) if (isSubTopicCode(code)) edbToKeys.set(code, [...(edbToKeys.get(code) ?? []), topic.key]);
  }

  /** The keys an EDB fine code can mean: its own topics, else its gap home; [] for none. */
  function candidates(code: string): string[] {
    const own = edbToKeys.get(code);
    if (own) return [...own];
    const home = gapHomes[code];
    return home ? [home] : [];
  }

  /** Sections with exactly one topic (D, G; the electives in the LQ list): their letter alone means that topic. */
  const onlyTopic = new Map(
    sections.filter((section) => section.children.length === 1).map((section) => [section.code, section.children[0].key!]),
  );

  const sectionOfEdb = (code: string): string | undefined => {
    const part = parentCode(code) ?? code;
    return sectionByCode.has(part) ? part : undefined;
  };

  const extraNodes = new Map<string, ViewTopic | null>();

  function makeExtra(code: string): ViewTopic | null {
    const edb = topicOf(code);
    if (!edb?.parent) return null;
    const keys = edbToKeys.get(code);
    if (keys && keys.length > 1) {
      const section = topicByKey(keys[0])!.section;
      return { code, en: edb.en, zh: edb.zh, parent: section, kind: 'pick', candidates: keys, children: [] };
    }
    if (keys?.length === 1 || gapHomes[code]) return null; // never a node: it reads as its topic
    const section = sectionOfEdb(code);
    return section ? { code, en: edb.en, zh: edb.zh, parent: section, kind: 'edb', children: [] } : null;
  }

  /** The node a view code names: a section, a list topic, or (made on demand) a `pick` / `edb` node. */
  function topicOfCode(code: string): ViewTopic | undefined {
    const known = sectionByCode.get(code) ?? topicByCode.get(code);
    if (known) return known;
    if (!extraNodes.has(code)) extraNodes.set(code, makeExtra(code));
    return extraNodes.get(code) ?? undefined;
  }

  function sectionOf(code: string): string | undefined {
    const node = topicOfCode(code);
    return node ? (node.parent ?? node.code) : undefined;
  }

  /** Whether a list topic stands for this EDB code: one of its codes, a gap it is home to, or their section. */
  function covers(topic: SchemeTopic, code: string): boolean {
    if (topic.edb.includes(code) || gapHomes[code] === topic.key) return true;
    return !isSubTopicCode(code) && topic.edb.some((own) => (parentCode(own) ?? own) === code);
  }

  const order = new Map<string, number>();
  sections.forEach((section, s) => {
    order.set(section.code, s * 1000);
    section.children.forEach((child, c) => order.set(child.code, s * 1000 + 1 + c));
  });
  const edbOrder = new Map(TOPICS.flatMap((topic) => topic.children.map((child, index) => [child.code, index] as const)));

  /** Sort key: sections in order; inside one, list topics in list order, then `pick`, then `edb` (EDB order). */
  function orderOf(code: string): number {
    const known = order.get(code);
    if (known !== undefined) return known;
    const node = topicOfCode(code);
    const section = order.get(node?.parent ?? '') ?? 1e6;
    return section + (node?.kind === 'pick' ? 200 : 400) + (edbOrder.get(code) ?? 0);
  }

  /** A list tag of this view as a key it reads (its own, or a hint), known to this build; else undefined. */
  const readKey = (tag: string): string | undefined => {
    const own = tagKey(tag);
    if (own !== undefined) return topicByKey(own) ? own : undefined;
    const hinted = hintKey(tag);
    return hinted !== undefined && topicByKey(hinted) ? hinted : undefined;
  };

  const cache = new Map<string, string[]>();

  function codesOf(tags: readonly string[] | undefined): string[] {
    if (!tags || tags.length === 0) return [];
    const key = tags.join('\u0000');
    const hit = cache.get(key);
    if (hit) return hit;
    const result = derive(tags);
    if (cache.size > 5000) cache.clear();
    cache.set(key, result);
    return result;
  }

  function derive(tags: readonly string[]): string[] {
    const codes = [...new Set(tags.filter((tag): tag is string => typeof tag === 'string' && isTopicCode(tag)).map(readCode))].filter(
      (code): code is string => code !== undefined,
    );
    const placed = new Set<string>();
    const covered = new Set<string>();
    for (const tag of tags) {
      if (typeof tag !== 'string') continue;
      const key = readKey(tag);
      const topic = key ? topicByKey(key) : undefined;
      if (!topic) continue;
      const said = codes.filter((code) => covers(topic, code));
      if (codes.length > 0 && said.length === 0) continue; // stale: its codes are gone
      placed.add(topic.key);
      for (const code of said) covered.add(code);
    }
    const out = new Set<string>();
    const picks: string[] = [];
    const sectionLetters: string[] = [];
    for (const code of codes) {
      if (covered.has(code)) continue;
      if (!isSubTopicCode(code)) {
        const only = onlyTopic.get(code);
        if (only) placed.add(only);
        else if (sectionByCode.has(code)) sectionLetters.push(code);
        continue;
      }
      const keys = candidates(code);
      if (keys.length === 1) placed.add(keys[0]);
      else if (keys.length > 1) picks.push(code);
      else if (topicOfCode(code)) out.add(code);
    }
    for (const code of picks) if (!candidates(code).some((key) => placed.has(key))) out.add(code);
    for (const key of placed) out.add(tagOf(key));
    for (const section of sectionLetters) {
      // A section letter beside something finer in that section says nothing more.
      if (![...out].some((code) => sectionOf(code) === section)) out.add(section);
    }
    return [...out].sort((a, b) => orderOf(a) - orderOf(b));
  }

  function matches(tags: readonly string[] | undefined, code: string): boolean {
    const node = topicOfCode(code);
    if (!node) return false;
    const codes = codesOf(tags);
    return node.kind === 'section' ? codes.some((own) => sectionOf(own) === code) : codes.includes(code);
  }

  /** The EDB codes in a list that already stand for a topic: fine codes it covers, or a section letter meaning only it. */
  function codesSaying(topic: SchemeTopic, tags: readonly string[]): string[] {
    return tags.filter(
      (own) => isTopicCode(own) && topicOf(own) !== undefined && covers(topic, own) && (isSubTopicCode(own) || onlyTopic.get(own) === topic.key),
    );
  }

  /** Whether a tag is one this view reads as a list topic this build knows (its own, or a hint): a write replaces it. */
  const isReadTag = (tag: string) => readKey(tag) !== undefined;

  function withCodes(tags: readonly string[], want: readonly string[]): string[] {
    const codes: string[] = [];
    const keys: string[] = [];
    const patterns: string[] = [];
    for (const code of new Set(want)) {
      const node = topicOfCode(code);
      if (!node) {
        if (topicOf(code)) codes.push(code);
        else if (isPatternTag(code)) patterns.push(code);
        continue;
      }
      if (node.kind === id) {
        const topic = topicByKey(node.key!)!;
        keys.push(topic.key);
        const kept = codesSaying(topic, tags);
        codes.push(...(kept.length > 0 ? kept : topic.edb));
      } else if (node.kind === 'section' && tags.some((own) => isTopicCode(own) && !topicOf(own) && readCode(own) === code)) {
        // A later build's 'C.new', kept below, already says the section.
      } else {
        codes.push(code);
      }
    }
    const finalCodes = [...new Set(codes)];
    const said = new Set(codesOf(finalCodes));
    const listTags = keys.filter((key) => !said.has(tagOf(key))).map(tagOf);
    const rest = tags.filter((tag) => {
      if (isTopicCode(tag)) return !topicOf(tag);
      if (isReadTag(tag)) return false;
      if (isPatternTag(tag)) return finalCodes.includes(parsePatternTag(tag)!.topic);
      return true;
    });
    const kept = patterns.filter((tag) => finalCodes.includes(parsePatternTag(tag)!.topic));
    return [...new Set([...finalCodes, ...listTags, ...kept, ...rest])];
  }

  function add(tags: readonly string[], code: string): string[] {
    const node = topicOfCode(code);
    if (node?.kind !== id) return tags.includes(code) ? [...tags] : [...tags, code];
    if (codesOf(tags).includes(code)) return [...tags];
    const topic = topicByKey(node.key!)!;
    const withEdb = codesSaying(topic, tags).length > 0 ? [...tags] : inPlace(tags, [...tags, ...topic.edb]);
    return codesOf(withEdb).includes(code) ? withEdb : [...withEdb, tagOf(topic.key)];
  }

  function remove(tags: readonly string[], code: string): string[] {
    const node = topicOfCode(code);
    if (node?.kind === id) {
      const topic = topicByKey(node.key!)!;
      const others = codesOf(tags).filter((own) => own !== code);
      const needed = (own: string) =>
        others.some((other) => {
          if (other === own) return true;
          const otherNode = topicOfCode(other);
          const otherTopic = otherNode?.kind === id ? topicByKey(otherNode.key!) : undefined;
          return otherTopic !== undefined && covers(otherTopic, own);
        });
      const gone = new Set(tags.filter((own) => isTopicCode(own) && topicOf(own) && covers(topic, own) && !needed(own)));
      gone.add(tagOf(topic.key));
      // A hint naming the same topic (an `@mcq:` tag on a long question) goes with it.
      for (const own of tags) if (hintKey(own) === topic.key) gone.add(own);
      return withoutCodes(tags, gone);
    }
    if (node?.kind === 'section') {
      return withoutCodes(tags, new Set([code, ...tags.filter((own) => isTopicCode(own) && !topicOf(own) && readCode(own) === code)]));
    }
    return withoutCodes(tags, new Set([code]));
  }

  return { id, sections, candidates, topicOfCode, sectionOf, covers, orderOf, codesOf, matches, withCodes, add, remove };
}

type View = ReturnType<typeof createView>;

/** An EDB code as this build reads it: known, else (a later build's 'C.new') its known section; else undefined. */
function readCode(tag: string): string | undefined {
  if (topicOf(tag)) return tag;
  const parent = parentCode(tag);
  return parent && topicOf(parent) ? parent : undefined;
}

/** `next` in `before`'s order (what stays keeps its place), then what is new, in `next`'s order. */
function inPlace(before: readonly string[], next: readonly string[]): string[] {
  const wanted = new Set(next);
  const kept = before.filter((tag) => wanted.has(tag));
  return [...new Set([...kept, ...next.filter((tag) => !before.includes(tag))])];
}

/** A list without `codes` and the 題型 that hang on them. */
function withoutCodes(tags: readonly string[], codes: ReadonlySet<string>): string[] {
  return tags.filter((tag) => !codes.has(tag) && !(isPatternTag(tag) && codes.has(parsePatternTag(tag)!.topic)));
}

const VIEWS: Record<TopicSchemeId, View> = {
  mcq: createView({
    id: 'mcq',
    scheme: MCQ_SCHEME,
    gapHomes: GAP_HOMES,
    topicByKey: mcqTopic,
    tagKey: mcqTagKey,
    tagOf: mcqTag,
    hintKey: () => undefined,
  }),
  lq: createView({
    id: 'lq',
    scheme: LQ_SCHEME,
    gapHomes: LQ_GAP_HOMES,
    topicByKey: lqTopic,
    tagKey: lqTagKey,
    tagOf: lqTag,
    hintKey: (tag) => {
      const key = mcqTagKey(tag);
      return key !== undefined ? lqKeyOfMcq(key) : undefined;
    },
  }),
};

const viewOf = (scheme: TopicSchemeId): View => VIEWS[scheme] ?? VIEWS.mcq;

/** The other list's view, for a code that only it knows (an `@lq:` code on a screen that mixes MC and LQ). */
const otherOf = (scheme: TopicSchemeId): View => (scheme === 'lq' ? VIEWS.mcq : VIEWS.lq);

/** A code's node for naming, ordering and sectioning: in `scheme`, else (a list topic of the other list) there. */
function namingNode(code: string, scheme: TopicSchemeId): { view: View; node: ViewTopic } | undefined {
  const own = viewOf(scheme).topicOfCode(code);
  if (own) return { view: viewOf(scheme), node: own };
  const other = otherOf(scheme);
  const node = isMcqTag(code) || isLqTag(code) ? other.topicOfCode(code) : undefined;
  return node ? { view: other, node } : undefined;
}

/**
 * The MCQ view's sections in order, each with its MCQ topics as `children` (the electives
 * last, with none). `viewSectionsOf('lq')` for the LQ list's.
 */
export const VIEW_SECTIONS: readonly ViewTopic[] = VIEWS.mcq.sections;

/** The LQ view's sections: A–J with their LQ topics, then EL1 and EL2 with one each. */
export const LQ_VIEW_SECTIONS: readonly ViewTopic[] = VIEWS.lq.sections;

/** A list's sections with its topics as `children`. */
export const viewSectionsOf = (scheme: TopicSchemeId = 'mcq'): readonly ViewTopic[] => viewOf(scheme).sections;

/**
 * The sections for a screen that lists MC and long questions together (k-0841): each with
 * its MCQ topics, then the LQ topics that have no MCQ namesake (Government Intervention,
 * Money, Elective 1…), so every topic of both lists is there once. A namesake (Elasticity)
 * is its MCQ code, which finds the long questions too (`matchesBankTopic`).
 */
export const BOTH_VIEW_SECTIONS: readonly ViewTopic[] = VIEWS.mcq.sections.map((section) => {
  const lqOnly = (VIEWS.lq.sections.find((own) => own.code === section.code)?.children ?? []).filter(
    (child) => codeInScheme(child.code, 'mcq') === child.code,
  );
  return lqOnly.length > 0 ? { ...section, children: [...section.children, ...lqOnly] } : section;
});

/** The sections a topic list for one question type shows: MC the MCQ topics, long questions the LQ topics, any type both. */
export function viewSectionsForType(typeId: string | undefined): readonly ViewTopic[] {
  if (typeId === LQ_SCHEME_TYPE) return VIEWS.lq.sections;
  return typeId ? VIEWS.mcq.sections : BOTH_VIEW_SECTIONS;
}

/** The keys an EDB fine code can mean in a list: its own topics, else its gap home; [] for none. */
export function mcqCandidates(code: string, scheme: TopicSchemeId = 'mcq'): string[] {
  return viewOf(scheme).candidates(code);
}

/**
 * The view node a view code names in a list: a section, a list topic, or (made on demand) the
 * `pick` or `edb` node of an EDB fine code this build knows. Undefined for anything else.
 */
export function viewTopicOf(code: string, scheme: TopicSchemeId = 'mcq'): ViewTopic | undefined {
  return viewOf(scheme).topicOfCode(code);
}

/** The section a view code sits in ('C' for 'C', '@mcq:quota' or 'C.intervention'); a list topic of the other list too. */
export function viewSectionOf(code: string, scheme: TopicSchemeId = 'mcq'): string | undefined {
  const found = namingNode(code, scheme);
  return found ? (found.node.parent ?? found.node.code) : undefined;
}

/** Whether a list topic stands for this EDB code: one of its codes, a gap it is home to, or their section. */
export function mcqCovers(topic: SchemeTopic, code: string, scheme: TopicSchemeId = 'mcq'): boolean {
  return viewOf(scheme).covers(topic, code);
}

/** Sort key: sections in order; inside one, list topics in list order, then `pick`, then `edb` (EDB order). */
export function viewOrder(code: string, scheme: TopicSchemeId = 'mcq'): number {
  const found = namingNode(code, scheme);
  return (found?.view ?? viewOf(scheme)).orderOf(code);
}

/** The view codes a tag list falls under in a list, each once, in view order (see the module note). */
export function viewCodesOf(tags: readonly string[] | undefined, scheme: TopicSchemeId = 'mcq'): string[] {
  return viewOf(scheme).codesOf(tags);
}

/** Whether a tag list falls under a view code: the code itself, or (a section) anything in it. */
export function matchesView(tags: readonly string[] | undefined, code: string, scheme: TopicSchemeId = 'mcq'): boolean {
  return viewOf(scheme).matches(tags, code);
}

/**
 * A view code of one list as the same topic in another (k-0841): `@mcq:elasticity` in the
 * LQ list is `@lq:elasticity` (the bank gives an LQ topic its MCQ namesake's id), and the
 * other way round; any other code as itself. So one topic filter finds both kinds where a
 * screen lists MC and LQ together.
 */
export function codeInScheme(code: string, scheme: TopicSchemeId = 'mcq'): string {
  if (scheme === 'lq') {
    const key = mcqTagKey(code);
    return key !== undefined && lqTopic(key) ? lqTag(key) : code;
  }
  const key = lqTagKey(code);
  return key !== undefined && mcqTopic(key) ? mcqTag(key) : code;
}

/**
 * A view code of either list as `scheme` writes it (k-0841), for an edit given to MC and long
 * questions together: one of its own codes as itself; an other list's topic as its namesake
 * (`@mcq:elasticity` → `@lq:elasticity`), else (LQ) the LQ topic that takes it in
 * (`@mcq:quota` → `@lq:government-intervention`), else the EDB codes it stands for
 * (`@lq:government-intervention` in the MCQ list → 'C.intervention', still to pick).
 */
export function writeCodeIn(code: string, scheme: TopicSchemeId = 'mcq'): string[] {
  if (scheme === 'lq') {
    const key = mcqTagKey(code);
    if (key === undefined) return [code];
    const lq = lqKeyOfMcq(key);
    if (lq) return [lqTag(lq)];
    const topic = mcqTopic(key);
    return topic ? [...topic.edb] : [code];
  }
  const key = lqTagKey(code);
  if (key === undefined) return [code];
  if (mcqTopic(key)) return [mcqTag(key)];
  const topic = lqTopic(key);
  return topic ? [...topic.edb] : [code];
}

/**
 * A bank query's topic: a view code reads through the list's view (`matchesView`, an other
 * list's namesake topic as this list's: `codeInScheme`); an EDB code the view does not name
 * ('C.ped', which reads as a list topic) as before (`matchesTopic`).
 */
export function matchesBankTopic(tags: readonly string[] | undefined, code: string, scheme: TopicSchemeId = 'mcq'): boolean {
  const own = codeInScheme(code, scheme);
  return viewTopicOf(own, scheme) ? matchesView(tags, own, scheme) : matchesTopic(tags, own);
}

/** Has some view code at all: what "tagged" means in the bank (same as having a known EDB code or list topic). */
export const hasViewTopic = (tags: readonly string[] | undefined, scheme: TopicSchemeId = 'mcq'): boolean =>
  viewCodesOf(tags, scheme).length > 0;

/** Sections a tag list falls under, each once, in order. */
export function viewSections(tags: readonly string[] | undefined, scheme: TopicSchemeId = 'mcq'): string[] {
  const view = viewOf(scheme);
  return [...new Set(view.codesOf(tags).map((code) => view.sectionOf(code)!))];
}

/** A view code's name: a list topic's own, a `pick`/`edb` node's EDB name, a section's name; else as stored. */
export function viewDisplay(code: string, names: TopicNames = 'en', scheme: TopicSchemeId = 'mcq'): string {
  const node = namingNode(code, scheme)?.node;
  if (!node) return code;
  return names === 'both' ? `${node.en} ${node.zh}` : node[names];
}

/** With its section letter first, where the topic is not otherwise clear: "C · Per-unit Tax". */
export function viewHeading(code: string, names: TopicNames = 'en', scheme: TopicSchemeId = 'mcq'): string {
  const node = namingNode(code, scheme)?.node;
  if (!node) return code;
  return `${node.parent ?? node.code} · ${viewDisplay(code, names, scheme)}`;
}

/** A code as a bank screen names it: a view code by the view, any other EDB code ('C.ped') by `topics.ts`, a free tag as stored. */
export function bankTopicDisplay(code: string, names: TopicNames = 'en', scheme: TopicSchemeId = 'mcq'): string {
  return namingNode(code, scheme) ? viewDisplay(code, names, scheme) : topicDisplay(code, names);
}

/** The same with its section letter first ("C · Per-unit Tax"). */
export function bankTopicHeading(code: string, names: TopicNames = 'en', scheme: TopicSchemeId = 'mcq'): string {
  return namingNode(code, scheme) ? viewHeading(code, names, scheme) : topicHeading(code, names);
}

/**
 * A tag list as a bank row's tag line reads it: the view codes it falls under, then its
 * free tags as stored, and a code this build cannot read at all (a later build's 'K') as
 * stored too, so nothing kept is hidden. EDB codes and list tags (`@mcq:`, `@lq:`, of either
 * list) never show raw; 題型 are left to the caller.
 */
export function viewTagList(tags: readonly string[], scheme: TopicSchemeId = 'mcq'): string[] {
  return [
    ...viewCodesOf(tags, scheme),
    ...tags.filter((tag) => (isTopicCode(tag) ? readCode(tag) === undefined : !isMcqTag(tag) && !isLqTag(tag) && !isPatternTag(tag))),
  ];
}

/* ------------------------------------------------------------------------------------ */
/* Writing                                                                              */
/* ------------------------------------------------------------------------------------ */

/**
 * A tag list made to fall under exactly `want` (view codes, or EDB codes), as one write
 * (the topic picker's Apply, "Set topic … replace"):
 *  - a list topic keeps the EDB codes already there that say it, else gains all its own;
 *    its list tag is written only when those codes alone do not say it;
 *  - a section, `pick` or `edb` code, or an EDB code that reads as a list topic, is itself;
 *  - every other code and list tag this view reads goes (in the LQ view an `@mcq:` tag that
 *    stands for an LQ topic too); what it cannot read (a later build's 'C.new' or 'K', a
 *    later list's key) stays; a 題型 stays while its sub-topic does; free and other system
 *    tags stay, after the topics (as `replaceTopics` always wrote).
 */
export function withViewCodes(tags: readonly string[], want: readonly string[], scheme: TopicSchemeId = 'mcq'): string[] {
  return viewOf(scheme).withCodes(tags, want);
}

/**
 * One view code added, touching nothing else: a section, `pick` or `edb` code (or an EDB
 * code) goes on as itself; a list topic gains its EDB codes when none there says it, and its
 * list tag when the codes alone do not (so picking one for a `pick` row resolves it).
 */
export function addViewCode(tags: readonly string[], code: string, scheme: TopicSchemeId = 'mcq'): string[] {
  return viewOf(scheme).add(tags, code);
}

/**
 * One view code taken off, touching nothing else. A list topic: its list tag (and in the LQ
 * view an `@mcq:` tag naming it), and the EDB codes that said it unless another topic left on
 * the list still needs them, with their 題型. A section: its letter, and a later build's
 * codes there. Any other code: itself, as stored.
 */
export function removeViewCode(tags: readonly string[], code: string, scheme: TopicSchemeId = 'mcq'): string[] {
  return viewOf(scheme).remove(tags, code);
}
