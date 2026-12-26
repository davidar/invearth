import * as THREE from 'three';
import { EARTH_RADIUS as R, DEG, latLonToDirection, directionToLatLon, bend } from './geo.js';
import { bendChunk, liftChunk } from '../shaders/world.js';
import { terrainVertex, terrainFragment, meltChunk, ROCKY } from '../shaders/terrain.js';
import { MAPBOX_TOKEN, satelliteUrl, heightUrl, vectorUrl } from './mapbox.js';
import { SITES, toSite } from './sites.js';
import { photoTexture, release, sentOff } from './gpu.js';
import { cell, sample } from './grid.js';
import { circles } from './famous.js';

const MIN_ZOOM = 3;
const IMAGE_ZOOM = 18;       // the sharpest photographs there are
const MAX_ZOOM = 20;         // finer ground beside the two lighthouses
const ELEVATION_ZOOM = 15;   // deeper tiles reuse the heights of this one
const COAST_ZOOM = [11, 12]; // where the sea's depth is worked out
const STREET_ZOOM = [8, 16]; // where street lights are drawn one by one
const LAMP_ZOOM = 13;        // from here on every lamp is drawn by itself
const DUSK = 0.05;           // they're lit once the sun is this low
const WATER_ZOOM = [8, 16];  // where rivers and lakes are taken from the map
// Greenland and Antarctica have their heights only from zoom 6 on, and are flat in the tiles above.
// One tile is missing even there. We put these together from the four below, up to zoom 4: from
// further off nobody can tell
const isHoled = ({ z, x, y }) => {
  const [u, v] = [x / 2 ** z, y / 2 ** z];
  return z === 6 ? x === 25 && y === 15 : (z === 4 || z === 5) && (v > 0.68 || (v < 0.3 && u > 0.24 && u < 0.48));
};
const coverOf = ({ z, x, y }) => [0, 1, 2, 3].map((i) => {
  const t = { z: z + 1, x: x * 2 + (i & 1), y: y * 2 + (i >> 1) };
  return isHoled(t) ? coverOf(t) : new URL(heightUrl(t.z, t.x, t.y), location.href).href;
});
const SPLIT = 1.25;          // split a tile when nearer than this many of its widths
const SITE_SPLIT = 2.4;      // the same where the ground is sculpted: cliffs need a finer mesh
const HOME = 560;            // m from a lighthouse that photographs are never let go of
const MAX_REQUESTS = 16;
const UPLOADS = 2;           // tiles to take in per frame
const PACE = 3;              // frames from one choice of tiles to the next
const PATIENCE = 5;          // a tile that fails so often isn't waited for
const SURVEYED = 6;          // km around us that plants are mapped in, in view or not
const NEVER = 1e9;           // km: a tile that near its parent's turn is all its own
const SEGMENTS = 64;
const ROW = SEGMENTS + 1;
const NOISE_PERIOD = 8; // km; matches the shaders

/** How much taller than life the land is drawn. True to life near the ground. */
export function exaggeration(altitude) {
  const t = THREE.MathUtils.clamp(Math.log(Math.max(altitude, 1e-3) / 0.5) / Math.log(9 / 0.5), 0, 1);
  return 1 + 2 * t * t * (3 - 2 * t);
}
const LIFT_FADE = 1.4;
/** A height as drawn. Mountains are stretched less than hills. The same as in shaders/world.js. */
export function lift(height, exaggerated) {
  return height + (exaggerated - 1) * (height > 0 ? LIFT_FADE * (1 - Math.exp(-height / LIFT_FADE)) : height);
}

/**
 * Quadtree terrain for the whole planet, streamed around the camera.
 *
 * A tile is only replaced by its children once all four are ready, and
 * children melt out of their parent with distance, so detail sharpens in place
 * and there are never holes, overlaps or pops.
 */
export function createTerrain({ renderer, anisotropy = 8, detail = 1, slack = 0, cache = 600, sharp = true, ground }) {
  const group = new THREE.Group();
  group.name = 'terrain';
  group.matrixAutoUpdate = false;
  group.matrixWorldAutoUpdate = false;
  const shared = { uK: { value: 0 }, uExag: { value: 3 }, uNoise: ground.uNoise };
  const shadowMaterial = createShadowMaterial(shared);
  let drawn = [];
  let home = null; // the scene we belong to
  let place = null; // puts a tile where it belongs in this frame
  const casters = new Set();

  const workers = MAPBOX_TOKEN ? Array.from(
    { length: Math.min(4, Math.max(1, Math.floor((navigator.hardwareConcurrency || 4) / 3))) },
    () => new Worker(new URL('./tile-worker.js', import.meta.url), { type: 'module' })) : [];
  const jobs = new Map();
  let nextJob = 0;
  for (const worker of workers) worker.onmessage = ({ data }) => receive(data);

  const tiles = new Map();
  let queue = [];
  let waiting = false;  // to ask again for something that failed
  let dark = [];    // tiles waiting for their street lights
  let arrived = [];
  let frame = 0;
  let clock = 0;
  let lastEyes = [];
  let dirty = true;
  let elsewhere = false; // we've moved since we last looked around
  let split = SPLIT * detail;
  let goal = split;    // where it's heading
  let version = 0;
  let rivers = () => false;
  let lampsCame = -1;
  let hurry = false;   // it's dark, and somebody waits for the land to be there
  let coming = null;   // in a hurry: the tiles there will be once all have come
  let firstLit = [];   // and those whose street lights are worth waiting for
  const chart = new THREE.Scene();  // for drawing tiles as a map
  chart.matrixWorldAutoUpdate = false;

  const roots = [];
  if (MAPBOX_TOKEN) {
    for (let y = 0; y < 2 ** MIN_ZOOM; y++) {
      for (let x = 0; x < 2 ** MIN_ZOOM; x++) roots.push(getTile(MIN_ZOOM, x, y, null));
    }
  }

  function getTile(z, x, y, parent) {
    const key = `${z}/${x}/${y}`;
    let tile = tiles.get(key);
    if (!tile) {
      const count = 2 ** z;
      const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / count))) / DEG;
      const dir = latLonToDirection(lat, ((x + 0.5) / count) * 360 - 180);
      const away = (site) => Math.hypot(...toSite(site, lat, ((x + 0.5) / count) * 360 - 180));
      tile = {
        key, z, x, y, parent, dir,
        center: dir.clone().multiplyScalar(R),
        size: (40030 / count) * Math.cos(lat * DEG),
        site: z >= 13 ? SITES.find((s) => away(s) < s.radius[1] + (40030 / count) * 700) : null,
        home: z === IMAGE_ZOOM && SITES.some((s) => away(s) < HOME),
        state: 'new', mesh: null, photo: null, grid: null, peak: 0, lastUsed: 0, distance: 0, retryAt: 0, failures: 0, shownAt: 0,
      };
      tiles.set(key, tile);
    }
    tile.parent = parent; // the one it knew may have been dropped, and loaded anew
    return tile;
  }

  /** From where to where a tile's land reaches, km. Until it has come, as far as a shallower one knows */
  function spanOf(tile) {
    if (tile.state === 'ready') return tile.span;
    let from = tile.parent;
    while (from && from.state !== 'ready') from = from.parent;
    if (!tile.guess || tile.guess.from !== from) tile.guess = { from, ...(from ? spanWithin(from, tile) : LEVEL) };
    return tile.guess;
  }
  /** From an eye to the nearest part of a tile, in the bent world. Not to the sea far below it: most land is high up */
  function reach(tile, eye) {
    const tall = (eye.tall ??= exaggeration(eye.altitude));
    const span = spanOf(tile), low = lift(span.low, tall), high = lift(span.high, tall);
    const s = R * Math.acos(THREE.MathUtils.clamp(tile.dir.dot(eye.dir), -1, 1));
    const th = Math.max(0, s - tile.size * 0.6) * eye.k, c = Math.cos(th), sn = Math.sin(th);
    // To where it begins, at the level of the sea, and up from there as far as it goes
    const across = sn / eye.k, down = eye.altitude - (1 - c) / eye.k;
    const h = THREE.MathUtils.clamp(down * c + across * sn, 0, high);
    const d = Math.hypot(across - h * sn, down - h * c);
    if (!eye.frustum || tile.size > 2000) { tile.seen = true; return d; }
    // Out of sight, half the detail will do
    bend(local.copy(tile.center).setLength(R + (low + high) / 2).applyMatrix4(eye.matrix), eye.k, sphere.center);
    sphere.radius = tile.size * 0.8 + (high - low) / 2 + 1;
    if (!eye.frustum.intersectsSphere(sphere)) return d * 2;
    tile.seen = true;
    return d;
  }
  /** The coarsest mesh of a tile that's less than so many km off: 0 to 3 */
  function weaveFor(tile, off) {
    let k = 0;
    while (k < 3 && tile.rough[k] * shared.uExag.value < off) k++;
    return k;
  }
  /** Is some of a tile on a map? One on the far side of the world is just as far east and south of us as one here */
  function isOn(tile, covers) {
    const { x, y, z } = local.setFromMatrixPosition(tile.mesh.matrixWorld);
    return y > -R && covers(x, z, tile.size / 2);
  }
  const coarsen = (tile, k) => tile.mesh.geometry.setDrawRange(weaves[k].start, weaves[k].count);

  const splitsAt = (tile) => tile.size * split * (tile.site ? SITE_SPLIT / SPLIT : 1);
  /** How near is it to those we draw for, and to anybody who wants it to be there? */
  function measure(tile, eyes) {
    tile.distance = tile.nearest = Infinity;
    tile.seen = false;
    for (const eye of eyes) {
      const d = reach(tile, eye);
      tile.nearest = Math.min(tile.nearest, d);
      if (!eye.later) tile.distance = Math.min(tile.distance, d);
    }
  }

  function request(tile) {
    tile.lastUsed = frame;
    if (tile.state !== 'new') return;
    if (performance.now() >= tile.retryAt) queue.push(tile);
    else if (tile.failures < PATIENCE) waiting = true;
  }

  /** A tile that has come before the one it's part of waits for that, unless it's not going to come any more */
  function isAwaited({ tile, result }) {
    if (result.streets) return true;
    const { parent } = tile;
    if (!parent || parent.state === 'ready' || parent.state === 'loading' || (parent.state === 'new' && parent.lastUsed > frame - 60)) return true;
    tile.state = 'new';
    return false;
  }

  /** It didn't come. When to ask again? Soon at first, then ever later */
  function again(tile) {
    waiting = true;
    return performance.now() + 2500 * 2 ** Math.min(tile.failures++, 5);
  }

  const isFinest = (tile) => tile.z >= (tile.site ? MAX_ZOOM : IMAGE_ZOOM);
  const splits = (tile) => !isFinest(tile) && tile.nearest < splitsAt(tile);
  function askBelow(tile, eyes) {
    const children = [0, 1, 2, 3].map((i) => getTile(tile.z + 1, tile.x * 2 + (i & 1), tile.y * 2 + (i >> 1), tile));
    for (const child of children) {
      measure(child, eyes);
      request(child);
    }
    return children;
  }
  /** The tile whose heights serve this one: itself, or a shallower one */
  function heightTile(tile) {
    let from = tile;
    while (from.z > ELEVATION_ZOOM) from = from.parent;
    return from;
  }
  /** Which tiles there will be below one that hasn't come yet is known: in a hurry they're asked for all at once */
  function foresee(tile, eyes) {
    const isLast = tile.state === 'absent' || !splits(tile)
      || (tile.z >= ELEVATION_ZOOM && heightTile(tile).state !== 'ready'); // for now: they're cut from that
    if (isLast) coming.add(tile);
    else for (const child of askBelow(tile, eyes)) foresee(child, eyes);
  }

  /** Find the tiles to draw, `visible`, and those all the eyes together would have, `wanted` */
  function select(tile, eyes, wanted, visible) {
    request(tile);
    if (tile.state !== 'ready') {
      if (hurry) foresee(tile, eyes);
      return;
    }
    if (splits(tile)) {
      const children = askBelow(tile, eyes);
      if (children.every((child) => child.state === 'ready')) {
        // From this far off they'd look just like their parent, and be four times the work
        const early = tile.distance >= splitsAt(tile);
        if (early) visible?.add(tile);
        for (const child of children) select(child, eyes, wanted, early ? null : visible);
        return;
      }
      if (hurry) for (const child of children) foresee(child, eyes);
    } else coming?.add(tile);
    wanted.add(tile);
    visible?.add(tile);
  }

  /** The tile whose street lights serve this one: itself, or a shallower one */
  function lampTile(tile) {
    let from = tile;
    while (from.z > STREET_ZOOM[1]) from = from.parent;
    return from;
  }
  /** The nearest thing to it that has arrived */
  function litTile(tile) {
    let from = lampTile(tile);
    while (from && !from.lamps) from = from.z > STREET_ZOOM[0] ? from.parent : null;
    return from ?? null;
  }
  function wantLamps(leaves, sun) {
    dark = [];
    firstLit = [];
    if (!sun) return;
    const wanted = new Set();
    const want = (from, order, first, urgent = first) => {
      if (from.z < STREET_ZOOM[0] || wanted.has(from) || !hasLand(from)) return;
      wanted.add(from);
      if (first) firstLit.push(from);
      if (from.lampState) return;
      if (performance.now() < (from.lampsAfter ?? 0)) { waiting ||= from.failures < PATIENCE; return; }
      dark.push({ tile: from, order, urgent });
    };
    const lit = [...leaves].filter((tile) => tile.z >= STREET_ZOOM[0] && tile.dir.dot(sun) <= DUSK);
    // Those of a tile two steps up serve sixteen at once, and look nearly as good. In a hurry they're the first to come
    if (hurry) {
      for (const tile of lit) {
        const own = lampTile(tile);
        if (tile.seen) want(own.z - 2 >= STREET_ZOOM[0] ? own.parent.parent : own, tile.nearest - 1e5, true);
      }
    }
    // Where there are none yet, or only some far too coarse, they don't wait for the ground either: half a town would be dark,
    // with straight edges
    for (const tile of lit) {
      const own = lampTile(tile);
      if (litTile(tile)?.z >= own.z - 2) continue;
      want(own.z - 2 >= STREET_ZOOM[0] ? own.parent.parent : own, tile.nearest - (tile.inView ? 9e4 : 8e4), false, true);
    }
    // Its own, and then those it melts into its parent with
    for (const tile of lit) {
      const own = lampTile(tile);
      want(own, tile.nearest);
      want(own.parent, tile.nearest + 1e4);
    }
    dark.sort((a, b) => a.order - b.order);
  }
  /** Is there any, as far as we know? */
  function hasLand(tile) {
    let from = tile;
    while (from && from.state !== 'ready') from = from.parent;
    return !from || from.peak > 0;
  }

  function pump() {
    while (jobs.size < MAX_REQUESTS && dark.length && (!queue.length || dark[0].urgent)) {
      const { tile } = dark.shift();
      const id = nextJob++;
      tile.lampState = 'loading';
      jobs.set(id, { tile, lamps: true });
      const lat = Math.asin(tile.dir.y);
      workers[id % workers.length].postMessage({
        id, streets: { url: new URL(vectorUrl(tile.z, tile.x, tile.y), location.href).href, z: tile.z, lat },
      });
    }
    while (jobs.size < MAX_REQUESTS && queue.length) {
      const tile = queue.shift();
      const id = nextJob++;
      tile.state = 'loading';
      jobs.set(id, { tile });
      const deep = tile.z > ELEVATION_ZOOM;
      workers[id % workers.length].postMessage({
        id, z: tile.z, x: tile.x, y: tile.y,
        satellite: tile.z > IMAGE_ZOOM ? null : new URL(satelliteUrl(tile.z, tile.x, tile.y, sharp), location.href).href,
        elevation: deep ? null : new URL(heightUrl(tile.z, tile.x, tile.y), location.href).href,
        finer: isHoled(tile) ? coverOf(tile) : null,
        patch: deep ? cutPatch(tile) : null,
        coast: !deep && tile.z >= COAST_ZOOM[0] ? coastOf(tile) : null,
        water: tile.z >= WATER_ZOOM[0] && rivers(tile.dir) ? waterOf(tile) : null,
        flat: circles('level', tile.dir, tile.size),
      });
    }
  }

  function receive(result) {
    const { tile, lamps } = jobs.get(result.id);
    jobs.delete(result.id);
    if (lamps) {
      // Street lights are a nicety: if they don't come, do without for a while
      tile.lampState = result.error ? null : 'done';
      if (result.error) tile.lampsAfter = again(tile);
      else arrived.push({ tile, result });
    } else if (result.error) {
      // No finer imagery here: stay with what we have
      if (result.status === 404 || result.status === 422) tile.state = 'absent';
      else {
        console.warn(`Tile ${tile.key} failed:`, result.error);
        tile.state = 'new';
        tile.retryAt = again(tile);
      }
    } else {
      arrived.push({ tile, result });
    }
    pump();
  }

  /** The map tile that knows this one's water, and our place in it */
  function waterOf({ z, x, y, dir }) {
    const n = 2 ** Math.max(0, z - WATER_ZOOM[1]);
    const [wx, wy] = [Math.floor(x / n), Math.floor(y / n)];
    return { url: new URL(vectorUrl(Math.min(z, WATER_ZOOM[1]), wx, wy), location.href).href, u: x / n - wx, v: y / n - wy, size: 1 / n, z: Math.min(z, WATER_ZOOM[1]), lat: Math.asin(dir.y) };
  }

  /** The shallower tile a coast is measured on, its neighbours, and our place in it */
  function coastOf({ z, x, y, dir }) {
    const cz = Math.min(z, COAST_ZOOM[1]);
    const count = 2 ** cz;
    const size = 1 / 2 ** (z - cz);
    const cx = Math.floor(x * size);
    const cy = Math.floor(y * size);
    const urls = [];
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const ny = cy + j;
        urls.push(ny < 0 || ny >= count ? null
          : new URL(heightUrl(cz, (cx + i + count) % count, ny), location.href).href);
      }
    }
    const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (cy + 0.5)) / count)));
    const water = rivers(dir) ? { url: new URL(vectorUrl(cz, cx, cy), location.href).href, z: cz, lat } : null;
    return {
      key: `${cz}/${cx}/${cy}${water ? ' and rivers' : ''}`, urls, water, spacing: (40030000 / count / 256) * Math.cos(lat),
      u: x * size - cx, v: y * size - cy, size,
    };
  }

  /** The piece of a shallower tile's heights that lies under this one */
  function cutPatch(tile) {
    const from = heightTile(tile);
    const scale = from.n / 2 ** (tile.z - from.z);
    const px = (tile.x / 2 ** (tile.z - from.z) - from.x) * from.n - 0.5;
    const py = (tile.y / 2 ** (tile.z - from.z) - from.y) * from.n - 0.5;
    const x0 = Math.floor(px) - 2;
    const y0 = Math.floor(py) - 2;
    const n = Math.ceil(scale) + 6;
    const data = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) data[j * n + i] = cell(from.base, from.n, x0 + i, y0 + j);
    return { data, n, x0: px - x0, y0: py - y0, scale };
  }

  /** Give a tile its street lights: its own, coming up out of its parent's, or of coarser ones still */
  function lampsOf(tile, u, still) {
    const own = tile.z < STREET_ZOOM[0] ? null : litTile(tile);
    const wants = Math.min(tile.z, STREET_ZOOM[1]);
    const before = own?.z === wants ? litTile(own.parent) : null;
    // 1: every lamp apart, 0: whole roads, below: only a blur until better comes, and how bright. Not dark at once, or
    // a block of town goes out when its ground gets sharper
    const kind = (from) => (!from ? 0 : from.z < wants - 2 ? -Math.max(0.2, 0.68 ** (wants - 2 - from.z)) : from.z >= LAMP_ZOOM ? 1 : 0);
    u.uLit.value.set(!own ? 0 : still ? 1 : THREE.MathUtils.clamp((clock - own.lampsAt) / 0.8, 0, 1), before ? 1 : 0, kind(own), kind(before));
    // The capes are kept for good, but whose lights they had may have been dropped: three would send those off again, and they're empty
    u.uStreets.value = own?.lamps ?? lightless;
    u.uParentStreets.value = before?.lamps ?? lightless;
    if (own) windowOf(tile, own, u.uStreetWindow.value);
    if (before) windowOf(tile, before, u.uParentStreetWindow.value);
  }

  function evict(visible) {
    if (tiles.size - roots.length <= cache) return;
    // A view can need more than that. What was wanted a moment ago will be again
    const since = tiles.size - roots.length > cache * 1.5 ? frame : frame - 120;
    const idle = [...tiles.values()]
      .filter((t) => t.z > MIN_ZOOM && !t.home && t.state !== 'loading' && t.lastUsed < since && !visible.has(t))
      .sort((a, b) => a.lastUsed - b.lastUsed || b.z - a.z);
    for (const tile of idle.slice(0, tiles.size - roots.length - cache)) {
      if (tile.mesh) {
        group.remove(tile.mesh);
        disposeMesh(tile.mesh);
        tile.photo?.dispose();
      }
      if (tile.lamps !== lightless) tile.lamps?.dispose();
      tile.lamps = null; // some below it may be kept, and look here
      tiles.delete(tile.key);
    }
  }

  return {
    group,
    set home(scene) { home = scene; scene.add(group); },
    shared,
    shadowMaterial,
    blank: blankTile(shadowMaterial),
    get drawn() { return drawn; },
    get isSettled() { return !waiting && !queue.length && !dark.length && !jobs.size && !arrived.length && !dirty && !elsewhere && clock > lampsCame + 0.8; },
    /** Is all the land in view as fine as it gets, or further off than so many times its tiles' size? */
    isSharp(times) {
      const stays = ({ z, x, y }) => [0, 1, 2, 3].some((i) => tiles.get(`${z + 1}/${x * 2 + (i & 1)}/${y * 2 + (i >> 1)}`)?.state === 'absent');
      return drawn.every((tile) => tile.inView === false || tile.peak <= 0 || tile.distance > tile.size * times || isFinest(tile) || stays(tile));
    },
    /** By night, in a hurry: are there street lights wherever we look, if only roughly? */
    get isLit() { return firstLit.every((tile) => tile.lampState === 'done' || tile.failures); },
    get stats() { return { tiles: tiles.size, drawn: drawn.length, loading: jobs.size, queued: queue.length }; },
    set slack(value) { slack = value; },
    set detail(value) { goal = SPLIT * value; if (!drawn.length) split = goal; },
    set cache(value) { cache = value; },
    /** Where to ask the map for rivers and lakes: everywhere to wander, hardly anywhere for the film */
    set rivers(value) { rivers = value; },

    /**
     * Stream around some eyes: { dir, altitude, k, matrix, frustum, later }. The
     * first is the camera; the rest are where it's going. For those that come
     * `later` the ground is only loaded, not drawn. How many tiles to take in at
     * once? All of them if nobody watches them come.
     */
    update(eyes, dt, uploads = UPLOADS, sun = null) {
      const patient = uploads === Infinity;
      hurry = !patient && uploads > UPLOADS;
      clock += dt;
      arrived = arrived.filter(isAwaited);
      for (let i = 0; i < uploads; i++) {
        const next = arrived.findIndex(({ tile, result }) => result.streets || !tile.parent || tile.parent.state === 'ready');
        if (next < 0) break;
        const [{ tile, result }] = arrived.splice(next, 1);
        if (result.streets) {
          tile.lamps = result.lights ? lampTexture(result) : lightless;
          tile.lampsAt = patient ? -1 : lampsCame = clock;
          continue;
        }
        Object.assign(tile, {
          wet: result.wet, mapped: result.mapped, grid: result.grid, base: result.base, n: result.n, peak: result.peak, rough: result.rough, plots: result.plots, state: 'ready',
        });
        tile.photo = result.photo ? photoTexture(result.photo, anisotropy) : null;
        if (tile.parent && tile.parent.z <= ELEVATION_ZOOM) inherit(result.heights, tile);
        tile.span = spanAmong(result.heights);
        tile.guess = null;
        tile.mesh = buildMesh(tile, result, shared);
        // Left to three, all four of a family would go up in the frame that first shows them
        for (const texture of [tile.photo, tile.mesh.material.uniforms.uSlope.value]) if (texture) renderer.initTexture(texture);
        group.add(tile.mesh);
        dirty = true;
      }

      // Reselect when something arrived, when we've moved, or now and then
      frame++;
      if (split !== goal) {
        split = patient ? goal : split + THREE.MathUtils.clamp(goal - split, -dt * 0.15, dt * 0.15);
        dirty = true;
      }
      const moved = eyes.length !== lastEyes.length || eyes.some((eye, i) =>
        eye.dir.distanceTo(lastEyes[i].dir) * R + Math.abs(eye.altitude - lastEyes[i].altitude)
          > Math.max(0.003, eye.altitude * 0.02));
      if (uploads === UPLOADS && frame % PACE) { elsewhere = moved; return; }
      if (!dirty && !moved && frame % 30) return;
      dirty = elsewhere = false;
      lastEyes = eyes.map(({ dir, altitude }) => ({ dir: dir.clone(), altitude }));

      queue = [];
      coming = hurry ? new Set() : null;
      waiting = false;
      const wanted = new Set();
      const visible = new Set();
      for (const root of roots) {
        measure(root, eyes);
        select(root, eyes, wanted, visible);
      }
      const before = new Set(drawn);
      drawn = [...visible];
      for (const tile of drawn) {
        if (before.has(tile)) continue;
        // It melts out of the one it was part of. If it takes over from its children, they have come to look like it already
        let from = tile.parent;
        while (from && !before.has(from)) from = from.parent;
        tile.shownAt = from ? clock : -1;
        version++;
      }
      for (const tile of tiles.values()) if (tile.mesh) tile.mesh.visible = false;
      // The coarse ones first. In a hurry, those without which the picture is most blurred
      const blur = ({ parent }) => (parent ? (splitsAt(parent) / parent.nearest) * (parent.seen || parent.inView ? 1 : 0.25) : Infinity);
      queue.sort(hurry ? (a, b) => blur(b) - blur(a) || a.nearest - b.nearest : (a, b) => a.z - b.z || a.nearest - b.nearest);
      // What's drawn until finer ground is there needs lights as well, or there's a dark square in the town
      wantLamps(coming ?? new Set([...visible, ...wanted]), sun);
      pump();
      evict(visible);
    },

    /** Place the tiles for a view */
    prepare({ frustum, k, altitude, matrix, still }) {
      shared.uK.value = k;
      shared.uExag.value = exaggeration(altitude);
      // While the world is open, the far side is a torn edge: leave it to the
      // globe drawn behind
      const whole = Math.abs(Math.abs(k * R) - 1) < 1e-6;
      const limit = whole ? Infinity : R * 2.3;
      eye.set(0, altitude, 0);
      place = (tile) => {
        const { mesh } = tile;
        const c = local.copy(tile.center).applyMatrix4(matrix);
        mesh.matrixWorld.copy(matrix).setPosition(c);
        const arc = R * Math.atan2(Math.hypot(c.x, c.z), R + c.y);
        const low = lift(tile.span.low, shared.uExag.value), high = lift(tile.span.high, shared.uExag.value);
        c.y += R;
        c.setLength(R + (low + high) / 2);
        c.y -= R;
        bend(c, k, sphere.center);
        // Bent any other way than the Earth is, the ground gets wider with distance
        const end = Math.min(arc + tile.size * 0.7, R * 3);
        const wider = whole ? 1 : Math.min(2.4, Math.max(1, Math.sin(end * k) / k / (R * Math.sin(end / R))));
        sphere.radius = (tile.size * 0.8 + (high - low) / 2) * wider;
        (tile.bent ??= new THREE.Vector3()).copy(sphere.center);
        tile.radius = sphere.radius;
        return arc;
      };
      for (const tile of drawn) {
        const { mesh } = tile;
        const arc = place(tile);
        // Nearest first, so that hidden ground is never shaded
        tile.near = sphere.center.distanceTo(eye) - sphere.radius;
        mesh.renderOrder = tile.near;
        tile.inView = arc + tile.size * 0.5 < limit && frustum.intersectsSphere(sphere);
        mesh.visible = tile.inView;
        // Seen from here, how far off may it be? Never by much, or it would reach up to the clouds
        tile.weave = weaveFor(tile, Math.min(tile.distance * ground.uPixel.value * slack, 0.1));
        coarsen(tile, tile.weave);
        const u = mesh.material.uniforms;
        const { parent } = tile;
        u.uFade.value = still ? 1 : THREE.MathUtils.clamp((clock - tile.shownAt) / 0.5, 0, 1);
        u.uMorph.value = parent?.mesh && tile.near + 2 * sphere.radius > 0.7 * splitsAt(parent) ? splitsAt(parent) : NEVER;
        if (!tile.inView && tile.near > SURVEYED) continue; // it can only cast a shadow
        u.uHasParent.value = parent?.mesh ? 1 : 0;
        photoOf(tile, u.uSatellite, u.uWindow.value);
        tile.photoSet = true;
        if (parent?.mesh) {
          photoOf(parent, u.uParentSatellite, u.uParentWindow.value);
          u.uParentSlope.value = parent.mesh.material.uniforms.uSlope.value;
        }
        lampsOf(tile, u, still);
      }
    },

    /** Changes whenever the tiles on show do */
    get version() { return version; },

    /** Draw the tiles that a map `covers` (east, south, half) on it, with other shaders */
    survey(mapView, vertexShader, fragmentShader, covers, render) {
      const shown = [];
      for (const tile of drawn) {
        if (!tile.photoSet || !isOn(tile, covers)) continue;
        const { mesh } = tile;
        mesh.userData.chart ??= new THREE.ShaderMaterial({
          glslVersion: THREE.GLSL3, vertexShader, fragmentShader, depthTest: false, side: THREE.DoubleSide,
          uniforms: { ...mesh.material.uniforms, uGround: ground.uGround, uWaveShift: ground.uWaveShift, uMapView: mapView },
        });
        shown.push([mesh, mesh.visible, mesh.material]);
        coarsen(tile, 0); // plants stand on it, however near we come
        mesh.visible = true;
        mesh.material = mesh.userData.chart;
      }
      const others = drawn.filter((tile) => tile.mesh.visible && tile.mesh.material !== tile.mesh.userData.chart);
      for (const tile of others) tile.mesh.visible = false;
      chart.add(group);
      render(chart);
      for (const tile of others) tile.mesh.visible = true;
      for (const [mesh, visible, material] of shown) { mesh.visible = visible; mesh.material = material; }
      for (const tile of drawn) coarsen(tile, tile.weave);
      home.add(group);
    },

    /**
     * Go over the squares of ground on a map where plants could grow: 1 for
     * bushes, 2 for grass; how far east and south of the camera; half the size;
     * how low and how high it lies
     */
    eachPlot(covers, visit) {
      for (const tile of drawn) {
        if (!isOn(tile, covers)) continue;
        const { x, z } = local;
        let from = tile;
        while (!from.photo) from = from.parent;
        const { plots } = from;
        if (!plots) continue; // too coarse to tell
        const across = Math.sqrt(plots.length / 3);
        const n = across / 2 ** (tile.z - from.z); // of its squares, along our side
        const [i0, j0] = [(tile.x * n) % across, (tile.y * n) % across];
        const half = tile.size / n / 2;
        for (let j = 0; j < n; j++) {
          for (let i = 0; i < n; i++) {
            const plot = (Math.floor(j0 + j) * across + Math.floor(i0 + i)) * 3;
            if (!plots[plot]) continue;
            const [east, south] = [x + (2 * i + 1 - n) * half, z + (2 * j + 1 - n) * half];
            if (covers(east, south, half)) visit(plots[plot], east, south, half, plots[plot + 1], plots[plot + 2]);
          }
        }
      }
    },

    /** Is there water within some km? */
    isWet(reach) { return drawn.some((tile) => tile.wet && tile.near < reach); },

    /** Show only what reaches into a sphere around the camera, or nothing beyond it */
    only(test) { for (const tile of drawn) tile.mesh.visible = tile.inView && test(tile); },

    /**
     * Show only what can cast a shadow into a box around a point, and one that
     * `falls` on something in view. Where the mesh is finer than `coarse` km, a
     * shallower tile stands in for it. The ground may be `off` by some km.
     */
    prepareShadow(center, direction, radius, tall, falls, coarse = 0, off = 0) {
      for (const tile of casters) tile.mesh.visible = false;
      for (const tile of drawn) tile.mesh.visible = false;
      casters.clear();
      for (const tile of drawn) {
        let from = tile;
        while (from.parent?.mesh && from.parent.size < coarse * SEGMENTS) from = from.parent;
        if (casters.has(from)) continue;
        casters.add(from);
        if (from !== tile) {
          place(from);
          from.mesh.material.uniforms.uFade.value = 1;
          from.mesh.material.uniforms.uMorph.value = NEVER;
        }
        coarsen(from, weaveFor(from, off));
        const d = local.copy(from.bent).sub(center);
        const along = d.dot(direction);
        const across = Math.sqrt(Math.max(0, d.lengthSq() - along * along));
        from.mesh.visible = across < radius * 1.45 + from.radius && Math.abs(along) < tall + from.radius && falls(from.bent, from.radius);
      }
    },

    restore() {
      for (const tile of casters) tile.mesh.visible = false;
      casters.clear();
      for (const tile of drawn) {
        tile.mesh.visible = tile.inView;
        coarsen(tile, tile.weave);
      }
    },

    /** Height of the ground in km, as drawn from a given altitude */
    getHeight(direction, altitude = 1e3) {
      const { lat, lon } = directionToLatLon(direction);
      const mx = (lon + 180) / 360;
      const my = (1 - Math.asinh(Math.tan(lat * DEG)) / Math.PI) / 2;
      for (let z = MAX_ZOOM; z >= MIN_ZOOM; z--) {
        const count = 2 ** z;
        const x = Math.floor(mx * count);
        const y = Math.floor(my * count);
        const tile = tiles.get(`${z}/${x}/${y}`);
        if (tile?.grid) {
          return lift(Math.max(0, sample(tile.grid, tile.n, mx * count - x, my * count - y)), exaggeration(altitude));
        }
      }
      return 0;
    },
  };
}

/** The photograph for a tile: its own, or the piece of a shallower one's */
function photoOf(tile, texture, window) {
  let from = tile;
  while (!from.photo) from = from.parent;
  texture.value = from.photo;
  windowOf(tile, from, window);
}
/** Which part of a shallower tile this one covers: corner, size */
function windowOf(tile, from, window) {
  const n = 2 ** (tile.z - from.z);
  window.set((tile.x / n) % 1, (tile.y / n) % 1, 1 / n);
}

const local = new THREE.Vector3();
const eye = new THREE.Vector3();
const sphere = new THREE.Sphere();

// Every tile has the same topology: a grid with a skirt around the edge. The
// same with every second, fourth and eighth row follows in the index.
const { gridIndex, gridUv, weaves } = (() => {
  const uv = [];
  const index = [];
  for (let j = 0; j < ROW; j++) {
    for (let i = 0; i < ROW; i++) uv.push(i / SEGMENTS, j / SEGMENTS);
  }
  const rim = [];
  for (let i = 0; i < SEGMENTS; i++) rim.push(i);
  for (let j = 0; j < SEGMENTS; j++) rim.push(j * ROW + SEGMENTS);
  for (let i = SEGMENTS; i > 0; i--) rim.push(SEGMENTS * ROW + i);
  for (let j = SEGMENTS; j > 0; j--) rim.push(j * ROW);
  for (const v of rim) uv.push(uv[v * 2], uv[v * 2 + 1]);
  const weaves = [1, 2, 4, 8].map((step) => {
    const start = index.length;
    for (let j = 0; j < SEGMENTS; j += step) {
      for (let i = 0; i < SEGMENTS; i += step) {
        const a = j * ROW + i;
        const below = a + step * ROW;
        index.push(a, below, a + step, a + step, below, below + step);
      }
    }
    for (let k = 0; k < rim.length; k += step) {
      const next = (k + step) % rim.length;
      const s = ROW * ROW;
      index.push(rim[k], s + k, rim[next], rim[next], s + k, s + next);
    }
    return { start, count: index.length - start };
  });
  return {
    weaves,
    gridIndex: new THREE.BufferAttribute(new Uint16Array(index), 1),
    gridUv: new THREE.BufferAttribute(new Float32Array(uv), 2),
  };
})();

/** Ground with nothing to it, to try shaders on */
export function blankTile(material) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(gridUv.count * 3), 3));
  geometry.setAttribute('aHeight', new THREE.BufferAttribute(new Float32Array(gridUv.count * 2), 2));
  geometry.setAttribute('uv', gridUv);
  geometry.setIndex(gridIndex);
  geometry.setDrawRange(0, 3);
  return new THREE.Mesh(geometry, material);
}

function createShadowMaterial(shared) {
  const uFade = { value: 1 };
  const uMorph = { value: NEVER };
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...shared, uFade, uMorph, uEye: { value: eye } },
    vertexShader: /* glsl */ `
      ${bendChunk}
      ${liftChunk}
      ${meltChunk}
      in vec2 aHeight;
      uniform vec3 uEye;
      void main() {
        // Straight up from the tile's own frame is close enough at this scale
        vec3 q = (modelMatrix * vec4(position, 1.0)).xyz, up = normalize(q + vec3(0.0, R, 0.0));
        q += up * lift(max(mix(aHeight.y, aHeight.x, ownShape(bendPoint(q + up * crest(aHeight)), uEye)), -0.0025));
        gl_Position = projectionMatrix * viewMatrix * vec4(bendPoint(q), 1.0);
      }
    `,
    fragmentShader: 'void main() {}',
    colorWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1.5,
    polygonOffsetUnits: 2,
  });
  // All tiles share it. Each casts the shadow of the shape it's drawn in, half melted into its parent as it
  // may be: ground that would be higher mustn't shade itself as it is
  material.onBeforeRender = (renderer, scene, camera, geometry, { material: { uniforms } }) => {
    if (uniforms.uFade.value === uFade.value && uniforms.uMorph.value === uMorph.value) return;
    uFade.value = uniforms.uFade.value;
    uMorph.value = uniforms.uMorph.value;
    material.uniformsNeedUpdate = true;
  };
  return material;
}

function lampTexture({ lights, size }) {
  const texture = new THREE.DataTexture(lights, size, size, THREE.RGFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  texture.onUpdate = () => release(lights);
  return texture;
}

const lightless = new THREE.DataTexture(new Uint8Array(2), 1, 1, THREE.RGFormat);
lightless.needsUpdate = true;

const CAPES = SITES.map((site) => ({ site, at: latLonToDirection(site.lat, site.lon).multiplyScalar(R) }));

const white = new THREE.DataTexture(new Uint8Array([128, 128, 0, 255]), 1, 1);
white.needsUpdate = true;

/**
 * A tile melts out of the one above, so it has to know what that looks like: it's
 * measured less finely, and in steep country tens of metres off. (Deeper tiles are
 * all cut from the same heights, and know by themselves.)
 */
function inherit(heights, { x, y, parent }) {
  const at = (i, j) => (j * ROW + i) * 2 + 1;
  for (let j = 0; j < ROW; j += 2) {
    for (let i = 0; i < ROW; i += 2) heights[at(i, j)] = sample(parent.grid, parent.n, ((x & 1) + i / SEGMENTS) / 2, ((y & 1) + j / SEGMENTS) / 2);
  }
  for (let j = 0; j < ROW; j++) {
    for (let i = j & 1 ? 0 : 1; i < ROW; i += j & 1 ? 1 : 2) {
      const [a, b] = !(j & 1) ? [at(i - 1, j), at(i + 1, j)] : i & 1 ? [at(i + 1, j - 1), at(i - 1, j + 1)] : [at(i, j - 1), at(i, j + 1)];
      heights[at(i, j)] = (heights[a] + heights[b]) / 2;
    }
  }
  // And its skirt, which hangs from the rim all the way round
  let k = ROW * ROW;
  const drop = heights[k * 2] - heights[0];
  const hem = (i, j) => { heights[k++ * 2 + 1] = heights[at(i, j)] + drop; };
  for (let i = 0; i < SEGMENTS; i++) hem(i, 0);
  for (let j = 0; j < SEGMENTS; j++) hem(SEGMENTS, j);
  for (let i = SEGMENTS; i > 0; i--) hem(i, SEGMENTS);
  for (let j = SEGMENTS; j > 0; j--) hem(0, j);
}

const LEVEL = { low: 0, high: 0 };
/** From where to where a tile's mesh reaches, skirt and all, whether in its own shape or its parent's */
function spanAmong(heights) {
  let low = Infinity, high = 0;
  for (let i = 0; i < heights.length; i++) {
    if (heights[i] < low) low = heights[i];
    if (heights[i] > high) high = heights[i];
  }
  return { low: Math.max(low, -0.0025), high };
}
/** The same for what lies under a deeper tile, as far as this one knows */
function spanWithin({ grid, n, z, x, y }, tile) {
  const many = 2 ** (tile.z - z), u = tile.x / many - x, v = tile.y / many - y, size = n / many;
  if (size < 2) {
    const h = Math.max(0, sample(grid, n, u + 0.5 / many, v + 0.5 / many));
    return { low: h, high: h };
  }
  let low = Infinity, high = 0;
  const i0 = Math.floor(u * n), j0 = Math.floor(v * n), across = Math.min(Math.ceil(size), n - i0), down = Math.min(Math.ceil(size), n - j0);
  for (let j = j0; j < j0 + down; j++) {
    for (let k = j * n + i0; k < j * n + i0 + across; k++) {
      if (grid[k] < low) low = grid[k];
      if (grid[k] > high) high = grid[k];
    }
  }
  return { low: Math.max(low, 0), high };
}

function buildMesh(tile, { positions, heights, slope, n }, shared) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', sentOff(new THREE.BufferAttribute(positions, 3)));
  geometry.setAttribute('aHeight', sentOff(new THREE.BufferAttribute(heights, 2)));
  geometry.setAttribute('uv', gridUv);
  geometry.setIndex(gridIndex);
  geometry.setDrawRange(weaves[0].start, weaves[0].count);
  geometry.boundingSphere = new THREE.Sphere(); // or three measures one for sorting, which is already done

  const slopes = new THREE.DataTexture(slope, n, n, THREE.RGBAFormat, slope instanceof Uint16Array ? THREE.HalfFloatType : THREE.UnsignedByteType);
  slopes.magFilter = THREE.LinearFilter;
  slopes.minFilter = THREE.LinearMipmapLinearFilter;
  slopes.generateMipmaps = true;
  slopes.needsUpdate = true;
  slopes.onUpdate = () => release(slope);

  const cape = tile.z < 13 ? null : CAPES.find(({ at }) => at.distanceTo(tile.center) < ROCKY + tile.size);
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      ...shared,
      uCenter: { value: tile.center },
      uNoiseShift: { value: new THREE.Vector3(...tile.center.toArray().map((v) => v % NOISE_PERIOD)) },
      uSatellite: { value: white },
      uWindow: { value: new THREE.Vector3(0, 0, 1) },
      uParentWindow: { value: new THREE.Vector3(0, 0, 1) },
      uSlope: { value: slopes },
      uParentSatellite: { value: white },
      uParentSlope: { value: white },
      uHasParent: { value: 0 },
      uQuadrant: { value: new THREE.Vector2((tile.x & 1) / 2, (tile.y & 1) / 2) },
      uCoarse: { value: new THREE.Vector2(tile.z < 8 ? 1 : 0, tile.z < 9 ? 1 : 0) },
      uMorph: { value: NEVER },
      uFade: { value: 1 },
      uVeiled: { value: new THREE.Vector2(tile.z < 13 ? (tile.mapped ? 1.25 : 1) : tile.mapped && !cape ? 2 : 0, tile.z < 14 ? 1 : tile.parent?.mapped && !cape ? 2 : 0) },
      uLit: { value: new THREE.Vector4() },
      uStreets: { value: white },
      uStreetWindow: { value: new THREE.Vector3(0, 0, 1) },
      uParentStreets: { value: white },
      uParentStreetWindow: { value: new THREE.Vector3(0, 0, 1) },
      uCape: { value: cape ? cape.at.clone().sub(tile.center) : new THREE.Vector3() },
      uBeds: { value: cape?.site.beds ?? 0 },
      uRock: { value: new THREE.Vector4(...(cape?.site.rock ?? [0.2, 0.18, 0.15]), cape ? 1 : 0) },
    },
    vertexShader: terrainVertex,
    fragmentShader: terrainFragment,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.matrixAutoUpdate = false;
  mesh.matrixWorldAutoUpdate = false;
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.name = `tile-${tile.key}`;
  return mesh;
}

function disposeMesh(mesh) {
  mesh.geometry.dispose();
  mesh.material.uniforms.uSlope.value.dispose();
  mesh.material.dispose();
  mesh.userData.chart?.dispose();
}
