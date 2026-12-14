// demo: one act of the v2 teacher demo (k-0860 v2, STORYBOARD.md): the footage of a take (assets.mjs 'v2-write',
// 'v2-long', 'v2-export') played 1:1 under its caption, in both cuts. One module for every footage act of the film:
// the act's params say which take, where each shot looks and when each caption is up; nothing here is specific to one
// act. The footage is the real app (capture/v2-*.mjs); the camera only frames it, it never changes a pixel of it.
//
// TIME. Scene time t → clip time: in the hero the take plays straight through (`at0` = the film second the clip's second 0
// plays at, 'act' = the act's own first frame; clip time = film time − at0). The Reels cut montages the same takes:
// `segs: [{ at, from, rate }]` plays clip second `from` at scene second `at` (1:1 unless `rate`), a cut at every seg
// boundary (declared in timeline.mjs). A time can name one of the take's own marks, `['topic', -0.3]` = 0.3 s before the
// mark `topic` (the take's marks.json / assets.mjs `moments`), so a retake moves the film with it.
//
// BOXES. A shot's `focus` / `safe` is a box [x, y, w, h] in source CSS px, or the NAME of one of the take's measured boxes
// (marks.rects, assets.mjs `rects`), or { of: name, pad: n | [l, t, r, b] } (the box grown by pad), or { union: [name, …] }.
//
// HERO: `shots` = lib/camera.js shots (`at` in scene seconds or a mark), `heads` = [{ key, at, out }] the headlines
// (COPY keys of this act; a CLOSE is full-bleed, so a headline is out before a CLOSE starts).
// REELS: `cam` = lib/cardcam.js keyframes in CLIP seconds { at, to, x, y | focus, zoom } (not `keys`: the doctor reads params.keys as COPY keys) and `caps` = [{ key, at, out }].
import { asset } from '../../assets.mjs';

const SRC = { w: 1440, h: 900 }; // the capture's viewport, CSS px (the frames are 2×)
const FULL = [0, 0, SRC.w, SRC.h];
const isBox = (v) => Array.isArray(v) && v.length === 4 && v.every((n) => typeof n === 'number');

/** The scene's resolver: boxes and marks of one take, with the registry as the fallback. */
function resolver(clip, a) {
  const marks = clip.marks ?? {};
  const rects = { ...(a.rects ?? {}) };
  for (const [k, b] of Object.entries(marks.rects ?? {})) rects[k] = [b.x, b.y, b.w, b.h];
  const mark = (name) => {
    const v = marks[name] ?? a.moments?.[name];
    if (typeof v !== 'number') throw new Error(`demo: the ${a.name ?? clip.name} take has no mark "${name}" (assets.mjs moments)`);
    return v;
  };
  const box = (v) => {
    if (v == null) return FULL;
    if (typeof v === 'string') {
      if (!rects[v]) throw new Error(`demo: the take has no box "${v}" (marks.rects / assets.mjs rects)`);
      return rects[v];
    }
    if (isBox(v)) return v;
    if (v.union) {
      const bs = v.union.map(box);
      const x0 = Math.min(...bs.map((b) => b[0])), y0 = Math.min(...bs.map((b) => b[1]));
      const x1 = Math.max(...bs.map((b) => b[0] + b[2])), y1 = Math.max(...bs.map((b) => b[1] + b[3]));
      return box({ of: [x0, y0, x1 - x0, y1 - y0], pad: v.pad ?? 0 });
    }
    if (v.of) {
      const b = box(v.of);
      const p = Array.isArray(v.pad) ? v.pad : [v.pad ?? 0, v.pad ?? 0, v.pad ?? 0, v.pad ?? 0];
      return [b[0] - p[0], b[1] - p[1], b[2] + p[0] + p[2], b[3] + p[1] + p[3]];
    }
    throw new Error(`demo: cannot read the box ${JSON.stringify(v)}`);
  };
  /** Clip seconds of a time: a number, or [mark, offset]. */
  const clipT = (v) => (typeof v === 'number' ? v : mark(v[0]) + (v[1] ?? 0));
  return { mark, box, clipT };
}

const scene = {
  async setup(ctx) {
    const { lib, params: P } = ctx;
    const a = { ...asset(P.clip), name: P.clip };
    // The act's segments: [{ at, from (clip s), rate, dur (scene s) }]. The hero's default is one segment, the take played straight through.
    ctx.segs0 = P.segs ?? null;
    const holder = { keys: [] }; // the card camera's keyframes, filled once the clip's marks are known
    if (ctx.portrait) ctx.rig = lib.cardcam(ctx, { src: SRC, keys: holder.keys });
    else ctx.rig = lib.camera(ctx, { src: SRC });
    ctx.clip = await ctx.load.clip(P.clip, ctx.rig.box, ctx.rig.content);
    const R = resolver(ctx.clip, a);
    ctx.R = R;

    // ---- the time map -------------------------------------------------------------------------------------
    const at0 = P.at0 === 'act' ? ctx.from : (P.at0 ?? 0);
    const segs = (P.segs ?? [{ at: 0, from: ctx.from - at0 }]).map((sg) => ({ rate: 1, ...sg, from: R.clipT(sg.from) }));
    segs.forEach((sg, i) => { sg.dur = Math.max(0, (segs[i + 1]?.at ?? ctx.dur) - sg.at); });
    ctx.segs = segs;
    ctx.segAt = (t) => segs.findLast((sg) => t >= sg.at - 1e-9) ?? segs[0];
    ctx.clipOf = (t) => {
      const sg = ctx.segAt(t);
      return sg.from + (t - sg.at) * sg.rate;
    };
    /** Scene seconds at which the footage plays clip second c (the first segment that does). */
    ctx.sceneOf = (c) => {
      const sg = segs.find((s) => c >= s.from - 1e-9 && c <= s.from + s.dur * s.rate + 1e-9) ?? (segs.length === 1 ? segs[0] : null);
      if (!sg) throw new Error(`demo: clip second ${c.toFixed(2)} of ${P.clip} is not played in act ${ctx.id} (segs ${JSON.stringify(P.segs)})`);
      return sg.at + (c - sg.from) / sg.rate;
    };
    const S = (v) => (typeof v === 'number' ? v : ctx.sceneOf(R.clipT(v))); // a scene second: a number or a mark

    // Declare the clip's use for the sound pass and the doctor: each segment up to the end of the footage.
    for (const sg of segs) {
      const left = Math.max(0, (ctx.clip.duration || a.moments?.end || Infinity) - sg.from) / sg.rate;
      ctx.placeClip(P.clip, { at: sg.at, from: Math.max(0, sg.from), rate: sg.rate, dur: Math.min(sg.dur, left) });
    }

    if (ctx.portrait) {
      // The card camera's keys (clip seconds).
      let prev = null;
      for (const k of P.cam ?? [{ at: 0, to: 0, focus: FULL, zoom: 1.5 }]) {
        const b = R.box(k.focus);
        const pose = { x: k.x ?? b[0] + b[2] / 2 + (k.dx ?? 0), y: k.y ?? b[1] + b[3] / 2 + (k.dy ?? 0), zoom: k.zoom }; // a pose is a centre (x, y) or a focus box, + the zoom
        const at = k.at == null ? (prev?.to ?? 0) : R.clipT(k.at);
        holder.keys.push({ ...pose, at, to: k.to == null ? at : R.clipT(k.to) });
        prev = holder.keys.at(-1);
      }
      ctx.caps = (P.caps ?? []).map((c) => ({ ...c, at: S(c.at ?? -1), out: c.out == null ? null : S(c.out), blk: lib.block(ctx.el, { ...lib.CAPTION, ...ctx.copy[c.key] }) }));
    } else {
      const fix = (spec) => {
        const o = { ...spec, at: S(spec.at ?? 0) };
        if (spec.focus !== undefined) o.focus = R.box(spec.focus);
        if (spec.safe !== undefined) o.safe = R.box(spec.safe);
        if (spec.move) {
          o.move = { ...spec.move, to: { ...spec.move.to } };
          if (spec.move.to.focus !== undefined) o.move.to.focus = R.box(spec.move.to.focus);
          if (spec.move.to.safe !== undefined) o.move.to.safe = R.box(spec.move.to.safe);
          if (typeof spec.move.at !== 'undefined') o.move.at = S(spec.move.at) - o.at; // a move's `at` is seconds after its shot starts
        }
        return o;
      };
      ctx.rig.shots((P.shots ?? [{ at: 0, size: 'medium', focus: FULL }]).map(fix));
      ctx.heads = (P.heads ?? [{ key: 'head', at: 0.1 }]).map((hd) => ({ ...hd, blk: lib.block(ctx.el, { ...lib.HEADLINE, ...ctx.copy[hd.key] }) }));
      ctx.heads.forEach((hd) => {
        hd.at = S(hd.at ?? 0.1);
        hd.out = hd.out == null ? null : S(hd.out);
      });
    }
  },

  update(ctx, t) {
    const clipT = ctx.clipOf(t);
    ctx.clip.at(clipT);
    if (ctx.portrait) {
      ctx.rig.update(clipT);
      for (const c of ctx.caps) c.blk.show(t, { at: c.at ?? -1, out: c.out ?? null, dur: 0.45, stagger: 0.07 });
    } else {
      ctx.rig.update(t);
      for (const hd of ctx.heads) hd.blk.show(t, { at: hd.at, out: hd.out });
    }
  },
};

export default scene;
