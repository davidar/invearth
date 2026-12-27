/**
 * Play the score into files.
 *
 *   node tools/score/render.mjs <out-dir> [part,part...]     the film's score, and any parts alone
 *   node tools/score/render.mjs <out-dir> --loops            what plays while exploring
 *
 * PIECE=./short.mjs plays the short film's instead. LEVELS=10,20,30 prints how loud each part is at those times.
 * tools/score/publish.sh encodes the results into public/audio.
 */
import { Worker, isMainThread, parentPort, workerData } from 'worker_threads';
import { writeFileSync, mkdirSync } from 'fs';
import { RATE, Stem, biquad, clamp, convolve, db, space } from './dsp.mjs';
import loops, { LOOP_ROOM, OVERLAP } from './loops.mjs';

const { default: parts, LENGTH, MIX, inside } = await import(process.env.PIECE ?? './piece.mjs');

const TAIL = LENGTH;
const HANDS = 5;      // workers to a room
const ROOMS = {
  hall: { size: 2 ** 19, predelay: 0.032, bloom: 0.035, seed: 3, fades: [[60, 4.2, -6], [125, 4.6, -1], [250, 4.6, 0], [500, 4.3, 0], [1000, 3.8, -1], [2000, 3.0, -2.5], [4000, 2.1, -5], [8000, 1.2, -10], [16000, 0.6, -20]] },
  world: { size: 2 ** 20, predelay: 0.11, bloom: 0.35, seed: 4, fades: [[60, 7, -10], [125, 10, -3], [250, 13, 0], [500, 13, 0], [1000, 11, -1.5], [2000, 8, -5], [4000, 4.5, -10], [8000, 2, -18], [16000, 0.8, -30]] },
};

export function wav(stem, file) {
  const out = Buffer.alloc(44 + stem.n * 6);
  out.write('RIFF', 0); out.writeUInt32LE(36 + stem.n * 6, 4); out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(2, 22); out.writeUInt32LE(RATE, 24);
  out.writeUInt32LE(RATE * 6, 28); out.writeUInt16LE(6, 32); out.writeUInt16LE(24, 34); out.write('data', 36); out.writeUInt32LE(stem.n * 6, 40);
  for (let i = 0; i < stem.n; i++) {
    out.writeIntLE(Math.round(clamp(stem.L[i], -1, 0.9999999) * 8388607), 44 + i * 6, 3);
    out.writeIntLE(Math.round(clamp(stem.R[i], -1, 0.9999999) * 8388607), 47 + i * 6, 3);
  }
  writeFileSync(file, out);
}

const MAKEUP = 3;
/** A gentle hand on the level, then a wall it can't go through */
function master(x) {
  x.each((c) => { biquad(c, 'high', 28); biquad(c, 'lowshelf', 110, 0.7, -1); biquad(c, 'peak', 330, 0.8, -1.5); biquad(c, 'highshelf', 5000, 0.7, 2.5); });
  let power = 0;
  let gain = 1;
  for (let i = 0; i < x.n; i++) {
    power += ((x.L[i] ** 2 + x.R[i] ** 2) / 2 - power) / (0.25 * RATE);
    if (i % 64 === 0) gain = Math.max(1, power / db(-20) ** 2) ** -0.15;
    const g = gain * db(MAKEUP);
    x.L[i] *= g; x.R[i] *= g;
  }
  const ceiling = db(-1.6);
  const look = Math.round(0.006 * RATE);
  const need = new Float32Array(x.n + look);
  for (let i = 0; i < x.n; i++) need[i] = Math.min(1, ceiling / Math.max(Math.abs(x.L[i]), Math.abs(x.R[i]), 1e-9));
  let held = 1;
  const queue = [];                 // indices of rising values: the smallest need ahead of us
  const smooth = new Float32Array(look).fill(1);
  let sum = look;
  for (let i = 0; i < x.n + look; i++) {
    const v = i < x.n ? need[i] : 1;
    while (queue.length && need[queue[queue.length - 1]] >= v) queue.pop();
    queue.push(i);
    if (queue[0] <= i - look * 2) queue.shift();
    held = Math.min(need[queue[0]], held + (1 - held) / (0.12 * RATE));
    sum += held - smooth[i % look];
    smooth[i % look] = held;
    const at = i - look;
    if (at >= 0) { const g = Math.min(sum / look, 1); x.L[at] = clamp(x.L[at] * g, -ceiling, ceiling); x.R[at] = clamp(x.R[at] * g, -ceiling, ceiling); }
  }
  return x;
}

/** How loud each part is through the piece, as the ear would have it */
function levels(stems) {
  const at = process.env.LEVELS.split(',').map(Number);
  console.log(''.padEnd(9) + at.map((t) => String(t).padStart(5)).join(''));
  for (const [name, stem] of Object.entries(stems)) {
    const x = Float32Array.from(stem.L, (v, i) => (v + stem.R[i]) * 0.7071);
    biquad(biquad(x, 'high', 38, 0.5), 'highshelf', 1500, 0.707, 4);
    console.log(name.padEnd(9) + at.map((t) => {
      let sum = 0;
      const a = Math.round((t - 1.2) * RATE);
      const n = Math.round(2.4 * RATE);
      for (let i = Math.max(0, a); i < Math.min(x.length, a + n); i++) sum += x[i] * x[i];
      const v = 10 * Math.log10(sum / n + 1e-12) + (MIX[name]?.[0] ?? 0);
      return (v < -75 ? '.' : v.toFixed(0)).padStart(5);
    }).join(''));
  }
}

if (!isMainThread) {
  const { job, buffers, part } = workerData;
  if (part === 'loop') {
    const stem = loops[job]();
    const send = new Stem(stem.n / RATE + OVERLAP);
    const room = LOOP_ROOM[job] ?? 0;
    send.add(0, stem.L, stem.R, room);
    const out = new Stem(send.n / RATE);
    if (room) convolve(send, space(ROOMS.hall), out);
    out.add(0, stem.L, stem.R);
    // Each end overlaps the next round
    const end = out.n / RATE;
    out.shape((t) => Math.sin((Math.PI / 2) * clamp(Math.min(t, end - t) / OVERLAP, 0, 1)));
    parentPort.postMessage(out.buffer);
  } else if (parts[job]) {
    const stem = parts[job]();
    parentPort.postMessage(stem.buffer);
  } else {
    const out = new Stem(TAIL);
    convolve(new Stem(TAIL, buffers), space(ROOMS[job]), out, part, HANDS);
    parentPort.postMessage(out.buffer);
  }
} else {
  const [, , dir = '.', solo = ''] = process.argv;
  mkdirSync(dir, { recursive: true });
  const run = (job, buffers, part) => new Promise((done, fail) => {
    new Worker(new URL(import.meta.url), { workerData: { job, buffers, part } }).once('message', done).once('error', fail);
  });
  if (solo === '--loops') {
    await Promise.all(Object.keys(loops).map(async (name) => {
      const buffer = await run(name, null, 'loop');
      const stem = new Stem(buffer.byteLength / 8 / RATE, buffer);
      let peak = 0;
      stem.each((x) => { biquad(x, 'high', 32); for (const v of x) peak = Math.max(peak, Math.abs(v)); });
      const gain = db(-3) / peak;
      wav(stem.shape(() => gain), `${dir}/${name}.wav`);
      console.log(name, (stem.n / RATE).toFixed(1), 's');
    }));
    process.exit(0);
  }
  const began = Date.now();
  const names = Object.keys(MIX);
  const stems = {};
  await Promise.all(names.map(async (name) => {
    stems[name] = new Stem(LENGTH, await run(name));
    const s = stems[name];
    let [peak, sum, count] = [0, 0, 0];
    for (let i = 0; i < s.n; i++) { const v = Math.abs(s.L[i]); if (v > peak) peak = v; if (v > 1e-5) { sum += v * v; count++; } }
    console.log(name.padEnd(8), `${((Date.now() - began) / 1000).toFixed(1)}s`, 'peak', (20 * Math.log10(peak)).toFixed(1), 'rms while sounding', (10 * Math.log10(sum / count)).toFixed(1));
  }));
  if (process.env.LEVELS) levels(stems);
  const mix = new Stem(TAIL);
  const sends = { hall: new Stem(TAIL), world: new Stem(TAIL) };
  for (const name of names) {
    const [level, hall, world] = MIX[name];
    const s = stems[name];
    const g = db(level);
    let w = 0;
    for (let i = 0; i < s.n; i++) {
      if (i % 256 === 0) w = inside(i / RATE);
      const [l, r] = [s.L[i] * g, s.R[i] * g];
      mix.L[i] += l; mix.R[i] += r;
      sends.hall.L[i] += (l * 0.8 + r * 0.2) * hall; sends.hall.R[i] += (r * 0.8 + l * 0.2) * hall;
      sends.world.L[i] += (l * 0.6 + r * 0.4) * world * w; sends.world.R[i] += (r * 0.6 + l * 0.4) * world * w;
    }
  }
  await Promise.all(Object.keys(sends).flatMap((room) => Array.from({ length: HANDS }, async (_, part) => {
    const wet = new Stem(TAIL, await run(room, sends[room].buffer, part));
    mix.add(0, wet.L, wet.R);
  })));
  if (process.env.LEVELS) levels({ mix });
  const out = master(mix).shape((t) => clamp((LENGTH - 0.05 - t) / 3, 0, 1));
  wav(out, `${dir}/score.wav`);
  if (process.env.LEVELS) levels({ mastered: out });
  for (const name of solo.split(',').filter(Boolean)) wav(stems[name], `${dir}/${name}.wav`);
  console.log('done in', ((Date.now() - began) / 1000).toFixed(1), 's');
}
