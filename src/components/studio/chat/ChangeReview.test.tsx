import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { UiLanguageOverride } from '@/i18n/language';
import { INVENTED, REQUEST, studioDraft } from '@/questionStudio/fixtures';
import type { Refinement, StudioDraft } from '@/questionStudio/types';
import { ChangeReview } from './ChangeReview';
import type { ChatDraft } from './chatTypes';

/** k-0964 C: the review on a changed draft's card (PROPOSAL.md mock 3), in English and 中文. */

const A = INVENTED[0];
const noop = () => undefined;
const ASK: Refinement = { kind: 'change', text: 'rethink option D', parts: ['options'], options: [3] };
const v1: StudioDraft = { ...studioDraft('v1'), version: 1, made: { by: 'ai', how: 'write', at: '' } };
const v2 = (over: Partial<StudioDraft['draft']>, made: Partial<NonNullable<StudioDraft['made']>> = {}): StudioDraft => ({
  ...studioDraft('v2'),
  draft: { ...v1.draft, ...over },
  version: 2,
  made: { by: 'ai', how: 'change', at: '', from: 1, ask: ASK, ...made },
});
const draftOf = (shown: StudioDraft, state: ChatDraft['state'] = 'open'): ChatDraft => ({ id: 'x', no: 1, entry: { draft: shown, request: { ...REQUEST, sides: ['en'] } }, older: [v1], state, turnId: 't' });
const html = (draft: ChatDraft, lang: 'en' | 'zh-HK' = 'en') =>
  renderToStaticMarkup(
    <UiLanguageOverride.Provider value={lang}>
      <ChangeReview draft={draft} busy={false} onKeep={noop} onUndo={noop} onAgain={noop} />
    </UiLanguageOverride.Provider>,
  );
const newD = { en: 'perfectly elastic because nobody buys it', zh: '' };

describe('the change review on a draft card', () => {
  it('shows only what changed, struck and marked; what stayed; Keep / Undo / Try again; never printed', () => {
    const out = html(draftOf(v2({ options: [...A.options.slice(0, 3), newD] })));
    expect(out).toContain('data-change-review');
    expect(out).toContain('data-print-hide');
    expect(out).toContain('Changed option D.');
    expect(out).toMatch(/<del[^>]*>[^<]*inelastic/);
    expect(out).toMatch(/<ins[^>]*>[^<]*because nobody buys it/);
    expect(out).toContain(`Unchanged: the stem · options A–C · key ${'ABCD'[A.answer]} · the explanation`);
    expect(out).not.toContain('data-review-not-asked');
    for (const button of ['data-review-keep', 'data-review-undo', 'data-review-again']) expect(out).toContain(button);
    expect(out).toContain('Show version 1 again');
  });

  it('names what moved though it was not asked for', () => {
    const out = html(draftOf(v2({ stem: { en: `In Hong Kong, ${A.stem.en}`, zh: '' }, options: [...A.options.slice(0, 3), newD] })));
    expect(out).toContain('Also changed, though you did not ask: the stem.');
  });

  it('in 中文', () => {
    const out = html(draftOf(v2({ stem: { en: `In Hong Kong, ${A.stem.en}`, zh: '' }, options: [...A.options.slice(0, 3), newD] })), 'zh-HK');
    expect(out).toContain('已修改題幹及選項 D。');
    expect(out).toContain('另外也改了（你沒有要求）：題幹。');
    expect(out).toContain('未改：選項 A–C · 答案');
    expect(out).toContain('保留');
    expect(out).toContain('再試');
  });

  it('nothing once reviewed, for a change with no ask (Harder), an edit by the teacher, or a draft in the paper', () => {
    expect(html(draftOf(v2({ options: [...A.options.slice(0, 3), newD] }, { reviewed: true })))).toBe('');
    expect(html(draftOf(v2({}, { how: 'harder', ask: undefined })))).toBe('');
    expect(html(draftOf({ ...v2({}), made: { by: 'you', at: '', from: 1 } }))).toBe('');
    expect(html(draftOf(v2({ options: [...A.options.slice(0, 3), newD] }), 'added'))).toBe('');
  });
});
