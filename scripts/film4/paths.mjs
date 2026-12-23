// Where film 4 (k-1060) reads and writes (Node only). The footage store and the sound live in the main checkout, so every worktree
// shares them (demo-media/ is git-ignored).
//   FILM_OUT    moves every output (build, audio, stills, the film) elsewhere; the stores stay shared
//   FILM_MEDIA  the whole store root (assets/, audio/, audio-stock/) instead of demo-media/film-k1060
//   FILM_STORE  only the footage store (the folder that holds clips/ and stills/), instead of <media>/assets;
//               the capture jobs take the same variable (scripts/film4/capture/*)
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAIN_ROOT } from '../film/paths.mjs';
import { MUSIC } from './music.mjs';

export { MAIN_ROOT };
export const FILM_DIR = dirname(fileURLToPath(import.meta.url));
export const MEDIA = process.env.FILM_MEDIA ? resolve(process.env.FILM_MEDIA) : resolve(MAIN_ROOT, 'demo-media/film-k1060');
export const OUT = process.env.FILM_OUT ? resolve(process.env.FILM_OUT) : MEDIA;
export const ASSETS = process.env.FILM_STORE ? resolve(process.env.FILM_STORE) : resolve(MEDIA, 'assets');
export const STOCK = resolve(MEDIA, 'audio-stock');
export const BUILD = resolve(OUT, 'build');
export const AUDIO = resolve(OUT, 'audio');
/** The muxed music master and its verified grid (music.mjs picks the track). */
export const MUSIC_FILE = resolve(MEDIA, MUSIC.audio);
export const MUSIC_GRID = resolve(MEDIA, MUSIC.grid);
/** The synthesised SFX kit (audio/kit/gen.mjs writes it; gitignored, regenerated from params). */
export const KIT_DIR = resolve(MEDIA, 'audio/kit');

export function ensureDirs() {
  for (const dir of [OUT, BUILD, AUDIO]) mkdirSync(dir, { recursive: true });
}
