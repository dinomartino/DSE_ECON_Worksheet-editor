#!/usr/bin/env python3
# Checks the synthesised kit from DSP, since nobody can listen in CI (FILM.md §6): per file a
# small spectrogram PNG (demo-media/film-promo/audio/kit/spec/, only when matplotlib is installed), and
#   onset/offset  the first 2 ms and last 15 ms rise/fall smoothly (no step: |x| at the very
#                 first and last sample < 1 % of peak, and the first 1 ms stays under 50 % of peak: a rise of at least 2 ms)
#   harshness     energy above 8 kHz < 1 % of the file's energy
#   pitch         detected f0 of each intended note (spectral peak near it, ±50 cents) vs intended: within 15 cents
#   key           every intended note's pitch class is in the music's scale (harmony.json, beside this file: C natural
#                 minor for Digital Clouds), and in a tonal file (plip, glint, chapter, bell, bloom, hit) every
#                 strong sustained spectral peak (within 20 dB of the strongest, 150 Hz..4 kHz, from 120 ms after the
#                 onset; the range a glide crosses, catalog `glide`, is exempt) is a harmonic (1..8) of an intended note or sits
#                 within 30 cents of a note of the scale: nothing off key can sneak in. A lead-in (bloom's swell,
#                 catalog `lead`) is checked the same way in the window before the hit
#   low end       nothing below 90 Hz: under 0.5 % of the energy (the track's kick and sub own that)
#   room          RT60 of room-ir.wav (Schroeder, T20 ×3) in 0.4..0.8 s; wet share ≤ 0.25
# numpy only (+ matplotlib for the pictures when present). Exit 1 on any failure.
#   python3 -I scripts/film3/audio/kit/check.py [<kit dir>]
import json, os, struct, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
def main_root():
    d = HERE
    while d != '/' and not os.path.isdir(os.path.join(d, 'demo-media/film-promo')):
        d = os.path.dirname(d)
    return d
KIT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(main_root(), 'demo-media/film-promo/audio/kit')
SPEC = os.path.join(KIT, 'spec')
cat = json.load(open(os.path.join(KIT, 'catalog.json')))['files']
HARMONY = json.load(open(os.path.join(HERE, 'harmony.json')))
SCALE = HARMONY['scale']
PC = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
SCALE_PC = {NAMES.index(n) for n in SCALE}
TONAL = {'plip', 'glint', 'chapter', 'bell', 'bloom', 'hit'}
STRAY_DB = 20  # a sustained peak this close to the strongest must be explained (harmonic of an intended note, or in key)

def hz(n):
    acc = 1 if '#' in n else -1 if n[1:2] == 'b' and len(n) > 2 else 0
    return 440 * 2 ** (((int(n[-1]) + 1) * 12 + PC[n[0]] + acc - 69) / 12)
def pcname(n):
    return n[:-1]

def read_wav(path):
    """(samples [n, ch] float64, sr) of a PCM 16/24/32 or float32 WAV, plain or WAVE_FORMAT_EXTENSIBLE."""
    b = open(path, 'rb').read()
    p, fmt, data = 12, None, None
    while p + 8 <= len(b):
        cid, sz = b[p:p + 4], struct.unpack('<I', b[p + 4:p + 8])[0]
        if cid == b'fmt ':
            tag, ch, sr, _, _, bits = struct.unpack('<HHIIHH', b[p + 8:p + 24])
            if tag == 0xFFFE:
                tag = struct.unpack('<H', b[p + 32:p + 34])[0]
            fmt = (tag, ch, sr, bits)
        if cid == b'data':
            data = b[p + 8:p + 8 + sz]
        p += 8 + sz + (sz & 1)
    tag, ch, sr, bits = fmt
    if tag == 3 and bits == 32:
        x = np.frombuffer(data, dtype='<f4').astype(np.float64)
    elif tag == 1 and bits == 16:
        x = np.frombuffer(data, dtype='<i2') / 32768.0
    else:
        sys.exit(f'check: {path}: unsupported WAV (tag {tag}, {bits} bits)')
    return x[:len(x) // ch * ch].reshape(-1, ch), sr

try:
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    os.makedirs(SPEC, exist_ok=True)
except ImportError:
    plt = None

bad = []
rows = []
for c in cat:
    x, sr = read_wav(os.path.join(KIT, c['name'] + '.wav'))
    m = x.mean(1); pk = np.abs(x).max()
    first, last = np.abs(x[0]).max() / pk, np.abs(x[-1]).max() / pk
    early = np.abs(x[:int(0.001 * sr)]).max() / pk  # a ≥ 2 ms raised-cosine rise is ≤ 50 % at 1 ms
    a0 = int(c['anchor_s'] * sr)
    # the anchor's own onset (bloom: the thump; air: its peak is soft anyway)
    spec = np.abs(np.fft.rfft(m * np.hanning(len(m)))) ** 2
    f = np.fft.rfftfreq(len(m), 1 / sr)
    hi = spec[f > 8000].sum() / spec.sum()
    lo = spec[f < 90].sum() / spec.sum()
    ok = first < 0.01 and last < 0.01 and early < 0.5 and hi < 0.01 and lo < 0.005
    pitch = []
    seg = m[a0:a0 + int(0.5 * sr)] if c['sound'] != 'bloom' else m[a0 + int(0.15 * sr):a0 + int(1.2 * sr)]
    S = np.abs(np.fft.rfft(seg * np.hanning(len(seg)), 1 << 18)); F = np.fft.rfftfreq(1 << 18, 1 / sr)
    for n in c['notes']:
        t = hz(n); w = (F > t * 2 ** (-50 / 1200)) & (F < t * 2 ** (50 / 1200))
        got = F[w][np.argmax(S[w])]
        cents = 1200 * np.log2(got / t)
        pitch.append(f'{n} {t:.1f}→{got:.1f} ({cents:+.0f}c)')
        if abs(cents) > 15: ok = False
    # the lead-in (bloom's swell, before the hit): its own notes, found in the pre-hit window
    lead = c.get('lead', [])
    if lead:
        pre = m[:max(a0 - int(0.03 * sr), 1)]
        Sp = np.abs(np.fft.rfft(pre * np.hanning(len(pre)), 1 << 18)); Fp = np.fft.rfftfreq(1 << 18, 1 / sr)
        for n in lead:
            t = hz(n); w = (Fp > t * 2 ** (-50 / 1200)) & (Fp < t * 2 ** (50 / 1200))
            cents = 1200 * np.log2(Fp[w][np.argmax(Sp[w])] / t)
            pitch.append(f'lead {n} ({cents:+.0f}c)')
            if abs(cents) > 15: ok = False
    # key: the intended notes are in the scale; no strong sustained peak is off key (the first 120 ms after the
    # onset are skipped: a glide into a note smears across the semitones it crosses, by design)
    off = [n for n in c['notes'] + lead if NAMES.index(pcname(n)) not in SCALE_PC]
    stray = []
    if c['sound'] in TONAL:
        for lo_, hi_, notes in [(a0 + int(0.12 * sr), len(m), c['notes'])] + ([(0, max(a0 - int(0.03 * sr), 1), lead)] if lead else []):
            part = m[lo_:hi_]
            if len(part) < int(0.05 * sr): continue
            W = np.abs(np.fft.rfft(part * np.hanning(len(part)), 1 << 19)); FW = np.fft.rfftfreq(1 << 19, 1 / sr)
            band = (FW >= 150) & (FW <= 4000)  # below 150 Hz the room's modes put skirts beside a low note (the pitch check covers it)
            fb, ab = FW[band], W[band]
            peaks = np.where((ab[1:-1] > ab[:-2]) & (ab[1:-1] >= ab[2:]) & (ab[1:-1] > W.max() * 10 ** (-STRAY_DB / 20)))[0] + 1
            for j in peaks:
                fr = fb[j]
                if any(abs(1200 * np.log2(fr / (k * hz(n)))) <= 30 for n in notes for k in range(1, 9)):
                    continue
                if any(a <= fr <= b for a, b in c.get('glide', [])):
                    continue  # the smear of a glide into a note (its reverb tail carries it past the first 120 ms)
                semi = 12 * np.log2(fr / 440.0) + 9
                if abs(semi - round(semi)) * 100 <= 30 and round(semi) % 12 in SCALE_PC:
                    continue
                stray.append(f'{fr:.0f} Hz ({20 * np.log10(ab[j] / W.max()):.0f} dB)')
    if off or stray: ok = False
    if not ok: bad.append(c['name'])
    rows.append(f"{'ok ' if ok else 'BAD'} {c['name']:<12} first {first*100:4.1f}% last {last*100:4.1f}% 1ms {early*100:4.0f}%  >8k {hi*100:5.2f}%  <90 {lo*100:5.2f}%  wet {c['wet']:.2f}  {'; '.join(pitch)}" + (f"  OFF-KEY notes {off}" if off else '') + (f"  STRAY peaks {stray[:6]}" if stray else ''))
    if plt:
        fig = plt.figure(figsize=(3.2, 1.6), dpi=100)
        P, _, _, _ = plt.specgram(m, NFFT=1024, Fs=sr, noverlap=768, cmap='magma')
        plt.clf(); plt.specgram(m, NFFT=1024, Fs=sr, noverlap=768, cmap='magma', vmin=10 * np.log10(P.max()) - 80)  # an 80 dB window
        plt.ylim(0, 10000); plt.title(c['name'], fontsize=7); plt.xticks(fontsize=5); plt.yticks(fontsize=5)
        plt.tight_layout(); fig.savefig(os.path.join(SPEC, c['name'] + '.png')); plt.close(fig)

ir, sr = read_wav(os.path.join(KIT, 'room-ir.wav'))
rts = []
for ch in ir.T:
    edc = np.cumsum((ch ** 2)[::-1])[::-1]; edc = 10 * np.log10(edc / edc[0] + 1e-30)
    t5, t25 = np.argmax(edc <= -5) / sr, np.argmax(edc <= -25) / sr
    rts.append(3 * (t25 - t5))
rt = float(np.mean(rts))
print('\n'.join(rows))
print(f'room RT60 {rt:.2f} s (T20 x3, broadband); max wet share {max(c["wet"] for c in cat):.2f}')
print(f'key: {HARMONY["key"]["tonic"]} {HARMONY["key"]["mode"]}, scale {" ".join(SCALE)}; {sum(len(c["notes"]) for c in cat)} intended notes in {len(cat)} files')
if not (0.4 <= rt <= 0.8) or max(c['wet'] for c in cat) > 0.25: bad.append('room')
if bad:
    print('check: FAIL', bad); sys.exit(1)
print(f'check: all {len(cat)} files pass' + (f'; spectrograms in {SPEC}' if plt else ''))
