/**
 * What plays while you fly about on your own: slow chords for the day side and
 * the night side, and wind and surf that follow where you are. Each round
 * starts while the last is still fading, so the ends overlap.
 */
import { Stem, curve, random, hz } from './dsp.mjs';
import { section, hold, strings, throats, piano, chime, spark } from './players.mjs';
import { wind, surf } from './nature.mjs';

export const OVERLAP = 6;

function drift(chords, { seconds, seed, notes, light, dark = 0 }) {
  const stem = new Stem(seconds);
  const lines = hold(chords, seconds - 1);
  const breath = curve(chords.flatMap(([t], i) => [[t, 0.42], [t + 3.5, 0.62 - 0.1 * (i % 2)]]));
  const low = new Stem(seconds);
  lines.forEach(({ t, note, end }, i) => {
    const f = hz(note);
    section(low, {
      t, end, notes: [[t, note]], loud: breath, seed: seed + i, level: 0.05 * (f > 500 ? 0.7 : 1), players: 7, attack: 2.2, release: 2.6,
      vibrato: 10, pan: f < 200 ? 0.3 : -0.2, width: 0.6, tone: [340 + f * 0.9, (2000 - dark * 700) + f * 2],
    });
  });
  strings(low);
  const voices = new Stem(seconds);
  lines.filter(({ note }) => hz(note) > 280).forEach(({ t, note, end }, i) => section(voices, {
    t: t + 0.6, end, notes: [[t, note]], loud: breath, seed: seed + 60 + i, players: 6, level: 0.05, attack: 2.5, release: 2.6, slope: 1.25, vibrato: 20, detune: 9, width: 0.8, tone: [1500, 9000],
  }));
  throats(voices, 'women', () => 0.12);
  stem.add(0, low.L, low.R);
  stem.add(0, voices.L, voices.R, 1.5);
  const r = random(seed);
  for (let t = 2; t < seconds - 4; t += 1.1 + 3.2 * r() ** 1.5) {
    piano(stem, { t, note: notes[Math.floor(r() * notes.length)], touch: 0.2 + 0.14 * r(), level: 0.055 });
  }
  for (let t = 1; t < seconds - 2; t += -Math.log(1 - r()) / 1.6) {
    spark(stem, { t, note: notes[Math.floor(r() * notes.length)].replace(/\d/, (d) => Number(d) + 2), level: 0.006 * (0.3 + r()), pan: 1.8 * r() - 0.9, fade: 1 + r() });
  }
  light.forEach(([t, note, kind]) => chime(stem, { t, note, level: 0.05, kind, attack: kind === 'warm' ? 0.03 : 0.006 }));
  return stem;
}

export const LOOP_ROOM = { day: 0.8, night: 0.9 };
export default {
  day: () => drift([[0, 'D3 A3 E4 A4'], [9, 'G2 D3 B3 D4 A4'], [18, 'A2 E3 B3 D4 E4'], [27, 'B2 F#3 A3 D4 E4'], [36, 'G2 D3 B3 F#4 A4'], [45, 'D3 A3 E4 F#4 A4']], {
    seconds: 54, seed: 800, notes: ['A3', 'D4', 'E4', 'A4', 'B4', 'D5', 'E5'], light: [[6, 'A4', 'glass'], [8.65, 'D5', 'glass'], [11.3, 'G5', 'glass'], [38, 'F#5', 'warm']],
  }),
  night: () => drift([[0, 'B2 F#3 A3 D4'], [9, 'G2 D3 B3 F#4'], [18, 'F#2 C#3 A3 E4'], [27, 'E2 B2 G3 D4 F#4'], [36, 'D3 A3 E4 F#4'], [45, 'A2 E3 B3 C#4']], {
    seconds: 54, seed: 900, dark: 1, notes: ['F#3', 'B3', 'D4', 'E4', 'F#4', 'A4', 'B4'], light: [[5, 'F#5', 'warm'], [15, 'F#5', 'warm'], [30, 'F#5', 'warm'], [40, 'F#5', 'warm']],
  }),
  wind: () => wind(34, () => 0.62),
  surf: () => surf(46, () => 0.6),
};
