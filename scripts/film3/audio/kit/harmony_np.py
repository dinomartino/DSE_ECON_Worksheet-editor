#!/usr/bin/env python3
# The music's harmony and accents for the synthesised SFX kit (FILM.md §3): the NUMPY-ONLY twin of
# harmony.py (Zo has no librosa, soundfile or scipy). It writes the same harmony.json beside this
# file (committed): the key, per-section keys, the chord on every beat, and the accent strength of
# every eighth pulse (onset strength, percentile 0..100 over the track). The format is harmony.py's:
#   { source, key {tonic, mode, r}, scale [..], sections [{t, label, tonic, mode, r}], beat, pulse,
#     chords [{t, chord, tones, fit}], accents [{t, pct}] }
# with times in TRACK seconds (sfx.mjs adds the cut's offset).
#
# How it listens, since nobody can listen in CI:
#   chroma   one per beat of the grid: the strong, in-tune spectral peaks (80 Hz..2.2 kHz, within 35 cents
#            of a semitone) of the beat's Hann-windowed spectrum, folded to 12 pitch classes
#   key      Krumhansl profiles on the mean of the beats' unit chroma, whole track and per grid section
#   chords   the diatonic triads of the key (a minor key also gets its major V) plus, for the opening grid
#            section, those of every other key that fits it within 0.10 of its best correlation (the opening
#            of Digital Clouds leans A-flat major, the related key area); each beat scores the cosine of its
#            chroma with each triad (root 1.3, third 1, fifth 1); Viterbi picks one path per track: a change
#            costs little on a bar line, more on beat 3 and most elsewhere, so the harmony moves with
#            the bars (the loops of this track are 1 chord per bar or per 2 bars). Voicings with a 7th or
#            9th (Cm7, Ab maj9, Eb 6 share five pitch classes here) tie at triad level: trust the key and
#            the pitch-class set, not the exact label of a chord that scores within 0.05 of its neighbour
#   accents  mel-band spectral flux (64 bands, dB, positive differences), the loudest frame within
#            35 ms of each eighth pulse, as a percentile over the track's pulses
#
#   python3 -I scripts/film3/audio/kit/harmony_np.py scripts/film3/beatgrid.<slug>.json demo-media/film-promo/audio/music/<slug>.norm.wav
#   python3 -I scripts/film3/audio/kit/harmony_np.py --grid-check scripts/film3/beatgrid.<slug>.json <track.norm.wav>   (the beat lattice of the audio, no write)
import json, os, struct, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
MAJ = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
MIN = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11]
MINOR_STEPS = [0, 2, 3, 5, 7, 8, 10]
CHORD_NO_CHANGE = 0.0     # Viterbi cost of keeping a chord
CHANGE_COST = {0: 0.04, 2: 0.16}  # of changing it on beat 1 / beat 3 of a bar; other beats cost 0.5
DEFAULT_CHANGE = 0.5


def read_wav(path):
    """(mono float64, sr) of a PCM 16/24/32 or float32 WAV, plain or WAVE_FORMAT_EXTENSIBLE (ffmpeg's)."""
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
        x = np.frombuffer(data, dtype='<f4')
    elif tag == 1 and bits == 16:
        x = np.frombuffer(data, dtype='<i2') / 32768.0
    elif tag == 1 and bits == 32:
        x = np.frombuffer(data, dtype='<i4') / 2147483648.0
    elif tag == 1 and bits == 24:
        a = np.frombuffer(data, dtype=np.uint8).reshape(-1, 3).astype(np.int32)
        v = a[:, 0] | (a[:, 1] << 8) | (a[:, 2] << 16)
        x = np.where(v & 0x800000, v - 0x1000000, v) / 8388608.0
    else:
        sys.exit(f'harmony_np: {path}: unsupported WAV (tag {tag}, {bits} bits)')
    n = len(x) // ch
    return x[:n * ch].reshape(n, ch).mean(1).astype(np.float64), sr


def fast_len(n):
    """The next length with only the prime factors 2, 3 and 5 (a fast FFT)."""
    while True:
        m = n
        for f in (2, 3, 5):
            while m % f == 0:
                m //= f
        if m == 1:
            return n
        n += 1


def keys_of(v):
    """Every key (tonic, mode) with its Krumhansl correlation, best first."""
    rs = sorted(((float(np.corrcoef(v, np.roll(p, i))[0, 1]), i, q) for i in range(12) for p, q in ((MAJ, 'major'), (MIN, 'minor'))), reverse=True)
    return [{'tonic': NAMES[i], 'mode': q, 'r': round(r, 3)} for r, i, q in rs]


def key_of(v):
    return keys_of(v)[0]


# ---- chroma -------------------------------------------------------------------------------------
def beat_chroma(seg, sr, nfft=1 << 16, lo=80.0, hi=2200.0, rel=0.12, tol=0.35):
    """12 pitch-class weights of one segment: its strong spectral peaks that sit within `tol` semitones of a note."""
    mag = np.abs(np.fft.rfft(seg * np.hanning(len(seg)), nfft))
    f = np.fft.rfftfreq(nfft, 1 / sr)
    sel = (f >= lo) & (f <= hi)
    fs, a = f[sel], mag[sel]
    pk = (a[1:-1] > a[:-2]) & (a[1:-1] >= a[2:]) & (a[1:-1] > rel * a.max())
    idx = np.where(pk)[0] + 1
    al, be, ga = np.log(a[idx - 1] + 1e-12), np.log(a[idx] + 1e-12), np.log(a[idx + 1] + 1e-12)
    fi = fs[idx] + 0.5 * (al - ga) / (al - 2 * be + ga + 1e-12) * (fs[1] - fs[0])  # parabolic peak interpolation
    s = 12 * np.log2(fi / 440.0) + 9
    r = np.round(s)
    ok = np.abs(s - r) <= tol
    v = np.zeros(12)
    for pc, w in zip(r[ok].astype(int) % 12, a[idx][ok]):
        v[pc] += w
    return v


def beat_chromas(y, sr, grid):
    """(times, chroma matrix): one row per beat from two beats before the first downbeat to the audible end."""
    beat = grid['beat']
    ts = np.arange(grid['firstDownbeat'] - 2 * beat, grid['audibleEnd'] - 0.5 * beat, beat)
    rows, kept = [], []
    for t in ts:
        a, b = int(round(t * sr)), int(round((t + beat) * sr))
        if a < 0 or b > len(y) or b - a < sr * beat * 0.9:
            continue
        rows.append(beat_chroma(y[a:b], sr))
        kept.append(t)
    return np.array(kept), np.array(rows)


# ---- chords -------------------------------------------------------------------------------------
def triad(root, minor):
    third, fifth = (root + (3 if minor else 4)) % 12, (root + 7) % 12
    tpl = np.zeros(12)
    tpl[root], tpl[third], tpl[fifth] = 1.3, 1.0, 1.0
    return {'chord': NAMES[root] + ('m' if minor else ''), 'tones': [NAMES[root], NAMES[third], NAMES[fifth]], 'tpl': tpl / np.linalg.norm(tpl)}


def diatonic(tonic, mode):
    """The diatonic triads of a key, major or minor (the diminished one left out). A minor key keeps its natural-minor
    triads only (the minor v, no harmonic-minor major V): a major V would put a leading tone into a track whose
    notes all sit on the natural minor scale (86.9 % of the chroma energy of Digital Clouds)."""
    steps = MAJOR_STEPS if mode == 'major' else MINOR_STEPS
    sc = [(tonic + s) % 12 for s in steps]
    out = []
    for d in range(7):
        r, t3, t5 = sc[d], sc[(d + 2) % 7], sc[(d + 4) % 7]
        if (t5 - r) % 12 != 7:
            continue  # diminished: never carries this track
        out.append(triad(r, (t3 - r) % 12 == 3))
    return out


RELATED = 0.10  # the opening section also takes the triads of every other key within this correlation of its best


def chord_sets(key, sections, opening):
    """One triad list per section: the key's triads; the opening section (a related key area) adds those of the keys
    that fit it nearly as well (`opening` = keys_of its chroma)."""
    base = diatonic(NAMES.index(key['tonic']), key['mode'])
    have = {c['chord'] for c in base}
    extra = []
    for k in opening:
        if k['r'] < opening[0]['r'] - RELATED:
            break
        if (k['tonic'], k['mode']) != (key['tonic'], key['mode']):
            extra += [c for c in diatonic(NAMES.index(k['tonic']), k['mode']) if c['chord'] not in have and c['chord'] not in [e['chord'] for e in extra]]
    return [base + (extra if i == 0 else []) for i in range(len(sections))]


def decode(V, ts, grid, sections, key, opening):
    """Viterbi over the beats. Returns (the chord of each beat, the cosine of every beat with every chord, the chord pool)."""
    sets = chord_sets(key, sections, opening)
    pool = []  # every triad any section may use, once
    for ss in sets:
        for c in ss:
            if c['chord'] not in [p['chord'] for p in pool]:
                pool.append(c)
    index = {c['chord']: i for i, c in enumerate(pool)}
    sec_of = [max((i for i, s in enumerate(sections) if s['t'] <= t + 1e-6), default=0) for t in ts]
    n, k = len(ts), len(pool)
    score = np.full((n, k), -1.0)
    for b in range(n):
        for c in sets[sec_of[b]]:
            score[b, index[c['chord']]] = float(V[b] @ c['tpl'])
    pos = [int(round((t - grid['firstDownbeat']) / grid['beat'])) % 4 for t in ts]
    best = np.zeros((n, k)); back = np.zeros((n, k), dtype=int)
    best[0] = score[0]
    for b in range(1, n):
        cost = CHANGE_COST.get(pos[b], DEFAULT_CHANGE)
        for j in range(k):
            stay = best[b - 1, j] - CHORD_NO_CHANGE
            move_i = int(np.argmax(best[b - 1]))
            move = best[b - 1, move_i] - cost
            if stay >= move:
                best[b, j], back[b, j] = stay + score[b, j], j
            else:
                best[b, j], back[b, j] = move + score[b, j], move_i
        best[b][score[b] <= -1.0] = -1e9  # a chord outside the section's set
    path = [int(np.argmax(best[-1]))]
    for b in range(n - 1, 0, -1):
        path.append(int(back[b, path[-1]]))
    path.reverse()
    return [pool[i] for i in path], score, pool


# ---- accents ------------------------------------------------------------------------------------
def mel_filters(sr, nfft, n_mels, fmin, fmax):
    mel = lambda f: 2595 * np.log10(1 + f / 700.0)
    inv = lambda m: 700 * (10 ** (m / 2595) - 1)
    pts = inv(np.linspace(mel(fmin), mel(fmax), n_mels + 2))
    fr = np.fft.rfftfreq(nfft, 1 / sr)
    fb = np.zeros((n_mels, len(fr)))
    for i in range(n_mels):
        l, c, r = pts[i], pts[i + 1], pts[i + 2]
        fb[i] = np.maximum(0, np.minimum((fr - l) / (c - l), (r - fr) / (r - c)))
    return fb / np.maximum(fb.sum(1, keepdims=True), 1e-12)


def onset_strength(y, sr, nfft=1024, hop=256, n_mels=64):
    """(frame centre times, mel spectral flux): the mean over bands of the positive dB difference between frames."""
    fb = mel_filters(sr, nfft, n_mels, 30.0, 12000.0)
    win = np.hanning(nfft)
    nfr = (len(y) - nfft) // hop
    db = np.zeros((nfr, n_mels))
    for s in range(0, nfr, 2048):
        e = min(nfr, s + 2048)
        fr = y[(np.arange(s, e)[:, None] * hop + np.arange(nfft)[None, :])] * win
        db[s:e] = 10 * np.log10(np.maximum((np.abs(np.fft.rfft(fr, axis=1)) ** 2) @ fb.T, 1e-10))
    db = np.maximum(db, db.max() - 80)
    env = np.maximum(np.diff(db, axis=0, prepend=db[:1]), 0).mean(1)
    return (np.arange(nfr) * hop + nfft / 2) / sr, env


# ---- the beat lattice of the audio ----------------------------------------------------------------
def band(sig, sr, lo, hi):
    n = fast_len(len(sig))
    F = np.fft.rfft(sig, n)
    f = np.fft.rfftfreq(n, 1 / sr)
    ramp = lambda a, b: np.clip((f - a) / (b - a), 0, 1)
    return np.fft.irfft(F * ramp(lo * 0.8, lo) * (1 - ramp(hi, hi * 1.25)), n)[:len(sig)]


def grid_check(y, sr, grid):
    """Fits t = t0 + k·beat to the clean attacks of the 40-160 Hz band (kick and bass) and prints the lattice."""
    env = np.maximum(band(np.abs(band(y, sr, 40, 160)), sr, 0.01, 90), 0)
    d = env[:len(env) // 48 * 48].reshape(-1, 48).mean(1)  # 1 ms
    d = d / d.max()
    ons, i = [], 30
    while i < len(d) - 100:
        if d[i - 25:i].max() < 0.03:
            seg = d[i:i + 80]
            j = int(np.argmax(seg > 0.06)) if (seg > 0.06).any() else -1
            if j >= 0 and seg.max() > 0.25:
                ons.append(i + j)
                i += j + 120
                continue
        i += 1
    ons = np.array(ons) / 1000.0
    T, t0 = grid['beat'], grid['firstDownbeat']
    for _ in range(8):
        k = np.round((ons - t0) / T)
        res = ons - (t0 + k * T)
        ok = np.abs(res) < 0.030
        A = np.vstack([np.ones(ok.sum()), k[ok]]).T
        t0, T = np.linalg.lstsq(A, ons[ok], rcond=None)[0]
    k = np.round((ons - t0) / T)
    res = ons - (t0 + k * T)
    ok = np.abs(res) < 0.030
    hist = np.bincount(k[ok].astype(int) % 4, minlength=4)
    print(f'grid: beat {grid["beat"]} s, first downbeat {grid["firstDownbeat"]} s (the file)')
    print(f'lattice of the audio: beat {T:.6f} s ({60 / T:.3f} BPM), t0 {t0:.5f} s (the 6% threshold lags the attack by about 6 ms)')
    print(f'  {int(ok.sum())} of {len(ons)} clean attacks within 30 ms, rms {np.sqrt(np.mean(res[ok] ** 2)) * 1000:.2f} ms, max {np.abs(res[ok]).max() * 1000:.1f} ms')
    print(f'  attacks on beats 1..4 of the grid\'s bars: {hist.tolist()}   (a bar line is where beat 1 dominates)')
    last = int((len(d) / 1000 - t0) // T)
    end_off = (grid['firstDownbeat'] + last * grid['beat'] - (t0 + last * T)) * 1000
    print(f'  the file\'s grid at beat {last} (track second {grid["firstDownbeat"] + last * grid["beat"]:.2f}) is {end_off:+.1f} ms from the re-fitted lattice there (beat 0: {(grid["firstDownbeat"] - t0) * 1000:+.1f} ms, the threshold lag)')


# ---- main ---------------------------------------------------------------------------------------
def main(argv):
    check = '--grid-check' in argv
    argv = [a for a in argv if a != '--grid-check']
    if len(argv) != 2:
        sys.exit('usage: harmony_np.py [--grid-check] <beatgrid.<slug>.json> <track.norm.wav>')
    grid = json.load(open(argv[0]))
    wav = argv[1]
    y, sr = read_wav(wav)
    if check:
        return grid_check(y, sr, grid)

    ts, C = beat_chromas(y, sr, grid)
    V = C / (np.linalg.norm(C, axis=1, keepdims=True) + 1e-9)
    key = key_of(V.mean(0))
    secs = grid['sections']
    sections, opening = [], []
    for i, s in enumerate(secs):
        end = secs[i + 1]['t'] if i + 1 < len(secs) else grid['audibleEnd']
        m = (ts >= s['t']) & (ts < end)
        ks = keys_of(V[m].mean(0))
        if i == 0:
            opening = ks
        sections.append({'t': s['t'], 'label': s['label'], **ks[0]})
    tonic = NAMES.index(key['tonic'])
    scale = [NAMES[(tonic + s) % 12] for s in (MAJOR_STEPS if key['mode'] == 'major' else MINOR_STEPS)]

    path, score, pool = decode(V, ts, grid, sections, key, opening)
    # `pcs`: the beat's own chroma (C, C#, D … B; 1 = the strongest note of the beat): what the music really holds, which the
    # chord label only approximates (sfx.mjs moves a pitched sound off a chord tone the music does not play on that beat)
    chords = [{'t': round(float(t), 4), 'chord': c['chord'], 'tones': c['tones'], 'fit': round(float(score[b, [p['chord'] for p in pool].index(c['chord'])]), 3),
               'pcs': [round(float(x), 2) for x in C[b] / max(C[b].max(), 1e-9)]} for b, (t, c) in enumerate(zip(ts, path))]

    et, env = onset_strength(y, sr)
    pulses = np.arange(grid['firstDownbeat'] - 4 * grid['pulse'], grid['audibleEnd'], grid['pulse'])
    strength = np.array([env[(et >= p - 0.035) & (et <= p + 0.035)].max() if ((et >= p - 0.035) & (et <= p + 0.035)).any() else 0.0 for p in pulses])
    rank = np.array([100.0 * (strength < s).mean() for s in strength])
    accents = [{'t': round(float(p), 4), 'pct': int(round(r))} for p, r in zip(pulses, rank)]

    out = {'source': os.path.basename(wav), 'key': key, 'scale': scale, 'sections': sections,
           'beat': grid['beat'], 'pulse': grid['pulse'], 'chords': chords, 'accents': accents}
    with open(os.path.join(HERE, 'harmony.json'), 'w') as f:
        json.dump(out, f, separators=(',', ':'))
        f.write('\n')

    print('key', key, 'scale', scale)
    for s in sections:
        print(' ', s['label'], s['t'], s['tonic'], s['mode'], s['r'])
    from collections import Counter
    print('chords', Counter(c['chord'] for c in chords).most_common())
    # the table a person can read: the chord of each bar (the chord on its beats, collapsed) and the confidence
    raw = np.argmax(np.where(score > -1.0, score, -1.0), axis=1)
    agree = np.mean([pool[raw[b]]['chord'] == path[b]['chord'] for b in range(len(path))])
    fits = np.array([c['fit'] for c in chords])
    print(f'confidence: mean fit {fits.mean():.2f}, {100 * (fits >= 0.75).mean():.0f} % of beats fit >= 0.75, {100 * agree:.0f} % of beats agree with the raw per-beat best chord')
    print('bar table (bar: chord per beat, collapsed):')
    first = grid['firstDownbeat']
    by_bar = {}
    for b, t in enumerate(ts):
        k = int(np.floor((t - first) / (4 * grid['beat']) + 1e-6))
        by_bar.setdefault(k, []).append(path[b]['chord'])
    line, prev = [], None
    for k in sorted(by_bar):
        names = by_bar[k]
        cell = names[0] if len(set(names)) == 1 else '/'.join(dict.fromkeys(names))
        line.append(f'{k}:{cell}')
    print(' '.join(line))


if __name__ == '__main__':
    main(sys.argv[1:])
