/** Wind, sea, birds, and the sounds of a planet bending */
import { RATE, Stem, biquad, sweep, pink, white, wander, random, curve, clamp } from './dsp.mjs';

const envelope = (x, shape) => {
  let g0 = shape(0);
  for (let i = 0; i < x.length; i += 64) {
    const g1 = shape((i + 64) / RATE);
    for (let j = i; j < Math.min(i + 64, x.length); j++) x[j] *= g0 + ((g1 - g0) * (j - i)) / 64;
    g0 = g1;
  }
  return x;
};

export function wind(seconds, level) {
  const out = new Stem(seconds);
  [out.L, out.R].forEach((x, side) => {
    const gust = wander(31 + side * 7, 0.31);
    const broad = wander(32, 0.12);
    const blow = (t) => clamp(0.55 + 0.45 * broad(t) + 0.4 * gust(t), 0.08, 1.3);
    // A low body, and two edges that whistle a little
    const body = envelope(sweep(pink(out.n, 11 + side), 'low', (t) => 130 + 420 * blow(t) * (0.4 + level(t)), 0.6), (t) => 1.5 * blow(t) * level(t));
    const edge = envelope(sweep(pink(out.n, 13 + side), 'band', (t) => 330 + 420 * blow(t) + 500 * level(t) ** 2, 2.6), (t) => 0.8 * blow(t) ** 2 * level(t));
    const rush = envelope(sweep(white(out.n, 15 + side), 'band', (t) => 700 + 1500 * level(t) * blow(t), 0.7), (t) => 0.30 * blow(t) * level(t) ** 3);
    for (let i = 0; i < out.n; i++) x[i] = body[i] + edge[i] + rush[i];
    biquad(x, 'high', 45);
  });
  return out;
}

/** Waves coming in one by one along a shore */
export function surf(seconds, level) {
  const out = new Stem(seconds);
  const r = random(5);
  const bed = [0, 1].map((side) => {
    const slow = wander(51 + side, 0.17);
    return envelope(sweep(pink(out.n, 53 + side), 'low', (t) => 420 + 160 * slow(t), 0.6), (t) => 0.42 * (0.8 + 0.3 * slow(t)) * level(t));
  });
  for (let i = 0; i < out.n; i++) { out.L[i] = bed[0][i]; out.R[i] = bed[1][i]; }
  for (const beach of [0, 1, 2]) {
    let t = beach * 2.7 - 6;
    while (t < seconds) {
      const size = 0.55 + 0.6 * r();
      const loud = level(t + 3) * size * [1, 0.8, 0.5][beach];
      if (loud > 0.01 && t > 0) {
        const n = Math.round(9.5 * RATE);
        const pan = clamp([-0.55, 0.5, 0][beach] + 0.35 * (r() - 0.5), -1, 1);
        const seed = Math.round(t * 100);
        [out.L, out.R].forEach((x, side) => {
          const g = loud * Math.sqrt((1 + (side ? pan : -pan)) / 2 + 0.12);
          const crash = curve([[0, 0], [2.2, 0.16], [2.9, 1], [3.6, 0.62], [5.5, 0.18], [8, 0]]);
          const hiss = curve([[2.6, 0], [3.5, 0.8], [4.6, 1], [6.8, 0.34], [9.4, 0]]);
          const swell = curve([[0, 0], [2.6, 1], [3.4, 0.7], [5.5, 0]]);
          const a = envelope(sweep(white(n, seed + side), 'low', curve([[0, 260], [2.9, 1500], [6, 420]]), 0.6), (s) => 0.30 * crash(s));
          const b = envelope(sweep(white(n, seed + side + 9), 'band', curve([[2.6, 1900], [4.4, 3900], [9, 2300]]), 0.55), (s) => 0.085 * hiss(s));
          const c = envelope(biquad(biquad(white(n, seed + side + 18), 'low', 110), 'low', 150), (s) => 1.0 * swell(s));
          const from = Math.round(t * RATE);
          for (let i = 0; i < n && from + i < x.length; i++) x[from + i] += (a[i] + b[i] + c[i]) * g;
        });
      }
      t += 6.4 + 4.6 * r() + beach * 0.8;
    }
  }
  return out.each((x) => biquad(x, 'high', 38));
}

/** One cry: a throat full of harmonics, sliding up and falling away */
function cry(out, { t, pitch, long, level, pan, dull }) {
  const n = Math.round((long + 0.05) * RATE);
  const x = new Float32Array(n);
  const r = random(Math.round(t * 1000));
  const f = curve([[0, pitch * 0.72], [long * 0.16, pitch * 1.06], [long * 0.45, pitch], [long, pitch * 0.62]]);
  const phases = Array.from({ length: 12 }, () => r() * 6.28);
  const rough = 58 + r() * 22;
  let turn = 0;
  for (let i = 0; i < n; i++) {
    const s = i / RATE;
    const now = f(s);
    turn += (2 * Math.PI * now) / RATE;
    let v = 0;
    for (let k = 1; k <= 11; k++) {
      const h = k * now;
      if (h > 9000) break;
      // Loudest around 2.4 kHz
      const o = Math.log2(h / 2400);
      v += Math.exp(-o * o * 1.3) * Math.sin(k * turn + phases[k]) * (0.5 + 0.5 / k);
    }
    const a = Math.min(1, s / 0.025) * Math.min(1, Math.max(0, (long - s) / (long * 0.45)));
    x[i] = v * a * a * (1 - 0.42 * (0.5 + 0.5 * Math.sin(6.283 * rough * s)) * Math.exp(-s * 4));
  }
  biquad(x, 'low', dull, 0.7);
  const [gl, gr] = [Math.cos(((pan + 1) * Math.PI) / 4) * level, Math.sin(((pan + 1) * Math.PI) / 4) * level];
  const from = Math.round(t * RATE);
  for (let i = 0; i < n && from + i < out.n; i++) { out.L[from + i] += x[i] * gl; out.R[from + i] += x[i] * gr; }
}
export function gulls(seconds) {
  const out = new Stem(seconds);
  const r = random(21);
  const call = (t, { alarm = false, far = 0.5 }) => {
    const pan = 1.7 * r() - 0.85;
    const pitch = (alarm ? 1180 : 930) * (0.88 + 0.28 * r());
    const count = alarm ? 2 + Math.floor(r() * 4) : 1 + Math.floor(r() * 5);
    for (let i = 0; i < count; i++) {
      cry(out, {
        t, pan, pitch: pitch * (1 - 0.035 * i), long: (alarm ? 0.17 : 0.30) * (0.85 + 0.4 * r()) * (i === 0 ? 1.3 : 1),
        level: 0.05 * (1 - far * 0.85) * (1 - 0.09 * i), dull: 5200 - 3000 * far,
      });
      t += (alarm ? 0.24 : 0.42) * (0.85 + 0.35 * r());
    }
  };
  for (const [t, far] of [[29.4, 0.9], [32.6, 0.85], [35.1, 0.7], [39.2, 0.6], [41.7, 0.75], [44.9, 0.5], [46.4, 0.8]]) call(t, { far });
  // Something is wrong
  for (let t = 47.9; t < 55; t += 0.09 + 0.5 * r() * (0.35 + (t - 47.9) / 4)) call(t, { alarm: true, far: 0.25 + 0.6 * r() + (t - 47.9) * 0.03 });
  for (const [t, far] of [[58.3, 0.8], [61.6, 0.85], [65.9, 0.9], [71, 0.95], [77.5, 0.95]]) call(t, { far });
  // Wings: gusts of quick soft beats
  for (let i = 0; i < 46; i++) {
    const t = 48.1 + 2.6 * r() ** 1.4;
    const n = Math.round((0.7 + r() * 1.1) * RATE);
    const beat = 7 + r() * 4;
    const pan = 1.8 * r() - 0.9;
    const x = biquad(biquad(pink(n, 600 + i), 'band', 420 + 500 * r(), 0.8), 'low', 2200);
    const g = 0.10 * (0.3 + 0.7 * r());
    const from = Math.round(t * RATE);
    for (let k = 0; k < n && from + k < out.n; k++) {
      const s = k / RATE;
      const v = x[k] * g * Math.max(0, Math.sin(6.283 * beat * s)) ** 1.5 * Math.sin((Math.PI * k) / n) ** 0.7;
      out.L[from + k] += v * Math.sqrt((1 - pan) / 2);
      out.R[from + k] += v * Math.sqrt((1 + pan) / 2);
    }
  }
  return out;
}

/** The beam going over: air, turned by light */
export function beams(seconds, times) {
  const out = new Stem(seconds);
  for (const [t, level, way] of times) {
    const n = Math.round(2.4 * RATE);
    const from = Math.round((t - 1.2) * RATE);
    const near = (s) => Math.exp(-(((s - 1.2) / 0.42) ** 2));
    const x = sweep(pink(n, Math.round(t * 7)), 'band', (s) => 210 + 760 * near(s), 1.4);
    const low = biquad(biquad(pink(n, Math.round(t * 9)), 'low', 120), 'low', 120);
    for (let i = 0; i < n && from + i < out.n; i++) {
      const s = i / RATE;
      const pan = clamp(((s - 1.2) / 0.5) * way, -1, 1) * 0.85;
      const v = (x[i] * 1.2 + low[i] * 1.6) * near(s) * level;
      out.L[from + i] += v * Math.sqrt((1 - pan) / 2);
      out.R[from + i] += v * Math.sqrt((1 + pan) / 2);
    }
  }
  return out;
}

/**
 * Tones an octave apart, all rising (or falling), fading in at one end and out
 * at the other: it climbs for ever and gets nowhere (J.-C. Risset). 
 * `runs` is [level, octaves per second] by time.
 */
export function endless(seconds, level, rate, center = 330) {
  const out = new Stem(seconds);
  const N = 8;
  for (const voice of [0, 1, 2, 3, 4]) {
    const pan = [-0.7, 0.7, 0, -0.35, 0.35][voice];
    const phases = new Float64Array(N);
    const [gl, gr] = [Math.sqrt((1 - pan) / 2), Math.sqrt((1 + pan) / 2)];
    let climb = voice * 0.4 + (voice > 2 ? 0.585 : 0);     // two of the voices ride a fifth above
    const drift = wander(70 + voice, 0.4);
    for (let i = 0; i < out.n; i += 64) {
      const t = i / RATE;
      climb += (rate(t) * 64) / RATE;
      const g = level(t);
      if (g < 1e-4) continue;
      for (let k = 0; k < N; k++) {
        const o = (((climb + k) % N) + N) % N;
        const f = 32 * 2 ** (o + 0.008 * drift(t + k));
        const d = Math.log2(f / center);
        const a = g * Math.exp(-(d * d) / 2.6) * 0.17;
        const step = (2 * Math.PI * f) / RATE;
        let p = phases[k];
        for (let j = i; j < Math.min(i + 64, out.n); j++) {
          p += step;
          const v = (Math.sin(p) + 0.28 * Math.sin(2 * p) + 0.11 * Math.sin(3 * p)) * a;
          out.L[j] += v * gl;
          out.R[j] += v * gr;
        }
        phases[k] = p % (2 * Math.PI);
      }
    }
  }
  return out;
}

/** The ground complaining: [start, seconds, from Hz, to Hz, level, pan] */
export function groans(seconds, list) {
  const out = new Stem(seconds);
  for (const [t, long, f0, f1, level, pan] of list) {
    const n = Math.round(long * RATE);
    const x = new Float32Array(n);
    const slip = wander(Math.round(t * 3), 2.3);
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const s = i / n;
      phase += (f0 * (f1 / f0) ** (s * s * (3 - 2 * s)) * (1 + 0.02 * slip(i / RATE))) / RATE;
      const p = phase % 1;
      x[i] = (2 * p - 1) * Math.sin(Math.PI * s) ** 1.3 * (0.75 + 0.25 * slip(i / RATE + 50));
    }
    sweep(x, 'low', (s) => 150 + 330 * Math.sin((Math.PI * s) / long), 2.2);
    biquad(x, 'low', 520);
    const from = Math.round(t * RATE);
    for (let i = 0; i < n && from + i < out.n; i++) {
      out.L[from + i] += x[i] * level * Math.sqrt((1 - pan) / 2);
      out.R[from + i] += x[i] * level * Math.sqrt((1 + pan) / 2);
    }
  }
  const [a, b] = [81, 83].map((seed) => biquad(biquad(pink(out.n, seed), 'low', 62), 'low', 80));
  const under = curve([[48.5, 0], [52, 0.5], [60, 0.7], [73.2, 1.5], [74.6, 0.4], [80, 0]]);
  envelope(a, under); envelope(b, under);
  for (let i = 0; i < out.n; i++) { out.L[i] += a[i]; out.R[i] += b[i]; }
  return out;
}
