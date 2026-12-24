import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { drqQuestion } from '@/drqDraft';
import { UiLanguageOverride } from '@/i18n/language';
import { rowsOf } from '@/library/indexer';
import { docWith } from '@/library/testKit';
import { drqPartsOf } from '@/model/drqParts';
import type { UiLanguage } from '@/settings/language';
import { ferryDraft } from '@/test/drqFixture';
import { DRQ_PARTS_MESSAGES as M } from './parts.messages';
import { DrqInserts, PartsToTake } from './PartsToTake';
import { drqPartsOfRow } from './rowParts';

/** Whole DRQ or some of its parts (k-1078 step 5, u-055m), on the made-up ferry DRQ. */

const drq = drqQuestion(ferryDraft(), { answerSpace: false });
const parts = drqPartsOf(drq);
const key = (letter: string) => parts.find((p) => p.letter === letter)!.key;
const html = (node: React.ReactNode, ui: UiLanguage = 'en') => renderToStaticMarkup(<UiLanguageOverride.Provider value={ui}>{node}</UiLanguageOverride.Provider>);
const line = (letters: string[], ui: UiLanguage = 'en', held: string[] = []) =>
  html(<PartsToTake parts={parts} taken={letters.map(key)} held={held.map(key)} question={drq} onTaken={() => {}}><b>go</b></PartsToTake>, ui);

describe('the parts to take', () => {
  it('say which Sources come along, that they keep their letters, and what the part will print as', () => {
    expect(line(['c'])).toContain(`${M.comesWith.en('C', false)} ${M.printsAs.en('(c)', '(a)')}`);
    expect(line(['a', 'b'])).toContain(M.comesWith.en('A, B', true));
    expect(line(['a', 'b'])).not.toContain('will print as');
    expect(line(['b'], 'zh-HK')).toContain(`${M.comesWith.zh('A、B', true)} ${M.printsAs.zh('(b)', '(a)')}`);
  });

  it('nothing ticked offers nothing to do; every part is the whole, so nothing is left out to say', () => {
    expect(line([])).not.toContain('go');
    expect(line(['a', 'b', 'c', 'd', 'e'])).not.toContain('data-drq-parts-with');
  });

  it('a part the paper has cannot be ticked, and the line counts it', () => {
    const seen = line([], 'en', ['c']);
    expect(seen).toContain('data-drq-parts-held="c"');
    expect(seen).toContain('1 of 5 parts in this paper');
    expect(seen.match(/disabled=""/g)).toHaveLength(1);
  });

  it('a question with nothing to choose shows only the whole', () => {
    expect(html(<PartsToTake parts={parts.slice(0, 1)} taken={[]} onTaken={() => {}} />)).toBe('');
    const both = html(<DrqInserts parts={parts} onInsert={() => {}} />, 'zh-HK');
    expect(both).toContain(M.whole.zh);
    expect(both).toContain('選取分題');
    expect(both).not.toContain('data-drq-insert-parts');
  });
});

describe('the parts of a row in 題庫', () => {
  const [row] = rowsOf(docWith([drq]));

  it('are the question\'s own, read off the index', () => {
    expect(drqPartsOfRow(row, true)).toEqual(parts);
    const nested = { ...drq, parts: drq.parts.map((p, i) => (i === 1 ? { ...p, blocks: [], marks: undefined, subParts: [{ id: 's1', blocks: [], marks: 1 }, { id: 's2', blocks: [], marks: 3 }] } : p)) };
    const [two] = rowsOf(docWith([nested]));
    expect(drqPartsOfRow(two, true)).toEqual(drqPartsOf(nested));
  });

  it('none in a release build, for another question, or a row of another shape', () => {
    expect(drqPartsOfRow(row, false)).toEqual([]);
    expect(drqPartsOfRow({ ...row, drqParts: undefined }, true)).toEqual([]);
    expect(drqPartsOfRow({ ...row, partMarks: undefined }, true)).toEqual([]);
    expect(drqPartsOfRow({ ...row, slots: undefined }, true)).toEqual([]);
  });
});
