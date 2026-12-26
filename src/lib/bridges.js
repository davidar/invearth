import { MADE } from './builder.js';

/**
 * Bridges that everybody knows. See landmarks.js for what an entry says. They run along z, x is to the side.
 *
 *   deck   where the photograph has them on the water: the middle of the strip, [m east, m north]…  High decks
 *          lean away from where they are, for it's seldom taken from straight above
 *   wide   and how wide that strip is, m
 */
const { abs, acos, atan2, ceil, cos, floor, hypot, max, min, round, sign, sin, PI } = Math;
const DEG = PI / 180;
const mix = (a, b, t) => a + (b - a) * t;
const count = (n, make) => Array.from({ length: n }, (_, i) => make(i));

const AMBER = [1, 0.45, 0.12];
const WARNING = [1, 0.06, 0.03];
const CONCRETE = [0.36, 0.34, 0.30];
const PAVED = [0.24, 0.22, 0.19];
const BRICK = [0.17, 0.078, 0.05];
const DARK = [0.03, 0.03, 0.035];
const WHITE = [0.62, 0.61, 0.57];
const NAVY = [0.004, 0.012, 0.11];

// ---- lines ----

/** A smooth curve through [at, value]…, level at both ends */
function through(points) {
  const slope = points.map((_, i) => {
    const [a, b] = [points[i - 1], points[i + 1]];
    return a && b ? (b[1] - a[1]) / (b[0] - a[0]) : 0;
  });
  return (at) => {
    const i = points.findIndex(([x]) => x > at);
    if (i < 1) return points[i < 0 ? points.length - 1 : 0][1];
    const [[a, p], [b, q]] = [points[i - 1], points[i]];
    const [w, t] = [b - a, (at - a) / (b - a)];
    return p + (q - p) * t * t * (3 - 2 * t) + w * t * (1 - t) * (slope[i - 1] * (1 - t) - slope[i] * t);
  };
}

/** The way of a road on the map: from [x, z], so many degrees to the right of -z, by legs of [metres, degrees it turns right meanwhile] */
function course([x, z], heading, legs) {
  const line = [[x, z]];
  for (const [length, turn] of legs) {
    const n = turn ? ceil(length / 14) : 1;
    for (let i = 0; i < n; i++) {
      const a = (heading + (turn * (i + 0.5)) / n) * DEG;
      line.push([(x += (sin(a) * length) / n), (z -= (cos(a) * length) / n)]);
    }
    heading += turn;
  }
  return line;
}

/**
 * Stations along such a way: where, how high the road is there, which way is right, and how far one has come. Evenly spaced
 * if `every` says how far apart. Else there's one at each corner, and more where those are over 60 m apart, as roads are arched
 */
function stations(way, height, every = 0) {
  const far = [0];
  for (let i = 1; i < way.length; i++) far.push(far[i - 1] + hypot(way[i][0] - way[i - 1][0], way[i][1] - way[i - 1][1]));
  const long = far[way.length - 1];
  const stops = every ? count(round(long / every) + 1, (i) => (long * i) / round(long / every))
    : far.flatMap((s, i) => {
      const n = i ? ceil((s - far[i - 1]) / 60) : 1;
      return count(n, (k) => (i ? mix(far[i - 1], s, (k + 1) / n) : s));
    });
  const at = (s) => {
    const i = max(1, min(way.length - 1, far.findIndex((f) => f >= s)));
    const t = (s - far[i - 1]) / (far[i] - far[i - 1]);
    return [mix(way[i - 1][0], way[i][0], t), mix(way[i - 1][1], way[i][1], t)];
  };
  return stops.map((s) => {
    const [[x, z], a, b] = [at(s), at(max(0, s - 1)), at(min(long, s + 1))];
    const len = hypot(b[0] - a[0], b[1] - a[1]);
    return { x, y: height(z), z, s, rx: (a[1] - b[1]) / len, rz: (b[0] - a[0]) / len };
  });
}
/** What's between two of them, so far along */
function between(line, s) {
  const i = max(1, line.findIndex((p) => p.s >= s));
  const [a, c] = [line[i - 1], line[i]];
  return Object.fromEntries(Object.keys(a).map((k) => [k, mix(a[k], c[k], (s - a.s) / (c.s - a.s))]));
}
/** How far along a line one has come at z, where it runs straight to -z */
const till = (line, z) => { const p = line.find((q) => q.z <= z); return p.s + p.z - z; };
const cut = (line, from, to) => [between(line, from), ...line.filter(({ s }) => s > from + 0.01 && s < to - 0.01), between(line, to)];
/** So far right of a station, and so far up */
const on = ({ x, y, z, rx, rz }, right, up = 0) => [x + rx * right, y + up, z + rz * right];
/** Build something at a station, where -z goes on along the way */
const stand = (b, at, right, up, work) => b.at(...on(at, right, up), atan2(-at.rz, at.rx), work);

// ---- steelwork ----

/**
 * Two strips that cross, w wide and h high: as good as a bar if it's thin, for a third of the triangles. One will do for what's
 * seen from one side: 0 leaves out the other. A rope made this way is a fifth as thick as they are wide
 */
function strut(b, p, q, w, color, h = w, made = MADE.steel) {
  b.part++;
  const f = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
  const [level, len] = [hypot(f[0], f[2]), hypot(...f)];
  const s = level > len * 0.001 ? [-f[2] / level, 0, f[0] / level] : [1, 0, 0];
  const u = [s[1] * f[2] - s[2] * f[1], s[2] * f[0] - s[0] * f[2], s[0] * f[1] - s[1] * f[0]].map((v) => v / len);
  for (const [d, r] of [[s, w / 2], [u, h / 2]]) {
    if (!r) continue;
    const off = (o, k) => o.map((v, i) => v + d[i] * r * k);
    const long = len / (2 * r);
    const [vary, uv] = made === MADE.lattice ? [r / 5, [[0, 0], [0, 2 * r], [len, 2 * r], [len, 0]]]
      : made === MADE.ropes ? [0.1, [[-0.5, 0], [0.5, 0], [0.5, long], [-0.5, long]]] : [];
    b.quad(off(p, -1), off(p, 1), off(q, 1), off(q, -1), color, made, vary, uv);
  }
}

/** Pull an outline of [right, up] along stations. It goes round anticlockwise for who looks along the way */
function sweep(b, line, outline, color, made = MADE.steel, { closed = false, vary } = {}) {
  b.part++;
  let around = 0;
  outline.forEach((p, k) => {
    const q = outline[k + 1] ?? (closed && outline[0]);
    if (!q) return;
    const next = around + hypot(q[0] - p[0], q[1] - p[1]);
    for (let i = 0; i + 1 < line.length; i++) {
      const [a, c] = [line[i], line[i + 1]];
      b.quad(on(a, ...p), on(c, ...p), on(c, ...q), on(a, ...q), color, made, vary, [[a.s, around], [c.s, around], [c.s, next], [a.s, next]]);
    }
    around = next;
  });
}
/** A beam along stations, by its middle */
function beam(b, line, right, up, w, h, color, made) {
  block(b, line, right - w / 2, right + w / 2, up - h / 2, up + h / 2, color, made);
}
/** All between two sides and two heights */
function block(b, line, left, right, low, high, color, made) {
  const outline = [[left, low], [right, low], [right, high], [left, high]];
  sweep(b, line, outline, color, made, { closed: true });
  b.quad(...outline.map((p) => on(line[0], ...p)), color, made);
  b.quad(...outline.map((p) => on(line[line.length - 1], ...p)).reverse(), color, made);
}

/** What holds two chords of a truss apart, given their points: posts, and between them diagonals. W: up and down in turn, X: both */
function web(b, low, high, color, { kind = 'W', post = 0.4, brace = 0.5 } = {}) {
  low.forEach((p, i) => {
    if (post) strut(b, p, high[i], post, color);
    if (i === low.length - 1) return;
    if (kind === 'X' || i % 2 === 0) strut(b, p, high[i + 1], brace, color);
    if (kind === 'X' || i % 2) strut(b, high[i], low[i + 1], brace, color);
  });
}

/** Trusses that stiffen a deck on either side, `at` from its middle and `deep` from `top` down, with floor beams and bracing between them. Brackets carry what reaches `out` further */
function stiffen(b, way, height, { at, top, deep, panel, color, chord = 0.75, floor = 1.3, out = 0, ...how }) {
  const [line, points] = [stations(way, height), stations(way, height, panel)];
  const low = top - deep;
  for (const x of [-at, at]) {
    for (const y of [low, top]) beam(b, line, x, y, chord, chord * 1.2, color);
    web(b, points.map((p) => on(p, x, low)), points.map((p) => on(p, x, top)), color, how);
  }
  points.forEach((p, i) => {
    if (floor) strut(b, on(p, -at, top - floor / 2), on(p, at, top - floor / 2), 0, color, floor);
    if (out > at) for (const s of [-1, 1]) strut(b, on(p, s * at, top - floor), on(p, s * out, top - 0.1), 0, color, 0.7);
    const q = points[i + 2];
    if (i % 2 || !q) return;
    strut(b, on(p, -at, low), on(q, at, low), 0.6, color, 0);
    strut(b, on(p, at, low), on(q, -at, low), 0.6, color, 0);
    strut(b, on(points[i + 1], -at, low), on(points[i + 1], at, low), 0.6, color, 0);
  });
}

/** Four braced legs, w across and d along, from y0 up to y1 in so many storeys */
function trestle(b, w, d, y0, y1, storeys, color, leg = 0.7) {
  const at = (i, k) => [[-w, w, w, -w][i % 4] / 2, mix(y0, y1, k / storeys), [-d, -d, d, d][i % 4] / 2];
  for (let i = 0; i < 4; i++) {
    b.bar(at(i, 0), at(i, storeys), leg, color, MADE.steel);
    for (let k = 0; k < storeys; k++) for (const [p, q] of [[at(i, k), at(i + 1, k + 1)], [at(i + 1, k), at(i, k + 1)], [at(i, k + 1), at(i + 1, k + 1)]]) strut(b, p, q, leg * 0.6, color);
  }
}

/** What carries a deck from side to side at a station: `deep` between -inner and inner, and out to -half and half less and less */
function girder(b, p, half, inner, top, deep, end, color, thick = 0.7) {
  const line = [[-half, top - end], [-inner, top - deep], [inner, top - deep], [half, top - end]];
  const [ax, az] = [(p.rz * thick) / 2, (-p.rx * thick) / 2];
  const at = (x, y, s) => { const q = on(p, x, y); return [q[0] + ax * s, q[1], q[2] + az * s]; };
  line.slice(1).forEach(([x1, y1], i) => {
    const [x0, y0] = line[i];
    for (const s of [-1, 1]) face(b, [at(x0, y0, s), at(x1, y1, s), at(x1, top, s), at(x0, top, s)], [ax * s, 0, az * s], color, MADE.steel);
    face(b, [at(x0, y0, -1), at(x1, y1, -1), at(x1, y1, 1), at(x0, y0, 1)], [0, -1, 0], color, MADE.steel);
  });
}

// ---- masonry ----

/** A quad that looks towards `out`, whichever way round its corners are given */
function face(b, p, out, color, made, vary) {
  const [u, v] = [1, 3].map((k) => p[k].map((c, i) => c - p[0][i]));
  const away = (u[1] * v[2] - u[2] * v[1]) * out[0] + (u[2] * v[0] - u[0] * v[2]) * out[1] + (u[0] * v[1] - u[1] * v[0]) * out[2] < 0;
  b.quad(...(away ? [...p].reverse() : p), color, made, vary);
}

/** The outline of an arch, [across, up]… from where it springs on the left. sharp 1 is round, 2 as pointed as most Gothic ones */
function vault(wide, spring, sharp = 1, parts = 5) {
  const [r, c] = [(wide / 2) * sharp, (wide / 2) * (sharp - 1)];
  const half = count(parts + 1, (i) => mix(PI, acos(-c / r), i / parts)).map((a) => [c + r * cos(a), spring + r * sin(a)]);
  return [...half, ...half.slice(0, -1).reverse().map(([u, v]) => [-u, v])];
}

/**
 * A wall with an archway through it. at(across, up, side) says where that is on its front, side 0, or its back, 1.
 * The way in stands on `foot`; null if other walls are there to be seen inside, and only the vault is needed
 */
function archway(b, at, [left, right, low, high], arch, foot, color, made = MADE.stone) {
  const [first, last] = [arch[0], arch[arch.length - 1]];
  const toward = (p, q) => q.map((v, i) => v - p[i]);
  for (const side of [0, 1]) {
    const out = toward(at(0, high, 1 - side), at(0, high, side));
    const put = (u0, v0, u1, v1) => face(b, [at(u0, v0, side), at(u1, v1, side), at(u1, high, side), at(u0, high, side)], out, color, made);
    put(left, low, first[0], low);
    put(last[0], low, right, low);
    arch.slice(1).forEach((q, i) => put(...arch[i], ...q));
  }
  const way = foot === null ? arch : [[first[0], foot], ...arch, [last[0], foot]];
  way.slice(1).forEach((q, i) => {
    const p = way[i];
    face(b, [at(...p, 0), at(...q, 0), at(...q, 1), at(...p, 1)], toward(at((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, 0), at(0, first[1] - 1, 0)), color, made);
  });
}

/** Block upon block, by what they measure at each height: [y, x from, x to, z from, z to]… Their color may be a function of it */
function stack(b, rings, color, made = MADE.stone, lid = true) {
  b.part++;
  const corner = ([y, x0, x1, z0, z1], k) => [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]][k % 4];
  const out = [[0, 0, 1], [1, 0, 0], [0, 0, -1], [-1, 0, 0]];
  const hue = typeof color === 'function' ? color : () => color;
  rings.slice(1).forEach((top, i) => {
    const under = rings[i];
    const ledge = top[0] === under[0] && [0, top[2] - top[1] < under[2] - under[1] ? 1 : -1, 0];
    for (let k = 0; k < 4; k++) face(b, [corner(under, k), corner(under, k + 1), corner(top, k + 1), corner(top, k)], ledge || out[k], hue((under[0] + top[0]) / 2), made);
  });
  const last = rings[rings.length - 1];
  if (lid) face(b, count(4, (k) => corner(last, k)), [0, 1, 0], hue(last[0]), made);
}

// ---- cables ----

/**
 * Main cables over two towers, and what hangs from them.
 *   towers   [z, how high the cable is there] of both, the northern one first
 *   low      how high it is halfway
 *   ends     [z, y] where it comes down on the far side of each
 *   at       how far to the side. [x, x] if it's further in or out at the towers than below
 *   hang     metres from one hanger to the next, which go down to height(z), so `thick`. `twin` ropes are so far apart
 *   step     and from one bend of the cable to the next
 *   idle     nothing hangs from the outer parts, which then are all but straight
 *   lamps    metres from one of the lamps on it to the next, and their color
 */
function cables(b, { towers: [n, s], low, ends: [north, south], at, radius, hang, step = hang, height, twin = 0, color, rope = color, thick = 0.18, idle = false, made = MADE.steel, lamps }) {
  const sag = (n[1] + s[1]) / 2 - low;
  const spans = [[n, s, sag], ...[[north, n], [s, south]].map(([p, q]) => [p, q, idle ? 0.5 : sag * ((q[0] - p[0]) / (s[0] - n[0])) ** 2])];
  const fine = 0.18 / thick; // the shader knows only one thickness
  for (const x of at) {
    const [foot, top] = [x].flat().length > 1 ? x : [x, x];
    spans.forEach(([p, q, deep], i) => {
      const point = (t) => { const y = mix(p[1], q[1], t) - 4 * deep * t * (1 - t); return [mix(foot, top, max(0, (y - low) / sag)), y, mix(p[0], q[0], t)]; };
      const long = q[0] - p[0];
      const parts = round(long / step);
      const line = count(parts + 1, (k) => point(k / parts));
      b.tube(line.filter((_, k) => k % 2 === 0 || k === parts), radius, color, made, 7);
      if (lamps) for (const n of [round(long / lamps[0])]) for (let k = 1; k < n; k++) { const [u, v, w] = point(k / n); b.bulb([u, v + radius + 0.4, w], [0.7, 0.8, 0.7], lamps[1], 1); }
      if (i && idle) return;
      const [size, gap] = [long / parts, long / parts / round(step / hang)];
      for (const side of twin ? [-0.5, 0.5] : [0]) {
        for (let k = 0; k < parts; k++) {
          const [a, c, u] = [line[k], line[k + 1], k * size + side * twin * 0.5];
          const [y0, y1, r] = [height(a[2]), height(c[2]), side * twin];
          b.quad([foot + r, y0, a[2]], [foot + r, y1, c[2]], [c[0] + r, c[1], c[2]], [a[0] + r, a[1], a[2]], rope, MADE.ropes, (gap * fine) / 10,
            [[u, 0], [u + size, 0], [u + size, c[1] - y1], [u, a[1] - y0]].map((v) => v.map((m) => m * fine)));
        }
      }
    });
  }
}

// ---- on the deck ----

/** Railings: bars one can see through, and a rail on top */
function rail(b, line, right, up, high, color, gap = 0.4) {
  sweep(b, line, [[right, up], [right, up + high]], color, MADE.ropes, { vary: gap / 10 });
  sweep(b, line, [[right, up + high - 0.14], [right, up + high]], color, MADE.paint);
  sweep(b, line, [[right + 0.09, up + high], [right - 0.09, up + high]], color, MADE.paint);
}

/** Do something every so many metres along stations. The road's own pools of light are 46 m apart, the first after 23 */
function along(line, work, every = 46, from = every / 2) {
  for (let s = from; s < line[line.length - 1].s; s += every) work(between(line, s));
}

/** A street lamp at a station: its post stands so far to the right, its arm reaches so far on */
function lamp(b, p, right, up, reach, color, high = 7.6) {
  stand(b, p, right, up, () => {
    strut(b, [0, 0, 0], [0, high - 0.8, 0], 0.24, color);
    strut(b, [0, high - 0.9, 0], [reach * 0.75, high + 0.3, 0], 0.2, color);
    strut(b, [reach * 0.6, high + 0.35, 0], [reach * 1.15, high + 0.35, 0], 0.7, color, 0.2);
    b.bulb([reach, high, 0], [1.1, 0.5, 0.7], AMBER, 4);
  });
}

/** A flag that flies to the right, by where it's tied on. Its fields: [from, to, from, to, color], in parts of it along and up */
function flag(b, [x, y, z], long, high, fields) {
  fields.forEach(([u0, u1, v0, v1, color], k) => {
    for (const s of k ? [-0.04, 0.04] : [0]) {
      const at = (u, v) => [x + u * long, y + v * high - 0.1 * u * long, z + 0.5 * sin(u * 7 + v) * u + s * k];
      b.skin(count(2, (j) => count(9, (i) => at(mix(u0, u1, i / 8), j ? v1 : v0))), color);
    }
  });
}

const STRIPES = [[0, 1, 0, 1, [0.6, 0.58, 0.55]], ...count(4, (i) => [0, 1, i / 3.5, (i + 0.5) / 3.5, [0.4, 0.02, 0.03]]), [0, 0.42, 0.46, 1, [0.012, 0.016, 0.09]]];

// ---- entries ----

const turned = (turn, [x, z]) => [x * cos(turn * DEG) - z * sin(turn * DEG), -x * sin(turn * DEG) - z * cos(turn * DEG)];
/** An entry whose places are given as [x, z] */
const bridge = ({ turn = 0, clear = [], deck = [], ...rest }) => ({
  reach: 20, ...rest, turn, clear: clear.map(([x, z, r]) => [...turned(turn, [x, z]), r]), deck: deck.map((p) => turned(turn, p)),
});

// ---- the Golden Gate Bridge ----

const RED = [0.37, 0.066, 0.031];
const SIDE = 13.72;

/** An outline made of rectangles about one middle, each given by half its size [x, z], from the slimmest to the widest */
function stepped(sizes) {
  const quarter = sizes.flatMap(([x, z], i) => (sizes[i + 1] ? [[x, z], [x, sizes[i + 1][1]]] : [[x, z]]));
  const back = [...quarter].reverse();
  return [...quarter, ...back.map(([x, z]) => [x, -z]), ...quarter.map(([x, z]) => [-x, -z]), ...back.map(([x, z]) => [-x, z])];
}

/** Legs of square cells a metre wide, fewer and fewer of them the higher one gets, and fluted struts between */
function goldenGateTower(b) {
  const legs = [
    [13, 21, [[2.8, 7.9], [3.9, 5], [4.9, 2.9]]], [21, 74, [[1.75, 7.1], [2.8, 3.9], [3.85, 1.9]]], [74, 122, [[1.75, 6], [2.8, 3.9], [3.85, 1.9]]],
    [122, 161, [[1.75, 4.95], [2.8, 2.9], [3.85, 1.9]]], [161, 193, [[1.75, 4.95], [2.8, 1.9]]], [193, 222.5, [[1.75, 3.85]]],
  ];
  for (const x of [-SIDE, SIDE]) {
    b.at(x, 0, 0, 0, () => {
      for (const [from, to, sizes] of legs) b.prism(stepped(sizes), from, to, RED, MADE.steel);
      b.box(0, 222.5, 0, 4.6, 0.5, 8.6, RED, MADE.steel);
      b.prism([[-1.4, -3], [1.4, -3], [1.4, 3], [-1.4, 3]], 223, 225.6, RED, MADE.steel, { taper: 0.6 });
      b.box(0, 225.6, 0, 1.3, 2.2, 1.3, RED, MADE.steel);
      b.bulb([0, 228.4, 0], [1.2, 1.4, 1.2], WARNING, 3);
    });
  }
  // From where to where, how many ridges, how far in the legs reach, and what steps down into the corners: [wide, deep]
  const corner = [[4.5, 1], [2.6, 2.2], [1.2, 4.4], [0.5, 7.6]];
  const struts = [[106.2, 119.4, 9, 3.85, [[5.2, 0.5], [2.5, 2.6], [1, 8.5], [0.5, 14.4]]], [147, 158.6, 10, 3.85, corner], [180.7, 190.8, 12, 2.8, corner], [211.4, 221.3, 14, 1.75, corner]];
  for (const [low, high, ridges, leg, steps] of struts) {
    const [half, tall] = [SIDE - leg, high - low];
    b.box(0, low, 0, 2 * half + 2, tall, 3.6, RED, MADE.steel);
    for (const [y, h] of [[low, tall * 0.24], [high - tall * 0.13, tall * 0.13]]) b.box(0, y, 0, 2 * half + 1.6, h, 4.4, RED, MADE.steel);
    const [y0, y1, w] = [low + tall * 0.28, high - tall * 0.17, (2 * half - 2.4) / ridges];
    for (const s of [-1, 1]) {
      for (let i = 0; i < ridges; i++) {
        const [x, m] = [(i - ridges / 2) * w, (i - ridges / 2 + 0.5) * w];
        const at = (px, y, out) => [px, y, s * (out ? 2.5 : 1.78)];
        for (const e of [x, x + w]) b.quad(at(e, y0), at(m, y0 + 0.7, 1), at(m, y1 - 0.7, 1), at(e, y1), RED, MADE.steel);
        for (const [y, d] of [[y0, 0.7], [y1, -0.7]]) b.quad(at(x, y), at(x + w, y), at(m, y + d, 1), at(m, y + d, 1), RED, MADE.steel);
      }
      steps.forEach(([wide, deep], i) => b.box(s * (half - wide / 2 + 0.2), low - deep, 0, wide + 0.4, deep + 0.1, 3.9 - i * 0.7, RED, MADE.steel));
      if (high < 200) [[3.4, 0.6], [1.3, 2]].forEach(([wide, up], i) => b.box(s * (half - wide / 2 + 0.2), high - 0.1, 0, wide + 0.4, up + 0.1, 3.4 - i * 0.7, RED, MADE.steel));
    }
  }
  // Below the road they're braced more plainly
  for (const y of [25, 50.5]) b.box(0, y - 1.2, 0, 2 * SIDE - 6, 2.4, 2.6, RED, MADE.steel);
  for (const [y0, y1] of [[25, 50.5], [50.5, 72]]) for (const s of [-1, 1]) b.bar([-s * 10.4, y0, 0], [s * 10.4, y1, 0], 1.9, RED, MADE.steel, 2.2);
  const pier = [[21, 4], [18.5, 10.2], [8.8, 10.2], [8.8, 9.2]];
  b.prism([...pier, ...[...pier].reverse().map(([x, z]) => [-x, z]), ...pier.map(([x, z]) => [-x, -z]), ...[...pier].reverse().map(([x, z]) => [x, -z])], -8, 13.4, CONCRETE, MADE.concrete, { taper: 0.93 });
}

/** A pier on either side of the road at z, stepped back towards its top. x: from where to where, wide: where it's broader below */
function goldenGatePier(b, z, ground, road, [inner, outer], d, wide = 4.5) {
  for (const s of [-1, 1]) {
    const slab = (x0, x1, half, y0, y1, taper) => b.prism([[s * x0, z - half], [s * x1, z - half], [s * x1, z + half], [s * x0, z + half]], y0, y1, CONCRETE, MADE.concrete, { taper });
    slab(wide, outer + 0.3, d * 0.78, ground, road - 9.6, 0.95);
    slab(inner, outer, d / 2, road - 10, road + 6);
    slab(inner + 0.7, outer - 0.5, d * 0.33, road + 6, road + 9.4);
  }
  b.box(0, road - 15, z, 2 * wide + 1, 5, d, CONCRETE, MADE.concrete);
}

/** The arch that the bridge makes over Fort Point, which stood in its way */
function fortPointArch(b, z0, z1, height) {
  const at = (x, from, rise) => count(14, (i) => [x, from + rise * (1 - (i / 6.5 - 1) ** 2), mix(z0, z1, i / 13)]);
  const [low, high] = [-SIDE, SIDE].map((x) => [at(x, 13, 38.5), at(x, 23, 32.5)]).reduce((all, pair) => all.map((a, i) => [...a, pair[i]]), [[], []]);
  for (const k of [0, 1]) {
    for (const chord of [low[k], high[k]]) for (let i = 0; i < 13; i++) b.bar(chord[i], chord[i + 1], 0.9, RED, MADE.steel);
    web(b, low[k], high[k], RED, { post: 0.5, brace: 0.6 });
    web(b, high[k], high[k].map(([x, , z]) => [x, height(z) - 8.5, z]), RED, { post: 0.6, brace: 0.35, kind: 'X' });
  }
  for (const [left, right] of [low, high]) {
    left.forEach((p, i) => {
      strut(b, p, right[i], 0.6, RED);
      if (i % 2 && i < 12) { strut(b, p, right[i + 1], 0.5, RED); strut(b, left[i + 1], right[i], 0.5, RED); }
    });
  }
}

/** That fort: brick, three storeys of guns round a yard, and a small lighthouse on its roof */
function fortPoint(b) {
  const wall = [[51, 997], [55, 998], [58.7, 1005], [57.7, 1009], [48.4, 1014], [48.1, 1035.6], [-14.8, 1070.3], [-18.3, 1068], [-17.3, 1026.7], [-26.5, 1021], [-27.8, 1016.8], [-23.6, 1010.1], [-19, 1009.1], [-10.1, 1015], [26, 995.3], [30.8, 995], [41.8, 1002]];
  const yard = [[28, 1004.7], [3.3, 1018.2], [-8.3, 1036.8], [-8.6, 1050], [-5.7, 1051.9], [38.4, 1027.6], [39.2, 1024.4], [34.7, 1016.6]];
  b.prism([...wall, wall[0], yard[0], ...yard.slice(1).reverse(), yard[0]], -3, 18.5, BRICK, MADE.stone);
  wall.forEach((p, i) => {
    const q = wall[(i + 1) % wall.length];
    const [long, n] = [hypot(q[0] - p[0], q[1] - p[1]), floor(hypot(q[0] - p[0], q[1] - p[1]) / 6.5)];
    const [ux, uz] = [(q[0] - p[0]) / long, (q[1] - p[1]) / long];
    for (let k = 0; k < n; k++) {
      for (const y of [6.6, 10.6, 14.6]) {
        const at = (d, up) => [p[0] + ux * d + uz * 0.07, y + up, p[1] + uz * d - ux * 0.07];
        const mid = ((k + 0.5) * long) / n;
        b.quad(at(mid + 0.6, 0), at(mid - 0.6, 0), at(mid - 0.6, 1.5), at(mid + 0.6, 1.5), DARK, MADE.paint);
      }
    }
  });
  b.at(-2.5, 18.5, 1028, 0, () => {
    b.lathe([[1.9, -15], [1.9, 3], [0.6, 3], [0.6, 7.4], [1.7, 7.8], [1.7, 8], [0.9, 8]], WHITE, MADE.paint, 10);
    b.lathe([[0.9, 8], [0.9, 9.7], [1.1, 9.8], [0, 11]], DARK, MADE.metal, 10);
    for (let a = 0; a < 6; a++) strut(b, [1.8 * cos(a), 3, 1.8 * sin(a)], [1.2 * cos(a), 7.7, 1.2 * sin(a)], 0.14, WHITE);
  });
}

function goldenGate(b) {
  const TOWER = 641;
  const height = through([[-1475, 74.5], [-1447, 73.4], [-1400, 71.3], [-1200, 71], [-990, 72], [-TOWER, 73.9], [0, 77.6], [TOWER, 73.3], [985, 69], [1200, 65], [1304, 61], [1345, 59], [1385, 55.5]]);
  const [south, north] = [course([0, 1171], 180, [[188, -43], [60, 0]]).reverse(), course([0, -1197], 0, [[237, -44], [60, 0]])];
  const line = stations([...south, ...north], height);

  // The road, with pavements that go round the outside of the towers' legs
  b.road(line.map((p) => on(p, 0, 0.05)), 19.2, { lanes: 6 });
  sweep(b, line, [[-13.3, 0.25], [-13.3, -0.5], [13.3, -0.5], [13.3, 0.25]], RED);
  block(b, line, -0.2, 0.2, 0, 0.8, [0.3, 0.29, 0.26], MADE.paint);
  for (const s of [-1, 1]) {
    block(b, line, s * 11.5 - 1.8, s * 11.5 + 1.8, -0.1, 0.25, PAVED, MADE.concrete);
    block(b, line, s * 9.7 - 0.15, s * 9.7 + 0.15, 0, 0.75, RED);
    rail(b, line, s * 13.2, 0.25, 1.2, RED);
    along(line, (p) => lamp(b, p, s * 12.8, 0.25, -s * 2.7, RED));
  }
  const truss = { at: SIDE, top: -0.85, deep: 7.62, panel: 7.62, color: RED };
  for (const [from, to] of [[1091, 990], [980, TOWER + 7.2], [TOWER - 7.2, 7.2 - TOWER], [-TOWER - 7.2, -985]]) stiffen(b, [[0, from], [0, to]], height, truss);
  cables(b, {
    towers: [[-TOWER, 224.5], [TOWER, 224.5]], low: 81.5, ends: [[-986, 74.5], [982, 71]], at: [-SIDE, SIDE], radius: 0.47, hang: 15.24, height, twin: 0.6, color: RED,
  });
  for (const z of [-TOWER, TOWER]) {
    b.at(0, 0, z, 0, () => goldenGateTower(b));
    for (const s of [-1, 1]) {
      const way = [[13.3, 10.8], [17.6, 9.8], [20.4, 6.8], [21.4, 2.4], [21.4, -2.4], [20.4, -6.8], [17.6, -9.8], [13.3, -10.8]].map(([x, d]) => [s * x, z + d]);
      b.prism(way, height(z) - 0.6, height(z) + 0.2, RED, MADE.steel, { lid: false });
      b.prism(way, height(z) + 0.2, height(z) + 0.25, PAVED, MADE.concrete);
      rail(b, stations(way, () => height(z)), 0, 0.25, 1.2, RED);
    }
  }
  // The southern one stands in the open sea, inside a wall that keeps ships off
  const oval = count(33, (i) => [(i / 16 - 0.5) * PI].map((a) => [36.5 * sign(cos(a)) * abs(cos(a)) ** 0.71, 638.5 + 23.8 * sign(sin(a)) * abs(sin(a)) ** 0.71])[0]);
  block(b, stations(oval, () => 0), 0, 3, -8, 4.6, CONCRETE, MADE.concrete);

  // South of it: two pairs of piers with an arch between them, the anchorage, and a viaduct on that
  goldenGatePier(b, 985.3, -6, height(985), [13.4, 17.6], 9.4);
  goldenGatePier(b, 1095.8, 0, height(1096), [13.4, 17.6], 9.4);
  fortPointArch(b, 1090.5, 991, height);
  fortPoint(b);
  for (const x of [-SIDE, SIDE]) b.tube([[x, 70, 985], [x, 36, 1096]], 0.5, RED, MADE.steel, 7);
  b.prism([[13, 1100], [13, 1182], [-35, 1182], [-17, 1100]], -2, 31.5, CONCRETE, MADE.concrete);
  const inner = { ...truss, at: 9.5, out: 13.2 };
  const viaduct = (way, legs, w = 19) => {
    stiffen(b, way, height, inner);
    for (const [s, ground, storeys] of legs) along(stations(way, height), (p) => stand(b, p, 0, 0, () => trestle(b, w, 12, ground - p.y, -8.9, storeys, RED)), 1e4, s);
  };
  const [first, last] = [south.filter(([, z]) => z < 1318), north.filter(([, z]) => z > -1404)];
  viaduct([...first, [0, 1101]].reverse(), [[40, 31, 2], [94, 26, 2], [148, 34, 1]]);
  // And north: the other anchorage, a great block, and a longer viaduct
  goldenGatePier(b, -990.3, 14, height(-990), [13.4, 17.6], 9.4);
  goldenGatePier(b, -1089.3, 4, height(-1089), [15.6, 22.6], 9, 10);
  block(b, stations([[0, -985], [0, -1016]], height), -14.2, 14.2, -62, -0.6, CONCRETE, MADE.concrete);
  block(b, stations([[0, -1016], [0, -1086]], height), -20, 20, -66, -0.6, CONCRETE, MADE.concrete);
  viaduct([[0, -1094], ...last], [[63, 10, 4], [129, 12, 4], [195, 16, 4], [261, 32, 2]]);
  for (const end of [south.filter(([, z]) => z > 1303).reverse(), north.filter(([, z]) => z < -1396)]) block(b, stations(end, height), -13, 13, -16, -0.6, CONCRETE, MADE.concrete);
}

// ---- the Sydney Harbour Bridge ----

const GREY = [0.085, 0.088, 0.09];
const GRANITE = [0.34, 0.305, 0.25];
const PALE = [0.46, 0.42, 0.35];
const TIES = [0.11, 0.08, 0.06];

/** One of its four pylons: sx to which side of the road, sz to which end. A track, a lane and the footways go through an arch in it */
function sydneyPylon(b, sx, sz) {
  // It leans inwards on all sides: from where to where it reaches at some height, across the bridge and along it
  const size = (y, less = 0) => [11.5 + 0.052 * y + less, 31.7 - 0.054 * y - less, 263.8 + 0.1155 * y + less, 296.5 - 0.02 * y - less];
  const ring = (y, less) => { const [x0, x1, z0, z1] = size(y, less).map((v, i) => v * (i < 2 ? sx : sz)); return [y, min(x0, x1), max(x0, x1), min(z0, z1), max(z0, z1)]; };
  stack(b, [ring(-6), ring(51)], GRANITE);
  stack(b, [ring(65), ring(74.5), ring(74.5, 0.4), ring(82, 0.5)], GRANITE);
  stack(b, [ring(82, 0.7), ring(84.4, 0.8), ring(84.4, 1), ring(86.8, 1)], PALE);
  b.box(sx * 21.5, 86.8, sz * 284, 5.4, 2.2, 16, GREY, MADE.metal);
  const [mid, half] = [21.5, 283];
  const within = (v, low, high) => min(high, max(low, v));
  const ends = (u, v, side, proud = 0) => { const [x0, x1, z0, z1] = size(v, -proud); return [sx * within(mid + u, x0, x1), v, sz * (side ? z1 : z0)]; };
  const outer = (u, v, side, proud = 0) => { const [, x1, z0, z1] = size(v, -proud); return [sx * (side ? mid + 4.8 : x1), v, sz * within(half + u, z0, z1)]; };
  const inner = (u, v, side) => { const [x0, , z0, z1] = size(v); return [sx * (side ? mid - 4.8 : x0), v, sz * within(half + u, z0, z1)]; };
  archway(b, ends, [-20, 20, 51, 65], vault(9.6, 58.6, 1, 6), null, GRANITE);
  for (const at of [outer, inner]) archway(b, at, [-20, 20, 51, 65], vault(4.4, 59, 1, 4), 53.4, GRANITE);
  // Slits, and bands of smooth stone
  const patch = (at, side, u0, u1, v0, v1, color, made) => {
    const [p, q] = [at(0, v0, side, 1), at(0, v0, side)];
    face(b, [at(u0, v0, side, 0.07), at(u1, v0, side, 0.07), at(u1, v1, side, 0.07), at(u0, v1, side, 0.07)], p.map((v, i) => v - q[i]), color, made);
  };
  for (const side of [0, 1]) {
    patch(ends, side, -0.4, 0.4, 67.6, 73.4, DARK, MADE.paint);
    for (const [u0, u1] of [[-20, -4.8], [4.8, 20]]) patch(ends, side, u0, u1, 57.8, 59.4, PALE, MADE.stone);
    patch(ends, side, -20, 20, 74.5, 75.3, PALE, MADE.stone);
  }
  for (const [u, w, v0, v1] of [[0, 0.8, 67.6, 73.2], [-4.6, 0.3, 64, 74], [4.6, 0.3, 64, 74], [-1.5, 0.6, 38, 43.6], [1.5, 0.6, 38, 43.6], [0, 2.8, 79.4, 80.3]]) patch(outer, 0, u - w / 2, u + w / 2, v0, v1, DARK, MADE.paint);
  for (const [u0, u1] of [[-20, -2.2], [2.2, 20]]) patch(outer, 0, u0, u1, 57.8, 59.4, PALE, MADE.stone);
  patch(outer, 0, -20, 20, 74.5, 75.3, PALE, MADE.stone);
  patch(outer, 0, -2.2, 2.2, 46.4, 50.2, PALE, MADE.concrete);
  b.box(sx * 29.5, 52.1, sz * half, 2, 1.2, 6.8, PALE, MADE.stone);
  for (const d of [-2.6, 2.6]) b.box(sx * 29.4, 50.3, sz * half + d, 1.5, 1.9, 0.9, PALE, MADE.stone);
  rail(b, stations([[sx * 30.4, sz * half - 3.3], [sx * 30.4, sz * half + 3.3]], () => 53.3), 0, 0, 1.1, DARK);
}

/** Its arch: two trusses 30 m apart, 28 panels long. `road` tells how high the deck is, which hangs from it */
function sydneyArch(b, road) {
  const [PANEL, SIDES] = [17.96, [-15, 15]];
  const UPPER = [134, 133.4, 132.1, 130.3, 127.9, 124.9, 121, 116, 110.1, 103.6, 96.4, 88.2, 80.1, 72.7, 66]; // from the middle
  const z = (i) => (i - 14) * PANEL;
  const chord = (x, y) => count(29, (i) => [x, y(i), z(i)]);
  const low = SIDES.map((x) => chord(x, (i) => 9 + 106.7 * (1 - (i / 14 - 1) ** 2)));
  const high = SIDES.map((x) => chord(x, (i) => UPPER[abs(i - 14)] - 1.1));
  const off = ([x, y, z], dx, dy) => [x + dx, y + dy, z];
  SIDES.forEach((x, k) => {
    for (let i = 0; i <= 28; i++) {
      const [p, q] = [low[k][i], high[k][i]];
      b.bar(p, q, 2.4, GREY, MADE.steel, 1);
      if (p[1] > road(p[2]) + 2) strut(b, off(p, 0, -1), [x, road(p[2]) - 1, p[2]], 0.5, GREY, 0.9);
      if (i === 28) break;
      b.bar(p, low[k][i + 1], 3, GREY, MADE.steel, 2.5);
      b.bar(q, high[k][i + 1], 3, GREY, MADE.steel, 2.2);
      // Its diagonals rise away from the middle, in pairs
      const [from, to] = i < 14 ? [low[k][i + 1], q] : [p, high[k][i + 1]];
      for (const d of [-1.15, 1.15]) strut(b, off(from, d, 0), off(to, d, 0), 0.5, GREY, 0.95);
      // One can climb it: there are steps and rails on top
      for (const d of [-1.45, 1.45]) {
        const [a, c] = [off(q, d, 1.1), off(high[k][i + 1], d, 1.1)];
        b.quad(a, c, off(c, 0, 1.1), off(a, 0, 1.1), GREY, MADE.ropes, 0.06, [[i * PANEL, 0], [(i + 1) * PANEL, 0], [(i + 1) * PANEL, 1.1], [i * PANEL, 1.1]]);
      }
    }
    strut(b, [x, 134, -6], [x, 148, -6], 0.25, GREY);
    flag(b, [x, 143, -6], 8.4, 4.6, FLAGS[k]);
    b.bulb([x, 136.2, 4], [1.4, 1.4, 1.4], WARNING, 3);
  });
  // What keeps the two apart, above and below, is all lace. It leaves out the panel where the road comes through
  for (const [left, right] of [low, high]) {
    for (let i = 0; i <= 28; i++) {
      strut(b, left[i], right[i], 1.4, GREY, 1.6, MADE.lattice);
      const through = left === low[0] && (i === 3 || i === 24);
      if (i < 28 && !through) for (const [p, q] of [[left[i], right[i + 1]], [right[i], left[i + 1]]]) strut(b, p, q, 1.4, GREY, 1.4, MADE.lattice);
    }
  }
}

const FLAGS = [
  [[0, 1, 0, 0.5, [0.45, 0.01, 0.01]], [0, 1, 0.5, 1, [0.01, 0.01, 0.01]], [0.36, 0.64, 0.27, 0.73, [0.7, 0.4, 0.01]]],
  [[0, 1, 0, 1, NAVY], [0, 0.5, 0.5, 1, [0.4, 0.08, 0.1]]],
];

function sydney(b) {
  const height = through([[-672, 41.3], [-594, 43], [-480, 46.8], [-400, 49], [-300, 51.7], [0, 57], [300, 51.7], [350, 50.4], [560, 44.9], [700, 41.4], [770, 40.4], [858, 41.6]]);
  const line = stations([[0, 858], ...[346, 329, 312].map((z) => [0, z]), ...course([0, -296], 0, [[333, -46], [66, 0]])], height);
  const at = (z) => till(line, z);
  // Past the pylons all moves together: main span, approaches
  const beside = (a, c) => stations(line.map((p) => on(p, mix(a, c, min(1, max(0, (abs(p.z) - 296) / 50))))).map(([x, , z]) => [x, z]), height);
  const paved = (way) => way.map((p) => on(p, 0, 0.05));
  b.road(paved(beside(0.1, -0.2)), 18, { lanes: 6, lane: 3, left: true });
  for (const [a, c] of [[10.9, 11], [18.2, 14.5]]) b.road(paved(beside(a, c)).reverse(), 3.4, { lanes: 1, left: true });
  for (const [a, c] of [[-19, -16.4], [-12.3, -12.4]]) {
    const track = beside(a, c);
    sweep(b, track, [[1.6, 0.06], [-1.6, 0.06]], TIES, MADE.timber);
    for (const x of [-0.72, 0.72]) sweep(b, track, [[x + 0.05, 0.24], [x - 0.05, 0.24]], [0.25, 0.24, 0.23], MADE.metal);
  }
  for (const s of [-1, 1]) {
    const foot = beside(s * 22.7, s * 18.9);
    block(b, foot, -1.5, 1.5, 0, 0.2, PAVED, MADE.concrete);
    rail(b, foot, s * 1.55, 0.2, 1.2, GREY, 0.3);
    sweep(b, foot, [[s * 1.6, 1.4], [s * 1.6, 3.2]], GREY, MADE.ropes, { vary: 0.24 });
    sweep(b, foot, [[s * 1.6, 3.15], [s * 1.6, 3.22]], GREY);
  }
  for (const [a, c] of [[-9.6, -9.8], [13.2, 12.9]]) sweep(b, beside(a, c), [[0, 0], [0, 0.9]], CONCRETE, MADE.concrete);

  // Under it: girders from side to side, at every hanger, and beams between them
  const [main, south, north] = [cut(line, at(300), at(-300)), cut(line, 0, at(300)), cut(line, at(-300), line[line.length - 1].s)];
  for (const [part, half] of [[south, 20.7], [main, 24.4], [north, 20.7]]) block(b, part, -half, half, -1.2, 0, GREY);
  for (const x of [-19, -12.3, -7.5, -2.5, 2.5, 7.5, 12.3, 19]) sweep(b, main, [[x, -1.2], [x, -2.9]], GREY);
  for (const p of stations([[0, 14 * 17.96], [0, -14 * 17.96]], height, 17.96)) {
    girder(b, p, 24.4, 15, -1.2, 3.8, 0.7, GREY);
    for (const s of [-1, 1]) {
      const y = 7.8;
      strut(b, on(p, s * 15 - 6.5, y), on(p, s * 15 + 5, y), 0.3, GREY, 0.5);
      for (const x of [s * 15 - 6, s * 15 + 4.6]) b.bulb(on(p, x, y - 0.4), [1.1, 0.5, 0.7], AMBER, 4);
    }
  }
  sydneyArch(b, height);

  // At each end two pylons, a wall between them, and what the arch rests on
  for (const sz of [-1, 1]) {
    for (const sx of [-1, 1]) {
      sydneyPylon(b, sx, sz);
      const foot = (y, x, z0, z1) => [y, sx * 15 - x, sx * 15 + x, min(sz * z0, sz * z1), max(sz * z0, sz * z1)];
      stack(b, [foot(-6, 4.4, 248, 266), foot(6, 3.8, 249.5, 266), foot(12, 3, 255, 266)], CONCRETE, MADE.concrete);
    }
    const wall = (y, x, z) => [y, -x, x, min(sz * 288, sz * z), max(sz * 288, sz * z)];
    stack(b, [wall(-6, 20.4, 312), wall(28.6, 19.6, 310.5)], GRANITE);
    stack(b, [wall(28.6, 20.1, 311), wall(31.8, 20.1, 311)], PALE);
  }
  // The approaches stand on trusses as long as there's room under them
  const [last, end] = [at(561), at(-311) + 118];
  for (const [part, piers] of [[cut(line, last, at(312)), [at(499), at(437), at(374)]], [cut(line, at(-311), end), [at(-311) + 60]]]) {
    const way = part.map(({ x, z }) => [x, z]);
    stiffen(b, way, height, { at: 12.5, top: -5, deep: 14.4, panel: 10.8, color: GREY, chord: 0.9, floor: 0, brace: 0.7 });
    for (const p of stations(way, height, 10.8)) girder(b, p, 20.7, 12.5, -1.2, 3.8, 0.7, GREY, 0.5);
    for (const s of piers) {
      stand(b, between(line, s), 0, 0, () => {
        for (const x of [-12.5, 12.5]) stack(b, [[-60, x - 4, x + 4, -5, 5], [-22, x - 2.8, x + 2.8, -3.6, 3.6], [-22, x - 3.2, x + 3.2, -4, 4], [-20, x - 3.2, x + 3.2, -4, 4]], GRANITE);
      });
    }
  }
  for (const part of [cut(line, 0, last), cut(line, end, line[line.length - 1].s)]) {
    block(b, part, -20.4, 20.4, -30, -1.2, GRANITE, MADE.stone);
    along(part.map((p) => ({ ...p, s: p.s - part[0].s })), (p) => { for (const s of [-1, 1]) lamp(b, p, s * 17.2, 0, -s * 5, GREY, 9); });
  }
}

// ---- the Brooklyn Bridge ----

const TAN = [0.30, 0.215, 0.15];
const BUFF = [0.40, 0.335, 0.26];
const SMOOTH = [0.50, 0.43, 0.34];
const BOARDS = [0.13, 0.095, 0.07];
const SILVER = [0.42, 0.41, 0.38];
const COLD = [0.85, 0.92, 1];

/** Its towers are stepped: how much further than under the cornice they reach at each height, to the front and to the sides */
const STEPS = [
  [-6, 2.65, 1.1], [3.7, 2.65, 1.1], [6, 2.25, 0.8], [18.1, 2.25, 0.8], [20.1, 1.8, 0.5], [32.1, 1.75, 0.5], [35.6, 2.25, 1], [36.1, 2.75, 1.5], [37, 2.75, 1.5], [37, 2.45, 1.2],
  [38.7, 2.45, 1.2], [38.7, 0.85, 0.4], [43.5, 0.85, 0.4], [45.8, 0.5, 0.3], [63, 0.35, 0.3], [64.8, 0, 0], [78.7, 0, 0], [78.7, 0.25, 0.3], [80, 0.25, 0.3], [80, 0.05, 0.1],
  [82.6, 0.85, 0.7], [82.6, 1.35, 1], [83.7, 1.35, 1], [83.7, 1.95, 1.25], [84.9, 1.95, 1.25],
];

function brooklynTower(b) {
  const stone = (y) => ((y > 34 && y < 38.7) || y > 78.7 ? SMOOTH : BUFF);
  const steps = (work, some = STEPS) => stack(b, some.map(([y, front, side]) => [y, ...work(front, side)]), stone);
  // Three piers, the outer ones shaped like a cross
  steps((f, s) => [-1.75 - s, 1.75 + s, -6.35 - f, 6.35 + f], STEPS.filter(([y, f]) => y < 33 || f < 1 || y > 40));
  for (const side of [-1, 1]) {
    const from = (x0, x1) => (side > 0 ? [x0, x1] : [-x1, -x0]);
    steps((f, s) => [...from(13.9 - s, 17.8 + s), -6.35 - f, 6.35 + f]);
    steps((f, s) => [...from(17, 19.5 + 0.7 * f), -2.3 - s, 2.3 + s]);
  }
  // Between them a wall, with two pointed gateways over the road
  const wall = (rings) => stack(b, rings.map(([y, d]) => [y, -17, 17, -d, d]), stone);
  wall([[-6, 5.1], [3.7, 5.1], [6, 4.8], [18.1, 4.8], [20.1, 4.5], [36, 4.5]]);
  wall([[78.7, 3.4], [78.7, 3.65], [80, 3.65], [80, 3.45], [82.6, 3.45], [82.6, 3.9], [83.7, 3.9], [83.7, 4.2], [84.8, 4.2]]);
  const [arch, ring] = [vault(10.29, 61.7, 2.725), vault(13.3, 61.7, 2.335)];
  for (const side of [-1, 1]) {
    const at = (u, v, back, proud = 0) => [side * (7.42 + u), v, (back ? -1 : 1) * (3.7 - 0.007 * (v - 36) + proud)];
    archway(b, at, [-7.42, 10, 36, 78.7], arch, 36, BUFF);
    for (const back of [0, 1]) {
      arch.slice(1).forEach((q, i) => face(b, [at(...arch[i], back, 0.08), at(...q, back, 0.08), at(...ring[i + 1], back, 0.08), at(...ring[i], back, 0.08)], [0, 0, back ? -1 : 1], SMOOTH, MADE.stone));
      b.box(side * 7.42, 73.4, (back ? -1 : 1) * 3.5, 1.9, 2.9, 0.9, SMOOTH, MADE.stone);
    }
    b.box(side * 12.8, 61.3, 0, 1, 0.7, 7.5, SMOOTH, MADE.stone);
  }
  b.box(0, 61.3, 0, 5.1, 0.7, 7.5, SMOOTH, MADE.stone);
  strut(b, [0, 84.9, 0], [0, 96, 0], 0.2, WHITE);
  flag(b, [0, 92.2, 0], 6.1, 3.5, STRIPES);
}

/** Masonry that carries a road, `half` as wide as that and closed at the sides but for dark arches, where there's room for them above the ground */
function arcade(b, line, half, ground, color) {
  block(b, line, -half, half, -30, -1, color, MADE.stone);
  const arch = vault(3.5, -6.3, 1, 3);
  along(line, (p) => {
    const foot = ground(p.z) - p.y;
    if (foot > -8) return;
    for (const s of [-1, 1]) {
      stand(b, p, s * (half + 0.07), 0, () => {
        const dark = ([u0, v0], [u1, v1]) => face(b, [[0, v0, u0], [0, v0, -u0], [0, v1, -u1], [0, v1, u1]], [s, 0, 0], DARK, MADE.paint);
        [[-1.75, foot - 1], ...arch.slice(0, 4)].forEach((q, i, all) => i && dark(all[i - 1], q));
      });
    }
  }, 5, 2.5);
}

function brooklyn(b) {
  const [TOWER, SHORE] = [243.15, 526.6];
  const height = through([
    [-1045, 10.05], [-990, 12], [-885, 15.6], [-566, 26.3], [-SHORE, 27.5], [-418, 31.5], [-326, 35.1], [-TOWER, 37.4], [-150, 40.7], [0, 42.7],
    [150, 40.7], [TOWER, 37.4], [326, 35.1], [418, 31.5], [SHORE, 27.5], [566, 26.5], [700, 24], [800, 22.2], [840, 21.4], [870, 21],
  ]);
  const ground = through([[-1045, 9.9], [-900, 7], [-775, 3.5], [-675, 3.5], [-625, 5], [-566, 4.2], [566, 8.5], [625, 10.4], [700, 12.9], [750, 15], [785, 18], [870, 21]]);
  const line = stations([...course([0, 735], 180, [[60, -5.7], [75, 0]]).reverse(), [0, SHORE], [0, -SHORE], [0, -600], [0.4, -1045]], height);
  const at = (z) => till(line, z);
  const [approach, main, exit] = [cut(line, 0, at(SHORE)), cut(line, at(SHORE), at(-SHORE)), cut(line, at(-SHORE), line[line.length - 1].s)];

  // Two roads, between and beside trusses that are finer than any before them
  for (const s of [-1, 1]) {
    const way = line.map((p) => on(p, s * 7.55, 0.05));
    b.road(s > 0 ? way : way.reverse(), 9, { lanes: 3, lane: 3, oneway: true });
    block(b, main, s > 0 ? 2.5 : -12.95, s > 0 ? 12.95 : -2.5, -0.35, 0, TAN);
    for (const x of [s * 2.75, s * 12.25]) {
      for (const [y, h] of [[-1.4, 0.5], [1.7, 0.3], [4.05, 0.4]]) beam(b, main, x, y, 0.5, h, TAN);
      sweep(b, main, [[x, 1.7], [x, 4]], TAN, MADE.lattice, { vary: 0.2286 });
      sweep(b, main, [[x, -1.4], [x, 1.7]], TAN, MADE.lattice, { vary: 0.155 });
      sweep(b, main, [[x + 0.12, -1.4], [x + 0.12, 4]], TAN, MADE.ropes, { vary: 0.2286 });
    }
    for (const p of [approach, exit]) {
      block(b, p, s * 13.7 - 0.45, s * 13.7 + 0.45, -1, 1.1, SMOOTH, MADE.stone);
      along(p, (q) => lamp(b, q, s * 13.6, 1, -s * 3.4, TAN));
    }
    along(main, (p) => lamp(b, p, s * 12.25, 1.7, -s * 2.4, TAN, 3.6));
  }
  for (const p of stations([[0, SHORE], [0, -SHORE]], height, 4.572)) {
    strut(b, on(p, -12.9, -0.9), on(p, 12.9, -0.9), 0, TAN, 1.1);
    for (const s of [-1, 1]) strut(b, on(p, s * 2.75, 4), on(p, s * 12.25, 4), 0.3, TAN, 0.35);
  }

  // One walks above them, and round the middle of each tower
  const rise = through([[-1000, 0.4], [-600, 1.2], [-535, 1.5], [-485, 3.3], [-280, 3.3], [-259, 4.6], [-228, 4.6], [-207, 3.3], [207, 3.3], [228, 4.6], [259, 4.6], [280, 3.3], [485, 3.3], [535, 1.5], [600, 1.2], [840, 0.4]]);
  const bends = [600, 566, 535, 510, 485, 280, 270, 259, 228, 217, 207];
  const walk = stations([...line.filter(({ z }) => z > 700).map(({ x, z }) => [x, z]), ...bends.map((z) => [0, z]), ...bends.map((z) => [0, -z]).reverse(), [0.4, -1000]], (z) => height(z) + rise(z));
  block(b, walk, -2, 2, -0.3, 0, BOARDS, MADE.timber);
  for (const s of [-1, 1]) {
    sweep(b, walk, [[s * 2, 0], [s * 2, 1.15]], TAN, MADE.lattice, { vary: 0.03 });
    sweep(b, walk, [[s * 2 - 0.07, 1.15], [s * 2 + 0.07, 1.15]], TAN, MADE.paint);
  }
  along(cut(walk, till(walk, SHORE), till(walk, -SHORE)), (p) => {
    const s = round(p.s / 46) % 2 ? 1 : -1;
    stand(b, p, s * 2.6, 0, () => {
      strut(b, [0, -1, 0], [0, 4.6, 0], 0.2, TAN);
      b.bulb([0, 5, 0], [0.5, 0.6, 0.5], AMBER, 2);
      b.prism([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]], 5.3, 5.7, TAN, MADE.metal, { taper: 0.4 });
    });
  });

  cables(b, {
    towers: [[-TOWER, 84], [TOWER, 84]], low: 43.3, ends: [[-SHORE, 27.2], [SHORE, 27.2]], at: [[-13.4, -15.7], [-2.3, -0.85], [2.3, 0.85], [13.4, 15.7]],
    radius: 0.21, hang: 2.286, step: 9.144, thick: 0.05, height, color: SILVER, lamps: [16, COLD],
  });
  for (const tower of [-TOWER, TOWER]) {
    b.at(0, 0, tower, 0, () => brooklynTower(b));
    const deck = height(tower) + 4.6;
    b.prism([[-6, -15], [6, -15], [6, 15], [-6, 15], [-6, -15], [-2, -8.2], [-2, 8.2], [2, 8.2], [2, -8.2], [-2, -8.2]].map(([x, z]) => [x, z + tower]), deck - 0.3, deck, BOARDS, MADE.timber);
    for (const s of [-1, 1]) sweep(b, stations([[2, 15], [6, 15], [6, -15], [2, -15]].map(([x, z]) => [s * x, tower + z]), () => deck), [[0, 0], [0, 1.15]], TAN, MADE.lattice, { vary: 0.03 });
    // And stays fan out from its top, which nobody would need, if Roebling had trusted anyone's wire
    for (const s of [-1, 1]) {
      for (const [foot, top] of [[-13.4, -15.6], [-2.3, -0.9], [2.3, 0.9], [13.4, 15.6]]) {
        for (let k = 1; k <= 25; k++) { const z = tower + s * (6.6 + 4.572 * k); strut(b, [top, 80.7, tower + s * 7], [foot, height(z), z], 0.28, SILVER, 0.28, MADE.ropes); }
      }
    }
  }

  // The anchorages, and arcades down to the ground, but for where streets go through
  for (const [end, whole, streets] of [[1, approach, [[632, 600], [767, 750]]], [-1, exit, [[-602, -632], [-846, -860], [-928, -956]]]]) {
    block(b, whole, -14, 14, -1, 0, BUFF, MADE.stone);
    const when = (z) => till(whole, z) - whole[0].s;
    const part = whole.map((p) => ({ ...p, s: p.s - whole[0].s }));
    const cuts = [end > 0 ? 0 : when(-566), ...streets.flat().map(when), end > 0 ? when(566) : part[part.length - 1].s];
    for (let i = 0; i < cuts.length; i += 2) arcade(b, cut(part, cuts[i], cuts[i + 1]), 14, ground, BUFF);
    const top = height(end * 545);
    b.box(0, -2, end * 546.3, 28.8, top + 1, 39.4, BUFF, MADE.stone);
    for (const s of [-1, 1]) {
      for (const [z, y] of [[529, height(529)], [551.5, height(551.5)], [564, height(564)]]) {
        b.box(s * 14.9, -2, end * z, 3.4, y + 3.6, 3.6, BUFF, MADE.stone);
        b.box(s * 14.9, y + 1.6, end * z, 4, 0.7, 4.2, SMOOTH, MADE.stone);
      }
    }
  }
}

export const BRIDGES = [
  bridge({
    name: 'the Golden Gate Bridge', lat: 37.819747, lon: -122.478328, turn: -5.3, reach: 24, flood: [1, 0.95, 0.7, 0.3],
    clear: [[-20.7, 638, 45], [-20.1, -645, 45], [-5.5, 1028, 6]], deck: [[-22.5, 990], [-20, -640]], wide: 32, build: goldenGate,
  }),
  bridge({
    name: 'the Sydney Harbour Bridge', lat: -33.852287, lon: 151.210675, turn: 27.4, reach: 22, flood: [1, 0.84, 0.58, 0.32],
    clear: [[0, -283, 42], [0, 283, 42]], deck: [[-31, -262], [-31, 212]], wide: 108, build: sydney,
  }),
  bridge({
    name: 'the Brooklyn Bridge', lat: 40.705686, lon: -73.996345, turn: -43.65, reach: 26, flood: [1, 0.86, 0.66, 0.42],
    clear: [[0, -243, 24], [0, 243, 24]], deck: [[0, -318], [0, 229]], wide: 30, build: brooklyn,
  }),
];
