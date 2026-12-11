import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { registerVerb, resetVerbsForTest } from '@/assist/registry';
import { resetAiRunForTest, useAiRun } from '@/assist/runStore';
import type { AiVerb } from '@/assist/types';
import { openQuestionChat, useQuestionChat } from '@/components/questionChat/chatStore';
import { lqDraftVerb } from '@/assist/verbs/lqDraft';
import { activePaperChat } from '@/components/studio/panel/paperChat';
import { useWritePanel } from '@/components/studio/panel/writePanelState';
import { createWorksheetFrom } from '@/model/newWorksheet';
import { openRewrite, useRewrite } from '@/components/rewrite/rewriteStore';
import { createMcqQuestion, createParagraphBlock, createWorksheet } from '@/model/factories';
import { useWorksheetStore } from '@/store/worksheetStore';
import { withFlow } from '@/test/fixtures';
import { watchOtherAiTools } from './oneReview';

/**
 * k-0809 (u-z9sw): one AI review at a time. A review left open in the bar (Improve wording,
 * Regenerate explanation) while a second AI tool opened on the question from a door that skips
 * the ✦ menu (⌘K, a pane's link) stacked a second pending layer over the first, and the first
 * one's marks stayed. Opening any question tool now ends the bar's review, as the ✦ menu's
 * own rows already did (a new run replaces the review).
 */
describe('watchOtherAiTools (k-0809)', () => {
  let stop: () => void = () => {};
  const wording: AiVerb = {
    id: 't.wording',
    group: 'check',
    order: 0,
    needsKey: false,
    label: () => 'Improve wording',
    available: () => ({}),
    run: async () => ({
      kind: 'findings',
      summary: '1 suggested change',
      dismissLabel: 'Discard',
      items: [{ id: 'a', tone: 'finding', where: 'Question 1', notes: [], targetKey: 'stem:q1', questionId: 'q1', action: { label: 'Accept', run: () => true } }],
    }),
  };

  beforeEach(async () => {
    resetVerbsForTest();
    resetAiRunForTest();
    const q1 = { ...createMcqQuestion(), id: 'q1', blocks: [createParagraphBlock({ en: [{ text: 'Mr Wong travels to Seoul. Which one?' }], zh: [] })] };
    useWorksheetStore.getState().replaceWorksheet(withFlow(createWorksheet(), [q1]));
    useQuestionChat.setState({ session: null });
    useRewrite.setState({ state: { phase: 'idle' } });
    registerVerb(wording);
    stop = watchOtherAiTools();
    await useAiRun.getState().startVerb('t.wording');
    expect(useAiRun.getState().phase.kind).toBe('review');
  });
  afterEach(() => {
    stop();
    resetAiRunForTest();
    useQuestionChat.setState({ session: null });
    useRewrite.setState({ state: { phase: 'idle' } });
  });

  it('Draft this question (⌘K) ends the review', () => {
    openQuestionChat('q1', 'draft');
    expect(useAiRun.getState().phase).toEqual({ kind: 'idle' });
  });

  it('Modify this question ends the review', () => {
    openQuestionChat('q1', 'modify');
    expect(useAiRun.getState().phase).toEqual({ kind: 'idle' });
  });

  it('Rewrite question ends the review', () => {
    openRewrite(['q1']);
    expect(useAiRun.getState().phase).toEqual({ kind: 'idle' });
  });

  it('Draft an LQ (a ✦ menu row since k-0827) ends the review and opens the ✦ Write chat on LQ', async () => {
    // Paper 2: the row is greyed on Paper 1.
    const paper2 = createWorksheetFrom({ documentType: 'lqMock' });
    useWorksheetStore.getState().replaceWorksheet(paper2);
    registerVerb(lqDraftVerb);
    await useAiRun.getState().startVerb('t.wording');
    expect(useAiRun.getState().phase.kind).toBe('review');
    const asked = useWritePanel.getState().openRequest;
    await useAiRun.getState().startVerb('create.lqDraft');
    // The row only opens the chat: its own "opened" bar closes on the next tick, and the wording review is gone.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(useAiRun.getState().phase).toEqual({ kind: 'idle' });
    expect(useWritePanel.getState().openRequest).toBe(asked + 1);
    expect(activePaperChat()).toMatchObject({ paper: paper2.id, settings: { kind: 'lq' } });
  });

  it('typing in a Draft that is already open, or changing its settings, leaves a later review alone', () => {
    useAiRun.getState().dismiss();
    openQuestionChat('q1', 'draft');
    return useAiRun
      .getState()
      .startVerb('t.wording')
      .then(() => {
        useQuestionChat.getState().setText('about rice');
        useQuestionChat.getState().setBrief({ level: 'harder' });
        expect(useAiRun.getState().phase.kind).toBe('review');
      });
  });

  it('after stop, nothing is watched', () => {
    stop();
    openRewrite(['q1']);
    expect(useAiRun.getState().phase.kind).toBe('review');
  });
});
