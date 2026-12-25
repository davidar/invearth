import earcut from 'three/src/extras/lib/earcut.js';
import { loadVectors, readLayer } from './mvt.js';
import { loadBitmap, unpack } from './photo.js';

/**
 * Stands the buildings of one map tile on the ground: walls and roofs out of
 * footprints and heights, coloured after the photograph of their roofs.
 *
 * Everything is packed small, a city has a lot of it:
 *   at     where, in quarters of a map unit from the tile's corner
 *   tall   the ground here and this corner's height over it, the building's
 *          whole height (decimetres), and a number that is its own
 *   wall   how far along its wall, and how long that is (5 cm); 0, 0 on a roof
 *   look   colour, and what kind of building
 */
const DEG = Math.PI / 180;
const ZOOM = 15;
const DEM = 256;
const HOUSE = 0;
const FLATS = 1;
const OFFICES = 2;
const RIBBONS = 3;
const GLASS = 4;
const IRON = 5;
const PLASTER = [[226, 219, 204], [214, 198, 170], [201, 188, 170], [235, 232, 224], [190, 160, 130], [172, 118, 92], [208, 206, 200]];
const STONE = [[176, 164, 146], [150, 138, 124], [128, 92, 74], [196, 188, 174], [142, 142, 140], [110, 84, 70], [205, 200, 190]];
const STEEL = [[92, 104, 116], [70, 80, 90], [120, 128, 134], [84, 92, 92], [56, 62, 70]];

const canvas = new OffscreenCanvas(DEM, DEM);
const ctx = canvas.getContext('2d', { willReadFrequently: true });

self.onmessage = async ({ data: job }) => {
  try {
    if (job.probe) {
      self.postMessage({ id: job.id, bits: await (job.tall ? towering(job.probe, job.tall) : inhabited(job.probe)) });
      return;
    }
    const built = await build(job);
    const buffers = Object.values(built).filter((v) => ArrayBuffer.isView(v)).map((v) => v.buffer);
    if (built.photo) buffers.push(built.photo.data.buffer);
    self.postMessage({ id: job.id, ...built }, buffers);
  } catch (error) {
    self.postMessage({ id: job.id, error: error.message });
  }
};

/** Which sixteenths of a shallower tile have streets, and so perhaps buildings: a bit for each */
async function inhabited(url) {
  const { extent, features } = readLayer(await loadVectors(url), 'road');
  let bits = 0;
  for (const { kind, tags, paths } of features) {
    if (kind !== 2 || /path|track|ferry|rail|aerialway|golf/.test(tags.class)) continue;
    for (const path of paths) {
      for (let i = 0; i < path.length; i += 2) {
        const next = Math.min(i + 2, path.length - 2);
        for (const t of [0, 0.33, 0.67]) {
          const x = Math.floor(((path[i] + (path[next] - path[i]) * t) / extent) * 4);
          const y = Math.floor(((path[i + 1] + (path[next + 1] - path[i + 1]) * t) / extent) * 4);
          if (x >= 0 && y >= 0 && x < 4 && y < 4) bits |= 1 << (y * 4 + x);
        }
      }
    }
  }
  return bits;
}

/** Which quarters of a tile have something tall in them. It only knows the largest buildings, but a tall one is seldom alone */
async function towering(url, tall) {
  const { extent, features } = readLayer(await loadVectors(url), 'building');
  let bits = 0;
  for (const { tags, paths } of features) {
    if (!(tags.height >= tall) || !paths.length) continue;
    const x = mean(paths[0], 0) / extent;
    const y = mean(paths[0], 1) / extent;
    for (let i = 0; i < 4; i++) {
      // Its neighbours' quarters too, if it's near them
      if (Math.abs(x - 0.25 - 0.5 * (i & 1)) < 0.4 && Math.abs(y - 0.25 - 0.5 * (i >> 1)) < 0.4) bits |= 1 << i;
    }
  }
  return bits;
}

async function loadPixels(url) {
  const bitmap = await loadBitmap(url).catch((error) => {
    if (error.status === 404 || error.status === 422) return null; // there is none
    throw error;
  });
  if (!bitmap) return null;
  ctx.drawImage(bitmap, 0, 0, DEM, DEM);
  return { bitmap, data: ctx.getImageData(0, 0, DEM, DEM).data };
}

async function build({ x, y, vectors, elevation, window, satellite, avoid, iron, tall: least }) {
  const [tile, relief, picture] = await Promise.all([loadVectors(vectors), loadPixels(elevation), satellite && loadPixels(satellite)]);
  relief?.bitmap.close();
  const { extent, features } = readLayer(tile, 'building');
  const count = 2 ** ZOOM;
  const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / count)));
  const unit = (40030000 * Math.cos(lat)) / count / extent; // metres
  const at = [];
  const tall = [];
  const wall = [];
  const look = [];
  const index = [];

  const texel = (px, py) => {
    const i = Math.min(DEM - 1, Math.max(0, Math.floor((px / extent) * DEM)));
    const j = Math.min(DEM - 1, Math.max(0, Math.floor((py / extent) * DEM)));
    return (j * DEM + i) * 4;
  };
  const groundAt = (px, py) => {
    if (!relief) return 0;
    const k = texel((window.u + (px / extent) * window.size) * extent, (window.v + (py / extent) * window.size) * extent);
    const d = relief.data;
    return Math.max(0.8, -10000 + (d[k] * 65536 + d[k + 1] * 256 + d[k + 2]) * 0.1);
  };

  // ---- which buildings, and what they stand on ----
  const buildings = [];
  const feet = new Map(); // parts of one building share its ground
  const whole = new Set(features.map(({ tags }) => tags.building_id).filter(Boolean)); // those drawn in parts
  const towers = new Map(); // great lattice towers, and where their middles are
  for (const { id, tags, paths } of features) {
    if (!(tags.height > 150) || !paths.length) continue;
    const [px, py] = [mean(paths[0], 0) / extent, mean(paths[0], 1) / extent];
    const known = iron.find((t) => Math.hypot(px - t.u, py - t.v) * extent * unit < 60);
    if (known) towers.set(id, { x: px * extent, y: py * extent, height: tags.height, paint: known.paint });
  }
  let lowest = Infinity;
  for (const { id, kind, tags, paths } of features) {
    // Those that aren't to be extruded are outlines around their parts, or have none
    if (kind !== 3 || tags.underground === 'true' || (tags.extrude !== 'true' && whole.has(id))) continue;
    for (const { outer, holes } of polygons(paths, 0.35 / unit, extent)) {
      const size = area(outer) * unit * unit;
      if (size < 9) continue;
      const cx = mean(outer, 0);
      const cy = mean(outer, 1);
      if (avoid.some((a) => Math.hypot(cx / extent - a.u, cy / extent - a.v) * extent * unit < a.radius)) continue;
      const all = tags.building_id ?? id;
      let foot = feet.get(all) ?? Infinity;
      for (let i = 0; i < outer.length; i += 2) foot = Math.min(foot, groundAt(outer[i], outer[i + 1]));
      feet.set(all, foot);
      lowest = Math.min(lowest, foot);
      const seed = random(Number(all) || cx * 7 + cy);
      let height = Number(tags.height) || 3;
      if (height <= 3.5) height = 3.2 + seed * 2.6; // nobody measured it
      if (height < least) continue;
      const from = Math.min(Number(tags.min_height) || 0, height - 1);
      const tower = towers.get(all);
      // A tower without parts gets its curve in slices
      if (tower && from === 0 && height > tower.height - 5) {
        for (let i = 0; i < 9; i++) buildings.push({ outer, holes, whole: all, size, cx, cy, seed, from: (height * i) / 9, height: (height * (i + 1)) / 9, tower, slice: true });
        continue;
      }
      buildings.push({ outer, holes, whole: all, size, cx, cy, seed, height, from, tower });
    }
  }
  if (!buildings.length) { picture?.bitmap.close(); return { empty: true }; }

  // ---- walls and roofs ----
  let peak = 0;
  const standing = new Map(); // walls by their corners: from what height to what height
  for (const b of buildings) {
    const { outer, holes, size, seed, height, from, tower, slice } = b;
    const base = Math.round((feet.get(b.whole) - lowest) * 10);
    const own = Math.floor(seed * 65535);
    peak = Math.max(peak, base / 10 + height);
    const kind = tower ? IRON : height > 70 ? (seed < 0.55 ? GLASS : seed < 0.75 ? RIBBONS : OFFICES)
      : height > 26 ? (seed < 0.2 ? GLASS : seed < 0.45 ? RIBBONS : seed < 0.75 ? OFFICES : FLATS)
        : height > 9 || size > 500 ? (seed < 0.2 ? RIBBONS : seed < 0.45 ? OFFICES : FLATS) : HOUSE;
    const roof = roofColour(b);
    const palette = kind === GLASS ? STEEL : kind === HOUSE || kind === FLATS ? PLASTER : STONE;
    const paint = tower?.paint ?? palette[Math.floor(random(own + 3) * palette.length)].map((v, i) => Math.round(v * 0.86 + roof[i] * 0.14));
    // Iron towers taper in a curve, whatever the map says
    const waist = tower && ((h) => 0.065 + 0.935 * Math.exp(-h / (0.29 * tower.height)));
    const mast = tower && !slice && height > tower.height - 5;
    const corner = (px, py, h, u, len, c, top) => {
      if (tower) {
        const s = mast ? (h > from ? 0.08 : 0.4) : waist(h) / (slice ? 1 : waist(from));
        px = tower.x + (px - tower.x) * s;
        py = tower.y + (py - tower.y) * s;
      }
      at.push(Math.round(px * 4 * (4096 / extent)), Math.round(py * 4 * (4096 / extent)));
      tall.push(base, Math.round(h * 10), Math.round(top * 10), own);
      wall.push(Math.min(65535, Math.round(u * 20)), Math.min(65535, Math.round(len * 20)));
      look.push(c[0], c[1], c[2], kind);
      return at.length / 2 - 1;
    };

    // A pitched roof, where people have them
    const pitched = kind === HOUSE && !holes.length && from === 0 && size < 420 && Math.abs(lat) > 33 * DEG && random(own + 5) < 0.9;
    const ridge = pitched ? inset(outer, unit) : null;
    const eaves = ridge ? Math.max(2.4, height - ridge.depth * 0.25) : height;

    for (const ring of [outer, ...holes]) {
      for (let i = 0; i < ring.length; i += 2) {
        const j = (i + 2) % ring.length;
        const [ax, ay, bx, by] = [ring[i], ring[i + 1], ring[j], ring[j + 1]];
        // Not where the map was cut
        if ((ax <= 0 && bx <= 0) || (ay <= 0 && by <= 0) || (ax >= extent && bx >= extent) || (ay >= extent && by >= extent)) continue;
        const len = Math.hypot(bx - ax, by - ay) * unit;
        if (len < 0.2) continue;
        // Some are on the map twice, or in parts that overlap. Walls in the same place would
        // fight over it, so only build where there's none yet
        const where = `${ax},${ay},${bx},${by}`;
        const others = (!tower && standing.get(where)) || [];
        standing.set(where, [...others, [from + base / 10, eaves + base / 10]]);
        let bare = [[from, eaves]];
        for (const other of others) {
          const [low, high] = other.map((h) => h - base / 10);
          bare = bare.flatMap(([a, b]) => [[a, Math.min(b, low)], [Math.max(a, high), b]]).filter(([a, b]) => b - a > 0.1);
        }
        for (const [low, high] of bare) {
          const a = corner(ax, ay, low, 0, len, paint, eaves);
          corner(ax, ay, high, 0, len, paint, eaves);
          corner(bx, by, high, len, len, paint, eaves);
          corner(bx, by, low, len, len, paint, eaves);
          index.push(a, a + 1, a + 2, a, a + 2, a + 3);
        }
      }
    }

    let top = outer;
    let level = height;
    if (ridge) {
      top = ridge.ring;
      level = eaves + ridge.depth * 0.52;
      for (let i = 0; i < outer.length; i += 2) {
        const j = (i + 2) % outer.length;
        const a = corner(outer[i], outer[i + 1], eaves, 0, 0, roof, level);
        corner(top[i], top[i + 1], level, 0, 0, roof, level);
        corner(top[j], top[j + 1], level, 0, 0, roof, level);
        corner(outer[j], outer[j + 1], eaves, 0, 0, roof, level);
        index.push(a, a + 1, a + 2, a, a + 2, a + 3);
      }
    }
    const flat = [top, ...holes].flat();
    const starts = [];
    let n = top.length / 2;
    for (const hole of holes) { starts.push(n); n += hole.length / 2; }
    const first = at.length / 2;
    for (let i = 0; i < flat.length; i += 2) corner(flat[i], flat[i + 1], level, 0, 0, roof, level);
    const cut = earcut(flat, starts);
    for (let i = 0; i < cut.length; i += 3) {
      const [a, b2, c] = [cut[i] * 2, cut[i + 1] * 2, cut[i + 2] * 2];
      const turn = (flat[b2] - flat[a]) * (flat[c + 1] - flat[a + 1]) - (flat[c] - flat[a]) * (flat[b2 + 1] - flat[a + 1]);
      index.push(first + cut[i], first + cut[i + (turn > 0 ? 2 : 1)], first + cut[i + (turn > 0 ? 1 : 2)]);
    }
  }

  function roofColour({ outer, cx, cy }) {
    if (!picture) return [128, 124, 118];
    const sum = [0, 0, 0];
    let n = 0;
    for (let i = 0; i < outer.length; i += 2) {
      for (const t of [0.15, 0.45, 0.7]) {
        const k = texel(cx + (outer[i] - cx) * t, cy + (outer[i + 1] - cy) * t);
        for (let c = 0; c < 3; c++) sum[c] += picture.data[k + c];
        n++;
      }
    }
    return sum.map((v) => Math.round(v / n));
  }

  return {
    at: new Int16Array(at), tall: new Uint16Array(tall), wall: new Uint16Array(wall), look: new Uint8Array(look),
    index: new Uint32Array(index), lowest: lowest / 1000, peak: peak / 1000, photo: picture ? unpack(picture.bitmap) : null, open: towers.size > 0,
  };
}

/** Rings into outlines with their holes, cut to the tile, without corners that aren't */
function polygons(rings, small, extent) {
  const out = [];
  for (const ring of rings) {
    const neat = tidy(clip(ring, extent), small);
    if (neat.length < 6) continue;
    if (area(ring) > 0) out.push({ outer: neat, holes: [] });
    else out[out.length - 1]?.holes.push(neat);
  }
  return out;
}

/** Neighbouring tiles overlap a little: keep to our side of the border */
function clip(ring, extent) {
  let from = ring;
  for (const [axis, edge, sign] of [[0, 0, 1], [0, extent, -1], [1, 0, 1], [1, extent, -1]]) {
    const inside = (i) => (from[i + axis] - edge) * sign >= 0;
    let clean = true;
    for (let i = 0; i < from.length && clean; i += 2) clean = inside(i);
    if (clean) continue;
    const to = [];
    for (let i = 0; i < from.length; i += 2) {
      const j = (i + 2) % from.length;
      if (inside(i)) to.push(from[i], from[i + 1]);
      if (inside(i) !== inside(j)) {
        const t = (edge - from[i + axis]) / (from[j + axis] - from[i + axis]);
        const p = [from[i] + (from[j] - from[i]) * t, from[i + 1] + (from[j + 1] - from[i + 1]) * t];
        p[axis] = edge;
        to.push(...p);
      }
    }
    from = to;
  }
  return from;
}

function tidy(ring, small) {
  let points = [];
  for (let i = 0; i < ring.length; i += 2) {
    const n = points.length;
    if (!n || Math.hypot(ring[i] - points[n - 2], ring[i + 1] - points[n - 1]) > small) points.push(ring[i], ring[i + 1]);
  }
  while (points.length > 2 && Math.hypot(points[0] - points.at(-2), points[1] - points.at(-1)) <= small) points = points.slice(0, -2);
  const out = [];
  const n = points.length;
  for (let i = 0; i < n; i += 2) {
    const [ax, ay, bx, by, cx, cy] = [points[(i + n - 2) % n], points[(i + n - 1) % n], points[i], points[i + 1], points[(i + 2) % n], points[(i + 3) % n]];
    const turn = (bx - ax) * (cy - by) - (by - ay) * (cx - bx);
    const straight = Math.hypot(bx - ax, by - ay) * Math.hypot(cx - bx, cy - by);
    if (Math.abs(turn) > 0.05 * straight) out.push(bx, by);
  }
  return out;
}

/** The outline drawn in evenly, as far as it will go: where a roof comes to its ridge */
function inset(ring, unit) {
  const n = ring.length;
  let round = 0;
  for (let i = 0; i < n; i += 2) round += Math.hypot(ring[(i + 2) % n] - ring[i], ring[(i + 3) % n] - ring[i + 1]);
  for (const part of [1.85, 1.5, 1.2, 0.95, 0.7, 0.5]) {
    const d = (area(ring) / round) * part;
    const inner = [];
    for (let i = 0; i < n; i += 2) {
      const [ax, ay, bx, by, cx, cy] = [ring[(i + n - 2) % n], ring[(i + n - 1) % n], ring[i], ring[i + 1], ring[(i + 2) % n], ring[(i + 3) % n]];
      const l1 = Math.hypot(bx - ax, by - ay);
      const l2 = Math.hypot(cx - bx, cy - by);
      // Inwards from each side: to the right of where it's going
      const [n1x, n1y, n2x, n2y] = [-(by - ay) / l1, (bx - ax) / l1, -(cy - by) / l2, (cx - bx) / l2];
      const s = 1 + n1x * n2x + n1y * n2y;
      if (s < 0.15) break;
      inner.push(bx + (d * (n1x + n2x)) / s, by + (d * (n1y + n2y)) / s);
    }
    if (inner.length < n) return null;
    let sound = area(inner) > 0;
    for (let i = 0; i < n && sound; i += 2) {
      const j = (i + 2) % n;
      sound = (inner[j] - inner[i]) * (ring[j] - ring[i]) + (inner[j + 1] - inner[i + 1]) * (ring[j + 1] - ring[i + 1]) > 0;
    }
    if (sound) return { ring: inner, depth: d * unit };
  }
  return null;
}

/** Positive for outlines, negative for holes; y points down */
function area(ring) {
  let sum = 0;
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length;
    sum += ring[i] * ring[j + 1] - ring[j] * ring[i + 1];
  }
  return sum / 2;
}
function mean(ring, axis) {
  let sum = 0;
  for (let i = axis; i < ring.length; i += 2) sum += ring[i];
  return sum / (ring.length / 2);
}
function random(seed) {
  const v = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return v - Math.floor(v);
}
