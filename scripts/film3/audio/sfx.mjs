#!/usr/bin/env node
// Places the synthesised kit (audio/kit/) from each cut's events into $FILM_OUT/audio/sfx.wav (the hero) and
// sfx-reels.wav (the Reels cut): 48 kHz stereo, float32, sfx only (mix.mjs lays it over the music), and writes
// sfx-events.json / sfx-events-reels.json beside them: every sound that plays (t, kit file, what it marks,
// level, the sample it lands on) and every event that was left silent, with why. Deterministic. A sound's
// ANCHOR sample (its onset, kit/gen.mjs) is put on the sample of its event's time, so a cue and its sound
// agree to the sample. Events come from $FILM_OUT/build/events.json (the hero; build/events-reels.json for the
// Reels cut), --events=<file> (one cut), or --fetch (runs the stage headless and asks window.film.events() of
// each cut). Which events sound and how: sfxmap.mjs.
//   node scripts/film3/audio/sfx.mjs [--cut=hero|reels] [--events=<file>|--fetch] [--out=<dir>] [--duration=<s>]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CUTS } from '../timeline.mjs';
import { AUDIO, BUILD, KIT_DIR, MUSIC_FILE } from '../paths.mjs';
import { SOUNDS, RULES, LEVEL, CUES, kindOf } from './sfxmap.mjs';
import { ensureKit } from './kit/gen.mjs';
import { kPower, momentary } from './kit/dsp.mjs';
import { readWav, writeWav } from './wav.mjs';
import { cli, cutIds, outputs } from './cli.mjs';

const SR = 48000;
const db = (x) => 10 ** (x / 20);
const HARMONY = JSON.parse(readFileSync(new URL('./kit/harmony.json', import.meta.url), 'utf8'));
const SILENT_KEYS = /^(select|deselect)$/; // footage key events that are not keystrokes
const PCS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']; // the order of harmony.json's `pcs`
const REPEAT = 1.5; // s: a note picked by degree is not the one the sound before it played, when that was under this long ago and another chord tone is played
const HEARD = 0.35; // a chord tone counts as played on a beat when its chroma is at least this share of the beat's strongest note

/** The chord sounding at film time t of a cut (harmony.json, one per beat, in track time). */
export function chordAt(t, offset) {
  const tt = t + offset;
  let c = HARMONY.chords[0];
  for (const x of HARMONY.chords) if (x.t <= tt + 0.02) c = x;
  return c;
}
/** Accent percentile of the eighth pulse within tol of t, or 0 when t is off the pulse grid. */
export function accentAt(t, offset, tol = RULES.accent.tol) {
  const tt = t + offset;
  let best = null;
  for (const a of HARMONY.accents) if (Math.abs(a.t - tt) <= tol && (!best || Math.abs(a.t - tt) < Math.abs(best.t - tt))) best = a;
  return best ? best.pct : 0;
}

/**
 * What the music does around film time t of a cut: momentary loudness (LUFS, 400 ms) and the loudest sample
 * over [t0, t1] (dBFS). null when the master is missing.
 */
export function musicProbe(offset, file = MUSIC_FILE) {
  if (!existsSync(file)) return null;
  const w = readWav(file), pw = kPower(w.ch), hop = SR / 100, pk = new Float32Array(Math.floor(w.n / hop));
  for (let j = 0; j < pk.length; j++) {
    let m = 0;
    for (const c of w.ch) for (let i = j * hop; i < (j + 1) * hop; i++) m = Math.max(m, Math.abs(c[i]));
    pk[j] = m;
  }
  const at = (t) => Math.round((t + offset) * 100);
  return {
    lufs: (t) => momentary(pw, at(t)),
    peakDb: (t0, t1) => {
      let m = 1e-9;
      for (let j = Math.max(0, at(t0)); j <= Math.min(pk.length - 1, at(t1)); j++) m = Math.max(m, pk[j]);
      return 20 * Math.log10(m);
    },
  };
}

/** Events → the sounds that play ({ e, sound, prio, … }), the silent ones with why, and the cue ids sfxmap does not know. */
export function select(events, cutId = 'hero') {
  const offset = CUTS[cutId].offset;
  const dropped = [], cands = [], unmapped = [];
  const drop = (e, why) => dropped.push({ t: +e.t.toFixed(4), kind: e.sfx ?? e.kind, scene: e.scene ?? e.source, label: e.label ?? e.id ?? '', why });
  const keys = events.filter((e) => e.kind === 'key' && !SILENT_KEYS.test(String(e.label ?? ''))).map((e) => e.t);
  let lastTick = -Infinity;
  for (const e of [...events].sort((a, b) => a.t - b.t)) {
    if (e.source === 'cue' && !(e.id in CUES)) unmapped.push(e.id);
    const k = kindOf(e, cutId);
    if (!Number.isFinite(e.t)) continue;
    if (!k) {
      if (e.source === 'cue' && e.id in CUES) drop(e, 'cue: silent in this cut by design (the music’s bar line marks it)');
      else if (!/^(accent|clip)$/.test(String(e.sfx ?? e.kind)) && e.kind !== 'key') drop(e, `${e.sfx ?? e.kind}: silent in the kit`);
      continue;
    }
    const rule = RULES.drop.find((r) => (!r.cut || r.cut === cutId) && (r.clipsOf ? e.source === 'clip' && e.scene === r.clipsOf : r.scene ? r.scene === e.scene && String(e.label ?? '').startsWith(r.label) : String(e.label ?? '').includes(r.labelHas)));
    if (rule) { drop(e, rule.why); continue; }
    if (k.sound === 'tick' && e.source !== 'cue') {
      const inRun = keys.some((t) => t < e.t && e.t - t < RULES.runGap) && keys.some((t) => t > e.t && t - e.t < RULES.runGap);
      if (inRun) { drop(e, 'inside a typing run: the music carries typing'); continue; }
      if (e.t - lastTick < RULES.doubleGap) { drop(e, 'second click of a double-click'); continue; }
      lastTick = e.t;
    }
    if (RULES.accent.sounds.includes(k.sound) && accentAt(e.t, offset) >= RULES.accent.pct) { drop(e, `lands on a strong music accent (pulse ≥ p${RULES.accent.pct})`); continue; }
    cands.push({ e, ...k });
  }
  // One sound per beat: the highest priority first (at equal priority a cue, which a person mapped on purpose, beats a scene's own
  // event, then the earlier one); a big sound owns a window around it.
  const kept = [];
  const rank = (c) => (c.e.source === 'cue' ? 0 : 1);
  for (const c of [...cands].sort((a, b) => b.prio - a.prio || rank(a) - rank(b) || a.e.t - b.e.t)) {
    const near = kept.find((k) => Math.abs(k.e.t - c.e.t) < RULES.minGap);
    const owner = kept.find((k) => RULES.owns[k.sound] && k.prio > c.prio && c.e.t >= k.e.t + RULES.owns[k.sound][0] && c.e.t <= k.e.t + RULES.owns[k.sound][1]);
    if (owner || near) { drop(c.e, `${(owner ?? near).sound} at ${(owner ?? near).e.t.toFixed(2)} s owns the ${owner ? 'window' : 'beat'}`); continue; }
    kept.push(c);
  }
  kept.sort((a, b) => a.e.t - b.e.t);
  dropped.sort((a, b) => a.t - b.t);
  return { kept, dropped, unmapped: [...new Set(unmapped)] };
}

/** The pitch classes of a kit file's notes ('Eb5' → 'Eb'). */
const pcOf = (f) => f.notes.map((n) => n.replace(/\d+$/, ''));

/** The kit file a kept sound plays (sfxmap SOUNDS[sound].pick). `avoid` = the pitch class the sound before it played, a moment ago. */
function pickFile(c, n, files, offset, avoid = null) {
  const own = files.filter((f) => f.sound === c.sound), pick = SOUNDS[c.sound].pick;
  const byId = (id) => own.find((f) => f.name === `${c.sound}-${String(id).replace('#', 's')}`);
  if (c.sound === 'air') return byId(c.size ?? 's');
  if (pick === 'cycle') return own[n % own.length];
  if (pick === 'cue') return byId(c.variant ?? own[0].name.split('-').slice(1).join('-')) ?? own[0];
  const ch = chordAt(c.e.t, offset);
  if (pick === 'chord') {
    // a chord the kit has no variant for (not today: the kit covers every chord harmony.json names): the variant that shares most tones with it
    return byId(ch.chord) ?? [...own].sort((a, b) => pcOf(b).filter((p) => ch.tones.includes(p)).length - pcOf(a).filter((p) => ch.tones.includes(p)).length)[0];
  }
  if (pick === 'degree') {
    // the cue's degree (else root, fifth, third… per event); when the music does not play that chord tone on this beat
    // (the label is an estimate), the first of the other chord tones that it does play, and not the note just sounded
    const want = c.degree ?? (n * 2) % ch.tones.length;
    const order = [want, ...ch.tones.keys()].filter((d, i, all) => all.indexOf(d) === i);
    const heard = (d) => (ch.pcs ? ch.pcs[PCS.indexOf(ch.tones[d])] : 1), ok = (d) => heard(d) >= HEARD;
    const d = ok(want) ? want : order.find((x) => ok(x) && ch.tones[x] !== avoid) ?? order.find(ok) ?? [...order].sort((a, b) => heard(b) - heard(a))[0];
    return own.find((f) => f.notes[0].replace(/\d+$/, '') === ch.tones[d]) ?? own[0];
  }
  return byId(pick) ?? own[0];
}

/**
 * Events → voices: { sound, file, event_t, cue_n (the event's sample), start_n (the film sample of the file's sample 0, may be
 * negative), anchor_n, pos (s), len (s), gain_db, music_lufs, capped, pan, duck, dip, what }. `music` = musicProbe().
 */
export function plan(events, { cutId = 'hero', duration = CUTS[cutId].DURATION, music = null, files = ensureKit() } = {}) {
  const offset = CUTS[cutId].offset, N = Math.round(duration * SR);
  const { kept, dropped, unmapped } = select(events, cutId);
  const count = {}, voices = [];
  let last = null; // the last single note picked by degree: { t, pc }
  for (const c of kept) {
    const n = (count[c.sound] = (count[c.sound] ?? -1) + 1), S = SOUNDS[c.sound];
    const f = pickFile(c, n, files, offset, last && c.e.t - last.t < REPEAT ? last.pc : null);
    if (S.pick === 'degree') last = { t: c.e.t, pc: f.notes[0].replace(/\d+$/, '') };
    const loud = music ? Math.max(LEVEL.musicFloor, music.lufs(c.e.t - f.anchor_s + f.loudest_s)) : -20;
    let gain = S.rel_lu + loud - f.lufs + (c.gain_db ?? 0) + (c.e.gain_db ?? 0), capped = false;
    if (music) {
      // no sample of a sound louder than the music's own loudest sample around it, less peakMargin
      const cap = music.peakDb(c.e.t + LEVEL.peakWindow[0], c.e.t + LEVEL.peakWindow[1]) - LEVEL.peakMargin - 20 * Math.log10(f.peak);
      if (cap < gain) { gain = cap; capped = true; }
    }
    gain = Math.min(LEVEL.maxGain, Math.max(LEVEL.minGain, gain));
    const pan = S.panX && Number.isFinite(c.e.x) ? S.panX * Math.max(-1, Math.min(1, (c.e.x / 2880) * 2 - 1)) : 0;
    const et = +c.e.t.toFixed(6), cueN = Math.round(et * SR), startN = cueN - f.anchor_n; // the cue's own sample (the timeline keeps microseconds)
    voices.push({
      sound: c.sound, file: f.name, event_t: et, cue_n: cueN, start_n: startN, anchor_n: f.anchor_n, pos: startN / SR, len: f.duration_s,
      gain_db: +gain.toFixed(2), music_lufs: +loud.toFixed(1), capped, pan: +pan.toFixed(3), duck: S.duck ?? null, dip: c.dip ?? null,
      what: String(c.e.label ?? c.e.note ?? c.e.id ?? ''), cue: c.e.source === 'cue' ? c.e.id : null, scene: c.e.scene ?? c.e.id ?? '',
    });
  }
  return { voices: voices.filter((v) => v.start_n + Math.round(v.len * SR) > 0 && v.start_n < N), dropped, unmapped };
}

/** Mixes voices (kit files, already faded and through the room) into stereo Float32 arrays of round(duration · 48000) samples. */
export function mixVoices(voices, duration, dir = KIT_DIR) {
  const N = Math.round(duration * SR), L = new Float32Array(N), R = new Float32Array(N), cache = new Map();
  for (const v of voices) {
    if (!cache.has(v.file)) cache.set(v.file, readWav(resolve(dir, `${v.file}.wav`)));
    const w = cache.get(v.file), g = db(v.gain_db), th = ((v.pan + 1) * Math.PI) / 4;
    const gl = g * Math.cos(th) * Math.SQRT2, gr = g * Math.sin(th) * Math.SQRT2, p0 = v.start_n ?? Math.round(v.pos * SR);
    const skip = Math.max(0, -p0), nin = skip ? 12 : 0; // a sound that starts before the cut's first sample: its first samples are dropped, the rest fades in over 0.25 ms (no click)
    for (let i = skip; i < w.n && p0 + i < N; i++) {
      const k = i - skip < nin ? 0.5 - 0.5 * Math.cos((Math.PI * (i - skip)) / nin) : 1;
      L[p0 + i] += w.ch[0][i] * gl * k;
      R[p0 + i] += w.ch[1][i] * gr * k;
    }
  }
  return [L, R];
}

/** Opens the stage once and asks each cut for its events (cue list, scene events, placed clip events). */
async function fetchEvents(ids) {
  const { serve } = await import('../tools/serve.mjs');
  const { launch, openStage } = await import('../../film/tools/chrome.mjs');
  const server = await serve();
  const browser = await launch();
  const out = {};
  try {
    for (const id of ids) {
      const { context, page } = await openStage(browser, server.url, { w: 320, h: 180, fps: 30, shutter: 1, extra: `&cut=${id}` });
      out[id] = await page.evaluate(() => window.film.events());
      await context.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
  return out;
}

/** The cuts whose cue list holds every cue id of these events (one cut, unless the events carry no cue at all). */
export function cutsOf(events) {
  const ids = [...new Set(events.filter((e) => e.source === 'cue').map((e) => e.id))];
  return Object.keys(CUTS).filter((id) => ids.every((i) => CUTS[id].CUES.some((c) => c.id === i)));
}

/** Builds one cut's sfx stem + report. `events` must be that cut's own (checked by its cue ids). */
export async function buildSfx({ cutId = 'hero', events, outDir = AUDIO, duration = CUTS[cutId].DURATION, music = musicProbe(CUTS[cutId].offset) }) {
  const cut = CUTS[cutId];
  if (!cutsOf(events).includes(cutId)) throw new Error(`sfx: these events are not the ${cutId} cut's (cue ${events.find((e) => e.source === 'cue' && !cut.CUES.some((c) => c.id === e.id))?.id} is not in its timeline): were they written by the other cut's render?`);
  const stale = events.filter((e) => e.source === 'cue' && Math.abs(cut.CUES.find((c) => c.id === e.id).t - e.t) > 1e-5);
  if (stale.length) throw new Error(`sfx: the ${cutId} events are older than timeline.mjs (${stale.slice(0, 3).map((e) => `${e.id} is at ${e.t} s there, ${cut.CUES.find((c) => c.id === e.id).t} s now`).join('; ')}): run again with --fetch`);
  mkdirSync(outDir, { recursive: true });
  const { voices, dropped, unmapped } = plan(events, { cutId, duration, music });
  const [L, R] = mixVoices(voices, duration);
  let peak = 0;
  for (let i = 0; i < L.length; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  const f = outputs(cutId, outDir);
  writeWav(f.sfx, [L, R], SR);
  const bySound = {};
  for (const v of voices) bySound[v.sound] = (bySound[v.sound] ?? 0) + 1;
  const report = {
    cut: cutId, duration, samples: L.length, sampleRate: SR, offset: cut.offset, events: events.length, voices: voices.length, bySound,
    peakDbfs: +(20 * Math.log10(peak || 1e-9)).toFixed(2), unmappedCues: unmapped, silent: dropped,
    placed: voices.map((v) => ({ ...v, pos: +v.pos.toFixed(5), start: +Math.max(0, v.pos).toFixed(5), len: +v.len.toFixed(3) })),
  };
  writeFileSync(f.sfxEvents, `${JSON.stringify(report, null, 1)}\n`);
  return { wav: f.sfx, report };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = cli('node scripts/film3/audio/sfx.mjs', 'events → $FILM_OUT/audio/sfx.wav (hero) + sfx-reels.wav, with sfx-events*.json; no --cut builds every cut', {
    cut: '<hero|reels> one cut only (default every cut)',
    events: '<file> the events of the one cut named by --cut (default $FILM_OUT/build/events[-reels].json)',
    fetch: 'run the stage headless and read window.film.events() of each cut (writes build/events[-reels].json)',
    out: '<dir> output directory (default $FILM_OUT/audio)',
    duration: '<s> length of the sfx stem (default the cut’s DURATION; with --cut only)',
  });
  const ids = cutIds(a, 'sfx');
  if ((a.events || a.duration) && ids.length !== 1) { console.error('sfx: --events and --duration need --cut=<one cut>'); process.exit(2); }
  const fetched = a.fetch ? await fetchEvents(ids) : null;
  if (fetched) mkdirSync(BUILD, { recursive: true });
  for (const id of ids) {
    let events;
    if (fetched) {
      events = fetched[id];
      writeFileSync(outputs(id).events, `${JSON.stringify(events, null, 1)}\n`);
    } else {
      // the cut's own file, else build/events.json when that is this cut's (render.mjs writes it for the cut it rendered)
      const file = a.events ? resolve(a.events) : [outputs(id).events, resolve(BUILD, 'events.json')].find((p) => existsSync(p) && cutsOf(JSON.parse(readFileSync(p, 'utf8'))).includes(id));
      if (!file || !existsSync(file)) {
        console.error(`sfx: no ${id} events under ${BUILD}; run render.mjs --cut=${id} --events-only or pass --fetch`);
        process.exit(1);
      }
      events = JSON.parse(readFileSync(file, 'utf8'));
    }
    for (const c of events) if (c.replaces && !c.replaced) console.warn(`sfx: cue ${c.id} replaces no event (${c.replaces.scene}: "${c.replaces.label}…"); the scene's label changed?`);
    const { wav, report } = await buildSfx({ cutId: id, events, outDir: a.out ? resolve(a.out) : AUDIO, duration: Number(a.duration ?? CUTS[id].DURATION) });
    console.log(`sfx ${id}: ${report.voices} sounds from ${report.events} events (${report.silent.length} left silent), peak ${report.peakDbfs} dBFS → ${wav}`);
    console.log(`  ${Object.entries(report.bySound).map(([k, n]) => `${k} ${n}`).join(', ')}`);
    if (report.unmappedCues.length) console.warn(`  cues with no entry in sfxmap CUES (they fall back to their sfx/kind): ${report.unmappedCues.join(', ')}`);
  }
}
