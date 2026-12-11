// stub: an act that is not built yet (timeline.mjs `module: 'stub'`). Its COPY as a stack of lines on
// cream, an eyebrow naming the act and the cut, so a render of the whole film shows the real timing and
// the real words of every act that has no footage or choreography yet. Sans type on purpose: the
// doctor's headline rules (serif presets, 2 s of full visibility) are for the finished scenes.
// Works in both cuts (ctx.W × ctx.H is the cut's design space).
import { h, show, C, FONT } from '../lib/dom.js';
import { block } from '../lib/type.js';
import { outSoft, prog } from '../lib/ease.js';

const scene = {
  setup(ctx) {
    h('div', { style: { position: 'absolute', inset: 0, background: C.cream } }, ctx.el);
    const cx = ctx.portrait ? 486 : ctx.W / 2; // the Reels' live width is x 65..907
    const w = ctx.portrait ? 800 : 1560;
    const keys = Object.keys(ctx.copy);
    const size = ctx.portrait ? 56 : 64;
    const blocks = keys.map((k) => block(ctx.el, {
      ...ctx.copy[k], x: cx, y: 0, w, maxLines: 3, size, face: 'sans', weight: 500, tracking: -0.01, lh: 1.15, preset: 'stub', zhSize: Math.round(size * 0.6),
    }));
    const gap = 40;
    const total = blocks.reduce((s, b) => s + b.height, 0) + gap * Math.max(0, blocks.length - 1);
    let y = ctx.H / 2 - total / 2;
    for (const b of blocks) {
      b.el.style.top = `${y}px`;
      y += b.height + gap;
    }
    ctx.blocks = blocks;
    ctx.eyebrow = h('div', { text: `${ctx.id.toUpperCase()}  ·  ${ctx.cut.toUpperCase()}  ·  PLACEHOLDER (not built yet)`, style: {
      position: 'absolute', left: `${cx - w / 2}px`, width: `${w}px`, top: `${ctx.H / 2 - total / 2 - 70}px`, textAlign: 'center',
      font: `600 22px ${FONT.sans}`, letterSpacing: '0.08em', color: C.accent,
    } }, ctx.el);
  },
  update(ctx, t) {
    show(ctx.eyebrow, outSoft(prog(t, 0, 0.4)));
    ctx.blocks.forEach((b, i) => b.show(t, { at: 0.1 + 0.15 * i, dur: 0.5 }));
  },
};

export default scene;
