import { RATE, random, clamp, biquad, sweep, white, hz } from './dsp.mjs';

// ---- sections: many players on one line ----

const SIZE = 4096;
const tables = new Map();
/** One cycle of a tone whose harmonics fall away as 1/n^slope, up to 17 kHz */
function cycle(f, slope, seed) {
  const top = Math.max(1, Math.min(300, Math.floor(17000 / f)));
  const key = `${top}/${slope}/${seed}`;
  if (tables.has(key)) return tables.get(key);
  const r = random(seed + 77);
  const x = new Float32Array(SIZE + 1);
  for (let n = 1; n <= top; n++) {
    const a = n ** -slope;
    const p = r() * 2 * Math.PI;
    // A turning vector: much faster than calling sin
    const [cs, sn] = [Math.cos((2 * Math.PI * n) / SIZE), Math.sin((2 * Math.PI * n) / SIZE)];
    let [c, s] = [Math.cos(p), Math.sin(p)];
    for (let i = 0; i < SIZE; i++) { x[i] += a * s; const t = c * cs - s * sn; s = s * cs + c * sn; c = t; }
  }
  let sum = 0;
  for (let i = 0; i < SIZE; i++) sum += x[i] * x[i];
  const scale = 1 / Math.sqrt(sum / SIZE);
  for (let i = 0; i < SIZE; i++) x[i] *= scale;
  x[SIZE] = x[0];
  tables.set(key, x);
  return x;
}

/**
 * A line played by a section. `notes` is [[start, note], ...] within a phrase
 * from t to end; more than one note is played legato, sliding between them.
 * `loud` (0 to 1, a function of time) sets both volume and brightness.
 */
export function section(stem, {
  t, end, notes, players = 7, level = 0.05, attack = 0.7, release = 1.2, slope = 1, detune = 7,
  vibrato = 11, pulse = 5.6, pan = 0, width = 0.7, tone = [500, 4200], poles = 1, loud = () => 1, seed = 1, slide = 0.09, scoop = 0,
}) {
  const from = Math.round(t * RATE);
  const n = Math.min(Math.round((end - t + release) * RATE), stem.n - from);
  if (n <= 0) return;
  const pitches = notes.map(([at, note]) => [at, 12 * Math.log2(hz(note) / 440)]);
  const highest = 440 * 2 ** (Math.max(...pitches.map((p) => p[1])) / 12);
  const [L, R] = [new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < players; i++) {
    const r = random(seed * 131 + i * 17 + Math.round(t * 100));
    const x = cycle(highest, slope, i % 5);
    const cents = detune * (r() + r() + r() - 1.5) * 1.3;
    const late = Math.round(r() * 0.05 * RATE);
    const [rate, turn, depth, bloom] = [pulse * (0.9 + 0.2 * r()), r() * 6.28, vibrato * (0.6 + 0.8 * r()), 0.35 + r() * 0.7];
    const [d1, d2, p1, p2] = [0.1 + 0.25 * r(), 0.45 + 0.5 * r(), r() * 6.28, r() * 6.28];
    const place = clamp(pan + width * (players > 1 ? (2 * i) / (players - 1) - 1 : 0), -1, 1);
    const [gl, gr] = [Math.cos(((place + 1) * Math.PI) / 4), Math.sin(((place + 1) * Math.PI) / 4)].map((g) => g / Math.sqrt(players));
    let phase = r();
    let k = 0;
    let since = 0;
    for (let s = late; s < n; s += 48) {
      const now = t + (s - late) / RATE;
      while (k + 1 < pitches.length && now >= pitches[k + 1][0]) { k++; since = now; }
      let pitch = pitches[k][1];
      if (k) {
        const g = clamp((now - since) / slide, 0, 1);
        pitch = pitches[k - 1][1] + (pitch - pitches[k - 1][1]) * g * g * (3 - 2 * g);
      }
      const age = now - Math.max(t, since);
      const wobble = depth * Math.min(1, age / bloom) * Math.sin(turn + 6.2832 * rate * now)
        + 2.6 * Math.sin(p1 + 6.2832 * d1 * now) + 1.6 * Math.sin(p2 + 6.2832 * d2 * now)
        - scoop * Math.exp(-(now - t) / 0.05);
      const f = 440 * 2 ** (pitch / 12 + (cents + wobble) / 1200);
      const step = f / RATE;
      const stop = Math.min(s + 48, n);
      for (let j = s; j < stop; j++) {
        phase += step;
        if (phase >= 1) phase -= 1;
        const at = phase * SIZE;
        const q = at | 0;
        const v = x[q] + (x[q + 1] - x[q]) * (at - q);
        L[j] += v * gl;
        R[j] += v * gr;
      }
    }
  }
  const bright = (now) => tone[0] * (tone[1] / tone[0]) ** clamp(loud(now), 0, 1);
  for (let p = 0; p < poles; p++) { sweep(L, 'low', bright, 0.65, t); sweep(R, 'low', bright, 0.65, t); }
  const held = end - t;
  for (let i = 0; i < n; i += 48) {
    const now = i / RATE;
    const a = clamp(now / attack, 0, 1);
    const b = clamp((held + release - now) / release, 0, 1);
    const g = level * a * a * (3 - 2 * a) * b * b * loud(t + now) ** 1.7;
    for (let j = i; j < Math.min(i + 48, n); j++) { L[j] *= g; R[j] *= g; }
  }
  // Smooth the steps in the envelope, and leave out what's below hearing
  biquad(L, 'high', 25); biquad(R, 'high', 25);
  stem.add(from, L, R);
}

/** Chords as [time, 'D2 A2 ...']: notes that stay are held, not struck again */
export function hold(chords, end) {
  const lines = [];
  const open = new Map();
  chords.forEach(([t, names]) => {
    const now = new Set(names.split(' ').filter(Boolean));
    for (const [note, line] of open) if (!now.has(note)) { line.end = t; open.delete(note); }
    for (const note of now) {
      if (open.has(note)) continue;
      const line = { t, note, end };
      lines.push(line);
      open.set(note, line);
    }
  });
  return lines;
}

/** Wood and air: what the body of a violin or cello does to a string */
export function strings(stem) {
  return stem.each((x) => {
    biquad(x, 'peak', 290, 2.2, 3); biquad(x, 'peak', 480, 2, 3.5); biquad(x, 'peak', 1150, 1.6, -3.5);
    biquad(x, 'peak', 2500, 1.1, 3.5); biquad(x, 'highshelf', 6500, 0.7, -7);
  });
}

// Frequency, level and width of the resonances of a throat (after the Csound manual)
const VOWELS = {
  women: {
    ah: [[800, 0, 80], [1150, -5, 90], [2850, -24, 120], [3700, -26, 130], [4950, -50, 140]],
    oo: [[340, 0, 60], [700, -13, 70], [2650, -32, 170], [3700, -40, 180], [4950, -60, 200]],
  },
  men: {
    ah: [[625, 0, 70], [1060, -6.5, 80], [2450, -9, 110], [2700, -10, 120], [3000, -21, 130]],
    oo: [[350, 0, 45], [620, -16, 60], [2500, -28, 100], [2700, -28, 120], [2950, -34, 120]],
  },
};
/** Sing: `open` is a function of time from 0 (oo) to 1 (ah) */
export function throats(stem, who, open) {
  const out = [new Float32Array(stem.n), new Float32Array(stem.n)];
  for (const [vowel, amount] of [['ah', open], ['oo', (t) => 1 - open(t)]]) {
    [stem.L, stem.R].forEach((x, side) => {
      const sum = new Float32Array(stem.n);
      for (const [f, level, wide] of VOWELS[who][vowel]) {
        const y = biquad(Float32Array.from(x), 'band', f, f / (wide * 1.5));
        const g = 10 ** (level / 20) * 1.9;
        for (let i = 0; i < y.length; i++) sum[i] += y[i] * g;
      }
      let g = amount(0);
      for (let i = 0; i < sum.length; i++) {
        if (i % 256 === 0) g = amount(i / RATE);
        out[side][i] += (sum[i] + x[i] * 0.05) * g;
      }
    });
  }
  stem.L.set(out[0]);
  stem.R.set(out[1]);
  return stem;
}

// ---- things that are struck ----

/** Partials that ring and die away. Each is [frequency, level, seconds to fade by 60 dB, pan] */
function ring(n, partials, attack) {
  const [L, R] = [new Float32Array(n), new Float32Array(n)];
  for (const [f, level, fade, pan] of partials) {
    if (f > 18000 || level < 1e-5) continue;
    const w = (2 * Math.PI * f) / RATE;
    const r = Math.exp(-6.91 / (fade * RATE));
    const a = 2 * r * Math.cos(w);
    const b = -r * r;
    let y1 = 0;
    let y2 = -Math.sin(w) / r;     // so that the first sample is zero and rising
    const m = Math.min(n, Math.ceil(fade * 1.15 * RATE));
    const [gl, gr] = [level * Math.cos(((pan + 1) * Math.PI) / 4), level * Math.sin(((pan + 1) * Math.PI) / 4)];
    for (let i = 0; i < m; i++) {
      const y = a * y1 + b * y2;
      y2 = y1; y1 = y;
      L[i] += y * gl;
      R[i] += y * gr;
    }
  }
  const k = Math.exp(-1 / (attack * RATE));
  let e = 0;
  for (let i = 0; i < Math.min(n, attack * 12 * RATE); i++) { e = 1 - (1 - e) * k; L[i] *= e; R[i] *= e; }
  return [L, R];
}

/** A piano with felt between hammers and strings */
export function piano(stem, { t, note, level = 0.1, touch = 0.4, pan, seconds = 7 }) {
  const f = hz(note);
  const r = random(Math.round(t * 1000) + Math.round(f));
  const stiff = 3.2e-4 * (f / 262) ** 1.3;
  const reach = 520 + 2600 * touch * touch + f * 0.55;
  const place = pan ?? clamp(Math.log2(f / 300) * 0.22, -0.55, 0.55);
  const partials = [];
  for (let n = 1; n <= 26; n++) {
    const fn = n * f * Math.sqrt(1 + stiff * n * n);
    if (fn > 9000) break;
    const a = Math.exp(-fn / reach) * (Math.abs(Math.sin((Math.PI * n) / 7.9)) + 0.05) * n ** -0.25;
    const fade = 6.91 / (0.42 + 0.0011 * fn);
    const spot = clamp(place + 0.25 * Math.sin(n * 2.1 + f), -0.9, 0.9);
    // Two strings that don't quite agree, one quick to fade and one slow
    const apart = 1 + (0.6 + 0.8 * r()) * 2.6e-4;
    partials.push([fn, a * 0.72, fade * 0.42, spot], [fn * apart, a * 0.30, fade * 1.25, clamp(-spot, -0.9, 0.9)]);
  }
  const loud = Math.hypot(...partials.map((p) => p[1]));
  partials.forEach((p) => { p[1] *= level / loud; });
  const n = Math.round(seconds * RATE);
  const [L, R] = ring(n, partials, 0.0028);
  // The thud of felt on string
  const thud = white(Math.round(0.09 * RATE), Math.round(t * 977));
  for (let i = 0; i < thud.length; i++) thud[i] *= Math.exp(-i / (0.014 * RATE)) * Math.min(1, i / 60);
  biquad(thud, 'low', 260 + 500 * touch, 0.8);
  for (let i = 0; i < thud.length; i++) { L[i] += thud[i] * level * 0.55; R[i] += thud[i] * level * 0.5; }
  const tail = Math.round(0.4 * RATE);
  for (let i = 0; i < tail; i++) { const g = i / tail; L[n - 1 - i] *= g; R[n - 1 - i] *= g; }
  stem.add(Math.round(t * RATE), L, R);
}

// Partials: ratio, level, fade
const BELLS = {
  glass: [[1, 1, 7], [2.003, 0.42, 5], [3.01, 0.16, 3], [4.17, 0.13, 2.2], [5.43, 0.07, 1.3], [6.79, 0.045, 0.9], [8.21, 0.03, 0.6]],
  warm: [[0.5, 0.40, 7], [1, 1, 8], [2, 0.30, 6], [3, 0.11, 3.5], [4.02, 0.05, 2.2], [5.1, 0.025, 1.4]],
};
/** The lamps: a chime that swells in like a beam coming round */
export function chime(stem, { t, note, level = 0.1, kind = 'glass', pan = 0, swell = 0.5, attack = 0.006 }) {
  const f = hz(note);
  const partials = BELLS[kind].flatMap(([ratio, a, fade], i) => [
    [f * ratio * (1 - 3.5e-4), a * 0.6, fade, clamp(pan - 0.35, -1, 1)],
    [f * ratio * (1 + 3.5e-4), a * 0.6, fade * (0.9 + 0.05 * i), clamp(pan + 0.35, -1, 1)],
  ]);
  const n = Math.round(8.5 * RATE);
  const [L, R] = ring(n, partials.map(([g, a, s, p]) => [g, a * level, s, p]), attack);
  const from = Math.round(t * RATE);
  stem.add(from, L, R);
  if (swell) {
    const m = Math.round(swell * RATE);
    const [a, b] = [new Float32Array(m), new Float32Array(m)];
    for (let i = 0; i < m; i++) { const g = (1 - i / m) ** 2 * (1 - Math.min(1, (m - i) / 200) * 0); a[m - 1 - i] = L[i + 240] * g * 0.55; b[m - 1 - i] = R[i + 240] * g * 0.55; }
    for (let i = 0; i < 300; i++) { a[m - 1 - i] *= i / 300; b[m - 1 - i] *= i / 300; }
    stem.add(from - m, a, b);
  }
}

/** A single point of light */
export function spark(stem, { t, note, level, pan, fade = 1.4 }) {
  const f = hz(note);
  const [L, R] = ring(Math.round(fade * 1.2 * RATE), [[f, level, fade, pan], [f * 2.76, level * 0.22, fade * 0.4, pan], [f * 5.4, level * 0.07, fade * 0.2, pan]], 0.002);
  stem.add(Math.round(t * RATE), L, R);
}

/** Something very large and far below */
export function boom(stem, { t, level = 0.4, from = 74, to = 36.7, seconds = 4 }) {
  const n = Math.round(seconds * RATE);
  const x = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const s = i / RATE;
    phase += (to + (from - to) * Math.exp(-s / 0.09)) / RATE;
    x[i] = Math.sin(2 * Math.PI * phase) * Math.exp(-s / (seconds * 0.27)) * Math.min(1, s / 0.012) * level;
  }
  const air = white(n, Math.round(t * 10));
  for (let i = 0; i < n; i++) air[i] *= Math.exp(-i / (0.5 * RATE)) * Math.min(1, i / 900) * level * 0.5;
  biquad(air, 'low', 170, 0.7); biquad(air, 'low', 300, 0.7);
  for (let i = 0; i < n; i++) x[i] = Math.tanh((x[i] + air[i]) * 1.3) / 1.3;
  stem.add(Math.round(t * RATE), x, x);
}
