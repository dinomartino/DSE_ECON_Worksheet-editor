// Film 3's asset registry (browser-safe): id → file in the footage store, and the scenes allowed to
// load it. Scenes load assets by id only (ctx.load), never by path.
//   kind     'clip' (JPEG frame sequence: <path>.json + <path>/00000.jpg …) | 'image'
//   store    'v3' (demo-media/film-promo/assets, served at /assets/, the default) or
//            'v1' (scripts/film's store, demo-media/film/assets, served at /assets-v1/)
//   capture  how to (re)make it
//   moments  (clips) the take's named moments in clip seconds: the scenes and timeline.mjs anchor to
//            these, never to a literal frame number
//
// Film 3 starts with ONE clip, the stage-1 AI proof. The full list (FILM.md §6) is captured in stage 3,
// after the release-candidate UI (k-0827) and the 1.0.0 flip (k-0859) settle.
export const ASSETS = {
  // ✦ Write drafts an empty MC and Accept writes it (made-up content, a stand-in for Mentor's AI that
  // answers on a frame count). 12.65 s, 60 fps, 1440×900 CSS px at 2×. After the reply there is only
  // 3.3 s of footage: the release take (stage 3) records a longer tail and the bilingual request.
  'ai-write-mc': {
    kind: 'clip',
    path: 'clips/ai-write-mc',
    capture: 'node scripts/film3/capture/ai-proof.mjs --out=<dir> (a develop build in out/), then copy <dir>/take1 → <store>/clips/ai-write-mc and <dir>/take1.json → <store>/clips/ai-write-mc.json',
    scenes: ['hook', 'breath', 'r1'],
    // Frame numbers at 60 fps from the take's own events and marks (<path>.json).
    moments: {
      select: 67 / 60, // the empty question is selected
      chip: 135 / 60, // its ✦ AI chip is clicked
      pane: 206 / 60, // "Write with AI…": the ✦ Write pane opens
      composer: 286 / 60, // the composer is clicked
      typing: [287 / 60, 416 / 60], // the request is typed
      send: 472 / 60, // Send is clicked: the app shows "Working…"
      reply: 563 / 60, // the proposal lands: THE LIFT anchors here
      accept: 673 / 60, // Accept is clicked
      appears: 674 / 60, // the new question is on the page
      end: 758 / 60,
    },
  },
};

export function asset(id) {
  const a = ASSETS[id];
  if (!a) throw new Error(`asset "${id}" is not in scripts/film3/assets.mjs`);
  return { store: 'v3', ...a };
}

/** The URL the stage serves an asset's path at. */
export const assetUrl = (a) => `${a.store === 'v1' ? '/assets-v1/' : '/assets/'}${a.path}`;
