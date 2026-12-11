import { viewDisplay, viewHeading, viewTopicOf } from '@/model/mcqView';
import { topicDisplay, topicHeading, topicNamesFor } from '@/model/topics';
import type { LanguageMode } from '@/model/types';
import { paperLanguage } from '@/settings/paperLanguage';

/**
 * Topic names in the language the questions are shown in (`topicNamesFor`), never the
 * interface's: on every page of the 題庫, the 題型 map and its sort board too, where the
 * screen's view language decides (k-0500, which ended the 2026-10-19 exception). `wide`: both names when the view is bilingual; `tight`: one.
 */
type Room = 'tight' | 'wide';

/** A code either list's view names (an LQ-only `@lq:` topic too, k-0841). */
const isViewCode = (code: string): boolean => Boolean(viewTopicOf(code) ?? viewTopicOf(code, 'lq'));

/**
 * The name. The bank groups by the teacher's MCQ topics (k-0569): a view code (a section,
 * `@mcq:<key>`, or an EDB code the view keeps) reads by the view (`model/mcqView.ts`); any
 * other EDB code ('C.ped', a 題型's sub-topic) by `model/topics.ts`.
 */
export function topicName(code: string, language: LanguageMode = paperLanguage(), room: Room = 'tight'): string {
  const names = topicNamesFor(language, room);
  return isViewCode(code) ? viewDisplay(code, names) : topicDisplay(code, names);
}

/** The name with its section letter first (`viewHeading`, else `topicHeading`). */
export function topicTitle(code: string, language: LanguageMode = paperLanguage(), room: Room = 'tight'): string {
  const names = topicNamesFor(language, room);
  return isViewCode(code) ? viewHeading(code, names) : topicHeading(code, names);
}

/** The name of a tag; a free tag as stored. */
export function tagName(tag: string, language: LanguageMode = paperLanguage()): string {
  return topicName(tag, language);
}
