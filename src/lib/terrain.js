import * as THREE from 'three';
import { EARTH_RADIUS, DEG, latLonToDirection, directionToLatLon, bend } from './geo.js';
import { bendChunk } from '../shaders/world.js';
import { MAPBOX_TOKEN, satelliteUrl, heightUrl, loadBitmap } from './mapbox.js';

const MIN_ZOOM = 5;
const MAX_ZOOM = 14;
const VIEW_DISTANCE = 2500;  // km; beyond this the globe texture is sharp enough
const SPLIT_FACTOR = 2.0;    // split a tile when nearer than this many tile widths
const EXAGGERATION = 3;
const SEGMENTS = 64;
const MAX_REQUESTS = 12;     // tiles in flight
const BUILDS_PER_FRAME = 3;
const CACHE_SIZE = 700;      // tiles kept, including those not being drawn

/**
 * Quadtree terrain, streamed around the camera.
 *
 * A tile is only replaced by its children once all four are ready, so detail
 * sharpens in place and there are never holes or overlaps.
 */
export function createTerrain({ anisotropy = 8 } = {}) {
  const group = new THREE.Group();
  group.name = 'terrain';
  group.matrixAutoUpdate = false;
  group.matrixWorldAutoUpdate = false;
  const uK = { value: 0 };
  const shadowMaterial = createShadowMaterial(uK);
  let drawn = [];

  const tiles = new Map();
  let queue = [];
  let decoded = [];
  let inFlight = 0;
  let frame = 0;
  let lastEyes = [];
  let dirty = true;

  const roots = [];
  if (MAPBOX_TOKEN) {
    for (let y = 0; y < 2 ** MIN_ZOOM; y++) {
      for (let x = 0; x < 2 ** MIN_ZOOM; x++) roots.push(getTile(MIN_ZOOM, x, y));
    }
  }

  function getTile(z, x, y) {
    const key = `${z}/${x}/${y}`;
    let tile = tiles.get(key);
    if (!tile) {
      const n = 2 ** z;
      const latAt = (row) => Math.atan(Math.sinh(Math.PI * (1 - (2 * row) / n))) / DEG;
      const lat = latAt(y + 0.5);
      tile = {
        key, z, x, y, n, latAt,
        center: latLonToDirection(lat, ((x + 0.5) / n) * 360 - 180).multiplyScalar(EARTH_RADIUS),
        size: (40030 / n) * Math.cos(lat * DEG),
        state: 'new', mesh: null, heights: null, peak: 0, lastUsed: 0, distance: 0, retryAt: 0,
      };
      tiles.set(key, tile);
    }
    return tile;
  }

  /** To the nearest of the places we care about (now, and where we cut next) */
  function distanceTo(tile, eyes) {
    let best = Infinity;
    for (const eye of eyes) best = Math.min(best, tile.center.distanceTo(eye));
    return best;
  }

  function request(tile) {
    tile.lastUsed = frame;
    if (tile.state === 'new' && performance.now() >= tile.retryAt) queue.push(tile);
  }

  /** Mark what should be drawn; returns nothing, fills `visible` */
  function select(tile, eyes, visible) {
    tile.distance = distanceTo(tile, eyes);
    if (tile.distance > VIEW_DISTANCE + tile.size) return;
    request(tile);
    if (tile.state !== 'ready') return;

    if (tile.z < MAX_ZOOM && tile.distance < tile.size * SPLIT_FACTOR) {
      const children = [0, 1, 2, 3].map((i) =>
        getTile(tile.z + 1, tile.x * 2 + (i & 1), tile.y * 2 + (i >> 1)));
      for (const child of children) {
        child.distance = distanceTo(child, eyes);
        request(child);
      }
      if (children.every((child) => child.state === 'ready')) {
        for (const child of children) select(child, eyes, visible);
        return;
      }
    }
    visible.add(tile);
  }

  function pump() {
    while (inFlight < MAX_REQUESTS && queue.length) {
      const tile = queue.shift();
      tile.state = 'loading';
      inFlight++;
      Promise.all([
        loadBitmap(satelliteUrl(tile.z, tile.x, tile.y)),
        // Open ocean has no height tiles: a 404 there just means sea level
        loadBitmap(heightUrl(tile.z, tile.x, tile.y)).catch((error) => {
          if (error.status === 404) return null;
          throw error;
        }),
      ]).then(([satellite, height]) => {
        decoded.push({ tile, satellite, height });
      }).catch((error) => {
        console.warn(`Tile ${tile.key} failed:`, error.message);
        tile.state = 'new';
        tile.retryAt = performance.now() + 10000;
      }).finally(() => {
        inFlight--;
        pump();
      });
    }
  }

  function evict(visible) {
    if (tiles.size - roots.length <= CACHE_SIZE) return;
    const idle = [...tiles.values()]
      .filter((t) => t.z > MIN_ZOOM && t.state !== 'loading' && t.lastUsed < frame && !visible.has(t))
      .sort((a, b) => a.lastUsed - b.lastUsed);
    for (const tile of idle.slice(0, tiles.size - roots.length - CACHE_SIZE)) {
      if (tile.mesh) {
        group.remove(tile.mesh);
        disposeMesh(tile.mesh);
      }
      tiles.delete(tile.key);
    }
  }

  return {
    group,

    get isSettled() {
      return !queue.length && !inFlight && !decoded.length;
    },

    /**
     * @param eyes Earth-frame positions to stream around. The first is the
     *   camera; the rest are shots that are coming up.
     */
    update(eyes, budget = BUILDS_PER_FRAME) {
      for (const { tile, satellite, height } of decoded.splice(0, budget)) {
        const heights = decodeHeights(height);
        tile.mesh = buildMesh(tile, satellite, heights, uK, anisotropy);
        tile.mesh.visible = false;
        tile.heights = heights;
        tile.peak = heights.reduce((a, b) => Math.max(a, b), 0);
        tile.state = 'ready';
        group.add(tile.mesh);
        dirty = true;
      }

      // Reselect when something arrived, when we've moved, or now and then
      frame++;
      const altitude = eyes[0].length() - EARTH_RADIUS;
      const moved = eyes.length !== lastEyes.length || eyes.some((eye, i) =>
        eye.distanceTo(lastEyes[i]) > Math.max(0.05, altitude * 0.02));
      if (!dirty && !moved && frame % 60) return;
      dirty = false;
      lastEyes = eyes.map((eye) => eye.clone());

      queue = [];
      const visible = new Set();
      for (const root of roots) select(root, eyes, visible);
      drawn = [...visible];
      for (const tile of tiles.values()) if (tile.mesh) tile.mesh.visible = false;
      queue.sort((a, b) => a.z - b.z || a.distance - b.distance);
      pump();
      evict(visible);
    },

    /** Place the tiles for a view, hiding those out of sight */
    prepare(view, k, earthToLocal) {
      uK.value = k;
      for (const tile of drawn) {
        const { mesh } = tile;
        mesh.matrixWorld.copy(earthToLocal).multiply(offset.makeTranslation(tile.center));
        const c = local.setFromMatrixPosition(mesh.matrixWorld);
        tile.near = Math.hypot(c.x, c.y, c.z);
        bend(c, k, sphere.center);
        sphere.radius = tile.size * 0.75 + tile.peak;
        tile.bent = sphere.center.clone();
        tile.inView = tile.near < VIEW_DISTANCE * 1.5 && view.intersectsSphere(sphere);
        mesh.visible = tile.inView;
      }
    },

    /** Show only what can cast a shadow into a box around a point */
    prepareShadow(center, direction, radius) {
      for (const tile of drawn) {
        const d = local.copy(tile.bent).sub(center);
        const along = d.dot(direction);
        const across = Math.sqrt(Math.max(0, d.lengthSq() - along * along));
        const r = tile.size * 0.75 + tile.peak;
        tile.mesh.visible = across < radius * 1.45 + r && Math.abs(along) < radius * 4 + r;
      }
    },

    restore() {
      for (const tile of drawn) tile.mesh.visible = tile.inView;
    },

    shadowMaterial,

    /** Height in km (exaggerated, as drawn) of the ground in a direction */
    getHeight(direction) {
      const { lat, lon } = directionToLatLon(direction);
      const mx = (lon + 180) / 360;
      const my = (1 - Math.asinh(Math.tan(lat * DEG)) / Math.PI) / 2;
      for (let z = MAX_ZOOM; z >= MIN_ZOOM; z--) {
        const n = 2 ** z;
        const x = Math.floor(mx * n);
        const y = Math.floor(my * n);
        const tile = tiles.get(`${z}/${x}/${y}`);
        if (tile?.heights) return sampleHeight(tile.heights, mx * n - x, my * n - y);
      }
      return 0;
    },
  };
}

const offset = new THREE.Matrix4();
const local = new THREE.Vector3();
const sphere = new THREE.Sphere();

const HEIGHT_SIZE = 256;
const heightCanvas = document.createElement('canvas');
heightCanvas.width = heightCanvas.height = HEIGHT_SIZE;
const heightCtx = heightCanvas.getContext('2d', { willReadFrequently: true });

/** Terrain-RGB to km above sea level, exaggerated. The seabed is left out. */
function decodeHeights(bitmap) {
  const heights = new Float32Array(HEIGHT_SIZE * HEIGHT_SIZE);
  if (!bitmap) return heights;
  heightCtx.drawImage(bitmap, 0, 0, HEIGHT_SIZE, HEIGHT_SIZE);
  bitmap.close();
  const { data } = heightCtx.getImageData(0, 0, HEIGHT_SIZE, HEIGHT_SIZE);
  for (let i = 0; i < heights.length; i++) {
    const metres = -10000 + (data[i * 4] * 65536 + data[i * 4 + 1] * 256 + data[i * 4 + 2]) * 0.1;
    heights[i] = (Math.max(metres, 0) / 1000) * EXAGGERATION;
  }
  return heights;
}

/** Bilinear sample; pixel centres sit at (i + 0.5) / size */
function sampleHeight(heights, u, v) {
  const max = HEIGHT_SIZE - 1;
  const x = Math.min(max, Math.max(0, u * HEIGHT_SIZE - 0.5));
  const y = Math.min(max, Math.max(0, v * HEIGHT_SIZE - 0.5));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(max, x0 + 1);
  const y1 = Math.min(max, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  const at = (i, j) => heights[j * HEIGHT_SIZE + i];
  return (at(x0, y0) * (1 - fx) + at(x1, y0) * fx) * (1 - fy)
       + (at(x0, y1) * (1 - fx) + at(x1, y1) * fx) * fy;
}

/** Full-resolution slopes, so relief is crisper than the mesh carrying it */
function createSlopeTexture(tile, heights) {
  const n = HEIGHT_SIZE;
  const data = new Uint8Array(n * n * 4);
  const spacing = tile.size / n;
  for (let y = 0; y < n; y++) {
    const up = Math.max(0, y - 1);
    const down = Math.min(n - 1, y + 1);
    for (let x = 0; x < n; x++) {
      const left = Math.max(0, x - 1);
      const right = Math.min(n - 1, x + 1);
      const east = (heights[y * n + right] - heights[y * n + left]) / ((right - left) * spacing);
      const north = (heights[up * n + x] - heights[down * n + x]) / ((down - up) * spacing);
      const len = Math.hypot(east, north, 1);
      const i = (y * n + x) * 4;
      data[i] = 128 - (east / len) * 127;
      data[i + 1] = 128 - (north / len) * 127;
      data[i + 2] = heights[y * n + x] < 0.002 ? 255 : 0; // sea level
      data[i + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, n, n);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

// Every tile has the same topology: a grid with a skirt around the edge
const { gridIndex, gridUv, rim } = (() => {
  const row = SEGMENTS + 1;
  const uv = [];
  const index = [];
  for (let j = 0; j < row; j++) {
    for (let i = 0; i < row; i++) uv.push(i / SEGMENTS, j / SEGMENTS);
  }
  for (let j = 0; j < SEGMENTS; j++) {
    for (let i = 0; i < SEGMENTS; i++) {
      const a = j * row + i;
      index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  }
  const rim = [];
  for (let i = 0; i < SEGMENTS; i++) rim.push(i);
  for (let j = 0; j < SEGMENTS; j++) rim.push(j * row + SEGMENTS);
  for (let i = SEGMENTS; i > 0; i--) rim.push(SEGMENTS * row + i);
  for (let j = SEGMENTS; j > 0; j--) rim.push(j * row);
  rim.forEach((v, k) => {
    uv.push(uv[v * 2], uv[v * 2 + 1]);
    const next = (k + 1) % rim.length;
    const s = row * row;
    index.push(v, s + k, rim[next], rim[next], s + k, s + next);
  });
  return {
    gridIndex: new THREE.BufferAttribute(new Uint16Array(index), 1),
    gridUv: new THREE.BufferAttribute(new Float32Array(uv), 2),
    rim,
  };
})();

const vertexShader = /* glsl */ `
  ${bendChunk}
  out vec2 vUv;
  out vec3 vLocal;
  out vec3 vEarth;
  uniform vec3 uCenter;
  void main() {
    vUv = uv;
    vEarth = uCenter + position;
    vec3 p = bendPoint((modelMatrix * vec4(position, 1.0)).xyz);
    vLocal = p - cameraPosition;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D uSatellite;
  uniform sampler2D uSlope;
  in vec2 vUv;
  in vec3 vLocal;
  in vec3 vEarth;
  layout(location = 0) out vec4 outAlbedo;
  layout(location = 1) out vec4 outNormal;
  layout(location = 2) out vec4 outDist;

  void main() {
    vec3 dir = normalize(vEarth);
    vec3 east = normalize(vec3(dir.z, 0.0, -dir.x));
    vec3 north = cross(dir, east);
    vec3 slope = texture(uSlope, vUv).rgb;
    vec2 s = (slope.rg * 255.0 - 128.0) / 127.0;
    vec3 normal = normalize(east * s.x + north * s.y + dir * sqrt(max(1.0 - dot(s, s), 0.0)));

    vec3 albedo = texture(uSatellite, vUv).rgb;
    // Water: at sea level, and dark and bluer than it is red
    float water = slope.b * smoothstep(-0.004, 0.012, albedo.b - albedo.r)
                * (1.0 - smoothstep(0.10, 0.25, albedo.g));
    outAlbedo = vec4(sqrt(albedo), 1.0);
    outNormal = vec4(normal, water);
    outDist = vec4(length(vLocal));
  }
`;

function createShadowMaterial(uK) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { uK },
    vertexShader: /* glsl */ `
      ${bendChunk}
      void main() {
        gl_Position = projectionMatrix * viewMatrix
                    * vec4(bendPoint((modelMatrix * vec4(position, 1.0)).xyz), 1.0);
      }
    `,
    fragmentShader: 'void main() {}',
    colorWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1.5,
    polygonOffsetUnits: 2,
  });
}

function buildMesh(tile, satellite, heights, uK, anisotropy) {
  const row = SEGMENTS + 1;
  const positions = new Float32Array((row * row + rim.length) * 3);
  const p = new THREE.Vector3();
  const { center } = tile;

  // Vertices are relative to the tile centre: float32 is too coarse for
  // Earth-sized coordinates up close
  for (let j = 0; j < row; j++) {
    const lat = tile.latAt(tile.y + j / SEGMENTS);
    for (let i = 0; i < row; i++) {
      const lon = ((tile.x + i / SEGMENTS) / tile.n) * 360 - 180;
      latLonToDirection(lat, lon, p);
      p.multiplyScalar(EARTH_RADIUS + sampleHeight(heights, i / SEGMENTS, j / SEGMENTS));
      p.sub(center).toArray(positions, (j * row + i) * 3);
    }
  }

  // Skirt: drop the rim down
  const depth = Math.max(0.05, tile.size * 0.02);
  rim.forEach((v, k) => {
    p.fromArray(positions, v * 3).add(center);
    p.setLength(p.length() - depth).sub(center).toArray(positions, (row * row + k) * 3);
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', gridUv);
  geometry.setIndex(gridIndex);

  const texture = new THREE.Texture(satellite);
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  texture.onUpdate = () => { satellite.close(); texture.onUpdate = null; };

  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uK,
      uCenter: { value: center },
      uSatellite: { value: texture },
      uSlope: { value: createSlopeTexture(tile, heights) },
    },
    vertexShader,
    fragmentShader,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.matrixAutoUpdate = false;
  mesh.matrixWorldAutoUpdate = false;
  mesh.frustumCulled = false;
  mesh.name = `tile-${tile.key}`;
  return mesh;
}

function disposeMesh(mesh) {
  mesh.geometry.dispose();
  mesh.material.uniforms.uSatellite.value.dispose();
  mesh.material.uniforms.uSlope.value.dispose();
  mesh.material.dispose();
}
