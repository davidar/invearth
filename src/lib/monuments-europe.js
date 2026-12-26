import { MADE } from './builder.js';

/** What everybody knows of Europe. See landmarks.js for what an entry says */

const QUARTER = Math.PI / 2;
const { sqrt, sin, cos, min, max, abs, hypot, round, ceil } = Math;
const mix = (a, b, t) => a + (b - a) * t;
const along = (p, q, t) => p.map((v, i) => mix(v, q[i], t));
/** The same on all four sides: a side is worked on as if it faced +z */
const sides = (b, work) => { for (let i = 0; i < 4; i++) b.at(0, 0, 0, i * QUARTER, () => work(i)); };
/** A line through points [x, y, …] as a function of x, one for each of the others */
const through = (points) => points[0].slice(1).map((_, k) => (x) => {
  let i = 1;
  while (i < points.length - 1 && points[i][0] < x) i++;
  const [p, q] = [points[i - 1], points[i]];
  return mix(p[k + 1], q[k + 1], (x - p[0]) / (q[0] - p[0]));
});

/** Rings of as many points each, one above the other and joined by flat faces. Anticlockwise from above */
function loft(b, rings, color, made = 0, vary) {
  b.part++;
  for (let j = 0; j + 1 < rings.length; j++) {
    const [low, high] = [rings[j], rings[j + 1]];
    for (let i = 0, n = low.length; i < n; i++) b.quad(low[i], low[(i + 1) % n], high[(i + 1) % n], high[i], color, made, vary);
  }
}
const square = (x, y, z, w, d = w) => [[x - w / 2, y, z + d / 2], [x + w / 2, y, z + d / 2], [x + w / 2, y, z - d / 2], [x - w / 2, y, z - d / 2]];

/** A flat bar from p to q in a wall that faces `out` */
function flat(b, p, q, wide, out, color, made = MADE.steel) {
  const f = q.map((v, i) => v - p[i]);
  const s = [out[1] * f[2] - out[2] * f[1], out[2] * f[0] - out[0] * f[2], out[0] * f[1] - out[1] * f[0]];
  const half = wide / 2 / hypot(...s);
  const at = (o, side) => o.map((v, i) => v + s[i] * half * side);
  b.quad(at(p, -1), at(q, -1), at(q, 1), at(p, 1), color, made);
}

/** A box of lacework from p to q in a wall that faces `out` */
function girder(b, p, q, wide, deep, out, color) {
  const f = q.map((v, i) => v - p[i]);
  const len = hypot(...f);
  let s = [out[1] * f[2] - out[2] * f[1], out[2] * f[0] - out[0] * f[2], out[0] * f[1] - out[1] * f[0]];
  s = s.map((v) => v / hypot(...s));
  const o = [f[1] * s[2] - f[2] * s[1], f[2] * s[0] - f[0] * s[2], f[0] * s[1] - f[1] * s[0]].map((v) => v / len);
  const at = (from, i, j) => from.map((v, k) => v + (s[k] * i * wide + o[k] * j * deep) / 2);
  const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]];
  for (let i = 0; i < 4; i++) {
    const [a, c] = [corners[i], corners[(i + 1) % 4]];
    const across = i % 2 ? deep : wide;
    const u = max(1, round(len / across)) * across; // whole crossings, and its own edges are the bars along it
    b.quad(at(p, ...a), at(q, ...a), at(q, ...c), at(p, ...c), color, MADE.lattice, across / 10, [[0, -0.08], [u, -0.08], [u, across + 0.08], [0, across + 0.08]]);
  }
}

/** Bars that cross each other between two heights of a wall, from its left edge to its right. on(x, y, out) is where a point of the wall is */
function crossed(b, on, [y0, l0, r0], [y1, l1, r1], step, wide, color) {
  const rise = y1 - y0;
  for (const way of [1, -1]) {
    for (let c = l0 - rise + (step - ((r0 - l0) % step)) / 2; c < r0 + rise; c += step) {
      // x = c + way t rise: from where it enters to where it leaves
      let [from, to] = [0, 1];
      for (const [e0, e1, side] of [[l0, l1, 1], [r0, r1, -1]]) {
        const [a, d] = [(c - e0) * side, (c + way * rise - e1) * side];
        if (a < 0 && d < 0) to = -1;
        else if (a < 0) from = max(from, a / (a - d));
        else if (d < 0) to = min(to, a / (a - d));
      }
      if (to - from < 0.12) continue;
      const at = (t) => on(c + way * t * rise, y0 + t * rise, way * 0.05);
      flat(b, at(from), at(to), wide, [0, 0, 1], color);
    }
  }
}

/** A part of a wall with an opening in it that ends in a round arch, or one more or less pointed. on(x, y, out) as above */
function opening(b, on, [x0, x1, y0, y1], [o0, o1, sill, spring], color, made, { deep = 0, steps = 6, point = 0, inside = color } = {}) {
  const arc = head((o1 - o0) / 2, point, steps).map(([x, y]) => [(o0 + o1) / 2 + x, spring + y]);
  const face = (l, r_, low, high) => { if (r_ - l > 0.01) b.quad(on(l, low[0], 0), on(r_, low[1], 0), on(r_, high, 0), on(l, high, 0), color, made); };
  face(x0, o0, [y0, y0], y1);
  face(o1, x1, [y0, y0], y1);
  if (sill > y0 + 0.01) face(o0, o1, [y0, y0], sill);
  for (let i = 0; i + 1 < arc.length; i++) face(arc[i][0], arc[i + 1][0], [arc[i][1], arc[i + 1][1]], y1);
  if (!deep) return;
  const edge = [[o1, sill], ...arc.slice().reverse(), [o0, sill]];
  for (let i = 0; i + 1 < edge.length; i++) b.quad(on(...edge[i], 0), on(...edge[i], -deep), on(...edge[i + 1], -deep), on(...edge[i + 1], 0), inside, made);
}

// ---- what towers, churches and palaces are made of ----
// Walls are always worked on as if they faced +z, at z = 0, with x = 0 in their middle

const GLASS = [0.020, 0.024, 0.030];
/** Different for each i, and always the same */
const luck = (i) => abs(sin(i * 12.9898 + 4.1) * 43758.5453) % 1;
/** The same n times in a circle */
const around = (b, n, r, work, turn = 0) => { for (let i = 0; i < n; i++) { const a = turn + (i / n) * 2 * Math.PI; b.at(r * sin(a), 0, r * cos(a), a, () => work(i)); } };
/** The walls along points [x, z], anticlockwise from above: which one, and how wide it is. open: the last isn't joined to the first */
const faces = (b, points, work, open = false) => points.slice(0, open ? -1 : undefined).forEach(([x, z], i) => { const [u, v] = points[(i + 1) % points.length]; b.at((x + u) / 2, 0, (z + v) / 2, Math.atan2(z - v, u - x), () => work(i, hypot(u - x, v - z))); });
/** The four of [left, right, back, front], beginning in front */
const walls = (b, [x0, x1, z0, z1], work) => faces(b, [[x0, z1], [x1, z1], [x1, z0], [x0, z0]], work);

/** A shaft with n flat sides, one of them to the front, along an outline of [how far out its sides are, height] */
function shaft(b, x, z, n, outline, color, made = MADE.stone) {
  const turn = Math.PI / n;
  loft(b, outline.map(([r, y]) => Array.from({ length: n }, (_, i) => { const a = (2 * i - 1) * turn; return [x + (r / cos(turn)) * sin(a), y, z + (r / cos(turn)) * cos(a)]; })), color, made);
}
/** A square post with a pointed cap, `high` altogether */
const pinnacle = (b, x, y, z, wide, high, color, post = 0.4) => shaft(b, x, z, 4, [[wide / 2, y], [wide / 2, y + high * post], [0.04, y + high]], color);

/** The head of a window or a door: points from its left to its right. point: 0 round, 1 as pointed as it's wide, null flat */
const head = (half, point, steps = 6) => (point === null ? [[-half, 0], [half, 0]] : Array.from({ length: steps + 1 }, (_, i) => {
  const [x, r] = [-half * cos((i / steps) * Math.PI), half * (1 + point)];
  return [x, sqrt(max(r * r - (abs(x) + r - half) ** 2, 0))];
}));
/** A window of several lights, its foot at x, y: dark glass a little in front of the wall, and bars over it */
function pane(b, x, y, wide, high, { z = 0.06, point = null, lights = 1, across = 0, bar = 0.2, color, lit = false, steps = 4, fill = GLASS, made = lit ? MADE.lamp : MADE.window } = {}) {
  const top = head(wide / 2, point, steps);
  const spring = y + high - max(...top.map((p) => p[1]));
  b.part++;
  b.quad([x - wide / 2, y, z], [x + wide / 2, y, z], [x + wide / 2, spring, z], [x - wide / 2, spring, z], fill, made);
  if (point !== null) for (let i = 0; i < steps; i++) b.quad([x + top[i][0], spring, z], [x + top[i + 1][0], spring, z], [x + top[i + 1][0], spring + top[i + 1][1], z], [x + top[i][0], spring + top[i][1], z], fill, made);
  for (let i = 1; i < lights; i++) { const u = x + (i / lights - 0.5) * wide; b.quad([u - bar / 2, y, z + 0.1], [u + bar / 2, y, z + 0.1], [u + bar / 2, y + high * 0.96, z + 0.1], [u - bar / 2, y + high * 0.96, z + 0.1], color, MADE.stone); }
  for (let i = 1; i <= across; i++) { const v = mix(y, spring, i / (across + (point === null ? 1 : 0))); b.quad([x - wide / 2, v - bar / 2, z + 0.12], [x + wide / 2, v - bar / 2, z + 0.12], [x + wide / 2, v + bar / 2, z + 0.12], [x - wide / 2, v + bar / 2, z + 0.12], color, MADE.stone); }
}
/** A moulding along a wall */
function ledge(b, wide, y, tall, out, color, made = MADE.stone) {
  const [w, z] = [wide / 2 + out, out];
  b.quad([-w, y, z], [w, y, z], [w, y + tall, z], [-w, y + tall, z], color, made);
  b.quad([-w, y + tall, z], [w, y + tall, z], [w, y + tall, 0], [-w, y + tall, 0], color, made);
  b.quad([-w, y, 0], [w, y, 0], [w, y, z], [-w, y, z], color, made);
}
/** A post against a wall, without a back */
function rib(b, x, y0, y1, wide, out, color, made = MADE.stone) {
  const [l, r] = [x - wide / 2, x + wide / 2];
  b.quad([l, y0, out], [r, y0, out], [r, y1, out], [l, y1, out], color, made);
  b.quad([r, y0, out], [r, y0, 0], [r, y1, 0], [r, y1, out], color, made);
  b.quad([l, y0, 0], [l, y0, out], [l, y1, out], [l, y1, 0], color, made);
  b.quad([l, y1, out], [r, y1, out], [r, y1, 0], [l, y1, 0], color, made);
}
/** A roof over [left, right, back, front] with its ridge the long way. hip: how far from the ends that begins; with 0 the ends are walls */
function roof(b, [x0, x1, z0, z1], y, rise, color, { hip = 0, wall = color, made = MADE.roof } = {}) {
  const long = x1 - x0 > z1 - z0;
  const low = [[x0, z1], [x1, z1], [x1, z0], [x0, z0]];
  const high = low.map(([x, z]) => (long ? [x + (x === x0 ? hip : -hip), y + rise, (z0 + z1) / 2] : [(x0 + x1) / 2, y + rise, z + (z === z0 ? hip : -hip)]));
  b.part++;
  for (let i = 0; i < 4; i++) {
    const [p, q, end] = [low[i], low[(i + 1) % 4], long === (i % 2 === 1) && !hip];
    b.quad([p[0], y, p[1]], [q[0], y, q[1]], high[(i + 1) % 4], high[i], end ? wall : color, end ? MADE.stone : made);
  }
}

/** A wall or a moulding along points [x, z], anticlockwise from above, with a profile of [how far out, height] */
function run(b, points, profile, color, { made = MADE.stone, open = false, vary } = {}) {
  const n = points.length;
  const normal = (i) => { const [p, q] = [points[(i + n) % n], points[(i + n + 1) % n]]; const d = hypot(q[0] - p[0], q[1] - p[1]); return [(p[1] - q[1]) / d, (q[0] - p[0]) / d]; };
  const out = points.map((_, i) => {
    let [u, v] = [normal(i - 1), normal(i)];
    if (open && i === 0) u = v;
    if (open && i === n - 1) v = u;
    return u.map((c, k) => (c + v[k]) / (1 + u[0] * v[0] + u[1] * v[1])); // where the two meet
  });
  b.part++;
  const at = (i, [o, y]) => [points[i][0] + out[i][0] * o, y, points[i][1] + out[i][1] * o];
  for (let i = 0; i < n - (open ? 1 : 0); i++) for (let k = 0; k + 1 < profile.length; k++) {
    const j = (i + 1) % n;
    b.quad(at(i, profile[k]), at(j, profile[k]), at(j, profile[k + 1]), at(i, profile[k + 1]), color, made, vary);
  }
}
/** The same in a wall: a moulding along points [x, y] in it, anticlockwise as one sees them, with a profile of [how far outside of that line, how far out of the wall] */
function trim(b, points, profile, color, options) {
  const wall = b.matrix;
  b.matrix = wall.clone().multiply(wall.clone().makeRotationX(QUARTER));
  run(b, points.map(([x, y]) => [x, -y]), profile, color, options);
  b.matrix = wall;
}
/** The line round an opening, from its right foot over the top to its left one */
const archway = (x, half, foot, spring, point = 0, steps = 6) => {
  const top = head(half, point, steps).reverse().map(([u, v]) => [x + u, spring + v]);
  return foot < spring ? [[x + half, foot], ...top, [x - half, foot]] : top;
};
const circle = (r, n, x = 0, z = 0) => Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * Math.PI; return [x + r * sin(a), z + r * cos(a)]; });

/** A column with its foot and its capital, r thick at the bottom */
const column = (b, x, z, y0, y1, r, color, { n = 8, cap = 2.2, made = MADE.stone } = {}) => b.at(x, 0, z, 0, () => b.lathe([[1.35 * r, y0], [1.35 * r, y0 + 0.4 * r], [r, y0 + 0.8 * r], [0.86 * r, y1 - cap * r], [1.35 * r, y1 - 0.4 * r], [1.35 * r, y1]], color, made, n));
/** Half of one, flat, against a wall */
function pilaster(b, x, y0, y1, wide, out, color) {
  for (const [w, z, low, high] of [[wide / 2, out, y0, y1 - wide], [wide * 0.62, out * 1.5, y1 - wide, y1]]) {
    b.quad([x - w, low, z], [x + w, low, z], [x + w, high, z], [x - w, high, z], color, MADE.stone);
    b.quad([x + w, low, z], [x + w, low, 0], [x + w, high, 0], [x + w, high, z], color, MADE.stone);
    b.quad([x - w, low, 0], [x - w, low, z], [x - w, high, z], [x - w, high, 0], color, MADE.stone);
  }
}
/** Balusters, or anything else that stands side by side along points [x, z] */
const bars = (b, points, y0, y1, gap, color, open) => faces(b, points, (_, wide) => b.quad([-wide / 2, y0, 0], [wide / 2, y0, 0], [wide / 2, y1, 0], [-wide / 2, y1, 0], color, MADE.ropes, gap / 10, [[0, y0], [wide, y0], [wide, y1], [0, y1]]), open);
function balustrade(b, points, y, tall, color, open) {
  run(b, points, [[0.12, y], [0.12, y + 0.3], [-0.12, y + 0.3]], color, { open });
  bars(b, points, y + 0.3, y + tall - 0.25, 0.36, color, open);
  run(b, points, [[-0.15, y + tall - 0.25], [0.18, y + tall - 0.25], [0.18, y + tall], [-0.18, y + tall], [-0.18, y + tall - 0.25]], color, { open });
}
/** A gable `wide` at its foot and `rise` high, over columns or a window. Its frame comes out as far as z, its field lies `deep` behind that, and `back` metres of roof behind it */
function gable(b, wide, y, rise, z, { frame = 0.8, deep = 0.5, back = 1, color, field = color }) {
  const half = wide / 2;
  b.part++;
  b.quad([-half, y, z - deep], [half, y, z - deep], [0, y + rise, z - deep], [0, y + rise, z - deep], field, MADE.stone);
  const across = ([y0, z0], [y1, z1]) => b.quad([-half, y0, z0], [half, y0, z0], [half, y1, z1], [-half, y1, z1], color, MADE.stone);
  across([y - frame * 0.6, z - deep], [y - frame * 0.6, z]);
  across([y - frame * 0.6, z], [y, z]);
  across([y, z], [y, z - deep]);
  for (const s of [-1, 1]) {
    const q = (...p) => { const at = p.map(([t, up, d]) => [s * half * (1 - t), y + rise * t + up, d]); b.quad(...(s > 0 ? at : at.reverse()), color, MADE.stone); };
    q([0, 0, z], [0, frame, z], [1, frame, z], [1, 0, z]);
    q([0, 0, z - deep], [0, 0, z], [1, 0, z], [1, 0, z - deep]);
    q([0, frame, z], [0, frame, z - back], [1, frame, z - back], [1, frame, z]);
  }
}
/** Somebody in stone */
const statue = (b, x, y, z, high, color, made = MADE.stone) => b.at(x, y, z, 0, () => b.lathe([[0.15, 0], [0.115, 0.42], [0.145, 0.7], [0.125, 0.81], [0.045, 0.86], [0.068, 0.93], [0.01, 1]].map(([r, h]) => [r * high, h * high]), color, made, 5));

// People and horses whose limbs one can tell apart: from p to q, so thick. x and y are in the plane of a wall, z comes out of it
const limb = (p, q, r) => ({ p, q, r });
/** arms: where they point, radians from straight up towards +x; wings: how long */
function person(x, y, h, { lean = 0, arms = [-2.7, 2.7], z = 0, stride = 0.1, wings = 0 } = {}) {
  const at = (u, v, w = 0) => [x + (u + lean * v) * h, y + v * h, z + w * h];
  const reach = (side, turn, far, up, r) => { const p = at(side * 0.1, up); return limb(p, [p[0] + far * h * sin(turn), p[1] + far * h * cos(turn), p[2]], r * h); };
  return [
    limb(at(-stride, 0), at(-0.03, 0.5), 0.075 * h), limb(at(stride, 0), at(0.03, 0.5), 0.075 * h), limb(at(0, 0.5), at(0, 0.74), 0.12 * h), limb(at(0, 0.91), at(0, 0.93), 0.068 * h),
    reach(-1, arms[0], 0.38, 0.78, 0.045), reach(1, arms[1], 0.38, 0.78, 0.045), ...(wings ? [reach(-1, -0.5, wings, 0.72, 0.13), reach(1, 0.5, wings, 0.72, 0.13)] : []),
  ];
}
/** h: up to its ears. way: 1 if it looks towards +x. rear: how far it gets up */
function horse(x, y, h, { way = 1, z = 0, rear = 0 } = {}) {
  const at = (u, v, w = 0) => { const c = (u + 0.3) * sin(rear); return [x + way * h * (u * cos(rear) - (v - 0.45) * sin(rear) * 0.6), y + h * (v + max(c, 0)), z + w * h]; };
  return [limb(at(-0.32, 0.58), at(0.26, 0.6), 0.14 * h), limb(at(0.3, 0.64), at(0.46, 0.9), 0.085 * h), limb(at(0.46, 0.92), at(0.66, 0.8), 0.055 * h), limb(at(-0.44, 0.6), at(-0.56, 0.3), 0.04 * h),
    ...[-0.08, 0.08].flatMap((w) => [limb(at(-0.36 + w, 0, w), at(-0.34, 0.5, w), 0.045 * h), limb(at(0.26 - w * 1.5, rear ? 0.2 : 0, w), at(0.24, 0.5, w), 0.045 * h)])];
}
/** They stand there */
const model = (b, limbs, color, made = MADE.stone, sides = 6) => limbs.forEach(({ p, q, r }) => {
  const d = p.map((v, i) => ((q[i] - v) * r * 0.9) / (hypot(...p.map((w, k) => w - q[k])) || 1));
  b.tube([p.map((v, i) => v - d[i]), p, q, q.map((v, i) => v + d[i])], (t) => (t < 0.01 || t > 0.99 ? r * 0.3 : r), color, made, sides);
});
/** Or come out of a wall: every point of it lies as far in front as the limb there is round. The wall itself isn't drawn */
function relief(b, [x0, x1, y0, y1], cell, limbs, color) {
  const [m, n] = [round((x1 - x0) / cell), round((y1 - y0) / cell)];
  const depth = (x, y) => limbs.reduce((far, { p, q, r }) => {
    const [u, v] = [q[0] - p[0], q[1] - p[1]];
    const t = min(max(((x - p[0]) * u + (y - p[1]) * v) / (u * u + v * v || 1), 0), 1);
    const d = r * r - (x - p[0] - t * u) ** 2 - (y - p[1] - t * v) ** 2;
    return d > 0 ? max(far, mix(p[2], q[2], t) + sqrt(d)) : far;
  }, -0.1);
  const at = Array.from({ length: n + 1 }, (_, j) => Array.from({ length: m + 1 }, (_, i) => { const [x, y] = [mix(x0, x1, i / m), mix(y0, y1, j / n)]; return [x, y, depth(x, y)]; }));
  const vary = (++b.part * 0.618) % 1;
  const seen = new Map();
  const vertex = (i, j) => {
    if (!seen.has(j * m * 2 + i)) {
      const [w, e, d, u] = [at[j][max(i - 1, 0)], at[j][min(i + 1, m)], at[max(j - 1, 0)][i], at[min(j + 1, n)][i]];
      seen.set(j * m * 2 + i, b.vertex(at[j][i], [(w[2] - e[2]) / (e[0] - w[0]), (d[2] - u[2]) / (u[1] - d[1]), 1], color, MADE.stone, vary));
    }
    return seen.get(j * m * 2 + i);
  };
  for (let j = 0; j < n; j++) for (let i = 0; i < m; i++) if (max(at[j][i][2], at[j][i + 1][2], at[j + 1][i][2], at[j + 1][i + 1][2]) > 0) {
    const [k, l, o, q] = [vertex(i, j), vertex(i + 1, j), vertex(i + 1, j + 1), vertex(i, j + 1)];
    b.index.push(k, l, o, k, o, q);
  }
}
/** A battle, or a triumph */
const battle = (wide, high, seed, length = round(wide / high / 0.42)) => Array.from({ length }, (_, i) => {
  const [u, v, w] = [luck(seed + i), luck(seed + i * 5 + 2), luck(seed + i * 7 + 3)];
  const x = ((i + 0.5) / length - 0.5) * wide * 0.92;
  const way = u < 0.5 ? -1 : 1;
  return i % 3 === 1 ? [...horse(x, 0.02 * high, high * 0.74, { way, rear: v * 0.5 }), ...person(x - way * high * 0.1, high * 0.36, high * 0.6, { z: 0.12, stride: 0.16, lean: way * 0.12, arms: [way * (0.6 + w), way * 2.2] })]
    : [person(x, 0, high * (0.62 + 0.18 * v), { lean: (w - 0.5) * 0.5, stride: 0.12 + 0.1 * u, z: 0.1 * w, arms: [-2.8 + 2.2 * v, 0.7 + 2 * u] }), person(x + high * 0.24, high * 0.12, high * 0.6, { z: -0.05, lean: (u - 0.5) * 0.4, arms: [-2.4, 2.4 - 1.6 * w] })].flat();
}).flat();

/** People carved out of a wall, about `step` metres apart, as rough as they look from below */
function carving(b, wide, y0, y1, step, out, color) {
  const n = round(wide / step);
  b.part++;
  for (let i = 0; i < n; i++) {
    const [u, v] = [luck(i + wide), luck(i * 3 + y0)];
    const [x, w, h, d] = [((i + 0.5) / n - 0.5) * wide + (u - 0.5) * step * 0.3, (wide / n) * (0.34 + 0.2 * v), (y1 - y0) * (0.74 + 0.26 * u), out * (0.55 + 0.45 * v)];
    const rows = [[0.85, 0.8, 0], [1, 1, 0.76], [0.5, 0.6, 0.85], [0.42, 0.6, 1]].map(([r, z, t]) => [[x - w * r, y0 + h * t, 0], [x, y0 + h * t, d * z], [x + w * r, y0 + h * t, 0]]);
    for (let k = 0; k < 3; k++) for (const j of [0, 1]) b.quad(rows[k][j], rows[k][j + 1], rows[k + 1][j + 1], rows[k + 1][j], color, MADE.stone);
  }
}
/** A shield, or the middle of a rose: round, and rising out of a wall */
function boss(b, x, y, r, out, color, made = MADE.stone, n = 8) {
  const at = (f, i, z) => [x + r * f * sin((i / n) * 2 * Math.PI), y + r * f * cos((i / n) * 2 * Math.PI), z];
  b.part++;
  for (let i = 0; i < n; i++) for (const [f, z, g, h] of [[1, 0, 0.7, out * 0.8], [0.7, out * 0.8, 0, out]]) b.quad(at(f, i + 1, z), at(f, i, z), at(g, i, h), at(g, i + 1, h), color, made);
}

/** How pointed an arch has to be to rise so high over half its width */
const pointed = (half, rise) => ((rise / half) ** 2 - 1) / 2;
/** A Gothic doorway: arches one inside the other into the depth of the wall, a carved field over two doors, and saints on both sides */
function portal(b, x, half, spring, rise, color, { rings = 4, deep = 3, doors = [0.055, 0.022, 0.015] } = {}) {
  const point = pointed(half, rise);
  const step = (half * 0.42) / rings;
  const inner = half - step * rings;
  trim(b, archway(x, half, -2, spring, point, 8), Array.from({ length: rings * 2 + 1 }, (_, i) => [-step * (i >> 1), (-deep * ((i + 1) >> 1)) / rings]), color, { open: true });
  b.at(x, 0, -deep, 0, () => {
    const p = (half * (1 + point) - step * rings) / inner - 1;
    pane(b, 0, -2, 2 * inner, spring + 2 + inner * sqrt(1 + 2 * p), { point: p, steps: 6, fill: color, made: MADE.stone });
    for (const [w, y0, y1] of [[1.9, spring - 0.6, spring + 0.8], [1.6, spring + 1, spring + 2.2], [0.9, spring + 2.4, spring + 4.2]]) b.at(0, 0, 0.1, 0, () => carving(b, w * inner, y0, y1, 0.8, 0.4, color));
    for (const s of [-1, 1]) b.quad([s * inner * 0.52 - inner * 0.4, 0, 0.15], [s * inner * 0.52 + inner * 0.4, 0, 0.15], [s * inner * 0.52 + inner * 0.4, spring - 0.8, 0.15], [s * inner * 0.52 - inner * 0.4, spring - 0.8, 0.15], doors, MADE.timber);
  });
  for (const s of [-1, 1]) for (let i = 0; i < rings; i++) statue(b, x + s * (half - step * (i + 0.4)), 1.7, (-deep * (i + 0.55)) / rings, 2.7, color);
}
/** A round window with n petals */
function rose(b, x, y, r, n, color, z = 0.1) {
  b.at(x, 0, z, 0, () => {
    disc(b, y, 0, r, 0, GLASS, MADE.window, 24);
    for (const [r0, r1] of [[0.96, 1.04], [0.54, 0.59], [0.15, 0.21]]) disc(b, y, r * r0, r * r1, 0.14, color, MADE.stone, 24);
    for (let i = 0; i < n; i++) stroke(b, y, (i / n) * 12, r * 0.2, r * 0.56, r * 0.03, r * 0.04, 0.1, color, 0, MADE.stone);
    const at = (i, f) => [r * f * sin((i / n) * Math.PI), y + r * f * cos((i / n) * Math.PI), 0.1];
    for (let i = 0; i < 2 * n; i++) {
      stroke(b, y, (i / n) * 6, r * 0.56, r * 0.86, r * 0.035, r * 0.035, 0.1, color, 0, MADE.stone);
      for (const d of [0, 1]) flat(b, at(i + d, 0.84), at(i + 0.5, 0.95), r * 0.035, [0, 0, 1], color, MADE.stone);
    }
  });
}
/** Slender columns that carry pointed arches, from x0 to x1 */
function arcade(b, x0, x1, y0, y1, n, r, color, { point = 0.5, sides = 5 } = {}) {
  const step = (x1 - x0) / n;
  for (let i = 0; i <= n; i++) {
    const x = x0 + i * step;
    if (r) b.at(x, 0, 0, 0, () => b.lathe([[1.6 * r, y0], [r, y0 + r], [r, y1 - step * 0.95], [1.7 * r, y1 - step * 0.75]], color, MADE.stone, sides));
    if (i < n) opening(b, (u, v, out) => [u, v, out], [x, x + step, y1 - step * 0.8, y1], [x + step * 0.12, x + step * 0.88, y1 - step * 0.8, y1 - step * 0.78], color, MADE.stone, { point, steps: 4 });
  }
}
/** A flying buttress, from a pier so far out to a wall further in. Its upper edge is straight */
function flyer(b, out, inn, low, high, thick, color, n = 5) {
  const at = (i, s, below) => { const t = i / n; return [(s * thick) / 2, mix(low, high, t) - below * (1.1 + 3.4 * (1 - t) ** 2.4), mix(out, inn, t)]; };
  b.part++;
  for (let i = 0; i < n; i++) {
    b.quad(at(i, 1, 1), at(i + 1, 1, 1), at(i + 1, 1, 0), at(i, 1, 0), color, MADE.stone);
    b.quad(at(i + 1, -1, 1), at(i, -1, 1), at(i, -1, 0), at(i + 1, -1, 0), color, MADE.stone);
    b.quad(at(i, -1, 0), at(i, 1, 0), at(i + 1, 1, 0), at(i + 1, -1, 0), color, MADE.stone);
    b.quad(at(i, 1, 1), at(i, -1, 1), at(i + 1, -1, 1), at(i + 1, 1, 1), color, MADE.stone);
  }
}

/** The outline of a dome that begins upright at [r, y] and ends at another, more or less pointed as that lies higher or lower */
function bowl([r0, y0], [r1, y1], n = 8) {
  const R = ((r0 - r1) ** 2 + (y1 - y0) ** 2) / (2 * (r0 - r1));
  const end = Math.atan2(y1 - y0, r1 - r0 + R);
  return Array.from({ length: n + 1 }, (_, i) => [r0 - R + R * cos((i / n) * end), y0 + R * sin((i / n) * end)]);
}
/** n ribs up such an outline, `wide` at its foot and narrower further up */
function ribs(b, n, outline, wide, out, color, made = MADE.stone, turn = 0) {
  b.part++;
  around(b, n, 0, () => {
    const rows = outline.map(([r, y], k) => {
      const [p, q] = [outline[max(0, k - 1)], outline[min(outline.length - 1, k + 1)]];
      const [u, v, w] = [q[1] - p[1], p[0] - q[0], (wide / 2) * max(0.4, r / outline[0][0])];
      const [z, h] = [r + (out * u) / hypot(u, v), y + (out * v) / hypot(u, v)];
      return [[-w, y, r], [-w, h, z], [w, h, z], [w, y, r]];
    });
    for (let k = 0; k + 1 < rows.length; k++) for (let i = 0; i < 3; i++) b.quad(rows[k][i], rows[k][i + 1], rows[k + 1][i + 1], rows[k + 1][i], color, made);
  }, turn);
}

// ---- the Eiffel Tower ----

const PUDDLED = [0.130, 0.090, 0.057];
// How high, how far from the middle to the outside of its legs, and to their inside
const LEGS = [[0, 57.4, 42.1], [6.4, 54.5, 39.3], [17.4, 49.5, 34.2], [28.4, 44.5, 29.2], [40.8, 38.8, 23.5], [50.4, 34.4, 19], [57.4, 31.5, 15.9], [68.4, 28, 13.6], [79.4, 24.9, 11.4],
  [90.4, 22, 9.6], [100.6, 19.6, 8], [110.6, 17.3, 6.4], [115.5, 16.1, 5.5], [126.8, 14.6, 4.6], [137.5, 13.15, 3.65], [148.1, 12, 2.65], [158.6, 11, 1.75], [169.1, 10.2, 0.95], [179.1, 9.45, 0.35],
  [189.1, 8.87, 0], [198.7, 8.4, 0], [207.7, 7.93, 0], [216.3, 7.5, 0], [224.5, 7.1, 0], [232.2, 6.73, 0], [239.4, 6.36, 0], [246.3, 6.02, 0], [252.9, 5.7, 0], [259, 5.39, 0], [264.9, 5.1, 0], [276.1, 5.1, 0]];
const [outside, inside] = through(LEGS);
const LEVELS = LEGS.map(([y]) => y);

function eiffel(b) {
  const thick = (y) => (y < 60 ? 1 : y < 116 ? 0.85 : 0.8 - (y - 116) * 0.0022);
  // Four legs with four edges each, and further up, where they've grown together, one with eight
  sides(b, () => {
    const edge = (levels, at) => loft(b, levels.map((y) => { const [x, z] = at(y); return square(x, y, z, thick(y)); }), PUDDLED, MADE.steel);
    const [low, high] = [LEVELS.filter((y) => y > 5 && y < 180), LEVELS.filter((y) => y > 179)];
    const [o, i] = [(y) => outside(y) - thick(y) / 2, (y) => inside(y) + thick(y) / 2];
    edge([4, ...low, ...high.slice(1)], (y) => [o(y), o(y)]);
    edge([4, ...low], (y) => [o(y), i(y)]);
    edge([4, ...low], (y) => [i(y), o(y)]);
    edge([4, ...low.filter((y) => y < 170)], (y) => [i(y), i(y)]);
    edge(high, (y) => [0, o(y)]);
  });

  // Each side has two walls, the outer and the inner faces of its legs
  sides(b, () => {
    for (const [depth, front] of [[outside, true], [inside, false]]) {
      const on = (x, y, out = 0) => [x, y, depth(y) + (front ? out - 0.2 : 0.2 - out)];
      const lace = (p, q, wide) => girder(b, on(...p), on(...q), wide, wide * 0.6, [0, 0.3, 1], PUDDLED);
      const cross = (y0, y1, wide, x0, x1) => {
        lace([x0(y0), y0], [x1(y1), y1], wide);
        lace([x1(y0), y0], [x0(y1), y1], wide);
      };
      for (let k = 1; k + 1 < LEVELS.length; k++) {
        const [y0, y1] = [LEVELS[k], LEVELS[k + 1]];
        if (y1 > 265 || (y0 > 40 && y0 < 57) || (y0 > 100 && y0 < 115)) continue; // belts are there
        if (!front && y0 > 160) break;
        const wide = y0 < 50 ? 1.15 : y0 < 110 ? 0.95 : y0 < 180 ? 0.75 : 0.6;
        for (const s of [-1, 1]) {
          const [l, r] = [(y) => s * (inside(y) + thick(y) / 2), (y) => s * (outside(y) - thick(y) / 2)];
          const mid = (y) => (l(y) + r(y)) / 2;
          cross(y0, y1, wide, l, r);
          lace([l(y1), y1 - 0.5], [r(y1), y1 - 0.5], wide);
          if (y0 < 100) lace([mid(y0), y0], [mid(y1), y1], wide * 0.8);
          if (y0 < 40) lace([l((y0 + y1) / 2), (y0 + y1) / 2], [r((y0 + y1) / 2), (y0 + y1) / 2], wide * 0.9);
        }
        if (y0 > 115 && y0 < 160) cross(y0, y1, wide, (y) => -inside(y), inside);
      }
      belts(b, on);
      arch(b, on, front);
    }
  });
  platforms(b);
  summit(b);
  feet(b);
}

/** Under each platform the legs are held together by two bands of crossed iron */
function belts(b, on) {
  const rail = (y, tall, l, r) => b.quad(on(l, y, 0.1), on(r, y, 0.1), on(r, y + tall, 0.1), on(l, y + tall, 0.1), PUDDLED, MADE.steel);
  const band = (y0, y1, l, r, step, wide) => crossed(b, on, [y0, l(y0), r(y0)], [y1, l(y1), r(y1)], step, wide, PUDDLED);
  const left = (y) => -outside(y);
  for (const [y0, y1, y2, y3] of [[41.2, 44.4, 45, 50.6], [100.8, 103.7, 104.3, 110.4]]) {
    for (const s of [-1, 1]) band(y0, y1, (y) => min(s * inside(y), s * outside(y)), (y) => max(s * inside(y), s * outside(y)), 1.5, 0.3);
    for (const y of [y0 - 0.6, y1, y3 - 0.1]) rail(y, 0.65, left(y), outside(y));
    if (y0 < 100) {
      band(y2, y3, left, outside, 2.9, 0.42);
      for (let i = 1; i < 18; i++) flat(b, on((i / 9 - 1) * outside(y2), y2, 0.15), on((i / 9 - 1) * outside(y3), y3, 0.15), 0.5, [0, 0, 1], PUDDLED);
      continue;
    }
    band(y0, y1, (y) => -inside(y), inside, 1.5, 0.3);
    const posts = [-1, -0.5, 0, 1, 2, 2.5, 3].map((t) => (y) => (t < 0 ? mix(-inside(y), -outside(y), -t) : t > 2 ? mix(inside(y), outside(y), t - 2) : (t - 1) * inside(y)));
    for (let i = 0; i < 6; i++) {
      const [l, r] = [posts[i], posts[i + 1]];
      for (const [p, q] of [[l, r], [r, l]]) girder(b, on(p(y2), y2), on(q(y3), y3), 0.9, 0.5, [0, 0.3, 1], PUDDLED);
      if (i) flat(b, on(l(y2), y2, 0.15), on(l(y3), y3, 0.15), 0.8, [0, 0, 1], PUDDLED);
    }
  }
}

/** The arch between two legs: a rib along its underside, one above, and fans between them; over it a row of openings that follow it */
function arch(b, on, front) {
  const [FROM, STEP, CELLS] = [31, 4.37, 27]; // degrees
  const leg = (y) => inside(y) - 0.3;
  const lean = (inside(6.4) - inside(28.4)) / 22;
  // From a point in its middle, how far it is to a circle about another, or to the leg
  const ray = (a, y, r) => { const e = y - 7; return e * sin(a) + sqrt(r * r - (e * cos(a)) ** 2); };
  const at = (a, r) => [r * cos(a), 7 + r * sin(a)];
  const under = (a) => at(a, ray(a, 8.2, 32.4));
  const limit = (a) => leg(7) / (abs(cos(a)) + lean * sin(a));
  const over = (a) => at(a, min(ray(a, 5, 38.9), limit(a)));
  const top = (a) => at(a, min(limit(a), 37.6 / sin(a)));
  const angle = (k) => ((FROM + k * STEP) * Math.PI) / 180;
  const rib = (p, q, wide, deep) => { // seen from in front, from below and from above
    const n = [(q[1] - p[1]) / hypot(q[0] - p[0], q[1] - p[1]), -(q[0] - p[0]) / hypot(q[0] - p[0], q[1] - p[1])];
    const c = (o, s, d) => on(o[0] + n[0] * s * wide, o[1] + n[1] * s * wide, d);
    b.quad(c(p, 0, 0.3), c(q, 0, 0.3), c(q, 1, 0.3), c(p, 1, 0.3), PUDDLED, MADE.steel);
    for (const s of [0, 1]) b.quad(c(p, s, 0.3), c(q, s, 0.3), c(q, s, 0.3 - deep), c(p, s, 0.3 - deep), PUDDLED, MADE.steel);
  };
  const line = (list, wide, deep) => { for (let i = 0; i + 1 < list.length; i++) rib(list[i], list[i + 1], wide, deep); };
  const cells = Array.from({ length: CELLS + 1 }, (_, k) => angle(k));
  const down = [[21.5, 2.2], [13, 2.1], [4, 1.1]].map(([y, off]) => [leg(y) - off, y]);
  line([...down.slice().reverse(), ...cells.map(under), ...down.map(([x, y]) => [-x, y])], -0.7, 1.3);
  line(cells.map(over), 0.5, 0.9);
  for (let k = 0; k < CELLS; k++) {
    const [a0, a1] = [cells[k], cells[k + 1]];
    const p = (u, v, out) => { const a = mix(a0, a1, u); return on(...along(under(a), over(a), v), out); };
    flat(b, p(0, 0, 0.1), p(0, 1, 0.1), 0.42, [0, 0, 1], PUDDLED);
    if (hypot(...along(under(a0), over(a0), 1).map((v, i) => v - under(a0)[i])) < 1.2) continue;
    // A fan
    const spokes = front ? 5 : 3;
    const tip = (i) => { const t = (i / (spokes - 1)) * Math.PI; return [0.5 - 0.36 * cos(t), 0.42 + 0.42 * sin(t)]; };
    for (let i = 0; i < spokes; i++) flat(b, p(0.5 + 0.1 * (tip(i)[0] - 0.5), 0.1, 0.05), p(...tip(i), 0.05), 0.2, [0, 0, 1], PUDDLED);
    for (let i = 0; i + 1 < spokes; i++) flat(b, p(...tip(i), 0.12), p(...tip(i + 1), 0.12), 0.24, [0, 0, 1], PUDDLED);
    // The opening above, where there's room
    const room = min(...[a0, (a0 + a1) / 2, a1].map((a) => hypot(...top(a)) - hypot(...over(a))));
    const q = (u, v, out) => { const a = mix(a0, a1, u); return on(...along(over(a), top(a), v), out + 0.05); };
    if (room > 1.1) opening(b, q, [0, 1, 0, 1], [0.17, 0.83, 0, max(0.1, 1 - 1.7 / room)], PUDDLED, MADE.steel, { steps: 4 });
    else if (room > 0.1) b.quad(q(0, 0, 0), q(1, 0, 0), q(1, 1, 0), q(0, 1, 0), PUDDLED, MADE.steel);
  }
}

const SAND = [0.160, 0.116, 0.075];

/** A floor or roof all round, seen from every side: from so far out to so far in */
function ring(b, out, inn, y0, y1, color, made = MADE.steel) {
  const at = (r, y) => [[-r, y, r], [r, y, r]];
  const strip = ([p, q], [s, t]) => b.quad(p, q, t, s, color, made);
  strip(at(out, y0), at(out, y1));
  strip(at(out, y1), at(inn, y1));
  strip(at(inn, y1), at(inn, y0));
  strip(at(inn, y0), at(out, y0));
}
/** A railing of thin bars with a rail on top, between two points */
function railing(b, p, q, tall, color) {
  const up = (o, h) => [o[0], o[1] + h, o[2]];
  const len = hypot(q[0] - p[0], q[2] - p[2]);
  b.quad(p, q, up(q, tall), up(p, tall), color, MADE.ropes, 0.05, [[0, 0], [len, 0], [len, tall], [0, tall]]);
  b.bar(up(p, tall), up(q, tall), 0.14, color, MADE.steel);
}

function platforms(b) {
  const curl = (list, half) => b.skin(list.map(([z, y]) => [[-half(z), y, z], [half(z), y, z]]), SAND, MADE.steel);
  // The first: a frieze with the names of 72 scholars, over it a gallery
  sides(b, () => {
    curl([[34, 50.7], [34, 52.2], [34.05, 53.6], [34.3, 55], [34.8, 56.7]], (z) => z);
    for (let i = 0; i <= 18; i++) {
      const x = mix(-34, 34, i / 18);
      b.quad([x - 0.3, 51, 34.35], [x + 0.3, 51, 34.35], [x + 0.3, 56.6, 34.8], [x - 0.3, 56.6, 34.8], SAND, MADE.steel);
      for (const s of [-0.3, 0.3]) b.quad([x + s, 51, 33.8], [x + s, 51, 34.35], [x + s, 56.6, 34.8], [x + s, 56.6, 33.8], SAND, MADE.steel);
    }
    ring(b, 34.9, 15.4, 56.7, 57.6, SAND);
    ring(b, 34.8, 29.4, 63.1, 63.75, SAND);
    railing(b, [-34.7, 57.6, 34.7], [34.7, 57.6, 34.7], 1.15, SAND);
    for (let i = 0; i < 28; i++) if (i % 3) flat(b, [mix(-34.5, 34.5, i / 27), 57.6, 34.5], [mix(-34.5, 34.5, i / 27), 63.2, 34.5], 0.2, [0, 0, 1], PUDDLED);
    b.box(34.5, 57.6, 34.5, 0.3, 5.6, 0.3, PUDDLED, MADE.steel);
  });
  // Glass pavilions between the legs
  for (const [side, tint] of [[0, [0.10, 0.03, 0.025]], [1, [0.10, 0.03, 0.025]], [3, [0.12, 0.10, 0.08]]]) {
    b.at(0, 57.6, 0, side * QUARTER, () => {
      const wide = 11.5;
      b.prism([[-wide, 28.5], [wide, 28.5], [wide, 17.5], [-wide, 17.5]], 0, 4.6, tint, MADE.facade, { vary: 0.16, taper: 0.95 });
    });
  }

  // The second, with its corners cut off
  const cut = (half, y, off = half * 0.166) => [[-half + off, half], [half - off, half], [half, half - off], [half, off - half], [half - off, -half], [off - half, -half], [-half, off - half], [-half, half - off]].map(([x, z]) => [x, y, z]);
  loft(b, [cut(17.2, 110.6, 0.4), cut(18, 112, 1.2), cut(19.3, 113.8, 2.6), cut(20.2, 114.9)], SAND, MADE.steel);
  loft(b, [cut(20.2, 114.9), cut(20.5, 114.9), cut(20.5, 115.7), cut(5, 115.72)], SAND, MADE.steel);
  loft(b, [cut(16.6, 110.7, 0.4), cut(3, 110.7)], PUDDLED, MADE.steel);
  const edge = cut(20.4, 115.7);
  edge.forEach((p, i) => railing(b, p, edge[(i + 1) % 8], 1.9, SAND));
  sides(b, () => {
    for (let i = 0; i <= 10; i++) {
      const x = mix(-16.4, 16.4, i / 10);
      b.quad([x - 0.25, 110.8, 17.5], [x + 0.25, 110.8, 17.5], [x + 0.25, 114.8, 20.35], [x - 0.25, 114.8, 20.35], SAND, MADE.steel);
      for (const s of [-0.25, 0.25]) b.quad([x + s, 110.8, 16.8], [x + s, 110.8, 17.5], [x + s, 114.8, 20.35], [x + s, 114.8, 18.6], SAND, MADE.steel);
    }
  });
  b.prism([[-9.5, -9.5], [9.5, -9.5], [9.5, 9.5], [-9.5, 9.5]], 115.7, 120.2, [0.16, 0.12, 0.08], MADE.facade, { vary: 0.2 });
  loft(b, [cut(12.4, 120.2), cut(12.4, 120.7), cut(1, 120.75)], SAND, MADE.steel);
  loft(b, [cut(12.4, 120.2), cut(1, 120.2)], SAND, MADE.steel);
  const upper = cut(12.3, 120.7);
  upper.forEach((p, i) => railing(b, p, upper[(i + 1) % 8], 1.4, SAND));

  // Where one used to change lifts, and the shafts up the middle
  sides(b, () => ring(b, 8.4, 5.6, 194.6, 195.3, PUDDLED));
  for (const [x, z] of [[-1.9, -1.9], [1.9, -1.9], [1.9, 1.9], [-1.9, 1.9]]) b.box(x, 120.7, z, 0.45, 155, 0.45, PUDDLED, MADE.steel);
  // Lifts run up inside the legs
  sides(b, () => { for (const s of [-1.6, 1.6]) {
    const at = (y) => { const m = (outside(y) + inside(y)) / 2; return [m + s * 0.7, y, m - s * 0.7]; };
    for (const [p, q] of [[1, 28], [28, 57], [57, 86], [86, 115]]) b.bar(at(p), at(q), 0.5, PUDDLED, MADE.steel, 0.9);
  } });
}

function summit(b) {
  const cut = (half, y, off = half * 0.36) => [[-half + off, half], [half - off, half], [half, half - off], [half, off - half], [half - off, -half], [off - half, -half], [-half, off - half], [-half, half - off]].map(([x, z]) => [x, y, z]);
  const on = (x, y, out = 0) => [x, y, 5.1 + out];
  sides(b, () => {
    crossed(b, on, [265.2, -5.1, 5.1], [268.2, -5.1, 5.1], 1.6, 0.26, PUDDLED);
    crossed(b, on, [269, -5.1, 5.1], [275.6, -5.1, 5.1], 2.5, 0.26, PUDDLED);
    for (const y of [264.7, 268.2]) b.quad(on(-5, y, 0.08), on(5, y, 0.08), on(5, y + 0.7, 0.08), on(-5, y + 0.7, 0.08), PUDDLED, MADE.steel);
    for (const x of [-2.5, 0, 2.5]) flat(b, on(x, 269, 0.1), on(x, 275.8, 0.1), 0.45, [0, 0, 1], PUDDLED);
    // Brackets that open like a cup
    for (const x of [-5, 5]) for (let i = 0; i < 6; i++) {
      const at = (k) => { const t = (k / 6) * QUARTER; return [x, 267.5 + 8.5 * sin(t), 5.1 + 3 * (1 - cos(t))]; };
      const [p, q] = [at(i), at(i + 1)];
      for (const s of [-0.22, 0.22]) b.quad([x + s, p[1], 5], [x + s, p[1], p[2]], [x + s, q[1], q[2]], [x + s, q[1], 5], PUDDLED, MADE.steel);
      b.quad([x - 0.22, p[1], p[2]], [x + 0.22, p[1], p[2]], [x + 0.22, q[1], q[2]], [x - 0.22, q[1], q[2]], PUDDLED, MADE.steel);
    }
  });
  loft(b, [cut(4.6, 275.9), cut(8.3, 275.9), cut(8.3, 277.3)], SAND, MADE.steel);
  loft(b, [cut(8.2, 277.3), cut(8.2, 278.6)], [0.03, 0.035, 0.045], MADE.lamp);
  loft(b, [cut(8.5, 278.6), cut(8.5, 279.3), cut(3, 279.35)], SAND, MADE.steel);
  const deck = cut(8.2, 279.3);
  deck.forEach((p, i) => railing(b, p, deck[(i + 1) % 8], 2.6, PUDDLED));
  // Above the deck a small pavilion under a wide roof, then the lantern, and masts
  loft(b, [cut(5.4, 279.3), cut(5.2, 285.6)], PUDDLED, MADE.steel);
  loft(b, [cut(5.3, 285.4), cut(7, 286.6), cut(7, 287.4), cut(3.2, 288)], PUDDLED, MADE.steel);
  loft(b, [cut(3.1, 288), cut(2.9, 291.4), cut(3.4, 291.5), cut(3.2, 292), cut(1.7, 294.6), cut(1.5, 296)], PUDDLED, MADE.steel);
  for (const x of [-1, 1]) for (const z of [-1, 1]) b.box(x * 1.05, 296, z * 1.05, 0.3, 14.5, 0.3, PUDDLED, MADE.steel);
  sides(b, () => b.quad([-1.05, 296, 1.05], [1.05, 296, 1.05], [1.05, 310.5, 1.05], [-1.05, 310.5, 1.05], PUDDLED, MADE.lattice, 0.21, [[0, 0], [2.1, 0], [2.1, 14.7], [0, 14.7]]));
  for (const y of [299, 302, 305, 308]) for (const t of [0.4, 1.97]) b.bar([-2.1 * cos(t), y, -2.1 * sin(t)], [2.1 * cos(t), y, 2.1 * sin(t)], 0.22, PUDDLED, MADE.steel);
  b.lathe([[0.75, 310.5], [0.62, 326.5], [0, 326.5]], [0.62, 0.62, 0.60], MADE.paint, 10);
  for (const t of [0.3, 1.35, 2.4]) b.bar([-2 * cos(t), 327, -2 * sin(t)], [2 * cos(t), 327, 2 * sin(t)], 0.25, PUDDLED, MADE.steel);
  b.bar([0, 326, 0], [0, 330, 0], 0.2, PUDDLED, MADE.steel);
  // A lamp for ships and aircraft
  for (const [x, z] of [[-4.5, -6.6], [4.5, 6.6]]) b.box(x, 287.5, z, 0.9, 0.9, 0.9, [1, 0.04, 0.02], MADE.bulb);
}

/** Stone blocks under the sixteen edges, walls around them, and a square to stand on: the photograph shows the tower lying there */
function feet(b) {
  const [STONE, PAVING] = [[0.42, 0.375, 0.30], [0.20, 0.19, 0.175]];
  b.box(0, -4, 0, 125, 4.35, 125, PAVING, MADE.concrete);
  sides(b, () => {
    for (const at of [[outside, outside], [outside, inside], [inside, outside], [inside, inside]]) {
      const half = (f, y) => f(y) + (f === outside ? -0.5 : 0.5);
      loft(b, [[-1, 7.5], [4.6, 3.2], [4.9, 0]].map(([y, w]) => square(half(at[0], min(y, 4.6)), y, half(at[1], min(y, 4.6)), w)), STONE, MADE.stone);
    }
    for (const [x, z, w, d] of [[49.2, 60, 24.6, 3.2], [60, 47.6, 3.2, 21.6]]) {
      b.box(x, -1, z, w, 3.3, d, STONE, MADE.stone);
      b.box(x, 2.3, z, w + 0.4, 0.35, d + 0.4, STONE, MADE.stone);
    }
  });
}

// ---- Westminster ----

const [ANSTON, CAST, GILT] = [[0.245, 0.166, 0.086], [0.060, 0.062, 0.068], [0.55, 0.33, 0.06]];

/** A ring, or with r0 = 0 a disc, that faces +z */
function disc(b, y, r0, r1, z, color, made = MADE.paint, n = 32) {
  const at = (r, i) => [r * sin((i / n) * 2 * Math.PI), y + r * cos((i / n) * 2 * Math.PI), z];
  for (let i = 0; i < n; i++) b.quad(at(r1, i + 1), at(r1, i), at(r0, i), at(r0, i + 1), color, made, 0);
}

/** A bar on a dial at height y in a wall. It points to an hour, from r0 to r1 and `aside` of the middle */
function stroke(b, y, hour, r0, r1, w0, w1, z, color, aside = 0, made = MADE.paint) {
  const [c, d] = [cos((hour / 6) * Math.PI), sin((hour / 6) * Math.PI)];
  const at = (u, r) => [d * r + c * u, y + c * r - d * u, z];
  b.quad(at(aside - w0 / 2, r0), at(aside + w0 / 2, r0), at(aside + w1 / 2, r1), at(aside - w1 / 2, r1), color, made);
}

function clock(b, y) {
  const [INK, FACE] = [[0.010, 0.014, 0.028], [1, 0.97, 0.80]];
  b.quad([-4.55, y - 4.65, 0.1], [4.55, y - 4.65, 0.1], [4.55, y + 4.65, 0.1], [-4.55, y + 4.65, 0.1], INK, MADE.paint);
  for (const r of [4.5, 4.05]) for (let i = 0; i < 4; i++) stroke(b, y, i * 3, r - 0.13, r, 2 * r - 0.26, 2 * r, 0.16, GILT);
  for (const h of [1.5, 4.5, 7.5, 10.5]) stroke(b, y, h, 4.35, 5.45, 2.1, 0.1, 0.18, GILT);
  disc(b, y, 3.55, 3.85, 0.22, GILT, MADE.metal);
  disc(b, y, 0, 3.56, 0.2, FACE, MADE.bulb, 32);
  for (const [r0, r1] of [[3.42, 3.5], [3.1, 3.16], [2.12, 2.24]]) disc(b, y, r0, r1, 0.24, INK);
  for (let i = 0; i < 60; i++) stroke(b, y, i / 5, 3.12, 3.46, i % 5 ? 0.045 : 0.13, i % 5 ? 0.045 : 0.13, 0.25, INK);
  [4, 1, 2, 3, 3, 2, 3, 4, 5, 3, 2, 3].forEach((n, hour) => { for (let k = 0; k < n; k++) stroke(b, y, hour, 2.28, 3.02, 0.075, 0.085, 0.25, INK, (k - (n - 1) / 2) * 0.17); });
  stroke(b, y, 10 + 9 / 60, -0.5, 2.35, 0.42, 0.16, 0.34, INK);
  stroke(b, y, (9 / 60) * 12, -0.9, 3.35, 0.30, 0.10, 0.4, INK);
  disc(b, y, 0, 0.3, 0.42, INK, MADE.paint, 10);
}

function bigBen(b) {
  const [S, T] = [6.45, 6.75]; // half as wide as the shaft is, and as the storey with the clocks
  const BANDS = [[6.9, 8.5], [16.6, 18.3], [26.5, 28.2], [36.4, 38]];
  shaft(b, 0, 0, 4, [[S + 0.5, -4], [S + 0.5, 0.9], [S, 1.3], [S, 46.7], [T, 47.4], [T, 59.7], [T + 0.65, 60.1], [T + 0.65, 60.5], [T + 0.4, 60.5], [T + 0.4, 61.5], [T + 0.1, 61.5], [T + 0.1, 60.6], [5, 60.6]], ANSTON);
  sides(b, () => b.at(0, 0, S, 0, () => {
    // Ribs all the way up, slits between some of them, and bands of carving over both
    for (const s of [-1, 1]) for (const [x, w, out] of [[0.61, 0.28, 0.2], [1.83, 0.28, 0.2], [3.05, 0.28, 0.2], [4.3, 0.55, 0.36], [5.3, 0.28, 0.2], [6.2, 0.6, 0.36]]) rib(b, s * x, 1.3, 46.9, w, out, ANSTON);
    [1.3, ...BANDS.map((v) => v[1])].forEach((y, i) => { for (const x of [-2.44, -1.22, 1.22, 2.44]) pane(b, x, y + 0.9, 0.34, [...BANDS.map((v) => v[0]), 45.2][i] - y - 1.7, { across: 1, color: ANSTON, bar: 0.5 }); });
    for (const [y0, y1] of BANDS) {
      b.quad([-S, y0, 0.26], [S, y0, 0.26], [S, y1, 0.26], [-S, y1, 0.26], ANSTON.map((v) => v * 0.8), MADE.stone);
      for (const y of [y0 - 0.2, y1 - 0.2]) ledge(b, 2 * S, y, 0.4, 0.5, ANSTON);
    }
  }));
  sides(b, () => b.at(0, 0, T, 0, () => {
    for (let i = 0; i < 7; i++) pane(b, (i - 3) * 1.23, 48.1, i % 2 ? 0.8 : 0.66, 1.7, i % 2 ? { z: 0.03, point: 0.4, lights: 3, color: ANSTON } : { point: 0.4 });
    for (const y of [47.3, 50]) ledge(b, 2 * T, y, 0.35, 0.3, ANSTON);
    for (const x of [-6.4, -5, 5, 6.4]) rib(b, x, 50.3, 59.8, 0.5, 0.25, ANSTON);
    clock(b, 54.95);
    for (let i = 0; i < 7; i++) shaft(b, (i - 3) * 1.23, 0.5, 4, [[0.02, 60.7], [0.24, 61.2], [0.02, 62.1]], GILT, MADE.metal);
    // The bells hang behind the openings above
    b.at(0, 0, 6.1 - T, 0, () => { for (let i = 0; i < 7; i++) pane(b, (i - 3) * 1.23, 60.9, 0.8, 3.2, { point: 0.5, lit: true }); });
  }));
  shaft(b, 0, 0, 4, [[6.1, 60.5], [6.1, 64.4]], ANSTON);
  shaft(b, 0, 0, 4, [[6.1, 64.4], [6.45, 64.8], [6.45, 65.2]], GILT, MADE.metal);
  shaft(b, 0, 0, 4, [[6.4, 65.2], [6.4, 66], [5.75, 66], [5.35, 66.6], [3.2, 72.2], [3.6, 72.5], [3.6, 73.6], [3.45, 73.6], [3.45, 72.6], [2.8, 72.6]], CAST, MADE.steel);
  shaft(b, 0, 0, 4, [[2.8, 72.6], [2.8, 77.2], [3.05, 77.4], [3.05, 77.8]], GILT, MADE.metal);
  shaft(b, 0, 0, 4, [[3.1, 77.8], [3.1, 78.6], [2.8, 78.7], [2.05, 81], [1.35, 83.8], [0.34, 89], [0.26, 91.8], [0.6, 92.2], [0.3, 92.5], [0.1, 92.6], [0.08, 96.3]], CAST, MADE.steel);
  sides(b, () => {
    const slope = (y) => mix(5.35, 3.2, (y - 66.6) / 5.6);
    pane(b, 0, 73.7, 4.9, 3.3, { z: 2.86, lights: 7, lit: true, color: GILT, bar: 0.3 });
    // Little gables, two rows of them on the lower roof
    for (const [y, n, step] of [[66.8, 4, 2.3], [69.3, 3, 2]]) for (let i = 0; i < n; i++) b.at((i - (n - 1) / 2) * step, y, slope(y) + 0.1, 0, () => {
      b.box(0, 0, -0.6, 0.8, 1.1, 1.2, CAST, MADE.steel);
      pane(b, 0, 0.1, 0.5, 0.95, {});
      shaft(b, 0, -0.3, 4, [[0.5, 1.1], [0.03, 1.8]], CAST, MADE.steel);
      b.quad([-0.5, 1.05, 0.25], [0.5, 1.05, 0.25], [0, 2, 0], [0, 2, 0], GILT, MADE.metal);
    });
    for (const [x, y, z] of [[-1, 80.4, 2.3], [0, 80.4, 2.3], [1, 80.4, 2.3], [-0.5, 83.4, 1.5], [0.5, 83.4, 1.5], [0, 86.2, 0.95]]) b.quad([x - 0.3, y, z + 0.1], [x + 0.3, y, z + 0.1], [x, y + 0.6, z], [x, y + 0.6, z], GILT, MADE.metal);
    for (const y of [65.95, 73.6, 78.6]) { const r = y < 70 ? 6.42 : y < 75 ? 3.55 : 3.1; b.quad([-r, y, r + 0.03], [r, y, r + 0.03], [r, y + 0.22, r + 0.03], [-r, y + 0.22, r + 0.03], GILT, MADE.metal); }
    for (const [r, y0, y1] of [[6.3, 66, 70.4], [3, 78.6, 82.6]]) { b.bar([r, y0, r], [r, y1, r], 0.13, GILT, MADE.metal); b.box(r, mix(y0, y1, 0.66), r, 0.7, 0.35, 0.7, GILT, MADE.metal); }
    pinnacle(b, 6.6, 60.4, 6.6, 0.75, 5.6, ANSTON);
  });
  b.lathe([[0, 93.6], [0.3, 93.8], [0.36, 94.05], [0.3, 94.3], [0, 94.5]], GILT, MADE.metal, 8);
  for (const y of [94, 95.6]) for (const [x, z] of [[0.75, 0], [0, 0.75]]) b.bar([-x, y, -z], [x, y, z], 0.14, GILT, MADE.metal);
}

const LEAD = [0.120, 0.127, 0.134];

/** So many bays of Gothic, with a post that ends in a pinnacle between any two. rows: [foot, height, width] of the windows, one above the other */
function bays(b, wide, high, n, rows, color = ANSTON) {
  const step = wide / n;
  for (let i = 0; i <= n; i++) {
    const x = (i - n / 2) * step;
    rib(b, x, -4, high - 2.5, 1.1, 0.9, color);
    pinnacle(b, x, high - 2.6, 0.45, 0.95, 9, color, 0.5);
    if (i === n) break;
    for (const [y, tall, w] of rows) pane(b, x + step / 2, y, min(w, step - 1.6), tall, { lights: w > 2.4 ? 3 : 2, across: tall > 4 ? 1 : 0, color, bar: 0.22, lit: luck(b.part) < 0.13 });
    pinnacle(b, x + step / 2, high - 0.1, 0.1, 0.5, 2.6, color, 0.2);
  }
  for (const [y, tall] of rows) ledge(b, wide, y + tall + 0.5, 0.4, 0.3, color);
  // Carving between the storeys, too fine to make out
  for (let i = 0; i + 1 < rows.length; i++) { const [y0, y1] = [rows[i][0] + rows[i][1] + 0.9, rows[i + 1][0] - 0.4]; b.quad([-wide / 2, y0, 0.05], [wide / 2, y0, 0.05], [wide / 2, y1, 0.05], [-wide / 2, y1, 0.05], color.map((v) => v * 0.72), MADE.stone); }
  ledge(b, wide, high - 1.3, 0.35, 0.35, color);
}

/** Turrets at the corners of a tower, and a steep dark roof between them */
function turrets(b, [x0, x1, z0, z1], high, r, tall, n = 6) {
  for (const x of [x0, x1]) for (const z of [z0, z1]) {
    const h = high + tall;
    shaft(b, x, z, n, [[r, -9], [r, high + 1], [r * 1.2, high + 1.3], [r * 1.2, high + 1.8], [r * 0.92, high + 2], [r * 0.92, high + tall * 0.55], [r * 1.15, high + tall * 0.58], [r * 0.62, high + tall * 0.7], [r * 0.25, h - 1.4], [0.05, h]], ANSTON);
  }
  const [x, z, w, d] = [(x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2];
  loft(b, [[1, high - 1], [0.55, high + tall * 0.45], [0.02, high + tall * 0.46]].map(([f, y]) => square(x, y, z, 2 * w * f, 2 * d * f)), CAST, MADE.steel);
}

function westminster(b) {
  const box = ([x0, x1, y0, y1]) => [x0, x1, -y1, -y0]; // the list below has its north up, as a map
  const RIVER = [[0.7, 2.4, 2], [5.2, 5.6, 2.9], [13.8, 6.6, 2.9]];
  const YARD = [[1.6, 4.4, 2.6], [8.4, 4.4, 2.6], [14.8, 5.2, 2.6]];
  // Where each part is, how high its walls are and its roof over them, and how many bays it has to the south, east, north and west
  for (const [where, high, rise, count, rows = YARD] of [
    [[36.5, 47, 40, 104], 24, 5, [0, 12, 0, 0], RIVER], [[36.5, 47, -31, 31.5], 28, 5, [0, 11, 0, 0], [...RIVER, [22, 3, 2.9]]], [[36.5, 47, -104, -39], 24, 5, [0, 12, 0, 0], RIVER],
    [[-7, 46.5, 124.4, 133.6], 24, 5, [0, 0, 9, 0], RIVER], [[-19.5, 46.5, -132, -123.8], 24, 5, [11, 0, 0, 0], RIVER],
    [[-12.7, -3.6, 88, 140.2], 24, 5, [0, 9, 0, 11], [[8.6, 4.2, 2], [14.4, 3.6, 2], [19.2, 2.6, 2]]], [[-38.7, -29.5, -111.6, -5.2], 23, 5, [0, 0, 0, 20]],
    [[-8, 8, -116.5, -40.5], 24, 6, [0, 14, 0, 14], [[15.5, 5.5, 2.4]]], [[-8, 8.6, 43, 90], 28, 5, [0, 0, 3, 0], [[8, 6, 3], [17, 7, 3]]], [[-3.5, 3.5, 8, 43], 26, 4, [0, 0, 0, 0]],
    [[-35, 32, 80.6, 88], 23, 4.5, [0, 0, 13, 0]], [[8, 36.5, 33.6, 38], 26, 3, [0, 0, 0, 0]], [[-30, 36.5, -37, -31.4], 24, 3.5, [0, 0, 0, 0]], [[8, 36.5, -5.5, 6], 27, 4, [0, 0, 0, 0]],
    [[-42, -9, -4.2, 7.2], 23, 6, [6, 0, 6, 0], [[9, 10, 3.4]]], [[-69, -42, -3, 9.4], 23, 6, [3, 0, 3, 1], [[5, 14, 4]]],
    [[21, 36.5, 40, 104], 19, 1, [0, 0, 0, 0]], [[23, 36.5, -104, -37], 19, 1, [0, 0, 0, 0]], [[24, 36.5, -31, 31], 19, 1, [0, 0, 0, 0]], [[-29.5, -10, -31, -18], 18, 1, [0, 0, 0, 0]], [[-34, -25, 49, 81], 18, 1, [0, 0, 0, 0]],
  ]) {
    walls(b, box(where), (i, wide) => {
      b.quad([-wide / 2, -4, 0], [wide / 2, -4, 0], [wide / 2, high, 0], [-wide / 2, high, 0], ANSTON, MADE.stone);
      if (count[i]) bays(b, wide, high, count[i], rows);
    });
    roof(b, box(where), high - 0.8, rise, LEAD, { hip: 2, made: MADE.steel });
  }

  // Westminster Hall, five hundred years older than the rest
  const HALL = box([-60.5, -39, 9.4, 84]);
  walls(b, HALL, (i, wide) => {
    b.quad([-wide / 2, -4, 0], [wide / 2, -4, 0], [wide / 2, 13.5, 0], [-wide / 2, 13.5, 0], ANSTON, MADE.stone);
    if (i === 3) for (let k = 0; k < 12; k++) { pane(b, (k - 5.5) * 6.2, 7, 2.6, 5.5, { point: 0.4, lights: 2, color: ANSTON }); rib(b, (k - 5) * 6.2, -4, 11, 1.3, 4.5, ANSTON); }
    if (i === 2) { pane(b, 0, 7, 8, 13, { point: 0.5, lights: 8, across: 2, color: ANSTON, z: 0.2 }); for (const x of [-10.5, 10.5]) shaft(b, x, 0, 4, [[3.2, -4], [3.2, 26], [3.5, 26.3], [3.5, 28]], ANSTON); }
  });
  roof(b, HALL, 13.4, 15, [0.105, 0.095, 0.080], { wall: ANSTON, made: MADE.timber });

  // The river laps at the pavilions, and between them there's a terrace. Its wall has a broad foot, for the bank isn't as steep as it should be
  b.box(52.8, -3, 0, 12.4, 3, 209, [0.17, 0.145, 0.11], MADE.stone);
  b.box(53.5, -10, 0, 16.5, 8.4, 276, [0.13, 0.115, 0.09], MADE.stone);
  for (const s of [-1, 1]) {
    const [far, near] = [s > 0 ? [124.8, 133.4] : [-132, -123.6], s > 0 ? [104.7, 113.2] : [-112, -103.6]];
    for (const [where, high] of [[[46.7, 57.4, ...far], 30.5], [[46.7, 57.4, ...near], 30.5], [[36.8, 47.2, ...(s > 0 ? [31.8, 39.8] : [-39, -31])], 34.5]]) {
      walls(b, box(where), (i, wide) => {
        b.quad([-wide / 2, -9, 0], [wide / 2, -9, 0], [wide / 2, high, 0], [-wide / 2, high, 0], ANSTON, MADE.stone);
        for (const [y, tall] of [[1, 3], [6, 5.6], [14, 6.6], [23, 4.8]]) { pane(b, 0, y, 3.2, tall, { lights: 3, across: 1, color: ANSTON, z: 0.3 }); ledge(b, wide, y + tall + 0.6, 0.4, 0.3, ANSTON); }
        for (let x = -2.5; x < 3; x++) pinnacle(b, x * 1.3, high - 0.1, 0, 0.5, 2, ANSTON, 0.3);
      });
      turrets(b, box(where), high, 1.02, 12.5);
    }
    const link = box([46.7, 57, min(near[1], far[1]), max(near[0], far[0])]);
    walls(b, link, (i, wide) => { b.quad([-wide / 2, -9, 0], [wide / 2, -9, 0], [wide / 2, 25, 0], [-wide / 2, 25, 0], ANSTON, MADE.stone); if (i === 1) bays(b, wide, 25, 3, RIVER); });
    roof(b, link, 24.4, 5, LEAD, { hip: 2, made: MADE.steel });
  }

  // Shafts that let out stale air, made to look like church towers
  for (const [x, y, r, low, high] of [[-8, -34.6, 3.3, 34, 47], [0.5, 85.8, 2, 38, 50], [34.6, 107.4, 2.7, 28, 38], [34.5, -105.7, 2.7, 28, 38], [-34, -58.4, 4.4, 30, 31]]) {
    shaft(b, x, -y, 4, [[r, 10], [r, low], [r + 0.3, low + 0.3], [r + 0.3, low + 0.9], [r * 0.7, low + 1]], ANSTON);
    if (high > low + 2) shaft(b, x, -y, 8, [[r * 0.7, low + 1], [r * 0.7, low + (high - low) * 0.5], [r * 0.85, low + (high - low) * 0.52], [r * 0.4, low + (high - low) * 0.66], [0.1, high]], CAST, MADE.steel);
    for (const u of [-r, r]) for (const v of [-r, r]) pinnacle(b, x + u, low, -y + v, 0.8, 5, ANSTON);
  }
  centralTower(b);
  b.at(-29.45, 0, 121.85, 0, () => victoriaTower(b));
}

function centralTower(b) {
  shaft(b, 0, 0, 8, [[8, 20], [8, 56.6], [8.3, 57], [8.3, 57.8], [4.6, 58.6], [4.3, 60], [4.1, 71.6], [4.4, 72], [3.1, 72.6], [0.12, 90], [0.1, 91.4]], ANSTON);
  around(b, 8, 8, (i) => {
    for (const x of [-1.5, 1.5]) pane(b, x, 32, 1.7, 22, { point: 0.6, lights: 2, across: 4, color: ANSTON });
    rib(b, 0, 20, 57, 0.7, 0.5, ANSTON);
  });
  around(b, 8, 4.15, () => pane(b, 0, 60.5, 1.7, 9.5, { point: 0.6, lights: 2, across: 1, color: ANSTON }));
  // A pinnacle on each corner, and more of them round the spire
  around(b, 8, 8.7, () => { shaft(b, 0, 0, 4, [[0.7, 20], [0.7, 59]], ANSTON); pinnacle(b, 0, 58.9, 0, 1.2, 7, ANSTON); }, Math.PI / 8);
  around(b, 8, 4.7, () => pinnacle(b, 0, 58, 0, 0.8, 18.5, ANSTON, 0.7), Math.PI / 8);
}

function victoriaTower(b) {
  const W = 10.1;
  shaft(b, 0, 0, 4, [[W, -4], [W, 74.5], [W - 0.4, 74.5], [W - 0.4, 73], [2, 73]], ANSTON);
  shaft(b, 0, 0, 4, [[W - 1.4, 73], [W - 2.8, 79.5], [W - 2.8, 80], [2, 80.1]], CAST, MADE.steel);
  sides(b, (side) => {
    b.at(0, 0, W, 0, () => {
      if (side % 3 === 0) {
        pane(b, 0, -3, 8.4, 17, { point: 0.35, steps: 8, z: 0.25 }); // where the sovereign goes in
        for (const s of [-1, 1]) rib(b, s * 5, -4, 14, 1.2, 0.7, ANSTON);
      }
      for (const y of [14.4, 22.6, 40.2, 46.6, 63.8, 70.6]) ledge(b, 2 * W, y, 0.55, 0.55, ANSTON);
      for (let i = -4; i <= 4; i++) {
        const x = i * 1.36;
        for (const [y, tall] of [[41.2, 4.6], [64.8, 5]]) pane(b, x, y, 0.75, tall, { point: 0.4 });
        for (const [y0, y1] of [[15, 22.6], [40.8, 46.6], [64.4, 70.6]]) for (const u of i === 4 ? [-0.68, 0.68] : [-0.68]) rib(b, x + u, y0, y1, 0.26, 0.3, ANSTON);
      }
      for (const x of [-4.1, 0, 4.1]) {
        for (const [y, tall, w] of [[23.8, 13, 2.5], [48, 12.2, 2.7]]) {
          pane(b, x, y, w, tall, { point: 0.7, lights: 3, across: 3, color: ANSTON });
          // The wall is thick there
          for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const p = head(w / 2 + 0.2, 0.7, 6).slice(3 * (s > 0), 4 + 3 * (s > 0)); const top = y + tall - 2.1; b.quad([x + p[i][0], top + p[i][1], 0.7], [x + p[i + 1][0], top + p[i + 1][1], 0.7], [x + p[i + 1][0], top + p[i + 1][1] + 0.7, 0.7], [x + p[i][0], top + p[i][1] + 0.7, 0.7], ANSTON, MADE.stone); }
          for (const s of [-1, 1]) rib(b, x + s * (w / 2 + 0.36), y - 0.6, y + tall - 1.8, 0.42, 0.7, ANSTON);
        }
        pinnacle(b, x, 60.2, 0.4, 0.4, 3.4, ANSTON, 0.1);
      }
      for (let i = -6; i <= 6; i++) pinnacle(b, i * 1.13, 74.3, 0, 0.55, i % 2 ? 2.4 : 4, ANSTON, 0.5);
    });
    // A lantern of two open storeys on each corner
    b.at(9.7, 0, 9.7, 0, () => {
      const R = 2.4;
      shaft(b, 0, 0, 8, [[R + 0.3, -4], [R + 0.3, 1.5], [R, 1.8], [R, 80.4], [R + 0.3, 80.8], [R + 0.3, 81.6], [R - 0.3, 81.8], [R - 0.3, 88], [R + 0.05, 88.5], [R + 0.05, 89.2], [1.45, 90], [0.95, 92], [0.4, 95.4], [0.12, 97]], ANSTON);
      for (const y of [14.4, 22.6, 40.2, 46.6, 63.8, 70.6]) shaft(b, 0, 0, 8, [[R, y - 0.2], [R + 0.35, y], [R + 0.35, y + 0.5], [R, y + 0.6]], ANSTON);
      for (const [y, tall, r] of [[75.6, 4.2, R], [82.4, 5, R - 0.3]]) around(b, 8, r, () => pane(b, 0, y, 0.95, tall, { point: 0.5 }));
      around(b, 8, R + 0.12, () => pinnacle(b, 0, 81.4, 0, 0.45, 3.6, ANSTON), Math.PI / 8);
      b.lathe([[0, 96.8], [0.42, 97.3], [0, 98.5]], GILT, MADE.metal, 6);
    });
    b.quad([-7.3, 79.9, 7.35], [7.3, 79.9, 7.35], [7.3, 81.2, 7.35], [-7.3, 81.2, 7.35], GILT, MADE.lattice, 0.06, [[0, 0], [14.6, 0], [14.6, 1.3], [0, 1.3]]);
    b.bar([2.6, 80, 2.6], [0.25, 92.5, 0.25], 0.5, GILT, MADE.metal);
  });
  // The flag flies from a gilded crown
  shaft(b, 0, 0, 4, [[0.5, 88], [1, 91], [0.5, 93]], GILT, MADE.metal);
  b.lathe([[0.28, 80], [0.14, 119.4], [0.4, 119.7], [0, 120.2]], CAST, MADE.steel, 8);
  const [BLUE, RED, WHITE] = [[0.012, 0.022, 0.14], [0.50, 0.012, 0.022], [0.66, 0.66, 0.66]];
  const wave = (x, y, side) => [x, y, side + 0.5 * sin(x * 0.9)];
  for (const [y0, y1, color, out] of [[111.5, 117, BLUE, 0], [113.3, 115.2, WHITE, 0.06], [113.7, 114.8, RED, 0.12]]) for (const s of [-1, 1]) for (let i = 0; i < 6; i++) b.quad(wave(0.2 + i * 1.7, y0, s * out), wave(1.9 + i * 1.7, y0, s * out), wave(1.9 + i * 1.7, y1, s * out), wave(0.2 + i * 1.7, y1, s * out), color, MADE.paint);
  for (const [w, color, out] of [[1.9, WHITE, 0.08], [1.1, RED, 0.14]]) for (const s of [-1, 1]) b.quad(wave(5.3 - w / 2, 111.5, s * out), wave(5.3 + w / 2, 111.5, s * out), wave(5.3 + w / 2, 117, s * out), wave(5.3 - w / 2, 117, s * out), color, MADE.paint);
}

// ---- the London Eye ----

/** Here the axle runs along z, from the river to the land */
function londonEye(b) {
  const [WHITE, GLOW, HIGH] = [[0.60, 0.61, 0.62], [1, 0.10, 0.34], 68.5];
  const at = (i, r, z) => { const a = (i / 64) * 2 * Math.PI; return [r * sin(a), HIGH + r * cos(a), z]; };
  const thin = (p, q, r = 0.13) => b.tube([p, q], r, WHITE, MADE.steel, 3);
  const [OUT, IN, WIDE] = [60.4, 54.3, 3.9];
  // The rim is three rings, two outside and one inside, with bars between them. It carries the lights
  for (const [r, z] of [[OUT, WIDE], [OUT, -WIDE], [IN, 0]]) b.tube(Array.from({ length: 65 }, (_, i) => at(i, r, z)), 0.34, GLOW, MADE.bulb, 5);
  for (let i = 0; i < 64; i++) {
    thin(at(i, OUT, -WIDE), at(i, OUT, WIDE), 0.17);
    thin(at(i, OUT, i % 2 ? -WIDE : WIDE), at(i + 1, OUT, i % 2 ? WIDE : -WIDE));
    for (const s of [-1, 1]) {
      thin(at(i, OUT, s * WIDE), at(i, IN, 0), 0.17);
      thin(at(i + (s > 0), OUT, s * WIDE), at(i + (s < 0), IN, 0));
    }
  }
  // Spokes, by turns to one end of the hub and to the other
  for (let i = 0; i < 64; i++) b.tube([at(i, 2.2, i % 2 ? 5.4 : -4.2), at(i, IN, 0)], 0.05, [0.36, 0.37, 0.38], MADE.steel, 3);
  // 32 capsules, for the 32 boroughs of London
  const HULL = [[-4.1, 0.05], [-3.4, 1.25], [-1.75, 1.95], [-1.35, 2.02], [1.35, 2.02], [1.75, 1.95], [3.4, 1.25], [4.1, 0.05]];
  for (let i = 0; i < 32; i++) {
    const [x, y] = at(i * 2 + 1, 65, 0);
    for (let k = 0; k + 1 < HULL.length; k++) {
      const row = ([z, r]) => Array.from({ length: 9 }, (_, j) => { const a = (j / 8) * 2 * Math.PI; return [x + r * cos(a), y + r * sin(a), z]; });
      const hoop = k === 2 || k === 4;
      b.skin([row(HULL[k + 1]), row(HULL[k])], hoop ? (i === 4 ? [0.5, 0.02, 0.02] : WHITE) : [0.13, 0.155, 0.155], hoop ? MADE.steel : MADE.window);
    }
    for (const s of [-1, 1]) thin(at(i * 2 + 1, 63.3, s * 1.55), at(i * 2 + 1, OUT, s * WIDE), 0.2);
  }
  // The axle hangs out over the river from two legs, held back by cables
  b.tube([-4.6, -4.4, 5.6, 5.8].map((z) => [0, HIGH, z]), (t) => (t < 0.3 || t > 0.7 ? 2.3 : 1.9), WHITE, MADE.steel, 14);
  b.tube([5.7, 12, 19.3].map((z) => [0, HIGH, z]), (t) => 1.6 - 0.9 * t, WHITE, MADE.steel, 12);
  for (const [z, r] of [[-4.61, 2.3], [19.31, 0.7]]) disc(b, HIGH, 0, r, z, WHITE, MADE.steel, 12);
  b.box(0, HIGH - 3.2, 13, 2.6, 0.5, 11, [0.05, 0.05, 0.055], MADE.steel);
  for (const s of [-1, 1]) {
    const [top, foot] = [[s * 1.2, HIGH - 1.4, 7.4], [s * 13.4, -2, 38.6]];
    b.tube([0, 0.15, 0.5, 0.85, 1].map((t) => along(top, foot, t)), (t) => 0.8 + 0.85 * sin(t * Math.PI), WHITE, MADE.steel, 12);
    b.box(foot[0], -2, foot[2] + 0.6, 5, 3, 5, [0.30, 0.29, 0.27], MADE.concrete);
    for (const z of [6, 19]) b.tube([[s * 1.2, HIGH, z], [s * 3, -1, 77]], 0.13, WHITE, MADE.steel, 4);
  }
  b.box(0, -2, 77, 9, 2.8, 4, [0.30, 0.29, 0.27], MADE.concrete);
  // The deck where one gets on, and the wheels that turn it all
  b.box(0, -0.6, 0, 62, 1.1, 19, [0.22, 0.215, 0.21], MADE.concrete);
  for (const x of [-26, -13, 0, 13, 26]) for (const z of [-7, 6]) b.box(x, -9, z, 1.6, 9, 1.6, [0.17, 0.165, 0.16], MADE.concrete);
  for (const x of [-23.8, 23.8]) for (const s of [-1, 1]) {
    b.box(x, 0.5, s * 7.6, 8.4, 7.4, 1.6, WHITE, MADE.steel);
    b.box(x, 7.9, s * 6.6, 9.6, 4.4, 3.4, [0.36, 0.37, 0.38], MADE.steel);
  }
  // The embankment, and a pier with a white awning
  const WALL = [0.20, 0.19, 0.165];
  b.prism([[-150, 10.5], [-39, 13.7], [123, 18.2], [123, 34], [-150, 34]], -9, 1.3, WALL, MADE.stone);
  run(b, [[-150, 10.6], [-39, 13.8], [123, 18.3]], [[0, 1.2], [0, 2.3], [-0.5, 2.3], [-0.5, 1.2]], WALL, { open: true });
  b.box(-1, -4.2, -46.5, 100, 2.6, 10, [0.22, 0.225, 0.23], MADE.steel);
  roof(b, [-38, 32, -51, -43], 1.2, 1.6, [0.62, 0.62, 0.60], { made: MADE.paint });
  for (const x of [-33.8, 33]) b.bar([x, -1.4, -42], [x, 1.2, 12], 2.6, [0.40, 0.41, 0.42], MADE.steel, 0.5);
}

// ---- the Shard ----

/** Eight leaning sheets of glass that nowhere touch, each with a top of its own */
function theShard(b) {
  const [GLASSY, STEEL] = [[0.42, 0.48, 0.50], [0.36, 0.38, 0.39]];
  // Corners on the ground and 252 m up, metres east and north, and how high the sheet from there to the next one goes at either end
  const CORNERS = [
    [-26.3, 12.3, -7.5, -0.9, 306, 310], [-2.7, 32.9, -0.1, 6.3, 296, 288], [16.5, 21, 5.6, 2.1, 303, 306], [32, 5, 10.3, -1.3, 292, 300],
    [21, -28, 6.4, -10.9, 304, 297], [3.3, -39.9, 1.4, -14.1, 309, 301], [-15, -27.2, -4.2, -10.2, 295, 302], [-35, -13.5, -9.4, -6.6, 308, 298],
  ];
  const at = ([x, y, u, v], h) => [mix(x, u, h / 252), h, -mix(y, v, h / 252)];
  b.part++;
  CORNERS.forEach((c, i) => {
    const next = CORNERS[(i + 1) % 8];
    const wide = hypot(next[0] - c[0], next[1] - c[1]);
    // Its edges keep away from the corners, further up by a greater part of what's left
    const on = (side, h) => { const w = wide * mix(1, 0.27, h / 252); return along(at(c, h), at(next, h), side ? 1 - 0.7 / w : 0.7 / w); };
    const sheet = (l0, r0, l1, r1, made, vary, uv) => b.quad(on(1, r0), on(0, l0), on(0, l1), on(1, r1), GLASSY, made, vary, [[1, r0], [0, l0], [0, l1], [1, r1]].map(([t, h]) => uv(t * wide * mix(1, 0.27, h / 252), h)));
    for (let k = 0; k < 6; k++) sheet(k * 44 - 6 * !k, k * 44 - 6 * !k, k * 44 + 44, k * 44 + 44, MADE.facade, 0.15, (x, y) => [x, y]);
    // The last forty metres are open to the wind
    sheet(264, 264, c[4], c[5], MADE.ropes, 0.055, (x, y) => [y, x]);
    for (const [side, top] of [[0, c[4]], [1, c[5]]]) b.tube([on(side, 262), on(side, top + 0.5)], 0.22, STEEL, MADE.steel, 4);
  });
  const inner = (h, f) => CORNERS.map((c) => { const [x, y, z] = at(c, h); return [mix(1.5, x, f), y, mix(4, z, f)]; }).reverse();
  loft(b, [inner(-6, 0.95), inner(245, 0.84), inner(245.1, 0.1)], [0.10, 0.12, 0.13], MADE.facade, 0.15);
  for (let h = 252; h < 300; h += 8) loft(b, [inner(h, 0.75), inner(h + 0.5, 0.75), inner(h + 0.55, 0.1)], STEEL, MADE.steel);
  b.lathe([[2.4, 245], [1.6, 290], [0.3, 306]], STEEL, MADE.steel, 8);
  b.at(1.5, 0, 4, 0, () => b.box(0, 306, 0, 0.8, 0.8, 0.8, [1, 0.05, 0.03], MADE.bulb));
  // Lower ones lean against it on the side of the station
  for (const [ring, high] of [[[[20.3, 28.9], [35.7, 42.3], [26.6, 61.4], [9.2, 45.4], [3.3, 39.9]], 70], [[[29.4, 8.3], [38.7, 15.7], [26.5, 31.2], [21.6, 27.6]], 74]]) b.prism(ring, -6, high, GLASSY, MADE.facade, { vary: 0.15, taper: 0.86, middle: [14, 26] });
}

// ---- St Paul's ----

const [PORTLAND, SHEETS] = [[0.40, 0.385, 0.35], [0.30, 0.32, 0.335]];

function stPauls(b) {
  // Half its ground plan from the west front along the south side to the east end: metres to the south and to the east of the dome
  const HALF = [[9.6, -77.2], [9.6, -84.2], [27.4, -84.2], [27.4, -53.8], [18.8, -53.8], [18.8, -25.2], [25.2, -25.2], [25.2, -18.6], [36.9, -18.6], [36.9, 18.6], [25.2, 18.6], [25.2, 24.9], [18.9, 24.9], [18.9, 63], [8.8, 63], [6.9, 67], [2.8, 69.6]];
  const PLAN = [...HALF, ...HALF.map(([x, y]) => [-x, y]).reverse()].map(([x, y]) => [x, -y]);
  // Where along each of these walls there are pairs of pilasters, and windows
  const BAYS = [, [[-3.3, 7.4], [2, -6.9]], [[-13.4, -3.1, 1.1, 12.6], [-8.3, 7]], [[-2.8], [1]], [[-12.8, -5.1, 5.4, 13.2], [-9, 0.1, 9.6]], [[], [-0.5]], [[-2, 2], []], [[-4.6, 4.6], [0]],
    [[-17, -9.4, 9.4, 17], [-13.2, 13.2]], [[-4.6, 4.6], [0]], [[-2, 2], []], [[], [0.5]], [[-17.6, -9.9, 0.4, 10.6, 17.9], [-13.8, -4.8, 5.5, 14.2]], [[-3.8, 3.8], [0]], [[], []], [[], [0]]];
  const [LOW, HIGH] = [[3.3, 18.2], [22.5, 33]];
  run(b, PLAN, [[0.5, -4], [0.5, 3], [0, 3.3], [0, 18.2], [0.35, 18.3], [0.35, 20], [1.3, 20.7], [1.3, 21.2], [0.1, 21.5], [0.1, 22.3], [0, 22.5], [0, 33], [0.35, 33.1], [0.35, 34.4], [1.5, 35], [1.5, 35.4], [0, 35.5], [-0.6, 35.5]], PORTLAND);
  faces(b, PLAN, (i, wide) => {
    const side = i < HALF.length ? 1 : -1;
    const [pairs, windows] = BAYS[side > 0 ? i : PLAN.length - 2 - i] ?? [[], []];
    for (const x of pairs) for (const u of [-0.95, 0.95]) {
      pilaster(b, side * x + u, ...LOW, 1.25, 0.35, PORTLAND);
      pilaster(b, side * x + u, ...HIGH, 1.05, 0.3, PORTLAND);
    }
    for (const x of windows) b.at(side * x, 0, 0, 0, () => {
      const w = min(3.2, wide / 3);
      pane(b, 0, 8, w, 7.6, { point: 0, lights: 3, across: 3, bar: 0.1, color: [0.12, 0.12, 0.115], steps: 6 });
      for (const s of [-1, 1]) { rib(b, s * (w / 2 + 0.25), 7.6, 14.2, 0.5, 0.35, PORTLAND); rib(b, s * (w / 2 + 0.1), 23.9, 29.3, 0.5, 0.6, PORTLAND); }
      ledge(b, w + 1, 7.2, 0.4, 0.5, PORTLAND);
      // Above, only the frame of one: these walls are a screen that hides buttresses
      b.quad([-w / 2, 23.9, 0.04], [w / 2, 23.9, 0.04], [w / 2, 29.3, 0.04], [-w / 2, 29.3, 0.04], PORTLAND.map((v) => v * 0.55), MADE.stone);
      gable(b, w + 1.6, 29.8, 0.9, 0.7, { frame: 0.35, deep: 0.3, back: 0.7, color: PORTLAND });
    });
  });
  // Balustrades, but on the west front there are towers
  balustrade(b, PLAN.slice(3, PLAN.length - 3).map(([x, z]) => [x * 0.988, z]), 35.5, 2.1, PORTLAND, true);
  // Roofs behind them
  for (const [box, y, rise] of [[[-8, 8, -66, 80], 34.4, 3.8], [[-37, 37, -8, 8], 34.4, 3.8], [[8, 17.5, 24, 54], 25, 0.8], [[-17.5, -8, 24, 54], 25, 0.8], [[8, 17.5, -62, -24], 25, 0.8], [[-17.5, -8, -62, -24], 25, 0.8]]) {
    roof(b, box, y, rise, SHEETS, { made: MADE.steel });
    walls(b, box, (i, wide) => { b.quad([-wide / 2, 20, 0], [wide / 2, 20, 0], [wide / 2, y, 0], [-wide / 2, y, 0], PORTLAND, MADE.stone); });
  }
  b.box(0, 20, 0, 50, 14.9, 37, PORTLAND, MADE.stone);
  b.box(0, 20, 0, 37, 14.8, 49, PORTLAND, MADE.stone);
  for (const s of [-1, 1]) b.box(s * 20.5, 20, 62, 13, 14.7, 16, SHEETS, MADE.steel);

  westFront(b);
  for (const s of [-1, 1]) {
    b.at(s * 20.5, 0, 77.2, 0, () => westTower(b, s > 0));
    b.at(s * 36.9, 0, 0, s * QUARTER, () => southDoor(b));
  }
  stPaulsDome(b);
  // The photograph shows it all lying to one side
  const YARD = [[34, -98], [34, -48], [26, -46], [26, -31], [50, -26], [50, 26], [26, 31], [25, 70], [10, 76]];
  b.prism([...YARD, ...YARD.map(([x, y]) => [-x, y]).reverse()].map(([x, y]) => [x, -y]), -4, 0.12, [0.20, 0.19, 0.175], MADE.concrete);
}

/** Two rows of columns one above the other, a gable over them, and steps up to them all */
function westFront(b) {
  for (let i = 0; i < 11; i++) b.box(0, i * 0.3 - 1, 86.6 + (11 - i) * 0.32, 39 + (11 - i) * 0.6, 1.3, 7 + (11 - i) * 0.7, PORTLAND.map((v) => v * 0.8), MADE.stone);
  b.box(0, -2, 81, 19.4, 5.3, 9, PORTLAND, MADE.stone);
  for (const [rows, y0, y1, r] of [[[-14.75, -9.05, -3.3, 3.3, 9.05, 14.75], 3.3, 18.2, 0.76], [[-9.05, -3.3, 3.3, 9.05], 22.4, 33, 0.62]]) for (const x of rows) for (const u of [-0.95, 0.95]) column(b, x + u, 85.6, y0, y1, r, PORTLAND);
  const band = (half, z0, z1, y, tall, out) => run(b, [[-half, z1], [half, z1], [half, z0], [-half, z0]], [[-1, y], [0, y], [0, y + tall * 0.6], [out, y + tall * 0.8], [out, y + tall], [-1.5, y + tall + 0.1]], PORTLAND);
  band(17, 84, 86.5, 18.2, 3.2, 1);
  band(11.1, 77, 86.4, 33, 2.4, 1.3);
  b.box(0, 18.3, 81, 19.2, 3.4, 9, PORTLAND, MADE.stone);
  b.box(0, 33.1, 81, 19.2, 2.2, 10, PORTLAND, MADE.stone);
  gable(b, 24.8, 35.6, 5.8, 87.7, { frame: 0.9, deep: 1.1, back: 12, color: PORTLAND });
  // Saint Paul on the road to Damascus, as rough as it looks from below
  for (let i = -5; i < 6; i++) statue(b, i * 1.35 + luck(i + 9) * 0.6, 35.6, 86.8, (5.6 - abs(i) * 0.75) * (0.72 + 0.25 * luck(i + 20)), PORTLAND);
  statue(b, 0, 42.4, 86.6, 4.2, PORTLAND);
  for (const s of [-1, 1]) { b.box(s * 11.6, 35.4, 85.6, 2.2, 2.2, 2.2, PORTLAND, MADE.stone); statue(b, s * 11.6, 37.6, 85.6, 3.9, PORTLAND); }
  // Doors, and the window over the middle one
  b.at(0, 0, 77.2, 0, () => {
    pane(b, 0, 3.3, 3.2, 10, { z: 0.1 });
    for (const s of [-1, 1]) { pane(b, s * 6.2, 3.3, 2, 6, { z: 0.1 }); rib(b, s * 2.1, 3.3, 14, 0.9, 0.5, PORTLAND); }
    pane(b, 0, 23, 3.4, 8.6, { z: 0.1, point: 0, lights: 3, across: 4, bar: 0.12, color: [0.12, 0.12, 0.115] });
  });
}

function westTower(b, clock) {
  // A square storey for the clock, whose hood breaks through its cornice. Only the south tower ever got one
  shaft(b, 0, 0, 4, [[6.8, 33], [6.8, 37.9], [5.7, 38], [5.7, 43], [6.2, 43.3], [6.2, 43.7], [4.5, 43.8]], PORTLAND);
  sides(b, (side) => {
    b.at(0, 0, 5.7, 0, () => {
      const hood = Array.from({ length: 8 }, (_, i) => { const a = mix(-1.25, 1.25, i / 7); return [3.2 * sin(a), 41 + 3.6 * cos(a) + 0.4]; });
      for (let i = 0; i < 7; i++) {
        const [p, q] = [hood[i], hood[i + 1]];
        b.quad([p[0], 41, 0.35], [q[0], 41, 0.35], [...q, 0.35], [...p, 0.35], PORTLAND, MADE.stone);
        b.quad([...p, 0.8], [...q, 0.8], [...q, -4], [...p, -4], SHEETS, MADE.steel);
        b.quad([p[0] * 0.92, p[1] - 0.45, 0.8], [q[0] * 0.92, q[1] - 0.45, 0.8], [...q, 0.8], [...p, 0.8], PORTLAND, MADE.stone);
      }
      disc(b, 41.2, 0, 1.55, 0.5, GLASS, MADE.window, 16);
      if (clock && side !== 2) {
        disc(b, 41.2, 1.5, 2.5, 0.52, [0.012, 0.012, 0.014], MADE.paint, 16);
        for (const r of [1.5, 2.36]) disc(b, 41.2, r, r + 0.14, 0.56, GILT, MADE.metal, 16);
        for (let h = 0; h < 12; h++) stroke(b, 41.2, h, 1.7, 2.3, 0.3 + 0.12 * (h % 3), 0.3 + 0.12 * (h % 3), 0.56, GILT, 0, MADE.metal);
        for (const [h, r] of [[10.15, 1.3], [1.8, 2.1]]) stroke(b, 41.2, h, -0.4, r, 0.3, 0.12, 0.62, GILT, 0, MADE.metal);
      } else disc(b, 41.2, 1.55, 2.5, 0.5, PORTLAND, MADE.stone, 16);
      disc(b, 41.2, 2.5, 2.8, 0.7, PORTLAND, MADE.stone, 16);
    });
    b.box(6, 35.5, 6, 2, 2.2, 2, PORTLAND, MADE.stone);
    statue(b, 6, 37.7, 6, 2.6, PORTLAND);
    b.at(5.2, 0, 5.2, 0, () => b.lathe([[0.7, 43.7], [0.3, 44.4], [0.55, 45.2], [0.1, 46.2]], PORTLAND, MADE.stone, 6));
  });
  // Above that it's as lively as such a thing can be: corners that come forward, sides that bulge
  const SIDE = [[-3.35, 5.35], [-2.35, 4.3], [-0.85, 4.8], [0.85, 4.8], [2.35, 4.3], [3.35, 5.35]];
  const LINE = [0, 1, 2, 3].flatMap((i) => SIDE.map(([x, z]) => [[x, z], [z, -x], [-x, -z], [-z, x]][i]));
  run(b, LINE, [[0.35, 43], [0.35, 45], [0, 45.2], [0, 46.6], [0.15, 46.7], [0.15, 46.9], [-2, 47]], PORTLAND);
  run(b, LINE, [[-1.6, 53.2], [0, 53.2], [0, 54.1], [0.7, 54.5], [0.7, 54.9], [-1.5, 55]], PORTLAND);
  shaft(b, 0, 0, 8, [[3.1, 46.9], [3.1, 53.3]], PORTLAND);
  sides(b, () => {
    for (const s of [-1, 1]) { column(b, s * 3.2, 4.75, 46.9, 53.2, 0.42, PORTLAND, { n: 6 }); column(b, s * 1.35, 4.3, 46.9, 53.2, 0.42, PORTLAND, { n: 6 }); }
    column(b, 4.75, 3.2, 46.9, 53.2, 0.42, PORTLAND, { n: 6 });
    column(b, -4.75, 3.2, 46.9, 53.2, 0.42, PORTLAND, { n: 6 });
    b.at(0, 0, 3.1, 0, () => pane(b, 0, 47.4, 1.7, 5.4, { across: 1, bar: 0.5, color: PORTLAND }));
    for (const [x, z] of [[-3, 5], [3, 5], [0, 4.6]]) b.at(x, 0, z, 0, () => b.lathe([[0.2, 54.9], [0.42, 55.7], [0.15, 56.2], [0.22, 56.5], [0, 56.8]], PORTLAND, MADE.stone, 5));
  });
  shaft(b, 0, 0, 8, [[4.1, 54.9], [3.5, 55.8], [3.1, 57], [3.4, 57.1], [3.4, 57.4], [2.45, 57.5], [2.4, 59.4], [2.85, 59.7], [2.85, 60], [2.2, 60.1], [2.15, 61.1], [2.35, 61.3]], PORTLAND);
  around(b, 8, 2.44, (i) => { pane(b, 0, 57.6, 0.85, 1.7, { point: 0 }); if (i % 2) b.at(0, 0, 0.9, 0, () => b.lathe([[0.3, 57.4], [0.12, 57.9], [0.25, 58.4], [0, 58.9]], PORTLAND, MADE.stone, 5)); });
  b.lathe([[2.35, 61.3], [1.75, 62], [1.4, 63.1], [1.45, 63.3], ...bowl([1.35, 63.4], [0.5, 64.7], 4)], SHEETS, MADE.steel, 16);
  b.lathe([[0.62, 64.6], [0.5, 65.2], [0.2, 65.7], [0.25, 66], [0.52, 66.5], [0.42, 67.1], [0, 67.7]], GILT, MADE.metal, 8);
}

/** Half a round temple before the door of the south side, and of the north */
function southDoor(b) {
  const half = (r, n = 10) => Array.from({ length: n + 1 }, (_, i) => { const a = mix(-QUARTER, QUARTER, i / n); return [r * sin(a), r * cos(a)]; });
  for (const [r, y] of [[9.4, 0.7], [8.9, 1.4], [8.4, 2.1], [7.9, 2.7], [7.4, 3.3]]) b.prism(half(r), -2, y, PORTLAND, MADE.stone);
  for (let i = 0; i < 6; i++) { const a = mix(-1.36, 1.36, i / 5); column(b, 6.5 * sin(a), 6.5 * cos(a), 3.3, 15, 0.58, PORTLAND); }
  run(b, half(6.9), [[-1.2, 15], [0, 15], [0, 16.6], [0.8, 17.1], [0.8, 17.6], [-0.2, 17.8], [-0.2, 18.6], [-0.7, 18.7]], PORTLAND, { open: true });
  b.skin(bowl([6.3, 18.6], [0.01, 23], 5).map(([r, y]) => half(r).map(([x, z]) => [x, y, z])), SHEETS, MADE.steel);
  pane(b, 0, 3.3, 3, 8, { z: 0.1 });
  pane(b, 0, 23.6, 4, 8.6, { z: 0.15, point: 0, lights: 3, across: 4, bar: 0.12, color: [0.12, 0.12, 0.115] });
  gable(b, 20, 35.5, 4.6, 1.5, { frame: 0.7, deep: 0.9, back: 12, color: PORTLAND });
  for (const [x, y] of [[-14.5, 37.6], [-10, 37.6], [0, 41], [10, 37.6], [14.5, 37.6]]) statue(b, x, y - 0.3, 0.4, 3.6, PORTLAND);
}

function stPaulsDome(b) {
  b.lathe([[20.3, 34], [20.3, 42.5], [20.75, 42.7], [20.75, 43.3], [16.2, 43.4]], PORTLAND, MADE.stone, 48);
  b.lathe([[16.2, 43.4], [16.2, 55.3], [20.35, 55.3], [20.35, 56.7], [21.2, 57.2], [21.2, 57.9], [16, 58]], PORTLAND, MADE.stone, 48);
  around(b, 32, 19.75, (i) => {
    column(b, 0, 0, 43.3, 55.3, 0.62, PORTLAND, { n: 6 });
    b.at(0, 0, 16.2 - 19.75, 0, () => { rib(b, 0, 43.4, 55.2, 1, 0.35, PORTLAND); });
  }, Math.PI / 32);
  // One gap in four is filled, which holds the thrust of the dome
  around(b, 32, 16.2, (i) => {
    if (i % 4 !== 2) { pane(b, 0, 44, 1.7, 5.2, {}); return; }
    b.box(0, 43.3, 1.8, 2.7, 12, 3, PORTLAND, MADE.stone);
    b.at(0, 0, 3.3, 0, () => b.quad([-0.8, 45, 0.04], [0.8, 45, 0.04], [0.8, 51.6, 0.04], [-0.8, 51.6, 0.04], [0.30, 0.23, 0.13], MADE.stone));
  });
  balustrade(b, circle(20, 48), 58, 2.2, PORTLAND);
  b.lathe([[16.2, 57.9], [16.2, 67.1], [16.8, 67.6], [16.8, 68.3], [16.2, 68.4], [16.2, 68.9], [15.8, 69], [15.8, 69.6], [15.4, 69.65]], PORTLAND, MADE.stone, 48);
  around(b, 32, 16.2, () => pane(b, 0, 64.6, 1.25, 1.5, {}));
  around(b, 32, 16.2, () => rib(b, 0, 58, 67.1, 0.85, 0.3, PORTLAND), Math.PI / 32);
  const line = bowl([15.5, 69.6], [4.3, 85.1], 8);
  b.lathe(line, SHEETS, MADE.steel, 32);
  ribs(b, 32, line, 1.1, 0.4, SHEETS.map((v) => v * 1.15), MADE.steel, Math.PI / 32);
  // The lantern stands on a cone of brick hidden in there
  b.lathe([[4, 84.8], [4.6, 85.6], [4.6, 86.9], [2, 87]], PORTLAND, MADE.stone, 32);
  bars(b, circle(4.5, 24), 86.9, 88.1, 0.4, [0.05, 0.05, 0.05]);
  shaft(b, 0, 0, 8, [[2.5, 86.9], [2.5, 88.6], [2.15, 88.8], [2.15, 95.4]], PORTLAND);
  sides(b, () => {
    b.box(0, 86.9, 2.5, 3.7, 1.9, 1.5, PORTLAND, MADE.stone);
    b.box(0, 95.3, 2.5, 3.9, 1.6, 1.6, PORTLAND, MADE.stone);
    for (const s of [-1, 1]) { column(b, s * 1.45, 2.85, 88.8, 95.3, 0.3, PORTLAND, { n: 6 }); b.at(s * 1.5, 0, 2.9, 0, () => b.lathe([[0.28, 96.9], [0.1, 97.6], [0.22, 98], [0, 98.6]], PORTLAND, MADE.stone, 5)); }
    b.at(0, 0, 2.15, 0, () => pane(b, 0, 89.2, 1.3, 5.2, {}));
    b.at(0, 0, 1.95, 0, () => disc(b, 98.7, 0, 0.5, 0.06, GLASS, MADE.window, 12));
  });
  shaft(b, 0, 0, 8, [[2.9, 95.4], [2.9, 96.8], [1.95, 96.9], [1.95, 100], [2.3, 100.2], [2.3, 100.5]], PORTLAND);
  b.lathe(bowl([2.1, 100.5], [0.5, 102.9], 5), SHEETS, MADE.steel, 16);
  b.lathe([[0.6, 102.8], [0.75, 103.4], [0.35, 104.4], [0.45, 105.4], [0.9, 106.2], [0.95, 106.7], [0.7, 107.4], [0.2, 107.7]], GILT, MADE.metal, 12);
  b.box(0, 107.6, 0, 0.36, 3.7, 0.36, GILT, MADE.metal);
  b.box(0, 109.7, 0, 3.1, 0.4, 0.36, GILT, MADE.metal);
}

// ---- the Arc de Triomphe ----

const LUTETIAN = [0.350, 0.302, 0.222]; // what Paris is built of

function arcDeTriomphe(b) {
  const S = LUTETIAN;
  const [W, D, IN, SIDE] = [22.41, 11.1, 7.31, 4.22]; // half as wide and as deep as it is, as its great arch is wide, and the one across
  const [GREAT, SMALL, TOP] = [21.88, 14.46, 32.2]; // where they begin to curve, and where the walls end
  const on = (x, y, z) => [x, y, z];
  const block = (x0, x1, z0, z1) => [[x0, z1], [x1, z1], [x1, z0], [x0, z0]];
  const archivolt = (half, spring, wide, steps) => trim(b, archway(0, half, spring, spring, 0, steps), [[0, -0.1], [0, 0.22], [wide * 0.5, 0.22], [wide * 0.5, 0.34], [wide, 0.34], [wide, 0]], S, { open: true });

  for (const half of [0, 1]) b.at(0, 0, 0, half * Math.PI, () => {
    b.at(0, 0, D, 0, () => {
      opening(b, on, [-W, W, -3, TOP], [-IN, IN, -3, GREAT], S, MADE.stone, { steps: 16 });
      archivolt(IN, GREAT, 1.3, 16);
      rib(b, 0, 28.9, TOP, 1.5, 1, S);
      for (const s of [-1, 1]) {
        // Fame, with her wings, fills the corner over the arch
        relief(b, s > 0 ? [3, 9.4, 25, 32] : [-9.4, -3, 25, 32], 0.36, person(s * 8.3, 25.9, 6.4, { lean: s * -0.42, stride: 0.05, wings: 0.34, arms: s > 0 ? [-1.2, 1.9] : [-1.9, 1.2] }), S);
        b.at(s * 15.2, 0, 0, 0, () => {
          panel(b, 11.4, 23.9, 30.1, S);
          trophy(b, S, s);
        });
      }
      crownOf(b, 2 * W, 11, S);
    });
    b.at(W, 0, 0, QUARTER, () => {
      opening(b, on, [-D, D, -3, TOP], [-SIDE, SIDE, -3, SMALL], S, MADE.stone, { deep: W - IN, steps: 12 });
      archivolt(SIDE, SMALL, 0.85, 12);
      rib(b, 0, 18.4, 19.7, 1, 0.8, S);
      for (const s of [-1, 1]) rib(b, s * (SIDE + 0.42), 1, SMALL, 0.84, 0.3, S);
      panel(b, 18.2, 23.9, 30.1, S);
      crownOf(b, 2 * D, 5, S);
    });
    // Inside the great arch, and the coffers of its vault
    b.at(IN, 0, 0, -QUARTER, () => {
      opening(b, on, [-D, D, -3, GREAT], [-SIDE, SIDE, -3, SMALL], S, MADE.stone, { steps: 12 });
      archivolt(SIDE, SMALL, 0.85, 12);
    });
    for (const s of [-1, 1]) {
      const pier = block(IN, W, s > 0 ? SIDE : -D, s > 0 ? D : -SIDE);
      run(b, pier, [[0.6, -3], [0.6, 0.8], [0.3, 1.1], [0.3, 4.9], [0.6, 5.1], [0.6, 5.5], [0, 5.65]], S);
      b.box((IN + W) / 2, 13.7, s * SIDE, W - IN - 0.2, 0.8, 0.7, S, MADE.stone);
    }
    run(b, block(IN, W, -D, D), [[0, 19.4], [0.22, 19.5], [0.22, 21], [0.75, 21.3], [0.75, 21.8], [0, 21.95]], S);
  });
  const vault = archway(0, IN, GREAT, GREAT, 0, 16);
  b.skin(vault.map(([x, y]) => [[x, y, -D], [x, y, D]]), S, MADE.stone);
  const rail = (p, q, r) => { b.part++; for (let i = 0; i < 3; i++) b.quad(p(r[i]), q(r[i]), q(r[i + 1]), p(r[i + 1]), S, MADE.stone); };
  const inner = (i, d) => [vault[i][0] * (1 - d / IN), GREAT + (vault[i][1] - GREAT) * (1 - d / IN)];
  for (let k = 0; k <= 8; k++) for (let i = 0; i < 16; i++) { const z = (k / 4 - 1) * (D - 0.5); rail(([d, e]) => [...inner(i + 1, d), z + e], ([d, e]) => [...inner(i, d), z + e], [[0, 0.35], [0.4, 0.35], [0.4, -0.35], [0, -0.35]]); }
  for (let i = 2; i < 15; i += 2) { const [c, d] = [vault[i][0] / IN, (vault[i][1] - GREAT) / IN]; b.bar([c * 7.2, GREAT + d * 7.2, -D + 0.1], [c * 7.2, GREAT + d * 7.2, D - 0.1], 0.6, S, MADE.stone); }

  // The entablature, an attic, and a terrace on top of it all
  const ALL = block(-W, W, -D, D);
  run(b, ALL, [[0, TOP - 0.1], [0.25, TOP], [0.25, 33.1], [0.5, 33.2], [0.5, 33.6], [0.05, 33.65], [0.05, 35.9], [0.5, 36.1], [0.5, 36.6], [0.6, 37.7], [1.9, 37.8], [1.9, 38.5], [2.2, 39.4], [2.2, 39.8], [0, 40.1],
    [0, 40.9], [-0.25, 41], [-0.25, 46.2], [0.1, 46.3], [0.8, 46.8], [0.8, 47.3], [0.1, 47.4], [0.1, 48.6], [-0.35, 48.6], [-0.35, 47]], S);
  b.box(0, 46.3, 0, 2 * W - 0.6, 0.8, 2 * D - 0.6, S.map((v) => v * 0.8), MADE.stone);
  b.prism(circle(54, 40), -6, 0.12, [0.19, 0.18, 0.165], MADE.concrete);
  b.box(0, 0.1, 5.5, 0.7, 0.45, 0.7, [1, 0.42, 0.08], MADE.bulb); // the flame over the unknown soldier
}

/** A scene in a frame */
function panel(b, wide, y0, y1, color) {
  const [w, o] = [wide / 2, 0.7];
  trim(b, [[w - o, y0 + o], [w - o, y1 - o], [o - w, y1 - o], [o - w, y0 + o]], [[0, 0.05], [0, 0.4], [o, 0.4], [o, 0]], color);
  b.quad([o - w, y0 + o, 0.06], [w - o, y0 + o, 0.06], [w - o, y1 - o, 0.06], [o - w, y1 - o, 0.06], color.map((v) => v * 0.8), MADE.stone);
  b.at(0, y0 + o, 0.08, 0, () => relief(b, [o - w, w - o, 0, y1 - y0 - 2 * o], 0.34, battle(2 * (w - o), y1 - y0 - 2 * o, b.part), color));
}

/** What the frieze and the attic have on them: people, brackets, shields between pilasters, and heads along the top */
function crownOf(b, wide, shields, color) {
  b.at(0, 0, 0.06, 0, () => carving(b, wide - 0.4, 33.7, 35.8, 0.75, 0.42, color));
  const n = round(wide / 1.15);
  for (let i = 0; i < n; i++) rib(b, ((i + 0.5) / n - 0.5) * wide, 36.7, 37.75, 0.55, 1.6, color);
  const step = (wide - 1.8) / shields;
  b.at(0, 0, -0.25, 0, () => {
    for (let i = 0; i <= shields; i++) rib(b, (i - shields / 2) * step, 41, 46.2, 1.25, 0.3, color);
    for (let i = 0; i < shields; i++) {
      const x = (i - (shields - 1) / 2) * step;
      if (shields < 6 && x === 0) pane(b, 0, 41.8, 2, 3.6, { lights: 2, across: 1, color });
      else boss(b, x, 43.7, 1.05, 0.35, color);
    }
  });
  const heads = round(wide / 3);
  for (let i = 0; i < heads; i++) shaft(b, ((i + 0.5) / heads - 0.5) * wide, -0.1, 4, [[0.55, 48], [0.6, 49], [0.2, 49.54]], color);
}

/** Heroes on a pedestal, and somebody winged above who calls them to arms. side: which way they march */
function trophy(b, color, side) {
  b.box(0, -2, 0.9, 6.6, 7.6, 2.6, color, MADE.stone);
  const crowd = [[-2.3, 0, 5, -0.05, 0.3, -2.3, 1.9], [-1, 0, 5.6, 0.12, 1.1, -2.6, 0.7], [0.5, 0, 6, -0.1, 1.3, -0.7, 2.2], [2, 0, 5.2, 0.08, 0.5, -2.5, 2.6], [-1.7, 2.8, 5, 0.1, 0.5, -0.5, 2.3], [0.4, 3.2, 5, 0, 0.7, -2.4, 0.4], [1.9, 2.9, 5, -0.12, 0.2, -2.7, 2.7]]
    .flatMap(([x, y, h, lean, z, left, right]) => person(side * x * 1.2, y, h, { lean: side * lean, z, arms: side > 0 ? [left, right] : [-right, -left], stride: 0.09 }));
  const caller = person(side * 0.3, 6, 5.4, { lean: side * -0.1, z: 1, stride: 0.06, wings: 0.3, arms: side > 0 ? [-1.3, 2.4] : [-2.4, 1.3] });
  const drapery = [limb([0, 1.5, -0.9], [side * 0.3, 8.6, -0.9], 2.1), limb([-1.6, 1, -0.9], [-1.2, 5, -0.9], 1.7), limb([1.6, 1, -0.9], [1.2, 5, -0.9], 1.7)];
  b.at(0, 5.6, 0.1, 0, () => relief(b, [-4.4, 4.4, 0, 12.6], 0.35, [...drapery, ...crowd, ...caller], color));
}

// ---- Notre-Dame ----

const [ROOFLEAD, NEEDLE, COPPER] = [[0.215, 0.228, 0.245], [0.120, 0.128, 0.138], [0.115, 0.070, 0.042]];

/** Its west front faces +z */
function notreDame(b) {
  const S = LUTETIAN;
  const APSE = -40.7; // the east end is half a circle round there
  const U = (r, front = 53, n = 12) => [[r, front], ...Array.from({ length: n + 1 }, (_, i) => { const a = QUARTER + (i / n) * Math.PI; return [r * sin(a), APSE + r * cos(a)]; }), [-r, front]];
  // Chapels, over them the aisles with their galleries, and the nave
  run(b, U(23.7), [[0.4, -3], [0.4, 1.4], [0, 1.6], [0, 10.6], [0.5, 10.9], [0.5, 11.3], [0.1, 11.4], [0.1, 12.2], [-0.2, 12.2], [-0.2, 11.2], [-9.5, 11.3]], S, { open: true });
  run(b, U(14.4), [[0, 11], [0, 19.4], [0.45, 19.7], [0.45, 20.1], [0, 20.2]], S, { open: true });
  run(b, U(14.4), [[0.3, 20.1], [-7.2, 22.6]], ROOFLEAD, { open: true, made: MADE.steel });
  run(b, U(7.3), [[0, 20], [0, 32.9], [0.6, 33.3], [0.6, 33.8], [0.3, 33.9], [0.3, 34.9], [0.05, 34.9], [0.05, 33.8]], S, { open: true });

  const bay = (wide, tall = true) => {
    b.at(0, 0, 23.7, 0, () => {
      pane(b, 0, 2.6, wide - 2, 7.2, { point: 0.35, lights: 4, across: 1, color: S, bar: 0.16, z: 0.05 });
      gable(b, wide - 1.5, 9.6, 3.4, 0.6, { frame: 0.3, deep: 0.35, back: 0.6, color: S });
    });
    if (!tall) return;
    b.at(0, 0, 14.4, 0, () => pane(b, 0, 13, 2.7, 5.8, { point: 0.3, lights: 2, color: S, bar: 0.16 }));
    b.at(0, 0, 7.3, 0, () => {
      pane(b, 0, 23, 3.7, 9, { point: 0.2, lights: 2, color: S, bar: 0.25 });
      disc(b, 30.1, 0.85, 1.15, 0.2, S, MADE.stone, 12);
      trim(b, archway(0, 1.85, 23, 29.8, 0.2), [[0, 0], [0, 0.4], [0.4, 0.4], [0.4, 0]], S, { open: true });
    });
  };
  const pier = (tall, thick = 1.5) => {
    b.box(0, -3, 22.6, thick, tall + 3, 4.2, S, MADE.stone);
    roof(b, [-thick / 2 - 0.15, thick / 2 + 0.15, 20.4, 24.8], tall, 1.3, S, { made: MADE.stone });
    pinnacle(b, 0, tall - 0.2, 23.6, 1.15, 6.5, S, 0.45);
    flyer(b, 21, 7.2, tall - 1.2, 31.8, 0.75, S);
  };
  for (const s of [-1, 1]) {
    for (let i = 0; i < 7; i++) { b.at(0, 0, 11.3 + i * 5.75, s * QUARTER, () => bay(5.75)); b.at(0, 0, 14.2 + i * 5.75, s * QUARTER, () => pier(20.5)); }
    for (let i = 0; i < 6; i++) { b.at(0, 0, -12.1 - i * 5.4, s * QUARTER, () => bay(5.4)); if (i < 5) b.at(0, 0, -14.8 - i * 5.4, s * QUARTER, () => pier(22.5)); }
    for (const a of [22.5, 67.5]) b.at(0, 0, APSE, Math.PI + (s * a * Math.PI) / 180, () => pier(22.5));
  }
  b.at(0, 0, APSE, 0, () => {
    for (let i = -5; i <= 5; i++) b.at(0, 0, 0, Math.PI + (i * 15 * Math.PI) / 180, () => { bay(6.1, false); if (i === 5 || i % 3 === 1 || i % 3 === -2) return; b.box(3.05, -3, 23.5, 0.9, 14, 2, S, MADE.stone); pinnacle(b, 3.05, 10.9, 23.8, 0.8, 4.5, S, 0.4); });
    for (const a of [-45, 0, 45]) b.at(0, 0, 0, Math.PI + (a * Math.PI) / 180, () => b.at(0, 0, 7.2, 0, () => pane(b, 0, 23, 3.4, 9, { point: 0.2, lights: 2, color: S, bar: 0.25 })));
    for (let i = -3; i <= 3; i++) b.at(0, 0, 0, Math.PI + (i * 24 * Math.PI) / 180, () => b.at(0, 0, 14.3, 0, () => { pane(b, 0, 12.8, 2.7, 6, { point: 0.3, lights: 2, color: S, bar: 0.16 }); gable(b, 3.8, 18.6, 3, 0.5, { frame: 0.3, deep: 0.3, back: 0.6, color: S }); }));
  });

  // Roofs of lead with a crest along the ridge
  for (const box of [[-7.7, 7.7, 4, 53.8], [-7.7, 7.7, APSE, -4], [-25.4, 25.4, -7.7, 7.7]]) roof(b, box, 33.9, 9.3, ROOFLEAD, { made: MADE.steel, wall: S });
  const end = U(7.7).slice(1, -1);
  b.skin([end.map(([x, z]) => [x, 33.9, z]), end.map(() => [0, 43.2, APSE])], ROOFLEAD, MADE.steel);
  for (const [p, q] of [[[0, 53], [0, APSE]], [[-24.6, 0], [24.6, 0]]]) { const len = hypot(q[0] - p[0], q[1] - p[1]); b.quad([p[0], 43.1, p[1]], [q[0], 43.1, q[1]], [q[0], 44, q[1]], [p[0], 44, p[1]], NEEDLE, MADE.ropes, 0.05, [[0, 0], [len, 0], [len, 1], [0, 1]]); }
  b.bar([0, 43, APSE], [0, 48.4, APSE], 0.28, NEEDLE, MADE.steel);
  b.bar([0, 47, APSE - 0.9], [0, 47, APSE + 0.9], 0.22, NEEDLE, MADE.steel);

  for (const s of [-1, 1]) b.at(s * 25.6, 0, 0, s * QUARTER, () => transept(b, S));
  westEnd(b, S);
  fleche(b);
  b.prism([[-26, 74], [26, 74], [27, -45], [14, -66], [-14, -66], [-27, -45]], -4, 0.12, [0.20, 0.19, 0.17], MADE.concrete);
}

/** Either end of the shorter arm: nearly all of it is a round window */
function transept(b, S) {
  const W = 7.2;
  opening(b, (x, y, z) => [x, y, z], [-W, W, -3, 15], [-3.1, 3.1, -3, 4.6], S, MADE.stone, { point: pointed(3.1, 5.2) });
  portal(b, 0, 3.1, 4.6, 5.2, S, { rings: 3, deep: 1.6 });
  gable(b, 8.4, 7.6, 7, 0.9, { frame: 0.4, deep: 0, back: 0.9, color: S });
  for (const s of [-1, 1]) { pane(b, s * 5.4, 3.4, 2.2, 5.6, { point: 0.5, fill: S.map((v) => v * 0.7), made: MADE.stone }); b.at(s * 5.4, 0, 0, 0, () => gable(b, 2.8, 9, 3.4, 0.5, { frame: 0.3, deep: 0.3, back: 0.5, color: S })); }
  b.quad([-W, 15, 0], [W, 15, 0], [W, 36, 0], [-W, 36, 0], S, MADE.stone);
  for (let i = -4; i <= 4; i++) pane(b, i * 1.42, 15.4, 1.05, 3.7, { point: 0.5, lights: 2, color: S, bar: 0.1 });
  rose(b, 0, 26.2, 6.4, 12, S, 0.12);
  trim(b, circle(6.5, 32).map(([x, y]) => [x, 26.2 - y]), [[0, 0.05], [0, 0.8], [0.5, 0.8], [0.5, 0]], S);
  for (const y of [14.6, 33.3]) ledge(b, 2 * W, y, 0.4, 0.5, S);
  balustrade(b, [[-W, 0.5], [W, 0.5]], 33.7, 1.4, S, true);
  gable(b, 2 * W - 1.6, 35.2, 11.4, 0.1, { frame: 0.5, deep: 0.3, back: 0.8, color: S });
  rose(b, 0, 39.2, 2.6, 6, S, 0);
  statue(b, 0, 46.6, -0.2, 2.6, S);
  for (const s of [-1, 1]) {
    shaft(b, s * 7.6, -0.6, 8, [[1.5, -3], [1.5, 34], [1.75, 34.3], [1.75, 34.9], [1.15, 35], [1.15, 42.6], [1.4, 42.8], [1.4, 43.3], [0.9, 43.6], [0.06, 50.6]], S);
    b.at(s * 7.6, 0, -0.6, 0, () => around(b, 4, 1.15, () => pane(b, 0, 36, 0.75, 6, { point: 0.5 })));
  }
}

function westEnd(b, S) {
  const on = (x, y, z) => [x, y, z];
  const POSTS = [-20.6, -7.4, 6.9, 19.2]; // the buttresses that part it in three
  // As far up as the gallery of kings the wall is where their fronts are. In it are the doors: middle, half as wide, where the arch begins, and how much higher it ends
  b.at(0, 0, 70, 0, () => {
    const DOORS = [[-13.95, 5, 4.9, 7.6], [-0.25, 6.2, 5, 9.5], [13, 4.9, 4.9, 8.1]];
    DOORS.forEach(([x, half, spring, rise], i) => {
      opening(b, on, [[-22.7, POSTS[1], POSTS[2]][i], [POSTS[1], POSTS[2], 21.3][i], -3, 15.3], [x - half, x + half, -3, spring], S, MADE.stone, { point: pointed(half, rise), steps: 8 });
      portal(b, x, half, spring, rise, S, { rings: 5, deep: 2.7 });
    });
    trim(b, [[-8.7, 7.2], [-13.95, 14.6], [-19.2, 7.2]], [[0, 0], [0, 0.3], [0.45, 0.3], [0.45, 0]], S, { open: true });
    for (const x of POSTS) {
      rib(b, x, -3, 15.3, 2.1, 0.7, S);
      statue(b, x, 6.6, 1.1, 2.9, S);
      pinnacle(b, x, 9.8, 1, 1.3, 2.6, S, 0.3);
      b.box(x, 5.6, 1, 1.6, 0.9, 0.9, S, MADE.stone);
    }
    // 28 kings of Judah
    b.at(-0.7, 0, 0, 0, () => {
      b.quad([-22, 15.3, 0], [22, 15.3, 0], [22, 20, 0], [-22, 20, 0], S.map((v) => v * 0.35), MADE.stone);
      ledge(b, 44, 15.2, 0.5, 1.4, S);
      ledge(b, 44, 19.3, 0.9, 1.4, S);
      for (let i = 0; i <= 28; i++) {
        b.box((i - 14) * 1.52, 15.7, 1.05, 0.3, 3.7, 0.3, S, MADE.stone);
        if (i < 28) statue(b, (i - 13.5) * 1.52, 15.7, 0.7, 3.5, S);
      }
      balustrade(b, [[-22.8, 1.1], [22.8, 1.1]], 20.2, 1.4, S, true);
    });
    b.box(-0.7, 15.2, -1.5, 43.9, 5, 2.9, S, MADE.stone);
    for (const [x, u, v] of [[-22.7, -2.9, 0], [21.3, 0, -2.9]]) b.quad([x, -3, u], [x, -3, v], [x, 15.3, v], [x, 15.3, u], S, MADE.stone);
    for (const [x, high] of [[-1.6, 3], [-0.25, 4.1], [1.1, 3]]) statue(b, x, 20.2, 0.4, high, S);
  });

  // The storey of the great rose
  b.box(-0.2, -3, 60.4, 13.4, 37.4, 13.5, S, MADE.stone);
  for (const [x, w] of [[-13.85, 14.7], [13.3, 14]]) b.box(x, -3, 60.4, w, 48.4, 13.5, S, MADE.stone);
  b.at(0, 0, 67.2, 0, () => {
    rose(b, -0.25, 26.3, 4.7, 12, S, 0.12);
    trim(b, circle(4.8, 32).map(([x, y]) => [x - 0.25, 26.3 - y]), [[0, 0.05], [0, 1], [0.4, 1], [0.4, 1.4], [1.2, 1.4], [1.2, 0]], S);
    for (const x of [-14, 13.05]) {
      trim(b, archway(x, 4.4, 20, 26.4, pointed(4.4, 6), 8), [[0, 0], [0, 0.9], [0.8, 0.9], [0.8, 0]], S, { open: true });
      b.at(x, 0, 0, 0, () => { disc(b, 30, 0, 1.5, 0.08, S.map((v) => v * 0.55), MADE.stone, 16); disc(b, 30, 1.45, 1.85, 0.3, S, MADE.stone, 16); });
      for (const s of [-1, 1]) {
        pane(b, x + s * 2.15, 21, 2.4, 6.4, { point: 0.2, z: 0.05 });
        trim(b, archway(x + s * 2.15, 1.2, 21, 26, 0.2), [[0, 0], [0, 0.45], [0.55, 0.45], [0.55, 0]], S, { open: true });
      }
    }
    ledge(b, 41.6, 33.9, 0.6, 0.6, S);
    for (const x of POSTS) {
      rib(b, x, 19.5, 27.4, 2.3, 2.8, S);
      b.at(x, 0, 2.3, 0, () => gable(b, 2.3, 27.4, 2, 0.5, { frame: 0.3, deep: 0.3, back: 2.6, color: S }));
      rib(b, x, 27.4, 45, 2.1, 1.9, S);
      b.at(x, 0, 1.9, 0, () => { ledge(b, 2.1, 33.8, 0.8, 0.3, S); ledge(b, 2.1, 43.6, 0.7, 0.3, S); pane(b, 0, 35.4, 1.1, 7.4, { point: 0.5, fill: S.map((v) => v * 0.6), made: MADE.stone }); });
    }
    // Over it a gallery of slender columns, open to the sky between the towers
    [[-19.5, -8.5, 6], [-6.3, 5.8, 8], [8, 18.1, 6]].forEach(([x0, x1, n], i) => {
      b.at(0, 0, 1.3, 0, () => arcade(b, x0, x1, 34.5, 43.7, n, 0.17, S));
      b.at(0, 0, 0.9, 0, () => arcade(b, x0 - (x1 - x0) / n / 2, x1 + (x1 - x0) / n / 2, 34.5, 43.4, n + 1, 0, S));
      if (i !== 1) for (const s of [-1, 1]) for (const u of [-0.55, 0.55]) pane(b, (x0 + x1) / 2 + s * 2.6 + u, 35.4, 0.7, 5.2, { point: 0.5 });
    });
    b.box(-0.7, 43.6, 0.2, 43.6, 1.6, 3.2, S, MADE.stone);
  });
  // Sides of the towers, down to the ground
  for (const [s, x] of [[-1, -21.2], [1, 20.3]]) b.at(x, 0, 60.4, s * QUARTER, () => {
    for (const u of [-5.9, 5.9]) for (const [y0, y1, out] of [[-3, 19.5, 4.2], [19.4, 28, 3.6], [27.9, 45, 2.6]]) { rib(b, u, y0, y1, 1.9, out, S); b.at(u, 0, out - 0.4, 0, () => gable(b, 1.9, y1 - 0.3, 1.6, 0.4, { frame: 0.25, deep: 0.25, back: 1.4, color: S })); }
    rib(b, 0, -3, 26, 2.6, 2.2, S);
    shaft(b, 0, 2.2, 4, [[1.4, 25.9], [0.05, 29]], S);
    for (const y of [10.8, 19.3, 33.9]) ledge(b, 13.6, y, 0.6, 0.6, S);
    b.at(0, 0, 0.7, 0, () => arcade(b, -4.6, 4.6, 34.5, 43.7, 6, 0.17, S));
    for (const u of [-2.4, 2.4]) { pane(b, u, 35.4, 1.5, 6, { point: 0.5, lights: 2, color: S }); pane(b, u * 1.2, 21, 1, 7, { point: 0.4 }); }
    b.box(0, 43.6, 0.2, 14.6, 1.6, 3.2, S, MADE.stone);
  });
  balustrade(b, [[-22.4, 53.4], [-22.4, 69], [21.4, 69], [21.4, 53.4]], 45.1, 1.5, S, true);
  b.at(-13.85, 0, 60.1, 0, () => belfry(b, 7.1, S, -1));
  b.at(13.2, 0, 60.1, 0, () => belfry(b, 6.6, S, 1));
}

/** The upper half of a tower: two tall openings on each side, and boards in them that let the bells be heard */
function belfry(b, W, S, side) {
  const D = 6.15;
  const on = (x, y, z) => [x, y, z];
  walls(b, [-W, W, -D, D], (i, wide) => {
    for (const s of [-1, 1]) {
      const [x, half] = [s * 2.62, 2.3];
      const point = pointed(half, 4.6);
      opening(b, on, s < 0 ? [-wide / 2, 0, 45, 65.6] : [0, wide / 2, 45, 65.6], [x - half, x + half, 46.4, 59.4], S, MADE.stone, { point, steps: 8 });
      trim(b, archway(x, half, 46.4, 59.4, point, 8), [[0.3, 0], [0.3, 0.3], [0, 0.3], [0, -0.6], [-0.5, -0.6], [-0.5, -1.3], [-0.98, -1.3], [-0.98, -3]], S, { open: true });
      b.quad([x - half, 46.4, 0], [x + half, 46.4, 0], [x + half, 46.4, -3], [x - half, 46.4, -3], S, MADE.stone);
      b.quad([x - 1.5, 46, -2.9], [x + 1.5, 46, -2.9], [x + 1.5, 63, -2.9], [x - 1.5, 63, -2.9], [0.006, 0.006, 0.007], MADE.paint);
      for (let k = 0; k < 7; k++) b.quad([x - 1.35, 46.6 + k * 2, -1.5], [x + 1.35, 46.6 + k * 2, -1.5], [x + 1.35, 48.1 + k * 2, -2.6], [x - 1.35, 48.1 + k * 2, -2.6], [0.045, 0.043, 0.042], MADE.timber);
      // At each corner two buttresses at right angles, that end in pinnacles
      const [u, out] = [s * (wide / 2 - 0.55), i === (side < 0 ? 1 : 3) ? 1.7 : 3];
      rib(b, u, 44, 60.4, 1.5, out, S);
      rib(b, u, 44, 57, 0.7, out + 0.35, S);
      b.at(u, 0, out - 0.75, 0, () => { gable(b, 1.7, 60.2, 2.2, 0.8, { frame: 0.25, deep: 0.3, back: 1.6, color: S }); pinnacle(b, 0, 60, 0, 0.9, 4.6, S, 0.45); });
      rib(b, u, 60, 65.6, 1.4, 1, S);
    }
  });
  const TOP = [[-W, D], [W, D], [W, -D], [-W, -D]];
  run(b, TOP, [[0, 65], [0.5, 65.6], [0.5, 66.1], [1.2, 66.7], [1.2, 67.2], [0.4, 67.3], [-3, 67.3]], S);
  balustrade(b, TOP.map(([x, z]) => [x + Math.sign(x) * 0.9, z + Math.sign(z) * 0.9]), 67.2, 1.7, S);
  shaft(b, 0, 0, 8, [[4.9, 67.2], [4.9, 68.6], [0.1, 71.8]], ROOFLEAD, MADE.steel);
  shaft(b, side * (W - 0.6), D - 0.7, 8, [[1.05, 66.8], [1.05, 69.9], [1.25, 70.1], [1.25, 70.4], [0.08, 72.8]], S);
}

/** The spire of oak and lead, as Viollet-le-Duc thought it should have been, and as it is again */
function fleche(b) {
  const N = NEEDLE;
  shaft(b, 0, 0, 8, [[3.1, 38], [3.1, 46.4], [3.4, 46.7], [3.4, 47.1], [1, 47.2]], N, MADE.steel);
  const open = (r, y0, y1, high) => {
    around(b, 8, r, () => arcade(b, -r * 0.414, r * 0.414, y0, y1, 2, 0, N));
    around(b, 8, r / cos(Math.PI / 8), () => pinnacle(b, 0, y0, 0, 0.42, high - y0, N, (y1 - y0 + 0.6) / (high - y0)), Math.PI / 8);
    shaft(b, 0, 0, 8, [[r * 0.55, y0], [r * 0.45, y1]], N, MADE.steel);
    shaft(b, 0, 0, 8, [[r, y1], [r + 0.25, y1 + 0.2], [r + 0.25, y1 + 0.6], [r * 0.6, y1 + 0.7]], N, MADE.steel);
  };
  open(2.9, 47, 54.2, 60);
  open(2.35, 54.6, 62, 67);
  const at = (y) => mix(1.95, 0.2, (y - 62.6) / 27.4);
  shaft(b, 0, 0, 8, [[at(62.6), 62.6], [at(90), 90]], N, MADE.steel);
  // Leaves of lead up its edges
  around(b, 8, 0, () => { for (let y = 64; y < 89; y += 1.7) b.quad([-0.07, y, at(y) + 0.03], [0.07, y, at(y) + 0.03], [0.07, y + 0.75, at(y) + 0.5], [-0.07, y + 0.75, at(y) + 0.5], N, MADE.steel); }, Math.PI / 8);
  b.lathe([[0.2, 89.6], [0.55, 90], [0.55, 90.5], [0.12, 90.8], [0.08, 95.2]], N, MADE.steel, 8);
  for (const [x, z] of [[1, 0], [0, 1]]) b.bar([-x, 93, -z], [x, 93, z], 0.18, N, MADE.steel);
  b.quad([-0.5, 95.1, 0], [0.5, 95.1, 0], [0.7, 96, 0], [-0.4, 95.8, 0], GILT, MADE.metal);
  // The twelve apostles come down from it, and the beasts of the four who wrote it all down
  for (const x of [-1, 1]) for (const z of [-1, 1]) for (let i = 0; i < 4; i++) { const d = 3 + i * 0.95; b.box(x * d, 34, z * d, 1, 9.4 - d * 1.05, 1, N, MADE.steel); statue(b, x * d, 43.3 - d * 1.05, z * d, 3.4, COPPER, MADE.steel); }
}

// ---- Sacré-Cœur ----

const [TRAVERTINE, VERDIGRIS] = [[0.415, 0.395, 0.350], [0.115, 0.235, 0.195]];

/** A cross on a rod */
function cross(b, y, high, thick, color, made = MADE.stone) {
  b.bar([0, y, 0], [0, y + high, 0], thick, color, made);
  b.bar([-high * 0.32, y + high * 0.66, 0], [high * 0.32, y + high * 0.66, 0], thick, color, made);
}
/** A dome like an egg, laid in rings of stone scales, that ends in a round temple with a pointed cap and a cross. r: how wide it is where it begins, at y; the temple's foot is at `neck` */
function egg(b, r, y, neck, top, color, sides = 32) {
  const rings = round((neck - y) / 1.15);
  const at = (j) => { const t = j / rings; return [r * sqrt(1 - 0.91 * t * t), mix(y, neck, t)]; };
  const [h, lip] = [top - neck, 0.013 * r + 0.03];
  b.lathe(Array.from({ length: rings }, (_, j) => [[at(j)[0] + lip, at(j)[1]], at(j + 1)]).flat(), color, MADE.stone, sides);
  const small = max(10, sides >> 1);
  b.lathe([[0.32 * r, neck], [0.255 * r, neck + 0.1 * h], [0.225 * r, neck + 0.22 * h], [0.26 * r, neck + 0.24 * h], [0.26 * r, neck + 0.28 * h], [0.1 * r, neck + 0.28 * h]], color, MADE.stone, small);
  b.lathe([[0.11 * r, neck + 0.28 * h], [0.11 * r, neck + 0.53 * h]], [0.03, 0.03, 0.03], MADE.stone, 8);
  around(b, 10, 0.19 * r, () => b.tube([[0, neck + 0.28 * h, 0], [0, neck + 0.53 * h, 0]], 0.028 * r, color, MADE.stone, 4));
  b.lathe([[0.1 * r, neck + 0.52 * h], [0.23 * r, neck + 0.52 * h], [0.235 * r, neck + 0.56 * h], [0.2 * r, neck + 0.57 * h], [0.205 * r, neck + 0.63 * h], [0.17 * r, neck + 0.71 * h], [0.09 * r, neck + 0.79 * h], [0.02 * r, neck + 0.83 * h]], color, MADE.stone, small);
  cross(b, neck + 0.82 * h, 0.18 * h, 0.024 * r + 0.06, color);
}

function sacreCoeur(b) {
  const S = TRAVERTINE;
  const on = (x, y, z) => [x, y, z];
  // Nave, transept and choir, with roofs of stone
  for (const [box, y, rise] of [[[-10.8, 10.6, -31.7, 28], 26.5, 6.4], [[-24.8, 24.9, -11.2, 10.4], 26.5, 6.4]]) {
    walls(b, box, (i, wide) => b.quad([-wide / 2, -4, 0], [wide / 2, -4, 0], [wide / 2, y, 0], [-wide / 2, y, 0], S, MADE.stone));
    roof(b, box, y, rise, S, { made: MADE.stone });
    b.at((box[0] + box[1]) / 2, 0, (box[2] + box[3]) / 2, 0, () => run(b, [[box[0], box[3]], [box[1], box[3]], [box[1], box[2]], [box[0], box[2]]].map(([x, z]) => [x - (box[0] + box[1]) / 2, z - (box[2] + box[3]) / 2]), [[0, 25.4], [0.5, 25.9], [0.5, 26.5], [-0.4, 26.6]], S));
  }
  const half = (r, z, n = 14) => Array.from({ length: n + 1 }, (_, i) => { const a = QUARTER + (i / n) * Math.PI; return [r * sin(a), z + r * cos(a)]; });
  for (const [r, z, y0, y1, inner, top] of [[10.7, -31.7, 20, 28.5, 1, 33.5], [18, -30, -4, 21, 10.6, 24.6]]) {
    run(b, half(r, z), [[0, y0], [0, y1 - 1], [0.6, y1 - 0.4], [0.6, y1], [0, y1 + 0.1]], S, { open: true });
    b.skin([half(r, z).map(([x, w]) => [x, y1, w]), half(inner, z).map(([x, w]) => [x, top, w])], S, MADE.stone);
    b.at(0, 0, z, 0, () => { for (let i = -3; i <= 3; i++) b.at(0, 0, 0, Math.PI + i * 0.42, () => b.at(0, 0, r, 0, () => { pane(b, 0, y1 - 7, 1.7, 5, { point: 0 }); trim(b, archway(0, 0.95, y1 - 7, y1 - 2.85), [[0, 0], [0, 0.35], [0.4, 0.35], [0.4, 0]], S, { open: true }); })); });
  }
  // Seven chapels round the choir
  b.at(0, 0, -30, 0, () => { for (let i = -3; i <= 3; i++) b.at(0, 0, 0, Math.PI + i * 0.5, () => b.at(0, 0, 19.5, 0, () => {
    const side = (r) => Array.from({ length: 9 }, (_, k) => { const a = mix(-QUARTER, QUARTER, k / 8); return [r * sin(a), r * cos(a)]; });
    run(b, side(4), [[0, -4], [0, 12.6], [0.4, 12.9], [0.4, 13.4], [0, 13.5]], S, { open: true });
    b.skin([4, 3.4, 2, 0.05].map((r, k) => side(r).map(([x, z]) => [x, 13.4 + [0, 1.8, 3.1, 3.6][k], z])), S, MADE.stone);
    for (const a of [-0.7, 0, 0.7]) b.at(0, 0, 0, a, () => b.at(0, 0, 4, 0, () => pane(b, 0, 6.6, 1.1, 4, { point: 0 })));
  })); });

  // The great dome: tall windows, a cornice on brackets, a gallery that looks out through three arches at a time
  b.lathe([[9.9, 26], [9.9, 48.9], [10.2, 49], [10.2, 49.6], [10.9, 50.6], [10.9, 51.6], [10.3, 51.9], [10.3, 52.8], [10.15, 52.9], [10.15, 56.1], [10.5, 56.4], [10.5, 56.8], [9.6, 57.2], [9.3, 57.3]], S, MADE.stone, 40);
  around(b, 20, 9.9, () => {
    pane(b, 0, 38.4, 1.75, 8.6, { point: 0, z: 0.12 });
    trim(b, archway(0, 0.9, 38.4, 46.1), [[0, 0], [0, 0.35], [0.45, 0.35], [0.45, 0]], S, { open: true });
  });
  around(b, 60, 10, () => rib(b, 0, 49.2, 50.6, 0.42, 0.8, S));
  around(b, 20, 10.18, () => { for (const x of [-0.75, 0, 0.75]) pane(b, x, 53.4, 0.52, 2.1, { point: 0, z: 0.05 }); });
  egg(b, 9.2, 57.2, 67.6, 83, S, 40);

  // Four small ones round it, on eight-sided towers
  for (const [x, z, away] of [[13.2, 14.2, 1], [-14.1, 13.4, -1], [14.5, -13.6, 1], [-14.3, -14, -1]]) b.at(x, 0, z, 0, () => {
    shaft(b, 0, 0, 4, [[5.8, -4], [5.8, 22.6], [6.1, 22.8], [6.1, 23.3], [4.6, 25.4]], S);
    shaft(b, 0, 0, 8, [[5.4, 22], [5.4, 33.6], [5.9, 34.3], [5.9, 35.1], [5.2, 35.2], [5, 36.5], [4.75, 36.7]], S);
    around(b, 8, 5.4, () => { for (const u of [-0.75, 0.75]) pane(b, u, 28.4, 0.95, 4.2, { point: 0 }); trim(b, archway(0, 1.6, 28.2, 31.6), [[0, 0], [0, 0.3], [0.4, 0.3], [0.4, 0]], S, { open: true }); });
    around(b, 8, 5.4 / cos(Math.PI / 8), () => { rib(b, 0, 24, 34, 0.6, 0.12, S); pinnacle(b, 0, 35, -0.2, 0.7, 1.7, S, 0.5); }, Math.PI / 8);
    egg(b, 4.7, 36.7, 44.8, 53, S, 24);
    walls(b, [-5.8, 5.8, -5.8, 5.8], () => { for (const u of [-2, 2]) pane(b, u, 9, 1.4, 6, { point: 0 }); ledge(b, 11.6, 17.4, 0.5, 0.35, S); });
    b.at(away * 6.4, 0, Math.sign(z) * 6.4, 0, () => { shaft(b, 0, 0, 8, [[1.3, -4], [1.3, 26.4], [1.55, 26.6], [1.55, 27.1], [1.3, 27.2]], S); b.lathe([[1.35, 27.1], [1.2, 28.4], [0.7, 29.7], [0.05, 30.6]], S, MADE.stone, 8); });
  });

  // Gables: the arms, and the front
  for (const [x, z, turn, wide] of [[24.9, -0.4, 1, 21.6], [-24.8, -0.4, -1, 21.6]]) b.at(x, 0, z, turn * QUARTER, () => {
    gable(b, wide, 26.5, 6.4, 0.7, { frame: 0.6, deep: 0.6, back: 1.4, color: S });
    pane(b, 0, 9, 7.6, 13.6, { point: 0, lights: 3, across: 2, color: S, bar: 0.4, steps: 8 });
    trim(b, archway(0, 3.9, 8, 18.7, 0, 10), [[0, 0], [0, 0.7], [0.9, 0.7], [0.9, 0]], S, { open: true });
    for (const s of [-1, 1]) { b.box(s * 9.4, -4, 0.5, 3.2, 33, 3.4, S, MADE.stone); b.at(s * 9.4, 0, 0.5, 0, () => { roof(b, [-1.7, 1.7, -1.9, 1.9], 28.9, 1.6, S, { made: MADE.stone }); }); }
  });
  b.at(-0.1, 0, 28, 0, () => sacreFront(b, S));
  b.at(0.9, 0, -54.7, 0, () => campanile(b, S));

  // It stands on a terrace, with wide stairs up to its doors
  b.prism([[-26, 32], [26, 32], [27, -30], [20, -56], [-20, -56], [-27, -30]], -6, 0.12, [0.24, 0.23, 0.21], MADE.concrete);
  for (let i = 0; i < 12; i++) b.box(-0.4, -3, 31.5 + (12 - i) * 0.55, 22 + (12 - i) * 0.5, 3 + (i + 1) * 0.33, 6 + (12 - i) * 1.1, S.map((v) => v * 0.8), MADE.stone);
}

function sacreFront(b, S) {
  const on = (x, y, z) => [x, y, z];
  gable(b, 21.4, 26.5, 6.4, 0.8, { frame: 0.7, deep: 0.7, back: 1.6, color: S });
  for (const y of [12.4, 24.6]) ledge(b, 21.2, y, 0.7, 0.6, S);
  // Three arches over the porch, and above them Christ in a small temple of his own
  for (const x of [-6.3, 0, 6.3]) {
    pane(b, x, 14, 3.6, 8.6, x ? { point: 0, fill: S.map((v) => v * 0.6), made: MADE.stone, steps: 6 } : { point: 0, lights: 3, across: 2, color: S, steps: 6 });
    trim(b, archway(x, 1.85, 14, 20.8, 0, 8), [[0, 0], [0, 0.6], [0.45, 0.6], [0.45, 0.8], [0.9, 0.8], [0.9, 0]], S, { open: true });
    if (x) b.at(x, 14.4, 0.1, 0, () => relief(b, [-1.7, 1.7, 0, 6.4], 0.34, person(0, 0, 5.6, { arms: [-2.2, 0.8] }), S));
  }
  b.at(-0.1, 0, 1.5, 0, () => {
    opening(b, on, [-3.3, 3.3, 22.4, 32.6], [-1.8, 1.8, 24, 29], S, MADE.stone, { deep: 1.4, steps: 8 });
    for (const s of [-1, 1]) { b.quad([s * 3.3, 22.4, s < 0 ? -2.5 : 0], [s * 3.3, 22.4, s < 0 ? 0 : -2.5], [s * 3.3, 32.6, s < 0 ? 0 : -2.5], [s * 3.3, 32.6, s < 0 ? -2.5 : 0], S, MADE.stone); column(b, s * 2.5, 0.35, 24, 29.4, 0.3, S, { n: 6 }); }
    b.quad([-1.8, 24, -1.35], [1.8, 24, -1.35], [1.8, 31, -1.35], [-1.8, 31, -1.35], S.map((v) => v * 0.5), MADE.stone);
    b.box(0, 21.6, -0.6, 7.4, 0.9, 2.8, S, MADE.stone);
    model(b, person(0, 24, 5.2, { arms: [-1.9, 1.2], stride: 0.05, z: -0.6 }), S);
    gable(b, 7.6, 32.5, 2.4, 0.5, { frame: 0.6, deep: 0.5, back: 3, color: S });
    b.at(0, 0, -0.4, 0, () => cross(b, 35.2, 1.8, 0.35, S));
  });
  for (const x of [-9.6, 9.1]) b.at(x, 0, 0.9, 0, () => {
    shaft(b, 0, 0, 8, [[1.35, -4], [1.35, 32], [1.6, 32.2], [1.6, 32.8], [1.35, 32.9]], S);
    b.lathe([[1.4, 32.8], [1.3, 34.2], [0.85, 35.6], [0.1, 36.8], [0.12, 37.4], [0, 37.6]], S, MADE.stone, 10);
    around(b, 4, 1.35, () => { for (const y of [15, 21, 28.6]) pane(b, 0, y, 0.5, 2, { point: 0 }); });
  });
  // The porch, and on it Joan of Arc and Saint Louis in green bronze
  b.at(-0.45, 0, 5.6, 0, () => {
    for (const x of [-5.6, 0, 5.6]) {
      opening(b, on, [x - 2.8, x + 2.8, -3, 11.2], [x - 1.9, x + 1.9, -3, 8], S, MADE.stone, { deep: 1.2, steps: 8 });
      trim(b, archway(x, 1.9, 8, 8, 0, 8), [[0, 0], [0, 0.25], [0.7, 0.25], [0.7, 0]], S, { open: true });
      for (const s of [-1, 1]) column(b, x + s * 2.35, 0.4, 4, 8.2, 0.3, S, { n: 6 });
    }
    b.quad([-8.4, 4, -4.5], [8.4, 4, -4.5], [8.4, 11.2, -4.5], [-8.4, 11.2, -4.5], [0.02, 0.018, 0.016], MADE.paint);
    b.box(0, 11.1, -2.5, 17.6, 0.8, 6, S, MADE.stone);
    balustrade(b, [[-8.4, 0.2], [8.4, 0.2]], 11.9, 1, S, true);
  });
  for (const [x, way] of [[-9.9, -1], [9.1, 1]]) b.at(x, 0, 4.2, -QUARTER, () => {
    b.box(0, -4, 0, 5.6, 17, 2.2, S, MADE.stone);
    model(b, [...horse(0, 13, 4.4, { rear: way > 0 ? 0 : 0.12 }), ...person(-0.35, 14.7, 3.2, { stride: 0.02, arms: [2.4, way > 0 ? 1 : 0.2] })], VERDIGRIS, MADE.metal);
  });
}

/** The bell tower behind the choir; its bell of 19 tons came from Savoy */
function campanile(b, S) {
  shaft(b, 0, 0, 4, [[6.4, -4], [6.4, 36], [6.7, 36.3], [6.7, 37], [6.2, 37.2], [6.2, 56.6], [6.9, 57.4], [6.9, 58.4], [5, 58.6]], S);
  walls(b, [-6.2, 6.2, -6.2, 6.2], () => {
    for (const x of [-3.6, 0, 3.6]) { pane(b, x, 40, 2, 13.6, { point: 0, steps: 6 }); trim(b, archway(x, 1.1, 40, 52.5), [[0, 0], [0, 0.5], [0.5, 0.5], [0.5, 0]], S, { open: true }); }
    for (const x of [-3.2, 3.2]) pane(b, x, 22, 1.4, 7, { point: 0 });
    for (const x of [-5.8, 5.8]) rib(b, x, 37, 57, 1, 0.4, S);
  });
  sides(b, () => b.at(5.6, 0, 5.6, 0, () => { shaft(b, 0, 0, 8, [[1, 58], [1, 61.4], [1.2, 61.6], [1.2, 62]], S); b.lathe([[1.05, 62], [0.9, 63], [0.05, 64.6]], S, MADE.stone, 8); }));
  b.lathe([[4.5, 58], [4.5, 65.4], [5.4, 65.8], [5.4, 66.6], [5, 66.8]], S, MADE.stone, 24);
  around(b, 12, 4.5, () => { pane(b, 0, 59.4, 1.1, 5, { point: 0 }); b.at(0, 0, 0.55, 0, () => { b.tube([[1.18, 58.4, 0], [1.18, 65.4, 0]], 0.26, S, MADE.stone, 5); }); });
  egg(b, 4.9, 66.7, 76, 88, S, 24);
}

export const EUROPE = [
  {
    name: 'the Eiffel Tower', lat: 48.85826, lon: 2.2945, ground: 33.5, turn: 44.1, reach: 20,
    clear: [[0, 0, 100]], level: [[0, 0, 130]], flood: [1, 0.79, 0.31, 6],
    build: eiffel,
  },
  {
    name: 'Big Ben', lat: 51.500701, lon: -0.124573, ground: 7.5, turn: 7, reach: 14,
    clear: [[0, 0, 9]], flood: [1, 0.68, 0.27, 2.4], build: bigBen,
  },
  {
    name: 'the Palace of Westminster', lat: 51.499382, lon: -0.124725, ground: 7.5, turn: 7, reach: 14,
    clear: [[31, 107, 47], [-9, 56, 68], [-14, 1, 66], [4, -51, 58], [-6, -112, 56]], level: [[15, 80, 160], [-15, -70, 160]],
    flood: [1, 0.68, 0.27, 2.4], build: westminster,
  },
  {
    name: 'the London Eye', lat: 51.503342, lon: -0.119676, ground: 4, turn: -82.7, reach: 14,
    clear: [[0, 0, 30], [5, 40, 22], [-5, -40, 22], [8, 62, 14], [-8, -62, 14], [28, 1, 18]], flood: [1, 0.20, 0.50, 0.14], build: londonEye,
  },
  {
    name: 'the Shard', lat: 51.5045, lon: -0.0865, ground: 12, reach: 20,
    clear: [[1, -9, 34], [21, -43, 9]], level: [[2, -12, 60]], flood: [0.85, 0.93, 1, 0.5], build: theShard,
  },
  {
    name: 'St Paul’s Cathedral', lat: 51.513786, lon: -0.098311, ground: 21, turn: 83.9, reach: 16,
    clear: [[-70, -7, 34], [-40, -4, 25], [0, 0, 46], [45, 5, 28]], level: [[-10, -1, 92]], flood: [1, 0.80, 0.55, 1.6], build: stPauls,
  },
  {
    name: 'the Arc de Triomphe', lat: 48.873778, lon: 2.295036, ground: 58, turn: -64.5, reach: 14,
    clear: [[0, 0, 40]], level: [[0, 0, 150]], flood: [1, 0.66, 0.34, 2.2], build: arcDeTriomphe,
  },
  {
    name: 'Sacré-Cœur', lat: 48.886671, lon: 2.343031, ground: 128, turn: -5.3, reach: 16,
    clear: [[0, 0, 27], [2, -27, 11], [-3, 32, 24], [-4, 53, 10]], level: [[-1, 10, 75]], flood: [1, 0.76, 0.48, 1.8], build: sacreCoeur,
  },
  {
    name: 'Notre-Dame', lat: 48.852992, lon: 2.349955, ground: 35, turn: 114.9, reach: 14,
    clear: [[-54, 25, 24], [-28, 13, 24], [0, 0, 27], [27, -13, 24], [45, -21, 22]], level: [[-10, 5, 90]], flood: [1, 0.68, 0.36, 1.8], build: notreDame,
  },
];
