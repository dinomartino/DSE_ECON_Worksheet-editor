import type { LanguageMode } from '@/model/types';
import { clipExcerpt, sideOf } from '@/model/excerpt';
import { readKeptReading, readKeptSource } from '@/news/kept';
import type { NewsReading, NewsSource } from '@/news/types';
import { readChat } from '../chat/chatStorage';
import { drqShown, drqsOf, type Chat, type DrqChatDraft } from '../chat/chatTypes';

/**
 * The DRQ tab's saved topics (k-1078, user u-2mrj): several DRQs in progress, on this computer,
 * like the saved chats (`chat/chatStorage.ts`). The same rules, and two stricter ones, because a
 * DRQ nobody has kept in 題庫 lives only here:
 * - A save reads the list again and changes its own topic only. A damaged entry, a newer build's
 *   and another window's stay as they are.
 * - Nothing is ever dropped to make room: at `MAX_TOPICS` a new topic is refused until the teacher
 *   deletes one (u-hg7g), and a full storage leaves the list as it was. Both are reported.
 */

export const TOPICS_KEY = 'econgen.drqTopics.v1';
export const MAX_TOPICS = 30;

export interface DrqTopic {
  v: 1;
  id: string;
  /** The teacher's own name; absent = from the summary (`topicName`). */
  name?: string;
  createdAt: string;
  updatedAt: string;
  language: LanguageMode;
  /** Whose the facts are; never their text (`news/kept.ts`). */
  sources: NewsSource[];
  /** Absent: the DRQ was described in words, with no news. */
  reading?: NewsReading;
  /** Its DRQ, once there is a plan: the chat that made it, with every version and what was asked. */
  chat?: Chat;
}

/** Why a topic isn't saved. `limit`: there are `MAX_TOPICS` others; `full`: this computer's storage. */
export type TopicProblem = 'limit' | 'full' | 'error';

export interface TopicStorage {
  /** The topics this build can open, newest first. */
  load(): DrqTopic[];
  /** Adds or replaces one topic; undefined when it is saved. */
  put(topic: DrqTopic): TopicProblem | undefined;
  remove(id: string): TopicProblem | undefined;
}

const LANGUAGES: readonly LanguageMode[] = ['en', 'zh', 'bilingual'];
const NAME_MAX = 60;

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isStr = (x: unknown): x is string => typeof x === 'string';

/** A stored topic as the tab can open it; undefined when it isn't one, or a newer build's. */
export function readTopic(x: unknown): DrqTopic | undefined {
  if (!isObj(x) || x.v !== 1 || !isStr(x.id) || !isStr(x.createdAt) || !isStr(x.updatedAt)) return undefined;
  // A newer build's chat is left as it is, with its topic.
  if (isObj(x.chat) && typeof x.chat.v === 'number' && x.chat.v > 1) return undefined;
  const reading = readKeptReading(x.reading);
  const saved = readChat(x.chat);
  const chat = saved && drqsOf(saved).length > 0 ? saved : undefined;
  if (!reading && !chat) return undefined;
  return {
    v: 1,
    id: x.id,
    ...(isStr(x.name) && x.name.trim() ? { name: x.name } : {}),
    createdAt: x.createdAt,
    updatedAt: x.updatedAt,
    language: LANGUAGES.includes(x.language as LanguageMode) ? (x.language as LanguageMode) : 'en',
    sources: (Array.isArray(x.sources) ? x.sources : []).flatMap((s) => readKeptSource(s) ?? []),
    ...(reading ? { reading } : {}),
    ...(chat ? { chat } : {}),
  };
}

/** The DRQs of a topic the teacher hasn't rejected. */
export const topicDrqs = (topic: Pick<DrqTopic, 'chat'>): DrqChatDraft[] => (topic.chat ? drqsOf(topic.chat).filter((d) => d.state !== 'rejected') : []);
/** Those that are written: what deleting the topic loses unless 題庫 has them. */
export const writtenDrqs = (topic: Pick<DrqTopic, 'chat'>): DrqChatDraft[] => topicDrqs(topic).filter((d) => drqShown(d) !== undefined);

/** What the list calls a topic: the teacher's name, else its summary's first words, else what its DRQ is about, else whose news it is; '' when nothing says. */
export function topicName(topic: Pick<DrqTopic, 'name' | 'reading' | 'sources' | 'language' | 'chat'>): string {
  const words = (text: { en: string; zh: string } | undefined) => (text ? clipExcerpt(sideOf(text, topic.language).trim().replace(/[.。]$/, ''), NAME_MAX) : '');
  return topic.name?.trim() || words(topic.reading?.summary) || words((topicDrqs(topic).at(-1) ?? (topic.chat && drqsOf(topic.chat).at(-1)))?.plan.theme) || [...new Set(topic.sources.map((s) => s.outlet.trim()).filter(Boolean))].join(', ');
}

const isFull = (error: unknown): boolean => {
  const e = error as { name?: string; code?: number } | null;
  return e?.name === 'QuotaExceededError' || e?.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e?.code === 22 || e?.code === 1014;
};

export function localTopicStorage(store: Pick<Storage, 'getItem' | 'setItem'> | undefined = typeof window === 'undefined' ? undefined : window.localStorage): TopicStorage {
  /**
   * Everything saved now, unread entries too; undefined when storage can't be read, or holds a
   * shape this build doesn't know. Text that isn't JSON at all is moved aside, so saving goes on.
   */
  const entries = (): unknown[] | undefined => {
    let raw: string | null | undefined;
    try {
      raw = store?.getItem(TOPICS_KEY);
      const data: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(data) ? data : undefined;
    } catch {
      if (!raw) return undefined;
      try {
        store?.setItem(`${TOPICS_KEY}.damaged`, raw);
        return [];
      } catch {
        return undefined;
      }
    }
  };
  const write = (list: readonly unknown[]): TopicProblem | undefined => {
    try {
      if (!store) return 'error';
      store.setItem(TOPICS_KEY, JSON.stringify(list));
      return undefined;
    } catch (error) {
      return isFull(error) ? 'full' : 'error';
    }
  };
  const has = (id: string) => (x: unknown) => isObj(x) && x.id === id;

  return {
    load: () => (entries() ?? []).flatMap((x) => readTopic(x) ?? []).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    put(topic) {
      const list = entries();
      if (!list) return 'error';
      const at = list.findIndex(has(topic.id));
      if (at < 0) return list.filter((x) => readTopic(x)).length >= MAX_TOPICS ? 'limit' : write([...list, topic]);
      // A newer build has saved this topic since, with what this one can't read.
      if (!readTopic(list[at])) return 'error';
      return write(list.map((x, i) => (i === at ? topic : x)));
    },
    remove(id) {
      const list = entries();
      return list ? (list.some(has(id)) ? write(list.filter((x) => !has(id)(x))) : undefined) : 'error';
    },
  };
}
