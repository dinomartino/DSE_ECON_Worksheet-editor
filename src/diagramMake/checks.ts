import { familyOf } from '@/diagramAnswer/apply';
import type { AnswerPiece } from '@/diagramAnswer/types';
import { allowedDirs } from '@/diagramAnswer/words';
import { diagramLabels, labelsIn } from '@/diagramGen/labels';
import { plainOf } from '@/diagramGen/text';
import type { Diagram } from '@/model/diagram';
import type { Finding } from './types';

/**
 * k-0654's checks that read a drawing itself, run on a model answer the diagram maker drew in
 * one call (a scene with its answer layer, plan §1): every label the answer names is on it
 * (look), and a curve the answer layer shifts moves the way the answer says (red).
 */
export function checkDrawnAnswer(diagram: Diagram, pieces: readonly AnswerPiece[]): Finding[] {
  const out: Finding[] = [];
  const printed = diagramLabels(diagram);
  const missing = [...new Set(pieces.flatMap((p) => labelsIn(p.text)))].filter((key) => !printed.has(key));
  if (missing.length) out.push({ level: 'look', from: 'make', code: 'labelMissing', vars: { names: missing.join(', ') } });
  for (const curve of diagram.curves) {
    if (!curve.answer || curve.derive?.kind !== 'shift') continue;
    const by = curve.derive.by;
    const source = diagram.curves.find((c) => c.id === (curve.derive as { of: string }).of);
    if (!source) continue;
    const family = familyOf(source);
    if (!family) continue;
    const dir = Math.abs(by.x) >= Math.abs(by.y) ? (by.x > 0 ? 'right' : 'left') : by.y > 0 ? 'up' : 'down';
    const name = plainOf(source.label).trim();
    for (const piece of pieces) {
      const allowed = allowedDirs(piece.text, family, name);
      if (allowed && !allowed.has(dir)) {
        out.push({ level: 'error', from: 'make', code: 'direction', vars: { name, dir, sentence: piece.text } });
        break;
      }
    }
  }
  return out;
}
