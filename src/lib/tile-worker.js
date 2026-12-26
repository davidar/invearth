import { SITES, sculpt, toSite } from './sites.js';
import { drawStreets } from './streets.js';
import { loadVectors, readLayer } from './mvt.js';
import { loadBitmap, unpack } from './photo.js';
import { retouch } from './retouch.js';
import { DEM, loadHeights } from './heights.js';
import { FALLS, HOLLOW, dry, sample } from './grid.js';
import { level } from './level.js';

/**
 * Turns one map tile into something ready to upload: decodes the elevation,
 * works out where the sea is, and builds the mesh and its slopes.
 *
 * Heights are true heights in km; the vertex shader exaggerates them.
 */
const R = 6371;
const DEG = Math.PI / 180;
const SEGMENTS = 64;
const ROW = SEGMENTS + 1;
const SKIRT = SEGMENTS * 4;
const FINE = 128;  // samples across tiles deeper than the elevation data goes
const PLOTS = 16;  // squares across a tile, for finding bare ground

const BORDER = 12;  // of the neighbours, round a coast
const WIDE = DEM + 2 * BORDER;
const SMEAR = 70;   // metres: so far the elevation data spread steep banks over the water below
const RIM = 16;     // cells: so far beyond its own edge a map tile knows the water
const clamp = (x) => Math.min(Math.max(x, 0), 1);
const atSea = (h) => h <= 3 && h > HOLLOW; // whether water that high is level with it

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
      job.water && waterways(job.water.url).then((map) => (job.patch ? waterMask(map, job.water, FINE) : waterMask(map, wider(job.water, RIM), DEM + 2 * RIM))).catch(() => null),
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

/** The same part of a tile, and so many cells more on every side */
const wider = ({ u, v, size, ...rest }, cells) => ({ ...rest, u: u - (size * cells) / DEM, v: v - (size * cells) / DEM, size: size * (1 + (2 * cells) / DEM) });

/** What's asked for again and again, but only the latest of it. If it fails, it's asked for anew */
function remember(kept, most, key, load) {
  let value = kept.get(key);
  if (value) kept.delete(key); // it's put back at the end of the queue
  else {
    value = load();
    value.catch(() => kept.delete(key));
  }
  kept.set(key, value);
  if (kept.size > most) kept.delete(kept.keys().next().value);
  return value;
}

/** Water on a tile of the map, and the bridges over it */
const maps = new Map();
const waterways = (url) => remember(maps, 24, url, async () => {
  const tile = await loadVectors(url);
  const { extent, features } = readLayer(tile, 'water');
  const water = features.filter(({ kind }) => kind === 3);
  const bridges = water.length ? readLayer(tile, 'road').features.filter(({ kind, tags }) => kind === 2 && tags.structure === 'bridge') : [];
  return { extent, water, bridges };
});

/** How much of each cell is water on the map, 0 to 255, over a tile or a part of it */
const pool = new OffscreenCanvas(WIDE, WIDE).getContext('2d', { willReadFrequently: true });
function waterMask({ extent, water, bridges }, { u, v, size, z, lat }, n) {
  const mask = new Uint8Array(n * n);
  if (!water.length) return mask;
  const scale = n / (extent * size);
  pool.setTransform(1, 0, 0, 1, 0, 0);
  pool.clearRect(0, 0, n, n);
  pool.setTransform(scale, 0, 0, scale, -u * extent * scale, -v * extent * scale);
  pool.beginPath();
  for (const { paths } of water) {
    for (const path of paths) {
      pool.moveTo(path[0], path[1]);
      for (let i = 2; i < path.length; i += 2) pool.lineTo(path[i], path[i + 1]);
      pool.closePath();
    }
  }
  pool.fill();
  // Not where a bridge crosses
  const metre = extent / ((40030000 * Math.cos(lat)) / 2 ** z);
  pool.globalCompositeOperation = 'destination-out';
  pool.lineCap = 'butt';
  for (const { tags, paths } of bridges) {
    pool.lineWidth = metre * (/motorway|trunk|primary/.test(tags.class) ? 24 : /secondary|tertiary|rail/.test(tags.class) ? 17 : /street|link/.test(tags.class) ? 11 : 6);
    pool.beginPath();
    for (const path of paths) {
      pool.moveTo(path[0], path[1]);
      for (let i = 2; i < path.length; i += 2) pool.lineTo(path[i], path[i + 1]);
    }
    pool.stroke();
  }
  pool.globalCompositeOperation = 'source-over';
  const { data } = pool.getImageData(0, 0, n, n);
  for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4 + 3];
  return mask;
}

/**
 * Elevation data have steep banks smeared out over the water, which then would
 * climb them. So it's lowered to the lowest of it close by, and raised again to
 * the highest: a waterfall moves upstream and returns to its place, but where
 * only a bank was high the water stays down
 */
function settle(heights, water, n, spacing) {
  // With a rim, and Infinity wherever there's no water, no cell has to ask what's beside it
  const wide = n + 2;
  const level = new Float32Array(wide * wide).fill(Infinity);
  const cells = new Int32Array(n * n);
  const row = new Int32Array(n + 1); // where each one begins among them
  let count = 0;
  for (let j = 0; j < n; j++) {
    row[j] = count;
    for (let i = 0; i < n; i++) {
      if (!water[j * n + i]) continue;
      const k = (j + 1) * wide + i + 1;
      level[k] = heights[j * n + i];
      cells[count++] = k;
    }
  }
  row[n] = count;
  if (!count) return;
  const next = new Float32Array(count);
  const stirred = new Int32Array(n + 2); // the round in which anything last changed there
  const busy = new Uint8Array(n);
  const sink = () => {
    const rounds = Math.max(1, Math.round(SMEAR / spacing));
    stirred.fill(rounds + 1);
    for (let left = rounds; left; left--) {
      // In turn from the four next to each and from all eight: that's almost round
      const all = left % 2 === 0;
      let any = false;
      for (let j = 0; j < n; j++) {
        // Where all has been still for two rounds, it stays so
        busy[j] = row[j] < row[j + 1] && Math.min(stirred[j], stirred[j + 1], stirred[j + 2]) <= left + 2 ? 1 : 0;
        if (!busy[j]) continue;
        any = true;
        for (let c = row[j]; c < row[j + 1]; c++) {
          const k = cells[c];
          let h = level[k];
          if (level[k - 1] < h) h = level[k - 1];
          if (level[k + 1] < h) h = level[k + 1];
          if (level[k - wide] < h) h = level[k - wide];
          if (level[k + wide] < h) h = level[k + wide];
          if (all) {
            if (level[k - wide - 1] < h) h = level[k - wide - 1];
            if (level[k - wide + 1] < h) h = level[k - wide + 1];
            if (level[k + wide - 1] < h) h = level[k + wide - 1];
            if (level[k + wide + 1] < h) h = level[k + wide + 1];
          }
          next[c] = h;
        }
      }
      if (!any) break;
      for (let j = 0; j < n; j++) {
        if (!busy[j]) continue;
        for (let c = row[j]; c < row[j + 1]; c++) {
          if (next[c] < level[cells[c]]) { level[cells[c]] = next[c]; stirred[j + 1] = left; }
        }
      }
    }
  };
  const turn = () => { for (let c = 0; c < count; c++) level[cells[c]] = -level[cells[c]]; };
  sink();
  turn(); // to raise it is to sink it upside down
  sink();
  turn();
  // That makes terraces of a slope
  for (let left = 3; left; left--) {
    for (let c = 0; c < count; c++) {
      const k = cells[c];
      let sum = level[k], parts = 1;
      if (level[k - 1] < Infinity) { sum += level[k - 1]; parts++; }
      if (level[k + 1] < Infinity) { sum += level[k + 1]; parts++; }
      if (level[k - wide] < Infinity) { sum += level[k - wide]; parts++; }
      if (level[k + wide] < Infinity) { sum += level[k + wide]; parts++; }
      next[c] = sum / parts;
    }
    for (let c = 0; c < count; c++) level[cells[c]] = next[c];
  }
  for (let j = 0; j < n; j++) {
    const back = (j + 1) * wide + 1 - j * n;
    for (let c = row[j]; c < row[j + 1]; c++) heights[cells[c] - back] = Math.min(heights[cells[c] - back], level[cells[c]]);
  }
}

/**
 * The mesh is coarser than the shores of rivers and lakes. Any of its facets with
 * water in it has to lie level, or that would climb the bank: so banks begin behind
 * it. And where the data had put the water a little too high, the ground beside it
 * comes down as well, or a river in a town would run in a canyon. (Not below cliffs.)
 * Both arrays reach across the tile's edge. level: how high lakes lie, and Infinity on
 * land; smear: how much too high they were
 */
function embank(grid, level, smear, n, spacing) {
  const wide = n + 2 * RIM;
  const flat = Math.ceil(1.6 * (n / SEGMENTS)) - 1;
  const reach = Math.max(flat, Math.min(RIM, Math.round(90 / spacing)));
  const ashore = new Uint8Array(level.length); // how many cells: 255 is water
  for (let k = 0; k < ashore.length; k++) if (level[k] < Infinity) ashore[k] = 255;
  const last = ashore.length - wide;
  let shore = new Int32Array(ashore.length), next = new Int32Array(ashore.length), count = 0, more = 0;
  for (let k = 0; k < ashore.length; k++) {
    if (!ashore[k]) continue;
    const i = k % wide;
    if ((k >= wide && !ashore[k - wide]) || (k < last && !ashore[k + wide]) || (i > 0 && !ashore[k - 1]) || (i < wide - 1 && !ashore[k + 1])) shore[count++] = k;
  }
  let step = 1;
  const spread = (k, m) => {
    if (ashore[m] === 0) {
      ashore[m] = step;
      level[m] = level[k];
      smear[m] = smear[k];
      next[more++] = m;
    } else if (ashore[m] === step) {
      level[m] = Math.min(level[m], level[k]);
      smear[m] = Math.max(smear[m], smear[k]);
    }
  };
  for (; step <= reach && count; step++) {
    more = 0;
    for (let c = 0; c < count; c++) {
      const k = shore[c], i = k % wide, north = k >= wide, south = k < last, west = i > 0, east = i < wide - 1;
      if (north) spread(k, k - wide);
      if (south) spread(k, k + wide);
      if (west) spread(k, k - 1);
      if (east) spread(k, k + 1);
      if (step % 2) continue;
      if (north && west) spread(k, k - wide - 1);
      if (south && west) spread(k, k + wide - 1);
      if (north && east) spread(k, k - wide + 1);
      if (south && east) spread(k, k + wide + 1);
    }
    [shore, next] = [next, shore];
    count = more;
  }
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const m = (j + RIM) * wide + RIM + i;
      if (!ashore[m]) continue;
      const k = j * n + i;
      const beyond = ashore[m] === 255 ? 0 : clamp((ashore[m] - flat) / (reach + 1 - flat));
      const least = Math.min(grid[k], level[m]);
      grid[k] = beyond > 0 ? Math.max(least, grid[k] - smear[m] * (1 - beyond * beyond * (3 - 2 * beyond))) : least;
    }
  }
}

/**
 * Which of the map's water is the sea. Ships, piers and bridges leave hills in
 * the elevation data: a stretch of water that is mostly level with the sea is
 * all sea, wherever it seems to rise. And below cliffs, which are smeared out
 * over it, it seems to rise everywhere: but then it's too steep for a lake.
 */
function seaWithin(mapped, grid, n, spacing) {
  const sea = new Uint8Array(n * n); // 1: sea, 2: seen, but not that
  const stack = new Int32Array(n * n);
  const patch = new Int32Array(n * n);
  let top = 0;
  const visit = (k) => { if (mapped[k] && !sea[k]) { sea[k] = 2; stack[top++] = k; } };
  for (let start = 0; start < sea.length; start++) {
    if (!mapped[start] || sea[start]) continue;
    let size = 0;
    let low = 0;
    let high = 0;
    let rise = 0;
    stack[top++] = start;
    sea[start] = 2;
    while (top) {
      const k = stack[--top];
      patch[size++] = k;
      if (atSea(grid[k])) low++;
      high = Math.max(high, grid[k]);
      const i = k % n;
      rise += Math.abs(grid[k] - grid[i > 0 ? k - 1 : k + 1]) + Math.abs(grid[k] - grid[k >= n ? k - n : k + n]);
      if (i > 0) visit(k - 1);
      if (i < n - 1) visit(k + 1);
      if (k >= n) visit(k - n);
      if (k < sea.length - n) visit(k + n);
    }
    const level = low > size * 0.35 || (low && high < 90 && rise > 0.15 * size * spacing);
    for (let i = 0; i < size; i++) sea[patch[i]] = level || atSea(grid[patch[i]]) ? 1 : 2;
  }
  for (let i = 0; i < sea.length; i++) sea[i] &= 1;
  return sea;
}

/**
 * Where the tide gets. A tile may hold but a small piece of a river, under a
 * bridge that's a hill in the elevation data, and take that for a bank of sand:
 * if there's low water close by, it's low as well. And so it is where it seems to
 * be steep, below cliffs: no lake is.
 */
function tides(water, level, n, spacing) {
  const tide = new Uint8Array(n * n);
  const steep = (k) => [k % n ? k - 1 : -1, (k + 1) % n ? k + 1 : -1, k - n, k + n].some((m) => water[m] && Math.abs(level[m] - level[k]) > 0.12 * spacing);
  let front = [];
  for (let k = 0; k < tide.length; k++) if (water[k] && atSea(level[k])) { tide[k] = 1; front.push(k); }
  let next = [];
  const reach = (k) => { if (water[k] && !tide[k] && (level[k] < 20 || steep(k))) { tide[k] = 1; next.push(k); } };
  for (let left = Math.round(400 / spacing); left > 0 && front.length; left--) {
    next = [];
    for (const k of front) {
      const i = k % n;
      if (i > 0) reach(k - 1);
      if (i < n - 1) reach(k + 1);
      if (k >= n) reach(k - n);
      if (k < tide.length - n) reach(k + n);
    }
    front = next;
  }
  return tide;
}

/**
 * What there is around: over one shallower tile and the rim of its neighbours.
 * Tiles know nothing of what's across their own edges; this keeps the depth of
 * the sea and the height of lakes from changing abruptly there.
 * away: metres to the nearest land; tide: where the sea's level is. How high the
 * map's water lies, and how much higher the data had it: level and smear, also a
 * little way ashore.
 */
const coasts = new Map();
const nearby = new Map();
const coast = ({ key, urls, spacing, water: map }) => remember(coasts, 32, key, () => (
  Promise.all([map && waterways(map.url).catch(() => null), ...urls.map((url) => url && remember(nearby, 24, url, () => loadHeights(url)))])
    .then(([tile, ...parts]) => {
      const sea = new Uint8Array(WIDE * WIDE).fill(1);
      const level = new Float32Array(WIDE * WIDE);
      parts.forEach((part, k) => {
        if (!part) return;
        const left = BORDER + ((k % 3) - 1) * DEM;
        const top = BORDER + (Math.floor(k / 3) - 1) * DEM;
        for (let j = Math.max(0, -top); j < Math.min(DEM, WIDE - top); j++) {
          for (let i = Math.max(0, -left); i < Math.min(DEM, WIDE - left); i++) {
            level[(top + j) * WIDE + left + i] = part[j * DEM + i];
            if (part[j * DEM + i] > 0.5) sea[(top + j) * WIDE + left + i] = 0;
          }
        }
      });
      const away = offshore(sea, WIDE, spacing);
      if (!tile) return { away };
      const water = waterMask(tile, wider({ ...map, u: 0, v: 0, size: 1 }, BORDER), WIDE).map((s) => (s > 40 ? 1 : 0));
      const smear = level.slice();
      settle(level, water, WIDE, spacing);
      const tide = tides(water, level, WIDE, spacing);
      for (let k = 0; k < level.length; k++) {
        smear[k] = water[k] ? smeared(smear[k] - level[k]) : 0;
        if (!water[k]) level[k] = Infinity;
      }
      const reach = (k, next) => {
        if (!water[next]) return;
        level[k] = Math.min(level[k], level[next]);
        smear[k] = Math.max(smear[k], smear[next]);
      };
      for (let k = 0; k < level.length; k++) {
        if (water[k]) continue;
        const i = k % WIDE;
        if (i > 0) reach(k, k - 1);
        if (i < WIDE - 1) reach(k, k + 1);
        if (k >= WIDE) reach(k, k - WIDE);
        if (k < level.length - WIDE) reach(k, k + WIDE);
      }
      return { away, tide, level, smear };
    })
));

/** By how much to lower a bank, in metres, if the data had the water beside it so much too high. A cliff stays */
const smeared = (h) => h * clamp(2 - h / 15);

/** How high water lies in the middle of a tile's cell, by what a shallower one says: 0 if the tide gets there. Or how smeared it was */
function surface({ level, smear, tide }, { u, v, size }, n) {
  return (i, j, what = level) => {
    const x = BORDER + (u + ((i + 0.5) / n) * size) * DEM - 0.5, y = BORDER + (v + ((j + 0.5) / n) * size) * DEM - 0.5;
    const west = Math.floor(x), north = Math.floor(y);
    let sum = 0, weight = 0;
    for (let c = 0; c < 4; c++) { // smooth, but only from where there's water
      const k = (north + (c >> 1)) * WIDE + west + (c & 1);
      if (tide[k]) return 0;
      const w = (c & 1 ? x - west : west + 1 - x) * (c >> 1 ? y - north : north + 1 - y);
      if (level[k] < Infinity) { sum += what[k] * w; weight += w; }
    }
    return weight > 0.001 ? sum / weight : what === level ? Infinity : 0;
  };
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
  let share = map;    // how much of each cell is water, says the map
  const wide = n + 2 * RIM;
  if (map && !patch) {
    share = new Uint8Array(n * n);
    for (let j = 0; j < n; j++) share.set(map.subarray((j + RIM) * wide + RIM, (j + RIM) * wide + RIM + n), j * n);
  }
  const mapped = share && new Uint8Array(n * n);
  if (mapped) for (let k = 0; k < mapped.length; k++) mapped[k] = share[k] > 127 ? 1 : 0;
  let field = null;
  let before = null;  // as the elevation data have it
  let tidal = null;
  if (map && !patch) {
    before = grid.slice();
    let inside = 0, outside = 0;
    for (let k = 0; k < mapped.length; k++) inside += mapped[k];
    for (let m = 0; m < map.length; m++) if (map[m] > 127) outside++;
    outside -= inside;
    // Not for every pond
    if (around && (inside > 0.005 * n * n || outside > RIM)) field = await coast(around).catch(() => null);
    const level = field?.level ? surface(field, around, n) : null;
    if (level) {
      tidal = new Uint8Array(n * n);
      for (let k = 0; k < grid.length; k++) {
        if (!mapped[k]) continue;
        grid[k] = Math.min(grid[k], level(k % n, Math.floor(k / n)));
        if (atSea(grid[k])) tidal[k] = 1;
      }
    } else {
      settle(grid, mapped, n, spacing);
      tidal = seaWithin(mapped, grid, n, spacing);
    }
    const lakes = new Float32Array(wide * wide).fill(Infinity), smear = new Float32Array(wide * wide);
    let some = false;
    for (let m = 0; m < lakes.length; m++) {
      if (map[m] <= 127) continue;
      const i = (m % wide) - RIM, j = Math.floor(m / wide) - RIM, k = j * n + i;
      const own = i >= 0 && j >= 0 && i < n && j < n;
      const h = own ? (tidal[k] ? 0 : grid[k]) : level ? level(i, j) : 0;
      if (own ? tidal[k] : atSea(h)) continue;
      some = true;
      lakes[m] = h;
      smear[m] = level ? level(i, j, field.smear) : own ? smeared(before[k] - h) : 0;
    }
    if (some) embank(grid, lakes, smear, n, spacing);
  }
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
  if (!patch) {
    const some = water.includes(1);
    if (!field && around && some) field = await coast(around).catch(() => null);
    const near = z >= 11 && some ? offshore(water, n, spacing) : null;
    const rim = Math.max(60, spacing * 3);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        const land = mapped ? dry(grid[k]) : Math.max(grid[k], 0.8);
        if (!water[k]) {
          // Part land, part sea: a shore that runs through a cell runs through its height
          const shore = share && share[k] && ((i > 0 && water[k - 1]) || (i < n - 1 && water[k + 1]) || (j > 0 && water[k - n]) || (j < n - 1 && water[k + n]));
          grid[k] = shore ? land - (land + 0.5) * (share[k] / 255) : land;
          continue;
        }
        // The sea has a floor that slopes away from the shore
        let away = near ? near[k] : 1e6;
        if (field) {
          const { u, v, size } = around;
          const far = sample(field.away, WIDE, (BORDER + (u + ((i + 0.5) / n) * size) * DEM) / WIDE, (BORDER + (v + ((j + 0.5) / n) * size) * DEM) / WIDE);
          const edge = Math.min(1, (Math.min(i, j, n - 1 - i, n - 1 - j) * spacing) / rim);
          away = far + (Math.min(away, far + 40) - far) * edge * edge * (3 - 2 * edge);
        }
        grid[k] = -Math.min(0.5 + away * 0.08, 18);
        if (share && share[k] < 255) grid[k] += (land - grid[k]) * (1 - share[k] / 255);
      }
    }
  }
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

/** Metres from each bit of water to the nearest land */
function offshore(water, n, spacing) {
  const wide = n + 2; // with a rim, which is far from everything
  const d = new Float32Array(wide * wide).fill(1e6);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (!water[j * n + i]) d[(j + 1) * wide + i + 1] = 0;
  // Once from one corner, once from the other: `back` is where we come from
  const sweep = (from, to, back) => {
    for (let k = from; k !== to; k -= back) {
      if (!(d[k] > 0)) continue;
      const near = Math.min(d[k + back], d[k + back * wide]) + 1;
      const across = Math.min(d[k + back * wide - 1], d[k + back * wide + 1]) + 1.414;
      const v = Math.min(near, across);
      if (v < d[k]) d[k] = v;
    }
  };
  for (let j = 1; j <= n; j++) sweep(j * wide + 1, j * wide + n + 1, -1);
  for (let j = n; j >= 1; j--) sweep(j * wide + n, j * wide, 1);
  const out = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) out[j * n + i] = d[(j + 1) * wide + i + 1] * spacing;
  return out;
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
