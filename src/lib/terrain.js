import * as THREE from 'three';
import { EARTH_RADIUS, latLonToPosition, positionToLatLon } from './geo.js';
import { lightingShaderChunk, outputShaderChunk } from './atmosphere.js';
import { MAPBOX_TOKEN, satelliteUrl, heightUrl, loadBitmap } from './mapbox.js';

const MIN_ZOOM = 5;
const MAX_ZOOM = 14;
const VIEW_DISTANCE = 2500;  // km; beyond this the globe texture is sharp enough
const SPLIT_FACTOR = 2.0;    // split a tile when nearer than this many tile widths
const EXAGGERATION = 3;
const SEGMENTS = 64;
const MAX_REQUESTS = 12;     // tiles in flight
const BUILDS_PER_FRAME = 3;
const CACHE_SIZE = 500;      // tiles kept, including those not being drawn

const DEG = Math.PI / 180;

/**
 * Quadtree terrain, streamed around the camera.
 *
 * A tile is only replaced by its children once all four are ready, so detail
 * sharpens in place and there are never holes or overlaps.
 */
export function createTerrain(uniforms, { anisotropy = 8 } = {}) {
  const group = new THREE.Group();
  group.name = 'terrain';

  const tiles = new Map();
  let queue = [];
  let decoded = [];
  let inFlight = 0;
  let frame = 0;
  const lastPosition = new THREE.Vector3();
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
        center: latLonToPosition(lat, ((x + 0.5) / n) * 360 - 180),
        size: (40030 / n) * Math.cos(lat * DEG),
        state: 'new', mesh: null, heights: null, lastUsed: 0, distance: 0, retryAt: 0,
      };
      tiles.set(key, tile);
    }
    return tile;
  }

  function request(tile) {
    tile.lastUsed = frame;
    if (tile.state === 'new' && performance.now() >= tile.retryAt) queue.push(tile);
  }

  /** Mark what should be drawn; returns nothing, fills `visible` */
  function select(tile, cameraPosition, visible) {
    tile.distance = tile.center.distanceTo(cameraPosition);
    if (tile.distance > VIEW_DISTANCE + tile.size) return;
    request(tile);
    if (tile.state !== 'ready') return;

    if (tile.z < MAX_ZOOM && tile.distance < tile.size * SPLIT_FACTOR) {
      const children = [0, 1, 2, 3].map((i) =>
        getTile(tile.z + 1, tile.x * 2 + (i & 1), tile.y * 2 + (i >> 1)));
      for (const child of children) {
        child.distance = child.center.distanceTo(cameraPosition);
        request(child);
      }
      if (children.every((child) => child.state === 'ready')) {
        for (const child of children) select(child, cameraPosition, visible);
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

    update(camera) {
      for (const { tile, satellite, height } of decoded.splice(0, BUILDS_PER_FRAME)) {
        const heights = decodeHeights(height);
        tile.mesh = buildMesh(tile, satellite, heights, uniforms, anisotropy);
        tile.mesh.visible = false;
        tile.heights = heights;
        tile.state = 'ready';
        group.add(tile.mesh);
        dirty = true;
      }

      // Reselect when something arrived, when we've moved, or now and then
      frame++;
      const altitude = EARTH_RADIUS - camera.position.length();
      const moved = camera.position.distanceTo(lastPosition) > Math.max(0.05, altitude * 0.02);
      if (!dirty && !moved && frame % 60) return;
      dirty = false;
      lastPosition.copy(camera.position);

      queue = [];
      const visible = new Set();
      for (const root of roots) select(root, camera.position, visible);
      for (const tile of tiles.values()) {
        if (tile.mesh) tile.mesh.visible = visible.has(tile);
      }
      queue.sort((a, b) => a.z - b.z || a.distance - b.distance);
      pump();
      evict(visible);
    },

    /** Height in km (exaggerated, as drawn) of the ground at a position */
    getHeight(position) {
      const { lat, lon } = positionToLatLon(position);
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
  varying vec2 vUv;
  varying vec3 vWorldPosition;
  void main() {
    vUv = uv;
    vWorldPosition = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D uSatellite;
  uniform sampler2D uSlope;
  varying vec2 vUv;
  varying vec3 vWorldPosition;
  ${lightingShaderChunk}

  void main() {
    vec3 toPoint = vWorldPosition - uCameraPosition;
    float t = length(toPoint);
    vec3 rd = toPoint / t;
    vec3 dir = normalize(vWorldPosition);

    vec3 east = normalize(vec3(-dir.z, 0.0, dir.x));
    vec3 north = normalize(vec3(0.0, 1.0, 0.0) - dir * dir.y);
    vec2 s = (texture2D(uSlope, vUv).rg * 255.0 - 128.0) / 127.0;
    vec3 normal = normalize(east * s.x + north * s.y - dir * sqrt(max(1.0 - dot(s, s), 0.0)));

    vec3 color = shadeGround(texture2D(uSatellite, vUv).rgb, normal, dir, rd);
    gl_FragColor = vec4(applySky(color, rd, t), 1.0);
    ${outputShaderChunk}
  }
`;

function buildMesh(tile, satellite, heights, uniforms, anisotropy) {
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
      latLonToPosition(lat, lon, sampleHeight(heights, i / SEGMENTS, j / SEGMENTS), p);
      p.sub(center).toArray(positions, (j * row + i) * 3);
    }
  }

  // Skirt: drop the rim outwards, i.e. down
  const depth = Math.max(0.05, tile.size * 0.02);
  rim.forEach((v, k) => {
    p.fromArray(positions, v * 3).add(center);
    p.setLength(p.length() + depth).sub(center).toArray(positions, (row * row + k) * 3);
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
    uniforms: {
      ...uniforms,
      uSatellite: { value: texture },
      uSlope: { value: createSlopeTexture(tile, heights) },
    },
    vertexShader,
    fragmentShader,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.copy(center);
  mesh.name = `tile-${tile.key}`;
  return mesh;
}

function disposeMesh(mesh) {
  mesh.geometry.dispose();
  mesh.material.uniforms.uSatellite.value.dispose();
  mesh.material.uniforms.uSlope.value.dispose();
  mesh.material.dispose();
}
