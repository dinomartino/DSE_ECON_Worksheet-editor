/**
 * A teacher's production-stages chart (k-0873, from their troubleshooting export), ids and
 * all: the ✦ AI drew it with "X" and "Y" over their arrows, both sides of each label "X"
 * (`diagramGen/text.ts:phrase` copies a blank side). Over a pair of opposite arrows the
 * upper slot sat beside the return arrow, so the teacher moved each letter under its arrow
 * by hand and deleted the upper one, on an English paper.
 */
import type { Diagram, FlowArrow } from '@/model/diagram';
import { bi } from '@/model/text';
import type { BiText } from '@/model/types';
import { chart } from './flowFixtures';

const node = (id: string, text: string, col: number, row: number) => ({ id, label: bi(text, text), col, row });
const link = (id: string, from: string, to: string, extra: Partial<FlowArrow> = {}): FlowArrow => ({ id, from, to, ...extra });

export const X_ARROW = 'tbCwY3Q7P3';
export const Y_ARROW = 'bqFA4KWpxu';

/** The chart with each lettered arrow's two slots as given. */
export function k0873Chart(x: Pick<FlowArrow, 'label' | 'labelBelow'>, y: Pick<FlowArrow, 'label' | 'labelBelow'>): Diagram {
  return chart({
    layout: 'grid',
    nodes: [
      node('nYXxBaqOlL', 'Households', 1, 0),
      node('B-1sK0g3iB', 'Primary Production', 1, 1),
      node('xyH09gdNEx', 'Secondary Production', 0, 2),
      node('0OI5klAgx6', 'Tertiary Production', 2, 2),
    ],
    arrows: [
      link('5NHqI_jThF', 'B-1sK0g3iB', 'nYXxBaqOlL'),
      link('ruMhEizprv', 'xyH09gdNEx', 'nYXxBaqOlL'),
      link('Bf0RQNo4IX', '0OI5klAgx6', 'nYXxBaqOlL'),
      link(X_ARROW, 'B-1sK0g3iB', 'xyH09gdNEx', x),
      link('ovCjfAd0Zz', 'xyH09gdNEx', 'B-1sK0g3iB'),
      link('gsAX4CiUEG', 'B-1sK0g3iB', '0OI5klAgx6'),
      link('WzCO_G2KT8', '0OI5klAgx6', 'B-1sK0g3iB'),
      link(Y_ARROW, 'xyH09gdNEx', '0OI5klAgx6', y),
      link('hTBDTxSPUE', '0OI5klAgx6', 'xyH09gdNEx'),
    ],
  });
}

const letter = (text: string): BiText => bi(text, text);

/** As the ✦ AI drew it: "X" and "Y" in the upper slot, both sides. */
export const k0873AsDrawn = (): Diagram => k0873Chart({ label: letter('X') }, { label: letter('Y') });

/** As the teacher's file holds it: English moved below, the 中文 "X" left above. */
export const k0873AsSaved = (): Diagram =>
  k0873Chart(
    { label: { en: [], zh: [{ text: 'X' }] }, labelBelow: { en: [{ text: 'X' }], zh: [] } },
    { label: { en: [], zh: [{ text: 'Y' }] }, labelBelow: { en: [{ text: 'Y' }], zh: [] } },
  );
