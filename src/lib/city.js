import * as THREE from 'three';
import { EARTH_RADIUS as R, DEG, latLonToDirection, directionToLatLon, frameAt, bend } from './geo.js';
import { MAPBOX_TOKEN, vectorUrl, heightUrl, satelliteUrl } from './mapbox.js';
import { SITES } from './sites.js';
import { lift, exaggeration } from './terrain.js';
import { photoTexture, sentOff } from './gpu.js';
import { circles } from './famous.js';
import { cityVertex, cityFragment, cityShadowVertex, cityChartVertex, cityChartFragment } from '../shaders/city.js';

/**
 * Buildings, standing on the ground near the camera wherever the map has them.
 * They rise out of it as they come within reach, the tall ones first: skylines
 * are fetched from further off, without the rest of the town.
 */
const ZOOM = 15;
const PROBE = 13;           // where to ask whether anyone lives there at all
const SKY_PROBE = 14;       // and whether anything there is tall
const TALL = 60;            // metres
const REACH = [1.6, 3.0, 5.0, 6.0]; // km, by level
const SKYLINE = [5, 9, 10, 14];     // the tall ones: few, and a city is nothing without them
const KEEP = [60, 110, 150, 260];   // tiles
const HIGHEST = 6;          // km over the ground
const MAX_JOBS = [6, 14];   // the second in the dark, when somebody waits for it
const BEHIND = 100;         // what's out of view has to wait as if it were so many km further off
const COUNT = 2 ** ZOOM;
const OUTLINE = 1;          // only what's tall
const FULL = 2;
// Towers of open ironwork, and their paint: the Eiffel Tower, Tokyo's two, Blackpool's
const IRON = [[48.8584, 2.2945, [97, 79, 62]], [35.6586, 139.7454, [214, 78, 36]], [35.7101, 139.8107, [176, 190, 204]], [53.8159, -3.0554, [126, 58, 48]]];
const { smoothstep, clamp } = THREE.MathUtils;

export function createCity(shared, terrain, level = 2, anisotropy = 8) {
  const group = new THREE.Group();
  group.name = 'city';
  group.matrixAutoUpdate = group.matrixWorldAutoUpdate = false;
  const workers = MAPBOX_TOKEN ? [0, 1].map(() => new Worker(new URL('./city-worker.js', import.meta.url), { type: 'module' })) : [];
  const common = { uK: shared.uK, uTime: shared.uTime, uFrameIndex: shared.uFrameIndex, uExag: terrain.shared.uExag, uReach: { value: new THREE.Vector3(0.7, 1, 1) }, uFrom: { value: new THREE.Vector3() } };
  const tiles = new Map();
  const probes = new Map();
  const blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  blank.needsUpdate = true;
  const jobs = new Map();
  let nextJob = 0;
  let queue = [];
  let waiting = false;  // to ask again for something that failed
  let most = MAX_JOBS[0];
  let lacking = 0;      // things in view that haven't come
  let clock = 0;
  let frame = 0;
  let version = 0;
  const chart = new THREE.Scene();
  chart.matrixWorldAutoUpdate = false;
  const nudge = { value: new THREE.Vector2() };

  for (const worker of workers) {
    worker.onmessage = ({ data }) => {
      const done = jobs.get(data.id);
      jobs.delete(data.id);
      done(data);
      pump();
    };
  }
  const absolute = (url) => new URL(url, location.href).href;

  function pump() {
    while (jobs.size < most && queue.length) {
      const { tile, probe, detail } = queue.shift();
      const id = nextJob++;
      const post = (job) => workers[id % workers.length].postMessage({ id, ...job });
      if (probe) {
        probe.state = 'loading';
        jobs.set(id, ({ bits = 0, error }) => {
          probe.bits = bits;
          probe.state = error ? 'new' : 'ready';
          if (!error) return;
          console.warn(`Town map ${probe.z}/${probe.x}/${probe.y} failed:`, error);
          probe.after = performance.now() + 8000;
        });
        post({ probe: absolute(vectorUrl(probe.z, probe.x, probe.y)), tall: probe.z === SKY_PROBE ? TALL : 0 });
        continue;
      }
      tile.asked = detail;
      jobs.set(id, (built) => {
        if (built.error) {
          console.warn(`Town ${tile.key} failed:`, built.error);
          tile.asked = tile.have;
          tile.after = performance.now() + 8000;
        } else if (detail > tile.have) {
          if (!built.empty) furnish(tile, built, tile.have > 0);
          tile.have = detail;
        }
      });
      // Skylines make do with the ground as seen from further off, and no photograph
      const deep = detail === FULL ? 0 : 3;
      const n = 2 ** deep;
      const [hx, hy] = [Math.floor(tile.x / n), Math.floor(tile.y / n)];
      post({
        x: tile.x, y: tile.y, tall: detail === FULL ? 0 : TALL,
        vectors: absolute(vectorUrl(ZOOM, tile.x, tile.y)),
        elevation: absolute(heightUrl(ZOOM - deep, hx, hy)),
        window: { z: ZOOM - deep, x: hx, y: hy, u: tile.x / n - hx, v: tile.y / n - hy, size: 1 / n },
        satellite: detail === FULL ? absolute(satelliteUrl(ZOOM, tile.x, tile.y, level > 0)) : null,
        // The lighthouses and what's around them are built by hand, and so is much that's famous
        avoid: [...SITES.map(({ lat, lon }) => ({ lat, lon, radius: 700 })), ...circles('clear', tile.dir, tile.size)]
          .map(({ lat, lon, radius }) => ({ ...within(tile, lat, lon), radius })),
        flat: circles('level', tile.dir, tile.size * n),
        iron: IRON.map(([lat, lon, paint]) => ({ ...within(tile, lat, lon), paint })),
      });
    }
  }

  function dress(uniforms, open) {
    const make = (vertexShader, fragmentShader, extra) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms, vertexShader, fragmentShader, ...extra });
    return {
      look: make(cityVertex, cityFragment, open ? { side: THREE.DoubleSide, defines: { LATTICE: 1 } } : {}),
      shadow: make(cityShadowVertex, 'void main() {}', { colorWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 }),
    };
  }
  /** For blanking out footprints on a map of the ground */
  const chartOf = (uniforms) => new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms, vertexShader: cityChartVertex, fragmentShader: cityChartFragment, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    // Only the mark that there's ground goes; the rest is still wanted next door
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.ZeroFactor, transparent: true,
  });
  // Nothing to see, only here to have the shaders ready before they're needed
  const nothing = shape({ at: new Int16Array(6), tall: new Uint16Array(12), wall: new Uint16Array(6), look: new Uint8Array(12), index: new Uint32Array(3) });
  for (const open of [false, true]) {
    const scrap = new THREE.Mesh(nothing);
    scrap.userData = dress({ ...common, uPhoto: { value: blank } }, open);
    scrap.visible = false;
    group.add(scrap);
  }

  function shape({ at, tall, wall, look, index }) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('aAt', sentOff(new THREE.BufferAttribute(at, 2)));
    geometry.setAttribute('aTall', sentOff(new THREE.BufferAttribute(tall, 4)));
    geometry.setAttribute('aWall', sentOff(new THREE.BufferAttribute(wall, 2)));
    geometry.setAttribute('aLook', sentOff(new THREE.BufferAttribute(look, 4)));
    geometry.setIndex(sentOff(new THREE.BufferAttribute(index, 1)));
    return geometry;
  }

  function furnish(tile, made, again) {
    const { lowest, peak, photo, open } = made;
    strip(tile);
    const texture = photo ? photoTexture(photo, anisotropy) : null;
    const axes = frameAt(tile.dir);
    const uniforms = {
      ...common,
      uCenter: { value: tile.center },
      uEast: { value: new THREE.Vector3().setFromMatrixColumn(axes, 0) },
      uNorth: { value: new THREE.Vector3().setFromMatrixColumn(axes, 2).negate() },
      uSize: { value: tile.size }, uLowest: { value: lowest }, uGrow: { value: 0 }, uDark: { value: 0 }, uPhoto: { value: texture ?? blank },
      // Those already standing as a skyline stay standing
      uStanding: { value: again ? TALL * 10 : 1e6 }, uPlain: { value: texture ? 0.45 : 1 },
    };
    const outfit = dress(uniforms, open);
    const mesh = new THREE.Mesh(shape(made), outfit.look);
    mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.userData = { ...outfit, sphere: new THREE.Sphere(), on: false, seen: false };
    Object.assign(tile, { mesh, uniforms, texture, lowest, peak, since: clock });
    group.add(mesh);
    version++;
  }

  function strip(tile) {
    if (!tile.mesh) return;
    group.remove(tile.mesh);
    tile.mesh.geometry.dispose();
    tile.mesh.userData.look.dispose();
    tile.mesh.userData.shadow.dispose();
    tile.mesh.userData.chart?.dispose();
    tile.texture?.dispose();
    tile.mesh = tile.texture = null;
  }

  function probeOf(z, x, y, far) {
    const key = `${z}/${x}/${y}`;
    if (!probes.has(key)) probes.set(key, { z, x, y, state: 'new', bits: 0 });
    const probe = probes.get(key);
    if (probe.state !== 'ready' && far < BEHIND) lacking++;
    if (probe.state === 'new' && !queue.some((q) => q.probe === probe)) {
      if (performance.now() < (probe.after ?? 0)) waiting = true;
      else queue.push({ probe, far });
    }
    return probe.bits;
  }

  function tileFor(x, y) {
    const key = `${x}/${y}`;
    if (!tiles.has(key)) {
      const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / COUNT)));
      const dir = latLonToDirection(lat / DEG, ((x + 0.5) / COUNT) * 360 - 180);
      tiles.set(key, { key, x, y, dir, center: dir.clone().multiplyScalar(R), size: (40030 * Math.cos(lat)) / COUNT, asked: 0, have: 0, mesh: null });
    }
    return tiles.get(key);
  }

  /** Every tile of a zoom within reach of an eye: calls back with x, y and km away */
  function around(eye, clearance, zoom, reach, visit) {
    const { lat, lon } = directionToLatLon(eye.dir);
    if (Math.abs(lat) > 80) return;
    const [u, v] = tileOf(lat, lon, zoom);
    const count = 2 ** zoom;
    const size = (40030 * Math.cos(lat * DEG)) / count;
    const n = Math.ceil(reach / size);
    for (let y = Math.floor(v) - n; y <= Math.floor(v) + n; y++) {
      for (let x = Math.floor(u) - n; x <= Math.floor(u) + n; x++) {
        const away = Math.hypot(Math.max(0, Math.abs(x + 0.5 - u) - 0.5), Math.max(0, Math.abs(y + 0.5 - v) - 0.5)) * size;
        const far = Math.hypot(away, clearance);
        if (far <= reach) visit((x + count) % count, y, far);
      }
    }
  }

  const offset = new THREE.Matrix4();
  const spot = new THREE.Vector3();
  const sphere = new THREE.Sphere();
  function inView(eye, zoom, x, y) {
    const count = 2 ** zoom;
    const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / count)));
    latLonToDirection(lat / DEG, ((x + 0.5) / count) * 360 - 180, spot).multiplyScalar(R).applyMatrix4(eye.matrix);
    bend(spot, eye.k, sphere.center);
    sphere.radius = ((40030 * Math.cos(lat)) / count) * 0.8 + 0.2; // towers stick out
    return eye.frustum.intersectsSphere(sphere);
  }
  return {
    group,
    blankChart: new THREE.Mesh(nothing, chartOf({})),
    set level(value) { level = value; },
    get isSettled() { return !jobs.size && !queue.length && !waiting; },
    /** Is all there that we'd see? */
    get isReady() { return !lacking; },

    /** Fetch what stands near some eyes: { dir, altitude }. In a hurry if it's dark until it's there */
    update(eyes, dt, hurry = false) {
      clock += dt;
      if (!workers.length || (frame++ % 4 && !hurry)) return;
      most = MAX_JOBS[hurry ? 1 : 0];
      queue = [];
      waiting = false;
      lacking = 0;
      const wanted = new Map();
      const want = (x, y, far, detail) => {
        const key = `${x}/${y}`;
        const before = wanted.get(key);
        wanted.set(key, { x, y, far: Math.min(far, before?.far ?? Infinity), detail: Math.max(detail, before?.detail ?? 0) });
      };
      for (const eye of eyes) {
        const clearance = eye.altitude - terrain.getHeight(eye.dir, eye.altitude);
        if (clearance > HIGHEST) continue;
        around(eye, clearance, ZOOM, REACH[level], (x, y, away) => {
          const far = away + (inView(eye, ZOOM, x, y) ? 0 : BEHIND);
          const bits = probeOf(PROBE, x >> 2, y >> 2, far);
          if (bits & (1 << ((y & 3) * 4 + (x & 3)))) want(x, y, far, FULL);
        });
        if (!SKYLINE[level]) continue;
        around(eye, clearance, SKY_PROBE, SKYLINE[level], (x, y, away) => {
          const seen = inView(eye, SKY_PROBE, x, y);
          if (away > REACH[level] && !seen) return;
          const far = away + 2 + (seen ? 0 : BEHIND);
          const bits = probeOf(SKY_PROBE, x, y, far);
          for (let i = 0; i < 4; i++) if (bits & (1 << i)) want(x * 2 + (i & 1), y * 2 + (i >> 1), far, OUTLINE);
        });
      }
      for (const { x, y, far, detail } of wanted.values()) {
        const tile = tileFor(x, y);
        tile.used = frame;
        if (tile.have < detail && far < BEHIND) lacking++;
        if (tile.asked >= detail) continue;
        if (performance.now() < (tile.after ?? 0)) waiting = true;
        else queue.push({ tile, far, detail });
      }
      queue.sort((a, b) => a.far - b.far);
      pump();
      if (tiles.size > KEEP[level]) {
        const idle = [...tiles.values()].filter((t) => t.used < frame && t.asked === t.have).sort((a, b) => a.used - b.used);
        for (const tile of idle.slice(0, tiles.size - KEEP[level])) {
          strip(tile);
          tiles.delete(tile.key);
        }
      }
    },

    /** Changes whenever there are other buildings */
    get version() { return version; },

    /** Blank out footprints on a map of the ground around the camera */
    survey(mapView, matrix, reach, render) {
      const near = [];
      for (const tile of tiles.values()) {
        const { mesh } = tile;
        if (!mesh || spot.copy(tile.center).applyMatrix4(matrix).setY(0).length() > reach + tile.size * 0.75) continue;
        mesh.userData.chart ??= chartOf({ ...tile.uniforms, uGround: shared.uGround, uWaveShift: shared.uWaveShift, uMapView: mapView, uNudge: nudge });
        mesh.matrixWorld.copy(matrix).multiply(offset.makeTranslation(tile.center));
        const copy = new THREE.Mesh(mesh.geometry, mesh.userData.chart);
        copy.matrixAutoUpdate = copy.matrixWorldAutoUpdate = copy.frustumCulled = false;
        copy.matrixWorld.copy(mesh.matrixWorld);
        near.push(copy);
      }
      if (!near.length) return;
      chart.add(...near);
      for (let i = 0; i < 5; i++) {
        nudge.value.set(Math.cos(i * 1.5708 + 0.785), Math.sin(i * 1.5708 + 0.785)).multiplyScalar(i ? 0.0032 : 0);
        render(chart);
      }
      chart.clear();
    },

    prepare({ view, k, matrix, frustum, altitude, clearance, offline, still }) {
      group.visible = clearance < HIGHEST;
      if (!group.visible) return;
      const reach = REACH[level];
      common.uReach.value.set(0.72, reach, Math.max(reach, SKYLINE[level]));
      common.uFrom.value.set(0, altitude, 0);
      const drawn = exaggeration(altitude);
      for (const tile of tiles.values()) {
        const { mesh, uniforms } = tile;
        if (!mesh) continue;
        const data = mesh.userData;
        mesh.matrixWorld.copy(matrix).multiply(offset.makeTranslation(tile.center));
        spot.copy(tile.dir).multiplyScalar(R + lift(tile.lowest + tile.peak / 2, drawn)).applyMatrix4(matrix);
        bend(spot, k, data.sphere.center);
        data.sphere.radius = tile.size * 0.75 + tile.peak * 2;
        const seenFrom = tile.peak > TALL / 1000 ? Math.max(reach, SKYLINE[level]) : reach;
        data.on = Math.hypot(spot.x, spot.z, spot.y - altitude) - data.sphere.radius < seenFrom;
        data.seen = data.on && frustum.intersectsSphere(data.sphere);
        mesh.visible = data.seen;
        uniforms.uGrow.value = offline || still ? 1 : clamp((clock - tile.since) / 1.6, 0, 1);
        uniforms.uDark.value = 1 - smoothstep(tile.dir.dot(view.sun), -0.10, 0.04);
      }
    },
  };
}

/** Where a place is on a tile, which goes from 0 to 1 */
function within(tile, lat, lon) {
  const [u, v] = tileOf(lat, lon);
  return { u: u - tile.x, v: v - tile.y };
}

function tileOf(lat, lon, zoom = ZOOM) {
  const count = 2 ** zoom;
  return [((lon + 180) / 360) * count, ((1 - Math.asinh(Math.tan(lat * DEG)) / Math.PI) / 2) * count];
}
