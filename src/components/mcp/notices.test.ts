import type { SavedCoverageReport } from '@/model/types';
import { describe, expect, it } from 'vitest';
import { resolveMessages } from '@/i18n/catalogue';
import { MCP_MESSAGES } from './messages';
import { changeNotice } from './notices';

const en = resolveMessages(MCP_MESSAGES, 'en');
const zh = resolveMessages(MCP_MESSAGES, 'zh-HK');

describe('changeNotice', () => {
  it('says what the AI app did, in the interface language', () => {
    expect(changeNotice({ kind: 'added', numbers: [12] }, 'Claude', en)).toBe('Claude added Q12.');
    expect(changeNotice({ kind: 'added', numbers: [6, 5, 7] }, 'Claude', en)).toBe('Claude added Q5–Q7.');
    expect(changeNotice({ kind: 'added', numbers: [2, 9] }, 'Codex', en)).toBe('Codex added 2 questions.');
    expect(changeNotice({ kind: 'edited', number: 3, place: '(b)' }, 'Claude', en)).toBe('Claude changed Q3 (b).');
    expect(changeNotice({ kind: 'edited' }, 'Claude', en)).toBe('Claude changed a text.');
    expect(changeNotice({ kind: 'topics', number: 4 }, 'Antigravity', en)).toBe('Antigravity changed the topics of Q4.');
    expect(changeNotice({ kind: 'scope' }, 'Claude', en)).toBe("Claude changed the paper's topic scope.");
    expect(changeNotice({ kind: 'added', numbers: [5, 6] }, 'Claude', zh)).toBe('Claude 加入了第 5–6 題。');
  });

  it('a kept coverage check says its headline', () => {
    const record = {} as SavedCoverageReport;
    expect(changeNotice({ kind: 'coverage', record, hit: 31, of: 49 }, 'Codex', en)).toBe(
      'Codex saved a syllabus coverage check: 31 of 49 key points tested.',
    );
    expect(changeNotice({ kind: 'coverage', record, hit: 31, of: 49 }, 'Codex', zh)).toBe('Codex 儲存了課程覆蓋檢查：涵蓋 49 個重點中的 31 個。');
  });
});
