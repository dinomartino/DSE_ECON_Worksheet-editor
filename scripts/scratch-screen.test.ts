import { readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { screenPicture } from '@/diagramRecreate/screen';
it('screen', () => {
  const rows = JSON.parse(readFileSync('/root/mock-corpus/recreate/k0670b-all/figures.json', 'utf8')) as Array<{ id: string; lines: never[]; words: string[]; box: { w: number; h: number } }>;
  const out: Record<string, string[]> = {};
  for (const r of rows) {
    const block = { kind: 'image', id: r.id, src: '', widthPx: 1, heightPx: 1, pictureWords: r.words, pictureLines: r.lines, naturalWidthPx: Math.round((r.box.w + 8) * 2), naturalHeightPx: Math.round((r.box.h + 8) * 2) } as never;
    const why = screenPicture(block);
    if (why) (out[why] ??= []).push(`${r.id} ${Math.round(r.box.w)}x${Math.round(r.box.h)} ${r.words.slice(0, 4).join('|')}`);
  }
  writeFileSync('/tmp/k0670c-screen.json', JSON.stringify(out, null, 1));
});
