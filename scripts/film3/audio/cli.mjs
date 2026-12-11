// Shared by the audio commands: flag parsing (--name[=value], unknown flags exit 2), which cuts a command works on
// and the names of a cut's files.
import { resolve } from 'node:path';
import { CUTS } from '../timeline.mjs';
import { AUDIO, BUILD } from '../paths.mjs';
import { CUT_AUDIO } from './sfxmap.mjs';

export function cli(name, summary, flags, argv = process.argv.slice(2)) {
  const help = `${name} [flags]\n${summary}\n${Object.entries(flags).map(([k, v]) => `  --${k.padEnd(10)} ${v}`).join('\n')}\n  --help       this text`;
  const o = {};
  for (const a of argv) {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
    if (!m || (m[1] !== 'help' && !(m[1] in flags))) {
      console.error(`${name}: unknown argument ${a} (--help lists the flags)`);
      process.exit(2);
    }
    o[m[1]] = m[2] ?? true;
  }
  if (o.help) {
    console.log(help);
    process.exit(0);
  }
  return o;
}

/** The cuts a command works on: --cut=<id>, else every cut (so `npm run film3:audio` with no flags builds all of them). */
export function cutIds(a, name) {
  const ids = a.cut === undefined ? Object.keys(CUTS) : [a.cut];
  for (const id of ids) {
    if (!CUTS[id]) {
      console.error(`${name}: unknown cut "${id}" (${Object.keys(CUTS).join(', ')})`);
      process.exit(2);
    }
  }
  return ids;
}

/**
 * The files of a cut: the hero keeps film 2's names (sfx.wav, mix.wav …), every other cut adds its suffix
 * (sfx-reels.wav …). `events` is the cut's event list under build/ (the stage's window.film.events()).
 */
export function outputs(cutId, dir = AUDIO) {
  const s = CUT_AUDIO[cutId].suffix;
  return {
    sfx: resolve(dir, `sfx${s}.wav`),
    sfxEvents: resolve(dir, `sfx-events${s}.json`),
    mix: resolve(dir, `mix${s}.wav`),
    mixReport: resolve(dir, `mix-report${s}.json`),
    verifyReport: resolve(dir, `verify${s}.json`),
    events: resolve(BUILD, `events${s}.json`),
  };
}
