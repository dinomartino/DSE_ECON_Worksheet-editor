// title: "Econ Studio 1.0" on the music's second lift (cue title.in = the act's first frame: hero bars 36–40 =
// 7.44 s, Reels bars 36–38 = 3.72 s). One module for both cuts: the hero centres the lockup (mark 360 px) in the
// 1920 × 1080 frame on the desk colour; the Reels cut (1080 × 1920) centres it (mark 400 px) in the live width
// x 65..907, a little below the middle of the safe band y 270..1460: no card, the desk fills the frame
// (lib/layout.js PORTRAIT).
//
// The lockup is film 2's (lib/mark.js: the mark, then the name in Newsreader 110 with the 中文 name tracked .3em under
// it), played so that the HIT is frame 0: the cut brings in the finished mark (the tile, both axes and both
// curves, as the splash draws them just before its dot), the blue dot POPS on frame 0 with its ripple and the plip,
// "Econ Studio" sets over the first 0.7 s and the "1.0" is STAMPED on the hit: it is there on frame 0, 1.5× big in
// the dot's dark blue, and settles into the line with a small overshoot. From then on the card is alive: one
// constant-speed push, and the dot beats with a ripple on every bar line of the music.
import { BAR, PULSE } from '../../timeline.mjs';

const LEAD = 0.02; // seconds the splash runs ahead: the dot's first frame is the hit's frame
const VERSION = /\d+(?:\.\d+)+\s*$/; // the "1.0" at the end of the name, in either language

/** Splits a lockup line into the words before the version (`rest`) and the version (`ver`), both inline-blocks that can be posed. */
function splitVersion(lib, line, zh) {
  const sp = line.querySelector('.i');
  const mk = (text) => lib.h('span', { text, style: { display: 'inline-block', willChange: 'transform, opacity' } });
  const nodes = [...sp.childNodes];
  let ver;
  let rest;
  if (zh) {
    // fillMixed already put the Latin run in a span of its own; the Chinese before it is a text node.
    const last = nodes.at(-1);
    ver = last?.nodeType === 1 && VERSION.test(last.textContent) ? last : null;
    rest = mk('');
    for (const n of nodes) if (n !== ver) rest.append(n);
    sp.insertBefore(rest, ver);
  } else {
    const text = sp.textContent;
    const m = VERSION.exec(text);
    if (!m) return { rest: null, ver: null };
    sp.textContent = '';
    rest = mk(text.slice(0, m.index));
    ver = mk(m[0].trimEnd());
    sp.append(rest, ver);
  }
  if (ver) Object.assign(ver.style, { display: 'inline-block', willChange: 'transform, opacity', transformOrigin: '50% 62%', color: lib.C.accentInk });
  return { rest, ver };
}

const scene = {
  events: [{ t: 0, kind: 'pop', label: 'the dot lands as the mark, on the hit' }],

  setup(ctx) {
    const { lib } = ctx;
    const { h, C } = lib;
    const P = ctx.portrait;
    h('div', { style: { position: 'absolute', inset: '0', background: C.desk } }, ctx.el);
    const geo = P ? { cx: 486, size: 400, centreY: 880 } : { cx: 960, size: 360, centreY: ctx.params.centreY ?? 540 }; // v2: the hero's title and end card sit 60 px above the middle (params.centreY) so the end card's trial line clears the safe area
    ctx.geo = geo;

    ctx.push = h('div', { style: { position: 'absolute', inset: '0' } }, ctx.el);
    const box = h('div', { style: { position: 'absolute', inset: '0' } }, ctx.push);
    ctx.lock = lib.lockup(box, { cx: geo.cx, top: 0, size: geo.size, en: lib.END_CARD.en, zh: lib.END_CARD.zh, copy: ctx.copy.name });
    // The lockup was built from y 0; lay it so that its middle is on the cut's centre line.
    const topY = geo.centreY - ctx.lock.bottom / 2;
    box.style.transform = `translateY(${topY.toFixed(2)}px)`;
    ctx.push.style.transformOrigin = `${geo.cx}px ${geo.centreY}px`;
    ctx.lock.wordAt(1);
    // The hit's shock ring: one thin blue ring that leaves the dot on frame 0 and crosses the frame.
    ctx.shock = lib.shockRing(ctx.el, [geo.cx, topY + geo.size / 2]);

    ctx.words = ctx.lock.word.lines.map((ln) => splitVersion(lib, ln, ln.classList.contains('zh')));
    ctx.dotMs = lib.SPLASH_PHASES.dot[0]; // where the splash's dot lands
  },

  update(ctx, t) {
    const { lib } = ctx;
    const { place, f, ease: e } = lib;
    const { prog, lerp, outSoft, outBack } = e;

    // The mark: the splash a dot-landing before the hit, so frame 0 has the finished tile and the dot's first frame.
    ctx.lock.mark.at(ctx.dotMs + (t + LEAD) * 1000);
    // The name sets over the first 0.7 s; the "1.0" is stamped on the hit.
    const set = outSoft(prog(t, -0.1, 0.7));
    const stamp = outBack(prog(t, 0, 0.34));
    ctx.words.forEach(({ rest, ver }) => {
      if (rest) {
        rest.style.opacity = f(set, 4);
        rest.style.transform = `translateY(${f((1 - set) * 14, 2)}px)`;
      }
      if (ver) {
        ver.style.opacity = t >= -LEAD ? '1' : '0';
        ver.style.transform = `scale(${f(lerp(1.5, 1, stamp), 4)})`;
      }
    });

    ctx.shock.pose(t, -LEAD);

    // The dot beats on every bar line after the hit: a small swell and a ripple (the stab of film 2's end, softer).
    const k = Math.floor((t + 1e-6) / BAR);
    if (k >= 1) lib.beatMark(ctx.lock.mark, t - k * BAR, PULSE);

    // Alive: one push at constant speed (after a short start), about the lockup's middle, to the last frame.
    const end = ctx.dur;
    const x = t <= 0 ? 0 : t < 0.6 ? t * t / 1.2 : 0.3 + (t - 0.6);
    place(ctx.push, { scale: 1 + 0.06 * Math.min(1, x / (end - 0.3)) });
  },
};

export default scene;
