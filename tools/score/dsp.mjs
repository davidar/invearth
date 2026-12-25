/** The studio: signals, filters, spaces. Everything is stereo at 48 kHz. */
export const RATE = 48000;

export function random(seed) {
  let a = (seed * 2654435761) | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export const db = (d) => 10 ** (d / 20);

const STEPS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** 'F#4' -> 66 */
export function midi(name) {
  const [, letter, sign, octave] = /^([A-G])([#b]?)(\d)$/.exec(name);
  return 12 * (Number(octave) + 1) + STEPS[letter] + (sign === '#' ? 1 : sign === 'b' ? -1 : 0);
}
export const hz = (note) => 440 * 2 ** (((typeof note === 'string' ? midi(note) : note) - 69) / 12);

/** A function of time through [time, value] keys, easing from each to the next */
export function curve(keys) {
  let i = 1;
  return (t) => {
    if (t <= keys[0][0]) return keys[0][1];
    if (t >= keys[keys.length - 1][0]) return keys[keys.length - 1][1];
    while (i > 1 && t < keys[i - 1][0]) i--;
    while (t >= keys[i][0]) i++;
    const [t0, v0] = keys[i - 1];
    const [t1, v1] = keys[i];
    const x = (t - t0) / (t1 - t0);
    return v0 + (v1 - v0) * x * x * (3 - 2 * x);
  };
}

export class Stem {
  constructor(seconds, shared) {
    this.n = Math.round(seconds * RATE);
    const bytes = this.n * 4;
    this.buffer = shared ?? new SharedArrayBuffer(bytes * 2);
    this.L = new Float32Array(this.buffer, 0, this.n);
    this.R = new Float32Array(this.buffer, bytes, this.n);
  }
  /** Add something that starts at a given sample */
  add(from, L, R, gain = 1) {
    const a = Math.max(0, -from);
    const b = Math.min(L.length, this.n - from);
    for (let i = a; i < b; i++) { this.L[from + i] += L[i] * gain; this.R[from + i] += R[i] * gain; }
  }
  /** Multiply by a function of time */
  shape(gain) {
    let g0 = gain(0);
    for (let i = 0; i < this.n; i += 128) {
      const g1 = gain((i + 128) / RATE);
      for (let j = i; j < Math.min(i + 128, this.n); j++) {
        const g = g0 + ((g1 - g0) * (j - i)) / 128;
        this.L[j] *= g;
        this.R[j] *= g;
      }
      g0 = g1;
    }
    return this;
  }
  each(work) { work(this.L); work(this.R); return this; }
}

// ---- filters ----

/** The usual second-order filters (R. Bristow-Johnson) */
export function biquad(x, type, f, q = 0.707, gain = 0) {
  const w = (2 * Math.PI * f) / RATE;
  const c = Math.cos(w);
  const a = Math.sin(w) / (2 * q);
  const A = 10 ** (gain / 40);
  const s = 2 * Math.sqrt(A) * a;
  const [b0, b1, b2, a0, a1, a2] = {
    low: () => [(1 - c) / 2, 1 - c, (1 - c) / 2, 1 + a, -2 * c, 1 - a],
    high: () => [(1 + c) / 2, -1 - c, (1 + c) / 2, 1 + a, -2 * c, 1 - a],
    band: () => [a, 0, -a, 1 + a, -2 * c, 1 - a],
    peak: () => [1 + a * A, -2 * c, 1 - a * A, 1 + a / A, -2 * c, 1 - a / A],
    lowshelf: () => [A * (A + 1 - (A - 1) * c + s), 2 * A * (A - 1 - (A + 1) * c), A * (A + 1 - (A - 1) * c - s),
      A + 1 + (A - 1) * c + s, -2 * (A - 1 + (A + 1) * c), A + 1 + (A - 1) * c - s],
    highshelf: () => [A * (A + 1 + (A - 1) * c + s), -2 * A * (A - 1 + (A + 1) * c), A * (A + 1 + (A - 1) * c - s),
      A + 1 - (A - 1) * c + s, 2 * (A - 1 - (A + 1) * c), A + 1 - (A - 1) * c - s],
  }[type]().map((v, _, all) => v / all[3]);
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  for (let i = 0; i < x.length; i++) {
    const y = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = y;
    x[i] = y;
  }
  return x;
}

/** A filter whose frequency moves: f is a function of seconds */
export function sweep(x, mode, f, q = 0.707, start = 0) {
  let [s1, s2] = [0, 0];
  const k = 1 / q;
  for (let i = 0; i < x.length; i += 64) {
    const g = Math.tan((Math.PI * clamp(f(start + i / RATE), 10, RATE * 0.45)) / RATE);
    const a1 = 1 / (1 + g * (g + k));
    const a2 = g * a1;
    const a3 = g * a2;
    const end = Math.min(i + 64, x.length);
    for (let j = i; j < end; j++) {
      const v3 = x[j] - s2;
      const v1 = a1 * s1 + a2 * v3;
      const v2 = s2 + a2 * s1 + a3 * v3;
      s1 = 2 * v1 - s1;
      s2 = 2 * v2 - s2;
      x[j] = mode === 'low' ? v2 : mode === 'band' ? v1 * k : x[j] - k * v1 - v2;
    }
  }
  return x;
}

// ---- noise ----

export function white(n, seed) {
  const r = random(seed);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = r() * 2 - 1;
  return x;
}
/** Pink noise (P. Kellet's filter), about 0.25 rms */
export function pink(n, seed) {
  const x = white(n, seed);
  let [b0, b1, b2, b3, b4, b5, b6] = [0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const w = x[i];
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    x[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.15;
    b6 = w * 0.115926;
  }
  return x;
}
/** Smooth wandering between -1 and 1, about `rate` turns a second */
export function wander(seed, rate) {
  const r = random(seed);
  const points = Array.from({ length: 4096 }, () => r() * 2 - 1);
  return (t) => {
    const x = Math.max(0, t * rate);
    const i = Math.floor(x);
    const f = x - i;
    const s = f * f * (3 - 2 * f);
    return points[i & 4095] * (1 - s) + points[(i + 1) & 4095] * s;
  };
}

// ---- spectra and spaces ----

const twiddles = new Map();
/** In place, any power of two; inverse is not scaled */
export function fft(re, im, inverse = false) {
  const n = re.length;
  if (!twiddles.has(n)) {
    const c = new Float64Array(n / 2);
    const s = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) { c[i] = Math.cos((2 * Math.PI * i) / n); s[i] = -Math.sin((2 * Math.PI * i) / n); }
    twiddles.set(n, [c, s]);
  }
  const [c, s] = twiddles.get(n);
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  const sign = inverse ? -1 : 1;
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    const step = n / size;
    for (let k = 0; k < half; k++) {
      const wr = c[k * step];
      const wi = s[k * step] * sign;
      for (let i = k; i < n; i += size) {
        const j = i + half;
        const xr = re[j] * wr - im[j] * wi;
        const xi = re[j] * wi + im[j] * wr;
        re[j] = re[i] - xr; im[j] = im[i] - xi;
        re[i] += xr; im[i] += xi;
      }
    }
  }
}

/** A room: how sound dies away in it, as noise that fades at its own rate in each octave */
export function space({ fades, predelay = 0.03, bloom = 0.04, size, seed }) {
  const n = size;
  const [re, im] = [new Float64Array(n), new Float64Array(n)];
  const r = random(seed);
  for (let i = 0; i < n; i++) { re[i] = r() + r() + r() - 1.5; im[i] = r() + r() + r() - 1.5; }
  fft(re, im);
  const [outL, outR] = [new Float32Array(n), new Float32Array(n)];
  fades.forEach(([f, seconds, level], b) => {
    const [a, c] = [new Float64Array(n), new Float64Array(n)];
    const lower = fades[b - 1]?.[0];
    const upper = fades[b + 1]?.[0];
    for (let i = 1; i < n; i++) {
      const g = (Math.min(i, n - i) * RATE) / n;
      if (g < 25) continue;
      let w = 1;
      if (g < f && lower) w = g <= lower ? 0 : Math.cos(((Math.PI / 2) * Math.log(f / g)) / Math.log(f / lower));
      if (g > f && upper) w = g >= upper ? 0 : Math.cos(((Math.PI / 2) * Math.log(g / f)) / Math.log(upper / f));
      a[i] = re[i] * w * db(level);
      c[i] = im[i] * w * db(level);
    }
    fft(a, c, true);
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      const fade = Math.exp((-6.91 * t) / seconds) * (1 - Math.exp(-t / bloom)) * clamp((n - i) / (RATE * 0.5), 0, 1);
      outL[i] += a[i] * fade;
      outR[i] += c[i] * fade;
    }
  });
  // As loud as what goes in, where music lives: 250 to 1000 Hz
  const [a, c] = [Float64Array.from(outL), Float64Array.from(outR)];
  fft(a, c);
  let [energy, count] = [0, 0];
  for (let i = Math.round((250 * n) / RATE); i < (1000 * n) / RATE; i++) { energy += (a[i] ** 2 + c[i] ** 2) / 2; count++; }
  const scale = 1 / Math.sqrt(energy / count);
  const shift = Math.round(predelay * RATE);
  const [L, R] = [new Float32Array(n), new Float32Array(n)];
  for (let i = shift; i < n; i++) { L[i] = outL[i - shift] * scale; R[i] = outR[i - shift] * scale; }
  return { L, R };
}

/** Put a stem in a room. Several workers can share the job, each taking its `part` of `of`. */
export function convolve(stem, room, out, part = 0, of = 1) {
  const m = room.L.length;
  const n = m * 2;
  const hop = n - m;
  const spectrum = (x) => {
    const [re, im] = [new Float64Array(n), new Float64Array(n)];
    re.set(x);
    fft(re, im);
    return [re, im];
  };
  const [lr, li] = spectrum(room.L);
  const [rr, ri] = spectrum(room.R);
  for (let at = part * hop; at < stem.n; at += hop * of) {
    const [re, im] = [new Float64Array(n), new Float64Array(n)];
    re.set(stem.L.subarray(at, Math.min(at + hop, stem.n)));
    im.set(stem.R.subarray(at, Math.min(at + hop, stem.n)));
    fft(re, im);
    // Two real signals travel as one complex one: part them, filter, rejoin
    for (let i = 0; i <= n / 2; i++) {
      const j = (n - i) % n;
      const ar = (re[i] + re[j]) / 2; const ai = (im[i] - im[j]) / 2;
      const br = (im[i] + im[j]) / 2; const bi = (re[j] - re[i]) / 2;
      const cr = ar * lr[i] - ai * li[i]; const ci = ar * li[i] + ai * lr[i];
      const dr = br * rr[i] - bi * ri[i]; const di = br * ri[i] + bi * rr[i];
      re[i] = cr - di; im[i] = ci + dr;
      re[j] = cr + di; im[j] = dr - ci;
    }
    fft(re, im, true);
    const end = Math.min(n, out.n - at);
    for (let i = 0; i < end; i++) { out.L[at + i] += re[i] / n; out.R[at + i] += im[i] / n; }
  }
  return out;
}
