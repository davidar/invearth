import { MADE } from './builder.js';

/**
 * Buildings and monuments outside Europe that everybody knows. See famous.js for what an entry says.
 * Places and sizes were taken from drawings where there are any, and from the photographs we fly over
 */
const DEG = Math.PI / 180;
const add = (p, q, k = 1) => p.map((v, i) => v + q[i] * k);
const mix = (p, q, t) => p.map((v, i) => v + (q[i] - v) * t);
const dot = (p, q) => p.reduce((sum, v, i) => sum + v * q[i], 0);
const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const unit = (p) => p.map((v) => v / Math.hypot(...p));
/** n + 1 things from 0 to 1 */
const steps = (n, make) => Array.from({ length: n + 1 }, (_, i) => make(i / n, i));

/** Between p and q on a smooth line that comes from o and goes on to r */
const spline = (o, p, q, r, t) => p + 0.5 * t * (q - o + t * (2 * o - 5 * p + 4 * q - r + t * (3 * (p - q) + r - o)));
/** From 0 at a to 1 at b, gently */
const soft = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hill = (x, wide) => Math.exp(-((x / wide) ** 2));
const power = (x, k) => Math.sign(x) * Math.abs(x) ** k;
/** Cloth: broad ridges with sharp creases between them */
const pleat = (x) => Math.sqrt(Math.abs(Math.sin(Math.PI * x))) - 0.76;
/** What a list that goes once round says at an angle */
function round(list, a) {
  const n = list.length, t = ((a / 360) * n + n) % n, i = Math.floor(t), at = (k) => list[(i + k + n) % n];
  return spline(at(-1), at(0), at(1), at(2), t - i);
}
/** What a table says at x: rows of x and what belongs to it, with straight lines from each to the next */
function table(rows, x) {
  const i = Math.max(0, Math.min(rows.length - 2, rows.findLastIndex((r) => r[0] <= x))), [p, q] = [rows[i], rows[i + 1]];
  return mix(p, q, Math.max(0, Math.min(1, (x - p[0]) / (q[0] - p[0]))));
}
/** A smooth line through points, n steps from one to the next */
function through(points, n) {
  const at = (i) => points[Math.max(0, Math.min(points.length - 1, i))];
  return points.slice(1).flatMap((_, i) => steps(n, (t) => at(i).map((p, k) => spline(at(i - 1)[k], p, at(i + 1)[k], at(i + 2)[k], t))).slice(i ? 1 : 0));
}

/** A smooth skin that turns its face away from some point inside, whichever way its rows run */
function hull(b, rows, inside, color, made, options = {}) {
  const [j, i] = [rows.length >> 1, rows[0].length >> 1];
  const [p, right, up] = [rows[j][i], add(rows[j][i], rows[j][i - 1], -1), add(rows[j][i], rows[j - 1][i], -1)];
  const flip = dot(cross(right, up), add(p, inside, -1)) < 0;
  const n = rows[0].length - 1, { uv } = options;
  b.skin(flip ? rows.map((row) => [...row].reverse()) : rows, color, made, { ...options, ...(uv && flip ? { uv: (i, j) => uv(n - i, j) } : {}) });
}
/** The same for a flat piece with four corners */
function sheet(b, [p, q, r, s], inside, color, made, vary, uv = []) {
  const middle = mix(mix(p, r, 0.5), mix(q, s, 0.5), 0.5), n = cross(add(q, p, -1), add(s, p, -1));
  if (dot(n, add(middle, inside, -1)) < 0) b.quad(s, r, q, p, color, made, vary, [...uv].reverse());
  else b.quad(p, q, r, s, color, made, vary, uv);
}

/** Storeys of the same shape, one on the other: ring(size) is its outline, [size, y] each edge. The uppermost is closed */
function stack(b, ring, edges, color, made, { lid = true, vary = 0.4 } = {}) {
  for (let k = 0; k + 1 < edges.length; k++) {
    const [low, high] = [ring(edges[k][0]), ring(edges[k + 1][0])], [y0, y1] = [edges[k][1], edges[k + 1][1]];
    let along = 0;
    low.forEach((p, i) => {
      const j = (i + 1) % low.length, [q, r, s] = [low[j], high[j], high[i]], next = along + Math.hypot(q[0] - p[0], q[1] - p[1]);
      b.quad([p[0], y0, p[1]], [q[0], y0, q[1]], [r[0], y1, r[1]], [s[0], y1, s[1]], color, made, vary, [[along, y0], [next, y0], [next, y1], [along, y1]]);
      along = next;
    });
  }
  const [size, y] = edges.at(-1);
  if (lid) b.prism(ring(size), y, y, color, MADE.timber, { vary });
}
/** A square with its corners cut off, anticlockwise from above; with a recess in the middle of each side, so wide and deep */
const square = (cut, wide = 0, deep = 0) => (s) => [0, 1, 2, 3].flatMap((k) => {
  const line = [[-s + cut, s], ...(wide ? [[-wide, s], [-wide, s - deep], [wide, s - deep], [wide, s]] : []), [s - cut, s]];
  return line.map(([x, z]) => [[x, z], [z, -x], [-x, -z], [-z, x]][k]);
});
/** A round shield on a wall that faces +z */
const boss = (b, [x, y, z], r, deep, color) => b.skin([[r, 0], [r * 0.85, deep], [0, deep * 1.3]].map(([q, d]) => steps(10, (u) => [x + q * Math.cos(u * 2 * Math.PI), y + q * Math.sin(u * 2 * Math.PI), z + d])), color, MADE.timber);
/** A gable, so wide, high and deep, with its foot at y. It faces +z and -z */
function gable(b, x, y, z, w, h, d, color, made = MADE.timber) {
  const [p, q, r] = [[x - w / 2, y], [x + w / 2, y], [x, y + h]], at = ([u, v], k) => [u, v, z + (k * d) / 2];
  for (const k of [1, -1]) sheet(b, [at(p, k), at(q, k), at(r, k), at(r, k)], [x, y + h / 3, z], color, made, 0.4);
  for (const [u, v] of [[p, r], [q, r]]) sheet(b, [at(u, 1), at(u, -1), at(v, -1), at(v, 1)], [x, y + h / 3, z], color, made, 0.4);
}
/**
 * A head that looks at -z. Rows: how high, where its front and back are, and half its width. Then how large it is, how high
 * its brow and its mouth. hair(w, h, x): how much of a place is hair, w degrees from the middle of the face; locks(w, h): how
 * far that stands out
 */
function head(b, x0, rows, size, brow, mouth, hair, locks, color) {
  const top = brow - 0.05 * size, tip = mouth + 0.43 * size;
  hull(b, through(rows, 3).map(([h, front, back, half]) => steps(44, (u) => {
    const s = 2 * u - 1, w = 180 * (s - 0.15 * Math.sin(2 * Math.PI * s)), x = half * power(Math.sin(w * DEG), 0.85), q = x / size, up = (y) => (h - y) / size;
    const nose = 0.3 * soft(top, tip + 0.15 * size, h) * soft(tip - 0.15 * size, tip, h) * hill(q, 0.2), eyes = -0.24 * hill(Math.abs(q) - 0.6, 0.34) * hill(up(brow) + 0.33, 0.17);
    const face = nose + eyes + 0.1 * hill(up(brow), 0.13) * hill(q, 1.1) + (0.14 * hill(up(mouth) - 0.12, 0.08) + 0.12 * hill(up(mouth) + 0.12, 0.08)) * hill(q, 0.36);
    const k = hair(Math.abs(w), h, q), out = size * face * (1 - k) + locks(Math.abs(w), h) * k;
    return [x0 + x * (1 + out / half), h, (front + back) / 2 - ((back - front) / 2 + out) * power(Math.cos(w * DEG), 0.85)];
  })), [x0, brow, (rows[4][1] + rows[4][2]) / 2], color, MADE.timber);
}
/** A terrace with a wall round it, so thick, and so high above its floor */
function walled(b, ring, edges, thick, color, high = 1.1) {
  const [size, top] = edges.at(-1), out = ring(size), inner = inset(out, thick), floor = top - high;
  stack(b, ring, edges, color, MADE.stone, { lid: false });
  out.forEach((p, i) => {
    const j = (i + 1) % out.length, [q, r, s] = [out[j], inner[j], inner[i]];
    b.quad([p[0], top, p[1]], [q[0], top, q[1]], [r[0], top, r[1]], [s[0], top, s[1]], color, MADE.timber);
    b.quad([r[0], floor, r[1]], [s[0], floor, s[1]], [s[0], top, s[1]], [r[0], top, r[1]], color, MADE.timber);
  });
  b.prism(inner, floor, floor, color, MADE.timber);
}
/** An outline drawn in by so much */
function inset(ring, d) {
  const area = ring.reduce((sum, [x, z], i) => { const [u, v] = ring[(i + 1) % ring.length]; return sum + x * v - u * z; }, 0), sign = area > 0 ? 1 : -1;
  return ring.map((q, i) => {
    const [p, r] = [ring[(i + ring.length - 1) % ring.length], ring[(i + 1) % ring.length]], u = unit(add(q, p, -1)), v = unit(add(r, q, -1));
    const n = [-(u[1] + v[1]), u[0] + v[0]], k = (sign * d) / Math.max(0.2, (1 + dot(u, v)));
    return add(q, n, k);
  });
}

// ---- Sydney ----

const TILES = [0.72, 0.675, 0.59];
const RIBS = [0.50, 0.44, 0.35];       // concrete
const GRANITE = [0.29, 0.18, 0.13];
const PAVING = [0.38, 0.27, 0.205];
const BRONZE = [0.11, 0.075, 0.05];
const LOUVRES = [0.055, 0.115, 0.10];
const SPHERE = 75.2;                   // m: all its shells are cut from one sphere
const RIB = 3.65 * DEG;
const PODIUM = 12.4;                   // m above the sea
const QUAY = 3.4;

/** Of the two spheres through three points, the middle of the one that's further to the left */
function middleOf(p, q, r) {
  const a = add(p, r, -1), c = add(q, r, -1), n = cross(a, c), nn = dot(n, n);
  const m = cross(add(c.map((v) => v * dot(a, a)), a, -dot(c, c)), n).map((v) => v / (2 * nn));
  const h = Math.sqrt((SPHERE ** 2 - dot(m, m)) / nn);
  return [1, -1].map((s) => add(add(r, m), n, s * h)).sort((u, v) => u[0] - v[0])[0];
}

/**
 * Half a shell: ribs that rise from its foot along great circles, and end where they meet
 * those of the other half, over the middle of the hall (x = 0). at(t, s, deep): a point on
 * it, from the rib at its mouth (t = 0) to the last (1), from the foot (s = 0) to the ridge (1),
 * and so many metres below the tiles
 */
function fan(foot, tip, back) {
  const centre = middleOf(foot, tip, back), pole = unit(add(foot, centre, -1));
  const aside = (p) => { const d = add(p, centre, -1); return unit(add(d, pole, -dot(d, pole))); };
  const first = aside(tip), next = cross(pole, first), last = aside(back);
  const wide = Math.atan2(dot(last, next), dot(last, first));
  const way = (t) => add(first.map((v) => v * Math.cos(t * wide)), next, Math.sin(t * wide));
  const long = (d, r) => Math.atan2(d[0], pole[0]) + Math.acos(-centre[0] / (r * Math.hypot(d[0], pole[0])));
  return {
    foot, centre, ribs: Math.max(2, Math.round(Math.abs(wide) / RIB)), length: (t) => SPHERE * long(way(t), SPHERE),
    at(t, s, deep = 0) {
      const r = SPHERE - deep, d = way(t), a = long(d, r) * s;
      return add(centre, add(pole.map((v) => v * Math.cos(a)), d, Math.sin(a)), r);
    },
    /** How high it is above a place */
    over: (x, z, deep) => centre[1] + Math.sqrt((SPHERE - deep) ** 2 - (Math.abs(x) - centre[0]) ** 2 - (z - centre[2]) ** 2),
  };
}
const across = (side) => ([x, y, z]) => [x * side, y, z];

/** An arc of the same sphere from one point up to another */
function bow(p, q) {
  const chord = add(q, p, -1), out = unit(cross(cross(chord, [0, 1, 0]), chord)), rise = dot(chord, chord) / (8 * SPHERE);
  return (t) => add(mix(p, q, t), out, 4 * t * (1 - t) * rise);
}

/** The tiles on such a fan, from its foot to the ridge */
function tiled(b, half, side, { from = 0.05, rows = 11 } = {}) {
  const { ribs } = half, flip = across(side);
  hull(b, steps(rows, (v) => steps(ribs, (t) => flip(half.at(t, from + (1 - from) * v)))), flip(half.centre), TILES, MADE.tiles,
    { uv: (i, j) => [i, half.length(i / ribs) * (from + ((1 - from) * j) / rows)] });
}

function mainShell(b, half, side) {
  const flip = across(side), low = 0.03, out = add(half.at(0, 0.5), half.at(0.2, 0.5), -1);
  tiled(b, half, side, { from: low });
  // Its rim, a lip behind that, and the ribs one sees from below: from which rib to which, and how deep
  for (const [k0, d0, k1, d1] of [[0, 0, 0, 1], [0, 1, 0.8, 1.1], [0.8, 1.1, 0.9, 0.5], [0.9, 0.5, half.ribs, 0.5]]) {
    const at = (k, d, v) => half.at(k / half.ribs, v, d * (0.7 + 1.7 * v)), p = at(k1, d1, 0.5);
    const rows = steps(10, (v) => steps(k1 > 1 ? 6 : 1, (t) => flip(at(k0 + (k1 - k0) * t, d0 + (d1 - d0) * t, low + (1 - low) * v))));
    hull(b, rows, flip(k1 ? add(p, add(p, half.centre, -1), 0.1) : add(p, out, -1)), RIBS, MADE.slabs, { vary: 0.4, uv: (i, j) => (k1 > 1 ? [(i * k1) / 6, 0] : [j / 1.7, 0]) });
  }
  b.at(...flip(half.foot), 0, () => b.lathe([[0.8, -3], [0.8, 0.1], [0.4, 1.1]], RIBS.map((v) => v * 0.7), MADE.concrete, 8));
}

/** A vault between two lines that rise side by side to one point. Below it's glass, down to so high */
function vault(b, left, right, side, floor) {
  const flip = across(side), inside = [0, 0, (left(0)[2] + right(0)[2]) / 2];
  const rows = steps(8, (v) => {
    const [p, q] = [left(v), right(v)], chord = add(q, p, -1), wide = Math.hypot(...chord);
    if (wide < 0.01) return steps(8, () => p);
    let out = unit(cross(chord, add(left(1), mix(p, q, 0.5), -1)));
    if (dot(out, add(p, inside, -1)) < 0) out = out.map((c) => -c);
    return steps(8, (t) => add(mix(p, q, t), add(out.map((c) => c * 0.05 * Math.min(1, 0.3 + 2 * v)), [0, 0.02, 0]), wide * 4 * t * (1 - t)));
  });
  const high = Math.hypot(...add(left(1), left(0), -1)), foot = rows[0], within = (p, y) => [p[0] - 0.8, y, p[2]];
  hull(b, rows.map((row) => row.map(flip)), flip(inside), TILES, MADE.tiles, { uv: (i, j) => [((j / 8) * high) / 2.28, 1] });
  const edge = foot.map((p) => add(p, [0, -0.5, 0]));
  for (const pair of [[edge, foot], [foot.map((p) => within(p, p[1] - 0.6)), edge]]) hull(b, pair.map((row) => row.map(flip)), flip(inside), RIBS, MADE.concrete);
  hull(b, [foot.map((p) => within(p, floor)), foot.map((p) => within(p, p[1] - 0.3))].map((row) => row.map(flip)), flip(inside), BRONZE, MADE.panes, { vary: 0.25, uv: (i) => [i * 2, 0] });
}

/**
 * The glass in a mouth. From the shell it hangs down to its waist, leans out from there to
 * its knee, and ends in a wide brim. Each of these lines: how high it is, how far along the
 * hall, in the middle and at its end, and how far out that is. What's behind it: a place
 */
function glass(b, half, behind, lines, set) {
  const n = 12, bars = 1.6;
  const rows = lines.map(([h, a, w, h1 = h, a1 = a]) => steps(2 * n, (t) => { const u = 2 * t - 1, k = Math.abs(u) ** 2.6; return [w * u, h + (h1 - h) * k, a + (a1 - a) * k]; }));
  const top = rows.at(-1).map(([x, y, z]) => [x, Math.max(half.over(x, z, 1.1), y), z]);
  const uv = (i, j = 0) => [i * bars, j * 6];
  hull(b, [...rows, top], behind, BRONZE, MADE.panes, { vary: 0.16, uv });
  if (set === undefined) return;
  const line = rows[1]; // under the brim it's set back
  hull(b, [line.map(([x, , z]) => [x, set, z]), line], behind, BRONZE, MADE.panes, { vary: 0.25, uv });
  hull(b, [rows[0].map((p) => add(p, [0, -0.3, 0])), rows[0]], behind, [0.30, 0.24, 0.18], MADE.metal);
}

/** A wall along a line of points [x, z] or [x, z, its top], in slabs. `high`: where its foot and top are */
function wall(b, line, [low, high], inside, color = GRANITE, made = MADE.slabs, wide = 1.22, vary = 0.25) {
  let along = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const [[x, z, h = high], [x1, z1, h1 = high]] = [line[i], line[i + 1]], next = along + Math.hypot(x1 - x, z1 - z) / wide;
    sheet(b, [[x, low, z], [x1, low, z1], [x1, h1, z1], [x, h, z]], inside, color, made, vary, [[along, 0], [next, 0], [next, 0], [along, 0]]);
    along = next;
  }
}

/** Steps from z0 down to z1, facing +z, between x0 and x1 */
function flight(b, x0, x1, runs, high, low) {
  const all = runs.reduce((sum, [z0, z1]) => sum + z1 - z0, 0), n = Math.round((high - low) / 0.155), rise = (high - low) / n, tread = all / n;
  let y = high;
  for (const [z0, z1] of runs) {
    const count = Math.round((z1 - z0) / tread);
    for (let i = 0; i < count; i++, y -= rise) {
      const [z, next] = [z0 + ((z1 - z0) * i) / count, z0 + ((z1 - z0) * (i + 1)) / count];
      b.quad([x0, y - rise, z], [x1, y - rise, z], [x1, y, z], [x0, y, z], GRANITE.map((v) => v * 0.8), MADE.timber, 0.4);
      b.quad([x0, y - rise, next], [x1, y - rise, next], [x1, y - rise, z], [x0, y - rise, z], PAVING, MADE.timber, 0.4);
    }
    const on = runs[runs.findIndex((r) => r[1] === z1) + 1]?.[0];
    if (on) b.quad([x0, y, on], [x1, y, on], [x1, y, z1], [x0, y, z1], PAVING, MADE.timber, 0.4);
  }
}

/**
 * The two halls and the restaurant: where the tip of the first shell is, how they're turned,
 * and their shells: foot (metres back from that tip, out from the middle, up from the podium),
 * tip and last point (back, up). Flank: how the podium rises beside them (back, out, up).
 * Tiers: the terraces at their north end: how far the front is in the middle, its corner and
 * where it ends (out, back), from where to where it's granite (m above the sea)
 */
const HALLS = [
  {
    at: [-35.9, -81.4], turn: 11.13, pier: [83.9, 19.1],
    shells: [
      [[17.1, 24.3, 7.6], [0, 31.6], [27.4, 27.6]], [[38.1, 28.4, 2.8], [22.5, 41.2], [47.7, 33.2]],
      [[58.8, 23.7, 0], [41.6, 54.6], [83.9, 21.5]], [[107.1, 14.7, 0], [121.8, 29], [83.9, 21.5]]],
    flank: [[4.1, 22.9, 5.1], [10, 24.2, 5.1], [14, 25, 7.6], [22, 26.5, 7.6], [36, 29.4, 2.8], [38, 29.6, 2.8], [45, 28.3, 2.8], [55, 26.4, 0.05]],
    tiers: [[-4.8, [27.3, -0.3], [29.8, 12.2], 5.4, 10], [-2.2, [25.1, 1.9], [27, 11.6], 11.2, 14], [0.4, [22.9, 4.1], [24.2, 10], 15.3, 17.5]],
    stair: [[25.2, 3.4, 14], [29.5, 25.7, QUAY], [27.8, 32.5]],
    glass: [[[7.9, -2.4, 27.8, 9, 8.6], [10.2, 3.5, 23.2, 9.4, 15.5], [16.1, 8.2, 22.3, 10.4, 17.3]], 4.6],
  },
  {
    at: [34.2, -73.5], turn: -11.24, pier: [67.9, 15.1],
    shells: [
      [[13.2, 19.2, 6.1], [0, 26.7], [20.6, 23.6]], [[28.6, 21.9, 3], [17.1, 35.3], [36.7, 28.9]],
      [[46, 18.6, 0], [31.6, 48.4], [67.9, 16.8]], [[85.9, 10.5, 0], [97.3, 22.4], [67.9, 16.8]]],
    flank: [[2.6, 18.1, 4.4], [8, 19.3, 4.4], [11, 19.9, 6], [16.5, 20.8, 6], [27, 22.8, 2.8], [32, 22.6, 2.8], [43, 20, 0.05]],
    tiers: [[-3.4, [20, 0.9], [20.6, 4], 5.9, 13.95], [-1.3, [18.1, 2.6], [19.3, 8], 15.5, 16.8]],
    stair: [[19, 2.2, 13.95], [23, 24.1, QUAY], [20.2, 24.6]],
    glass: [[[7.4, -1.9, 22.2, 8.3, 7.6], [9.2, 2.6, 18.3, 7.9, 12], [13.8, 6.4, 17.6, 8.8, 13.4]], 4],
  },
  {
    at: [-34.9, 30.6], turn: 0,
    shells: [[[12.4, 11.3, 0], [0, 14.5], [17.8, 11.3]], [[27.9, 13.8, -3.2], [44.8, 14], [17.8, 11.3]]],
    glass: [[[3.4, 2.4, 11.6, 3.4, 11.4], [4.6, 5, 10.8, 3.6, 12], [7, 6.8, 10.3, 4.4, 12.4]], -1],
    south: [[[0.6, 38.6, 14.2, 0.4, 29], [1.6, 35.4, 13.3, 0.6, 28.4], [4.2, 33, 12.8, 1.4, 27.9]], -4],
  },
];

function hall(b, { shells, pier, flank, tiers = [], stair, glass: [lines, set], south }) {
  const fans = shells.map(([[z, x, y], [tz, ty], [bz, by]]) => fan([x, y, z], [0, ty, tz], [0, by, bz])), last = fans.at(-1);
  const rear = (half, up) => (v) => half.at(1, up + (1 - up) * v);
  for (const side of [1, -1]) {
    const flip = across(side);
    for (const half of fans) mainShell(b, half, side);
    if (!pier) { vault(b, rear(fans[0], 0.17), rear(fans[1], 0.21), side, -4); continue; }
    // In the mouths of the second and third a small shell leans on the one before, and louvres of glass close the rest
    for (const i of [0, 1]) {
      const [half, next] = [fans[i], fans[i + 1]], [, y, z] = half.at(1, 1);
      const small = fan(add(next.foot, [-1, 1.5, 0.5]), [0, y, z], [0, y + 4, z + 5]);
      vault(b, rear(half, 0.09), (v) => small.at(0, 0.05 + 0.95 * v), side, next.foot[1] - 1);
      tiled(b, small, side, { from: 0.04, rows: 8 });
      const foot = steps(10, (s) => small.at(1, 0.04 + 0.96 * s)), top = foot.map(([px, py, pz]) => [px, Math.max(next.over(px, pz, 0.8), py), pz]);
      hull(b, [foot, top].map((row) => row.map(flip)), [0, 0, z + 20], LOUVRES, MADE.slabs, { vary: 0.4, uv: (i) => [i * 5, 0] });
    }
    const strip = bow([pier[1], 1.9, pier[0]], fans[2].at(1, 1));
    vault(b, rear(fans[2], 0.10), strip, side, -1);
    vault(b, rear(last, 0.16), strip, side, -1);
    b.box(side * pier[1], -1, pier[0], 1.4, 3, 2.2, RIBS, MADE.concrete);

    // The podium beside it, and the stair outside
    const inside = [0, 0, 30], edge = flank.map(([z, x, y]) => [side * x, z, y]);
    wall(b, edge, [-12, 0], inside);
    for (let i = 0; i + 1 < edge.length; i++) {
      const [[x, z, y], [x1, z1, y1]] = [edge[i], edge[i + 1]];
      sheet(b, [[x, y, z], [x1, y1, z1], [0, y1, z1], [0, y, z]], [0, -99, 0], PAVING, MADE.timber, 0.4);
    }
    const [[x, z, y], [x1, z1, y1], [out, out1]] = stair, n = Math.round((y - y1) / 0.16);
    sheet(b, [[x - 2, y - PODIUM, z], [out, y - PODIUM, z], [out1, y1 - PODIUM, z1], [x1 - 2, y1 - PODIUM, z1]].map(flip), [0, -99, 0], PAVING, MADE.slabs, 0.4, [[0, 0], [0, 1], [n, 1], [n, 0]]);
    const level = Math.max(tiers[0][4], 10), bend = z + ((z1 - z) * (y - level)) / (y - y1), across_ = (k) => out + ((out1 - out) * (k - z)) / (z1 - z);
    const rim = [[out - 0.5, tiers[0][1][1]], [across_(bend), bend], [out1, z1]].map(([px, pz], i) => [side * px, pz, (i === 2 ? y1 + 1 : level) - PODIUM]);
    wall(b, rim, [-12, 0], inside);
    wall(b, rim.map(([px, pz, h]) => [px - side * 0.4, pz, h]), [-12, 0], [side * 99, 0, 0]);
    for (let i = 0; i < 2; i++) sheet(b, [0, 1].flatMap((k) => [0, 1].map((m) => [rim[i + k][0] - side * 0.4 * (k ^ m), rim[i + k][2], rim[i + k][1]])), [0, -99, 0], GRANITE, MADE.timber, 0.4);
  }
  tiers.forEach(([front, [w, a], [w1, a1], low, high], i) => {
    const line = [[-w1, a1], ...steps(16, (t) => [w * (2 * t - 1), front + (a - front) * (2 * t - 1) ** 2]), [w1, a1]], floor = i ? tiers[i - 1][4] - 1 : QUAY - 1, inside = [0, 0, 30];
    const drawn = (d) => line.map(([x, z], k) => (k % 18 ? [x * (1 - d / w), z + d] : [x - Math.sign(x) * d, z]));
    wall(b, line, [low - PODIUM, high - PODIUM], inside);
    wall(b, drawn(0.4), [high - PODIUM - 1, high - PODIUM], [0, 0, -99]);
    b.prism(line, high - PODIUM - 1, high - PODIUM - 1, PAVING, MADE.timber);
    b.prism(line, low - PODIUM, low - PODIUM, RIBS, MADE.timber);
    for (let k = 0; k < 18; k++) sheet(b, [line[k], line[k + 1], drawn(0.4)[k + 1], drawn(0.4)[k]].map(([x, z]) => [x, high - PODIUM, z]), [0, -99, 0], GRANITE, MADE.timber, 0.4);
    wall(b, drawn(1.6).slice(1, 18), [floor - PODIUM, low - PODIUM], inside, BRONZE, MADE.panes, 1.8);
    for (const k of [0, 17]) wall(b, k ? [drawn(1.6)[17], line[17], line[18]] : [line[0], line[1], drawn(1.6)[1]], [floor - PODIUM, low - PODIUM], inside);
  });
  glass(b, fans[0], [0, 5, 25], lines, set);
  if (south) glass(b, last, [0, 0, 22], ...south);
  else {
    const [x, , z] = last.foot;
    glass(b, last, [0, 5, pier[0]], [[-0.5, z + 5, x - 0.8, -0.5, z - 1]]);
  }
}

function operaHouse(b) {
  // The quay. Below the high tide mark it's dark with weed
  const round = [[-58.7, -93.5], [-43.9, -103.7], [-30, -109.7], [-15.5, -113.3], [-0.6, -114.6], [15.2, -112.6], [27.7, -107.8], [38.7, -98.9], [46.6, -86.8], [52.4, -75.4]];
  const quay = [[-77.6, -93], ...through(round, 4), [56.3, -75.3], [57.2, -43.7], [48.4, -24.6], [48.6, 71], [67.3, 113.2], [71, 119], [48, 134], [13, 130], [-6.4, 130.5], [-22.6, 137.5], [-40.4, 159], [-101.6, 148], [-92.4, 121.6], [-89, 97.9], [-89.7, 49.7], [-77.6, 49.7]];
  const ring = [...quay, quay[0]], within = [0, 0, 20];
  b.prism(quay, QUAY, QUAY, PAVING, MADE.timber);
  wall(b, ring, [0.6, QUAY], within);
  wall(b, ring, [-5, 0.6], within, [0.15, 0.115, 0.08]);
  // Lamps along the water
  let next = 6;
  for (let i = quay.length - 2; i < quay.length + 43; i++) {
    const [p, q] = [quay[i % quay.length], quay[(i + 1) % quay.length]], long = Math.hypot(q[0] - p[0], q[1] - p[1]);
    for (; next < long; next += 13) {
      const [x, z] = mix(p, q, next / long).map((v) => v * 0.985);
      b.bar([x, QUAY, z], [x, QUAY + 3.4, z], 0.12, BRONZE, MADE.metal);
      b.at(x, QUAY + 3.6, z, 0, () => b.lathe([[0, -0.28], [0.26, -0.1], [0.26, 0.1], [0, 0.28]], [1, 0.86, 0.66], MADE.bulb, 6));
    }
    next -= long;
  }

  // The podium, and the landing between its two flights of steps
  const [west, east] = [-51.5, 45.2], block = [[west, -50], [east, -50], [east, 36.7], [9.7, 36.7], [9.7, 38], [-4, 38], [-4, 44.9], [west, 44.9]];
  const landing = [[west, 44], [-4, 44], [-4, 37], [east, 36], [east, 52.7], [35, 52.7], [35, 83], [west, 83]];
  for (const [line, y] of [[block, PODIUM], [landing, 9.3]]) b.prism(line, y, y, PAVING, MADE.timber);
  wall(b, [...block, block[0]], [QUAY - 1, PODIUM], [0, 0, 0]);
  wall(b, [[east, 36, PODIUM], [east, 49, 9.3], [east, 52.7, 9.3], [east, 71, QUAY]], [QUAY - 1, 0], [0, 0, 0]);
  wall(b, [[43.5, 52.7, 9.3], [43.5, 71, QUAY]], [QUAY - 1, 0], [99, 0, 60]);
  wall(b, [[35, 52.7, 9.3], [35, 83, 9.3], [35, 100.7, QUAY]], [QUAY - 1, 0], [0, 0, 60]);
  wall(b, [[west, 44, PODIUM], [west, 59, 9.3], [west, 83, 9.3], [west, 100.7, QUAY]], [QUAY - 1, 0], [0, 0, 60]);
  flight(b, 9.7, east, [[36.7, 42.5], [43.4, 49]], PODIUM, 9.3);
  flight(b, west, -4, [[44.9, 51], [52, 54.3], [55.8, 59]], PODIUM, 9.3);
  flight(b, 35, 43.5, [[52.7, 71]], 9.3, QUAY);
  flight(b, west, 35, [[83, 90], [90.9, 97.2], [98.1, 100.7]], 9.3, QUAY);
  // Between the flights one goes in, under a wall
  wall(b, [[-4, 38, 9.3], [-4, 44.9, PODIUM], [-4, 59, 9.3]], [9.2, 0], [-99, 0, 50]);
  wall(b, [[9.7, 36.7, PODIUM], [9.7, 49, 9.3]], [9.2, 0], [99, 0, 50]);
  b.box(2.85, PODIUM - 0.6, 37.7, 13.7, 1.7, 1.2, GRANITE, MADE.timber);
  wall(b, [[-4, 38.1], [9.7, 38.1]], [9.3, 11.9], [0, 0, 0], BRONZE, MADE.panes, 1.4);
  // Windows in the long walls, what's under the steps, and the colonnade to the west
  const within_ = [0, 0, 20];
  for (const [x, z0, z1, y0, y1] of [[west - 0.06, -20, 7.5, 9.4, 10.3], [west - 0.06, 27.5, 43.5, 9.4, 10.3], [west - 0.06, 60, 84, QUAY, 7.8], [west - 0.06, -11, 34.6, QUAY, 8],
    [east + 0.06, -26, 14, 8.4, 9.6], [east + 0.06, 19.4, 34.3, 7.1, 9.5], [east + 0.06, 17, 32, 4.3, 5.9]]) wall(b, [[x, z0], [x, z1]], [y0, y1], within_, BRONZE, MADE.panes, 1.6);
  b.box(west - 2.6, 8.1, 11.8, 5.2, 0.8, 46.4, RIBS, MADE.concrete);
  for (let i = 0; i < 10; i++) b.box(west - 4.6, QUAY - 1, -10.6 + i * 5, 1, 5.8, 0.6, GRANITE, MADE.timber);
}

// ---- The Statue of Liberty ----

const COPPER = [0.30, 0.47, 0.385];      // long since green
const GOLD = [0.72, 0.42, 0.10];
/**
 * She stands on y = 0 here, faces -z, and her right is at +x. How far out her robes are, in decimetres, every ten degrees
 * from her right over the front, at so many metres: as measured, about the pylon inside her
 */
const PYLON = [-0.98, -0.75];
const ROBES = [
  [0, [46, 43, 39, 40, 36, 38, 42, 37, 23, 22, 21, 20, 23, 39, 43, 49, 48, 38, 32, 30, 30, 32, 43, 48, 52, 51, 51, 51, 48, 57, 60, 62, 60, 56, 50, 47]],
  [3, [51, 47, 43, 40, 38, 39, 41, 41, 41, 42, 42, 41, 42, 43, 43, 45, 47, 42, 39, 37, 37, 39, 42, 44, 45, 46, 46, 45, 46, 50, 52, 55, 56, 56, 55, 53]],
  [6.8, [48, 42, 38, 34, 33, 36, 39, 41, 42, 43, 44, 42, 44, 45, 43, 42, 46, 43, 41, 39, 40, 42, 42, 42, 40, 41, 42, 37, 37, 41, 44, 46, 50, 54, 55, 53]],
  [10.5, [45, 47, 47, 47, 48, 48, 47, 46, 44, 46, 47, 52, 49, 57, 54, 47, 47, 51, 50, 45, 39, 44, 44, 46, 42, 40, 37, 35, 38, 35, 29, 29, 31, 33, 36, 41]],
  [14.3, [43, 49, 51, 50, 49, 50, 48, 48, 52, 52, 49, 52, 52, 54, 52, 45, 45, 48, 44, 39, 36, 35, 35, 38, 39, 37, 41, 42, 37, 36, 39, 34, 24, 28, 34, 38]],
  [17.5, [42, 46, 49, 53, 57, 55, 51, 51, 52, 52, 51, 50, 49, 51, 47, 42, 44, 44, 39, 40, 43, 43, 42, 42, 39, 41, 40, 40, 36, 34, 31, 27, 30, 36, 42, 38]],
  [20.8, [43, 47, 48, 52, 50, 47, 47, 48, 46, 46, 45, 44, 46, 46, 46, 45, 44, 45, 46, 46, 47, 47, 47, 47, 46, 45, 42, 36, 34, 35, 33, 31, 38, 46, 43, 42]],
  [24, [49, 47, 45, 45, 45, 44, 45, 43, 43, 39, 36, 35, 35, 36, 34, 33, 34, 37, 40, 42, 44, 46, 47, 48, 46, 41, 38, 36, 34, 34, 35, 36, 40, 38, 41, 46]],
  [27.3, [60, 57, 54, 51, 43, 37, 28, 23, 22, 22, 20, 19, 18, 17, 16, 16, 19, 21, 24, 28, 29, 32, 32, 33, 33, 31, 31, 32, 30, 26, 25, 27, 30, 37, 43, 52]],
  [28.2, [18, 18, 18, 17, 16, 15, 15, 14, 14, 13, 13, 12, 11, 10, 9, 9, 8, 8, 8, 8, 8, 9, 9, 10, 11, 12, 13, 13, 14, 14, 15, 15, 16, 17, 18, 18]],
];
/** Where the cloak ends, below and above, m: every fifteen degrees */
const HEM = [2.2, 2.4, 2.9, 3.5, 4.2, 4.9, 5.6, 6.4, 9.2, 9.9, 9, 6, 4.2, 8.4, 6.2, 3, 6, 6.4, 5.2, 3.6, 2.6, 2.5, 3, 2.4];
const TOP = [20.4, 20.6, 21.4, 22.6, 24, 25.4, 26.7, 27.6, 28.1, 28.3, 28.3, 28.3, 28.3, 28.3, 28.3, 28.3, 28.2, 27.8, 27, 25.6, 24, 22.6, 21.4, 20.7];
function robes(a, h) {
  const n = ROBES.length, i = Math.max(0, Math.min(n - 2, ROBES.findIndex((r) => r[0] > h) - 1 + (h >= ROBES[n - 1][0] ? n : 0)));
  const at = (k) => round(ROBES[Math.max(0, Math.min(n - 1, i + k))][1], a) / 10;
  return spline(at(-1), at(0), at(1), at(2), Math.min(1, (h - ROBES[i][0]) / (ROBES[i + 1][0] - ROBES[i][0])));
}
/** The folds of her cloak: slung from her left shoulder round her right hip, and hanging straight down on her left */
function slung(a, h) {
  const d = ((a - 25 + 540) % 360) - 180, rise = (Math.hypot(d, 12) - 12) * (d > 0 ? 0.14 : 0.075);
  const p = (h - 0.25 * rise) / (1 + 0.045 * rise), side = soft(100, 78, d) * soft(-135, -105, d);
  const swag = 0.42 * pleat((p + 0.5 * Math.sin(p * 1.7 + 1) + 0.25 * Math.sin(d / 14)) / 1.9) + 0.13 * pleat(p / 0.8 + d / 50);
  const fall = 0.34 * pleat(a / 13 + 0.5 * Math.sin(h * 0.3 + a / 25)) + 0.1 * pleat(a / 6 + h * 0.05);
  return swag * side + fall * (1 - side);
}

const TAN = [0.42, 0.33, 0.235];         // granite
const FORT = [0.36, 0.32, 0.25];
/** The fort's corners, metres east and north of the middle of the island's map */
const STAR = [[6.2, 52.9], [14.6, 38.8], [28.4, 41.3], [25.7, 25.7], [41.8, 23], [34.3, 9.4], [45.4, -6.9], [29.9, -12.8], [25.2, -38.2], [-0.6, -32.5], [-12.6, -44], [-23.2, -27.7], [-38.4, -29.6], [-34.8, -14.2], [-50.8, -10.3], [-42.5, 2.4], [-51.3, 16.2], [-36.8, 24.6], [-39.1, 39], [-27.7, 36.5], [-23, 39.7], [-21.2, 51.3], [-8, 43.8]];

function liberty(b) {
  const around = (r, a, y) => [PYLON[0] + r * Math.cos(a * DEG), y, PYLON[1] - r * Math.sin(a * DEG)];
  const cloth = (rows, columns, at) => hull(b, steps(rows, (v) => steps(columns, (u) => at((u % 1) * 360, v))), [PYLON[0], 12, PYLON[1]], COPPER, MADE.timber);
  // Her robe below the cloak, the cloak, and the robe again above it
  cloth(9, 120, (a, v) => { const h = 11 * v; return around(robes(a, h) - 0.5 * soft(0, 2.5, h) + (0.3 * pleat(a / 9 + 0.4 * Math.sin(a / 9) + 0.1 * Math.sin(h)) + 0.1 * pleat(a / 4.5 + 0.3)) * soft(11, 6, h), a, h); });
  cloth(54, 120, (a, v) => {
    const [low, high] = [round(HEM, a), round(TOP, a)], h = low + (high - low) * v, over = soft(1, 0.96, v);
    const roll = 0.85 * soft(high - 2.4, high - 1.9, h) * Math.sqrt(1 - soft(high - 1.6, high, h)) * soft(25, 21.5, high);
    return around(robes(a, h) - 0.6 * (1 - over) * soft(28.1, 27, high) + slung(a, h) * soft(1, 0.9, v) + roll, a, h);
  });
  cloth(20, 72, (a, v) => { const h = 18 + 10.2 * v; return around(robes(a, h) - 0.25 + 0.3 * pleat(a / 14 + 0.12 * h) * soft(28.2, 26, h), a, h); });

  // Her sleeves, bunched round her arms: rings along a line, creased across it, and turned in at the end
  const sleeve = (line, radius, creases, turns) => {
    const path = through(line, 6), n = path.length - 1;
    const rows = path.map((p, k) => {
      const f = unit(add(path[Math.min(n, k + 1)], path[Math.max(0, k - 1)], -1)), side = unit(cross(f, [0.3, 0, 1])), up = cross(f, side);
      return steps(30, (u) => { const w = (u % 1) * 360, r = radius(k / n) + creases * pleat((k / n) * turns + 0.35 * Math.sin((w + 40) * DEG) + 0.1 * Math.sin(w * 3 * DEG)); return add(add(p, side, r * Math.cos(w * DEG)), up, r * Math.sin(w * DEG)); });
    });
    const back = add(path[n - 1], path[n], -1), end = rows[n];
    for (const [size, deep] of [[0.93, 0], [0.8, 0.5], [0.5, 2]]) rows.push(end.map((p) => add(mix(path[n], p, size), back, deep)));
    b.skin(rows, COPPER, MADE.timber);
  };
  sleeve([[1.4, 24.2, -0.8], [2.6, 26.6, -1.8], [3.3, 28.4, -2.3], [3.9, 29.6, -2.7], [4.35, 30.2, -2.9]], (t) => 2 * soft(-0.4, 0.2, t) + 0.1 * soft(0.3, 0.7, t), 0.55, 4);
  sleeve([[-2.6, 26.6, -0.2], [-3.9, 23.8, 1.2], [-4.9, 21, 2.2], [-5.6, 18.6, 2], [-5.7, 16.6, 1.8]], (t) => 1.75 * Math.sin(Math.PI * (0.18 + 0.8 * t)) ** 0.6, 0.5, 6);
  sleeve([[-5, 20, 1.8], [-6, 20.4, 0.9], [-6.8, 20.7, 0.1]], (t) => 1.5 - 0.3 * t, 0.25, 3);

  // Her right arm, and the torch
  const limb = (points, radius, sides = 14) => { const line = through(points, 4), n = radius.length - 1; b.tube(line, (t) => { const i = Math.min(n - 1, Math.floor(t * n)); return radius[i] + (radius[i + 1] - radius[i]) * (t * n - i); }, COPPER, MADE.timber, sides); };
  limb([[3.3, 28.5, -2.6], [3.7, 30.9, -3.6], [4.03, 33.1, -4.1], [4.35, 35.5, -4.84], [4.42, 37.2, -5.45], [4.5, 38.2, -5.8], [4.55, 39.4, -6], [4.5, 40.2, -6.05]], [1, 1, 1, 0.8, 0.62, 0.8, 0.85, 0.3]);
  const torch = [4.8, -6.6];
  b.at(torch[0], 0, torch[1], 0, () => {
    b.lathe([[0, 35.8], [0.32, 36], [0.44, 36.6], [0.36, 36.8], [0.56, 37], [0.6, 37.3], [0.46, 37.5], [0.54, 40.3], [0.74, 40.5], [0.78, 41], [1.5, 41.2], [1.62, 41.3], [1.62, 41.5], [1.32, 41.55], [1.52, 42.15], [1.42, 42.2], [1.36, 41.7], [0.66, 41.7], [0.66, 42.1]], COPPER, MADE.timber, 20);
    b.lathe([[0.62, 42.1], [0.62, 42.75]], [1, 0.8, 0.5], MADE.bulb, 16);
    b.rail(1.46, 42.15, 0.45, 20, COPPER, 0.05);
    b.lathe([[0.66, 42.75], [0.78, 42.8], [0.78, 42.95], [0, 42.96]], GOLD, MADE.timber, 16);
  });
  // The flame leans back, twisted
  b.skin(steps(12, (v) => steps(18, (u) => {
    const w = (u % 1) * 360 + v * 90, r = (0.86 * Math.sin(Math.PI * (0.22 + 0.78 * v)) ** 0.8 * (1 - 0.3 * v)) * (1 + 0.16 * Math.sin(w * 5 * DEG)) + 0.01, lean = v ** 2.2;
    return [torch[0] - 1.2 * lean + r * Math.cos(w * DEG), 42.9 + 2 * v, torch[1] + 2.1 * lean - r * Math.sin(w * DEG)];
  })), GOLD, MADE.timber);
  // Fingers: round the torch, and over the edge of the tablet
  for (let i = 0; i < 4; i++) limb(steps(5, (t) => { const w = (115 - 210 * t) * DEG; return [torch[0] - 0.78 * Math.cos(w), 38 + i * 0.62 + 0.15 * t, torch[1] + 0.78 * Math.sin(w)]; }), [0.3, 0.32, 0.27], 8);
  limb([[4.3, 38.5, -5.8], [4.05, 39.4, -6.5], [4.3, 40.2, -7.1]], [0.4, 0.34, 0.26], 8);

  // Her head. The hair bulges below the crown, and is parted in the middle
  head(b, -0.55, [[27, -2.1, 0.8, 1.3], [28.85, -2.1, 0.4, 1.12], [29.05, -2.85, 0.4, 0.95], [29.3, -3.16, 0.4, 1.02], [29.55, -3.1, 0.4, 1.12], [29.8, -3.2, 0.42, 1.2], [30.15, -3.28, 0.45, 1.27], [30.5, -3.36, 0.5, 1.33], [31, -3.4, 0.6, 1.42], [31.5, -3.42, 0.7, 1.46], [32, -3.45, 0.66, 1.5], [32.5, -3.4, 0.5, 1.5], [33, -2.9, 0.1, 1.35], [33.3, -2.3, -0.3, 1], [33.5, -1.4, -1.4, 0.01]], 1, 31.45, 29.82,
    (w, h, x) => Math.max(soft(62, 74, w), soft(-0.05, 0.15, h - 32.15 + 0.5 * Math.abs(x))) * soft(28.8, 29.6, h),
    (w, h) => (0.14 + 0.36 * hill(h - 31.4, 0.8) * hill(w - 80, 45) + 0.07 * pleat(h * 1.6 + w / 50)) * soft(33.4, 32.6, h), COPPER);
  b.at(-0.55, 30.4, 0.45, 0, () => b.lathe(steps(6, (t) => [0.8 * Math.sin(t * Math.PI) ** 0.7, -1.35 * Math.cos(t * Math.PI)]), COPPER, MADE.timber, 12));
  for (const [x, low, z] of [[1.4, 29.7, -0.8], [1.5, 29.3, -0.4], [-1.45, 29.4, -0.9], [-1.6, 28.4, -0.5]]) limb([[-0.55 + x * 0.9, 31.6, z - 0.2], [-0.55 + x * 1.05, 30.6, z - 0.1], [-0.55 + x * 1.15, low, z]], [0.2, 0.26, 0.2], 6);

  // Her crown: from ear to ear, higher in front, with twenty-five windows, and seven rays
  const crown = (radius, w, y, tilt = 28.6) => { const [s, c] = [Math.sin(tilt * DEG), Math.cos(tilt * DEG)], f = radius * Math.cos(w * DEG); return [-0.55 + radius * Math.sin(w * DEG), 32.1 + f * s + y * c, -1.68 - f * c + y * s]; };
  const band = (lines, reach, color, made, options) => hull(b, lines.map(([r, y]) => steps(50, (u) => { const w = reach * (2 * u - 1); return crown(r, w, y * (0.35 + 0.65 * Math.cos((w * 70 * DEG) / reach))); })), [-0.43, 32, -1.4], color, made, options);
  for (const lines of [[[1.7, -0.5], [2.02, -0.5]], [[2.02, -0.5], [2.06, -0.3]], [[2.04, 0.34], [2.2, 0.36], [2.24, 0.62]], [[2.24, 0.62], [1.5, 0.64]]]) band(lines, 105, COPPER, MADE.timber);
  band([[1.95, -0.32], [2.02, 0.36]], 100, COPPER, MADE.panes, { vary: 0.5, uv: (i) => [i / 2, 0] });
  for (let k = -3; k <= 3; k++) b.tube([crown(1.9, k * 31, 0.1, 38), crown(k ? 4.6 : 5, k * 31, 0, 38)], (t) => 0.21 - 0.18 * t, COPPER, MADE.timber, 4);

  // The tablet in the crook of her left arm: three of its corners, and which way across it is
  const [A, B, D] = [[-6.9, 24.7, 0.36], [-9.57, 23, -2.44], [-5.95, 17, -2.15]], wide = add(B, A, -1), long = add(D, B, -1), n = unit(cross(wide, long));
  const C = add(D, wide, -1), behind = (p) => add(p, n, 0.61), middle = add(mix(A, D, 0.5), n, 0.3);
  for (const side of [[A, B, D, C], [A, B, D, C].map(behind), ...[[A, B], [B, D], [D, C], [C, A]].map(([p, q]) => [p, q, behind(q), behind(p)])]) sheet(b, side, middle, COPPER, MADE.timber, 0.4);
  limb([[-6.6, 20.6, 0.4], [-7.4, 20.8, -0.5], [-8.1, 21, -1.3], [-8.5, 21, -1.6]], [0.82, 0.74, 0.62, 0.5]);
  for (let i = 0; i < 4; i++) { const edge = mix(B, D, 0.25 + 0.065 * i), over = unit(wide); limb([add(add(edge, n, 0.8), over, -0.5), add(add(edge, n, 0.35), over, 0.22), add(add(edge, n, -0.14), over, 0.02), add(add(edge, n, -0.18), over, -1.1)], [0.36, 0.26, 0.26, 0.2], 6); }

  // Her right foot, about to leave the ground
  limb([[3.3, 3.5, 4], [4.2, 2, 3.8], [5.2, 0.85, 3], [5.8, 0.35, 2.1]], [0.95, 0.9, 0.75, 0.3]);
  b.bar([3.5, 3, 5.2], [5.3, 0.3, 3.4], 1.5, COPPER, MADE.timber, 0.3);

  // What she stands on: copper, and below it granite, with a gallery of pillars on each side. y as measured from her soles
  stack(b, square(0.9), [[6.05, -1.7], [6.05, -0.12], [5.98, 0]], COPPER, MADE.timber);
  const base = (edges, ring = square(0.95)) => stack(b, ring, edges, TAN, MADE.stone);
  base([[6.5, -4.9], [6.4, -2.4], [6.6, -2.2], [6.6, -1.3]]);
  const parapet = [[8.2, -7.4], [8.2, -5.1]];
  base([[7.7, -8.5], [7.7, -7.5], [8.15, -7.4], [8.15, -6.6], [8, -6.55]]);
  walled(b, square(0.95), parapet, 0.4, TAN);
  base([[7.6, -14.3], [7.5, -8.5]], square(0.95, 4.75, 2.3));
  base([[7.55, -18.6], [7.5, -14.5], [7.7, -14.5], [7.7, -14.2]]);
  base([[9.2, -27.3], [9.1, -23.7], [8.65, -23.6], [8.65, -21.5], [8.9, -21.4], [8.9, -20.4], [8.7, -19.6], [7.9, -18.6]]);
  for (let k = 0; k < 4; k++) b.at(0, 0, 0, (k * Math.PI) / 2, () => {
    for (const x of [-4.2, -1.4, 1.4, 4.2]) { b.box(x, -14.2, 6.85, 1.05, 5.7, 1.1, TAN, MADE.timber); b.box(x, -9, 6.85, 1.3, 0.5, 1.3, TAN, MADE.timber); }
    b.box(0, -14.2, 6.9, 9.4, 1.2, 0.5, TAN, MADE.timber);
    b.box(0, -14.2, 5.3, 9.4, 5.7, 0.05, TAN.map((v) => v * 0.35), MADE.timber);
    for (let i = 0; i < 10; i++) boss(b, [(i - 4.5) * 1.68, -22.6, 8.64], 0.72, 0.25, TAN); // shields for the states' arms, which were never put on
    b.box(0, -27.4, 9.1, 4.3, 3, 0.7, TAN, MADE.timber); // a doorway below a gable
    b.box(0, -27.4, 9.42, 1.3, 2.1, 0.1, [0.05, 0.04, 0.03], MADE.timber);
    gable(b, 0, -24.4, 9.1, 4.7, 1, 0.8, TAN);
  });
  // Two terraces, and the fort they were put on: a star with eleven points
  walled(b, square(1), [[12.75, -31], [12.75, -27.3]], 0.5, TAN, 0.9);
  walled(b, square(1.4), [[20.1, -35.5], [20.1, -30.3]], 0.6, TAN, 1);
  const [s, c] = [Math.sin(147 * DEG), Math.cos(147 * DEG)], star = STAR.map(([e, n]) => [-(e + 2.73) * -c - (n - 5.8) * s, -(e + 2.73) * s - (n - 5.8) * c]);
  walled(b, () => star, [[0, -48], [0, -34.8]], 2.3, FORT, 0.9);
}

// ---- Christ the Redeemer ----

const SOAPSTONE = [0.50, 0.50, 0.44];

/** He stands on y = 0 here, faces -z, and his right is at +x. Angles go from his right over the front */
function redeemer(b) {
  // At so many metres: half as wide and half as deep as he is, and how far to his right the middle of that is
  const SIZE = [[0, 3.1, 2.6, -0.45], [9, 3.15, 2.6, -0.45], [14, 3.45, 2.7, -0.15], [19, 3.65, 2.8, 0.05], [22, 3.6, 2.6, 0], [24.2, 3.1, 2.1, 0], [25, 2.5, 1.55, 0], [25.6, 1.9, 1.2, 0], [26, 1.3, 1, 0]];
  const round26 = (p, q) => (Math.abs(p) ** 2.6 + Math.abs(q) ** 2.6) ** (-1 / 2.6);
  const at = (a, h, out) => {
    const [, wide, deep, aside] = table(SIZE, h), [c, s] = [Math.cos(a * DEG), Math.sin(a * DEG)], r = round26(c / wide, s / deep) + out;
    return [aside + r * c, h, -r * s];
  };
  // The angle of what's so far to his right in front
  const angle = (x, h) => { const [, wide, deep, aside] = table(SIZE, h), u = Math.min(0.99, Math.abs(x - aside) / wide); return Math.atan2(deep * (1 - u ** 2.6) ** (1 / 2.6), x - aside) / DEG; };
  const cloth = (rows, columns, make) => hull(b, steps(rows, (v) => steps(columns, (u) => make(u % 1, v))), [0, 12, 0], SOAPSTONE, MADE.timber);
  // The tunic, in flutes like a column's. On his chest it's smooth
  cloth(9, 144, (u, v) => { const h = 25.9 * v; return at(u * 360, h, 0.17 * pleat(u * 30) * soft(16, 13, h) - 0.12 * soft(14, 18, h)); });
  // The mantle: round his back, below his right arm and up again in front, where it hangs from his left shoulder. It's open at the neck
  const HEM = [11.8, 10.8, 9.7, 9, 8.6, 8.3, 8, 7.6, 7.2, 6.8, 6.3, 6.2, 6.6, 7.4, 8.2, 9.4, 10.8, 12.2, 13.6, 15, 16.4, 17.8, 19, 19];
  const NECK = [[0, 25.9], [46, 25.9], [50, 23.6], [58, 22.2], [68, 21.2], [88, 20.8], [122, 21.1], [126, 25.9], [360, 25.9]];
  cloth(48, 120, (u, v) => {
    const a = u * 360, low = round(HEM, a), [, high] = table(NECK, a), h = low + (high - low) * v, front = soft(20, 50, a) * soft(190, 150, a), below = high - h;
    // Folds hang round the neck like a chain, those further down run across to his right side, and at his back they follow the hem
    const swag = pleat(below / 1.5 + 0.12) * soft(5.2, 3, below), across = pleat((h - 0.05 * (a - 90)) / 3.1 + 0.3) * soft(3, 6, below) * 0.5, back = pleat((h - low * (1 - 0.8 * v)) / 1.9);
    return at(a, h, 0.3 + 0.24 * ((swag + across) * front + 0.75 * back * (1 - front)) * soft(1, 0.9, v) - 0.45 * soft(0.985, 1, v) - 0.4 * soft(0.015, 0, v));
  });
  /** Another layer of it, from one angle to another */
  const layer = (rows, from, to, low, high, out, wave = 0) => cloth(rows, 30, (u, v) => {
    const outer = u < 0.7, t = outer ? u / 0.7 : (1 - u) / 0.3, h = low + (high - low) * v + wave * Math.sin(t * 7) * (1 - v), a = from(h) + (to(h) - from(h)) * t;
    return at(a, h, outer ? out + (0.24 + 0.1 * soft(0.12, 0.08, Math.abs(t - 0.13)) - 0.08 * hill(t - 0.62, 0.05)) * soft(-0.01, 0.03, t) * soft(1.01, 0.97, t) * soft(-0.002, 0.012, v) * soft(1, 0.98, v) : -0.1);
  });
  layer(24, (h) => angle(-1.5, h), () => 176, 8.9, 25.3, 0.3, 0.35);
  layer(9, () => -48, () => 27, 13.8, 20, 0.22, 0.2);
  // Where its corners hang down, their hems zigzag
  layer(24, () => 4, (h) => 31 + 6 * Math.sin((h - 9.6) * 3.1), 10.4, 14.6, 0.1);
  layer(12, (h) => angle(-1.7 - 0.5 * Math.sin((h - 6.8) * 2.6), h), () => 168, 6.5, 9.4, 0.12, 0.2);
  // His sleeves: wide, and cut off at a slant where the hands come out. Their folds run down to the body
  const SLEEVE = [[0, 25.9, 18.8, 2], [1.9, 25.65, 19.3, 1.9], [3.8, 25.2, 19.7, 1.7], [5.7, 24.8, 20.1, 1.5], [7.5, 24.45, 20.4, 1.3], [9.4, 24.15, 20.4, 1.1], [11.4, 24, 20.3, 0.95]];
  for (const side of [1, -1]) {
    const flip = across(side);
    const ring = (t, size = 1, deep = 0) => steps(32, (u) => {
      const w = (u % 1) * 2 * Math.PI, [, top, low, thick] = table(SLEEVE, 11.3 * t), h = (top + low) / 2 + (size * (top - low) / 2) * Math.cos(w), f = (h - low) / (top - low);
      const x = (8.8 + 2.5 * f) * t, r = thick * size + (size < 1 ? 0 : 0.24 * pleat((x - 5.2 * f) / 2.3) * soft(0, 0.2, f) * soft(1, 0.85, f));
      return flip([x - deep, h, -0.4 * t - r * power(Math.sin(w), 0.8) * (0.8 + 0.2 * (1 - f))]);
    });
    hull(b, [...steps(22, (t) => ring(t)), ring(1, 0.93), ring(1, 0.82, 1.4)], [side * 5, 22.5, 0], SOAPSTONE, MADE.timber);
    // His hands, palms to the front
    const hand = [[9.6, 23.1, 0.5, 0.4], [11.3, 23.25, 0.58, 0.48], [11.9, 23.3, 0.6, 0.42], [12.6, 23.35, 0.72, 0.34], [13.2, 23.32, 0.72, 0.28], [13.4, 23.3, 0.66, 0.18]];
    hull(b, hand.map(([x, y, high, thick]) => steps(12, (u) => flip([x, y + high * Math.cos(u * 2 * Math.PI), -0.5 - thick * Math.sin(u * 2 * Math.PI)]))), [side * 11, 23.3, -0.5], SOAPSTONE, MADE.timber);
    for (let i = 0; i < 4; i++) b.tube(steps(3, (t) => flip([13.1 + [1.15, 1.45, 1.4, 1.1][i] * t, 23.82 - i * 0.34 - (0.1 - i * 0.03) * t, -0.52 + 0.05 * t])), (t) => 0.2 - 0.08 * t * t, SOAPSTONE, MADE.timber, 6);
    b.tube([[11.8, 23.65, -0.6], [12.5, 24.05, -0.85], [13.2, 24.15, -0.95]].map(flip), (t) => 0.23 - 0.1 * t, SOAPSTONE, MADE.timber, 6);
    for (const x of [0.75, 1.7]) b.tube([[x * side - 0.45, 0.25, -2.2], [x * side - 0.45, 0.25, -3]], (t) => 0.42 - 0.12 * t, SOAPSTONE, MADE.timber, 8);
  }
  // His head, bowed a little: the face narrows down to the beard
  head(b, 0, [[24.3, -0.8, 1, 0.85], [25.2, -0.8, 1, 0.8], [25.36, -1.7, 1, 0.3], [25.55, -1.98, 1, 0.55], [26, -2.05, 1.05, 0.8], [26.4, -2.08, 1.1, 0.92], [27, -2.14, 1.1, 1.02], [27.6, -2.24, 1.1, 1.1], [28.2, -2.26, 1, 1.12], [28.8, -2.1, 0.8, 1.05], [29.3, -1.6, 0.4, 0.8], [29.6, -0.6, -0.5, 0.01]], 0.76, 27.6, 26.34, () => 0, () => 0, SOAPSTONE);
  // The hair, parted in the middle, falls to his shoulders on both sides of it. So many degrees from the middle of his face it begins
  const HAIR = [[25.3, -1.95, 1.4, 1.5, 54], [25.5, -2, 1.45, 1.57, 52], [26.5, -2.1, 1.45, 1.52, 51], [27.6, -2.25, 1.4, 1.46, 49], [28, -2.32, 1.33, 1.43, 42], [28.3, -2.36, 1.25, 1.39, 28], [28.5, -2.36, 1.18, 1.35, 6], [28.7, -2.32, 1.1, 1.3, 1], [29.1, -2.1, 0.8, 1.12, 1], [29.5, -1.65, 0.4, 0.83, 1], [29.78, -1.1, -0.1, 0.42, 1], [29.88, -0.62, -0.58, 0.01, 1]];
  hull(b, steps(34, (v) => {
    const h = 25.3 + 4.58 * v, [, front, back, half, edge] = table(HAIR, h), middle = (front + back) / 2;
    return steps(66, (u) => {
      const outer = u < 0.8, t = outer ? u / 0.8 : (1 - u) / 0.2, w = edge + (360 - 2 * edge) * t, off = Math.min(w, 360 - w);
      const k = outer ? 1 + (0.045 * pleat(off / 11 - h * 0.5) + 0.05 * hill(off - edge - 8, 7)) * soft(29.8, 28.9, h) : 0.66;
      return [k * half * power(Math.sin(w * DEG), 0.85), h, middle - k * (middle - front) * power(Math.cos(w * DEG), 0.85)];
    });
  }), [0, 27.5, -0.4], SOAPSTONE, MADE.timber);
}

function corcovado(b) {
  const GRANITE = [0.055, 0.052, 0.05], STONE = [0.36, 0.33, 0.28];
  b.at(0, 8, 0, 0, () => redeemer(b));
  stack(b, square(1.9), [[4.6, -1], [4.45, 7.6]], GRANITE, MADE.slabs);
  stack(b, square(1.9), [[4.5, 7.5], [4.45, 7.95]], SOAPSTONE, MADE.timber);
  // The terrace on the summit, and the way down in front of him
  const rim = [[-8.5, 7], [8.5, 7], [11.5, 1], [11, -6], [7, -11], [2.6, -13.5], [2.6, -26], [4, -28], [4, -34], [-4, -34], [-4, -28], [-2.6, -26], [-2.6, -13.5], [-7, -11], [-11, -6], [-11.5, 1]];
  walled(b, () => rim, [[0, -16], [0, 1]], 0.35, STONE, 1);
}

function build(b) {
  operaHouse(b);
  for (const it of HALLS) b.at(it.at[0], PODIUM, it.at[1], it.turn * DEG, () => hall(b, it));
}

/** Everything is built from the ground up */
const raised = (y, build) => (b) => b.at(0, y, 0, 0, () => build(b));

export const WORLD = [
  {
    name: 'the Sydney Opera House', lat: -33.857125, lon: 151.215192, ground: 0, turn: 13.05, reach: 20, flood: [1, 0.94, 0.84, 1],
    clear: [[0, 0, 90]], level: [[15, 35, 85, 2.2], [-25, -50, 80, 2.2]],
    build,
  },
  {
    name: 'the Statue of Liberty', lat: 40.689252, lon: -74.044532, ground: 2.9, turn: 147, reach: 20, flood: [1, 0.95, 0.84, 1],
    clear: [[0, 0, 42]], build: raised(43.5, liberty),
  },
  {
    name: 'Christ the Redeemer', lat: -22.951916, lon: -43.210487, ground: 700, turn: 78, reach: 20, flood: [1, 0.98, 0.94, 1], build: corcovado,
  },
];
