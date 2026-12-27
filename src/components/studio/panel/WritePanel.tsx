'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ChatIcon, PastPaperIcon, PencilIcon, RefreshIcon } from '@/components/ui/icons';
import { DraftEditor } from '../chat/DraftEditor';
import { VersionMenu } from '../chat/VersionMenu';
import { ChangeReview } from '../chat/ChangeReview';
import { useMessages } from '@/i18n/language';
import { anchorLabel } from '@/library/tabFilters';
import { computeNumbering } from '@/model/numbering';
import { documentName, plain } from '@/model/text';
import { toRuns } from '@/generate/validate';
import { topicNamesFor, type TopicNames } from '@/model/topics';
import type { LanguageMode, Worksheet } from '@/model/types';
import { CHECK_IDS, type Finding } from '@/questionStudio/types';
import { hasWarning } from '@/questionStudio/validate';
import { notify } from '@/store/notices';
import { unanchoredQuestionSectionLabel, useWorksheetStore } from '@/store/worksheetStore';
import { BasedOn } from '../BasedOn';
import { CheckLine } from '../CheckLine';
import { SimilarFinding } from '../SimilarQuestion';
import { STUDIO_CHAT_MESSAGES } from '../chat/chat.messages';
import { DRQ_CHAT_MESSAGES } from '../chat/drq.messages';
import { drqShown, drqsOf, summaryOf, type AiTurn, type Chat, type ChatDraft, type DrqChatDraft } from '../chat/chatTypes';
import { ChatSaveNotice } from '../chat/ChatSaveNotice';
import { ChatTurns } from '../chat/ChatTurns';
import { Composer, type ChatSuggestion } from '../chat/Composer';
import { findingText } from '../findings';
import { STUDIO_FINDING_MESSAGES } from '../findings.messages';
import { QUESTION_STUDIO_MESSAGES } from '../messages';
import { CHECK_LABEL, Chip, StateGlyph, toneOf } from '../parts';
import { ReferencePicker } from '../ReferencePicker';
import { ChatNoteBox, ExportReviewButton, TurnNoteBox, useReviewAvailable } from '../review/ReviewTools';
import { syllabusName } from '../studioView';
import { paperCoverage, type Suggestion } from './coverage';
import { PastChatsList, pastChatsOf } from './PastChats';
import { acceptable, GHOST_PREFIX } from './ghosts';
import { usePaperGhosts } from './PageDrafts';
import { LongDraftCard } from './LongDraftCard';
import { changeExamples, DrqCard } from './DrqCard';
import { changeable, drqPlace, waitsForPaper } from './drqPaper';
import { drqAcceptable, drqWaiting } from '../chat/drqChat';
import { DRQ_CHAT } from '../drq/flag';
import type { NewKind } from '../plan/kinds';
import { acceptDrafts, activePaperChat, reopenChat, setChatKind, startNewChat, usePaperChat } from './paperChat';
import { paperKind } from '@/model/documentShape';
import { WRITE_PANEL_MESSAGES } from './panel.messages';
import { nowOf, type Now } from './nowLine';
import { useWritePanel } from './writePanelState';
import { chatQuestionNow, nextMode, paneSessionFor, pendingTurn, useQuestionChat, type ChatSession } from '@/components/questionChat/chatStore';
import { QUESTION_CHAT_MESSAGES } from '@/components/questionChat/messages';
import { AttachedQuestion, AttachedQuestions } from './AttachedComposer';
import { QuestionThread } from './QuestionThread';
import { RewriteThread } from './RewriteThread';
import { cardScrollTop, choosePlan, dropPlan, goPlan, readAgain, readsFirst, sendPlanned, setPlanKind, stopReading, usePlanFlow, waitingPlan, workingOn } from './planFlow';
import { emptyNow, PlanCard } from '../plan/PlanCard';
import { usePlanLine } from '../plan/PlanLine';
import { PLAN_MESSAGES } from '../plan/plan.messages';
import { planWords, targetWords } from '../plan/words';
import { rewriteHere, useRewrite } from '@/components/rewrite/rewriteStore';

/**
 * The editor's ✦ Write tab (k-0516 package B, mockup B): the Question studio's chat for the open
 * paper. The AI picks the key point (u-lm1c, no topic picker); its drafts appear on the page as
 * dashed "would be Q16" questions at the insert anchor (the cursor: click a question to write
 * after it), each with Accept / Reject. Accept puts it into the paper there, one ⌘Z to take it
 * back out. An empty chat opens on the paper's topics, offering the first one with no question.
 *
 * One chat for every AI writing tool (k-0827), with one composer (k-0876 step 2,
 * `chat/ComposerFrame.tsx`): a door attaches its question(s) as a chip; until the chat reads every
 * request first (step 3) what is attached still decides what Send does. Nothing attached (＋ New,
 * MC or LQ in ⚙) writes new questions; one question (Draft / Modify this question from any door)
 * is drafted into or changed in place; several (Rewrite selected questions) get one card each
 * and Accept all. Their turns sit in the same timeline after the paper
 * chat's turns as they were when they opened, and the chip's ✕ gives it back to ＋ New.
 */
/**
 * An open draft's follow-ups under the box (k-0905, one number space). Where it prints on the page
 * they name it so ("Make Q5 harder", "Another like Q5") and run on that draft as they say
 * (decision 1a), never read back from their words; with no number on the page, the chat's own
 * "draft 2" words, sent as before. `onRun`: the box is cleared.
 */
export function draftFollowUps(
  draft: Pick<ChatDraft, 'id' | 'no'>,
  number: string | undefined,
  words: { chat: ReturnType<typeof useMessages<typeof STUDIO_CHAT_MESSAGES>>; plan: ReturnType<typeof useMessages<typeof PLAN_MESSAGES>>; panel: ReturnType<typeof useMessages<typeof WRITE_PANEL_MESSAGES>> },
  onRun: () => void,
): Array<string | ChatSuggestion> {
  if (!number) return [words.chat.sugHarder(draft.no), words.chat.userAnother(draft.no)];
  const q = words.plan.q(number);
  const run = (how: 'harder' | 'another', label: string): ChatSuggestion => ({
    label,
    onPick: () => {
      void usePaperChat.getState().runPlanned({ kind: 'change', draftIds: [draft.id], how, parts: [] }, label);
      onRun();
    },
  });
  return [run('harder', words.plan.harder(q)), run('another', words.panel.anotherLikeQ(q))];
}

export function WritePanel() {
  const m = useMessages(WRITE_PANEL_MESSAGES);
  const c = useMessages(STUDIO_CHAT_MESSAGES);
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const paperLanguage = useWorksheetStore((s) => s.mode.language);
  const readOnly = useWorksheetStore((s) => s.readOnly);
  const chats = usePaperChat((s) => s.chats);
  const activeId = usePaperChat((s) => s.activeId);
  const run = usePaperChat((s) => s.run);
  const ask = useWritePanel((s) => s.ask);
  const [text, setText] = useState('');
  const [hint, setHint] = useState<{ text: string; at: number }>();
  const [picker, setPicker] = useState(false);
  const [pastOpen, setPastOpen] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const store = usePaperChat.getState();
  // The open paper as a reference source (k-0827): "one more like Q4".
  const thisPaper = useMemo(() => ({ worksheet }), [worksheet]);
  // Paper 1 holds MC only (k-0827): no LQ in ⚙ there.
  const kinds = paperKind(worksheet) !== 'paper1';
  const { numbers } = usePaperGhosts(worksheet);
  const placed = useWritePanel((s) => s.placed);
  const where = useWhere(worksheet);
  const q = useMessages(QUESTION_CHAT_MESSAGES);
  // The question the chat works on (k-0827 step 3), and the ones it worked on before, in this paper.
  const question = useQuestionChat((s) => paneSessionFor(s.session, worksheet.id));
  const selectedId = useWorksheetStore((s) => s.selectedQuestionId);
  // Several questions to rewrite (k-0827 step 4), and the runs before.
  const rewriteState = useRewrite((s) => s.state);
  const rewriteOn = useRewrite((s) => rewriteHere(s, worksheet.id));
  const rewriteRequest = useRewrite((s) => s.request);
  const rewriteAnchor = useRewrite((s) => s.anchor);
  const rewriteStamp = useRewrite((s) => s.stamp);

  // The panel is open: the page draws the drafts; this paper's chat is the one shown.
  useEffect(() => {
    useWritePanel.getState().setOpen(true);
    return () => useWritePanel.getState().setOpen(false);
  }, []);
  useEffect(() => {
    usePaperChat.getState().openPaper(worksheet.id);
  }, [worksheet.id]);

  const chat = chats.find((each) => each.id === activeId);
  // The open chat is another paper's, or none (all history deleted from Settings): this paper's again.
  useEffect(() => {
    if (chat?.paper !== worksheet.id) usePaperChat.getState().openPaper(worksheet.id);
  }, [chat?.paper, worksheet.id]);
  const mine = chat?.paper === worksheet.id ? chat : undefined;
  const kind = kinds && mine?.settings.kind === 'lq' ? 'lq' : 'mc';
  // A chat left on LQ, opened on Paper 1: back to MC.
  useEffect(() => {
    if (!kinds && mine?.settings.kind === 'lq') setChatKind(undefined);
  }, [kinds, mine?.settings.kind]);
  const running = run !== undefined;
  // The review tools (k-0598): a develop build on the desktop only.
  const review = useReviewAvailable();
  const runningHere = run && mine && run.chatId === mine.id ? run : undefined;
  const drqs = mine ? drqsOf(mine) : [];
  /** An accepted DRQ's question, when it can still be changed in words (k-1058). */
  const onPaper = (d: DrqChatDraft): string | undefined => {
    const place = drqPlace(d, worksheet);
    return place && changeable(d, place) ? place.question.id : undefined;
  };
  // Ask on an MC draft, or Change… on a DRQ (k-1029): the composer's chip.
  const draftChip = mine?.drafts.find((d) => d.id === ask && d.state !== 'added') ?? drqs.find((d) => d.id === ask && (drqAcceptable(d) || onPaper(d) !== undefined));

  const questionTick = question ? `${question.questionId}:${question.turns.length}:${question.turns.at(-1)?.who === 'ai' ? (question.turns.at(-1) as { status: string }).status : ''}` : '';
  const rewriteTick = rewriteOn ? rewriteState.phase : '';
  const pending = mine && waitingPlan(mine);
  const planTick = pending ? `${pending.turnId}:${pending.plan.state}` : '';
  const turnsKey = mine ? `${mine.id}:${mine.turns.length}:${mine.drafts.length}:${mine.longDrafts?.length ?? 0}:${questionTick}:${rewriteTick}` : '';
  // The newest at the bottom; a plan card that waits for Go wins, wherever it sits (k-1001).
  useEffect(() => {
    const pane = log.current;
    if (!pane) return;
    const card = planTick ? pane.querySelector<HTMLElement>('[data-plan-card][data-plan-state="waiting"], [data-plan-card][data-plan-state="ask"], [data-plan-card][data-plan-state="reading"]') : null;
    pane.scrollTo({ top: card ? cardScrollTop({ top: card.offsetTop, height: card.offsetHeight }, pane.clientHeight) : pane.scrollHeight, behavior: 'smooth' });
  }, [turnsKey, planTick]);

  // Read first (k-0876 step 3): what Send would do, on the credits row, as the teacher types.
  const sent = () => {
    setText('');
    setHint(undefined);
    useWritePanel.getState().setAsk(undefined);
  };
  const attached = draftChip ? { draftId: draftChip.id } : {};
  const planLine = usePlanLine(text, attached, mine?.settings.language ?? paperLanguage, sent);
  const reading = usePlanFlow((s) => s.reading);
  const planM = useMessages(PLAN_MESSAGES);
  const drqM = useMessages(DRQ_CHAT_MESSAGES);

  if (!mine) return null;

  const send = (words: string, opts?: { asNew?: boolean; suggestion?: boolean }) => {
    // With a reader, every typed message is read before anything is spent; a clicked suggestion runs as it says (1a).
    if (readsFirst() && !opts?.suggestion) {
      if (sendPlanned(words, attached)) sent();
      return;
    }
    void usePaperChat.getState().send(words.trim(), draftChip?.id, opts?.asNew ? { asNew: true } : undefined);
    sent();
  };
  const waiting = waitingPlan(mine);
  /** The number an LQ draft would print as, or the question it became. */
  const numberOf = (draftId: string, added: boolean): string | undefined => {
    if (!added) return numbers.get(`${GHOST_PREFIX}${draftId}`) || undefined;
    const drq = drqs.find((d) => d.id === draftId);
    const at = placed[draftId]?.question ?? (drq && drqPlace(drq, worksheet)?.question.id);
    const n = at ? computeNumbering(worksheet).byQuestionId.get(at)?.number : undefined;
    return n === undefined ? undefined : String(n);
  };
  /** The box says which DRQ it changes, and how that is asked (k-1058). */
  const drqChip = (d: ChatDraft | DrqChatDraft): { chip?: string; ask?: string } => {
    const shown = 'versions' in d ? drqShown(d) : undefined;
    if (!shown) return {};
    const n = d.state === 'added' ? numberOf(d.id, true) : undefined;
    return { chip: n ? drqM.chipPaper(n) : drqM.chipDraft(d.no), ask: drqM.changeBox(changeExamples(shown.draft, drqM)[0] ?? '') };
  };
  const openDraft = mine.drafts.find(acceptable);
  const suggestions = !running && openDraft ? draftFollowUps(openDraft, numberOf(openDraft.id, false), { chat: c, plan: planM, panel: m }, sent) : [];
  /**
   * What sits after `at` of this chat's turns (k-0827): the open question chat or rewrite run, where
   * it opened; one anchored in another chat (or nowhere) at the end. Closed ones are turns of the
   * chat itself since k-0876 (`threadCard`).
   */
  const threadsAt = (at: number, last: boolean) => {
    const here = (anchor: { chatId: string; after: number } | undefined) => (anchor?.chatId === mine.id ? Math.min(anchor.after, mine.turns.length) === at : last);
    const items: Array<{ stamp: number; key: string; node: React.ReactNode }> = [];
    if (question && here(question.anchor)) items.push({ stamp: question.stamp ?? Number.MAX_SAFE_INTEGER, key: 'question', node: <QuestionThread key="question" session={question} current /> });
    if (rewriteOn && rewriteState.phase !== 'idle' && here(rewriteAnchor))
      items.push({ stamp: rewriteStamp, key: 'rewrite', node: <RewriteThread key="rewrite" run={{ current: true, ids: rewriteState.ids, state: rewriteState, request: rewriteRequest }} /> });
    if (items.length === 0) return null;
    return <>{items.sort((a, b) => a.stamp - b.stamp).map((item) => item.node)}</>;
  };
  const threads = question !== null || rewriteOn;
  // The one question messages change now (k-0964 A), named on the Now line.
  const on = workingOn(attached, mine);
  const toPutIn = drqs.find((d) => {
    const place = drqPlace(d, worksheet);
    return place && waitsForPaper(d, place) && changeable(d, place);
  });
  const putInAt = toPutIn && numberOf(toPutIn.id, true);
  const now = nowOf(
    {
      ...(rewriteOn && rewriteState.phase !== 'idle'
        ? { rewrite: { phase: rewriteState.phase, count: rewriteState.ids.length, waiting: rewriteState.phase === 'review' ? rewriteState.entries.filter((e) => e.status === 'open').length : 0 } }
        : {}),
      ...(question
        ? {
            question: {
              where: chatQuestionNow(question.questionId)?.where ?? '',
              mode: nextMode(question, chatQuestionNow(question.questionId)),
              working: question.turns.some((t) => t.who === 'ai' && t.status === 'working'),
              waiting: pendingTurn(question) !== undefined,
            },
          }
        : {}),
      ...(runningHere ? { writing: { long: kind === 'lq', ...drqStep(mine, runningHere.turnId) } } : {}),
      ...(drqs.some(drqWaiting) ? { drqPlan: true } : {}),
      ...(putInAt ? { drqPutIn: putInAt } : {}),
      ...(waiting ? { plan: { reading: reading?.turnId === waiting.turnId, ...(waiting.plan.plan ? { sentence: planWords(waiting.plan.plan, planM, emptyNow) } : {}) } } : {}),
      drafts: mine.drafts.filter(acceptable).length + (mine.longDrafts ?? []).filter((d) => d.state === 'open').length + drqs.filter((d) => d.state === 'open' && drqAcceptable(d)).length,
      used: mine.turns.length > 0,
      ...(on ? { on: targetWords(on, planM) } : {}),
    },
    m,
  );
  const busy = running || now.tone === 'run';
  const planBusy = running || reading !== undefined || (question?.turns.some((t) => t.who === 'ai' && t.status === 'working') ?? false) || (rewriteOn && rewriteState.phase === 'running');
  // Nothing New chat would file: no turns or references, and nothing said in what is open.
  const blank = mine.turns.length === 0 && mine.refs.length === 0 && (mine.longRefs ?? []).length === 0 && (question?.turns.length ?? 0) === 0 && !(rewriteOn && rewriteState.phase !== 'idle' && rewriteState.phase !== 'ask');
  const pastList = pastChatsOf(chats, worksheet.id).filter((c) => c.id !== mine.id);

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-write-panel>
      <ChatSaveNotice store={usePaperChat} />
      <ChatHeader
        worksheet={worksheet}
        chat={mine}
        history={{ open: pastOpen && !busy, disabled: busy, onToggle: () => setPastOpen((v) => !v) }}
        onNewChat={
          busy || blank
            ? undefined
            : () => {
                startNewChat();
                setPastOpen(false);
              }
        }
        onClose={() => useWritePanel.getState().requestClose()}
      />
      <NowLine now={now} onStop={() => (now.stop === 'read' ? stopReading() : now.stop === 'rewrite' ? useRewrite.getState().stop() : now.stop === 'question' ? useQuestionChat.getState().stop() : store.stop())} />
      {pastOpen && !busy && pastList.length === 0 && (
        <p className="shrink-0 border-b border-line bg-surface px-4 py-3 text-[12.5px] text-ink-muted" data-history-none>
          {m.historyNone}
        </p>
      )}
      {pastOpen && !busy && pastList.length > 0 && (
        <PastChatsList
          chats={chats}
          paper={worksheet.id}
          activeId={mine.id}
          total={chats.filter((each) => each.turns.length > 0).length}
          onOpen={(id) => {
            reopenChat(id);
            setPastOpen(false);
          }}
          onDelete={(id) => {
            store.deleteChat(id);
            // Deleting the open chat lands on another paper's or a blank one: back to this paper's newest.
            store.openPaper(worksheet.id);
          }}
          onDeleteAll={() => {
            store.deletePaperChats(worksheet.id);
            setPastOpen(false);
          }}
        />
      )}
      {/* `relative`: anything `absolute` in the chat scrolls and clips with it, never pokes out below the window (k-0930). */}
      <div ref={log} className="scroll-slim relative flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3" role="log" aria-live="polite">
        {mine.turns.length === 0 && !threads ? (
          <Opener
            worksheet={worksheet}
            language={paperLanguage}
            count={mine.settings.count}
            onWrite={(words) => send(words, { suggestion: true })}
            onPick={() => setPicker(true)}
            onDescribe={() => setHint({ text: m.describeHint, at: Date.now() })}
          />
        ) : (
          <>
            {review && (
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <ChatNoteBox chatId={mine.id} />
                </div>
                <ExportReviewButton chat={mine} chats={chats} list="panel" disabled={running} />
              </div>
            )}
            <ChatTurns
              chat={mine}
              runningTurn={runningHere?.turnId}
              language={mine.settings.language}
              onJump={jumpTo}
              onRetry={(turnId) => void store.retry(turnId)}
              onDismiss={(turnId) => store.dismissError(turnId)}
              onChangePick={(code) => store.changePick(code)}
              onAnswer={(turnId, answer) => void store.answerRewrite(turnId, answer)}
              onWhich={(turnId, choice) => void store.answerWhich(turnId, choice)}
              noteSlot={review ? (turnId) => <TurnNoteBox chat={mine} chats={chats} list="panel" turnId={turnId} disabled={running} /> : undefined}
              longCard={(id) => {
                const draft = mine.longDrafts?.find((d) => d.id === id);
                return draft ? <LongDraftCard draft={draft} number={numberOf(id, draft.state === 'added')} worksheet={worksheet} language={mine.settings.language} busy={running} readOnly={readOnly} onJump={jumpTo} /> : null;
              }}
              drqCard={(id) => {
                const drq = drqs.find((d) => d.id === id);
                return drq ? (
                  <DrqCard
                    key={id}
                    drq={drq}
                    number={numberOf(id, drq.state === 'added')}
                    worksheet={worksheet}
                    language={mine.settings.language}
                    busy={planBusy}
                    readOnly={readOnly}
                    onJump={jumpTo}
                    onChange={(target) => {
                      useWritePanel.getState().setAsk(target);
                      setHint({ text: drqM.changeTitle, at: Date.now() });
                    }}
                  />
                ) : null;
              }}
              between={threads ? (at) => threadsAt(at, at === mine.turns.length) : undefined}
              threadCard={keptThread}
              draftNumber={(id) => numberOf(id, mine.drafts.find((d) => d.id === id)?.state === 'added')}
              planCard={(turn) => (
                <PlanCard
                  key={turn.id}
                  turn={turn}
                  language={mine.settings.language}
                  where={where}
                  reading={reading?.turnId === turn.id}
                  busy={planBusy}
                  onGo={() => goPlan(turn.id)}
                  onChoose={(i) => choosePlan(turn.id, i)}
                  {...(kinds ? { onKind: (to: NewKind) => setPlanKind(turn.id, to) } : {})}
                  onSomethingElse={() => {
                    dropPlan(turn.id);
                    setHint({ text: planM.sayAnother, at: Date.now() });
                  }}
                  onStop={stopReading}
                  onReadAgain={() => readAgain(turn.id)}
                />
              )}
            />
            <DraftList language={mine?.settings.language ?? paperLanguage} drafts={mine.drafts} worksheet={worksheet} readOnly={readOnly} busy={running} numbers={numbers} />
          </>
        )}
      </div>
      {rewriteOn && rewriteState.phase !== 'idle' ? (
        <AttachedQuestions ids={rewriteState.ids} />
      ) : question ? (
        <AttachedQuestion session={question} selectedId={selectedId} onAddReference={() => setPicker(true)} />
      ) : (
      <Composer
        chat={mine}
        running={running}
        draft={draftChip ? { id: draftChip.id, no: draftChip.no, ...drqChip(draftChip) } : undefined}
        text={text}
        onText={setText}
        onClearDraft={() => useWritePanel.getState().setAsk(undefined)}
        onSend={send}
        onStop={() => store.stop()}
        onAddReference={() => setPicker(true)}
        onRemoveReference={(id) => store.removeReference(id)}
        onSettings={(patch) => {
          const { kind: next, ...rest } = patch;
          // Auto is no pin (`kind: undefined`), so the key's presence is the change.
          if ('kind' in patch) setChatKind(next);
          if (Object.keys(rest).length) store.setSettings(rest);
        }}
        suggestions={kind === 'lq' ? [] : suggestions}
        hint={hint}
        kinds={kinds}
        planLine={planLine}
      />
      )}
      {question ? (
        <QuestionPicker session={question} open={picker} onClose={() => setPicker(false)} full={q.refsFull} />
      ) : (
      <ReferencePicker
        open={picker}
        language={mine.settings.language}
        paper={worksheet}
        thisPaper={thisPaper}
        // ⚙ on Auto pins nothing: the picker opens on the kind last chosen there (u-lqct). Paper 1 is MC.
        kind={kinds ? mine.settings.kind : 'mc'}
        takesDrq={DRQ_CHAT && kinds}
        onClose={() => setPicker(false)}
        onPick={(source, keyPoint, item) => {
          // Either kind of reference, whatever ⚙ says (u-hojd); at most three in all. Nothing is typed into the box (k-0528): an empty box + a reference sends "N like this".
          if (!store.addReference(source, keyPoint, item)) notify({ id: 'studio-full', tone: 'info', body: c.full });
        }}
        onPickLong={(example, keyPoint) => {
          // An LQ reference for MC questions too, Paper 1 included (u-hojd).
          if (!store.addLongReference(example, keyPoint)) notify({ id: 'studio-full', tone: 'info', body: c.full });
        }}
      />
      )}
    </div>
  );
}

/**
 * ＋ Reference while a question is the target (k-0827): MC or LQ from any source, opened on the
 * question's own kind; the question itself is never its own reference; at most `MAX_REFS`.
 */
function QuestionPicker({ session, open, onClose, full }: { session: ChatSession; open: boolean; onClose: () => void; full: string }) {
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const language = useWorksheetStore((s) => s.mode.language);
  const thisPaper = useMemo(() => ({ worksheet, exclude: new Set([session.questionId]) }), [worksheet, session.questionId]);
  const mc = worksheet.questions.find((each) => each.id === session.questionId)?.type !== 'structured';
  const add = (ref: Parameters<ReturnType<typeof useQuestionChat.getState>['addRef']>[0]) => {
    if (!useQuestionChat.getState().addRef(ref)) notify({ id: 'question-draft-full', tone: 'info', body: full });
  };
  if (!session.brief) return null;
  return <ReferencePicker open={open} language={language} paper={worksheet} thisPaper={thisPaper} kind={mc ? 'mc' : 'lq'} onClose={onClose} onPick={(source) => add(source)} onPickLong={(example) => add(example)} />;
}

/** The draft on the page (or the question it became), brought into view and flashed. */
function jumpTo(draftId: string) {
  if (typeof document === 'undefined') return;
  const drq = drqsOf(activePaperChat()).find((d) => d.id === draftId);
  const question = useWritePanel.getState().placed[draftId]?.question ?? (drq && drqPlace(drq, useWorksheetStore.getState().worksheet)?.question.id);
  const el =
    document.querySelector<HTMLElement>(`#print-root [data-ai-ghost="${draftId}"]`) ??
    (question ? document.querySelector<HTMLElement>(`#print-root [data-flow-id="${question}"]`) : null);
  if (!el) return;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.animate?.([{ boxShadow: '0 0 0 6px rgba(124,92,214,0.35)' }, { boxShadow: '0 0 0 0 rgba(124,92,214,0)' }], { duration: 1100, easing: 'ease-out' });
}

/** The step a DRQ's reply is on, for the Now line (k-1029). */
function drqStep(chat: Chat, turnId: string): { drq?: 'plan' | 'write' | 'change' } {
  const turn = chat.turns.find((t): t is AiTurn => t.id === turnId && t.role === 'ai');
  const drq = turn?.steps.find((s) => s.kind === 'write' && s.drq);
  if (drq?.kind === 'write' && drq.drq) return { drq: drq.drq };
  return turn?.steps.some((s) => s.kind === 'refs' && s.drq) ? { drq: turn.drqId ? 'write' : 'plan' } : {};
}

/** Where Accept puts a draft: "after Q14", "in Section A", "at the end". */
function useWhere(worksheet: Worksheet): string {
  const m = useMessages(WRITE_PANEL_MESSAGES);
  const anchorId = useWorksheetStore((s) => s.insertAnchorId);
  const anchor = anchorLabel(worksheet, anchorId);
  const section = anchor ? undefined : unanchoredQuestionSectionLabel(worksheet, 'mcq');
  return anchor ? m.whereAfter(anchor) : section ? m.whereIn(section) : m.whereEnd;
}

/** A kept question or rewrite thread (k-0876 step 1), as it was when it closed: nothing in it runs again. */
function keptThread(turn: AiTurn): React.ReactNode {
  const thread = turn.thread;
  if (!thread) return null;
  if (thread.kind === 'question') return <QuestionThread key={turn.id} session={thread} current={false} />;
  return <RewriteThread key={turn.id} run={{ current: false, ids: thread.ids, request: thread.request, entries: thread.entries, error: thread.error, spent: thread.spent, grounded: thread.grounded }} />;
}

/**
 * The chat's header (k-0876 step 1, DESIGN.md § 2): its title and the paper, 🕘 History, ＋ New
 * chat (greyed while a reply runs or the chat is still blank) and ✕ Close, which puts the panel
 * away and keeps the chat as it is. `data-write-where` names the bar for the browser checks, as
 * the where bar it replaced did.
 */
function ChatHeader({
  worksheet,
  chat,
  history,
  onNewChat,
  onClose,
}: {
  worksheet: Worksheet;
  chat: Chat;
  history: { open: boolean; disabled: boolean; onToggle: () => void };
  onNewChat?: () => void;
  onClose: () => void;
}) {
  const m = useMessages(WRITE_PANEL_MESSAGES);
  const c = useMessages(STUDIO_CHAT_MESSAGES);
  const s = summaryOf(chat);
  const title = s.title || (s.like ? c.likeTitle(s.like) : m.newChat);
  const name = documentName(worksheet) ?? c.untitled;
  const button =
    'inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 text-[12px] text-ink-muted hover:bg-surface-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50';
  return (
    <div className="flex shrink-0 items-center gap-1 border-b border-line px-3 py-1 text-[12px]" data-write-where data-chat-header>
      <span className="min-w-0 flex-1 truncate pl-1" title={`${title} · ${name}`} data-chat-title>
        <span className="font-semibold text-ink">{title}</span>
        <span className="text-ink-muted"> · {name}</span>
      </span>
      <button type="button" onClick={history.onToggle} disabled={history.disabled} aria-expanded={history.open} title={m.historyTitle} className={button} data-write-past-chats>
        {m.history} {history.open ? '▴' : '▾'}
      </button>
      <button type="button" onClick={onNewChat} disabled={!onNewChat} title={m.newChatTitle} className={button} data-write-new-chat>
        ＋ {m.newChat}
      </button>
      <button type="button" onClick={onClose} title={m.closeTitle} aria-label={m.close} className={`${button} w-11 justify-center px-0`} data-write-close>
        ✕
      </button>
    </div>
  );
}

/** "Now: drafting Question 3", in plain words (k-0876 step 1), with Stop while something runs. */
function NowLine({ now, onStop }: { now: Now; onStop: () => void }) {
  const m = useMessages(WRITE_PANEL_MESSAGES);
  const dot = now.tone === 'run' ? 'bg-accent shadow-[0_0_0_3px_var(--color-accent-soft)]' : now.tone === 'wait' ? 'bg-warn-ink' : now.tone === 'done' ? 'bg-ok' : 'bg-ink-subtle';
  return (
    <div className="flex min-h-9 shrink-0 items-center gap-2 border-b border-line bg-surface-sunken/60 px-4 py-1 text-[12px] text-ink-muted" role="status" data-chat-now={now.tone}>
      <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
      {/* Two lines before it cuts: "…unless you say "new"" must stay readable in a narrow sidebar (k-0964 A). */}
      <span className="line-clamp-2 min-w-0 flex-1 leading-snug" title={now.text}>
        <span className="font-semibold text-ink">{m.nowLabel}:</span> {now.text}
      </span>
      {now.stop && (
        <button type="button" onClick={onStop} className="inline-flex min-h-8 shrink-0 cursor-pointer items-center rounded-md border border-line-strong bg-surface px-2 text-[12px] text-ink hover:bg-surface-hover pointer-coarse:min-h-11" data-chat-now-stop>
          {m.nowStop}
        </button>
      )}
    </div>
  );
}

/** The empty chat: the paper's topics from its tags, the first gap as a one-click request, or a reference. */
function Opener({
  worksheet,
  language,
  count,
  onWrite,
  onPick,
  onDescribe,
}: {
  worksheet: Worksheet;
  language: LanguageMode;
  count: number;
  onWrite: (words: string) => void;
  onPick: () => void;
  onDescribe: () => void;
}) {
  const m = useMessages(WRITE_PANEL_MESSAGES);
  const c = useMessages(STUDIO_CHAT_MESSAGES);
  const coverage = paperCoverage(worksheet);
  const names = topicNamesFor(language, 'wide');
  const offer = offerOf(coverage.suggestion, names, m, count);
  const button =
    'cursor-pointer rounded-lg border border-line bg-surface px-3 py-1.5 text-[12.5px] text-ink hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50';
  return (
    <div className="text-[13px] leading-relaxed" data-write-opener>
      <div className="mb-1 text-[11.5px] font-semibold text-accent-ink">✦ {c.studio}</div>
      <h2 className="text-[15px] font-semibold text-ink">{m.openerTitle}</h2>
      <p className="mt-1 text-[12.5px] text-ink-muted">{m.openerBody}</p>
      {coverage.tagged > 0 && (
        <div className="mt-3 rounded-xl border border-line bg-surface p-3" data-write-coverage>
          <div className="mb-1.5 text-[11.5px] font-medium text-ink-muted">{m.coverage}</div>
          <div className="grid grid-cols-10 gap-1">
            {coverage.topics.map(({ topic, count: n }) => {
              // The dashed outline marks the offer's topic: an empty one keeps its warning fill, a quiz's own its green.
              const offered = coverage.suggestion?.topic.code === topic.code;
              return (
                <span
                  key={topic.code}
                  title={`${syllabusName(topic, names)} · ${m.topicCount(topic.code, n)}`}
                  data-topic={topic.code}
                  data-count={n}
                  className={`rounded-md py-0.5 text-center text-[11px] font-medium ${
                    offered && n === 0
                      ? 'border border-dashed border-warn-ink/60 bg-warn-soft text-warn-ink'
                      : offered
                        ? 'border border-dashed border-ok/70 bg-ok-soft text-ok'
                        : n > 0
                          ? 'bg-ok-soft text-ok'
                          : 'bg-surface-sunken text-ink-subtle'
                  }`}
                >
                  {topic.code}
                </span>
              );
            })}
          </div>
          {offer && (
            <>
              <p className="mt-2.5 text-[12.5px] text-ink" data-write-gap={offer.code} data-write-gap-kind={offer.kind}>
                {offer.line}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" onClick={() => onWrite(offer.ask)} className="cursor-pointer rounded-lg bg-cta px-3 py-1.5 text-[12.5px] font-medium text-on-cta hover:bg-cta-hover" data-write-gap-go>
                  ✦ {m.gapWrite(count)}
                </button>
                <button type="button" onClick={onPick} className={button}>
                  {m.pickReference}
                </button>
              </div>
            </>
          )}
        </div>
      )}
      {!offer && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={onPick} className={`${button} inline-flex items-center gap-1.5`} data-write-pick>
            <PastPaperIcon size={14} /> {m.pickReference}
          </button>
          <button type="button" onClick={onDescribe} className={`${button} inline-flex items-center gap-1.5`} data-write-describe>
            <PencilIcon size={14} /> {m.describe}
          </button>
        </div>
      )}
    </div>
  );
}

/** The opener's offer in words: its line, the ✦ button's request (naming what it offers), the code it is about. */
function offerOf(
  suggestion: Suggestion | undefined,
  names: TopicNames,
  m: ReturnType<typeof useMessages<typeof WRITE_PANEL_MESSAGES>>,
  count: number,
): { kind: Suggestion['kind']; code: string; line: string; ask: string } | undefined {
  if (!suggestion) return undefined;
  const topic = `${suggestion.topic.code} · ${syllabusName(suggestion.topic, names)}`;
  switch (suggestion.kind) {
    case 'topic':
      return { kind: 'topic', code: suggestion.topic.code, line: m.gap(topic), ask: m.gapAsk(count, topic) };
    case 'keyPoint': {
      const keyPoint = `${suggestion.topic.code} · ${syllabusName(suggestion.keyPoint, names)}`;
      return { kind: 'keyPoint', code: suggestion.keyPoint.code, line: m.quizGap(topic, keyPoint), ask: m.gapAsk(count, keyPoint) };
    }
    case 'more':
      return { kind: 'more', code: suggestion.topic.code, line: m.quizMore(topic), ask: m.moreAsk(count, topic) };
  }
}

/** Any draft already in the paper (its number is the paper's). */
const hasAdded = (drafts: readonly ChatDraft[]) => drafts.some((d) => d.state === 'added');

const stemOf = (d: ChatDraft): string => {
  const side = d.entry.request.sides[0] ?? 'en';
  const stem = d.entry.draft.draft.stem;
  return plain(toRuns(stem[side] || stem.en || stem.zh)).trim();
};

/** The chat's drafts as rows: where each is (would be Q16 / in the paper), its state, → to it; the checks and changes on demand. */
function DraftList({ drafts, worksheet, language, readOnly, busy, numbers }: { drafts: readonly ChatDraft[]; worksheet: Worksheet; language: LanguageMode; readOnly: boolean; busy: boolean; numbers: ReadonlyMap<string, string> }) {
  const m = useMessages(WRITE_PANEL_MESSAGES);
  const q = useMessages(QUESTION_STUDIO_MESSAGES);
  const placed = useWritePanel((s) => s.placed);
  const [open, setOpen] = useState<string>();
  if (drafts.length === 0) return null;
  const clean = drafts.filter((d) => acceptable(d) && d.entry.draft.status === 'ok');
  const sorted = [...drafts].sort((a, b) => a.no - b.no);
  const inPaper = hasAdded(drafts) ? computeNumbering(worksheet) : undefined;
  const numberOf = (d: ChatDraft): string | undefined => {
    if (d.state === 'added') {
      const at = placed[d.id];
      const n = at ? inPaper?.byQuestionId.get(at.question)?.number : undefined;
      return n === undefined ? undefined : String(n);
    }
    return numbers.get(`${GHOST_PREFIX}${d.id}`) || undefined;
  };
  return (
    <section className="mt-1" aria-label={m.drafts} data-write-drafts>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {sorted.map((d) => {
          const n = numberOf(d);
          const status = d.entry.draft.status;
          return (
            <li key={d.id} data-write-draft={d.no} data-state={d.state} data-status={status}>
              <div className="flex items-center gap-2 px-3 py-2 text-[12.5px]">
                <span className="min-w-9 shrink-0 whitespace-nowrap font-semibold text-accent-ink tabular-nums">{n ? m.qn(n) : `#${d.no}`}</span>
                <button
                  type="button"
                  onClick={() => setOpen(open === d.id ? undefined : d.id)}
                  aria-expanded={open === d.id}
                  title={m.more}
                  className={`min-w-0 flex-1 cursor-pointer truncate text-left hover:text-ink ${d.state === 'rejected' || d.state === 'added' ? 'text-ink-subtle' : 'text-ink'}`}
                >
                  {stemOf(d)}
                </button>
                {d.state === 'added' ? (
                  <Chip tone="ok">{m.inPaper}</Chip>
                ) : d.state === 'rejected' ? (
                  <Chip tone="idle">{m.rejected}</Chip>
                ) : hasWarning(d.entry.draft) ? (
                  <Chip tone="fail">{m.warned}</Chip>
                ) : (
                  <Chip tone={status === 'look' ? 'look' : 'ok'}>{status === 'look' ? q.statusLook : q.statusOk}</Chip>
                )}
                {(acceptable(d) || d.state === 'added') && (
                  <button type="button" title={m.show} onClick={() => jumpTo(d.id)} className="shrink-0 cursor-pointer rounded-md border border-line px-1.5 py-0.5 text-[11.5px] text-ink-muted hover:border-accent hover:text-accent-ink" data-write-jump={d.no}>
                    →
                  </button>
                )}
              </div>
              {!readOnly && (
                <ChangeReview
                  draft={d}
                  busy={busy}
                  onKeep={() => usePaperChat.getState().keepChange(d.id)}
                  onUndo={() => usePaperChat.getState().undoChange(d.id)}
                  onAgain={() => void usePaperChat.getState().tryChangeAgain(d.id)}
                />
              )}
              {open === d.id && <DraftDetails draft={d} busy={busy} worksheet={worksheet} language={language} />}
            </li>
          );
        })}
      </ul>
      {clean.length > 0 && !readOnly && (
        <button
          type="button"
          onClick={() => acceptDrafts(clean.map((d) => d.id))}
          className="mt-2 cursor-pointer rounded-lg bg-ok px-3 py-1.5 text-[12.5px] font-medium text-white hover:opacity-90"
          data-write-accept-all
        >
          ✓ {m.acceptAll(clean.length)}
        </button>
      )}
    </section>
  );
}

/** One draft's checks (what was checked, in words), its versions, and Another / Harder / Easier / Ask. */
function DraftDetails({ draft, busy, worksheet, language }: { draft: ChatDraft; busy: boolean; worksheet: Worksheet; language: LanguageMode }) {
  const m = useMessages(WRITE_PANEL_MESSAGES);
  const c = useMessages(STUDIO_CHAT_MESSAGES);
  const q = useMessages(QUESTION_STUDIO_MESSAGES);
  const f = useMessages(STUDIO_FINDING_MESSAGES);
  const studio = draft.entry.draft;
  const words = (finding: Finding) => findingText(finding, f);
  const similar = (finding: Finding) => <SimilarFinding finding={finding} entry={draft.entry} worksheet={worksheet} language={language} name={q.draftN(draft.no)} />;
  const store = usePaperChat.getState();
  const live = acceptable(draft);
  const [editing, setEditing] = useState(false);
  const undoFrom = studio.made?.by === 'you' && draft.older.some((v) => v.version === studio.made?.from) ? studio.made.from : undefined;
  const small =
    'cursor-pointer rounded-lg border border-line bg-surface px-2 py-0.5 text-[11.5px] text-ink hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50';
  if (editing) {
    return (
      <div className="border-t border-line bg-surface text-[12px]" data-write-details>
        <DraftEditor
          draft={studio}
          sides={draft.entry.request.sides}
          no={draft.no}
          onCancel={() => setEditing(false)}
          onSave={async (change) => {
            await store.editDraft(draft.id, change);
            setEditing(false);
          }}
        />
      </div>
    );
  }
  return (
    <div className="border-t border-line bg-surface-sunken/50 px-3 pb-2.5 pt-2 text-[12px]" data-write-details>
      <div className="flex flex-wrap gap-1">
        <BasedOn request={draft.entry.request} />
        {CHECK_IDS.map((id) => {
          const row = studio.checks.find((each) => each.id === id);
          return row ? (
            <Chip key={id} tone={toneOf(row.state)}>
              <StateGlyph state={row.state} />
              {q[CHECK_LABEL[id]]}
            </Chip>
          ) : null;
        })}
      </div>
      <ul className="mt-1.5 flex flex-col divide-y divide-line rounded-lg border border-line bg-surface px-2.5">
        {CHECK_IDS.map((id) => {
          const row = studio.checks.find((each) => each.id === id);
          return row && row.state !== 'pass' ? <CheckLine key={id} row={row} solve={id === 'key' ? studio.solve : undefined} words={words} after={similar} /> : null;
        })}
      </ul>
      {(draft.older.length > 0 || studio.edited) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-ink-muted">
          <VersionMenu draft={draft} disabled={busy} onShow={(id) => store.showVersion(draft.id, id)} />
          {studio.edited && (
            <span data-edited-chip>
              <Chip tone="idle">{c.editedChip}</Chip>
            </span>
          )}
        </div>
      )}
      {(live || draft.state === 'rejected') && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {draft.state === 'rejected' ? (
            <button type="button" className={small} onClick={() => store.setDraftState(draft.id, 'open')}>
              {c.bringBack}
            </button>
          ) : (
            <>
              <button type="button" className={`${small} inline-flex items-center gap-1`} disabled={busy} title={q.anotherTitle} onClick={() => void store.change(draft.id, 'another')}>
                <RefreshIcon size={12} /> {q.another}
              </button>
              <button type="button" className={small} disabled={busy} onClick={() => void store.change(draft.id, 'harder')}>
                {q.harder}
              </button>
              <button type="button" className={small} disabled={busy} onClick={() => void store.change(draft.id, 'easier')}>
                {q.easier}
              </button>
              <span className="flex-1" />
              {undoFrom !== undefined && (
                <button type="button" className={small} disabled={busy} title={c.undoEditTitle(undoFrom)} onClick={() => store.undoEdit(draft.id)} data-undo-edit>
                  {c.undoEdit}
                </button>
              )}
              <button type="button" className={`${small} inline-flex items-center gap-1`} disabled={busy} title={c.editTitle} onClick={() => setEditing(true)} data-edit>
                <PencilIcon size={12} /> {c.edit}
              </button>
              <button type="button" className={`${small} inline-flex items-center gap-1`} title={m.askTitle} onClick={() => useWritePanel.getState().setAsk(draft.id)} data-ask>
                <ChatIcon size={12} /> {c.askAbout}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
