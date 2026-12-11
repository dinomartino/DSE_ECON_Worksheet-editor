import { noteText } from '@/components/diagramAnswer/DrawAnswerDialog';
import type { DRAW_ANSWER_MESSAGES } from '@/components/diagramAnswer/messages';
import { issueText } from '@/components/diagramRecreate/RecreateDialog';
import type { RECREATE_MESSAGES } from '@/components/diagramRecreate/messages';
import type { Finding, Skip } from '@/diagramMake/types';
import type { Messages, Side } from '@/i18n/catalogue';
import type { MAKE_MESSAGES } from './messages';

type M = Messages<typeof MAKE_MESSAGES>;

/** A finding in the teacher's words (the dialog), or in English for the AI app (add_diagrams). */
export function findingText(f: Finding, m: M, side: Side, rm: Messages<typeof RECREATE_MESSAGES>, dm: Messages<typeof DRAW_ANSWER_MESSAGES>): string {
  switch (f.from) {
    case 'recreate':
      return issueText(f.issue, rm, side);
    case 'answer':
      return noteText(f.note, dm, side);
    case 'diagram':
      // The diagram maker's checks speak English (for the model): the English interface adds it.
      return side === 'en' ? `${m.drawingCheck} (${f.issue.text})` : m.drawingCheck;
    case 'make':
      if (f.code === 'drawnWhole') return m.drawnWhole;
      if (f.code === 'noLayer') return m.noLayer;
      if (f.code === 'completed') return m.completed;
      if (f.code === 'offLras') return m.offLras;
      if (f.code === 'labelTwice') return m.labelTwice(f.vars?.names ?? '');
      if (f.code === 'labelMissing') return m.labelMissing(f.vars?.names ?? '');
      if (f.code === 'direction') return m.direction(f.vars?.name ?? '', f.vars?.sentence ?? '');
      return m.drawingCheck;
  }
}

/** Why the reading left something alone. */
export const skipReason = (s: Skip, m: M): string =>
  s.reason === 'hasModel' ? m.skipHasModel : s.reason === 'noAnswer' ? m.skipNoAnswer : s.reason === 'severalFigures' ? m.skipSeveral : s.reason === 'notDiagram' ? m.skipNotDiagram : s.reason === 'blankAxes' ? m.skipBlankAxes : m.skipRefused;
