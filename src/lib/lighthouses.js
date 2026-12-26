import * as THREE from 'three';
import { EARTH_RADIUS as R, latLonToDirection, frameAt, bend } from './geo.js';
import { OTWAY, ALBERNAZ, SITES, sculpt } from './sites.js';
import { Builder, MADE } from './builder.js';
import { exaggeration, lift } from './terrain.js';
import { propVertex, propFragment, propShadowVertex } from '../shaders/props.js';

const WHITE = [0.80, 0.79, 0.76];
const RED = [0.42, 0.035, 0.028];
const IRON = [0.50, 0.52, 0.53];

const ground = (site) => (x, y) => sculpt(site, x, y, site.ground) - site.ground;

/** Points along a line of [x, y], evenly spaced */
function walk(line, step) {
  const out = [];
  let left = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, ay] = line[i];
    const [bx, by] = line[i + 1];
    const len = Math.hypot(bx - ax, by - ay);
    for (let d = left; d < len; d += step) out.push([ax + ((bx - ax) * d) / len, ay + ((by - ay) * d) / len]);
    left = (step - ((len - left) % step)) % step;
  }
  out.push(line[line.length - 1]);
  return out;
}

/** White posts with a rail, following the ground */
function fence(b, line, floor, { step = 2.2, height = 1.1, thick = 0.12, rails = [1, 0.5] } = {}) {
  const posts = walk(line, step);
  posts.forEach(([x, y], i) => {
    const g = floor(x, y);
    b.box(x, g - 0.3, y, thick, height + 0.3, thick, WHITE, MADE.timber);
    if (!i) return;
    const [px, py] = posts[i - 1];
    for (const f of rails) {
      b.bar([px, floor(px, py) + height * f, py], [x, g + height * f, y], f === 1 ? thick * 1.2 : thick * 0.6, WHITE, MADE.timber, thick);
    }
  });
}

/** A wall along a line. Drystone ones wander a little. */
function wall(b, line, floor, height, thick, color, made) {
  const posts = walk(line, made === MADE.drystone ? 1.1 : 3);
  const wobble = (i, k) => (made === MADE.drystone ? 0.16 * Math.sin(i * 12.9898 + k * 78.233) : 0);
  for (let i = 0; i + 1 < posts.length; i++) {
    const [ax, ay] = posts[i];
    const [bx, by] = posts[i + 1];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 0.01) continue;
    const n = [(by - ay) / len, -(bx - ax) / len];
    const corner = (x, y, k, side, top) => [
      x + n[0] * side * (thick / 2) * (top ? 0.72 : 1),
      floor(x, y) + (top ? height * (1 + wobble(k, 1)) : -0.5),
      y + n[1] * side * (thick / 2) * (top ? 0.72 : 1)];
    b.part++;
    const [a0, a1, a2, a3] = [corner(ax, ay, i, 1, 0), corner(ax, ay, i, 1, 1), corner(ax, ay, i, -1, 0), corner(ax, ay, i, -1, 1)];
    const [c0, c1, c2, c3] = [corner(bx, by, i + 1, 1, 0), corner(bx, by, i + 1, 1, 1), corner(bx, by, i + 1, -1, 0), corner(bx, by, i + 1, -1, 1)];
    b.quad(c0, a0, a1, c1, color, made);
    b.quad(a2, c2, c3, a3, color, made);
    b.quad(a1, a3, c3, c1, color, made);
    if (i === 0) b.quad(a0, a2, a3, a1, color, made);
    if (i === posts.length - 2) b.quad(c2, c0, c1, c3, color, made);
  }
}

/** The great lens: rings of prisms around eight bull's-eyes */
function lens(b, y, height, radius) {
  const outline = [];
  for (let i = 0; i <= 26; i++) {
    const t = i / 26;
    const bulge = Math.sin(Math.PI * t) ** 0.7;
    outline.push([radius * (0.52 + 0.48 * bulge) - (i % 2 ? 0.035 : 0), y + height * t]);
  }
  b.lathe(outline, [0.55, 0.62, 0.58], MADE.lens, 16);
  b.lathe([[radius * 0.6, y - 0.35], [radius * 0.62, y], [0, y]], [0.35, 0.30, 0.16], MADE.metal, 24);
  b.lathe([[radius * 0.55, y + height], [radius * 0.3, y + height + 0.2], [0, y + height + 0.2]], [0.35, 0.30, 0.16], MADE.metal, 24);
}

function lantern(b, { y, height, radius, bars, frame, rows = 3 }) {
  const at = (i, h) => {
    const a = (i / bars) * 2 * Math.PI;
    return [radius * Math.cos(a), y + h, -radius * Math.sin(a)];
  };
  for (let i = 0; i < bars; i++) {
    b.bar(at(i, 0), at(i, height), 0.07, frame, MADE.metal);
    for (let k = 0; k <= rows; k++) b.bar(at(i, (height * k) / rows), at(i + 1, (height * k) / rows), 0.05, frame, MADE.metal);
  }
}

function vane(b, y, color) {
  b.bar([0, y, 0], [0, y + 1.75, 0], 0.05, color, MADE.metal);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * 2 * Math.PI;
    b.bar([0, y + 0.75, 0], [0.5 * Math.cos(a), y + 0.75, 0.5 * Math.sin(a)], 0.035, color, MADE.metal);
    b.box(0.5 * Math.cos(a), y + 0.68, 0.5 * Math.sin(a), 0.10, 0.16, 0.10, color, MADE.metal);
  }
  b.bar([-0.55, y + 1.45, 0.25], [0.6, y + 1.45, -0.27], 0.045, color, MADE.metal);
  b.box(-0.48, y + 1.30, 0.22, 0.26, 0.32, 0.03, color, MADE.metal);
}

function cottage(b, x, z, w, d, h, turn, floor, { chimneys = [], porch = false } = {}) {
  const y = floor(x, z) - 0.3;
  b.at(x, y, z, turn, () => {
    b.box(0, -0.6, 0, w, h + 0.6, d, WHITE, MADE.stone);
    b.box(0, -0.4, 0, w + 0.12, 0.75, d + 0.12, [0.42, 0.40, 0.37], MADE.stone);
    b.hip(0, h, 0, w, d, Math.min(w, d) * 0.27, [0.47, 0.48, 0.47], RED);
    for (const side of [0, Math.PI]) {
      b.at(0, 0, 0, side, () => {
        const n = Math.max(2, Math.floor(w / 4.2));
        for (let i = 0; i < n; i++) {
          const wx = (i - (n - 1) / 2) * (w / n);
          if (Math.abs(wx) < 0.8) b.box(wx, 0.3, d / 2 + 0.02, 1.1, 2.2, 0.12, RED, MADE.timber);
          else b.window(wx, 1.15, d / 2, 0.95, 1.5, WHITE);
        }
      });
      b.at(0, 0, 0, side + Math.PI / 2, () => {
        const n = Math.max(1, Math.floor(d / 5));
        for (let i = 0; i < n; i++) b.window((i - (n - 1) / 2) * (d / n), 1.15, w / 2, 0.95, 1.5, WHITE);
      });
    }
    for (const [cx, cz] of chimneys) {
      b.box(cx, h, cz, 0.9, d * 0.16 + 1.9, 0.9, WHITE, MADE.stone);
      b.box(cx, h + d * 0.16 + 1.9, cz, 1.15, 0.22, 1.15, RED, MADE.stone);
    }
    if (porch) {
      b.quad([-w / 2, 2.7, d / 2 + 2.4], [w / 2, 2.7, d / 2 + 2.4], [w / 2, h - 0.1, d / 2], [-w / 2, h - 0.1, d / 2], [0.47, 0.48, 0.47], MADE.roof);
      for (let i = 0; i <= 6; i++) b.box(-w / 2 + (w * i) / 6, -0.4, d / 2 + 2.3, 0.13, 3.1, 0.13, WHITE, MADE.timber);
    }
  });
}

/** Cape Otway: a white cone of sandstone from 1848 */
function buildOtway() {
  const b = new Builder();
  const floor = ground(OTWAY);
  // Footing and shaft
  b.lathe([[3.55, -1.4], [3.55, 0.12], [3.2, 0.16], [3.12, 0.55], [2.98, 0.62]], WHITE, MADE.stone, 64);
  const shaft = [];
  for (let i = 0; i <= 12; i++) { const t = i / 12; shaft.push([2.98 - 0.78 * t + 0.07 * Math.sin(Math.PI * t) * -1, 0.62 + 10.4 * t]); }
  b.lathe(shaft, WHITE, MADE.stone, 64);
  // Corbels and gallery
  b.lathe([[2.20, 11.02], [2.30, 11.05], [2.30, 11.2], [2.24, 11.24], [2.32, 11.45], [2.62, 11.72], [2.80, 11.84], [2.80, 12.06], [1.6, 12.06]], WHITE, MADE.paint, 64);
  b.rail(2.70, 12.06, 1.12, 20, RED, 0.05, [1, 0.62, 0.28]);
  // Lantern room
  b.lathe([[1.92, 12.06], [1.92, 13.1], [2.02, 13.14], [2.02, 13.26], [1.86, 13.3]], WHITE, MADE.paint, 16, false);
  b.box(0, 12.1, -1.93, 0.75, 1.0, 0.08, RED, MADE.metal);
  lantern(b, { y: 13.28, height: 2.55, radius: 1.86, bars: 16, frame: WHITE });
  lens(b, 13.45, 2.15, 1.05);
  // Dome, vent, vane
  b.lathe([[2.08, 15.80], [2.10, 15.98], [1.98, 16.04], [1.86, 16.32], [1.55, 16.78], [1.05, 17.15], [0.52, 17.36], [0.34, 17.40], [0.34, 17.72], [0.44, 17.76], [0.44, 17.86], [0.2, 18.02], [0, 18.06]], WHITE, MADE.paint, 48);
  b.lathe([[1.9, 15.81], [2.08, 15.80]].reverse(), WHITE, MADE.paint, 48);
  vane(b, 18.05, IRON);
  // Windows up the stair, and the door on the landward side
  for (const [a, y] of [[0, 3.9], [0, 6.6], [0, 9.2], [2.2, 5.2], [2.2, 8.1], [-2.0, 4.6], [-2.0, 7.4], [Math.PI, 5.9], [Math.PI, 8.9]]) {
    const r = 2.98 - 0.78 * ((y - 0.62) / 10.4) - 0.12;
    b.at(0, 0, 0, a + Math.PI, () => {
      b.window(0, y, r, 0.52, 0.62, WHITE);
      b.box(0, y - 0.22, r + 0.04, 0.86, 0.14, 0.34, WHITE);
    });
  }
  b.at(0, 0, 0, Math.PI - 0.22, () => {
    b.box(0, 0.1, 2.93, 1.45, 2.7, 0.5, WHITE, MADE.stone);
    b.box(0, 0.12, 3.12, 1.02, 2.2, 0.18, [0.025, 0.02, 0.02], MADE.window);
    b.box(0, 0.0, 3.5, 1.5, 0.14, 0.7, RED, MADE.concrete);
  });
  // The yard around it, the path home, and its white rails
  b.lathe([[6.3, -1.2], [6.3, 0.05], [3.3, 0.10]], [0.44, 0.42, 0.38], MADE.concrete, 40);
  const ring = [];
  for (let i = 3; i <= 45; i++) { const a = (i / 48) * 2 * Math.PI - Math.PI / 2 + 0.3; ring.push([6.1 * Math.cos(a), 6.1 * Math.sin(a)]); }
  fence(b, ring, () => 0.05, { step: 1.7, height: 1.05 });
  const path = [[2.2, -6], [6, -12], [18, -36], [31, -74], [48, -127], [50, -140]];
  const beside = (o) => path.map(([x, y], i) => {
    const [a, c] = [path[Math.max(0, i - 1)], path[Math.min(path.length - 1, i + 1)]];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    return [x - ((c[1] - a[1]) / len) * o, y + ((c[0] - a[0]) / len) * o];
  });
  fence(b, beside(1.25), floor);
  fence(b, beside(-1.25), floor);
  const [l, r] = [walk(beside(1.1), 2.5), walk(beside(-1.1), 2.5)];
  for (let i = 0; i + 1 < Math.min(l.length, r.length); i++) {
    const up = ([x, y]) => [x, floor(x, y) + 0.09, y];
    b.quad(up(l[i]), up(r[i]), up(r[i + 1]), up(l[i + 1]), [0.40, 0.38, 0.34], MADE.concrete, 0.5);
  }
  // The little solar light that does the work these days
  b.at(-11, floor(-11, 19), 19, 0.4, () => {
    b.box(0, -0.6, 0, 2.2, 0.75, 2.2, [0.5, 0.49, 0.46], MADE.concrete);
    b.box(0, 0.15, 0, 1.2, 2.1, 1.2, WHITE, MADE.paint);
    b.lathe([[0.16, 2.25], [0.16, 2.75], [0.2, 2.78], [0.2, 3.05], [0, 3.12]], [0.7, 0.72, 0.7], MADE.window, 16);
    b.quad([0.7, 1.4, -0.8], [0.7, 1.4, 0.8], [1.3, 2.3, 0.8], [1.3, 2.3, -0.8], [0.015, 0.02, 0.05], MADE.window);
  });
  // Keepers' cottages, store, telegraph station
  cottage(b, 39, -153, 15, 12.5, 3.9, 0.05, floor, { chimneys: [[-3.5, 0], [3.6, 1]], porch: true });
  cottage(b, 45, -167, 13, 6, 3.3, 0.05, floor, { chimneys: [[2, 0]] });
  cottage(b, 91, -198, 22, 9, 3.4, 0.03, floor, { chimneys: [[-6, 0], [6, 0]] });
  cottage(b, 90, -181, 22, 6.5, 3.2, 0.03, floor);
  cottage(b, 95, -154, 17, 13, 3.9, 0.02, floor, { chimneys: [[-4, 0], [4.5, 1]], porch: true });
  cottage(b, 272, -168, 18, 14, 3.8, 0.0, floor, { chimneys: [[-4, 0]] });
  cottage(b, 295, -186, 6, 9, 2.7, 0.1, floor);
  cottage(b, 256, -288, 9, 19, 3.6, -0.35, floor);
  for (const [x, z, rad] of [[23, -162, 2.6], [116, -190, 2.4], [122, -190, 2.4]]) {
    b.at(x, floor(x, z), z, 0, () => b.lathe([[rad, -0.5], [rad, 2.3], [rad * 0.6, 2.75], [0, 2.9]], [0.5, 0.52, 0.5], MADE.roof, 28));
  }
  return b;
}

/** Ponta do Albernaz: a red lantern behind a long low house */
function buildAlbernaz() {
  const b = new Builder();
  const floor = ground(ALBERNAZ);
  const CREAM = [0.62, 0.56, 0.44];
  const TRIM = [0.40, 0.37, 0.31];
  const WARM = 1;
  // Shaft, cornice, first gallery
  b.lathe([[2.72, -1], [2.72, 0.5], [2.56, 0.6], [2.46, 5.2], [2.40, 10.2]], CREAM, MADE.stone, 56);
  b.lathe([[2.40, 10.2], [2.56, 10.25], [2.56, 10.45], [2.72, 10.6], [2.98, 10.85], [2.98, 11.1], [1.5, 11.1]], TRIM, MADE.stone, 56);
  b.rail(2.88, 11.1, 0.95, 18, [0.55, 0.5, 0.42], 0.045, [1, 0.5]);
  // Red drum, second gallery, lantern
  b.lathe([[1.92, 11.1], [1.92, 12.75], [2.02, 12.8]], RED, MADE.metal, 40);
  b.lathe([[2.02, 12.8], [2.52, 12.86], [2.52, 12.98], [1.6, 12.98]], RED, MADE.metal, 40);
  b.rail(2.45, 12.98, 0.98, 18, RED, 0.045, [1, 0.66, 0.33]);
  lantern(b, { y: 12.98, height: 2.35, radius: 1.75, bars: 12, frame: RED });
  lens(b, 13.15, 1.95, 0.95);
  b.lathe([[1.7, 15.3], [1.98, 15.28], [2.0, 15.46], [1.86, 15.52], [1.76, 15.86], [1.46, 16.5], [0.98, 17.0], [0.5, 17.25], [0.3, 17.3], [0.3, 17.55]], RED, MADE.metal, 40);
  b.lathe([[0.18, 17.5], [0.36, 17.62], [0.42, 17.85], [0.36, 18.08], [0.12, 18.22], [0, 18.22]], RED, MADE.metal, 24);
  b.bar([0, 18.2, 0], [0, 19.9, 0], 0.05, IRON, MADE.metal);
  b.box(0, 11.12, 2.0, 0.8, 1.6, 0.12, RED, MADE.metal);
  for (const [a, y] of [[0.25, 7.2], [2.4, 6.4], [-1.9, 8.2]]) {
    b.at(0, 0, 0, a, () => b.window(0, y, 2.36, 0.62, 1.1, TRIM, y > 7 ? WARM : 0));
  }
  // The house. Its long south front faces the road.
  const turn = Math.atan2(10.4, 43.2);
  b.at(1.2, 0, 11.6, turn, () => {
    const [w, d, h] = [44.2, 10.6, 4.5];
    b.box(0, -1, 0, w, h + 1, d, CREAM, MADE.stone);
    b.box(0, -1, 0, w + 0.3, 1.55, d + 0.3, TRIM, MADE.stone);
    b.box(0, h, 0, w + 0.7, 0.28, d + 0.7, TRIM, MADE.stone);
    for (const [x, z, bw, bd] of [[0, d / 2, w + 0.2, 0.35], [0, -d / 2, w + 0.2, 0.35], [w / 2, 0, 0.35, d], [-w / 2, 0, 0.35, d]]) {
      b.box(x, h + 0.28, z, bw, 0.55, bd, CREAM, MADE.stone);
    }
    b.box(0, h + 0.1, 0, w - 0.4, 0.3, d - 0.4, [0.33, 0.31, 0.28], MADE.concrete);
    for (const x of [-14.4, 14.4]) {
      b.box(x, h, 0, 1.8, 3.0, 1.5, CREAM, MADE.stone);
      b.box(x, h + 3.0, 0, 2.4, 0.3, 2.1, TRIM, MADE.stone);
      b.box(x, h + 3.3, 0, 1.3, 0.35, 1.0, TRIM, MADE.stone);
    }
    // Door in the middle, windows either side, some with someone home
    b.box(0, -0.2, d / 2 + 0.03, 1.5, 2.9, 0.22, [0.7, 0.68, 0.62], MADE.paint);
    b.box(0, -0.1, d / 2 + 0.12, 1.05, 2.4, 0.12, [0.03, 0.07, 0.05], MADE.timber);
    for (let i = 1; i <= 5; i++) {
      for (const s of [-1, 1]) {
        const x = s * (0.6 + i * 3.7);
        const on = (s === 1 && (i === 1 || i === 2 || i === 4)) || (s === -1 && i === 3);
        b.window(x, 0.95, d / 2, 1.15, 1.8, [0.72, 0.71, 0.66], on ? WARM : 0);
        b.at(0, 0, 0, Math.PI, () => { if (Math.abs(x) > 5) b.window(x, 0.95, d / 2, 1.15, 1.8, [0.72, 0.71, 0.66], i === 3 ? WARM : 0); });
      }
    }
    for (const s of [-1, 1]) {
      b.at(0, 0, 0, (s * Math.PI) / 2, () => {
        for (const x of [-2.6, 2.6]) b.window(x, 0.95, w / 2, 1.15, 1.8, [0.72, 0.71, 0.66]);
      });
    }
    // Lean-tos at each end
    for (const s of [-1, 1]) {
      b.box(s * (w / 2 + 2.6), -1, 0.4, 5.2, 4.1, 7.4, WHITE, MADE.stone);
      b.box(s * (w / 2 + 2.6), 3.1, 0.4, 5.7, 0.22, 7.9, TRIM, MADE.concrete);
    }
  });
  // Walled yard, outbuildings
  const yard = [[9, 22], [-22, 29], [-28, 4], [-42, -21], [8, -29], [22, -19], [37, -26], [47, 11], [15, 21]];
  wall(b, yard, floor, 1.25, 0.42, WHITE, MADE.paint);
  b.at(41.5, floor(41, 10), 10, 0.2, () => {
    b.box(0, -0.6, 0, 10, 3.2, 7, WHITE, MADE.stone);
    b.hip(0, 2.6, 0, 10, 7, 1.7, [0.33, 0.085, 0.045], WHITE, 0.35);
  });
  b.at(14, floor(14, 30), 30, 0.7, () => b.box(0, -0.5, 0, 7.4, 2.6, 3.6, [0.52, 0.50, 0.45], MADE.concrete));
  b.at(-31, floor(-31, -8), -8, 0.24, () => { b.box(0, -0.5, 0, 6, 3, 4, WHITE, MADE.stone); b.box(0, 2.5, 0, 6.5, 0.2, 4.5, TRIM, MADE.concrete); });
  b.bar([-16, floor(-16, 24), 24], [-16, floor(-16, 24) + 8.5, 24], 0.11, WHITE, MADE.metal);
  // The road between its lava walls, and walls around the pastures
  const road = [[12, 26], [40, 43], [88, 74], [140, 101], [201, 137], [270, 194], [323, 246], [379, 311]];
  const beside = (o) => road.map(([x, y], i) => {
    const [a, c] = [road[Math.max(0, i - 1)], road[Math.min(road.length - 1, i + 1)]];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    return [x - ((c[1] - a[1]) / len) * o, y + ((c[0] - a[0]) / len) * o];
  });
  const LAVA = [0.085, 0.080, 0.076];
  for (const o of [4.1, -4.1]) wall(b, beside(o), floor, 1.15, 0.95, LAVA, MADE.drystone);
  for (const line of [
    [[92, 80], [70, 128], [62, 176]], [[148, 110], [118, 190], [104, 262]], [[206, 146], [168, 250], [150, 330]],
    [[84, 66], [96, 20], [92, -34]], [[140, 95], [160, 30], [150, -46]], [[196, 128], [226, 40], [222, -54]], [[272, 188], [300, 70], [306, -50]],
    [[70, 128], [112, 146], [150, 172]], [[96, 20], [160, 30], [226, 40], [300, 70]],
  ]) wall(b, line, floor, 1.05, 0.9, LAVA, MADE.drystone);
  return b;
}

/** Both lighthouses, with their houses, walls and lights */
/**
 * What stands in the way of the lamps. For each, in so many directions round it and so many distances (km), how steeply
 * one looks from the lamp to the highest land up to there: whatever lies lower is in shadow
 */
export const HILLS = { round: 512, far: 96, from: 0.01, to: 30 };
const farAt = (j) => HILLS.from * (HILLS.to / HILLS.from) ** (j / (HILLS.far - 1));

function createHills(shared) {
  const { round, far } = HILLS;
  const data = new Uint16Array(round * far * 2).fill(THREE.DataUtils.toHalfFloat(-1000));
  const texture = new THREE.DataTexture(data, round, far * 2, THREE.RedFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  shared.uLampHills = { value: texture };
  shared.uLampFrame = { value: SITES.map(() => new THREE.Matrix3()) };
  const known = SITES.map(() => ({ heights: new Float32Array(round * far), next: 0, full: false, drawn: '' }));
  const dir = new THREE.Vector3(), east = new THREE.Vector3(), south = new THREE.Vector3();
  return {
    /** i: which lamp, high: how high it is as drawn, tall: how much taller than life the land is */
    update(i, { site, dir: middle, frame }, high, tall, { terrain, view, still, offline, time }) {
      const hills = known[i], { heights } = hills;
      east.setFromMatrixColumn(frame, 0);
      south.setFromMatrixColumn(frame, 2);
      // The land gets finer as we come closer, so go on asking, a few directions at a time
      const many = !hills.full || still ? round : offline ? 64 : 3;
      // Seen from high up the land is so coarse that the tower stands inside it, and all its light with it. Then all of it is too high
      const buried = Math.max(0, terrain.getHeight(middle, 0) - site.ground / 1000);
      for (let n = 0; n < many; n++) {
        const a = (2 * Math.PI * (hills.next + 0.5)) / round;
        for (let j = 0; j < far; j++) {
          const s = farAt(j) / R;
          dir.copy(middle).multiplyScalar(Math.cos(s)).addScaledVector(east, Math.sin(s) * Math.sin(a)).addScaledVector(south, -Math.sin(s) * Math.cos(a));
          heights[hills.next * far + j] = terrain.getHeight(dir, 0) - buried;
        }
        hills.next = (hills.next + 1) % round;
      }
      hills.full = true;
      // Working it out takes a millisecond: not for nothing
      const now = `${view.k} ${tall.toFixed(3)} ${many === round ? time : hills.next % 48 < 3}`;
      if (now === hills.drawn) return;
      hills.drawn = now;
      for (let k = 0; k < round; k++) {
        let most = -1000;
        for (let j = 0; j < far; j++) {
          const s = farAt(j);
          most = Math.max(most, (lift(heights[k * far + j], tall) + view.k * s * s * 0.5 - high) / s);
          data[(i * far + j) * round + k] = THREE.DataUtils.toHalfFloat(most);
        }
      }
      texture.needsUpdate = true;
    },
  };
}

export function createLighthouses(shared) {
  const hills = createHills(shared);
  const group = new THREE.Group();
  // For lighting: where the lamps are, how bright, and where their beams point
  shared.uLamp = { value: SITES.map(() => new THREE.Vector4(0, 0, 0, 0)) };
  shared.uLampGlint = { value: [0, 0] };
  shared.uLampStar = { value: [0, 0] };
  shared.uBeam = { value: Array.from({ length: 7 }, () => new THREE.Vector4(0, 0, 0, 0)) };
  const sites = SITES.map((site) => {
    const dir = latLonToDirection(site.lat, site.lon);
    const frame = frameAt(dir);
    const uniforms = {
      uK: shared.uK, uSite: { value: new THREE.Matrix3().setFromMatrix4(frame) }, uFlash: { value: 0 },
      uNight: { value: 0 }, uTall: { value: 20 }, uFlood: { value: new THREE.Vector4(0, 0, 0, 0) }, uTime: shared.uTime, uFrameIndex: shared.uFrameIndex, uPixel: shared.uPixel, uEye: { value: new THREE.Vector3() },
    };
    const geometry = (site === OTWAY ? buildOtway() : buildAlbernaz()).geometry();
    const look = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: propVertex, fragmentShader: propFragment, uniforms, side: THREE.DoubleSide,
    });
    const shadow = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: propShadowVertex, fragmentShader: 'void main() {}', uniforms,
      colorWrite: false, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, look);
    mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
    mesh.frustumCulled = false;
    mesh.userData = { look, shadow };
    group.add(mesh);
    return { site, dir, frame, mesh, uniforms, lamp: new THREE.Vector3(), beams: [] };
  });

  const m = new THREE.Matrix4();
  const beam = new THREE.Vector3();
  return {
    group,
    sites,
    prepare(frame) {
      const { view, altitude, star } = frame;
      const time = frame.time - view.late;
      for (const s of sites) {
        const base = lift(s.site.ground / 1000, exaggeration(altitude));
        const away = Math.hypot(s.dir.angleTo(view.dir) * R, altitude);
        s.mesh.visible = away < 12;
        s.mesh.matrixWorld.copy(frame.matrix)
          .multiply(m.makeTranslation(s.dir.clone().multiplyScalar(R + base)))
          .multiply(s.frame).multiply(m.makeScale(0.001, 0.001, 0.001));
        // Where the lamp is, in the bent world
        s.lamp.set(0, s.site.light.height, 0).applyMatrix4(s.mesh.matrixWorld);
        bend(s.lamp, view.k, s.lamp);
        const mu = s.dir.dot(view.sun);
        const night = 1 - THREE.MathUtils.smoothstep(mu, -0.12, 0.02);
        s.uniforms.uNight.value = night;
        const { turn, beams } = s.site.light;
        const toUs = new THREE.Vector3(0, altitude, 0).sub(s.lamp);
        const range = toUs.length();
        const far = range > 400;
        // The lamp still burns by day, but the beams only show in the dark
        const lit = 1 - (far ? THREE.MathUtils.smoothstep(mu, 0.55, 0.8) : THREE.MathUtils.smoothstep(mu, 0.35, 0.55));
        toUs.normalize();
        // Up at the lantern: which way is up there, and which way are we?
        const up = new THREE.Vector3(0, s.site.light.height + 100, 0).applyMatrix4(s.mesh.matrixWorld);
        bend(up, view.k, up).sub(s.lamp).normalize();
        const north = new THREE.Vector3(0, s.site.light.height, -100).applyMatrix4(s.mesh.matrixWorld);
        bend(north, view.k, north).sub(s.lamp).normalize();
        const east = new THREE.Vector3().crossVectors(north, up);
        const which = SITES.indexOf(s.site);
        shared.uLampFrame.value[which].set(east.x, up.x, -north.x, east.y, up.y, -north.y, east.z, up.z, -north.z);
        if (night > 0 && range < 400) hills.update(which, s, base + s.site.light.height / 1000, exaggeration(altitude), frame);
        let glint = 0;
        beams.forEach((start, i) => {
          const a = 2 * Math.PI * ((time - start) / turn) + view.lamps[SITES.indexOf(s.site)];
          beam.copy(north).multiplyScalar(Math.cos(a)).addScaledVector(east, Math.sin(a));
          const slot = shared.uBeam.value[(s.site === OTWAY ? 0 : 3) + i];
          slot.set(beam.x, beam.y, beam.z, night * (1 - THREE.MathUtils.smoothstep(range, 150, 400)));
          // Seen from beside it, the sweep passes as a flash. From the far side
          // of the world it's only a wink, whichever way the beam points.
          const flat = toUs.clone().addScaledVector(up, -toUs.dot(up));
          const off = flat.length() < 0.05 ? 1 : Math.acos(THREE.MathUtils.clamp(flat.normalize().dot(beam), -1, 1));
          const since = (time - start - 0.15) / turn;
          const wink = (since - Math.round(since)) * turn;
          glint += far ? Math.exp(wink < 0 ? -((wink / 0.07) ** 2) : -wink / 0.36) : Math.exp(-((off / 0.055) ** 2));
        });
        s.uniforms.uFlash.value = Math.min(1, glint);
        shared.uLamp.value[SITES.indexOf(s.site)].set(s.lamp.x, s.lamp.y, s.lamp.z, lit);
        // By day it takes more to be noticed from half a world away
        const notice = far ? 1 + 8 * THREE.MathUtils.smoothstep(mu, 0, 0.35) : 1;
        shared.uLampGlint.value[SITES.indexOf(s.site)] = glint * lit * notice;
        shared.uLampStar.value[SITES.indexOf(s.site)] = lit * notice * star;
      }
    },
  };
}
