// The stage library, as ctx.lib in every scene.
export * as ease from './ease.js';
export * from './tween.js';
export { h, s, svg, drawable, place, show, C, FONT, PAPER_SHADOW } from './dom.js';
export { block, label, fillMixed, contrast, HEADLINE, STATEMENT, LABEL, END_CARD, DISPLAY, CAPTION, PRESET_SIZES } from './type.js';
export * as layout from './layout.js';
export { card } from './card.js';
export { focus, focusEnv, callout, FOCUS_MAX } from './focus.js';
export { camera, frame as cameraFrame, lint as lintShots, RANK as SHOT_RANK } from './camera.js';
export * as reink from './reink.js';
export { cardcam, poseAt as cardPoseAt } from './cardcam.js';
export { mark, lockup, PHASES as SPLASH_PHASES, SPLASH_MS } from './mark.js';
export { sketch, KINDS as SKETCH_KINDS } from './sketch.js';
export { placedEvents } from './clip.js';
export { cueOr, cutOf } from './cues.js';
export { docWindow, WINDOW } from './win.js';
export { shockRing, beatMark } from './hit.js';
