import { MADE } from './builder.js';

/** Buildings and monuments that everybody knows. See landmarks.js for what an entry says */

const LIMESTONE = [0.46, 0.36, 0.235];
const CASING = [0.56, 0.47, 0.335];

/** Four sides to a point, in steps. It goes 12 m down, for there's always sand on one side of it */
function pyramid(b, side, height, { color = LIMESTONE, made = MADE.courses, top = height } = {}) {
  const at = (y) => (side / 2) * (1 - y / height);
  const ring = (y) => [[-at(y), -at(y)], [-at(y), at(y)], [at(y), at(y)], [at(y), -at(y)]];
  b.prism(ring(-12), -12, top, color, made, { taper: at(top) / at(-12) });
}

const PYRAMIDS = [
  // name, lat, lon, metres along a side, high, the ground, metres missing at the top
  ['the Great Pyramid', 29.9792, 31.1342, 230.3, 146.6, 60, 8],
  ['the Pyramid of Khafre', 29.97603, 31.13078, 215.3, 143.5, 70, 0.6],
  ['the Pyramid of Menkaure', 29.97253, 31.12825, 104, 65, 70, 4],
];

export const MONUMENTS = [
  ...PYRAMIDS.map(([name, lat, lon, side, height, ground, gone]) => ({
    name, lat, lon, ground, reach: 24, clear: [[0, 0, side * 0.5]], flood: [1, 0.72, 0.42, 0.10],
    build(b) { pyramid(b, side, height, { top: height - gone }); },
  })),
];
