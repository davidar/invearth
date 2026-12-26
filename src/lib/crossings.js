import { loadVectors, readLayer } from './mvt.js';
import { DEM, loadHeights } from './heights.js';
import { vectorUrl, heightUrl } from './mapbox.js';
import { Builder } from './builder.js';
import { FAMOUS } from './famous.js';
import { walk, inside, joined, kindOf, bridgesOver, span } from './spans.js';

/** The bridges on one tile of the map: reads what it says there, and next door if one goes on */
export const CROSSED = 14;    // zoom of the tiles they come by. The ground there and closer by has none painted on it
const COUNT = 2 ** CROSSED;
const FINE = 1024;            // samples across, for asking where there's water
const KEEP = 48;
const DEG = Math.PI / 180;
const latOf = (v) => Math.atan(Math.sinh(Math.PI * (1 - (2 * v) / COUNT))) / DEG;
// They drive on the left there: [south, north, west, east]
const LEFT = [[49.8, 61, -11, 1.8], [-48, -10, 112, 180], [30, 46, 128.5, 146], [5, 35, 61, 97], [-11, 21, 97.3, 105.6], [-11, 8, 105.6, 141], [-35, 5, 10, 41], [22.1, 22.6, 113.5, 114.4], [34.5, 35.8, 32, 34.7], [10, 27, -80, -59]];

const canvas = new OffscreenCanvas(FINE, FINE).getContext('2d', { willReadFrequently: true });
const sheets = new Map();

/** What a tile of the map says: lines of bridges, on it and not beyond, 0 to 1 across it, and where there's water */
function sheet(x, y) {
  const key = `${x}/${y}`;
  let found = sheets.get(key);
  if (found) sheets.delete(key); // to the end of the queue
  else {
    found = read(x, y);
    found.catch(() => sheets.delete(key));
  }
  sheets.set(key, found);
  if (sheets.size > KEEP) sheets.delete(sheets.keys().next().value);
  return found;
}
async function read(x, y) {
  const tile = await loadVectors(vectorUrl(CROSSED, x, y));
  const lines = [];
  const { extent, features } = readLayer(tile, 'road');
  for (const { kind, tags, paths } of features) {
    const way = kind === 2 && tags.structure === 'bridge' && kindOf(tags);
    if (!way) continue;
    for (const flat of paths) {
      const path = [];
      for (let i = 0; i < flat.length; i += 2) path.push([flat[i] / extent, flat[i + 1] / extent]);
      const line = walk(path);
      for (const [a, b] of inside(line, [0.5, 0.5], 0.5)) lines.push({ ...way, path: [line.at(a), ...path.filter((_, i) => line.far[i] > a + 1e-4 && line.far[i] < b - 1e-4), line.at(b)] });
    }
  }
  const water = readLayer(tile, 'water');
  if (!lines.length || !water.features.length) return { lines: [] };
  const scale = FINE / water.extent;
  canvas.setTransform(1, 0, 0, 1, 0, 0);
  canvas.clearRect(0, 0, FINE, FINE);
  canvas.setTransform(scale, 0, 0, scale, 0, 0);
  canvas.beginPath();
  for (const { kind, paths } of water.features) {
    if (kind !== 3) continue;
    for (const path of paths) {
      canvas.moveTo(path[0], path[1]);
      for (let i = 2; i < path.length; i += 2) canvas.lineTo(path[i], path[i + 1]);
      canvas.closePath();
    }
  }
  canvas.fill();
  const { data } = canvas.getImageData(0, 0, FINE, FINE);
  const wet = new Uint8Array(FINE * FINE);
  for (let i = 0; i < wet.length; i++) wet[i] = data[i * 4 + 3] > 127 ? 1 : 0;
  return { lines, wet, heights: await loadHeights(heightUrl(CROSSED, x, y)) };
}

/** Builds all bridges that belong to a tile, or gives null if there are none. Heights are metres above `ground`, its lowest water */
export async function cross(x, y) {
  const lat = latOf(y + 0.5);
  const lon = ((x + 0.5) / COUNT) * 360 - 180;
  const size = (40030000 * Math.cos(lat * DEG)) / COUNT;
  const near = new Map();
  const ask = async (i, j) => near.set(`${i},${j}`, { i, j, ...(await sheet((x + i + COUNT) % COUNT, y + j)) });
  await ask(0, 0);
  if (!near.get('0,0').lines.length) return null;
  const at = (v) => Math.floor(v / size + 0.5); // on which tile
  const placed = ({ i, j, lines }) => lines.map((line) => ({ ...line, path: line.path.map(([u, v]) => [(u + i - 0.5) * size, (v + j - 0.5) * size]) }));
  let lines;
  for (;;) {
    lines = joined([...near.values()].flatMap(placed));
    const wanted = new Set();
    for (const { path } of lines) {
      if (!path.some(([px, pz]) => Math.max(Math.abs(px), Math.abs(pz)) <= size / 2 + 1)) continue;
      for (const [px, pz] of [path[0], path.at(-1)]) {
        for (const [dx, dz] of [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]]) {
          const [i, j] = [at(px + dx), at(pz + dz)];
          if (Math.abs(i) < 2 && Math.abs(j) < 2 && !near.has(`${i},${j}`)) wanted.add([i, j].join());
        }
      }
    }
    if (!wanted.size) break;
    await Promise.all([...wanted].map((key) => ask(...key.split(',').map(Number))));
  }

  const on = (px, pz) => near.get(`${at(px)},${at(pz)}`);
  const wet = (px, pz) => {
    const map = on(px, pz);
    if (!map?.wet) return false;
    const [u, v] = [px / size + 0.5 - map.i, pz / size + 0.5 - map.j];
    return map.wet[Math.min(FINE - 1, Math.floor(v * FINE)) * FINE + Math.min(FINE - 1, Math.floor(u * FINE))] === 1;
  };
  const height = (px, pz) => {
    const map = on(px, pz);
    if (!map?.heights) return 0;
    const [u, v] = [(px / size + 0.5 - map.i) * DEM - 0.5, (pz / size + 0.5 - map.j) * DEM - 0.5].map((t) => Math.min(DEM - 1.001, Math.max(0, t)));
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [s, t] = [u - i, v - j];
    const h = (a, b) => map.heights[b * DEM + a];
    return (h(i, j) * (1 - s) + h(i + 1, j) * s) * (1 - t) + (h(i, j + 1) * (1 - s) + h(i + 1, j + 1) * s) * t;
  };
  const known = FAMOUS.filter((f) => f.deck && Math.hypot(f.lat - lat, (f.lon - lon) * Math.cos(lat * DEG)) < 0.12).map((f) => ({
    wide: f.wide, line: (f.along ?? f.deck).map(([east, north]) => [(f.lon - lon) * DEG * 6371000 * Math.cos(lat * DEG) + east, (lat - f.lat) * DEG * 6371000 - north]),
  }));
  const bridges = bridgesOver(lines, { half: size / 2, wet, known });
  if (!bridges.length) return null;

  // The lowest of the water under each. What's hardly higher than the sea is level with it
  const waters = bridges.map(({ way }) => {
    let low = Infinity;
    for (let s = 0; s <= way.length; s += 4) { const p = way.at(s); if (wet(...p)) low = Math.min(low, height(...p)); }
    return low > 3 && low < Infinity ? low : 0;
  });
  const ground = Math.min(...waters);
  const b = new Builder();
  const left = LEFT.some(([s, n, w, e]) => lat > s && lat < n && lon > w && lon < e);
  bridges.forEach((bridge, i) => b.at(0, waters[i] - ground, 0, 0, () => span(b, bridge, { lat, lon, wet, left, ground: (px, pz) => height(px, pz) - waters[i] })));
  return { ground, ...b.arrays() };
}
