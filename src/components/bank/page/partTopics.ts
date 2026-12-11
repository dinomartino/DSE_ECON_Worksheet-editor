import { addTopics, atSlot, inheritAtSlot, removeTopics, stateEdit, wholeQuestion, type StateEdit, type TagEdit } from '@/library/tagWrites';
import { holdsPatterns, parsePatternTag, samePatternName, withPattern } from '@/model/patterns';
import { isListTopic, mcqCovers, viewCodesOf, viewOrder, viewTopicOf } from '@/model/mcqView';
import { lqTagKey, lqTopic, mcqTagKey, mcqTopic, type TopicSchemeId } from '@/model/topicSchemes';
import { collapseTagState, effectiveSlotTags, normalizeTagState, slotRef, type SlotState, type TagState } from '@/model/tagSlots';
import { topicOf } from '@/model/topics';
import { uiLanguage } from '@/i18n/language';
import { resolveMessages } from '@/i18n/catalogue';
import type { UiLanguage } from '@/settings/language';
import { BANK_PAGE_MESSAGES as M } from './bankPage.messages';

/**
 * Tagging a question part by part in the bank (Edit topics, tag as you go): a draft of the
 * question's tag state, and each pick as the `StateEdit` a save replays on every copy.
 * Topics are the view codes of the question's list (k-0569, `model/mcqView.ts`; a long
 * question's the LQ topics, k-0841: every function takes the `scheme`, MCQ when left out):
 * what the lists fall under, never the raw EDB codes and `@mcq:` / `@lq:` tags behind them. The
 * target is the whole question (`undefined`: every part) or one part or sub-part by its
 * slot key. Pure; the screens hold the draft and the edits.
 */

/** Where a pick lands: `undefined` is the whole question, else a part's or sub-part's key. */
export type PartTarget = string | undefined;

/** A state as a write would edit it: older whole-question topics moved onto the parts, stored form. */
export const draftOf = (state: TagState): TagState => collapseTagState(normalizeTagState(state));

/** The draft after an edit, in stored form. */
export const applyDraft = (state: TagState, edit: StateEdit, scheme: TopicSchemeId = 'mcq'): TagState => collapseTagState(edit(state, scheme));

const leaves = (state: TagState) => state.slots.filter((slot) => slot.leaf);

/** The lists a target reads: the whole question's leaves (its own list without parts), or the one slot's topics. */
function listsAt(state: TagState, at: PartTarget): string[][] {
  if (state.slots.length === 0) return [state.tags];
  const effective = effectiveSlotTags(state);
  if (at !== undefined) return [effective.get(at) ?? []];
  return leaves(state).map((slot) => effective.get(slot.key) ?? []);
}

/** A target's ticks: topic codes on every list it reads, and those on only some (where, by label). */
export interface Ticks {
  ticked: ReadonlySet<string>;
  /** Whole question only: a code on some parts, with the parts' labels ("(a)", "(b)(ii)"). */
  partial: ReadonlyMap<string, string[]>;
}

export function ticksAt(state: TagState, at: PartTarget, scheme: TopicSchemeId = 'mcq'): Ticks {
  const lists = listsAt(state, at).map((list) => viewCodesOf(list, scheme));
  const codes = [...new Set(lists.flat())].sort((a, b) => viewOrder(a, scheme) - viewOrder(b, scheme));
  const ticked = new Set<string>();
  const partial = new Map<string, string[]>();
  for (const code of codes) {
    if (lists.every((list) => list.includes(code))) ticked.add(code);
    else partial.set(code, whereTested(state, code, scheme));
  }
  return { ticked, partial };
}

/** The parts testing `code`, by label: a part whose every sub-part tests it reads as the part. */
export function whereTested(state: TagState, code: string, scheme: TopicSchemeId = 'mcq'): string[] {
  const effective = effectiveSlotTags(state);
  const has = (slot: SlotState) => viewCodesOf(effective.get(slot.key) ?? [], scheme).includes(code);
  const out: string[] = [];
  for (const slot of state.slots.filter((entry) => entry.parent === undefined)) {
    if (slot.leaf) {
      if (has(slot)) out.push(slot.label);
      continue;
    }
    const subs = state.slots.filter((entry) => entry.parent === slot.key);
    const testing = subs.filter(has);
    if (testing.length > 0 && testing.length === subs.length) out.push(slot.label);
    else out.push(...testing.map((sub) => sub.label));
  }
  return out;
}

/** A list edit lifted to the target: every part, or one part found by key in each copy. */
export function editAt(state: TagState, at: PartTarget, edit: TagEdit): StateEdit {
  if (at === undefined) return wholeQuestion(edit);
  const ref = slotRef(state.slots, at);
  return ref ? atSlot(ref, edit) : stateEdit((current) => current);
}

/** Tick or untick a topic on the target. On the whole question it goes on, or comes off, every part. */
export const toggleAt = (state: TagState, at: PartTarget, code: string, on: boolean): StateEdit =>
  editAt(state, at, on ? addTopics([code]) : removeTopics([code]));

/**
 * The target's topics made `after` (from `before`, what it showed; view codes): only the
 * change, each taken off or added through the view, so other parts keep theirs.
 */
export const changeAt = (state: TagState, at: PartTarget, before: readonly string[], after: readonly string[]): StateEdit => {
  const removed = before.filter((code) => !after.includes(code));
  const added = after.filter((code) => !before.includes(code));
  return editAt(state, at, (tags) => addTopics(added)(removeTopics(removed)(tags)));
};

/**
 * The EDB sub-topic a topic's 題型 hangs on (題型 stay on EDB codes, k-0569): for an MCQ
 * topic, its fine code already in `tags` (or, with none there, its first own fine code)
 * that holds 題型; an EDB code itself when it holds them; else none (a section, or a topic
 * named only by its section letter: Interest, ADAS).
 */
export function patternCodeOf(code: string, tags: readonly string[] = [], scheme: TopicSchemeId = 'mcq'): string | undefined {
  const node = viewTopicOf(code, scheme);
  if (!isListTopic(node)) return holdsPatterns(code) ? code : undefined;
  const topic = (node!.kind === 'lq' ? lqTopic(node!.key!) : mcqTopic(node!.key!))!;
  const held = tags.find((tag) => holdsPatterns(tag) && mcqCovers(topic, tag, scheme));
  return held ?? topic.edb.find(holdsPatterns);
}

const patternIn = (list: readonly string[], topic: string) => {
  for (const tag of list) {
    const ref = parsePatternTag(tag);
    if (ref?.topic === topic) return ref.name;
  }
  return undefined;
};

/**
 * The target's 題型 under a sub-topic: the one name every list holding the sub-topic
 * agrees on, else none (`undefined`, and `mixed` when they differ).
 */
export function patternAt(state: TagState, at: PartTarget, topic: string): { name?: string; mixed: boolean } {
  const names = listsAt(state, at)
    .filter((list) => list.includes(topic))
    .map((list) => patternIn(list, topic));
  const first = names[0];
  const same = names.every((name) => (name && first ? samePatternName(name, first) : name === first));
  return same ? { ...(first ? { name: first } : {}), mixed: false } : { mixed: true };
}

/** Set (a name) or clear (`undefined`) the 題型 under a sub-topic, on the target's lists that hold it. */
export const patternEditAt = (state: TagState, at: PartTarget, topic: string, name: string | undefined): StateEdit =>
  editAt(state, at, (tags) => (tags.includes(topic) ? withPattern(tags, topic, name) : [...tags]));

/** A sub-part back to its part's topics ("Same as (a)"). */
export function sameAsPart(state: TagState, key: string): StateEdit {
  const ref = slotRef(state.slots, key);
  return ref ? inheritAtSlot(ref) : stateEdit((current) => current);
}

/** Whether any part (or, without parts, the question) has a topic. */
export const hasTopic = (state: TagState, scheme: TopicSchemeId = 'mcq'): boolean =>
  listsAt(state, undefined).some((list) => viewCodesOf(list, scheme).length > 0);

/** Every topic code and known `@mcq:` / `@lq:` tag in any list of the state: what a tag-as-you-go Undo takes off again. */
export const everyCode = (state: TagState): string[] => [
  ...new Set(
    [state.tags, ...state.slots.map((slot) => slot.own ?? [])]
      .flat()
      .filter((tag) => topicOf(tag) || mcqTopic(mcqTagKey(tag) ?? '') || lqTopic(lqTagKey(tag) ?? '')),
  ),
];

/** One row of the part column: the slot, its short label ("(ii)" under (a)), and what it tests. */
export interface PartLine {
  key: string;
  label: string;
  short: string;
  /** A sub-part: indented under its part. */
  sub: boolean;
  /** A sub-part with no list of its own: it has its part's topics. */
  inherits: boolean;
  /** The part's label a sub-part takes its topics from. */
  parentLabel?: string;
  codes: string[];
}

export function partLines(state: TagState, scheme: TopicSchemeId = 'mcq'): PartLine[] {
  const effective = effectiveSlotTags(state);
  const byKey = new Map(state.slots.map((slot) => [slot.key, slot]));
  return state.slots.map((slot) => {
    const parent = slot.parent !== undefined ? byKey.get(slot.parent) : undefined;
    const short = parent && slot.label.startsWith(parent.label) ? slot.label.slice(parent.label.length) : slot.label;
    return {
      key: slot.key,
      label: slot.label,
      short,
      sub: parent !== undefined,
      inherits: parent !== undefined && !slot.own,
      ...(parent ? { parentLabel: parent.label } : {}),
      codes: viewCodesOf(effective.get(slot.key) ?? [], scheme),
    };
  });
}

/**
 * What a save put where, for the Undo line: the topics on every part first (no label),
 * then each part's others (a part whose sub-parts agree reads as the part).
 */
export function savedByPart(state: TagState, scheme: TopicSchemeId = 'mcq'): { label?: string; codes: string[] }[] {
  const lists = listsAt(state, undefined).map((list) => viewCodesOf(list, scheme));
  const common = (lists[0] ?? []).filter((code) => lists.every((list) => list.includes(code)));
  const out: { label?: string; codes: string[] }[] = common.length > 0 ? [{ codes: common }] : [];
  if (state.slots.length === 0 || lists.every((list) => sameList(list, common))) return out;
  const effective = effectiveSlotTags(state);
  const codes = (slot: SlotState) => viewCodesOf(effective.get(slot.key) ?? [], scheme).filter((code) => !common.includes(code));
  for (const slot of state.slots.filter((entry) => entry.parent === undefined)) {
    const subs = state.slots.filter((entry) => entry.parent === slot.key);
    if (subs.length === 0 || subs.every((sub) => sameList(codes(sub), codes(subs[0])))) {
      const list = subs.length === 0 ? codes(slot) : codes(subs[0]);
      if (list.length > 0) out.push({ label: slot.label, codes: list });
      continue;
    }
    for (const sub of subs) if (codes(sub).length > 0) out.push({ label: sub.label, codes: codes(sub) });
  }
  return out;
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((tag) => b.includes(tag));

/** How a target reads in teacher words: "the whole question", "part (b)", "sub-part (a)(ii)". */
export function targetName(state: TagState, at: PartTarget, lang: UiLanguage = uiLanguage()): string {
  const m = resolveMessages(M, lang);
  if (at === undefined) return m.wholeQuestion;
  const slot = state.slots.find((entry) => entry.key === at);
  if (!slot) return m.wholeQuestion;
  return slot.parent !== undefined ? m.targetSubPart(slot.label) : m.targetPart(slot.label);
}
