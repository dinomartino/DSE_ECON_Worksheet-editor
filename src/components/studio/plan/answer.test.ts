import '@/registry';
import { describe, expect, it } from 'vitest';
import { createMcqQuestion, createParagraphBlock, createWorksheet } from '@/model/factories';
import type { BiText, McqQuestion } from '@/model/types';
import { useWorksheetStore } from '@/store/worksheetStore';
import { studioDraft } from '@/questionStudio/fixtures';
import type { ChatDraft } from '../chat/chatTypes';
import { answerAbout, answerJob, paperBrief } from './answer';
import type { Target } from './types';

/**
 * An answer about questions, nothing changed (k-0876 step 4): the paper's own questions go to
 * the answer read a draft's question already gets, in the same shape, by their page numbers.
 */

const bi = (en: string): BiText => ({ en: en ? [{ text: en }] : [], zh: [] });

function paper() {
  const base = createMcqQuestion();
  const full: McqQuestion = {
    ...base,
    blocks: [createParagraphBlock(bi('Which of the following is a free good?'))],
    options: base.options.map((o, i) => ({ ...o, text: bi(['Air in a city', 'Bottled water', 'Rice', 'Land'][i]) })),
    answerIndex: 0,
    explanation: bi('Air has no cost of production.'),
  };
  const empty = createMcqQuestion();
  const ws = { ...createWorksheet(), questions: [full, empty] };
  useWorksheetStore.getState().replaceWorksheet(ws);
  useWorksheetStore.setState({ mode: { ...useWorksheetStore.getState().mode, language: 'en' } });
  return { full, empty };
}

const q = (id: string, number: string): Target => ({ kind: 'question', questionId: id, number });

describe('the paper\'s questions as the answer read sees them', () => {
  it('its words, options and key letter by its page number; the one asked about with its key and explanation', () => {
    const { full } = paper();
    const brief = paperBrief(full.id, 3, true)!;
    expect(brief).toMatchObject({ no: 3, stem: 'Which of the following is a free good?', options: ['Air in a city', 'Bottled water', 'Rice', 'Land'], answer: 'A', state: 'added', table: false, diagram: false });
    expect(brief.explanation).toContain('Air has no cost of production.');
    expect(paperBrief(full.id, 3, false)!.explanation).toBeUndefined();
  });

  it('an empty question is told as empty; a question no longer on the paper is left out', () => {
    const { empty } = paper();
    expect(paperBrief(empty.id, 2, true)).toMatchObject({ no: 2, stem: '', options: [], answer: '' });
    expect(paperBrief('gone', 9, true)).toBeNull();
  });

  it('several questions: the first is the one asked about; a draft under its page number; an LQ draft left out', () => {
    const { full } = paper();
    const draft: ChatDraft = { id: 'd1', no: 1, entry: { draft: studioDraft('x'), request: { keyPoint: 'C.ped' } }, older: [], state: 'open' } as unknown as ChatDraft;
    const read = answerAbout([q(full.id, '1'), { kind: 'draft', draftId: 'd1', number: '16' }, { kind: 'longDraft', draftId: 'L', number: '17' }], { drafts: [draft] })!;
    expect(read.target).toBe(1);
    expect(read.about.map((b) => b.no)).toEqual([1, 16]);
    expect(read.about[1].explanation).toBeUndefined();
    expect(answerAbout([{ kind: 'longDraft', draftId: 'L', number: '17' }], { drafts: [] })).toBeNull();
  });

  it('what it costs: the answer read as it would be sent, billed as studio.pick', () => {
    const { full } = paper();
    const job = answerJob([q(full.id, '1')], { drafts: [] }, 'why A?')!;
    expect(job.feature).toBe('studio.pick');
    expect(job.inputTokens).toBeGreaterThan(300);
    expect(job.outputTokens).toBeGreaterThan(0);
    expect(answerJob([q('gone', '1')], { drafts: [] })).toBeNull();
  });
});
