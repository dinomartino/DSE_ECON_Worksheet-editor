import { describe, expect, it } from 'vitest';
import { dragHandles, type DiagramHandle } from '@/model/diagramDraw';
import { createDiagramBlock } from '@/model/factories';
import { bi } from '@/model/text';
import type { DiagramBlock } from '@/model/types';
import { createCanvasDrag, dragRun, nudgeRun, type Held } from './canvasDrag';

const same = (a: DiagramBlock, b: DiagramBlock) => JSON.stringify(a) === JSON.stringify(b);
const figure = (): DiagramBlock => {
  const block = createDiagramBlock('supply-demand');
  const curves = block.diagram.curves.map((c, i) => (i === 0 ? { ...c, label: bi('S', 'S') } : c));
  return { ...block, diagram: { ...block.diagram, curves } };
};

/** A canvas's owner, counting what it is asked to save, and what the canvas draws meanwhile. */
function canvas(start = figure()) {
  const saved: DiagramBlock[] = [];
  const drawn: Array<DiagramBlock | null> = [];
  const drag = createCanvasDrag<DiagramBlock>((held: Held<DiagramBlock> | null) => drawn.push(held?.now ?? null));
  const label: DiagramHandle = { kind: 'curveLabel', curveId: start.diagram.curves[0].id };
  const from = { x: 0.8, y: 0.8 };
  const to = (step: number) => {
    const diagram = dragHandles(start.diagram, [label], from, { x: 0.8 - step * 0.02, y: 0.8 });
    drag.move({ ...start, diagram });
  };
  const release = (current = start) => {
    const next = drag.release(current, same);
    if (next) saved.push(next);
  };
  return { start, drag, to, release, saved, drawn };
}

describe('a drag on a drawing canvas', () => {
  it('draws every step but saves once, where it was let go', () => {
    const { start, drag, to, release, saved, drawn } = canvas();
    drag.begin(start);
    for (let step = 1; step <= 10; step += 1) to(step);
    expect(drawn).toHaveLength(10);
    expect(new Set(drawn.map((block) => JSON.stringify(block))).size).toBe(10);
    expect(saved).toEqual([]);
    release();
    expect(saved).toEqual([drawn[9]]);
    expect(saved[0].diagram.curves[0].labelOffset).toBeDefined();
    expect(drawn.at(-1)).toBeNull();
  });

  it('saves nothing when it is cancelled, changes nothing, or its figure changed meanwhile', () => {
    const cancelled = canvas();
    cancelled.drag.begin(cancelled.start);
    cancelled.to(3);
    cancelled.drag.cancel();
    cancelled.to(4);
    cancelled.release();
    expect(cancelled.saved).toEqual([]);
    expect(cancelled.drawn).toHaveLength(2);
    expect(cancelled.drawn[1]).toBeNull();

    const back = canvas();
    back.drag.begin(back.start);
    back.to(3);
    back.drag.move({ ...back.start });
    back.release();
    expect(back.saved).toEqual([]);

    const undone = canvas();
    undone.drag.begin(undone.start);
    undone.to(3);
    undone.release({ ...undone.start, widthPx: 1 });
    expect(undone.saved).toEqual([]);
  });

  it('gives each drag its own run, and one selection’s nudges the same one', () => {
    const s: DiagramHandle = { kind: 'curve', curveId: 's' };
    const d: DiagramHandle = { kind: 'curve', curveId: 'd' };
    expect(dragRun('1')).not.toBe(dragRun('2'));
    expect(nudgeRun('b', [s])).toBe(nudgeRun('b', [{ ...s }]));
    expect(nudgeRun('b', [s])).not.toBe(nudgeRun('b', [d]));
    expect(nudgeRun('b', [s])).not.toBe(nudgeRun('c', [s]));
  });
});
