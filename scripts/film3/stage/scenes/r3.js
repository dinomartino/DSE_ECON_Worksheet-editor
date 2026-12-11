// r3: "Wording that reads like the exam" (assets.mjs 'ai-wording'): ✦ AI → Improve wording (HKDSE style) on the
// teacher's own question. The menu's row is clicked, the dark bar says "Improving the wording…", the answer lands on
// the cue r3.reply (a bar after the cut: the beat) as marks on the page and "3 suggested changes in 1 question", a card
// opens on the first one and shows the words taken out (struck) and put in, and Accept all (clicked 3.75 s after the
// reply, the footage's own click: cue r3.accept) writes all three. The clip is played 1:1 so the reply lands exactly on
// the cue: clipT = reply + (t − cue).
// The hero frames it with lib/camera.js: a MEDIUM under the HEADLINE for the menu, the bar and the marks (r2 ended on a
// CLOSE), then on the third bar line a CLOSE that holds the question's stem, its card and the bar, so the viewer
// reads the words out and in, sees the click on Accept all and the question rewritten, in one frame. The Reels cut
// puts it on the desk in lib/cardcam.js's card with the caption underneath; the keys follow the clip's moments.
import { asset } from '../../assets.mjs';
import { PULSE } from '../../timeline.mjs';

const ID = 'ai-wording';
const A = asset(ID);
const M = A.moments;
const R = A.rects; // UI boxes [x, y, w, h], CSS px in the capture's viewport
const SRC = { w: 1440, h: 900 }; // the capture's viewport, CSS px (the frames are 2×)

const mid = (r) => [r[0] + r[2] / 2, r[1] + r[3] / 2];

// ---- hero: the frames (source CSS px) ---------------------------------------------------------------------------
// MEDIUM is 620 CSS px tall: it cannot hold the menu's row (high on the page) and the bar (the foot of the window) at
// once, so the shot starts on the row and makes its one move, down to the bar, as Send is clicked. Its foot is above the
// editor's zoom control (y 846), so no sliver of it shows at the card's edge.
const FOOT = 845;
const MEDIUM_MENU = [0, R.menu[1] - 25, 1440, 620];
const MEDIUM_BAR = [0, FOOT - 2 - 620, 1440, 620];
// The CLOSE holds the stem, the card and the bar in one frame: its top edge is the white row between the question above and
// this one (CSS y 444..462), its foot is the zoom control's top, so no half line and no half control shows at an edge. The
// bar (x 209..907) is the widest thing in it and fills the frame's width.
const CLOSE_TOP = R.questionMarked[1] - 17;
const CLOSE_ZOOM = 1080 / (FOOT - CLOSE_TOP);
const CLOSE = [R.bar[0], CLOSE_TOP, R.bar[2], FOOT - CLOSE_TOP];

// ---- Reels: the card camera's keys, in clip seconds (lib/cardcam.js) --------------------------------------------
// (move from `at` to `to`, view centre x, y in source CSS px, zoom = design px per CSS px). The page's white row between
// the question above and this one (CSS y 444..462) is where the views' top edges are, so no half line shows; the editor's
// zoom control (x 902..1023, y 846..883) is out of every view.
//   the chip's menu (×2.2) and the row's click;
//   the bar's left half and the page above it (×2.0): "Improving…", then the answer with its marks on the page;
//   the card with the words out and in (×2.0), held through the reading: the view (460 CSS px) holds the whole card
//   (x 257..673) with the bar's "✦ 3 suggested changes" start under it, so no word of the card or the bar's first words is cut;
//   the rewritten question (×2.0) as Accept all is clicked (the footage's own click; the pointer is out of view, the cue r3.accept is its sound).
const K = (at, to, x, y, zoom) => ({ at, to, x, y, zoom });
const [menuX, menuY] = mid(R.menu);
const GAP = R.questionMarked[1] - 13.5; // CSS y of a view's top edge: inside the white row above the question
const keyY = (zoom) => GAP + 905 / zoom / 2; // the centre that puts a view's top edge on GAP (the card is 905 design px tall)
const REELS_KEYS = [
  K(0, 0, menuX, menuY + 14, 2.2),
  K(M.send + 0.12, M.send + 0.72, R.bar[0] + 212, keyY(2.0), 2.0),
  K(M.next - 0.45, M.next + 0.15, mid(R.card)[0] - 3, keyY(2.0), 2.0),
  K(M.accept - 0.35, M.accept + 0.45, mid(R.questionMarked)[0] - 60, keyY(2.0), 2.0),
];

const scene = {
  async setup(ctx) {
    const { lib } = ctx;
    ctx.reply = ctx.cue('r3.reply'); // scene-local second of the reply: the cut that lands the answer
    const ts = (m) => ctx.reply + m - M.reply; // scene-local second of the clip's moment m
    if (ctx.portrait) {
      ctx.rig = lib.cardcam(ctx, { src: SRC, keys: REELS_KEYS });
      ctx.clip = await ctx.load.clip(ID, ctx.rig.box, ctx.rig.content);
      ctx.caps = [lib.block(ctx.el, { ...lib.CAPTION, ...ctx.copy.head })];
    } else {
      ctx.rig = lib.camera(ctx, { src: SRC });
      ctx.clip = await ctx.load.clip(ID, ctx.rig.box, ctx.rig.content);
      ctx.head = lib.block(ctx.el, { ...lib.HEADLINE, ...ctx.copy.head });
      ctx.closeAt = ctx.reply + 4 * PULSE; // the CLOSE on the card and the bar, the beat before the › click opens the card (timeline.mjs declares the cut)
      ctx.rig.shots([
        { at: 0, size: 'medium', focus: MEDIUM_MENU, move: { to: { focus: MEDIUM_BAR }, at: ts(M.send) - 0.1, dur: 0.8 } },
        { at: ctx.closeAt, size: 'close', focus: CLOSE, zoom: CLOSE_ZOOM, drift: 0.006 },
      ]);
    }
    // Declare the clip use: clip second `from` plays at scene second `at`, 1:1, to the end of the act.
    const clipT0 = M.reply - ctx.reply;
    const from = Math.max(0, clipT0);
    ctx.placeClip(ID, { at: from - clipT0, from, rate: 1, dur: M.end - from });
  },

  update(ctx, t) {
    const clipT = M.reply + (t - ctx.reply);
    ctx.clip.at(clipT);
    if (ctx.portrait) {
      ctx.rig.update(clipT);
      for (const c of ctx.caps) c.show(t, { at: 0, dur: 0.45, stagger: 0.07 }); // up from the cut and held: ≥ 1.8 s in a 7.4 s act
    } else {
      ctx.rig.update(t);
      ctx.head.show(t, { at: -0.4, out: ctx.closeAt }); // up on the cut, gone as the CLOSE cuts in
    }
  },
};

export default scene;
