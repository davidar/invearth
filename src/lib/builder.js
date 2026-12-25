import * as THREE from 'three';

/** What a surface is made of; the shader adds the detail */
export const MADE = {
  paint: 0, stone: 1, roof: 2, metal: 3, window: 4, lens: 5, drystone: 6, concrete: 7, lamp: 8, timber: 9,
};

/** Collects simple shapes into one mesh. Metres; x east, y up, z south. */
export class Builder {
  constructor() {
    this.position = [];
    this.normal = [];
    this.color = [];
    this.made = [];     // what it's made of, and a number that varies from part to part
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

  vertex(p, n, color, made, vary) {
    const v = new THREE.Vector3(...p).applyMatrix4(this.matrix);
    const m = new THREE.Vector3(...n).transformDirection(this.matrix);
    this.position.push(v.x, v.y, v.z);
    this.normal.push(m.x, m.y, m.z);
    this.color.push(...color);
    this.made.push(made, vary);
    return this.position.length / 3 - 1;
  }

  /** Corners anticlockwise as seen from outside */
  quad(a, b, c, d, color, made = 0, vary = (this.part * 0.618) % 1) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (Math.hypot(...n) < 1e-9) {
      const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    }
    const i = [a, b, c, d].map((p) => this.vertex(p, n, color, made, vary));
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

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('aColor', new THREE.Float32BufferAttribute(this.color, 3));
    g.setAttribute('aMade', new THREE.Float32BufferAttribute(this.made, 2));
    g.setIndex(this.index);
    return g;
  }
}
