'use client';

import type { Worksheet } from '@/model/types';
import { useEffect, useRef, useState } from 'react';
import { computeNumbering } from '@/model/numbering';
import { useWorksheetStore } from '@/store/worksheetStore';
import { BankTab } from '@/components/bank/BankTab';
import { BankTabSwitch } from '@/components/pastpapers/BankTabSwitch';
import { useBankSession } from '@/components/bank/bankSession';
import { WritePanel } from '@/components/studio/panel/WritePanel';
import { WRITE_PANEL_MESSAGES } from '@/components/studio/panel/panel.messages';
import { answerOpen, openWaiting, useWritePanel } from '@/components/studio/panel/writePanelState';
import { useStudioTrial } from '@/questionStudio/trial';
import { paneSessionFor, useQuestionChat } from '@/components/questionChat/chatStore';
import { rewriteHere, useRewrite } from '@/components/rewrite/rewriteStore';
import { useQuickRun } from '@/components/studio/panel/quickVerbs';
import { Inspector } from './Inspector';
import { usePressedClick } from './pressedClick';
import { AnswerKeyLayoutPanel } from './AnswerKeyLayoutPanel';
import { ANSWER_KEY_LAYOUT_MESSAGES } from './AnswerKeyLayoutPanel.messages';
import type { PageComposition } from '@/components/preview/pagination';
import { Outline } from './Outline';
import { useMessages } from '@/i18n/language';
import { ViewLanguageProvider } from '@/settings/paperLanguage';
import { SIDE_PANEL_MESSAGES, SIDEBAR_MESSAGES } from './shell.messages';
import { ChevronRightIcon } from '@/components/ui/icons';
import { LAYOUT_KIND_MESSAGES } from './layoutKind.messages';

/**
 * The right sidebar: one panel, one thing at a time. **Content** is the outline,
 * **Edit** is the selection; each gets the full column height. Once-per-document
 * settings live in `DocumentSettings`. The tab follows the selection — selecting a
 * question *is* the request to edit it; closing the editor returns to Content.
 * **題庫 Bank** is sticky: while it is open a selection only moves the insert anchor;
 * leaving is a click on Content or Edit.
 *
 * In the Marking scheme view the third tab is **Layout 版面** instead of the bank (nothing
 * is inserted into a key): the key's style and switches. A tab of its own, not Edit's
 * empty state, because a click on the key selects a question and Edit must then show
 * that question's answers and scheme; layout stays one click away. Entering the view
 * opens it; leaving returns to Content.
 */

type Tab = 'content' | 'edit' | 'bank' | 'layout' | 'write';

export function Sidebar({
  pages,
  onOpenSettings,
  onOpenDocument,
  onHide,
  onReveal,
  onStepAside,
}: {
  /**
   * How the flow landed on sheets, from the paginator. Passed through rather than read
   * from the store because a page is *measured*, not modelled — it is transient view
   * state, and putting it in the undo-tracked document would make repagination an edit.
   */
  pages: PageComposition[];
  onOpenSettings: () => void;
  /** Open another worksheet in the editor (the 題庫 tab's Arrange → New worksheet, u-jwar). */
  onOpenDocument?: (worksheet: Worksheet) => void;
  /** Hide the panel (u-tctp): its column collapses to a strip, or it closes over the page. */
  onHide?: () => void;
  /**
   * Show the panel: called when a request opens one of its tabs (From 題庫…, ✦ Write,
   * Draft / Modify this question), so a closed panel does not take the request out of sight.
   * Not called when the tab merely follows the page's selection.
   */
  onReveal?: () => void;
  /**
   * Close the panel only where it floats over the page (Split View, iPhone): a ✦ Write quick
   * button that runs a whole ✦ AI tool (New explanation, Improve wording; k-0827 step 5) puts
   * its cards by the page's text, which the floating panel would cover.
   */
  onStepAside?: () => void;
}) {
  const revealRef = useRef(onReveal);
  const stepAsideRef = useRef(onStepAside);
  useEffect(() => {
    revealRef.current = onReveal;
    stepAsideRef.current = onStepAside;
  }, [onReveal, onStepAside]);
  const reveal = () => revealRef.current?.();
  // A press on a panel control clicks it even if the panel moved under the pointer (k-0478).
  const asideRef = useRef<HTMLElement>(null);
  usePressedClick(asideRef);
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const language = useWorksheetStore((s) => s.mode.language);
  const selectedQuestionId = useWorksheetStore((s) => s.selectedQuestionId);
  const selectedElementId = useWorksheetStore((s) => s.selectedElementId);
  const numbering = computeNumbering(worksheet);
  const m = useMessages(SIDEBAR_MESSAGES);
  const pm = useMessages(SIDE_PANEL_MESSAGES);
  const kinds = useMessages(LAYOUT_KIND_MESSAGES);

  const keyView = useWorksheetStore((s) => s.documentView === 'answerKey');
  const lm = useMessages(ANSWER_KEY_LAYOUT_MESSAGES);
  const wm = useMessages(WRITE_PANEL_MESSAGES);
  // ✦ Write (k-0516 B): the Question studio's chat for this paper, where the studio is shown
  // (a develop build; `trial.ts`). Not in the Marking scheme view: drafts go into the paper.
  // Draft / Modify this question (u-cq0j, k-0808) live there too, wherever they were opened from.
  const questionHere = useQuestionChat((s) => paneSessionFor(s.session, worksheet.id) !== null);
  // Rewrite selected questions runs in the ✦ Write chat too (k-0827 step 4).
  const rewriting = useRewrite((s) => rewriteHere(s, worksheet.id));
  const chatHere = questionHere || rewriting;
  const writeOn = (useStudioTrial() && !keyView) || chatHere;
  const [tab, setTab] = useState<Tab>(() => (keyView ? 'layout' : openWaiting() ? 'write' : 'content'));
  const tabOrder: readonly Tab[] = ['content', 'edit', keyView ? 'layout' : 'bank', ...(writeOn ? (['write'] as const) : [])];
  const shown: Tab = tab === 'write' && !writeOn ? 'content' : tab;

  // The view's own tab follows the view: opened on entering it, closed on leaving.
  const lastKeyView = useRef(keyView);
  useEffect(() => {
    if (keyView === lastKeyView.current) return;
    lastKeyView.current = keyView;
    setTab((current) => (keyView ? 'layout' : current === 'layout' ? 'content' : current));
  }, [keyView]);

  // Every layout kind has a panel now (§ the sidebar is an inspector), so any
  // selected element pulls the tab over — the panel's contract is learnable only if
  // it never dead-ends: whatever you select, Edit describes it.
  const panelElement = worksheet.layout.find((element) => element.id === selectedElementId);
  const panelElementId = panelElement?.id;

  // Follow the selection. Tracked against the previous id rather than firing on every
  // render, so a user who deliberately clicks back to Content while a question is still
  // selected is not yanked to Edit again on the next keystroke.
  const selectionKey = selectedQuestionId ?? panelElementId;
  const lastSelection = useRef(selectionKey);
  useEffect(() => {
    if (selectionKey === lastSelection.current) return;
    lastSelection.current = selectionKey;
    // The bank tab stays put: a click on the page is where the next insert lands. In the
    // Marking scheme view a cleared selection returns to Layout, the view's resting place.
    setTab((current) =>
      current === 'bank' || current === 'write' ? current : selectionKey ? 'edit' : lastKeyView.current ? 'layout' : 'content',
    );
  }, [selectionKey]);

  // ✦ AI → Write new questions… (k-0687): the same kind of event, for the ✦ Write tab. One made
  // while this paper was opening (a DRQ from news, k-1038) is answered as the panel arrives.
  useEffect(() => {
    if (openWaiting() && !lastKeyView.current) reveal();
    answerOpen();
    return useWritePanel.subscribe((state, previous) => {
      if (state.openRequest === previous.openRequest) return;
      answerOpen();
      if (lastKeyView.current) return;
      setTab('write');
      reveal();
    });
  }, []);

  // The chat's ✕ Close (k-0876): back to the tab it was opened from, and out of the way where the
  // panel floats over the page. The chat itself stays as it is.
  const beforeWrite = useRef<Tab>('content');
  useEffect(() => {
    if (shown !== 'write') beforeWrite.current = shown;
  }, [shown]);
  useEffect(
    () =>
      useWritePanel.subscribe((state, previous) => {
        if (state.closeRequest !== previous.closeRequest) {
          setTab(beforeWrite.current);
          stepAsideRef.current?.();
        }
      }),
    [],
  );

  // ✦ AI → Draft / Modify this question… (u-cq0j, k-0808) and Rewrite selected questions… (k-0827
  // step 4): the ✦ Write chat opens on them, in any view. The chip's ✕ gives it back to ＋ New in
  // the same chat, so the tab stays.
  useEffect(() => {
    const open = () => {
      setTab('write');
      reveal();
    };
    const offs = [
      useQuestionChat.subscribe((state, previous) => {
        if (state.paneOpens !== previous.paneOpens && state.session) open();
      }),
      useRewrite.subscribe((state, previous) => {
        if (state.opens !== previous.opens && state.state.phase !== 'idle') open();
      }),
    ];
    return () => offs.forEach((off) => off());
  }, []);

  // A quick button's ✦ AI tool started: its cards are on the page (`quickVerbs.ts`).
  useEffect(
    () =>
      useQuickRun.subscribe((state, previous) => {
        if (state.runs !== previous.runs) stepAsideRef.current?.();
      }),
    [],
  );

  // "From 題庫…" (the add rail, the empty page): an event, subscribed rather than rendered.
  useEffect(
    () =>
      useBankSession.subscribe((state, previous) => {
        if (state.openRequest !== previous.openRequest && !lastKeyView.current) {
          setTab('bank');
          reveal();
        }
      }),
    [],
  );

  const selected = worksheet.questions.find((question) => question.id === selectedQuestionId);

  const totalQuestions = worksheet.questions.length;

  const editLabel = selected
    ? m.question(String(numbering.byQuestionId.get(selected.id)?.number ?? ''))
    : panelElement
      ? kinds[panelElement.kind]
      : m.edit;

  const tabs: Array<{ id: Tab; label: string; count?: number; title?: string }> = [
    { id: 'content', label: m.content, count: totalQuestions },
    { id: 'edit', label: editLabel },
    keyView ? { id: 'layout', label: lm.tab } : { id: 'bank', label: m.bank },
    ...(writeOn ? [{ id: 'write' as const, label: `✦ ${wm.tab}`, title: wm.tabTitle }] : []),
  ];

  return (
    <aside
      ref={asideRef}
      // The width is its holder's (`EditorApp`): 400 px as a column, less over a phone (u-tctp).
      className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden border-l border-line bg-surface">
      {/* Two tabs in the toolbar's own dialect: words with a short accent underline
          naming the active one — no icons, no count chip, one control language. The
          underline is one bar that slides between the halves, so the selection travels
          rather than blinking from tab to tab. */}
      <div className="flex shrink-0 items-stretch border-b border-line">
      <div role="tablist" aria-label={m.sidebar} className="relative flex min-w-0 flex-1 px-2">
        {tabs.map((entry) => {
          const active = shown === entry.id;
          const dim = entry.id === 'edit' && !selected && !panelElementId;
          return (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={active}
              title={entry.title}
              data-sidebar-tab={entry.id}
              onClick={() => setTab(entry.id)}
              className={`relative flex flex-1 cursor-pointer items-center justify-center gap-1 px-3 py-2.5 text-[13px] font-medium transition-[color,opacity] duration-150 ease-out-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${
                active ? 'text-ink' : 'text-ink-muted hover:text-ink'
              } ${dim && !active ? 'opacity-(--dim-opacity)' : ''}`}
            >
              <span className="truncate">{entry.label}</span>
              {entry.count !== undefined && (
                <span className="text-[11px] tabular-nums text-ink-subtle">{entry.count}</span>
              )}
            </button>
          );
        })}
        {/* One tab's width (the tablist's `px-2` taken off, divided by three), inset like
            the old per-tab bar; each 100% of translation moves it exactly one tab over. */}
        <span
          aria-hidden
          style={{ transform: `translateX(${Math.max(0, tabOrder.indexOf(shown)) * 100}%)`, width: `calc((100% - 1rem) / ${tabOrder.length})` }}
          className="pointer-events-none absolute bottom-0 left-2 px-4 transition-transform duration-200 ease-out-soft"
        >
          <span className="block h-0.5 rounded-full bg-accent" />
        </span>
      </div>
      {/* Hide the panel (u-tctp): the page gets its width; the strip it leaves shows it again. */}
      {onHide && (
        <button
          type="button"
          aria-label={pm.hide}
          title={pm.hide}
          data-side-panel-hide
          onClick={onHide}
          className="flex w-8 shrink-0 cursor-pointer items-center justify-center text-ink-muted transition-[background-color,color,scale] duration-150 ease-out-soft hover:bg-surface-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent active:scale-[0.97] pointer-coarse:w-11"
        >
          <ChevronRightIcon size={14} />
        </button>
      )}
      </div>

      {/* One region, full height. Both panels are mounted-on-demand rather than hidden,
          so the outline's scroll position is not silently preserved against a document
          that changed underneath it while the editor was showing. Keyed by tab so the
          incoming panel fades in. Opacity only: a lingering transform here would become
          the containing block for the fixed popovers and canvases the panels open. */}
      {/* Topic names in the panels follow the document's language (`useViewLanguage`). */}
      <ViewLanguageProvider value={language}>
        <div key={shown} className="flex min-h-0 flex-1 animate-fade-in flex-col">
          {shown === 'content' ? (
            <Outline numbering={numbering} pages={pages} onOpenSettings={onOpenSettings} />
          ) : shown === 'layout' ? (
            <AnswerKeyLayoutPanel />
          ) : shown === 'bank' ? (
            <BankTabSwitch mine={<BankTab />} onNewWorksheet={onOpenDocument} />
          ) : shown === 'write' ? (
            <WritePanel />
          ) : (
            <Inspector numbering={numbering} onShowContent={() => setTab('content')} />
          )}
        </div>
      </ViewLanguageProvider>
    </aside>
  );
}
