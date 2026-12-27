'use client';

import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AiStatusChip } from '@/components/ai/AiStatusChip';
import { PastPaperIcon, PencilIcon } from '@/components/ui/icons';
import { useMessages } from '@/i18n/language';
import type { LanguageMode, Worksheet } from '@/model/types';
import type { WorksheetSummary } from '@/storage';
import { trialKitAvailable } from '@/questionStudio/trial';
import { notify } from '@/store/notices';
import { STUDIO_CHAT_MESSAGES } from './chat/chat.messages';
import { summaryOf, type Chat } from './chat/chatTypes';
import { ChatSaveNotice } from './chat/ChatSaveNotice';
import { ChatTurns } from './chat/ChatTurns';
import { Composer } from './chat/Composer';
import { studioPlans, useChat } from './chat/live';
import { canvasNeed, PaperCanvas, type CanvasView } from './chat/PaperCanvas';
import { useDismiss } from './dismiss';
import { DRQ_CHAT } from './drq/flag';
import { QUESTION_STUDIO_MESSAGES } from './messages';
import { chatReferences } from './referenceItem';
import { ReferencePicker } from './ReferencePicker';
import { ChatNoteBox, ExportReviewButton, TurnNoteBox, useReviewAvailable } from './review/ReviewTools';
import { Tray } from './Tray';
import { useNews } from './news/live';
import { NEWS_MESSAGES } from './news/news.messages';
import { NewsScreen, WRITE_HERE } from './news/NewsScreen';
import { addDrqToPaper, newsPapers, planFromNews, planHere } from './news/start';
import { readsFirst, usePlanFlow, waitingPlan } from './panel/planFlow';
import { PlanCard } from './plan/PlanCard';
import { PlanLine } from './plan/PlanLine';
import { PLAN_MESSAGES } from './plan/plan.messages';
import { TopicsBar } from './topics/TopicsBar';
import { useTopicChat } from './topics/topicChat';
import { useTwins } from './twins/live';
import { TwinSetScreen } from './twins/TwinSetScreen';
import { TWIN_SET_MESSAGES } from './twins/twins.messages';

/**
 * The Question studio 擬題工作室 (k-0516, the k-0513 redesign): a chat on the left and the
 * paper writing itself on the right. The teacher picks any past-paper question (or just says
 * what they need); the AI reads it, picks the key point itself (u-lm1c: no topic picker, a
 * Change link afterwards), writes drafts that stream onto the paper, and the teacher accepts
 * or rejects each before Add. Chats are kept on this computer (Chats ▾). The Trial kit lives
 * in Settings → AI. Shown in every build since 1.0.0 (k-0859); the Trial label and the kit stay
 * in develop builds (`trialKitAvailable` in `trial.ts`).
 */
export function QuestionStudioScreen({
  summaries,
  settings,
  onHome,
  onOpenWorksheet,
  onOpenDocument,
  onShowInBank,
  onError,
}: {
  summaries: readonly WorksheetSummary[];
  settings?: ReactNode;
  onHome: () => void;
  onGoTo?: (view: 'pastpapers' | 'bank') => void;
  onOpenWorksheet: (worksheet: Worksheet, language: LanguageMode) => void;
  onOpenDocument: (docId: string, then?: () => void) => void;
  /** 題庫, at this question. */
  onShowInBank?: (docId: string, questionId: string) => void;
  onError: (message: string) => void;
}) {
  const m = useMessages(STUDIO_CHAT_MESSAGES);
  const q = useMessages(QUESTION_STUDIO_MESSAGES);
  const chats = useChat((s) => s.chats);
  const activeId = useChat((s) => s.activeId);
  const run = useChat((s) => s.run);
  const items = useChat((s) => s.items);
  const chat = chats.find((c) => c.id === activeId) ?? chats[0];
  const store = useChat.getState();
  const [text, setText] = useState('');
  const [hint, setHint] = useState<{ text: string; at: number }>();
  const [aboutDraft, setAboutDraft] = useState<string>();
  const [picker, setPicker] = useState(false);
  const [focus, setFocus] = useState<{ id: string; at: number }>();
  const [view, setView] = useState<CanvasView>('paper');
  // Twin set 變式題 (k-0983) and DRQ from news (k-1028): tabs beside the chat, develop builds only for now.
  const tw = useMessages(TWIN_SET_MESSAGES);
  const nw = useMessages(NEWS_MESSAGES);
  const [tab, setTab] = useState<'chat' | 'twins' | 'news'>('chat');
  const tabsOn = trialKitAvailable();
  const shown = tabsOn ? tab : 'chat';
  const twinsBusy = useTwins((s) => s.busy !== undefined);
  // Below 768 px (iPhone, iPad Split View) chat and paper take turns in one column (k-0833).
  const [pane, setPane] = useState<'chat' | 'drafts'>('chat');
  // The review tools (k-0598): a develop build on the desktop only.
  const review = useReviewAvailable();
  const log = useRef<HTMLDivElement>(null);
  const running = run !== undefined;
  const runningHere = run?.chatId === chat.id ? run : undefined;
  const draftChip = chat.drafts.find((d) => d.id === aboutDraft);
  // Read first (k-0905, DESIGN.md Decision 8): the ✦ Write tab's message box and plan card, with no paper.
  const reading = studioPlans.useReading((s) => s.reading);
  const planM = useMessages(PLAN_MESSAGES);
  const busy = running || reading !== undefined;

  // The log follows the conversation as it grows.
  const turnsKey = `${chat.id}:${chat.turns.length}:${chat.turns.at(-1)?.role === 'ai' ? JSON.stringify((chat.turns.at(-1) as { steps: unknown[] }).steps.length) : ''}`;
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior: 'smooth' });
  }, [turnsKey]);

  const sent = () => {
    setText('');
    setHint(undefined);
    setAboutDraft(undefined);
  };
  const send = (words: string, opts?: { asNew?: boolean; suggestion?: boolean }) => {
    // With a reader, a typed message is read before anything is spent; a clicked suggestion runs as it says (1a).
    if (readsFirst() && !opts?.suggestion) {
      if (studioPlans.send(words, draftChip?.id)) sent();
      return;
    }
    const said = words.trim() || (chat.drafts.length === 0 ? '' : words);
    void store.send(said, draftChip?.id, opts);
    sent();
  };
  const planLine = useStudioPlanLine(text, chat, draftChip?.id, sent);

  const openPaper = { worksheet: onOpenWorksheet, document: onOpenDocument };

  const accepted = useMemo(() => chat.drafts.filter((d) => d.state === 'accepted'), [chat.drafts]);
  const openDraft = chat.drafts.find((d) => d.state === 'open');
  const suggestions = !running && openDraft ? [m.sugHarder(openDraft.no), m.userAnother(openDraft.no)] : [];

  return (
    <div className="zone-light flex h-full min-h-0 flex-col bg-surface text-ink" data-studio-screen data-print-hide>
      <ChatSaveNotice store={useChat} />
      {/* A phone (k-0833): Home, the title and ⚙ on one line, the chat controls on the next; the
          AI chip stays under the message box, where the same chip already is. */}
      <header className="flex h-12 shrink-0 items-center gap-3 whitespace-nowrap border-b border-line bg-surface px-4 max-sm:h-auto max-sm:flex-wrap max-sm:gap-x-2 max-sm:gap-y-1 max-sm:px-3 max-sm:py-1.5">
        <button
          type="button"
          onClick={onHome}
          className="max-sm:order-1 inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-[13px] text-ink-muted transition-colors duration-150 ease-out-soft hover:bg-surface-sunken hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          ← {q.home}
        </button>
        {/* The DRQ tab's own controls take its room in a narrow window. */}
        <h1 className={`truncate text-[14px] font-semibold text-ink max-sm:order-2 max-sm:min-w-0 max-sm:flex-1 ${shown === 'news' ? 'max-xl:hidden' : ''}`}>{q.title}</h1>
        <span className="hidden max-sm:order-4 max-sm:block max-sm:basis-full" aria-hidden />
        {trialKitAvailable() ? (
          <span title={q.trialTitle} className="max-sm:order-5 shrink-0 rounded-full border border-line px-2 py-0.5 text-[11px] text-ink-muted">
            {q.trial}
          </span>
        ) : null}
        {tabsOn && (
          <div role="tablist" aria-label={tw.tabs} className="flex shrink-0 rounded-lg bg-surface-sunken p-0.5 max-sm:order-5" data-studio-tabs>
            {(['chat', 'twins', 'news'] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                title={t === 'twins' ? tw.tabTwinsTitle : t === 'news' ? nw.tabTitle : undefined}
                disabled={t === 'chat' && twinsBusy}
                onClick={() => setTab(t)}
                className={`cursor-pointer rounded-md px-2.5 py-0.5 text-[12.5px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-50 ${tab === t ? 'bg-surface font-medium text-ink shadow-sm' : 'text-ink-muted hover:text-ink'}`}
                data-studio-tab={t}
              >
                {t === 'chat' ? tw.tabChat : t === 'twins' ? tw.tabTwins : nw.tab}
              </button>
            ))}
          </div>
        )}
        {shown === 'news' && <TopicsBar store={useNews} chat={useTopicChat} />}
        {shown === 'chat' && (
          <>
            <div className="flex shrink-0 max-sm:order-5">
              <ChatsMenu chats={chats} activeId={chat.id} onOpen={(id) => store.openChat(id)} onDelete={(id) => store.deleteChat(id)} />
            </div>
            <button
              type="button"
              onClick={() => {
                store.newChat();
                setText('');
                setHint(undefined);
                setAboutDraft(undefined);
              }}
              disabled={busy}
              className="max-sm:order-5 inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[13px] text-ink-muted hover:bg-surface-sunken hover:text-ink disabled:opacity-50"
              data-new-chat
            >
              ＋ {m.newChat}
            </button>
          </>
        )}
        <span className="flex-1 max-sm:hidden" />
        {review && shown === 'chat' && (
          <div className="flex shrink-0 max-sm:order-5">
            <ExportReviewButton chat={chat} chats={chats} list="studio" disabled={running} />
          </div>
        )}
        <AiStatusChip where="header" className="max-sm:hidden" />
        <div className="flex shrink-0 max-sm:order-3">{settings}</div>
      </header>

      {shown === 'news' ? (
        <NewsScreen
          store={useNews}
          papers={newsPapers(summaries)}
          onPlan={DRQ_CHAT ? (brief, language, paper) => (paper === WRITE_HERE ? void planHere(brief, language, useNews.getState(), useTopicChat) : planFromNews(brief, language, paper, openPaper)) : undefined}
          desk={
            DRQ_CHAT
              ? {
                  chat: useTopicChat,
                  onDescribe: (words, language) => planHere(words, language, useNews.getState(), useTopicChat),
                  ways: { papers: newsPapers(summaries), addTo: (drq, language, paper, parts) => addDrqToPaper(drq, language, paper, openPaper, parts), showInBank: onShowInBank },
                }
              : undefined
          }
        />
      ) : shown === 'twins' ? (
        <TwinSetScreen store={useTwins} onOpenWorksheet={onOpenWorksheet} onError={onError} />
      ) : (
        <>
          {/* Below 768 px there is no room for the paper beside the chat: a switch between them. */}
          <div className="hidden shrink-0 border-b border-line bg-surface px-3 py-1.5 max-md:flex" role="group" aria-label={q.paneLabel} data-studio-panes>
            <div className="flex w-full gap-0.5 rounded-lg bg-surface-sunken p-0.5">
              {(['chat', 'drafts'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={pane === p}
                  onClick={() => setPane(p)}
                  data-studio-pane={p}
                  className={`min-h-11 flex-1 cursor-pointer rounded-md px-3 text-[14px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${pane === p ? 'bg-surface font-medium text-ink shadow-sm' : 'text-ink-muted hover:text-ink'}`}
                >
                  {p === 'chat' ? q.paneChat : q.paneDrafts(chat.drafts.filter((d) => d.state !== 'rejected').length)}
                </button>
              ))}
            </div>
          </div>

          <div className="flex min-h-0 flex-1">
            <section
              className={`flex shrink-0 flex-col border-r border-line bg-surface transition-[width] duration-200 motion-reduce:transition-none max-md:w-full! max-md:border-r-0 ${pane === 'chat' ? '' : 'max-md:hidden'}`}
              style={{ width: chatWidth(canvasNeed(view === 'compare' && chatReferences(chat).length > 0 ? 'compare' : 'paper')) }}
              aria-label={m.chats}
              data-chat-column
            >
              <div ref={log} className="scroll-slim flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4" role="log" aria-live="polite">
                {chat.turns.length === 0 ? (
                  <Welcome
                    onPick={() => setPicker(true)}
                    onDescribe={() => setHint({ text: m.describeHint, at: Date.now() })}
                  />
                ) : (
                  <>
                    {review && <ChatNoteBox chatId={chat.id} />}
                    <ChatTurns
                      chat={chat}
                      runningTurn={runningHere?.turnId}
                      language={chat.settings.language}
                      onJump={(id) => {
                        setFocus({ id, at: Date.now() });
                        setPane('drafts');
                      }}
                      onRetry={(turnId) => void store.retry(turnId)}
                      onDismiss={(turnId) => store.dismissError(turnId)}
                      onChangePick={(code) => store.changePick(code)}
                      onAnswer={(turnId, answer) => void store.answerRewrite(turnId, answer)}
                      onWhich={(turnId, choice) => void store.answerWhich(turnId, choice)}
                      noteSlot={review ? (turnId) => <TurnNoteBox chat={chat} chats={chats} list="studio" turnId={turnId} disabled={running} /> : undefined}
                      planCard={(turn) => (
                        <PlanCard
                          key={turn.id}
                          turn={turn}
                          language={chat.settings.language}
                          where=""
                          reading={reading?.turnId === turn.id}
                          busy={busy}
                          onGo={() => studioPlans.go(turn.id)}
                          onChoose={(i) => studioPlans.choose(turn.id, i)}
                          onSomethingElse={() => {
                            studioPlans.drop(turn.id);
                            setHint({ text: planM.sayAnother, at: Date.now() });
                          }}
                          onStop={studioPlans.stop}
                          onReadAgain={() => studioPlans.readAgain(turn.id)}
                          studio={studioPlans.scope(chat)}
                        />
                      )}
                    />
                  </>
                )}
              </div>
              <Composer
                chat={chat}
                running={running}
                draft={draftChip ? { id: draftChip.id, no: draftChip.no } : undefined}
                text={text}
                onText={setText}
                onClearDraft={() => setAboutDraft(undefined)}
                onSend={send}
                onStop={() => (reading ? studioPlans.stop() : store.stop())}
                onAddReference={() => setPicker(true)}
                onRemoveReference={(id) => store.removeReference(id)}
                onSettings={(patch) => store.setSettings(patch)}
                suggestions={suggestions}
                hint={hint}
                planLine={planLine}
              />
            </section>

            <div className={`flex min-h-0 min-w-0 flex-1 ${pane === 'drafts' ? '' : 'max-md:hidden'}`}>
              <PaperCanvas
                chat={chat}
                run={runningHere}
                items={items}
                language={chat.settings.language}
                focus={focus}
                onAccept={(d) => store.setDraftState(d.id, d.state === 'accepted' ? 'open' : 'accepted')}
                onReject={(d) => store.setDraftState(d.id, d.state === 'rejected' ? 'open' : 'rejected')}
                onChange={(d, how) => void store.change(d.id, how)}
                onAsk={(d) => {
                  setAboutDraft(d.id);
                  setPane('chat');
                }}
                onShowVersion={(d, id) => store.showVersion(d.id, id)}
                onEdit={(d, edit) => store.editDraft(d.id, edit)}
                onUndoEdit={(d) => store.undoEdit(d.id)}
                onReview={(d, what) => (what === 'keep' ? store.keepChange(d.id) : what === 'undo' ? store.undoChange(d.id) : void store.tryChangeAgain(d.id))}
                onShowReference={() => setPicker(true)}
                view={view}
                onView={setView}
                footer={
                  <Tray
                    items={accepted.map((d) => d.entry)}
                    busyRun={running}
                    onDelivered={(from) => store.delivered(accepted.filter((d) => from.includes(d.entry)).map((d) => d.id))}
                    onClear={() => accepted.forEach((d) => store.setDraftState(d.id, 'open'))}
                    summaries={summaries}
                    onOpenWorksheet={onOpenWorksheet}
                    onOpenDocument={onOpenDocument}
                    onError={onError}
                  />
                }
              />
            </div>
          </div>

          <ReferencePicker
            open={picker}
            language={chat.settings.language}
            onClose={() => setPicker(false)}
            onPick={(source, keyPoint, item) => {
              // Nothing is typed into the box (k-0528): an empty box + a reference sends "N like this".
              if (!store.addReference(source, keyPoint, item)) notify({ id: 'studio-full', tone: 'info', body: m.full });
            }}
          />
        </>
      )}
    </div>
  );
}

/**
 * The plan line under the studio's box (k-0905): the ✦ Write tab's line (`plan/PlanLine.tsx`)
 * read against the studio's drafts. Undefined with no reader set (the old send path).
 */
function useStudioPlanLine(text: string, chat: Chat, draftId: string | undefined, onSent: () => void): ReactNode | undefined {
  const hookup = usePlanFlow((s) => s.hookup);
  const reading = studioPlans.useReading((s) => s.reading);
  const words = useDeferredValue(text.trim());
  if (!hookup) return undefined;
  const ctx = words ? studioPlans.readContext(words, draftId, chat) : undefined;
  const read = ctx ? { rules: hookup.reader.rules(ctx), ctx } : undefined;
  const waiting = waitingPlan(chat);
  return (
    <PlanLine
      read={read}
      waiting={waiting?.plan.plan}
      asking={waiting !== undefined && !waiting.plan.plan && waiting.plan.state === 'waiting'}
      reading={reading !== undefined}
      empty={!text.trim()}
      language={chat.settings.language}
      sendAs={(plan, others) => (read ? studioPlans.sendAs(read.ctx.text, draftId, plan, others) : false)}
      onSent={onSent}
      studio={studioPlans.scope(chat)}
    />
  );
}

/** The chat's narrowest and widest: past ~680px its lines grow too long to read. */
const CHAT_MIN = 380;
const CHAT_MAX = 680;

/**
 * The chat takes what the paper does not need (u-tyzl, k-0546): the cards stay at the
 * printed page's width, so on a wide window the chat grows instead of the desk.
 */
export const chatWidth = (need: number) => `clamp(${CHAT_MIN}px, calc(100% - ${need}px), ${CHAT_MAX}px)`;

function Welcome({ onPick, onDescribe }: { onPick: () => void; onDescribe: () => void }) {
  const m = useMessages(STUDIO_CHAT_MESSAGES);
  const start =
    'flex w-full cursor-pointer items-start gap-3 rounded-xl border border-line bg-surface px-3 py-2.5 text-left hover:border-accent hover:ring-2 hover:ring-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50';
  return (
    <div className="text-[13px] leading-relaxed" data-chat-welcome>
      <div className="mb-1 text-[11.5px] font-semibold text-accent-ink">✦ {m.studio}</div>
      <h2 className="text-[17px] font-semibold text-ink">{m.welcomeTitle}</h2>
      <p className="mt-1 text-ink-muted">{m.welcomeBody}</p>
      <div className="mt-3 flex flex-col gap-2">
        <button type="button" className={start} onClick={onPick} data-start-pick>
          <span aria-hidden className="mt-0.5 flex w-5 justify-center text-ink-muted">
            <PastPaperIcon size={18} />
          </span>
          <span>
            <span className="block font-medium text-ink">{m.startPick}</span>
            <span className="block text-[12px] text-ink-muted">{m.startPickHint}</span>
          </span>
        </button>
        <button type="button" className={start} onClick={onDescribe} data-start-describe>
          <span aria-hidden className="mt-0.5 flex w-5 justify-center text-ink-muted">
            <PencilIcon size={18} />
          </span>
          <span>
            <span className="block font-medium text-ink">{m.startDescribe}</span>
            <span className="block text-[12px] text-ink-muted">{m.startDescribeHint}</span>
          </span>
        </button>
      </div>
    </div>
  );
}

/** Chats ▾: the chats kept on this computer, newest first; open one or delete it. */
function ChatsMenu({ chats, activeId, onOpen, onDelete }: { chats: readonly Chat[]; activeId: string; onOpen: (id: string) => void; onDelete: (id: string) => void }) {
  const m = useMessages(STUDIO_CHAT_MESSAGES);
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState<string>();
  const ref = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const saved = chats.filter((c) => c.turns.length > 0).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  useDismiss(open, () => setOpen(false), [ref], button);
  return (
    <div ref={ref} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[13px] text-ink-muted hover:bg-surface-sunken hover:text-ink"
        data-chats-menu
      >
        {m.chats} ▾
      </button>
      {open && (
        <div
          role="menu"
          aria-label={m.chatsLabel}
          className="absolute left-0 top-[calc(100%+4px)] z-30 w-[320px] whitespace-normal rounded-xl border border-line bg-surface p-1.5 shadow-lg"
          data-chats-list
        >
          {saved.length === 0 ? (
            <p className="px-2.5 py-2 text-[12.5px] text-ink-muted">{m.chatsEmpty}</p>
          ) : (
            saved.map((c) => {
              const s = summaryOf(c);
              return (
                <div key={c.id} className={`group flex items-start gap-1 rounded-lg px-2.5 py-1.5 ${c.id === activeId ? 'bg-accent-soft' : 'hover:bg-surface-hover'}`}>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onOpen(c.id);
                      setOpen(false);
                    }}
                    className="min-w-0 flex-1 cursor-pointer text-left"
                  >
                    <span className="block truncate text-[12.5px] font-medium text-ink">{s.title || (s.like ? m.likeTitle(s.like) : m.untitled)}</span>
                    <span className="block text-[11.5px] text-ink-muted">
                      {new Date(s.updatedAt).toLocaleDateString()} · {m.chatMeta(s.drafts, s.added)}
                    </span>
                  </button>
                  {asking === c.id ? (
                    <button
                      type="button"
                      onClick={() => {
                        onDelete(c.id);
                        setAsking(undefined);
                      }}
                      title={m.deleteChatAsk}
                      className="shrink-0 cursor-pointer rounded-md bg-danger px-1.5 py-0.5 text-[11px] text-white"
                    >
                      {m.deleteChat}
                    </button>
                  ) : (
                    <button type="button" aria-label={m.deleteChat} title={m.deleteChat} onClick={() => setAsking(c.id)} className="shrink-0 cursor-pointer rounded-md px-1 text-ink-subtle opacity-0 hover:text-ink group-hover:opacity-100 pointer-coarse:opacity-100 focus-visible:opacity-100">
                      ✕
                    </button>
                  )}
                </div>
              );
            })
          )}
          <p className="px-2.5 pb-1 pt-1.5 text-[11px] text-ink-subtle">{m.chatsNote}</p>
        </div>
      )}
    </div>
  );
}
