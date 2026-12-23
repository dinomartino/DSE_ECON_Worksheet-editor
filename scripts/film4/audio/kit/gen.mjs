#!/usr/bin/env node
// Synthesises the kit from params.mjs into $FILM_MEDIA/audio/kit/: one 48 kHz stereo float WAV per sound and variant, and
// catalog.json (name → onset, length, notes, loudness). Deterministic: the same params give the same bytes. sfx.mjs runs it by
// itself when the kit is missing or older than its code. check.py measures what comes out.
//   node scripts/film4/audio/kit/gen.mjs [--dir=<dir>]
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KIT, ROOM, PEAK_DBFS, HIGHPASS } from './params.mjs';
import { SR, hz, secs, db, noise, biquad, room, place, fade, trimTail, peak, onsetIndex, maxMomentary } from './dsp.mjs';
import { writeWav } from '../wav.mjs';
import { KIT_DIR } from '../../paths.mjs';

const TAU = 2 * Math.PI;
const env = (t, attack, decay) => (t < attack ? 0.5 - 0.5 * Math.cos((Math.PI * t) / attack) : Math.exp(-(t - attack) / decay));
const tri = (ph) => (2 / Math.PI) * Math.asin(Math.sin(ph));
const mixInto = (dst, src, at = 0, g = 1) => { for (let i = 0; i < src.length && at + i < dst.length; i++) if (at + i >= 0) dst[at + i] += src[i] * g; };

/** Sine (+ optional triangle) of a gliding frequency f(t) under an envelope a(t). */
function tone(len, f, a, triangle = 0) {
  const x = new Float32Array(secs(len));
  let ph = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / SR;
    ph += (TAU * f(t)) / SR;
    x[i] = a(t) * (Math.sin(ph) * (1 - triangle) + tri(ph) * triangle);
  }
  return x;
}

const R = {
  tick(p, v) {
    const x = new Float32Array(secs(0.12));
    const n = biquad(biquad(noise(secs(p.noise.ms / 1000), v.seed), 'hp', p.noise.band[0], p.noise.q), 'lp', p.noise.band[1], p.noise.q);
    for (let i = 0; i < n.length; i++) x[i] += n[i] * env(i / SR, p.noise.attack, p.noise.decay) * 4;
    mixInto(x, tone(0.12, () => hz(v.body), (t) => db(p.body.level) * env(t, p.noise.attack, p.body.decay)));
    mixInto(x, tone(0.06, () => p.thump.hz, (t) => db(p.thump.level) * env(t, p.noise.attack, p.thump.decay)));
    return [{ id: v.id, x, anchor: 0, notes: [v.body] }];
  },
  plip(p) {
    return p.notes.map((nt) => {
      const f0 = hz(nt), k = 2 ** (p.glide.semis / 12);
      const f = (t) => f0 * (t < p.glide.dur ? k ** (1 - t / p.glide.dur) : 1);
      const x = tone(p.length, f, (t) => env(t, p.attack, p.decay), p.triangle);
      mixInto(x, tone(p.length, (t) => 2 * f(t), (t) => db(p.octave) * env(t, p.attack, p.decay / 2.5)));
      return { id: nt, x: biquad(x, 'lp', p.lowpass), anchor: 0, notes: [nt], glide: [[f0 * 2 ** (-0.35 / 12), f0 * k * 1.02]] };
    });
  },
  glint(p) {
    return Object.entries(p.chords).map(([name, notes]) => {
      const x = new Float32Array(secs(p.length));
      notes.forEach((nt, j) => {
        const f0 = hz(nt), lo = 2 ** (-p.flat / 1200);
        const f = (t) => f0 * (t < p.glideDur ? lo ** (1 - t / p.glideDur) : 1);
        const len = p.length - j * p.step;
        mixInto(x, tone(len, f, (t) => db(p.levels[j]) * env(t, p.attack, p.decay)), secs(j * p.step));
        mixInto(x, tone(len, (t) => 2 * f(t), (t) => db(p.levels[j] + p.partial2) * env(t, p.attack, p.decay / 2)), secs(j * p.step));
      });
      const b = biquad(biquad(noise(secs(p.breath.dur), 21), 'hp', p.breath.band[0]), 'lp', p.breath.band[1]);
      for (let i = 0; i < b.length; i++) x[i] += b[i] * db(p.breath.level) * Math.sin((Math.PI * i) / b.length) * 6;
      return { id: name, x: biquad(x, 'lp', p.lowpass), anchor: 0, notes };
    });
  },
  bloom(p, v) {
    const S = v.swell, T = v.thump, P = v.pad, C = v.crash, at = secs(S.length);
    const x = new Float32Array(at + secs(P.length));
    // lead-in: a chord swelling as (t / L)^curve with noise whose low-pass opens upward, gone `gap` s before the hit
    const tonal = new Float32Array(at);
    for (const nt of S.notes) mixInto(tonal, tone(S.length, () => hz(nt), () => 1));
    const [n0, n1] = S.noiseSweep, tn = biquad(tonal, 'lp', S.lowpass);
    const sn = biquad(noise(at, 31), 'lp', (i) => n0 * (n1 / n0) ** (i / at));
    const cut = S.length - S.gap, fl = 0.03; // raised-cosine release over fl s, silent from `cut`
    const sw = new Float32Array(at);
    for (let i = 0; i < at; i++) {
      const t = i / SR, rel = t < cut - fl ? 1 : t < cut ? 0.5 + 0.5 * Math.cos((Math.PI * (t - cut + fl)) / fl) : 0;
      sw[i] = (tn[i] / S.notes.length + sn[i] * db(S.noise) * 3) * (t / S.length) ** S.curve * rel * db(S.level);
    }
    mixInto(x, sw);
    // the hit: a round thump, a felt tap, a short crash of band-passed noise
    const f1 = hz(T.to), th = (t) => f1 * (T.from / f1) ** Math.max(0, 1 - t / T.glide);
    mixInto(x, tone(2.4, th, (t) => env(t, T.attack, T.decay)), at);
    mixInto(x, tone(2.4, (t) => 2 * th(t), (t) => db(T.octave) * env(t, T.attack, T.decay * 0.7)), at);
    const felt = biquad(noise(secs(T.felt.dur), 33), 'lp', T.felt.lowpass);
    mixInto(x, fade(felt, 0.002, T.felt.dur / 2), at, db(T.felt.level) * 4);
    const cn = biquad(biquad(noise(secs(1.6), 35), 'hp', C.band[0]), 'lp', C.band[1]);
    for (let i = 0; i < cn.length; i++) cn[i] *= env(i / SR, C.attack, C.decay);
    mixInto(x, cn, at, db(C.level) * 3);
    const pad = new Float32Array(secs(P.length));
    P.notes.forEach((nt, j) => {
      for (const c of [-P.detune, P.detune]) {
        const f = hz(nt) * 2 ** (c / 1200);
        mixInto(pad, tone(P.length, () => f, (t) => db(P.levels[j]) * env(t, P.attack, P.decay) * (1 - P.trem.depth * (0.5 + 0.5 * Math.sin(TAU * P.trem.hz * t + j)))), 0, 0.5);
      }
    });
    mixInto(x, biquad(pad, 'lp', P.lowpass), at, db(P.level));
    return [{ id: v.id, x, anchor: S.length, notes: [T.to, ...P.notes], lead: S.notes, glide: [[f1 * 0.98, T.from * 1.02]] }]; // the hit starts at S.length; its onset is found in synthKit
  },
  bell(p, v) {
    const x = new Float32Array(secs(p.length));
    for (const [nt, lv] of v.notes) {
      const f = hz(nt);
      let pc = 0, pm = 0, ps = 0;
      for (let i = 0; i < x.length; i++) {
        const t = i / SR, I = p.index[1] + (p.index[0] - p.index[1]) * Math.exp(-t / p.indexDecay);
        const a = t < p.attack ? t / p.attack : p.fastShare * Math.exp(-t / p.decay[0]) + (1 - p.fastShare) * Math.exp(-t / p.decay[1]);
        pm += (TAU * f) / SR; pc += (TAU * f) / SR; ps += (TAU * f * p.shimmer.ratio) / SR;
        x[i] += db(lv) * (a * Math.sin(pc + I * Math.sin(pm)) + db(p.shimmer.level) * Math.exp(-t / p.shimmer.decay) * Math.sin(ps));
      }
    }
    return [{ id: v.id, x: biquad(x, 'lp', p.lowpass), anchor: 0, notes: v.notes.map((n) => n[0]) }];
  },
};

/**
 * Every kit file: { name, sound, ch: [L, R], anchor (s), anchor_n (sample), peak, notes }. The anchor is the sample that sfx.mjs puts
 * on the cue's own sample: the sound's onset (dsp.mjs onsetIndex: 25 % of its attack's peak). A file whose onset lies far from where
 * its recipe starts it fails here (a swell louder than its hit would pull the onset into the riser).
 */
export function synthKit() {
  const ir = room(ROOM), out = [];
  for (const [sound, p] of Object.entries(KIT)) {
    for (const part of (p.variants ?? [null]).flatMap((v) => R[sound](p, v))) {
      const x = fade(biquad(part.x, 'hp', HIGHPASS), p.fade[0], p.fade[1]); // the kick and sub of the track own what is below
      let ch = trimTail(place(x, ir, p.wet));
      const g = db(PEAK_DBFS) / peak(ch);
      ch = ch.map((c) => c.map((s) => s * g));
      const name = `${sound}-${part.id}`;
      let anchorN = onsetIndex(ch, part.anchor);
      // the onset window sits around the onset itself (verify.mjs reads the stem the same way, around the cue): settle on it
      for (let k = 0; k < 4 && anchorN >= 0; k++) {
        const again = onsetIndex(ch, anchorN / SR);
        if (again === anchorN) break;
        anchorN = again;
      }
      if (anchorN < 0 || Math.abs(anchorN / SR - part.anchor) > 0.012) throw new Error(`kit: ${name}: onset at ${(anchorN / SR).toFixed(4)} s is not where its recipe starts it (${part.anchor.toFixed(4)} s)`);
      out.push({ name, sound, ch, anchor: anchorN / SR, anchor_n: anchorN, peak: peak(ch), notes: part.notes, lead: part.lead ?? [], glide: part.glide ?? [], wet: p.wet });
    }
  }
  return out;
}

const kitHash = () => ['./params.mjs', './gen.mjs', './dsp.mjs'].reduce((h, f) => h.update(readFileSync(new URL(f, import.meta.url))), createHash('sha1')).digest('hex').slice(0, 12);

export function writeKit(dir = KIT_DIR) {
  mkdirSync(dir, { recursive: true });
  const files = synthKit().map((f) => {
    writeWav(resolve(dir, `${f.name}.wav`), f.ch, SR);
    const m = maxMomentary(f.ch);
    return { name: f.name, sound: f.sound, anchor_n: f.anchor_n, anchor_s: +f.anchor.toFixed(5), peak: +f.peak.toFixed(4), duration_s: +(f.ch[0].length / SR).toFixed(4), notes: f.notes, ...(f.lead.length ? { lead: f.lead } : {}), ...(f.glide.length ? { glide: f.glide.map((r) => r.map((v) => +v.toFixed(1))) } : {}), wet: f.wet, lufs: +m.lufs.toFixed(2), loudest_s: m.at };
  });
  writeWav(resolve(dir, 'room-ir.wav'), room(ROOM), SR); // for check.py (RT60)
  writeFileSync(resolve(dir, 'catalog.json'), `${JSON.stringify({ hash: kitHash(), files }, null, 1)}\n`);
  return files;
}

/** The catalogue of the kit, made again when it is missing or older than its code. */
export function ensureKit(dir = KIT_DIR) {
  const file = resolve(dir, 'catalog.json');
  const cat = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  return cat?.hash === kitHash() ? cat.files : writeKit(dir);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv.find((a) => a.startsWith('--dir='))?.slice(6);
  for (const c of writeKit(dir ? resolve(dir) : KIT_DIR)) console.log(`${c.name.padEnd(14)} ${c.duration_s.toFixed(2)} s  onset ${c.anchor_s.toFixed(4)}  ${c.lufs.toFixed(1)} LUFS(M)  ${c.notes.join(' ')}`);
}
