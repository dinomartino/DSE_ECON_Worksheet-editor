// Where film 3 (the Econ Studio 1.0.0 promo, k-0860) reads and writes (Node only). The asset store and
// the stock audio live in the main checkout so every worktree shares them (demo-media/ is gitignored).
//   FILM_OUT    moves every output (build, audio, stills, the film) elsewhere; the stores stay shared
//   FILM_MEDIA  the whole store root (assets/, audio/, audio-stock/) instead of demo-media/film-promo
//   FILM_STORE  only the footage store (the folder that holds clips/ and stills/), instead of <media>/assets;
//               the same variable film 3's capture jobs already take (scripts/film3/capture/*)
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAIN_ROOT } from '../film/paths.mjs';
import { MUSIC } from './music.mjs';

export { MAIN_ROOT };
export const FILM3_DIR = dirname(fileURLToPath(import.meta.url));
export const MEDIA = process.env.FILM_MEDIA ? resolve(process.env.FILM_MEDIA) : resolve(MAIN_ROOT, 'demo-media/film-promo');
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
