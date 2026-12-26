import { MADE } from './builder.js';
import { customs } from './roofs.js';

/**
 * Bridges over water, from the lines on the map. It has one for each carriageway, pavement and track, and nothing
 * about how high they are or what carries them. So those side by side share a deck, that goes from the streets on one
 * bank to those on the other, on whatever is usual for what it carries, how long it is, and where.
 *
 * Metres about the middle of a map tile, x east and z south, and above its water. A `way` is a line one can walk
 * along: so many metres from its start, and so many to the right.
 */
const { abs, atan2, ceil, cos, floor, hypot, max, min, round, sqrt, PI } = Math;
const clamp = (x, a = 0, b = 1) => min(max(x, a), b);
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
const EARTH = 6371000;

// What a line stands for, by its class: what goes there, and how wide it is if that's both ways, and if it's one
const WAYS = [
  ['road', /_link/, 8, 5.5], ['road', /motorway|trunk/, 20, 10.5], ['road', /primary/, 13, 8], ['road', /secondary/, 11.5, 7], ['road', /tertiary/, 9.5, 6],
  ['road', /street|service|track/, 6.5, 4.5], ['rail', /rail/, 4.6, 4.6], ['foot', /pedestrian/, 8, 8], ['foot', /path/, 2.4, 2.4],
];

/** What the map says of a road, if it's something that bridges are built for */
export function kindOf({ class: type, type: more, oneway }) {
  const way = !/construction/.test(type) && WAYS.find(([, words]) => words.test(type));
  return way && { mode: way[0], wide: more === 'tram' ? 3 : way[oneway === 'true' ? 3 : 2], fast: /motorway|trunk|link/.test(type), broad: type === 'pedestrian' };
}

export function walk(path) {
  const far = [0];
  for (let i = 1; i < path.length; i++) far.push(far[i - 1] + hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  const at = (s) => {
    let i = 1;
    while (i < path.length - 1 && far[i] < s) i++;
    const t = (s - far[i - 1]) / (far[i] - far[i - 1] || 1); // beyond its ends it goes straight on
    return [mix(path[i - 1][0], path[i][0], t), mix(path[i - 1][1], path[i][1], t)];
  };
  return { path, far, at, length: far.at(-1) };
}
export const cut = ({ path, far, at }, a, b) => [at(a), ...path.filter((_, i) => far[i] > a + 0.3 && far[i] < b - 0.3), at(b)];

/** From where to where along it a line is inside a square */
export function inside({ path, far }, [cx, cz], half) {
  const out = [];
  for (let i = 1; i < path.length; i++) {
    let [t0, t1] = [0, 1];
    for (const k of [0, 1]) {
      const from = path[i - 1][k] - (k ? cz : cx);
      const step = path[i][k] - path[i - 1][k];
      if (abs(step) < 1e-9) { if (abs(from) > half) t1 = -1; continue; }
      const [a, b] = [(-half - from) / step, (half - from) / step];
      [t0, t1] = [max(t0, min(a, b)), min(t1, max(a, b))];
    }
    if (t1 <= t0) continue;
    const [a, b] = [t0, t1].map((t) => mix(far[i - 1], far[i], t));
    if (out.length && a - out.at(-1)[1] < 0.01) out.at(-1)[1] = b;
    else out.push([a, b]);
  }
  return out;
}

/** Lines that go on where others end are one */
export function joined(lines) {
  const left = new Set(lines);
  const next = (path, mode) => {
    const [p, q] = [path.at(-1), path.at(-2)];
    for (const line of left) {
      if (line.mode !== mode) continue;
      for (const other of [line.path, [...line.path].reverse()]) {
        const [a, b] = other;
        if (abs(a[0] - p[0]) > 2.5 || abs(a[1] - p[1]) > 2.5) continue;
        const ahead = (p[0] - q[0]) * (b[0] - a[0]) + (p[1] - q[1]) * (b[1] - a[1]);
        if (ahead < 0.85 * hypot(p[0] - q[0], p[1] - q[1]) * hypot(b[0] - a[0], b[1] - a[1])) continue;
        left.delete(line);
        return other;
      }
    }
    return null;
  };
  return lines.flatMap((line) => {
    if (!left.delete(line)) return [];
    let { path } = line;
    for (let end = 0; end < 2; end++) {
      for (let more; (more = next(path, line.mode));) path = [...path, ...more.slice(1)];
      path = [...path].reverse();
    }
    return [{ ...line, path }];
  });
}

/** Its parts over water, from bank to bank. Islands and quays in between belong to it, but not a viaduct through the town */
function overWater(line, wet) {
  const way = walk(line.path);
  const n = max(2, ceil(way.length / 3));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const s = (i / n) * way.length;
    if (!wet(...way.at(s))) continue;
    if (out.length && s - out.at(-1)[1] < 45) out.at(-1)[1] = s;
    else out.push([s, s]);
  }
  return out.filter(([a, b]) => b - a > 3).map(([a, b]) => {
    const [from, to] = [a < 45 ? 0 : a - 10, way.length - b < 45 ? way.length : b + 10];
    return { ...line, path: cut(way, from, to) };
  });
}

/** How far to the right of a way another line runs, if it runs beside it */
function beside(way, line) {
  const other = walk(line.path);
  const n = max(3, ceil(other.length / 6));
  let [count, sum, lo, hi] = [0, 0, Infinity, -Infinity];
  for (let k = 0; k <= n; k++) {
    const [x, z] = other.at((k / n) * other.length);
    let [best, off] = [Infinity, 0];
    for (let i = 1; i < way.path.length; i++) {
      const [[ax, az], [bx, bz]] = [way.path[i - 1], way.path[i]];
      const len = way.far[i] - way.far[i - 1];
      const t = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (len * len || 1);
      const s = clamp(t, i === 1 ? -8 / len : 0, i === way.path.length - 1 ? 1 + 8 / len : 1);
      const away = hypot(x - mix(ax, bx, s), z - mix(az, bz, s));
      if (away < best) [best, off] = [away, t === s ? ((z - az) * (bx - ax) - (x - ax) * (bz - az)) / len : NaN];
    }
    if (Number.isNaN(off)) continue;
    count++;
    sum += off;
    [lo, hi] = [min(lo, off), max(hi, off)];
  }
  return count >= 0.6 * (n + 1) && hi - lo < 5 + 0.03 * other.length ? sum / count : null;
}

/** Those side by side share a deck: `lo` to `hi` metres to the right of the greatest of them */
function bundled(lines) {
  const left = [...lines].sort((p, q) => q.wide * (walk(q.path).length + 20) - p.wide * (walk(p.path).length + 20));
  const out = [];
  while (left.length) {
    const main = left.shift();
    const deck = { ...main, way: walk(main.path), lo: -main.wide / 2, hi: main.wide / 2, strips: [{ ...main, lo: -main.wide / 2, hi: main.wide / 2 }] };
    const offsets = new Map(left.map((line) => [line, beside(deck.way, line)]));
    for (let grew = true; grew;) {
      grew = false;
      for (const [line, off] of offsets) {
        if (off === null || off - line.wide / 2 > deck.hi + 4 || off + line.wide / 2 < deck.lo - 4) continue;
        const strip = { ...line, lo: off - line.wide / 2, hi: off + line.wide / 2 };
        deck.strips.push(strip);
        [deck.lo, deck.hi, grew] = [min(deck.lo, strip.lo), max(deck.hi, strip.hi), true];
        deck.broad ||= line.broad;
        offsets.delete(line);
        left.splice(left.indexOf(line), 1);
      }
    }
    out.push(deck);
  }
  return out;
}

/**
 * All bridges that a tile has to draw: those with their middle on it. Long ones are drawn in pieces, each tile what's on
 * it: `from` and `to`. `half` is from the tile's middle to its edge, `known` are the lines of bridges built by hand
 */
export function bridgesOver(lines, { half, wet, known }) {
  const isKnown = ({ path }) => {
    const way = walk(path);
    const tries = [0.1, 0.3, 0.5, 0.7, 0.9].map((t) => way.at(t * way.length));
    return known.some(({ line, wide }) => tries.filter(([x, z]) => {
      for (let i = 1; i < line.length; i++) {
        const [[ax, az], [bx, bz]] = [line[i - 1], line[i]];
        const t = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2 || 1));
        if (hypot(x - mix(ax, bx, t), z - mix(az, bz, t)) < wide / 2 + 10) return true;
      }
      return false;
    }).length > 2);
  };
  return bundled(lines.flatMap((line) => overWater(line, wet)).filter((line) => !isKnown(line))).flatMap((deck) => {
    const { way } = deck;
    if (way.length < half * 2) {
      const [x, z] = way.at(way.length / 2);
      return x >= -half && x < half && z >= -half && z < half ? [deck] : [];
    }
    const open = [way.path[0], way.path.at(-1)].map(([x, z]) => max(abs(x), abs(z)) > half * 3 - 2); // it goes on, but we don't know how
    return inside(way, [0, 0], half).map(([from, to]) => ({ ...deck, from, to, open }));
  });
}

// ---- building them ----
const LIMESTONE = [[0.50, 0.45, 0.36], [0.42, 0.38, 0.31], [0.34, 0.31, 0.27], [0.46, 0.38, 0.28]];
const BRICK = [0.25, 0.105, 0.07];
const CONCRETE = [0.40, 0.39, 0.36];
const PAINT = [[0.09, 0.17, 0.13], [0.16, 0.20, 0.24], [0.50, 0.50, 0.47], [0.20, 0.065, 0.045], [0.10, 0.11, 0.12], [0.11, 0.17, 0.24]];
const PAVED = [0.27, 0.26, 0.24];
const DARK = [0.035, 0.036, 0.04];
const LAMPS = [[1, 0.62, 0.26], [1, 0.72, 0.42], [1, 0.82, 0.62]];

/** Builds one. `ground` is how high that is above the water, `lat` and `lon` where in the world we are */
export function span(b, deck, { lat, lon, wet, ground, left }) {
  const { way, mode, strips, fast, broad, from, to, open = [false, false] } = deck;
  const here = customs(lat, lon);
  const long = way.length;
  const [mx, mz] = way.at(long / 2);
  const chance = (k) => { const v = Math.sin(round(mx / 9) * 12.9898 + round(mz / 9) * 78.233 + k * 37.719) * 43758.5453; return v - floor(v); };
  const isFoot = strips.every((strip) => strip.mode === 'foot');
  const roads = strips.filter((strip) => strip.mode === 'road');
  const road = roads.length ? { lo: min(...roads.map((r) => r.lo)), hi: max(...roads.map((r) => r.hi)) } : null;
  let { lo, hi } = deck;
  // Who walks there isn't always on the map
  const walks = !road || fast || long < 12 ? 0.3 : 1.9;
  if (road) [lo, hi] = [min(lo, road.lo - walks), max(hi, road.hi + walks)];
  [lo, hi] = [lo - 0.4, hi + 0.4];
  const wide = hi - lo;

  // ---- its line, and how high it is ----
  const side = (s) => {
    const [[ax, az], [bx, bz]] = [way.at(s - 2), way.at(s + 2)];
    const len = hypot(bx - ax, bz - az) || 1;
    return [-(bz - az) / len, (bx - ax) / len];
  };
  const place = (s, o, y) => {
    const [[x, z], [rx, rz]] = [way.at(s), side(s)];
    const [px, pz] = [x + rx * o, z + rz * o];
    return [px, y - (px * px + pz * pz) / (2 * EARTH), pz];
  };
  // Where the first and the last of the water is
  let [shore, beyond] = [long, 0];
  for (let i = 0, n = ceil(long / 2); i <= n; i++) {
    const s = (i / n) * long;
    if (wet(...way.at(s))) [shore, beyond] = [min(shore, s), max(beyond, s)];
  }
  const over = beyond - shore;
  const isOld = here.belfries && !fast;
  const kind = isOld && (isFoot ? long < 34 || (broad && long > 55) : mode !== 'rail' && long < 480 && wide < 36 && chance(1) < 0.78) ? 'arches'
    : mode === 'rail' && over > 45 && (!isOld || chance(1) < 0.6) ? 'truss' : 'beams';
  const pitch = kind === 'truss' ? 62 : 34 + 14 * chance(2) + (long > 700 ? 14 : 0);
  const thick = kind === 'arches' ? clamp(0.3 + over * 0.012, 0.4, 1.3) : kind === 'truss' ? 1.3 : isFoot ? clamp(over / 45, 0.35, 0.9) : clamp(min(over, pitch) / 24, 0.45, 2);
  const clear = long < 14 ? 0.9 : long < 40 ? 1.7 : long < 120 ? 3.2 : long < 400 ? 5 : 8;
  const need = clear + thick;
  // As high as the streets on the banks. Right at the water's edge the elevation data don't know
  const bank = (s, out) => {
    const tries = [6, 12, 19, 27, 36].map((d) => way.at(s + out * d)).filter((p) => !wet(...p)).map((p) => ground(...p)).sort((p, q) => p - q);
    return tries.length ? max(tries[floor(tries.length / 2)], 0.6) : need;
  };
  const [first, last] = [open[0] ? need : bank(0, -1), open[1] ? need : bank(long, 1)];
  const ramp = min(long / 2, 130);
  const rise = isFoot && long < 34 ? 0.10 * long : min(1.4, 0.009 * long);
  const swell = min(max(rise, need - (first + last) / 2), 0.07 * ramp + 0.5);
  const run = [first, last].map((h, i) => clamp(6 + 7 * abs(h - ground(...way.at(i ? long + 12 : -12))), 8, 34)); // so far it goes on over land
  const high = (s) => {
    if (s < 0) return mix(first, min(first, ground(...way.at(-run[0]))) - 0.35, -s / run[0]);
    if (s > long) return mix(last, min(last, ground(...way.at(long + run[1]))) - 0.35, (s - long) / run[1]);
    return mix(first, last, s / long) + swell * smooth(clamp(min(open[0] ? Infinity : s, open[1] ? Infinity : long - s) / ramp));
  };

  const [start, end] = [from > 0 ? from : -run[0], to < long ? to : long + run[1]];
  const stops = (a, z, every) => {
    const n = max(1, ceil((z - a) / every));
    const all = Array.from({ length: n + 1 }, (_, i) => mix(a, z, i / n)).concat(way.far.filter((s) => s > a && s < z)).sort((p, q) => p - q);
    return all.filter((s, i) => !i || s - all[i - 1] > 0.4);
  };
  const deckStops = stops(max(start, 0), min(end, long), long < 40 ? long / 6 : 11);
  if (start < 0) deckStops.unshift(start);
  if (end > long) deckStops.push(end);
  const railStops = deckStops.map((s) => clamp(s, -2.5, long + 2.5));

  /** A strip between two lines along it, each [metres to the right, height]. Seen from outside the first is to the left if one looks along it */
  const strip = (S, one, two, color, made, uv) => b.skin(S.map((s) => [place(s, ...one(s)), place(s, ...two(s))]), color, made, uv ? { ...uv, uv: (i, j) => [S[j], i ? two(S[j])[1] - high(S[j]) : one(S[j])[1] - high(S[j])] } : {});
  const top = (S, a, z, up, color, made) => strip(S, (s) => [a, high(s) + up], (s) => [z, high(s) + up], color, made);
  /** The same on both sides, facing outwards, or inwards: from so high to so high */
  const walls = (S, o, y0, y1, color, made, inwards = false) => {
    for (const right of [true, false]) {
      const x = right ? hi - o : lo + o;
      const [low, up] = [(s) => [x, y0(s)], (s) => [x, y1(s)]];
      strip(S, right !== inwards ? up : low, right !== inwards ? low : up, color, made);
    }
  };
  const ledge = (S, a, z, y, color, made) => { // flat, on both sides, from a to z metres inwards of the edge. Looking down if z is further out
    strip(S, (s) => [hi - max(a, z), y(s)], (s) => [hi - min(a, z), y(s)], color, made);
    strip(S, (s) => [lo + min(a, z), y(s)], (s) => [lo + max(a, z), y(s)], color, made);
  };

  // ---- what goes over it ----
  const stone = here.brick ? BRICK : LIMESTONE[floor(chance(3) * LIMESTONE.length)];
  const steel = PAINT[floor(chance(4) * PAINT.length)];
  if (road) {
    const width = road.hi - road.lo;
    const mid = (road.lo + road.hi) / 2;
    b.road(deckStops.map((s) => place(s, mid, high(s) + 0.02)), width, { lanes: roads.length === 1 && width < 5 ? 1 : max(2, 2 * round(width / 6.8)), left, lane: min(3.4, width / 2) });
    for (const [a, z] of [[lo, road.lo], [road.hi, hi]]) {
      top(deckStops, a, z, 0.16, PAVED, MADE.concrete);
      const kerb = a === lo ? z : a;
      strip(deckStops, (s) => [kerb, high(s) + (a === lo ? 0.16 : 0)], (s) => [kerb, high(s) + (a === lo ? 0 : 0.16)], PAVED, MADE.concrete);
    }
  } else if (mode === 'rail') {
    top(deckStops, lo, hi, 0.05, [0.12, 0.105, 0.09], MADE.concrete);
    for (const track of strips.filter((t) => t.mode === 'rail')) {
      for (const o of [-0.75, 0.75]) top(deckStops, (track.lo + track.hi) / 2 + o - 0.05, (track.lo + track.hi) / 2 + o + 0.05, 0.22, [0.30, 0.28, 0.26], MADE.metal);
    }
  } else top(deckStops, lo, hi, 0.08, kind === 'arches' ? stone.map((v) => v * 0.8) : PAVED, MADE.concrete);

  // ---- and what one leans on ----
  if (kind === 'arches') {
    const parapet = long < 14 ? 0.8 : 1;
    walls(railStops, 0, (s) => high(s) - 0.1, (s) => high(s) + parapet, stone, MADE.stone);
    walls(railStops, 0.34, (s) => high(s) + 0.02, (s) => high(s) + parapet, stone, MADE.stone, true);
    ledge(railStops, 0, 0.34, (s) => high(s) + parapet, stone, MADE.stone);
    if (long > 25) {
      // A course that sticks out, for the shadow it throws
      const pale = stone.map((v) => v * 1.12);
      walls(railStops, -0.28, (s) => high(s) - 0.22, (s) => high(s) + 0.14, pale, MADE.stone);
      ledge(railStops, -0.28, 0, (s) => high(s) + 0.14, pale, MADE.stone);
      ledge(railStops, 0, -0.28, (s) => high(s) - 0.22, pale, MADE.stone);
    }
  } else if (fast) {
    walls(railStops, 0, (s) => high(s) + 0.1, (s) => high(s) + 0.95, CONCRETE, MADE.concrete);
    walls(railStops, 0.3, (s) => high(s) + 0.02, (s) => high(s) + 0.95, CONCRETE, MADE.concrete, true);
    ledge(railStops, 0, 0.3, (s) => high(s) + 0.95, CONCRETE, MADE.concrete);
  } else if (kind === 'beams') {
    for (const o of [lo + 0.15, hi - 0.15]) {
      strip(railStops, (s) => [o, high(s) + 0.1], (s) => [o, high(s) + 1.1], steel, MADE.ropes, { vary: 0.032 });
      strip(railStops, (s) => [o - 0.06, high(s) + 1.12], (s) => [o + 0.06, high(s) + 1.12], steel, MADE.steel);
      strip(railStops, (s) => [o + 0.06, high(s) + 1.12], (s) => [o + 0.06, high(s) + 1.02], steel, MADE.steel);
      strip(railStops, (s) => [o - 0.06, high(s) + 1.02], (s) => [o - 0.06, high(s) + 1.12], steel, MADE.steel);
    }
  }
  if (!isFoot || broad || long > 60) {
    if (mode !== 'rail') {
      const lamp = LAMPS[floor(chance(5) * LAMPS.length)];
      const tall = isFoot || kind === 'arches' ? 4.2 : 8;
      const every = tall < 5 ? 24 : 34;
      for (let k = 0, n = max(1, round(long / every)); k < n; k++) {
        const s = ((k + 0.5) / n) * long;
        if (s < start || s >= end) continue;
        for (const right of wide > 11 ? [true, false] : [k % 2 === 0]) {
          const [o, inwards] = right ? [hi - 0.17, -1] : [lo + 0.17, 1];
          const y = high(s);
          b.bar(place(s, o, y), place(s, o, y + tall), 0.13, DARK, MADE.metal);
          if (tall > 5) b.bar(place(s, o, y + tall), place(s, o + inwards * 1.6, y + tall + 0.15), 0.1, DARK, MADE.metal);
          b.bulb(place(s, o + (tall > 5 ? inwards * 1.6 : 0), y + tall + (tall > 5 ? 0 : 0.25)), [0.36, tall > 5 ? 0.2 : 0.5, 0.36], lamp, tall > 5 ? 3.5 : 2);
        }
      }
    }
  }

  // ---- what carries it ----
  const deep = -5; // so far down it goes: the water moves, and nobody sees the bottom
  /** Something that stands under it, in its own terms: x along it, z across */
  const under = (s, work) => {
    const [[x, y, z], [rx, rz]] = [place(s, (lo + hi) / 2, 0), side(s)];
    b.at(x, y, z, atan2(rx, rz), work);
  };
  // Over land it's solid, down into the ground
  for (const [a, z] of [[start, shore], [beyond, end]]) {
    if (a > z || (a > 0 && a === start) || (z < long && z === end)) continue;
    const S = deckStops.filter((s) => s > a && s < z).concat([a, z]).sort((p, q) => p - q);
    walls(S, 0, (s) => min(0, ground(...way.at(s))) - 3, high, kind === 'arches' ? stone : CONCRETE, kind === 'arches' ? MADE.stone : MADE.concrete);
  }
  const front = (s, up, color, made) => { // where the water begins, facing it
    const [a, c] = up ? [lo, hi] : [hi, lo];
    const y = high(s) - (kind === 'arches' ? 0.2 : 0.3);
    b.quad(place(s, a, deep), place(s, c, deep), place(s, c, y), place(s, a, y), color, made);
  };
  if (start <= shore && shore < end) front(shore, true, kind === 'arches' ? stone : CONCRETE, kind === 'arches' ? MADE.stone : MADE.concrete);
  if (start < beyond && beyond <= end) front(beyond, false, kind === 'arches' ? stone : CONCRETE, kind === 'arches' ? MADE.stone : MADE.concrete);

  if (kind === 'arches') {
    const room = high((shore + beyond) / 2) - thick;
    const reach = clamp(room / 0.34, 5, 42);
    const n = max(1, round(over / (reach * 1.12)));
    const step = over / n;
    const pier = n > 1 ? clamp(0.13 * step, 0.8, 4.5) : 0;
    const spring = clamp(room * 0.22, 0.25, 2.6);
    for (let i = 0; i < n; i++) {
      const [a, z] = [shore + i * step + (i ? pier / 2 : 0), shore + (i + 1) * step - (i < n - 1 ? pier / 2 : 0)];
      const mid = (a + z) / 2;
      const crown = max(high(mid) - thick, spring + 0.3);
      const S = Array.from({ length: 11 }, (_, k) => mid - ((z - a) / 2) * cos((k / 10) * PI));
      const curve = (s) => spring + (crown - spring) * sqrt(max(0, 1 - ((s - mid) / ((z - a) / 2)) ** 2));
      walls(S, 0, curve, high, stone, MADE.stone);
      strip(S, (s) => [hi, curve(s)], (s) => [lo, curve(s)], stone.map((v) => v * 0.8), MADE.stone);
      // The ring of stones round it
      if (step > 7) walls(S, -0.09, curve, (s) => min(curve(s) + 0.25 + step * 0.018, high(s)), stone.map((v) => v * 1.15), MADE.stone);
      if (i === n - 1) continue;
      const p = shore + (i + 1) * step;
      walls([p - pier / 2, p + pier / 2], 0, () => deep, high, stone, MADE.stone);
      for (const [s, up] of [[p - pier / 2, false], [p + pier / 2, true]]) {
        const [c, d] = up ? [lo, hi] : [hi, lo];
        b.quad(place(s, c, deep), place(s, d, deep), place(s, d, spring), place(s, c, spring), stone, MADE.stone);
      }
      // It parts the water
      if (pier > 1) under(p, () => {
        for (const out of [-1, 1]) b.prism([[-pier / 2, out * (wide / 2 - 0.05)], [0, out * (wide / 2 + pier * 0.75)], [pier / 2, out * (wide / 2 - 0.05)]], deep, spring + (crown - spring) * 0.45, stone, MADE.stone);
      });
    }
    return;
  }

  // A slab with a girder under it, deeper where it rests
  const n = over < 24 ? 1 : max(isFoot ? 1 : 2, round(over / (isFoot ? 30 : pitch)));
  const step = over / n;
  const body = isFoot ? steel : chance(6) < 0.45 && !fast ? steel : CONCRETE;
  const made = body === steel ? MADE.steel : MADE.concrete;
  const edge = isFoot ? 0.22 : 0.45;
  const rests = (s) => (n > 1 && s > shore && s < beyond ? (2 * abs(((s - shore) / step) % 1 - 0.5)) ** 2 : 1);
  const hang = (s) => max(edge + 0.1, thick * (n > 1 && kind === 'beams' ? 0.72 + 0.75 * rests(s) : 1));
  const S = stops(max(start, shore - 1), min(end, beyond + 1), kind === 'beams' && n > 1 ? step / 6 : 12);
  const inset = isFoot ? wide * 0.2 : min(wide * 0.18, 2.6);
  walls(deckStops, 0, (s) => high(s) - edge, (s) => high(s) + 0.17, body, made);
  if (S.length > 1 && start < beyond && end > shore) {
    ledge(S, inset, 0, (s) => high(s) - edge, body, made);
    walls(S, inset, (s) => high(s) - hang(s), (s) => high(s) - edge, body, made);
    strip(S, (s) => [hi - inset, high(s) - hang(s)], (s) => [lo + inset, high(s) - hang(s)], body, made);
  }
  for (let i = 1; i < n; i++) {
    const s = shore + i * step;
    if (s < start || s >= end) continue;
    const y = high(s) - hang(s) + 0.1;
    const [t, w] = [clamp(0.05 * step, 0.7, 2.6), wide - 2 * inset];
    under(s, () => {
      const wall = (x, z, up, down) => b.prism([[-x, -z], [0, -z - x], [x, -z], [x, z], [0, z + x], [-x, z]], down, up, CONCRETE, MADE.concrete);
      if (isFoot || w < 9 || chance(7) < 0.5) wall(t / 2, max(w / 2 - 0.4, 0.3), y, deep);
      else {
        const legs = max(2, round(w / 7));
        for (let k = 0; k < legs; k++) b.at(0, 0, mix(-w / 2 + t, w / 2 - t, k / (legs - 1)), 0, () => b.lathe([[t * 0.6, deep], [t * 0.6, y - 0.9]], CONCRETE, MADE.concrete, 10));
        b.box(0, y - 1, 0, t * 1.3, 1, w, CONCRETE, MADE.concrete);
      }
      if (!isFoot) wall(t / 2 + 1, w / 2 + 0.4, 0.8, deep);
    });
  }
  if (kind !== 'truss') return;
  // Two walls of iron with a lid
  const tall = 7;
  const T = stops(max(start, shore), min(end, beyond), step / 4);
  for (const o of [lo + 0.05, hi - 0.05]) {
    strip(T, (s) => [o, high(s) - 0.2], (s) => [o, high(s) + tall], steel, MADE.lattice, { vary: 0.7 });
    for (let i = 1; i < T.length; i++) b.bar(place(T[i - 1], o, high(T[i - 1]) + tall), place(T[i], o, high(T[i]) + tall), 0.55, steel, MADE.steel);
    for (const s of [T[0], T.at(-1)]) b.bar(place(s, o, high(s)), place(s, o, high(s) + tall), 0.6, steel, MADE.steel);
  }
  b.skin(T.map((s) => [place(s, lo, high(s) + tall), place(s, hi, high(s) + tall)]), steel, MADE.lattice, { vary: 0.7, uv: (i, j) => [T[j], i * wide] });
}
