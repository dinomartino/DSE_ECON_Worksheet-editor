import { liveEnv, useTrialLog } from '@/questionStudio/live';
import { MINE } from '@/questionStudio/trialLog';
import type { LanguageMode } from '@/model/types';
import type { ChatStorage } from '../chat/chatStorage';
import { createChatStore } from '../chat/chatStore';
import { drqsOf, type Chat } from '../chat/chatTypes';
import { liveDrqEngine, type DrqEngine } from '../chat/drqEngine';
import { liveEngine } from '../chat/engine';
import { DRQ_CHAT } from '../drq/flag';
import { liveTrace } from '../review/live';

/**
 * The DRQ of the topic on screen (k-1078 step 4): the ✦ Write tab's own chat store, with no paper
 * and no list of its own. The topic keeps the chat (`news/newsStore.ts`), one at a time.
 */
export interface TopicChat {
  /** The chat, once it has a DRQ's plan. */
  get(): Chat | undefined;
  /** This chat, or a blank one. A run going on is stopped. */
  open(chat: Chat | undefined): void;
  running(): boolean;
  /** Called on every change to the chat, or to whether it runs. */
  subscribe(changed: () => void): void;
}

const NOWHERE: ChatStorage = { load: () => [], save: () => undefined };

export const createTopicChatStore = (language: () => LanguageMode, drq: DrqEngine | undefined) =>
  createChatStore({ env: liveEnv, engine: liveEngine, storage: NOWHERE, language, onRun: (info) => useTrialLog.getState().record({ label: MINE, ...info }), trace: liveTrace, ...(drq ? { drq } : {}) });

export type TopicChatStore = ReturnType<typeof createTopicChatStore>;

/** A DRQ was asked for in the topic on screen, planned or not. */
export const hasTurns = ({ chats, activeId }: ReturnType<TopicChatStore['getState']>): boolean => (chats.find((c) => c.id === activeId) ?? chats[0]).turns.length > 0;

/** A reply the app was closed on: it was stopped, not still being written. */
const settled = (chat: Chat): Chat =>
  chat.turns.some((t) => t.role === 'ai' && t.steps.some((s) => s.state === 'run'))
    ? { ...chat, turns: chat.turns.map((t) => (t.role === 'ai' && t.steps.some((s) => s.state === 'run') ? { ...t, steps: t.steps.map((s) => (s.state === 'run' ? { ...s, state: 'fail' as const } : s)), notes: [...t.notes, { kind: 'stopped' as const }] } : t)) }
    : chat;

export function topicChatOf(store: TopicChatStore): TopicChat {
  const active = (): Chat => {
    const s = store.getState();
    return s.chats.find((c) => c.id === s.activeId) ?? s.chats[0];
  };
  return {
    get() {
      const chat = active();
      return drqsOf(chat).length > 0 ? chat : undefined;
    },
    open(chat) {
      const s = store.getState();
      if (s.run) s.stop();
      if (!chat) s.newChat();
      // One chat at a time: the topic it came from has the other.
      const shown = chat ? settled(chat) : active();
      store.setState({ chats: [shown], activeId: shown.id });
    },
    running: () => store.getState().run !== undefined,
    subscribe(changed) {
      store.subscribe((s, was) => {
        if (s.chats !== was.chats || s.run !== was.run) changed();
      });
    },
  };
}

/** The app's one. */
export const useTopicChat = createTopicChatStore(() => 'en', DRQ_CHAT ? liveDrqEngine : undefined);
