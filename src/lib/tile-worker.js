import { SITES, sculpt, toSite } from './sites.js';
import { drawStreets } from './streets.js';
import { loadBitmap, unpack } from './photo.js';
import { retouch } from './retouch.js';
import { DEM, loadHeights } from './heights.js';
import { FALLS, SEGMENTS, sample } from './grid.js';
import { level } from './level.js';
import { RIM, watered, settled, bedded } from './rivers.js';

/**
 * Turns one map tile into something ready to upload: decodes the elevation,
 * works out where the sea is, and builds the mesh and its slopes.
 *
 * Heights are true heights in km; the vertex shader exaggerates them.
 */
const R = 6371;
const DEG = Math.PI / 180;
const ROW = SEGMENTS + 1;
const SKIRT = SEGMENTS * 4;
const FINE = 128;  // samples across tiles deeper than the elevation data goes
const PLOTS = 16;  // squares across a tile, for finding bare ground
const clamp = (x) => Math.min(Math.max(x, 0), 1);

const canvas = new OffscreenCanvas(DEM, DEM);
const ctx = canvas.getContext('2d', { willReadFrequently: true });

self.onmessage = async ({ data: job }) => {
  try {
    if (job.streets) {
      const drawn = await drawStreets(job.streets);
      self.postMessage({ id: job.id, streets: true, ...drawn }, drawn ? [drawn.lights.buffer] : []);
      return;
    }
    const [satellite, elevation, mapped] = await Promise.all([
      job.satellite && loadBitmap(job.satellite),
      job.elevation && loadHeights(job.elevation).then((heights) =>
        (job.finer && !heights?.some((h) => h > 0.5) ? patchwork(job.finer) : heights)),
      job.water && (job.patch ? watered(job.water, FINE) : watered(job.water, DEM, RIM)).catch(() => null),
    ]);
    if (elevation) level(elevation, job.z, job.x, job.y, job.flat);
    const tile = await build(job, satellite, elevation, mapped);
    const photo = satellite && retouch(unpack(satellite), job.z, job.x, job.y);
    const buffers = new Set();
    for (const a of [photo?.data, tile.positions, tile.heights, tile.slope, tile.grid, tile.base, tile.plots]) if (a) buffers.add(a.buffer);
    self.postMessage({ id: job.id, photo, ...tile }, [...buffers]);
  } catch (error) {
    self.postMessage({ id: job.id, error: error.message, status: error.status ?? 0 });
  }
};

function pixels(bitmap, n) {
  ctx.drawImage(bitmap, 0, 0, n, n);
  return ctx.getImageData(0, 0, n, n).data;
}

/** A tile's heights from those of the four below it, or of the four below one of those */
async function patchwork(urls) {
  const parts = await Promise.all(urls.map((url) => (Array.isArray(url) ? patchwork(url) : loadHeights(url))));
  const heights = new Float32Array(DEM * DEM); // the sea, where there's nothing
  const half = DEM / 2;
  // Without the last row and column, which may be missing: see mend()
  const from = (i) => Math.floor(((i + 0.5) * (DEM - 1)) / half);
  parts.forEach((part, k) => {
    if (!part) return;
    const corner = (k >> 1) * half * DEM + (k & 1) * half;
    for (let j = 0; j < half; j++) {
      for (let i = 0; i < half; i++) heights[corner + j * DEM + i] = part[from(j) * DEM + from(i)];
    }
  });
  return heights;
}

async function build({ z, x, y, patch, coast: around }, satellite, elevation, map) {
  const count = 2 ** z;
  const latAt = (row) => Math.atan(Math.sinh(Math.PI * (1 - (2 * row) / count))) / DEG;
  const lonAt = (col) => (col / count) * 360 - 180;
  const midLat = latAt(y + 0.5);
  const width = (40030 / count) * Math.cos(midLat * DEG); // km across
  const site = z >= 12 ? SITES.find((s) => {
    const [ex, ey] = toSite(s, midLat, lonAt(x + 0.5));
    return Math.hypot(ex, ey) < s.radius[1] + width * 750;
  }) : null;

  // ---- heights in metres, n x n, sampled at pixel centres ----
  const n = patch ? FINE : DEM;
  let grid = new Float32Array(n * n);
  if (patch) {
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) grid[j * n + i] = patchHeight(patch, (i + 0.5) / n, (j + 0.5) / n) * 1000;
    }
  } else if (elevation) {
    grid = elevation;
    // In Antarctica the last hundred metres of a tile may be missing: a ditch, miles deep
    if (y / count > 0.68) {
      const most = 2 ** Math.max(z - 8, 0) + 1;
      const mend = (edge, step) => {
        let k = edge;
        for (let i = 0; i < most && Math.abs(grid[k]) < 0.5; i++) k += step;
        if (grid[k] > 100) for (; edge !== k; edge += step) grid[edge] = grid[k];
      };
      for (let i = 0; i < n; i++) mend(n * (n - 1) + i, -n);
      for (let i = 0; i < n; i++) mend(n * i + n - 1, -1);
    }
  }

  // ---- where the water is ----
  const spacing = (width * 1000) / n; // metres
  const water = new Uint8Array(n * n);
  const photo = satellite && !(map && z < 9) ? retouch({ data: pixels(satellite, n), width: n, height: n }, z, x, y).data : null;
  const colour = z >= 9 ? photo : null; // from further off one can't tell lakes from woods by it
  let share = null;   // how much of each cell is water, says the map
  let mapped = null;  // is it most of it?
  let before = null;  // the heights as the elevation data have them
  let tidal, field;
  if (map && patch) [share, mapped] = [map, map.map((v) => (v > 127 ? 1 : 0))];
  else if (map) ({ share, mapped, before, tidal, field } = await settled(grid, map, around, n, spacing));
  if (patch) for (let i = 0; i < grid.length; i++) water[i] = grid[i] < 0 ? 1 : 0;
  else for (let i = 0; i < grid.length; i++) {
    const h = grid[i];
    if (mapped) { water[i] = tidal[i]; continue; }
    if (!photo) { water[i] = h <= 0.5 ? 1 : 0; continue; }
    const r = photo[i * 4];
    const b = photo[i * 4 + 2];
    // Sand is warm. Surf and the sun's reflection are bright but neutral.
    const warm = (r - b) / (r + b + 20);
    if (h <= 0.6) water[i] = warm < 0.055 ? 1 : 0;
    else if (h <= 3 && z >= 11) water[i] = b - r > 12 ? 1 : 0;
  }
  if (!patch) await bedded(grid, water, { share, field, around, z, n, spacing });
  // Deeper tiles are cut from this, and sculpt it afresh
  const base = site && !patch ? grid.slice() : grid;
  const ours = site ? new Uint8Array(n * n) : null; // where our outlines know better than the map
  if (site) {
    for (let j = 0; j < n; j++) {
      const lat = latAt(y + (j + 0.5) / n);
      for (let i = 0; i < n; i++) {
        const [ex, ey] = toSite(site, lat, lonAt(x + (i + 0.5) / n));
        const k = j * n + i;
        const h = sculpt(site, ex, ey, grid[k]);
        if (Math.hypot(ex, ey) < site.radius[1]) { grid[k] = h; water[k] = h < 0 ? 1 : 0; ours[k] = 1; }
      }
    }
  }

  // ---- slopes, kept at full resolution so relief is crisper than the mesh ----
  // On cliffs, 8 bits are so few that light would fall on them in stripes
  const fine = !!site;
  const slope = fine ? new Uint16Array(n * n * 4) : new Uint8Array(n * n * 4);
  // Light falls on the ground as the data have it, or the banks of rivers and lakes would be outlined
  const coastal = water.includes(1);
  // How steep a river runs, from a little further up to a little further down
  const along = Math.min(Math.max(Math.round(18 / spacing), 2), 12);
  const running = (i, j) => {
    let most = 0;
    for (const [x, y] of [[i - along, j], [i + along, j], [i, j - along], [i, j + along]]) {
      if (x >= 0 && y >= 0 && x < n && y < n && mapped[y * n + x] && !water[y * n + x]) most = Math.max(most, Math.abs(grid[y * n + x] - grid[j * n + i]));
    }
    return most / (along * spacing);
  };
  let lie = grid;
  if (before) {
    lie = grid.slice();
    for (let k = 0; k < lie.length; k++) if (!water[k] && !ours?.[k]) lie[k] = before[k];
  }
  for (let j = 0; j < n; j++) {
    const up = Math.max(0, j - 1) * n;
    const down = Math.min(n - 1, j + 1) * n;
    const tall = ((down - up) / n) * spacing;
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const left = Math.max(0, i - 1);
      const right = Math.min(n - 1, i + 1);
      // Three times as steep: that's how the land is drawn from afar, and it
      // spreads gentle slopes over more of the 8 bits
      const east = 3 * (lie[j * n + right] - lie[j * n + left]) / ((right - left) * spacing);
      const north = 3 * (lie[up + i] - lie[down + i]) / tall;
      const len = Math.sqrt(east * east + north * north + 1);
      const sea = water[k];
      let wet = sea;
      if (mapped) wet = sea || (mapped[k] && !ours?.[k]) ? 1 : 0;
      else if (!wet && colour && Math.abs(east) + Math.abs(north) < 0.02) {
        // Lakes and rivers: level, dark, and blue
        const b = colour[k * 4 + 2];
        if (b - colour[k * 4] > 10 && colour[k * 4 + 1] < 110) wet = 1;
      }
      const level = sea || (mapped && wet);
      const a = 128 - (level ? 0 : (east / len) * 127);
      const b = 128 - (level ? 0 : (north / len) * 127);
      // The sea, a level river or lake, a rapid (up to a fifth of FALLS), or one that falls
      let kind = 0;
      if (sea || (patch && coastal && wet)) kind = 255;
      else if (wet) {
        const x = (grid[j * n + right] - grid[j * n + left]) / (right - left), y = (grid[up + i] - grid[down + i]) / ((down - up) / n);
        const falling = clamp((Math.sqrt(x * x + y * y) / spacing - 0.3) / 0.4);
        kind = (falling ? 0.2 + 0.8 * falling : mapped ? 0.2 * clamp((running(i, j) - 0.003) / 0.007) : 0) * FALLS * 255;
      }
      const o = k * 4;
      if (fine) {
        slope[o] = half(a / 255);
        slope[o + 1] = half(b / 255);
        slope[o + 2] = half(wet);
        slope[o + 3] = half(kind / 255);
      } else {
        slope[o] = a;
        slope[o + 1] = b;
        slope[o + 2] = wet * 255;
        slope[o + 3] = kind;
      }
    }
  }

  const plots = colour && z >= 12 ? findPlots(colour, grid, water, n) : null;

  // ---- mesh: sea-level positions relative to the tile's centre, and heights ----
  for (let i = 0; i < grid.length; i++) grid[i] /= 1000;
  if (base !== grid) for (let i = 0; i < base.length; i++) base[i] /= 1000;
  const total = ROW * ROW + SKIRT;
  const positions = new Float32Array(total * 3);
  const heights = new Float32Array(total * 2);
  const [cx, cy, cz] = point(midLat, lonAt(x + 0.5));
  const turns = Float64Array.from({ length: ROW * 2 }, (_, k) => Math[k & 1 ? 'sin' : 'cos'](lonAt(x + (k >> 1) / SEGMENTS) * DEG));
  for (let j = 0; j < ROW; j++) {
    const lat = latAt(y + j / SEGMENTS);
    const c = Math.cos(lat * DEG);
    const s = Math.sin(lat * DEG);
    for (let i = 0; i < ROW; i++) {
      const k = j * ROW + i;
      positions[k * 3] = R * c * turns[i * 2] - cx;
      positions[k * 3 + 1] = R * s - cy;
      positions[k * 3 + 2] = -R * c * turns[i * 2 + 1] - cz;
      heights[k * 2] = patch
        ? edgeHeight(i / SEGMENTS, j / SEGMENTS, lat, lonAt(x + i / SEGMENTS))
        : sample(grid, n, i / SEGMENTS, j / SEGMENTS);
    }
  }
  function edgeHeight(u, v, lat, lon) {
    // Deep tiles are cut from a smooth surface, so neighbours agree exactly
    let h = patchHeight(patch, u, v) * 1000;
    if (site) h = sculpt(site, ...toSite(site, lat, lon), h);
    return h / 1000;
  }
  // The surface as the tile above draws it, to melt out of as we approach
  const at = (i, j) => heights[(j * ROW + i) * 2];
  for (let j = 0; j < ROW; j++) {
    for (let i = 0; i < ROW; i++) {
      const oi = i & 1;
      const oj = j & 1;
      heights[(j * ROW + i) * 2 + 1] = oi && oj ? (at(i + 1, j - 1) + at(i - 1, j + 1)) / 2
        : oi ? (at(i - 1, j) + at(i + 1, j)) / 2
          : oj ? (at(i, j - 1) + at(i, j + 1)) / 2 : at(i, j);
    }
  }
  // Skirt: the rim again, dropped, to hide cracks between levels
  const depth = Math.max(0.012, width * 0.012);
  let k = ROW * ROW;
  const rim = (i, j) => {
    const v = j * ROW + i;
    positions.copyWithin(k * 3, v * 3, v * 3 + 3);
    heights[k * 2] = heights[v * 2] - depth;
    heights[k * 2 + 1] = heights[v * 2 + 1] - depth;
    k++;
  };
  for (let i = 0; i < SEGMENTS; i++) rim(i, 0);
  for (let j = 0; j < SEGMENTS; j++) rim(SEGMENTS, j);
  for (let i = SEGMENTS; i > 0; i--) rim(i, SEGMENTS);
  for (let j = SEGMENTS; j > 0; j--) rim(0, j);

  let peak = 0;
  for (const h of grid) if (h > peak) peak = h;
  for (const h of heights) if (h > peak) peak = h;
  return { positions, heights, slope, grid, base, n, peak, rough: [2, 4, 8].map((step) => roughness(at, step) + (width * step / SEGMENTS) ** 2 / (8 * R)), wet: water.includes(1), mapped: !!mapped, plots };
}

/** How far off the ground would be if drawn with only every so many rows of the mesh, km */
function roughness(at, step) {
  let worst = 0;
  for (let j = 0; j < SEGMENTS; j += step) {
    for (let i = 0; i < SEGMENTS; i += step) {
      const [a, b, c, d] = [at(i, j), at(i + step, j), at(i, j + step), at(i + step, j + step)];
      for (let y = 0; y <= step; y++) {
        for (let x = 0; x <= step; x++) {
          const [u, v] = [x / step, y / step];
          const flat = u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
          worst = Math.max(worst, Math.abs(flat - at(i + x, j + y)));
        }
      }
    }
  }
  return worst;
}

/**
 * For each square of a tile: what could grow on it (1 for bushes, 2 for grass),
 * and how low and how high the ground is where it does, km. The rules are those
 * of shaders/plants.js, somewhat relaxed: this is only for skipping ground
 * that's sure to be bare, or out of sight.
 */
const LINEAR = Float32Array.from({ length: 256 }, (_, i) => (i < 11 ? i / 3294.6 : ((i / 255 + 0.055) / 1.055) ** 2.4));
function findPlots(colour, grid, water, n) {
  const plots = new Float32Array(PLOTS * PLOTS * 3);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      if (water[k] || grid[k] < 1) continue;
      const r = LINEAR[colour[k * 4]];
      const g = LINEAR[colour[k * 4 + 1]];
      const b = LINEAR[colour[k * 4 + 2]];
      const light = 0.25 * r + 0.6 * g + 0.15 * b;
      const green = (g - 0.5 * (r + b)) / (g + 0.004);
      if (green < -0.08 || light > 0.23) continue;
      const plot = (Math.floor((j * PLOTS) / n) * PLOTS + Math.floor((i * PLOTS) / n)) * 3;
      plots[plot + 1] = plots[plot] ? Math.min(plots[plot + 1], grid[k] / 1000) : grid[k] / 1000;
      plots[plot + 2] = Math.max(plots[plot + 2], grid[k] / 1000);
      plots[plot] |= green > 0.03 && light < 0.12 ? 3 : 2;
    }
  }
  return plots;
}

/** A half-precision float, for numbers from 0 to 1 */
const single = new Float32Array(1);
const bits = new Uint32Array(single.buffer);
function half(v) {
  if (v < 6.2e-5) return 0;
  single[0] = v;
  return (bits[0] - 0x38000000 + 0x1000) >> 13;
}

function point(lat, lon) {
  const c = Math.cos(lat * DEG);
  return [R * c * Math.cos(lon * DEG), R * Math.sin(lat * DEG), -R * c * Math.sin(lon * DEG)];
}

/** Bicubic, from a piece of a shallower tile's heights */
function patchHeight({ data, n, x0, y0, scale }, u, v) {
  const x = Math.min(n - 1.001, Math.max(0, x0 + u * scale));
  const y = Math.min(n - 1.001, Math.max(0, y0 + v * scale));
  const i = Math.floor(x);
  const j = Math.floor(y);
  const cubic = (a, b, c, d, t) =>
    b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  const row = (jj) => {
    const o = Math.min(n - 1, Math.max(0, jj)) * n;
    return cubic(data[o + Math.max(0, i - 1)], data[o + i], data[o + Math.min(n - 1, i + 1)],
      data[o + Math.min(n - 1, i + 2)], x - i);
  };
  return cubic(row(j - 1), row(j), row(j + 1), row(j + 2), y - j);
}
