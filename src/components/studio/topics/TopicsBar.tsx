'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { StoreApi, UseBoundStore } from 'zustand';
import { isImeKeydown } from '@/components/ui/ime';
import { useMessages } from '@/i18n/language';
import { useBank } from '@/library/useBank';
import { dismiss, notify } from '@/store/notices';
import { useDismiss } from '../dismiss';
import { drqRoot } from '../drq/keepDrq';
import type { NewsState } from '../news/newsStore';
import { topicDrqs, topicName, writtenDrqs, MAX_TOPICS, type DrqTopic } from './topicStorage';
import { hasTurns, type TopicChatStore } from './topicChat';
import { TOPICS_MESSAGES } from './topics.messages';

type NewsStore = UseBoundStore<StoreApi<NewsState>>;

export const TOPIC_SAVE_NOTICE = 'topic-save';

const quiet =
  'shrink-0 cursor-pointer rounded-md px-1.5 py-0.5 text-[11.5px] text-ink-muted hover:bg-surface hover:text-ink disabled:cursor-default disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
const bar =
  'inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[13px] text-ink-muted hover:bg-surface-sunken hover:text-ink disabled:cursor-default disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';

/** Topics ▾, ＋ New topic and the switch to the topic's DRQ in the DRQ tab's header (k-1078, user u-2mrj), and the notice of a topic that isn't saved. */
export function TopicsBar({ store, chat }: { store: NewsStore; chat: TopicChatStore }) {
  const m = useMessages(TOPICS_MESSAGES);
  const { topics, topicId, busy, writing, askDelete, view } = store();
  const asked = chat(hasTurns);
  const locked = busy !== undefined || writing;
  const state = store.getState();
  const [opened, setOpened] = useState(false);
  const open = opened || askDelete;
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpened(false);
    state.doneAsking();
  };
  useDismiss(open, close, [box], button);

  return (
    <>
      <SaveNotice store={store} />
      <div ref={box} className="relative flex shrink-0 max-sm:order-5">
        <button
          ref={button}
          type="button"
          aria-expanded={open}
          aria-haspopup="dialog"
          onClick={() => {
            if (open) return close();
            state.refreshTopics();
            setOpened(true);
          }}
          className={bar}
          data-topics-menu
        >
          {m.topics} ▾
        </button>
        {open && (
          <div role="dialog" aria-label={m.listLabel} className="absolute left-0 top-[calc(100%+4px)] z-30 flex max-h-[min(560px,calc(100vh-80px))] w-[380px] flex-col whitespace-normal rounded-xl border border-line bg-surface p-1.5 shadow-lg" data-topics-list>
            {askDelete && (
              <p className="mb-1 rounded-lg bg-warn-soft px-2.5 py-1.5 text-[12.5px] leading-snug text-warn-ink" role="status" data-topics-full>
                {m.full(MAX_TOPICS)}
              </p>
            )}
            {topics.length === 0 ? (
              <p className="px-2.5 py-2 text-[12.5px] text-ink-muted">{m.empty}</p>
            ) : (
              <TopicList
                topics={topics}
                active={topicId}
                locked={locked}
                onOpen={(id) => {
                  if (state.openTopic(id)) close();
                }}
                onRename={(id, name) => state.renameTopic(id, name)}
                onDelete={(t) => {
                  const undo = state.deleteTopic(t.id);
                  if (undo) notify({ id: `topic-deleted-${t.id}`, tone: 'info', body: m.removed(topicName(t) || m.untitled), actions: [{ label: m.undo, run: undo }] });
                }}
              />
            )}
            <p className="border-t border-line px-2.5 pb-1 pt-1.5 text-[11px] leading-snug text-ink-subtle">{m.footer(topics.length, MAX_TOPICS)}</p>
          </div>
        )}
      </div>
      <button type="button" disabled={locked} title={locked ? m.busy : undefined} onClick={() => state.newTopic()} className={`${bar} max-sm:order-5`} data-new-topic>
        ＋ {m.newTopic}
      </button>
      {asked && (
        <div role="group" aria-label={m.views} className="flex shrink-0 rounded-lg border border-line p-0.5 max-sm:order-5" data-topic-views>
          {(['read', 'drq'] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => state.setView(v)}
              className={`cursor-pointer rounded-md px-2 py-0.5 text-[12.5px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${view === v ? 'bg-surface-sunken font-medium text-ink' : 'text-ink-muted hover:text-ink'}`}
              data-topic-view={v}
            >
              {v === 'read' ? m.viewRead : m.viewDrq}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function TopicList({ topics, active, locked, onOpen, onRename, onDelete }: { topics: readonly DrqTopic[]; active?: string; locked: boolean; onOpen: (id: string) => void; onRename: (id: string, name: string) => void; onDelete: (topic: DrqTopic) => void }) {
  // Looked up each time, so it stays true when the question is deleted there.
  const { rows } = useBank();
  const inBank = useMemo(() => new Set(rows.map((r) => r.rootId)), [rows]);
  return (
    <ul className="scroll-slim min-h-0 overflow-y-auto">
      {topics.map((t) => (
        <TopicRow
          key={t.id}
          topic={t}
          active={t.id === active}
          locked={locked}
          kept={writtenDrqs(t).every((d) => inBank.has(drqRoot(d)))}
          onOpen={() => onOpen(t.id)}
          onRename={(name) => onRename(t.id, name)}
          onDelete={() => onDelete(t)}
        />
      ))}
    </ul>
  );
}

/** `kept`: 題庫 has every DRQ this topic has written. */
function TopicRow({ topic, active, locked, kept, onOpen, onRename, onDelete }: { topic: DrqTopic; active: boolean; locked: boolean; kept: boolean; onOpen: () => void; onRename: (name: string) => void; onDelete: () => void }) {
  const m = useMessages(TOPICS_MESSAGES);
  const [mode, setMode] = useState<'rename' | 'delete'>();
  const [words, setWords] = useState('');
  const name = topicName(topic) || m.untitled;
  const written = writtenDrqs(topic);
  const stage = written.length > 1 ? m.stageDrqs(written.length) : written.length === 1 ? m.stageDrq(written[0].versions.length) : topicDrqs(topic).length > 0 ? m.stagePlan : topic.reading ? m.stageRead : m.stageGone;
  const row = `group flex items-center gap-1 rounded-lg px-2.5 py-1.5 ${active ? 'bg-accent-soft' : 'hover:bg-surface-hover'}`;

  if (mode === 'rename')
    return (
      <li>
        <form
          className={row}
          onSubmit={(event) => {
            event.preventDefault();
            onRename(words);
            setMode(undefined);
          }}
          onKeyDown={(event) => {
            // Enter that chooses 中文 characters doesn't save the name.
            if (event.key === 'Enter' && isImeKeydown(event.nativeEvent)) event.preventDefault();
          }}
        >
          <input
            autoFocus
            value={words}
            maxLength={80}
            aria-label={m.renameLabel}
            onChange={(e) => setWords(e.target.value)}
            onFocus={(e) => e.target.select()}
            className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2 py-1 text-[12.5px] text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
            data-topic-name
          />
          <button type="submit" className={quiet}>
            {m.save}
          </button>
          <button type="button" className={quiet} onClick={() => setMode(undefined)}>
            {m.cancel}
          </button>
        </form>
      </li>
    );
  return (
    <li className={row} data-topic={topic.id} data-active={active || undefined}>
      <button type="button" onClick={onOpen} disabled={locked && !active} title={locked && !active ? m.busy : name} className="min-w-0 flex-1 cursor-pointer text-left disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
        <span className="block truncate text-[12.5px] font-medium text-ink">{name}</span>
        <span className="block text-[11.5px] text-ink-muted">
          {mode === 'delete' ? (
            kept ? m.removeAsk : m.removeAskDrq
          ) : (
            <>
              {new Date(topic.updatedAt).toLocaleDateString()} · {stage}
              {written.length > 0 && <> · {kept ? m.inBank : <span className="text-warn-ink">{m.notInBank}</span>}</>}
            </>
          )}
        </span>
      </button>
      {mode === 'delete' ? (
        <>
          <button type="button" autoFocus onClick={onDelete} className="shrink-0 cursor-pointer rounded-md bg-danger px-2 py-0.5 text-[11.5px] text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" data-topic-delete-go>
            {m.removeGo}
          </button>
          <button type="button" className={quiet} onClick={() => setMode(undefined)}>
            {m.cancel}
          </button>
        </>
      ) : (
        <span className="flex shrink-0">
          <button
            type="button"
            className={`${quiet} opacity-0 focus-visible:opacity-100 group-hover:opacity-100`}
            onClick={() => {
              setWords(name);
              setMode('rename');
            }}
            data-topic-rename
          >
            {m.rename}
          </button>
          <button type="button" className={quiet} disabled={locked && active} aria-label={m.remove(name)} title={m.remove(name)} onClick={() => setMode('delete')} data-topic-delete>
            ✕
          </button>
        </span>
      )}
    </li>
  );
}

/** Says a topic could not be saved, as a notice (never inline). Closing it marks the problem seen; the next good save takes it down. */
function SaveNotice({ store }: { store: NewsStore }) {
  const m = useMessages(TOPICS_MESSAGES);
  const problem = store((s) => s.saveProblem);
  useEffect(() => {
    if (!problem || problem.seen) {
      dismiss(TOPIC_SAVE_NOTICE);
      return;
    }
    notify({
      id: TOPIC_SAVE_NOTICE,
      tone: problem.problem === 'error' ? 'error' : 'warning',
      title: m.problemTitle,
      body: problem.problem === 'limit' ? m.problemLimit(MAX_TOPICS) : problem.problem === 'full' ? m.problemFull : m.problemError,
      onDismiss: () => store.getState().dismissSaveProblem(),
    });
  }, [problem, m, store]);
  useEffect(() => () => dismiss(TOPIC_SAVE_NOTICE), []);
  return null;
}
