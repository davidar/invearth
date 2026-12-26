import * as THREE from 'three';
import earcut from 'three/src/extras/lib/earcut.js';

/** What a surface is made of; the shader adds the detail */
export const MADE = {
  paint: 0, stone: 1, roof: 2, metal: 3, window: 4, lens: 5, drystone: 6, concrete: 7, lamp: 8, timber: 9,
  steel: 10,      // painted steelwork
  courses: 11,    // great blocks laid in steps, as on a pyramid
  facade: 12,     // glass between posts. uv: metres along and up; vary: how wide a pane is, in tens of metres
  road: 13,       // asphalt with traffic: use road()
  bulb: 14,       // a lamp, shining by night in its own colour; vary: how brightly, 0 to 1
  // Those one can see through, drawn apart from the rest
  lattice: 20,    // bars that cross. uv: metres along and up; vary: how wide the crossings are, in tens of metres
  ropes: 21,      // hanging side by side. uv: metres along and up; vary: how far apart, in tens of metres
};
const OPEN = 20;

/** Collects simple shapes into one mesh. Metres; x east, y up, z south. */
export class Builder {
  constructor() {
    this.position = [];
    this.normal = [];
    this.color = [];
    this.made = [];     // what it's made of, and a number that varies from part to part
    this.uv = [];
    this.index = [];
    this.matrix = new THREE.Matrix4();
    this.stack = [];
    this.part = 0;
  }

  /** Do something somewhere else: translated, then turned about y (radians, anticlockwise from above) */
  at(x, y, z, turn, work) {
    this.stack.push(this.matrix.clone());
    this.matrix.multiply(new THREE.Matrix4().makeTranslation(x, y, z)).multiply(new THREE.Matrix4().makeRotationY(turn));
    work();
    this.matrix = this.stack.pop();
  }

  vertex(p, n, color, made, vary, uv = [0, 0]) {
    const v = new THREE.Vector3(...p).applyMatrix4(this.matrix);
    const m = new THREE.Vector3(...n).transformDirection(this.matrix);
    this.position.push(v.x, v.y, v.z);
    this.normal.push(m.x, m.y, m.z);
    this.color.push(...color);
    this.made.push(made, vary);
    this.uv.push(...uv);
    return this.position.length / 3 - 1;
  }

  /** Corners anticlockwise as seen from outside */
  quad(a, b, c, d, color, made = 0, vary = (this.part * 0.618) % 1, uv = []) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (Math.hypot(...n) < 1e-9) {
      const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    }
    const i = [a, b, c, d].map((p, k) => this.vertex(p, n, color, made, vary, uv[k]));
    this.index.push(i[0], i[1], i[2], i[0], i[2], i[3]);
  }

  /** A box standing on y: centre x and z, and sizes */
  box(x, y, z, w, h, d, color, made = 0) {
    this.part++;
    const [x0, x1, y0, y1, z0, z1] = [x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2];
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, made);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color, made);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color, made);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color, made);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color, made);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color, made);
  }

  /** A bar with a square section between two points */
  bar(a, b, w, color, made = 0, h = w) {
    this.part++;
    const [p, q] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
    const f = q.clone().sub(p).normalize();
    const side = new THREE.Vector3(0, 1, 0).cross(f);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize();
    const up = f.clone().cross(side);
    const at = (o, s, t) => o.clone().addScaledVector(side, (s * w) / 2).addScaledVector(up, (t * h) / 2).toArray();
    const r = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let i = 0; i < 4; i++) {
      const [s, t] = [r[i], r[(i + 1) % 4]];
      this.quad(at(p, ...t), at(p, ...s), at(q, ...s), at(q, ...t), color, made);
    }
    this.quad(at(p, ...r[0]), at(p, ...r[1]), at(p, ...r[2]), at(p, ...r[3]), color, made);
    this.quad(at(q, ...r[3]), at(q, ...r[2]), at(q, ...r[1]), at(q, ...r[0]), color, made);
  }

  /** A lamp, by its middle and its sizes. By night one sees it from as far off as it's bright: 0 to 1 for a window's worth, 4 for a street lamp */
  bulb([x, y, z], [w, h, d], color, bright = 0.5) {
    const tips = [[w, 0, 0], [-w, 0, 0], [0, h, 0], [0, -h, 0], [0, 0, d], [0, 0, -d]];
    const i = tips.map(([u, v, s]) => this.vertex([x + u / 2, y + v / 2, z + s / 2], [u, v, s], color, MADE.bulb, bright, [(w + h + d) / 6, 0]));
    for (const [a, c, e] of [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [4, 3, 0], [1, 3, 4], [5, 3, 1], [0, 3, 5]]) this.index.push(i[a], i[c], i[e]);
  }

  /** Turn an outline of [radius, height] about the y axis, bottom to top */
  lathe(outline, color, made = 0, sides = 48, smooth = true) {
    this.part++;
    const vary = (this.part * 0.618) % 1;
    for (let k = 0; k + 1 < outline.length; k++) {
      const [r0, y0] = outline[k];
      const [r1, y1] = outline[k + 1];
      const len = Math.hypot(r1 - r0, y1 - y0) || 1;
      const nr = (y1 - y0) / len;
      const ny = (r0 - r1) / len;
      const first = this.position.length / 3;
      for (let s = 0; s <= sides; s++) {
        const a = (s / sides) * 2 * Math.PI;
        const [c, d] = [Math.cos(a), Math.sin(a)];
        this.vertex([r0 * c, y0, -r0 * d], [nr * c, ny, -nr * d], color, made, vary);
        this.vertex([r1 * c, y1, -r1 * d], [nr * c, ny, -nr * d], color, made, vary);
      }
      if (!smooth) {
        for (let s = 0; s < sides; s++) {
          const [a, b] = [(s / sides) * 2 * Math.PI, ((s + 1) / sides) * 2 * Math.PI];
          this.quad([r0 * Math.cos(a), y0, -r0 * Math.sin(a)], [r0 * Math.cos(b), y0, -r0 * Math.sin(b)],
            [r1 * Math.cos(b), y1, -r1 * Math.sin(b)], [r1 * Math.cos(a), y1, -r1 * Math.sin(a)], color, made, vary);
        }
        continue;
      }
      for (let s = 0; s < sides; s++) {
        const i = first + s * 2;
        this.index.push(i, i + 2, i + 3, i, i + 3, i + 1);
      }
    }
  }

  /** Posts and rails in a circle */
  rail(radius, y, height, posts, color, thick = 0.045, rails = [1, 0.55]) {
    const at = (i, h) => {
      const a = (i / posts) * 2 * Math.PI;
      return [radius * Math.cos(a), y + h, -radius * Math.sin(a)];
    };
    for (let i = 0; i < posts; i++) {
      this.bar(at(i, 0), at(i, height), thick, color, MADE.metal);
      for (const f of rails) {
        this.bar(at(i, height * f), at(i + 0.5, height * f), thick * (f === 1 ? 1.3 : 0.7), color, MADE.metal);
        this.bar(at(i + 0.5, height * f), at(i + 1, height * f), thick * (f === 1 ? 1.3 : 0.7), color, MADE.metal);
      }
    }
  }

  /** A window in a wall that faces +z */
  window(x, y, z, w, h, frame, glow = 0) {
    this.box(x, y, z + 0.01, w, h, 0.06, [0.02, 0.024, 0.03], glow ? MADE.lamp : MADE.window);
    const t = 0.09;
    this.box(x - w / 2 - t / 2, y - t, z + 0.04, t, h + 2 * t, 0.14, frame);
    this.box(x + w / 2 + t / 2, y - t, z + 0.04, t, h + 2 * t, 0.14, frame);
    this.box(x, y + h, z + 0.04, w, t, 0.14, frame);
    this.box(x, y - t, z + 0.06, w + 0.3, t, 0.22, frame);
    this.box(x, y, z + 0.05, 0.05, h, 0.08, frame);
    this.box(x, y + h * 0.5, z + 0.05, w, 0.05, 0.08, frame);
  }

  /** A hipped roof over a rectangle, with eaves */
  hip(x, y, z, w, d, rise, color, trim, over = 0.45) {
    this.part++;
    const [hw, hd] = [w / 2 + over, d / 2 + over];
    const ridge = Math.max(hw - hd, 0);
    const back = Math.max(hd - hw, 0);
    const c = [[x - hw, y, z + hd], [x + hw, y, z + hd], [x + hw, y, z - hd], [x - hw, y, z - hd]];
    const r = [[x - ridge, y + rise, z + back], [x + ridge, y + rise, z + back],
      [x + ridge, y + rise, z - back], [x - ridge, y + rise, z - back]];
    for (let i = 0; i < 4; i++) this.quad(c[i], c[(i + 1) % 4], r[(i + 1) % 4], r[i], color, MADE.roof);
    this.box(x, y - 0.16, z, hw * 2, 0.17, hd * 2, trim);
  }

  /**
   * A smooth skin over a grid of points: rows from bottom to top, each from left to
   * right as seen from outside. uv(i, j) says where on it a point is, in metres
   */
  skin(rows, color, made = 0, { vary = (++this.part * 0.618) % 1, uv = () => [0, 0] } = {}) {
    const [m, n] = [rows.length, rows[0].length];
    const at = (j, i) => rows[Math.min(m - 1, Math.max(0, j))][Math.min(n - 1, Math.max(0, i))];
    const closed = rows.every((row) => Math.hypot(...row[0].map((v, k) => v - row[n - 1][k])) < 1e-6);
    const first = this.position.length / 3;
    for (let j = 0; j < m; j++) {
      for (let i = 0; i < n; i++) {
        const [w, e] = closed ? [rows[j][(i + n - 2) % (n - 1)], rows[j][(i + 1) % (n - 1)]] : [at(j, i - 1), at(j, i + 1)];
        const [d, u] = [at(j - 1, i), at(j + 1, i)];
        const [x, y] = [[0, 1, 2].map((k) => e[k] - w[k]), [0, 1, 2].map((k) => u[k] - d[k])];
        let normal = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
        if (Math.hypot(...normal) < 1e-9) normal = [0, 1, 0]; // where all sides meet
        this.vertex(rows[j][i], normal, color, made, vary, uv(i, j));
      }
    }
    for (let j = 0; j + 1 < m; j++) {
      for (let i = 0; i + 1 < n; i++) {
        const k = first + j * n + i;
        this.index.push(k, k + 1, k + n + 1, k, k + n + 1, k + n);
      }
    }
  }

  /** A round bar along a line of points; radius may be a function of how far along it is, 0 to 1 */
  tube(points, radius, color, made = 0, sides = 8) {
    const thick = typeof radius === 'function' ? radius : () => radius;
    const P = points.map((p) => new THREE.Vector3(...p));
    const side = new THREE.Vector3();
    const rows = P.map((p, k) => {
      const f = P[Math.min(P.length - 1, k + 1)].clone().sub(P[Math.max(0, k - 1)]).normalize();
      // Turned as little as possible from one ring to the next
      if (!k) side.set(0, 1, 0).cross(f).lengthSq() > 1e-6 || side.set(1, 0, 0);
      side.addScaledVector(f, -side.dot(f)).normalize();
      const up = f.clone().cross(side);
      const r = thick(k / (P.length - 1));
      return Array.from({ length: sides + 1 }, (_, i) => {
        const a = (i / sides) * 2 * Math.PI;
        return p.clone().addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).toArray();
      });
    });
    this.skin(rows, color, made);
  }

  /**
   * A road along a line of points [x, y, z] on its surface, with traffic, and lit by night.
   * `left`: they drive on the left there. It has no thickness: put something under it. A road of
   * one lane is driven the way the points go. `lane` is how wide they are, m
   */
  road(points, width, { lanes = 4, lamps = true, left = false, lane = 3.4, color = [0.055, 0.055, 0.058] } = {}) {
    this.part++;
    const n = points.length;
    const vary = lanes - (lamps ? 0 : 0.5);
    let along = 0;
    let last = null;
    for (let i = 0; i < n; i++) {
      const [a, b] = [points[Math.max(0, i - 1)], points[Math.min(n - 1, i + 1)]];
      const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const [rx, rz] = [(-(b[2] - a[2]) / len) * (width / 2), ((b[0] - a[0]) / len) * (width / 2)]; // to the right
      const [x, y, z] = points[i];
      if (i) along += Math.hypot(x - points[i - 1][0], y - points[i - 1][1], z - points[i - 1][2]);
      const s = (left ? 1 : -1) * (3.4 / lane); // the shader knows only one width
      const now = { l: [x - rx, y, z - rz], r: [x + rx, y, z + rz], uv: [[along, (-s * width) / 2], [along, (s * width) / 2]] };
      if (last) this.quad(last.l, last.r, now.r, now.l, color, MADE.road, vary, [last.uv[0], last.uv[1], now.uv[1], now.uv[0]]);
      last = now;
    }
  }

  /** An outline of [x, z] pulled up from y0 to y1, and at the top drawn in to `taper` of its size about its middle. It may go round either way */
  prism(outline, y0, y1, color, made = 0, { taper = 1, middle = null, lid = true, vary = (++this.part * 0.618) % 1 } = {}) {
    const turn = outline.reduce((sum, [x, z], i) => { const [a, b] = outline[(i + 1) % outline.length]; return sum + x * b - a * z; }, 0);
    const ring = turn < 0 ? outline : [...outline].reverse(); // anticlockwise from above
    const n = ring.length;
    const [cx, cz] = middle ?? [0, 1].map((k) => ring.reduce((sum, p) => sum + p[k], 0) / n);
    const top = ring.map(([x, z]) => [cx + (x - cx) * taper, cz + (z - cz) * taper]);
    let along = 0;
    for (let i = 0; i < n; i++) {
      const [a, b, c, d] = [ring[i], ring[(i + 1) % n], top[(i + 1) % n], top[i]];
      const next = along + Math.hypot(b[0] - a[0], b[1] - a[1]);
      this.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [c[0], y1, c[1]], [d[0], y1, d[1]], color, made, vary, [[along, y0], [next, y0], [next, y1], [along, y1]]);
      along = next;
    }
    if (!lid || taper < 1e-3) return;
    const first = top.map(([x, z]) => this.vertex([x, y1, z], [0, 1, 0], color, made, vary))[0];
    const cut = earcut(top.flat());
    for (let i = 0; i < cut.length; i += 3) {
      const [p, q, r] = [top[cut[i]], top[cut[i + 1]], top[cut[i + 2]]];
      const up = (q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1]) < 0;
      this.index.push(first + cut[i], first + cut[i + (up ? 1 : 2)], first + cut[i + (up ? 2 : 1)]);
    }
  }

  /** All of it as arrays to send from a worker: what one can see through has an index of its own */
  arrays() {
    const [solid, open] = [[], []];
    for (let i = 0; i < this.index.length; i += 3) (this.made[this.index[i] * 2] >= OPEN ? open : solid).push(this.index[i], this.index[i + 1], this.index[i + 2]);
    return {
      position: new Float32Array(this.position), normal: Int8Array.from(this.normal, (v) => Math.round(v * 127)),
      color: Uint8Array.from(this.color, (v) => Math.round(Math.sqrt(Math.min(v, 1)) * 255)), // by its root, or dark ones come out in steps
      made: new Float32Array(this.made), uv: new Float32Array(this.uv), solid: new Uint32Array(solid), open: new Uint32Array(open),
    };
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('aColor', new THREE.Float32BufferAttribute(this.color.map(Math.sqrt), 3));
    g.setAttribute('aMade', new THREE.Float32BufferAttribute(this.made, 2));
    g.setIndex(this.index);
    return g;
  }
}
