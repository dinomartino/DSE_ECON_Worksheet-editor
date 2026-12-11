import type { Messages } from '@/i18n/catalogue';
import type { McpChange } from '@/mcp/types';
import type { MCP_MESSAGES } from './messages';

type M = Messages<typeof MCP_MESSAGES>;

/** "Q5", "Q5–Q7" for a run, else "3 questions". */
function which(numbers: readonly number[], m: M): string {
  const sorted = [...numbers].sort((a, b) => a - b);
  if (sorted.length === 1) return m.questionRef(sorted[0]!);
  const run = sorted.every((n, i) => i === 0 || n === sorted[i - 1]! + 1);
  if (run && sorted.length > 1) return m.questionRange(sorted[0]!, sorted.at(-1)!);
  return m.questionsCount(sorted.length);
}

/** The editor's line for a change the teacher's AI app made (k-0759); Undo rides beside it. */
export function changeNotice(change: McpChange, name: string, m: M): string {
  switch (change.kind) {
    case 'added':
      return m.addedNotice(name, which(change.numbers, m));
    case 'edited': {
      const q = change.number !== undefined ? m.questionRef(change.number) : '';
      const where = [q, change.place].filter(Boolean).join(' ') || m.aText;
      return m.editedNotice(name, where);
    }
    case 'topics':
      return m.topicsNotice(name, m.questionRef(change.number));
    case 'scope':
      return m.scopeNotice(name);
    case 'coverage':
      return m.coverageNotice(name, change.hit, change.of);
    case 'diagrams':
      return m.diagramsNotice(name, m.questionRef(change.number), change.count);
    case 'opened':
      return m.openedNotice(name, change.title);
    case 'created':
      return m.createdNotice(name, change.title);
  }
}
