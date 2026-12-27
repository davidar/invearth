/**
 * The score of the short film (src/lib/short.js), out of the same notes as the long one: see piece.mjs.
 * The question, A D G, on the first three flashes; the world closes on the answer. Then we're falling,
 * and there's next to nothing at the middle; the tune over Paris, and the four notes meet as we look up.
 *
 *   PIECE=./short.mjs node tools/score/render.mjs <out-dir>
 */
import { Stem, curve, random, hz } from './dsp.mjs';
import { section, hold, strings, throats, piano, chime, spark, boom } from './players.mjs';
import { wind, surf, beams, endless } from './nature.mjs';

export const LENGTH = 46;
const BAR = 2.68;
const bar = (k) => 0.16 + BAR * k;

const CHORDS = [
  [0.02, 'D2 A2 D3 F3 A3 E4'], [bar(1), 'Bb1 F2 Bb2 D3 A3 D4'], [bar(2), 'G2 D3 Bb3 D4 A4'], [bar(3), 'C2 G2 C3 G3 D4 E4'], [bar(4), 'A1 A2 E3 G3 D4 E4 A4'],
  [bar(5), 'D2 A2 D3 F#3 A3 D4 E4 A4 D5'], [bar(6), 'G2 D3 B3 D4 F#4 A4'], [bar(6.5), 'A4 D5 E5'],
  [bar(7), 'E3 B3 D4 F#4'], [bar(8), 'A2 E3 G3 C#4 E4'], [bar(9), 'D2 A2 F#3 A3 D4 E4'], [bar(9.5), 'C#3 A3 C#4 E4 A4'], [bar(10), 'B2 F#3 A3 D4 F#4'],
  [bar(10.5), 'G2 D3 B3 F#4 A4'], [bar(11), 'F#2 D3 A3 D4 F#4'], [bar(11.5), 'E2 B2 G3 D4 F#4'], [bar(12), 'G2 D3 B3 D4 A4'], [bar(12.5), 'A2 E3 G3 C#4 E4'],
  [bar(13), 'Bb1 Bb2 F3 D4 E4 A4'], [bar(13.5), 'C2 C3 G3 D4 E4 A4'], [bar(14), 'D2 A2 D3 F#3 A3 D4 F#4 A4 D5'],
];
const TUNE = [[bar(9), 'F#5'], [bar(9.375), 'E5'], [bar(9.5), 'C#5'], [bar(9.75), 'E5'], [bar(10), 'D5'], [bar(10.375), 'A5'], [bar(10.5), 'F#5'], [bar(10.75), 'D5'],
  [bar(11), 'A5'], [bar(11.375), 'D6'], [bar(11.5), 'B5'], [bar(11.75), 'G5'], [bar(12), 'B5'], [bar(12.5), 'A5'], [bar(12.75), 'C#6'], [bar(13), 'D6'], [bar(13.5), 'E6']];
const great = (t) => t === bar(5) || t === bar(14);
const close = 43.2;  // everybody lets go

const parts = {
  strings() {
    const stem = new Stem(LENGTH);
    const loud = curve([[0, 0.5], [3, 0.55], [9.97, 0.8], [bar(5) - 0.1, 1], [15.18, 0.9], [15.98, 0.6], [17.98, 0.12], [19, 0.35], [bar(9), 0.62], [bar(11), 0.72], [bar(13), 0.92], [bar(14), 1], [42.02, 0.8], [44.02, 0.35], [46.02, 0]]);
    hold(CHORDS, close).forEach(({ t, note, end }, i) => {
      const f = hz(note);
      section(stem, {
        t, end, notes: [[t, note]], loud, seed: i, level: 0.045 * (f < 110 ? 1.3 : f > 500 ? 0.62 : 1), players: f < 130 ? 5 : 8,
        attack: great(t) ? 0.12 : t < 1 ? 0.15 : 0.5, release: end >= close ? 3 : 1.2, vibrato: f < 130 ? 7 : 11, pulse: f < 200 ? 5 : 5.7,
        pan: f < 200 ? 0.35 : f > 420 ? -0.35 : 0, width: 0.5, tone: [340 + f * 0.9, 2300 + f * 2.2],
      });
    });
    return strings(stem);
  },
  violins() {
    const stem = new Stem(LENGTH);
    const loud = curve([[bar(5), 0.9], [16.68, 0.6], [17.48, 0.1], [bar(9), 0.6], [bar(11), 0.85], [bar(14), 1], [43.02, 0.5], [45.02, 0.1]]);
    [[bar(5), 17.7, [[bar(5), 'D6'], [bar(6), 'F#6']]], [bar(9), bar(14) - 0.03, TUNE], [bar(14), 43, [[bar(14), 'F#6']]]].forEach(([t, end, notes], i) => {
      const o = { t, end, loud, players: 10, attack: 0.25, release: i === 1 ? 0.35 : 2.5, vibrato: 17, pulse: 5.9, pan: -0.4, width: 0.45 };
      section(stem, { ...o, notes, seed: 200 + i, level: 0.050, tone: [1000, 6200] });
      section(stem, { ...o, notes: notes.map(([at, note]) => [at, note.replace(/\d/, (d) => d - 1)]), seed: 300 + i, level: 0.040, tone: [800, 4600], pan: 0.1 });
    });
    return strings(stem);
  },
  horns() {
    const stem = new Stem(LENGTH);
    const loud = curve([[bar(3), 0.5], [bar(5), 0.95], [16.68, 0.5], [bar(10), 0.5], [bar(14), 0.95], [43.02, 0.5]]);
    const play = (t, end, notes, o = {}) => section(stem, {
      t, end, notes, loud, players: 4, level: 0.066, attack: 0.2, release: 1, vibrato: 2, detune: 4, slope: 0.9, tone: [300, 2300], poles: 2,
      pan: 0.25, width: 0.3, scoop: 22, slide: 0.07, seed: Math.round(t * 10), ...o,
    });
    play(bar(3), 17.5, [[bar(3), 'E4'], [bar(4), 'G4'], [bar(5), 'F#4'], [bar(6), 'A4']], { release: 2 });
    play(bar(10), 43, [[bar(10), 'D4'], [bar(10.5), 'F#4'], [bar(11), 'A4'], [bar(11.5), 'G4'], [bar(12), 'B4'], [bar(12.5), 'A4'], [bar(13), 'D5'], [bar(13.5), 'E5'], [bar(14), 'F#5']], { release: 2.5 });
    for (const [t, low] of [[bar(5), 'D3 A3'], [bar(13), 'Bb2 F3'], [bar(14), 'D3 A3']]) for (const note of low.split(' ')) play(t, t + 2.4, [[t, note]], { level: 0.055, pan: 0.4, release: 1.5 });
    return stem;
  },
  voices() {
    const stem = new Stem(LENGTH);
    const loud = curve([[0, 0.25], [bar(3), 0.7], [bar(5), 1], [15.98, 0.7], [17, 0.42], [20, 0.4], [bar(9), 0.4], [bar(11), 0.7], [bar(14), 1], [43.02, 0.4], [45.02, 0.1]]);
    hold([[bar(1), 'D4 A4'], [bar(3), 'E4 G4'], [bar(4), 'D4 E4 A4'], [bar(5), 'D4 A4 D5 E5'], [bar(6), 'B4 D5 F#5'], [bar(6.5), 'A4 D5'], [bar(7), 'B4 F#5'], [bar(8), 'A4 E5'],
      [bar(9), 'F#4 A4'], [bar(10), 'F#4 B4'], [bar(11), 'F#4 A4 D5'], [bar(11.5), 'G4 B4'], [bar(12), 'B4 D5'], [bar(12.5), 'A4 C#5'], [bar(13), 'A4 D5 F5'], [bar(13.5), 'G4 C5 E5'], [bar(14), 'A4 D5 F#5']], close).forEach(({ t, note, end }, i) => section(stem, {
      t, end, notes: [[t, note]], loud, seed: 500 + i, players: 7, level: 0.05, attack: great(t) ? 0.2 : 0.8, release: 2,
      slope: 1.25, vibrato: 22, pulse: 5.4, detune: 9, width: 0.8, tone: [1500, 9000],
    }));
    return throats(stem, 'women', curve([[0, 0], [bar(3), 0.4], [bar(5), 1], [16.48, 0.4], [18, 0], [bar(9), 0.1], [bar(14), 1], [43.02, 0.4]]));
  },
  piano() {
    const stem = new Stem(LENGTH);
    const r = random(9);
    const strike = (t, note, touch) => piano(stem, { t: t + (r() - 0.5) * 0.012, note, touch: touch * (0.92 + 0.16 * r()), level: 0.16 * touch ** 0.8, seconds: 7 });
    const chordAt = (t) => CHORDS.reduce((found, c) => (c[0] <= t + 0.02 ? c : found), CHORDS[0])[1].split(' ');
    const ladder = (names, low) => {
      const classes = names.map((name) => Math.round(12 * Math.log2(hz(name) / 440) + 69) % 12), out = [];
      for (let m = low; out.length < 9; m++) if (classes.includes(m % 12)) out.push(m);
      return out;
    };
    const RUN = { 8: [0, 2, 3, 4, 5, 4, 3, 2], 12: [0, 2, 1, 3, 2, 4, 3, 5, 4, 6, 5, 3], 16: [0, 2, 1, 3, 2, 4, 3, 5, 4, 6, 5, 7, 6, 4, 5, 3] };
    // Ever faster until the world has closed, and again until we look up
    for (const [k, count, touch] of [[0, 8, 0.34], [1, 8, 0.38], [2, 12, 0.42], [3, 12, 0.46], [4, 16, 0.52], [5, 16, 0.56], [8, 8, 0.3], [9, 12, 0.38], [10, 12, 0.42], [11, 12, 0.45], [12, 12, 0.48], [13, 16, 0.55]]) {
      strike(bar(k), chordAt(bar(k))[0], touch);
      RUN[count].forEach((step, i) => {
        const t = bar(k + i / count);
        strike(t, ladder(chordAt(t), 50)[step], touch * (i === 0 ? 1.25 : i % 4 === 0 ? 1.08 : 0.9));
      });
    }
    // Weightless: higher and slower
    let at = bar(6);
    [69, 74, 76, 81, 78, 86, 81, 88].forEach((note, i) => { strike(at, note, 0.42 - i * 0.03); at += 0.26 * 1.25 ** i; });
    ['D2', 'A2', 'D3', 'A3', 'D4', 'F#4', 'A4', 'D5'].forEach((note, i) => strike(bar(14) + i * 0.035, note, 0.62));
    return stem;
  },
  lamps() {
    const stem = new Stem(LENGTH);
    ['A4', 'D5', 'G5'].forEach((note, i) => {
      for (const [t, level] of [[bar(1 + i), 0.125], [bar(14) + 0.02 + 2.6 * i, i ? 0.08 : 0.11]]) {
        chime(stem, { t, note, level, pan: (i - 1) * 0.3 });
        chime(stem, { t: t + 0.004, note: note.replace(/\d/, (d) => Number(d) + 1), level: level * 0.28, pan: (1 - i) * 0.4, swell: 0 });
      }
    });
    for (const [t, level] of [[bar(5), 0.13], [bar(7), 0.06], [bar(8), 0.07], [bar(14), 0.16]]) chime(stem, { t, note: 'F#5', level, kind: 'warm', attack: 0.03, swell: 0.7 });
    return stem;
  },
  cities() {
    const stem = new Stem(LENGTH);
    const r = random(77);
    const many = curve([[13.68, 0], [16.68, 5], [17, 12], [21, 16], [26, 14], [35.36, 12], [42.02, 6], [44.02, 0]]);
    const all = ['D5', 'E5', 'F#5', 'A5', 'B5', 'D6', 'E6', 'F#6', 'A6', 'B6', 'D7', 'E7', 'F#7', 'A7'];
    for (let t = 13.6; t < 43.7;) {
      const rate = many(t);
      if (rate < 0.05) { t += 0.25; continue; }
      t += -Math.log(1 - r()) / rate;
      spark(stem, { t, note: all[Math.floor(r() * all.length)], level: 0.017 * (0.25 + 1.2 * r() ** 2.5), pan: 1.8 * r() - 0.9, fade: 0.7 + 1.6 * r() });
    }
    return stem;
  },
  depths() {
    const stem = new Stem(LENGTH);
    const loud = curve([[0, 0.6], [bar(5), 1], [16.68, 0.6], [17.48, 0], [20, 0.2], [bar(9), 0.7], [bar(14), 1], [44.02, 0.3]]);
    hold([[0.02, 'D1 D2'], [bar(1), 'Bb1'], [bar(2), 'G1'], [bar(3), 'C2'], [bar(4), 'A1'], [bar(5), 'D1 D2'], [bar(6), 'G1'], [bar(8), 'A1'], [bar(9), 'D2'], [bar(10), 'B1'], [bar(10.5), 'G1'], [bar(11), 'F#1'], [bar(11.5), 'E1'], [bar(12), 'G1'], [bar(12.5), 'A1'], [bar(13), 'Bb1'], [bar(13.5), 'C2'], [bar(14), 'D1 D2']], close)
      .forEach(({ t, note, end }, i) => section(stem, {
        t, end, notes: [[t, note]], loud, seed: 700 + i, players: 2, level: 0.10, attack: 0.3, release: 1.2, slope: 2, vibrato: 0, detune: 3, width: 0.15, tone: [90, 260],
      }));
    [[0.05, 0.26], [bar(5), 0.44], [bar(9), 0.26], [bar(13), 0.3], [bar(14), 0.42]].forEach(([t, level]) => boom(stem, { t, level }));
    return stem;
  },
  // Off the tower through the clouds, and down into the air of Paris
  wind: () => wind(LENGTH, curve([[0, 0.3], [9.97, 0.4], [13.21, 0.5], [14.88, 1], [16.08, 0.9], [16.48, 0.2], [17.48, 0], [20.5, 0], [22.4, 0.7], [24, 1], [26, 0.75], [29, 0.4], [34.36, 0.32], [37.36, 0.2], [44.02, 0.12], [46.02, 0]])),
  surf: () => surf(LENGTH, curve([[0, 0.42], [5, 0.36], [12.46, 0.28], [15.18, 0]])),
  beams: () => beams(LENGTH, [[bar(1), 0.14, 1], [bar(2), 0.14, 1], [bar(3), 0.14, 1]]),
  rise: () => endless(LENGTH, curve([[0, 0.12], [5, 0.45], [bar(5) - 0.4, 1], [bar(5) + 0.3, 0], [bar(10), 0], [bar(12), 0.2], [bar(14) - 0.3, 0.6], [bar(14) + 0.3, 0]]), curve([[0, 0.1], [bar(5), 0.32], [bar(9), 0.12], [bar(14), 0.24]])),
};

export const MIX = {
  strings: [0, 0.60, 0.35], violins: [3, 0.7, 0.4], horns: [1, 0.8, 0.45], voices: [2, 1.0, 0.7], piano: [-3, 0.55, 0.3],
  lamps: [4, 0.8, 0.7], cities: [4, 1.0, 0.9], depths: [-6, 0.15, 0.1], wind: [-1, 0.05, 0.1], surf: [-5, 0.08, 0.1], beams: [-2, 0.2, 0.2], rise: [-12, 0.6, 0.5],
};
export const inside = curve([[0, 0], [8.72, 0.25], [bar(5), 0.9], [17.48, 1.3], [22, 0.7], [bar(14), 0.9], [46.02, 1]]);

export default parts;
