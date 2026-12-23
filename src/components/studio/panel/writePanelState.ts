import { create } from 'zustand';

/**
 * The ✦ Write panel's small shared state (k-0516 B), kept apart from its chat store so the
 * editor's toolbar and page can read it without loading the studio.
 */
export interface WritePanelState {
  /** The tab is open: the drafts are drawn on the page. */
  open: boolean;
  /** "Ask about this" from a draft on the page: the composer's draft chip. */
  ask?: string;
  /** Accepted drafts → the paper and question each became (this session), so an undo brings the draft back. */
  placed: Record<string, { paper: string; question: string; after?: string }>;
  /**
   * Changed DRQs put into their question this session (k-1058): the question before and after, as
   * text, so a ⌘Z or a redo is known by what the paper holds.
   */
  drqPuts: Array<{ drq: string; paper: string; question: string; from: number; to: number; before: string; after: string }>;
  /** A PDF print is under way: the drafts are off the page. */
  printing: boolean;
  /** Bumped by ✦ AI → Write new questions… (k-0687): the sidebar opens its ✦ Write tab. */
  openRequest: number;
  /** The last of them the sidebar answered: one made before the paper's editor is on screen (k-1038) waits for it. */
  openAnswered: number;
  /** Bumped by the chat's ✕ Close (k-0876): the sidebar goes back to the tab before ✦ Write, and steps aside where it floats. */
  closeRequest: number;
  setOpen(open: boolean): void;
  setAsk(draftId: string | undefined): void;
  requestOpen(): void;
  requestClose(): void;
}

export const useWritePanel = create<WritePanelState>((set) => ({
  open: false,
  placed: {},
  drqPuts: [],
  printing: false,
  openRequest: 0,
  openAnswered: 0,
  closeRequest: 0,
  setOpen: (open) => set({ open }),
  setAsk: (ask) => set({ ask }),
  requestOpen: () => set((s) => ({ openRequest: s.openRequest + 1 })),
  requestClose: () => set((s) => ({ closeRequest: s.closeRequest + 1 })),
}));

/** A request nobody has answered: asked while a paper was still opening. */
export const openWaiting = (): boolean => useWritePanel.getState().openRequest !== useWritePanel.getState().openAnswered;
/** The sidebar has seen every request so far. */
export const answerOpen = (): void => useWritePanel.setState((s) => (s.openAnswered === s.openRequest ? s : { openAnswered: s.openRequest }));

/**
 * Printing (PDF) takes the page as it shows: the drafts go off it first, and come back with
 * the teacher's next click or key once the print has been handed over. Returns that hand-over.
 */
export function hideGhostsForPrint(): () => void {
  if (!useWritePanel.getState().open) return () => undefined;
  useWritePanel.setState({ printing: true });
  return () => {
    if (typeof window === 'undefined') return useWritePanel.setState({ printing: false });
    const back = () => {
      window.removeEventListener('pointerdown', back, true);
      window.removeEventListener('keydown', back, true);
      useWritePanel.setState({ printing: false });
    };
    window.addEventListener('pointerdown', back, true);
    window.addEventListener('keydown', back, true);
  };
}
