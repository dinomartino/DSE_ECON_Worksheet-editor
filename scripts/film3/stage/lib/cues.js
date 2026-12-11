// Two small helpers for scenes that live in more than one cut or that wait for the timeline's cues.

/**
 * Scene-local seconds of cue `id`, or `fallback` when this cut has no such cue (the Reels cut carries
 * fewer cues than the hero, and a cue can be retimed or dropped in timeline.mjs without breaking the scene).
 */
export function cueOr(ctx, id, fallback) {
  try {
    return ctx.cue(id);
  } catch {
    return fallback;
  }
}

/**
 * The cut the page was opened for ('hero' | 'reels', the engine's `?cut=`), read at module load: a scene's
 * static `events` list has no ctx, and a scene that sounds differently in the two cuts picks its list with this.
 */
export function cutOf() {
  if (typeof location === 'undefined') return 'hero';
  return new URLSearchParams(location.search).get('cut') || 'hero';
}
