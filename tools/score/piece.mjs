/**
 * From one lighthouse to the other.
 *
 * Cape Otway flashes three times, then waits. It always gets the same three
 * notes: A, D, G, one fourth on top of another, a question that leans on its
 * last note. Ponta do Albernaz has one note, F#, and flashes every five
 * seconds. It is the note that G wants to fall to. It is first heard when we
 * first see that light, straight up, from the other side of the world; and the
 * four notes meet at the end, when both lamps can see each other.
 *
 * At the very middle everything is gone but A. On the far side the question
 * hangs upside down: A, E, B.
 */
import { Stem, curve, random, hz } from './dsp.mjs';
import { section, hold, strings, throats, piano, chime, spark, boom } from './players.mjs';
import { wind, surf, gulls, beams, endless, groans } from './nature.mjs';

export const LENGTH = 262;
const BAR = 2.48;                                   // the time between Otway's flashes as we leave it
const bar = (k) => 93.44 + BAR * k;

const CHORDS = [
  [0.3, 'D3 A3 D4 A4'], [4.6, 'D3 A3 D4 A4 E5'], [8.8, 'D3 B3 D4 G4 D5'], [13.2, 'E3 B3 D4 G4'], [17, 'A2 E3 A3 D4 E4'],
  [20.2, 'D2 A2 D3 A3 E4'], [22.92, 'G2 D3 G3 B3 D4'], [25.52, 'C3 G3 D4 E4'], [29.4, 'D3 A3'], [34, 'D3 A3 E4'],
  [37.84, 'D2 A2 D3 A3 E4'], [40.52, 'G2 D3 G3 B3 D4'], [43.24, 'C3 G3 C4 E4'], [46.2, 'A2 E3 A3 D4 E4'],
  // The horizon lifts, and the third is minor
  [50, 'D2 A2 D3 F3 A3 E4'], [56.84, 'Bb1 F2 Bb2 D3 A3 D4'], [62.2, 'G2 D3 Bb3 D4 A4'], [68, 'A2 E3 G3 D4 E4 A4'],
  [71, 'A1 A2 E3 G3 D4 E4 A4 D5'], [74, 'D2 A2 D3 A3 D4 E4 A4 D5 E5'], [77, 'D3 A3 D4 E4 A4'], [80.6, 'D3 A3 D4 G4'],
  // Someone has left a light on
  [85.16, 'D3 A3 D4 F#4 A4'], [90.16, 'B2 F#3 A3 D4 F#4'],
  [bar(0), 'G2 D3 B3 F#4 A4'], [bar(1), 'A2 E3 G3 B3 D4'], [bar(2), 'A2 E3 G3 C#4 E4'],
  [bar(3), 'D2 A2 F#3 A3 D4 E4'], [bar(4), 'C#3 A3 C#4 E4 A4'], [bar(5), 'B2 F#3 A3 D4 F#4'], [bar(6), 'G2 D3 B3 F#4 A4'],
  [bar(7), 'F#2 D3 A3 D4 F#4'], [bar(8), 'E2 B2 G3 D4 F#4'], [bar(9), 'A2 E3 G3 D4 E4'], [bar(9.5), 'A2 E3 G3 C#4 E4'],
  [bar(10), 'Bb1 Bb2 F3 D4 E4 A4'], [bar(11), 'C2 C3 G3 D4 E4 A4'], [bar(12), 'D2 A2 D3 F#3 A3 E4 A4 D5'],
  // Letting go
  [126.2, 'D3 F#3 A3 E4 A4 D5'], [128.6, 'A3 E4 A4 D5'], [131, 'E4 A4 A5'], [134, 'A4 A5'], [138.4, ''],
  [142.3, 'E4 A4 D5'], [145.16, 'B3 E4 A4 D5'],
  // Paris, and the tune once more
  [150.16, 'E2 B2 G3 D4 F#4'], [155.16, 'A2 E3 A3 D4 E4'], [160.16, 'D2 A2 F#3 A3 D4 E4'], [162.66, 'C#3 A3 C#4 E4 A4'],
  [165.16, 'B2 F#3 A3 D4 F#4'], [167.66, 'G2 D3 B3 F#4 A4'], [170.16, 'F#2 D3 A3 D4 F#4'], [172.66, 'E2 B2 G3 D4 F#4'],
  [175.16, 'A2 E3 G3 D4 E4'], [177.66, 'A2 E3 G3 C#4 E4'],
  // Night
  [180.16, 'G2 D3 B3 D4 A4'], [185.16, 'F#2 D3 A3 D4 E4'], [190.12, 'E2 B2 G3 D4 F#4'], [195.88, 'B2 F#3 A3 D4 E4'],
  [199.96, 'A2 E3 A3 C#4 F#4'], [204.72, 'F#2 C#3 A3 E4'], [210.52, 'G2 D3 B3 C#4 F#4'], [217.28, 'A2 F#3 A3 D4 E4'],
  [224.2, 'B2 F#3 A3 D4 F#4'], [230.6, 'G2 D3 B3 F#4 A4'],
  // And tomorrow
  [236.16, 'E2 B2 G3 D4 F#4 B4'], [238.5, 'A2 E3 G3 D4 E4 A4'], [240.16, 'Bb1 Bb2 F3 D4 E4 A4'], [242.76, 'C2 C3 G3 D4 E4 A4'],
  [245.36, 'A1 A2 E3 G3 D4 E4 A4'], [246.4, 'D2 A2 D3 F#3 A3 D4 F#4 A4 D5'],
];

const violins = [
  [bar(3), bar(5) - 0.05, [[bar(3), 'F#5'], [bar(3.75), 'E5'], [bar(4), 'C#5'], [bar(4.5), 'E5']]],
  [bar(5), bar(7) - 0.05, [[bar(5), 'D5'], [bar(5.75), 'A5'], [bar(6), 'F#5'], [bar(6.5), 'D5']]],
  [bar(7), bar(9) - 0.05, [[bar(7), 'A5'], [bar(7.75), 'D6'], [bar(8), 'B5'], [bar(8.5), 'G5']]],
  [bar(9), bar(10) - 0.03, [[bar(9), 'A5'], [bar(9.5), 'C#6']]],
  [bar(10), 129, [[bar(10), 'D6'], [bar(11), 'E6'], [bar(12), 'F#6']]],
  [160.16, 170.11, [[160.16, 'F#5'], [162.04, 'E5'], [162.66, 'C#5'], [163.91, 'E5'], [165.16, 'D5'], [167.04, 'A5'], [167.66, 'F#5'], [168.91, 'D5']]],
  [170.16, 180.1, [[170.16, 'A5'], [172.04, 'D6'], [172.66, 'B5'], [173.91, 'G5'], [175.16, 'A5'], [177.66, 'E5']]],
  [236.16, 240.1, [[236.16, 'G5'], [237.4, 'F#5'], [238.5, 'E5']]],
  [240.16, 251, [[240.16, 'A5'], [242.76, 'D6'], [245.36, 'G6'], [246.4, 'F#6']]],
];

const parts = {
  strings() {
    const stem = new Stem(LENGTH);
    const loud = curve([[0, 0.15], [3, 0.42], [9, 0.52], [17, 0.56], [21, 0.64], [25, 0.48], [28.5, 0.16], [33, 0.18], [37.5, 0.34], [41, 0.44],
      [44.5, 0.48], [47, 0.42], [49.8, 0.56], [50.6, 0.34], [56, 0.46], [62, 0.6], [68, 0.76], [73.6, 1], [74.8, 0.72], [78, 0.34], [84, 0.2],
      [87, 0.40], [90, 0.44], [93, 0.5], [98, 0.64], [100.9, 0.84], [105, 0.78], [110, 0.84], [116, 0.92], [118.3, 0.97], [123.4, 1], [125.6, 0.74],
      [129, 0.42], [133, 0.24], [138, 0.05], [142, 0.1], [145, 0.22], [150, 0.34], [159, 0.40], [165, 0.56], [173, 0.66], [178, 0.50], [181, 0.36], [185, 0.40], [190, 0.44], [196, 0.46], [200, 0.42], [205, 0.38],
      [211, 0.46], [218, 0.40], [225, 0.42], [231, 0.44], [235, 0.55], [240, 0.82], [245, 0.93], [246.6, 1], [249, 0.74], [252, 0.3], [259, 0]]);
    hold(CHORDS, 251.6).forEach(({ t, note, end }, i) => {
      const f = hz(note);
      section(stem, {
        t, end, notes: [[t, note]], loud, seed: i, level: 0.045 * (f < 110 ? 1.3 : f > 500 ? 0.62 : 1), players: f < 130 ? 5 : 8,
        attack: t > 250 ? 0.1 : [74, bar(3), bar(10), bar(12), 246.4].includes(t) ? 0.16 : 0.9, release: end > 251 ? 6 : 1.5,
        vibrato: f < 130 ? 7 : 11, pulse: f < 200 ? 5 : 5.7, pan: f < 200 ? 0.35 : f > 420 ? -0.35 : 0, width: 0.5,
        tone: [340 + f * 0.9, 2300 + f * 2.2],
      });
    });
    return strings(stem);
  },

  violins() {
    const stem = new Stem(LENGTH);
    const loud = curve([[bar(3), 0.72], [bar(7), 0.82], [bar(9.9), 0.98], [bar(12), 1], [126, 0.8], [129.5, 0.3], [159, 0.3], [165, 0.5], [172, 0.62], [177, 0.5], [181, 0.2], [236, 0.55], [240, 0.82], [246.6, 0.95], [250, 0.5], [253, 0.2]]);
    violins.forEach(([t, end, notes], i) => {
      const o = { t, end, loud, players: 10, attack: 0.28, release: (end > 125 && end < 130) || end === 180.1 ? 4 : end > 250 ? 4 : 0.35, vibrato: 17, pulse: 5.9, pan: -0.4, width: 0.45 };
      section(stem, { ...o, notes, seed: 200 + i, level: 0.050, tone: [1000, 6200] });
      // An octave below, for warmth
      const lower = notes.map(([at, note]) => [at, note.replace(/\d/, (d) => d - 1)]);
      section(stem, { ...o, notes: lower, seed: 300 + i, level: 0.040, tone: [800, 4600], pan: 0.1 });
    });
    return strings(stem);
  },

  // A slow line for a few cellos, coming down through the night
  cellos() {
    const stem = new Stem(LENGTH);
    const loud = curve([[186, 0.2], [191, 0.5], [200, 0.6], [205, 0.55], [211, 0.66], [217, 0.4], [220, 0.2]]);
    [[190.12, 195.8, [[190.12, 'F#4'], [193, 'G4'], [194.4, 'F#4']]], [195.88, 204.6, [[195.88, 'D4'], [198.4, 'E4'], [199.96, 'C#4'], [202.6, 'E4']]],
      [204.72, 217.2, [[204.72, 'A4'], [207.6, 'E4'], [210.52, 'F#4'], [213, 'B4'], [215, 'A4']]]].forEach(([t, end, notes], i) => {
      section(stem, { t, end, notes, loud, seed: 400 + i, players: 4, level: 0.060, attack: 0.5, release: 1.1, vibrato: 16, pulse: 5.3, pan: 0.3, width: 0.3, tone: [600, 3400], slide: 0.13 });
    });
    return strings(stem);
  },

  horns() {
    const stem = new Stem(LENGTH);
    const loud = curve([[3, 0.3], [6.5, 0.5], [9, 0.32], [11, 0.42], [14, 0.2], [bar(7), 0.62], [bar(10), 0.9], [bar(12), 0.95], [127, 0.4], [168, 0.3], [173, 0.48], [181, 0.2], [236, 0.5], [240, 0.75], [246.6, 0.95], [250, 0.5]]);
    const play = (t, end, notes, o = {}) => section(stem, {
      t, end, notes, loud, players: 4, level: 0.066, attack: 0.22, release: 0.8, vibrato: 2, detune: 4, slope: 0.9, tone: [300, 2300], poles: 2,
      pan: 0.25, width: 0.3, scoop: 22, slide: 0.07, seed: Math.round(t * 10), ...o,
    });
    play(3.4, 8.8, [[3.4, 'A3'], [5.2, 'D4'], [6.4, 'E4']]);
    play(9.6, 13.6, [[9.6, 'B3'], [11.1, 'A3']]);
    play(bar(7), bar(9) - 0.08, [[bar(7), 'A4'], [bar(7.75), 'D5'], [bar(8), 'B4'], [bar(8.5), 'G4']]);
    play(bar(9), bar(10) - 0.05, [[bar(9), 'A4'], [bar(9.5), 'C#5']]);
    play(bar(10), 127, [[bar(10), 'D5'], [bar(11), 'E5'], [bar(12), 'F#5']], { release: 2.5 });
    play(170.16, 180.1, [[170.16, 'A4'], [172.04, 'D5'], [172.66, 'B4'], [173.91, 'G4'], [175.16, 'A4'], [177.66, 'C#5']], { release: 2.5 });
    play(240.16, 249.5, [[240.16, 'A4'], [242.76, 'D5'], [245.36, 'G5'], [246.4, 'F#5']], { release: 3 });
    // The low ones only for the great chords
    for (const [t, end, low] of [[bar(10), bar(11), 'Bb2 F3'], [bar(11), bar(12), 'C3 G3'], [bar(12), 126, 'D3 A3'], [240.16, 242.7, 'Bb2 F3'], [242.76, 245.3, 'C3 G3'], [245.36, 246.35, 'A2 E3'], [246.4, 249, 'D3 A3']]) {
      for (const note of low.split(' ')) play(t, end - 0.05, [[t, note]], { level: 0.055, pan: 0.4, attack: 0.3, release: 1.2 });
    }
    return stem.each(() => {});
  },

  women() {
    const stem = new Stem(LENGTH);
    const loud = curve([[73.8, 0.9], [75.5, 0.75], [80, 0.35], [85, 0.3], [88, 0.62], [92, 0.4], [112, 0.4], [118, 0.8], [123.4, 1], [127, 0.75], [131, 0.6], [134, 0.66], [138, 0.2],
      [142, 0.2], [146, 0.5], [186, 0.55], [196, 0.4], [200, 0.15], [233, 0.2], [238, 0.6], [243, 0.85], [246.6, 1], [250, 0.6], [254, 0.1]]);
    const lines = [
      ...hold([[74, 'D4 A4 D5 E5'], [77.5, 'A4 D5']], 82),
      ...hold([[85.16, 'F#4 A4 D5'], [90.16, 'F#4 B4 D5']], 93),
      ...hold([[112, 'A4 D5'], [bar(8), 'B4 D5'], [bar(9), 'A4 D5 E5'], [bar(10), 'A4 D5 F5'], [bar(11), 'G4 C5 E5'], [bar(12), 'A4 D5 F#5'], [127.5, 'A4 D5'], [131, 'A4 A5']], 137),
      ...hold([[142.3, 'A4 D5'], [145.16, 'A4 D5 F#5'], [150.16, 'B4 D5'], [155.16, 'A4 D5'], [160.16, 'F#4 A4'], [165.16, 'F#4 B4'], [170.16, 'F#4 A4 D5'], [172.66, 'G4 B4 D5'], [175.16, 'E4 A4'], [180.16, 'B4 D5'], [185.16, 'A4 D5'], [190.12, 'G4 B4'], [195.88, 'F#4 A4']], 199.5),
      ...hold([[233.4, 'F#4 A4'], [236.16, 'G4 B4'], [238.5, 'A4 D5'], [240.16, 'A4 D5 F5'], [242.76, 'G4 C5 E5'], [245.36, 'G4 D5 E5'], [246.4, 'A4 D5 F#5']], 250.5),
    ];
    lines.forEach(({ t, note, end }, i) => section(stem, {
      t, end, notes: [[t, note]], loud, seed: 500 + i, players: 7, level: 0.05, attack: t === 74 || t === 246.4 ? 0.25 : 1.1, release: 2,
      slope: 1.25, vibrato: 22, pulse: 5.4, detune: 9, width: 0.8, tone: [1500, 9000],
    }));
    return throats(stem, 'women', curve([[73, 1], [78, 0.5], [84, 0.05], [112, 0.1], [118, 0.75], [124, 0.95], [130, 0.2], [134, 0], [233, 0.1], [240, 0.7], [246.4, 1], [251, 0.4]]));
  },

  men() {
    const stem = new Stem(LENGTH);
    const loud = curve([[50, 0.2], [57, 0.5], [68, 0.75], [73.7, 1], [77, 0.5], [80, 0.2], [118, 0.8], [124, 0.95], [128, 0.4], [240, 0.75], [246.6, 1], [250, 0.5]]);
    const lines = [
      ...hold([[50.5, 'D3 A3'], [56.84, 'D3 F3 Bb3'], [62.2, 'D3 G3 Bb3'], [68, 'E3 A3 D4'], [74, 'D3 A3 D4']], 78),
      ...hold([[bar(10), 'Bb2 F3 D4'], [bar(11), 'C3 G3 E4'], [bar(12), 'D3 A3 F#4']], 127),
      ...hold([[240.16, 'Bb2 F3 D4'], [242.76, 'C3 G3 E4'], [245.36, 'A2 E3 D4'], [246.4, 'D3 A3 F#4']], 250),
    ];
    lines.forEach(({ t, note, end }, i) => section(stem, {
      t, end, notes: [[t, note]], loud, seed: 600 + i, players: 7, level: 0.055, attack: t === 74 || t === 246.4 ? 0.25 : 1.2, release: 2,
      slope: 1.2, vibrato: 16, pulse: 5, detune: 9, width: 0.7, tone: [900, 6000],
    }));
    return throats(stem, 'men', curve([[50, 0], [66, 0.3], [73.5, 1], [79, 0.3], [118, 0.8], [125, 0.9], [240, 0.8], [247, 1]]));
  },

  piano() {
    const stem = new Stem(LENGTH);
    const r = random(9);
    const strike = (t, note, touch, level = 1) => piano(stem, {
      t: t + (r() - 0.5) * 0.012, note, touch: touch * (0.92 + 0.16 * r()), level: 0.16 * level * touch ** 0.8, seconds: 7,
    });
    // Notes of a chord, climbing from somewhere near `low`
    const ladder = (names, low, count) => {
      const classes = [...new Set(names.split(' ').map((name) => Math.round(12 * Math.log2(hz(name) / 440) + 69) % 12))];
      const out = [];
      for (let m = low; out.length < count; m++) if (classes.includes(m % 12)) out.push(m);
      return out;
    };
    const chordAt = (t) => CHORDS.reduce((found, c) => (c[0] <= t + 0.02 ? c : found), CHORDS[0]);
    const PATTERNS = {
      8: [0, 2, 3, 4, 5, 4, 3, 2], 12: [0, 2, 1, 3, 2, 4, 3, 5, 4, 6, 5, 3],
      16: [0, 2, 1, 3, 2, 4, 3, 5, 4, 6, 5, 7, 6, 4, 5, 3],
    };
    const run = (t, long, count, touch, low = 50) => {
      const steps = ladder(chordAt(t)[1], low, 9);
      PATTERNS[count].forEach((step, i) => {
        const at = t + (long * i) / count;
        strike(at, chordAt(at) === chordAt(t) ? steps[step] : ladder(chordAt(at)[1], low, 9)[step], touch * (i === 0 ? 1.25 : i % 4 === 0 ? 1.08 : 0.9));
      });
    };
    [[31, 'A3'], [32.4, 'D4'], [33.8, 'E4'], [35.2, 'A4'], [36.5, 'E4']].forEach(([t, note]) => strike(t, note, 0.24));
    for (const [t, long, touch] of [[37.84, 2.68, 0.32], [40.52, 2.72, 0.35], [43.24, 2.96, 0.36]]) { strike(t, chordAt(t)[1].split(' ')[0], 0.35); run(t, long, 8, touch); }
    [[46.2, 'A2'], [46.2, 'E3'], [46.6, 'A3'], [47.05, 'D4'], [47.6, 'E4'], [48.3, 'A4']].forEach(([t, note], i) => strike(t, note, 0.33 - i * 0.02));
    [[85.2, 'D3'], [85.9, 'A3'], [86.7, 'D4'], [87.6, 'E4'], [88.6, 'A4'], [90.16, 'B2'], [90.6, 'F#3'], [91.1, 'A3'], [91.6, 'D4'], [92.1, 'E4'], [92.6, 'F#4'], [93.05, 'A4']]
      .forEach(([t, note], i) => strike(t, note, 0.22 + i * 0.012));
    for (let k = 0; k < 13; k++) {
      strike(bar(k), chordAt(bar(k))[1].split(' ')[0], 0.4 + k * 0.025);
      run(bar(k), BAR, k < 3 ? 8 : k < 10 ? 12 : 16, 0.32 + k * 0.024, k < 10 ? 50 : 53);
    }
    // Slower and slower, higher and higher, then nothing
    let at = bar(13);
    [66, 69, 74, 76, 81, 78, 86, 81, 88, 93].forEach((note, i) => { strike(at, note, 0.42 - i * 0.03); at += 0.28 * 1.32 ** i; });
    // Night: a hand wandering over each chord until the light comes round again
    for (let k = 0; k < 8; k++) {
      const t = 160.16 + 2.5 * k;
      strike(t, chordAt(t)[1].split(' ')[0], 0.34);
      run(t, 2.5, 12, [0.26, 0.28, 0.31, 0.33, 0.37, 0.38, 0.34, 0.29][k], 50);
    }
    const flashes = [150.16, 155.16, 160.16, 180.16, 185.16, 190.12, 195.88, 199.96, 204.72, 210.52, 217.28, 224.2, 230.6, 236.16];
    flashes.slice(0, -1).forEach((t, k) => {
      if (t === 160.16) return; // it has been playing
      const steps = ladder(chordAt(t)[1], 45, 9);
      const count = Math.round((flashes[k + 1] - t) / 0.78);
      strike(t, chordAt(t)[1].split(' ')[0], 0.30);
      [1, 3, 2, 4, 5, 3, 6, 4, 5, 2, 3][Symbol.iterator]().toArray().slice(0, count - 1).forEach((step, i) => {
        if (i > 4 && r() < 0.3) return;
        strike(t + ((i + 1) * (flashes[k + 1] - t)) / count, steps[step], 0.27 + 0.05 * r());
      });
    });
    [[236.16, 2.34, 8, 0.36], [238.5, 1.66, 8, 0.42], [240.16, 2.6, 12, 0.48], [242.76, 2.6, 16, 0.54], [245.36, 1.04, 8, 0.56]].forEach(([t, long, count, touch]) => {
      strike(t, chordAt(t)[1].split(' ')[0], touch);
      run(t, long, count, touch, 53);
    });
    ['D2', 'A2', 'D3', 'A3', 'D4', 'F#4', 'A4', 'D5'].forEach((note, i) => strike(246.4 + i * 0.035, note, 0.6));
    return stem.each((x) => x);
  },

  lamps() {
    const stem = new Stem(LENGTH);
    const ask = (times, notes, level, o = {}) => times.forEach((t, i) => {
      chime(stem, { t, note: notes[i], level, pan: (i - 1) * 0.3, ...o });
      chime(stem, { t: t + 0.004, note: notes[i].replace(/\d/, (d) => Number(d) + 1), level: level * 0.28, pan: (1 - i) * 0.4, swell: 0, ...o });
    });
    const NOTES = ['A4', 'D5', 'G5'];
    ask([20.2, 22.92, 25.52], NOTES, 0.055);
    ask([37.84, 40.52, 43.24], NOTES, 0.115);
    ask([56.84, 59.52, 62.2], NOTES, 0.105);
    ask([75.36, 78, 80.6], NOTES, 0.085);
    ask([75.36, 78, 80.6].map((t) => t + 1.7), NOTES, 0.020, { kind: 'warm', attack: 0.05, swell: 0 });   // and back again, off the far side
    ask([bar(0), bar(1), bar(2)], NOTES, 0.105);
    ask([138.16, 140.76, 143.36], ['A5', 'E5', 'B4'], 0.034);
    ask([222.16, 224.76, 227.36], ['A5', 'D6', 'G6'], 0.017);
    ask([240.16, 242.76, 245.36], NOTES, 0.125);
    for (const [t, level] of [[85.16, 0.135], [90.16, 0.10], [110.16, 0.05], [115.16, 0.05], [125.16, 0.05], [130.16, 0.045], [135.16, 0.035], [145.16, 0.06], [150.16, 0.06], [155.16, 0.05], [160.16, 0.04], [165.16, 0.04], [170.16, 0.05], [175.16, 0.06], [180.16, 0.075],
      [185.16, 0.075], [190.12, 0.08], [195.88, 0.08], [199.96, 0.08], [204.72, 0.085], [210.52, 0.10], [217.28, 0.115], [224.2, 0.115], [230.6, 0.115], [236.16, 0.11], [246.4, 0.16], [251.4, 0.085]]) {
      chime(stem, { t, note: 'F#5', level, kind: 'warm', attack: 0.03, swell: 0.7 });
    }
    return stem;
  },

  // One note for every city that catches the eye
  cities() {
    const stem = new Stem(LENGTH);
    const r = random(77);
    const many = curve([[82, 0], [86, 1.6], [92, 1], [104, 1], [110, 3], [118, 10], [125, 14], [131, 8], [136, 2], [138.5, 0], [142.5, 0], [146, 4], [150, 8], [158, 12], [166, 15], [177, 14], [180, 9], [188, 10], [195, 5], [201, 0.6], [206, 0],
      [233, 0], [237, 4], [243, 9], [248, 6], [252, 0]]);
    const loud = curve([[82, 0.5], [110, 0.7], [124, 1], [134, 0.8], [146, 0.55], [188, 0.7], [200, 0.35], [237, 0.6], [246, 1], [252, 0.4]]);
    const all = ['D5', 'E5', 'F#5', 'A5', 'B5', 'D6', 'E6', 'F#6', 'A6', 'B6', 'D7', 'E7', 'F#7', 'A7'];
    const open = all.filter((note) => /[DEA]/.test(note));
    for (let t = 82; t < 252;) {
      const rate = many(t);
      if (rate < 0.05) { t += 0.25; continue; }
      t += -Math.log(1 - r()) / rate;
      const pick = (t > 117.5 && t < bar(12)) || (t > 239.5 && t < 246.4) ? open : all;
      // They come down with us
      const drop = t > 180 && t < 205 ? (t - 180) / 25 : 0;
      const i = Math.floor(r() ** (1 + drop * 1.5) * pick.length * (1 - 0.45 * drop));
      spark(stem, { t, note: pick[i], level: 0.018 * loud(t) * (0.25 + 1.2 * r() ** 2.5), pan: 1.8 * r() - 0.9, fade: 0.7 + 1.6 * r() });
    }
    return stem;
  },

  depths() {
    const stem = new Stem(LENGTH);
    const loud = curve([[0, 0.2], [6, 0.7], [18, 0.8], [26, 0.2], [37, 0.4], [47, 0.4], [50.5, 0.6], [73.6, 1], [80, 0.4], [93, 0.5], [101, 0.8], [123.5, 1], [129, 0.2], [180, 0.4], [210, 0.5], [217, 0.3], [236, 0.6], [246.6, 1], [252, 0.4]]);
    const line = [...hold([[0.2, 'D1 D2']], 26), ...hold([[37, 'D2']], 40.4),
      ...hold([[50, 'D1 D2'], [56.84, 'Bb1'], [62.2, 'G1'], [68, 'A1'], [74, 'D1 D2']], 82),
      ...hold([[bar(0), 'G1'], [bar(1), 'A1'], [bar(3), 'D2'], [bar(4), 'C#2'], [bar(5), 'B1'], [bar(6), 'G1'], [bar(7), 'F#1'], [bar(8), 'E1'], [bar(9), 'A1'], [bar(10), 'Bb1'], [bar(11), 'C2'], [bar(12), 'D1 D2']], 127),
      ...hold([[150.16, 'E1'], [155.16, 'A1'], [160.16, 'D2'], [162.66, 'C#2'], [165.16, 'B1'], [167.66, 'G1'], [170.16, 'F#1'], [172.66, 'E1'], [175.16, 'A1']], 180),
      ...hold([[180.16, 'G1'], [185.16, 'F#1'], [190.12, 'E1'], [195.88, 'B1'], [199.96, 'A1'], [204.72, 'F#1'], [210.52, 'G1']], 217),
      ...hold([[236.16, 'E1'], [238.5, 'A1'], [240.16, 'Bb1'], [242.76, 'C2'], [245.36, 'A1'], [246.4, 'D1 D2']], 251)];
    line.forEach(({ t, note, end }, i) => section(stem, {
      t, end, notes: [[t, note]], loud, seed: 700 + i, players: 2, level: 0.10, attack: 0.6, release: 1.4, slope: 2, vibrato: 0, detune: 3, width: 0.15, tone: [90, 260],
    }));
    [[50, 0.22], [74, 0.42], [bar(3), 0.30], [bar(10), 0.36], [bar(12), 0.30], [246.4, 0.42]].forEach(([t, level]) => boom(stem, { t, level }));
    return stem;
  },

  wind: () => wind(LENGTH, curve([[0, 0], [11, 0], [15, 0.25], [19, 0.85], [21.5, 1], [23.8, 0.8], [26.5, 0.34], [29, 0.2], [36, 0.22], [44, 0.2], [50, 0.28], [60, 0.34], [72, 0.5], [75.5, 0.2],
    [86, 0.12], [92, 0.25], [97, 0.55], [101.2, 0.95], [104, 0.75], [110, 0.4], [117, 0.1], [122, 0], [159, 0], [166, 0.3], [172, 0.36], [177, 0.42], [181, 0.7], [184, 0.5], [188, 0.06], [195, 0.14], [200, 0.5], [203.6, 0.9], [207, 0.7], [213, 0.34], [220, 0.22], [233, 0.2], [252, 0.18], [259, 0]])),
  surf: () => surf(LENGTH, curve([[22.5, 0], [26, 0.34], [29, 0.62], [33, 0.6], [37, 0.52], [44, 0.46], [52, 0.42], [66, 0.36], [74, 0.3], [84, 0.24], [90, 0.2], [95, 0.08], [99, 0], [204, 0], [209, 0.25], [214, 0.55], [218, 0.5],
    [226, 0.44], [234, 0.36], [244, 0.26], [251, 0.36], [256, 0.34], [261.5, 0]])),
  gulls: () => gulls(LENGTH),
  beams: () => beams(LENGTH, [[56.84, 0.12, 1], [59.52, 0.12, 1], [62.2, 0.12, 1], [210.52, 0.10, 1], [217.28, 0.22, 1], [224.2, 0.28, 1], [230.6, 0.30, 1], [236.16, 0.30, 1], [241.36, 0.26, 1], [246.4, 0.30, 1]]),
  rise: () => {
    const up = endless(LENGTH, curve([[50, 0], [57, 0.22], [66, 0.55], [73.5, 1], [74.4, 0], [233, 0], [238, 0.22], [245.3, 0.55], [246.6, 0]]), curve([[50, 0.05], [74, 0.17], [233, 0.08], [246, 0.14]]));
    const down = endless(LENGTH, curve([[186, 0], [193, 0.2], [202, 0.3], [207, 0]]), () => -0.09, 260);
    up.add(0, down.L, down.R);
    return up;
  },
  ground: () => groans(LENGTH, [[50.4, 5.5, 46, 64, 0.16, -0.4], [55.5, 4.6, 70, 52, 0.13, 0.5], [59.8, 6, 55, 88, 0.17, -0.2], [64.6, 5, 62, 98, 0.17, 0.4], [68.4, 5.6, 49, 110, 0.22, 0]]),
};

/** Level in dB, and how much goes to the hall and to the space inside the world */
export const MIX = {
  strings: [0, 0.60, 0.40], violins: [3, 0.7, 0.45], cellos: [0, 0.7, 0.45], horns: [1, 0.8, 0.5], women: [2, 1.0, 0.8], men: [1, 1.0, 0.7], piano: [-3, 0.55, 0.35],
  lamps: [4, 0.8, 0.8], cities: [4, 1.0, 1.0], depths: [-6, 0.15, 0.1], wind: [-6, 0.05, 0.1], surf: [-5, 0.08, 0.1], gulls: [-3, 0.6, 0.5], beams: [-2, 0.2, 0.2], rise: [-11, 0.6, 0.5], ground: [-4, 0.4, 0.6],
};
/** How much the inside of the world echoes: not at all until it has closed */
export const inside = curve([[52, 0], [66, 0.25], [74, 1], [100, 0.8], [125, 0.9], [138, 1.5], [180, 1.1], [205, 0.7], [235, 0.75], [247, 1], [252, 1]]);

export default parts;
