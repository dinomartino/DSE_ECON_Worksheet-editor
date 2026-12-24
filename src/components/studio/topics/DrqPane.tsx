'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { CreditEstimate } from '@/components/ai/CreditEstimate';
import { drqEditJob } from '@/drqDraft';
import { sidesFor } from '@/generate/recipe';
import { useMessages } from '@/i18n/language';
import { useBank } from '@/library/useBank';
import { createWorksheetFrom } from '@/model/newWorksheet';
import type { LanguageMode } from '@/model/types';
import { useNotesOn } from '@/settings/grounding';
import { ChatTurns } from '../chat/ChatTurns';
import { drqShown, drqsOf, type DrqChatDraft } from '../chat/chatTypes';
import { DRQ_CHAT_MESSAGES } from '../chat/drq.messages';
import { drqRoot } from '../drq/keepDrq';
import { changeExamples, DrqCard, type DrqDesk } from '../panel/DrqCard';
import { smallButton, mainButton } from '../panel/drqParts';
import type { TopicChatStore } from './topicChat';
import { TOPICS_MESSAGES } from './topics.messages';

/** Where a DRQ of the tab can go: into a paper of the teacher's ('' = a new one), or to its row in 題庫. */
export interface DrqWaysOut {
  papers: DrqDesk['papers'];
  addTo(drq: DrqChatDraft, language: LanguageMode, paper: string): void;
  showInBank?(docId: string, questionId: string): void;
}

/**
 * "Its DRQ" in the DRQ tab (k-1078 step 4): the plan, then the DRQ, with no paper. The replies and
 * the box to change it in words are on the left, the cards the ✦ Write tab also uses on the right.
 */
export function DrqPane({ store, ways }: { store: TopicChatStore; ways: DrqWaysOut }) {
  const m = useMessages(TOPICS_MESSAGES);
  const d = useMessages(DRQ_CHAT_MESSAGES);
  const { chats, activeId, run } = store();
  const state = store.getState();
  const chat = chats.find((c) => c.id === activeId) ?? chats[0];
  const { language } = chat.settings;
  const { rows } = useBank();
  // The cards print on a plain worksheet: there is no paper to measure by.
  const [sheet] = useState(() => createWorksheetFrom({}));
  const [text, setText] = useState('');
  const [about, setAbout] = useState<string>();
  const notes = useNotesOn();
  const drqs = drqsOf(chat);
  const written = drqs.filter((x) => drqShown(x) && x.state !== 'rejected');
  // The box is about the DRQ whose Change… was pressed, else the newest one.
  const target = written.find((x) => x.id === about) ?? written.at(-1);
  const shown = target && drqShown(target);
  const eg = shown ? changeExamples(shown.draft, d)[0] : undefined;
  // Its copy in a question bank first; a paper it was added to holds one too.
  const kept = useMemo(() => new Map([...rows].sort((a, b) => Number(a.docKind === 'bank') - Number(b.docKind === 'bank')).map((r) => [r.rootId, r])), [rows]);
  const log = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const cards = useRef<HTMLDivElement>(null);
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [chat.id, chat.turns.length, run]);
  // The DRQ replaces its plan: read it from the top.
  const newest = drqs.at(-1);
  const made = newest && `${newest.id}:${newest.versions.length}`;
  useEffect(() => {
    cards.current?.lastElementChild?.scrollIntoView({ block: 'start' });
  }, [made]);
  const send = () => {
    if (!target || !text.trim() || run) return;
    void state.changeDrq(target.id, text);
    setText('');
  };
  return (
    <div className="flex min-h-0 flex-1" data-topic-drq>
      <aside className="flex w-[400px] shrink-0 flex-col border-r border-line bg-surface max-lg:w-[330px]" aria-label={m.replies}>
        <div ref={log} className="scroll-slim flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4" role="log" aria-live="polite">
          <ChatTurns
            chat={chat}
            runningTurn={run?.turnId}
            language={language}
            onJump={() => {}}
            onRetry={(turnId) => void state.retry(turnId)}
            onDismiss={(turnId) => state.dismissError(turnId)}
            onChangePick={() => {}}
            onAnswer={() => {}}
          />
        </div>
        <footer className="flex shrink-0 flex-col gap-2 border-t border-line px-4 py-3">
          {shown && (
            <>
              {written.length > 1 && <p className="text-[12px] text-ink-muted">{d.chipDraft(target.no)}</p>}
              <textarea
                ref={box}
                rows={3}
                value={text}
                aria-label={m.changeLabel}
                placeholder={d.changeBox(eg ?? '')}
                disabled={run !== undefined}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
                  e.preventDefault();
                  send();
                }}
                className="scroll-slim w-full resize-y rounded-md border border-line bg-surface px-2.5 py-1.5 text-[13px] leading-snug text-ink outline-none placeholder:text-ink-subtle focus:border-accent focus:ring-2 focus:ring-accent/25"
                data-topic-change
              />
            </>
          )}
          <div className="flex items-center gap-2">
            {shown && !run && <CreditEstimate job={drqEditJob(sidesFor(language).length, (target.news ?? []).reduce((n, f) => n + f.text.length, 0), notes)} className="text-[12px]" />}
            {!shown && !run && <p className="text-[12px] text-ink-muted">{m.changeLater}</p>}
            <span className="flex-1" />
            {run ? (
              <button type="button" className={smallButton} onClick={() => state.stop()} data-topic-stop>
                {m.stop}
              </button>
            ) : (
              shown && (
                <button type="button" className={mainButton} disabled={!text.trim()} onClick={send} data-topic-change-go>
                  {m.changeGo}
                </button>
              )
            )}
          </div>
        </footer>
      </aside>
      <main className="scroll-slim min-h-0 min-w-0 flex-1 overflow-y-auto bg-desk px-6 py-4">
        <div ref={cards} className="mx-auto flex max-w-[860px] flex-col gap-2 *:scroll-mt-4">
          {drqs.length === 0 && <p className="py-10 text-center text-[13px] text-ink-muted">{run ? m.planning : m.noPlan}</p>}
          {drqs.map((x) => {
            const row = kept.get(drqRoot(x));
            return (
              <DrqCard
                key={x.id}
                drq={x}
                worksheet={sheet}
                language={language}
                busy={run !== undefined}
                readOnly={false}
                onJump={() => {}}
                onChange={(id) => {
                  setAbout(id);
                  box.current?.focus();
                }}
                desk={{
                  store,
                  papers: ways.papers,
                  addTo: (paper) => ways.addTo(x, language, paper),
                  partsKept: [...kept.keys()].filter((root) => root.startsWith(`${drqRoot(x)}-`)).length,
                  ...(row ? { show: () => ways.showInBank?.(row.docId, row.questionId) } : {}),
                }}
              />
            );
          })}
        </div>
      </main>
    </div>
  );
}
