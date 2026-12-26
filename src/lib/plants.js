import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { bend } from './geo.js';
import { OTWAY, ALBERNAZ } from './sites.js';
import { exaggeration, lift, blankTile } from './terrain.js';
import {
  mapVertex, mapFragment, plantVertex, plantFragment, plantShadowVertex,
} from '../shaders/plants.js';

const MAP_SIZE = 1024;
const MAP_REACH = [0.34, 1.7];  // km each way
const BLOCK = 16;               // plants along the side of a block
const HIGHEST = 1.7;            // km above the ground they can be seen from
const PATCHES = 64;             // squares along the side of a map, for skipping bare ground
const REACH = [0.62, 0.75, 1, 1.5]; // how far they go on, at each level of detail

// Bushes, shrinking away far out: from there on the photograph looks just like them. (Broad clumps used to go on
// from there, and one saw the border move over the woods with us)
const RINGS = [
  { cell: 0.0027, reach: [-1, 0, 0.45, 0.80], detail: [[0.017, 4], [0.055, 3], [0.14, 2], [0.32, 1], [1e9, 0]] },
  { cell: 0.00062, reach: [-1, 0, 0.036, 0.050], grass: true },
  { cell: 0.0015, reach: [0.034, 0.048, 0.20, 0.26], grass: true },
];

const random = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
const ball = (detail) => mergeVertices(new THREE.IcosahedronGeometry(1, detail).deleteAttribute('normal').deleteAttribute('uv'));
const shape = () => ({ position: [], normal: [], spray: [], twig: [], index: [] });
const GOLDEN = 2.39996; // sunflower-seed spacing

/** The way a point of a bush faces, if the whole is lit as one dome */
const facing = (p) => new THREE.Vector3(p.x, p.y * 0.9 + 0.12, p.z).normalize();

/**
 * A twig growing out of a ball at `middle` in the direction n: a card folded along
 * its stem. The shader cuts leaves out of it.
 */
function twig(out, middle, n, depth, long, seed, spray) {
  const r = (k) => random(seed, k) - 0.5;
  const p = new THREE.Vector3();
  const stem = new THREE.Vector3(n.x + r(1) * 1.1, n.y + 0.35 + r(2) * 1.1, n.z + r(3) * 1.1).normalize();
  const side = new THREE.Vector3(r(4), r(5), r(6)).cross(stem).normalize();
  const first = out.position.length / 3;
  const tint = random(seed, 8);
  for (const [along, across] of [[0, 0], [0.5, 1], [1, 0], [0.5, -1]]) {
    p.copy(n).multiplyScalar(depth).addScaledVector(stem, long * along).addScaledVector(side, long * 0.25 * across);
    p.y *= 0.86;
    p.add(middle);
    p.y = Math.max(p.y, 0);
    out.position.push(p.x, p.y, p.z);
    const light = facing(p).multiplyScalar(0.58).addScaledVector(n, 0.50).addScaledVector(side, across * 0.22);
    light.x += r(9) * 0.35;
    light.z += r(10) * 0.35;
    light.normalize();
    out.normal.push(light.x, light.y, light.z);
    out.spray.push(spray + tint * 0.75 + (along > 0.6 ? 0.22 : -0.12));
    out.twig.push(along, across, tint);
  }
  out.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
}

/** A dark ball for twigs to grow out of */
function heart(out, sphere, middle, size, squash, seed, spray) {
  const at = sphere.attributes.position;
  const n = new THREE.Vector3();
  const p = new THREE.Vector3();
  const first = out.position.length / 3;
  for (let v = 0; v < at.count; v++) {
    n.fromBufferAttribute(at, v).normalize();
    p.copy(n).multiplyScalar(size * (1 + 0.16 * Math.sin(v * 12.9898 + seed * 4.1)));
    p.y *= squash;
    p.add(middle);
    p.y = Math.max(p.y, 0);
    out.position.push(p.x, p.y, p.z);
    // Light it mostly as a whole, a little ball by ball
    n.multiplyScalar(0.62).addScaledVector(facing(p), 0.58).normalize();
    out.normal.push(n.x, n.y, n.z);
    out.spray.push(spray);
    out.twig.push(0, 0, -1);
  }
  for (const k of sphere.index.array) out.index.push(first + k);
}

/** A bush: a dome of sprays, each a dark heart with twigs all round. Unit size, standing on y = 0. */
function bush(sprays, twigs, close) {
  const out = shape();
  const sphere = ball(0);
  const n = new THREE.Vector3();
  for (let i = 0; i < sprays; i++) {
    // Biggest in the middle
    const f = (i + 0.5) / sprays;
    const a = i * GOLDEN + 0.4 * Math.sin(i * 7.1);
    const reach = Math.sqrt(f) * 0.72;
    const middle = new THREE.Vector3(Math.cos(a) * reach, 0.60 * Math.sqrt(1 - reach * reach) + 0.07 * Math.sin(i * 5.3), Math.sin(a) * reach);
    const size = 0.34 * (1.08 - 0.3 * f) * (1 + 0.18 * Math.sin(i * 11.7));
    const tone = (i * 0.618) % 1;
    // Well inside its twigs, and no darker than leaves in shade: where it shows it mustn't look like a hole
    heart(out, sphere, middle, size * (close ? 0.54 : 0.58), 0.86, i, tone * 0.4 - 0.75);
    for (let j = 0; j < twigs; j++) {
      // All over the ball, though few underneath
      const seed = i * 71 + j;
      const up = 1 - 1.55 * ((j + 0.5) / twigs);
      n.set(Math.cos(j * GOLDEN + i), 0, Math.sin(j * GOLDEN + i)).multiplyScalar(Math.sqrt(1 - up * up)).setY(up);
      twig(out, middle, n, size * (close ? 0.38 + 0.36 * random(seed, 11) : 0.68), size * (0.62 + 0.5 * random(seed, 7)) * (close ? 0.76 : 0.9), seed, tone * 0.55);
    }
  }
  return out;
}

/** The same from further off: a single heart, and fewer, bigger twigs */
function thicket(twigs, long) {
  const out = shape();
  const middle = new THREE.Vector3(0, 0.16, 0);
  const n = new THREE.Vector3();
  heart(out, ball(twigs > 50 ? 1 : 0), middle, 0.72, 0.82, 1, -0.95);
  for (let j = 0; j < twigs; j++) {
    const up = 1 - 1.05 * ((j + 0.5) / twigs);
    n.set(Math.cos(j * GOLDEN), 0, Math.sin(j * GOLDEN)).multiplyScalar(Math.sqrt(1 - up * up)).setY(up);
    twig(out, middle, n, 0.52 + 0.24 * random(j, 11), long * (0.75 + 0.5 * random(j, 7)), j, 0.5 * random(j, 12));
  }
  return out;
}

/** The least that passes for a bush, far off or as a shadow */
function lump() {
  const out = shape();
  const sphere = ball(0);
  heart(out, sphere, new THREE.Vector3(0, 0.34, 0), 0.86, 0.72, 0, -0.62); // it has no gaps with shade in them, so it's half as bright
  return out;
}

/** A tuft of grass: blades leaning out of one spot. Unit size. */
function tuft(blades) {
  const out = shape();
  for (let i = 0; i < blades; i++) {
    const f = (i + 0.5) / blades;
    const a = i * GOLDEN;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const lean = 0.18 + 0.5 * f + 0.1 * Math.sin(i * 7.7);
    const tall = 1 - 0.45 * f + 0.12 * Math.sin(i * 5.1);
    const wide = 0.065 + 0.02 * Math.sin(i * 3.3);
    const first = out.position.length / 3;
    // Two at the foot, two halfway, one at the tip, which droops
    for (const [along, up, half] of [[0.1 * f, 0, wide], [0.1 * f, 0, -wide], [lean * 0.45, 0.62, wide * 0.8], [lean * 0.45, 0.62, -wide * 0.8], [lean, 1, 0]]) {
      out.position.push(c * along - s * half, up * tall, s * along + c * half);
      const n = new THREE.Vector3(c * 0.42, 1, s * 0.42).normalize();
      out.normal.push(n.x, n.y, n.z);
      out.spray.push((i * 0.618) % 1);
      out.twig.push(0, 0, -1);
    }
    out.index.push(first, first + 1, first + 2, first + 2, first + 1, first + 3, first + 2, first + 3, first + 4);
  }
  return out;
}

/** Bushes, trees and grass, grown wherever the photograph shows them */
export function createPlants(gpu, shared, terrain, city, level = 2) {
  const group = new THREE.Group();

  // ---- the map ----
  const grand = level > 2;
  const mapSize = grand ? MAP_SIZE * 2 : MAP_SIZE;
  const most = 1200;  // blocks drawn at once: as many as can be in reach
  const maps = MAP_REACH.map((usual) => {
    const reach = grand ? usual * 1.5 : usual;
    const t = gpu.target(mapSize, mapSize, { count: 2 });
    t.textures[1].type = THREE.UnsignedByteType;
    t.textures[1].generateMipmaps = true;
    t.textures[1].minFilter = THREE.LinearMipmapLinearFilter;
    return { reach, target: t, at: null, version: -1, view: new THREE.Vector4(0, 0, reach, 0), growth: null };
  });
  const flat = new THREE.Camera();
  const mapUniform = { value: new THREE.Vector4() };
  const from = new THREE.Vector2();   // the height each map counts from, m
  // For having the maps' shaders ready before there's anything to map
  const charts = new THREE.Group();
  charts.add(city.blankChart, blankTile(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: mapVertex, fragmentShader: mapFragment, depthTest: false, side: THREE.DoubleSide,
  })));

  /** Is any of a square of ground, so far east and south of us, on a map? */
  const coverageOf = (map, { x, z, cos, sin }) => (east, south, half) => {
    const wide = map.reach + half * (Math.abs(cos) + Math.abs(sin));
    return Math.abs(x - map.at[0] + east * cos - south * sin) < wide && Math.abs(z - map.at[1] + east * sin + south * cos) < wide;
  };

  /** Mark the squares of a map that anything could grow on: 1 for bushes, 2 for grass. And how low and high they are. */
  function findGrowth(map, covers, { x, z, cos, sin }) {
    const kinds = new Uint8Array(PATCHES * PATCHES);
    const lows = new Float32Array(PATCHES * PATCHES).fill(Infinity);
    const highs = new Float32Array(PATCHES * PATCHES).fill(-Infinity);
    const scale = PATCHES / (map.reach * 2);
    const to = (v) => THREE.MathUtils.clamp(Math.floor(v * scale), 0, PATCHES - 1);
    terrain.eachPlot(covers, (what, east, south, half, low, high) => {
      const px = x - map.at[0] + east * cos - south * sin + map.reach;
      const pz = z - map.at[1] + east * sin + south * cos + map.reach;
      const r = half * (Math.abs(cos) + Math.abs(sin));
      for (let j = to(pz - r); j <= to(pz + r); j++) {
        for (let i = to(px - r); i <= to(px + r); i++) {
          const k = j * PATCHES + i;
          kinds[k] |= what;
          lows[k] = Math.min(lows[k], low);
          highs[k] = Math.max(highs[k], high);
        }
      }
    });
    map.growth = { at: map.at, kinds, lows, highs };
  }

  /**
   * How low and how high does the ground lie where something could grow on a
   * square of it, km? null if nothing could, and false if we don't know yet
   */
  function growth(cx, cz, half, what) {
    for (const { growth: known, reach } of maps) {
      if (!known) continue;
      const scale = PATCHES / (reach * 2);
      const i0 = Math.floor((cx - half - known.at[0] + reach) * scale);
      const i1 = Math.floor((cx + half - known.at[0] + reach) * scale);
      const j0 = Math.floor((cz - half - known.at[1] + reach) * scale);
      const j1 = Math.floor((cz + half - known.at[1] + reach) * scale);
      if (i0 < 1 || j0 < 1 || i1 >= PATCHES - 1 || j1 >= PATCHES - 1) continue;
      let [low, high] = [Infinity, -Infinity];
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const k = j * PATCHES + i;
          if (!(known.kinds[k] & what)) continue;
          low = Math.min(low, known.lows[k]);
          high = Math.max(high, known.highs[k]);
        }
      }
      return low > high ? null : [low, high];
    }
    return false;
  }

  function survey(frame) {
    const { x, z } = frame.ground;
    const version = terrain.version + city.version * 1e6;
    for (const [i, map] of maps.entries()) {
      const step = (map.reach * 2) / mapSize * 32;
      const want = [Math.round(x / step) * step, Math.round(z / step) * step];
      const moved = !map.at || Math.hypot(want[0] - map.at[0], want[1] - map.at[1]) > map.reach * 0.14;
      if (moved || map.version !== version) {
        // Not every frame while tiles pour in
        if (!moved && !frame.offline && (frame.index + i * 6) % 12) { /* later */ } else {
          map.at = want;
          map.version = version;
          const height = terrain.getHeight(frame.view.dir, 0);
          mapUniform.value.set(x - want[0], z - want[1], map.reach, height);
          from.setComponent(i, height * 1000);
          const covers = coverageOf(map, frame.ground);
          terrain.survey(mapUniform, mapVertex, mapFragment, covers, (scene) => {
            gpu.renderer.setRenderTarget(map.target);
            gpu.renderer.clear();
            gpu.renderer.render(scene, flat);
          });
          city.survey(mapUniform, frame.matrix, map.reach * 1.5, (scene) => gpu.renderer.render(scene, flat));
          map.view.w = 1;
          findGrowth(map, covers, frame.ground);
        }
      }
      map.view.x = x - map.at[0];
      map.view.y = z - map.at[1];
    }
  }

  // ---- plants ----
  const common = {
    uK: shared.uK, uGround: shared.uGround, uWaveShift: shared.uWaveShift, uTime: shared.uTime,
    uFrame: shared.uFrame, uNoise: shared.uNoise, uExag: { value: 1 }, uHigh: { value: new THREE.Vector3() }, uScale: { value: 1 }, uHeath: { value: 0 }, uClearance: { value: 0 },
    uMap0: { value: maps[0].target.textures[0] }, uMap1: { value: maps[1].target.textures[0] },
    uColor0: { value: maps[0].target.textures[1] }, uColor1: { value: maps[1].target.textures[1] },
    uMapView0: { value: maps[0].view }, uMapView1: { value: maps[1].view }, uMapFrom: { value: from },
  };
  const [domes, tufts] = [[lump(), thicket(34, 0.70), thicket(96, 0.44), bush(17, 32), bush(19, 64, true)], [tuft(7), tuft(13)]].map((all) => all.map((made) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(made.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(made.normal, 3));
    g.setAttribute('aSpray', new THREE.Float32BufferAttribute(made.spray, 1));
    g.setAttribute('aTwig', new THREE.Float32BufferAttribute(made.twig, 3));
    g.setIndex(made.index);
    return g;
  }));

  const clear = { bushes: { value: new THREE.Vector3() }, grass: { value: new THREE.Vector3() } }; // yards
  const outfits = RINGS.map(({ cell, grass }) => {
    const uniforms = {
      ...common, uCell: { value: cell }, uReachIn: { value: new THREE.Vector4() }, uClear: grass ? clear.grass : clear.bushes, uPixel: shared.uPixel,
    };
    const look = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: plantVertex, fragmentShader: plantFragment, uniforms,
      defines: grass ? { BLOCK, GRASS: 1 } : { BLOCK }, side: THREE.DoubleSide,
    });
    const shadow = grass ? null : new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: plantShadowVertex, fragmentShader: 'void main() {}', uniforms, defines: { BLOCK }, colorWrite: false,
      side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4,
    });
    return { look, shadow, reach: uniforms.uReachIn.value };
  });

  // Blocks that look alike are drawn all at once, in each pass
  const crowds = new Map();
  function crowdOf(pass, ring, shape) {
    const key = `${pass} ${ring} ${shape}`;
    let crowd = crowds.get(key);
    if (!crowd) {
      const { attributes, index } = (RINGS[ring].grass ? tufts : domes)[shape];
      const geometry = new THREE.InstancedBufferGeometry();
      Object.assign(geometry.attributes, attributes);
      geometry.setIndex(index);
      geometry.boundingSphere = new THREE.Sphere(); // unused, and three would go over all the points for it
      geometry.instanceCount = 1;
      const corners = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4, false, BLOCK * BLOCK).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('aBlock', corners);
      const spans = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4, false, BLOCK * BLOCK).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('aSpan', spans);
      const mesh = new THREE.Mesh(geometry, outfits[ring][pass < 2 ? 'look' : 'shadow']);
      mesh.frustumCulled = mesh.visible = false;
      mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
      group.add(mesh);
      crowd = { pass, mesh, corners, spans, count: 0 };
      crowds.set(key, crowd);
    }
    return crowd;
  }
  // All that there is, to have it ready in time
  domes.forEach((_, shape) => crowdOf(1, 0, shape));
  tufts.forEach((_, shape) => crowdOf(1, 1, shape));
  crowdOf(2, 0, 0);

  /**
   * Which shape bushes or grass have from how far off, as [shape, span]: see aSpan in shaders/plants.js.
   * Where one takes over from another there are both
   */
  function shapesOf(ring, level) {
    const shapeAt = (d) => (ring.grass ? (d < 0.03 ? 1 : 0)
      // The coarsest have sprays too long to put right before the lens
      : Math.min(ring.detail.find(([to]) => d < to * (grand ? 3.6 : scale))[1], Math.max(level + 1, d < 0.02 ? 2 : 1)));
    const ends = ring.grass ? [0.03] : [0.02, ...ring.detail.slice(0, -1).map(([to]) => to * (grand ? 3.6 : scale))].sort((a, b) => a - b);
    const shapes = [[shapeAt(0), [-2, -1, 1e8, 1e9]]];
    for (const end of ends) {
      const next = shapeAt(end * 1.0001);
      if (next === shapes.at(-1)[0]) continue;
      shapes.at(-1)[1].splice(2, 2, end, end * 1.15);
      shapes.push([next, [end * 0.85, end, 1e8, 1e9]]);
    }
    return shapes;
  }
  const ALWAYS = [-2, -1, 1e8, 1e9];

  const pool = [];
  let blocks = [];      // those in reach, nearest first
  let scale = REACH[level];

  const sphere = new THREE.Sphere();
  return {
    group,
    charts: { scene: charts, target: maps[0].target },
    level,
    prepare(frame) {
      const { view, clearance, frustum, altitude } = frame;
      blocks = [];
      group.visible = clearance < HIGHEST && altitude < 6;
      // From higher up they thin out, having melted into the photograph first
      const { smoothstep } = THREE.MathUtils;
      common.uHigh.value.set(smoothstep(clearance, 0.8, HIGHEST), smoothstep(clearance, 0.3, 0.8), smoothstep(clearance, 0.1, 0.24));
      const more = REACH[this.level] - scale;
      scale += frame.still || frame.offline ? more : THREE.MathUtils.clamp(more, -frame.dt * 0.15, frame.dt * 0.15);
      common.uScale.value = Math.min(scale, 1);
      common.uClearance.value = clearance;
      if (group.visible) {
        survey(frame);
        common.uExag.value = exaggeration(altitude);
        const { x, z, cos, sin } = frame.ground;
        // The anchor is the lighthouse itself, when there's one about
        const { site } = frame;
        common.uHeath.value = site === OTWAY ? 1 : 0;
        clear.bushes.value.set(-x, -z, site === OTWAY ? 0.0098 : site === ALBERNAZ ? 1.2 : 0);
        clear.grass.value.set(-x, -z, site === OTWAY ? 0.0075 : site === ALBERNAZ ? 0.017 : 0);
        RINGS.forEach((ring, r) => {
          if (ring.grass && clearance > ring.reach[3] * scale) return;
          const side = ring.cell * BLOCK;
          const shapes = shapesOf(ring, this.level);
          const reach = ring.reach.map((v) => (v > 0 ? v * scale : v));
          const far = reach[3];
          outfits[r].reach.fromArray(reach);
          const i0 = Math.floor((x - far) / side);
          const i1 = Math.floor((x + far) / side);
          const j0 = Math.floor((z - far) / side);
          const j1 = Math.floor((z + far) / side);
          for (let j = j0; j <= j1; j++) {
            for (let i = i0; i <= i1; i++) {
              const bx = i * side - x;
              const bz = j * side - z;
              const cx = bx + side / 2;
              const cz = bz + side / 2;
              const away = Math.hypot(cx, cz);
              if (away - side * 0.71 > far || away + side * 0.71 < reach[0]) continue;
              const land = !frame.offline && growth(cx + x, cz + z, side / 2, ring.grass ? 2 : 1);
              if (land === null) continue;
              // In view? If we don't know how high it is, allow for a slope
              const room = ring.grass ? 0.0015 : 0.012; // for the plants themselves
              const wide = side * 0.75 + room;
              const slope = wide + Math.min(away * 0.35, 0.09);
              const low = land ? lift(land[0], common.uExag.value) - 0.003 : frame.groundHeight - slope;
              const high = land ? lift(land[1], common.uExag.value) + room : frame.groundHeight + slope;
              const tall = (high - low) / 2;
              sphere.center.set(cx * cos + cz * sin, low + tall, -cx * sin + cz * cos);
              bend(sphere.center, view.k, sphere.center);
              sphere.radius = Math.hypot(wide, tall);
              const seen = frustum.planes.every(({ normal: n, constant }) =>
                n.dot(sphere.center) + constant > -wide * Math.hypot(n.x, n.z) - tall * Math.abs(n.y));
              if (!seen && (ring.grass || away > 0.16)) continue; // out of sight, bushes still cast shadows
              const eye = Math.hypot(Math.max(0, away - side * 0.7), clearance);
              const end = Math.hypot(away + side * 0.71, clearance);
              let first = true;
              for (const [shape, span] of shapes) {
                if (end <= span[0] || eye >= span[3]) continue;
                const block = pool[blocks.length] ??= { sphere: new THREE.Sphere(), corner: [] };
                block.ring = r;
                block.shape = shape;
                block.span = span;
                block.first = first; // one is enough for the shadow
                first = false;
                block.corner = [bx, bz, i * BLOCK, j * BLOCK];
                block.sphere.copy(sphere);
                block.seen = seen;
                block.away = away;
                blocks.push(block);
              }
            }
          }
        });
        blocks.sort((a, b) => a.away - b.away);
      }
    },

    /** Draw the blocks that pass a test. Passes: 0 and 1 to look at, 2 and 3 near and far shadows */
    sift(test, pass) {
      for (const crowd of crowds.values()) crowd.mesh.visible = false;
      for (const { sphere: s, seen, ring, shape, span, first, corner, away } of blocks) {
        if ((pass > 1 && (!first || RINGS[ring].grass || away > 0.5)) || !test(s, seen)) continue;
        const crowd = crowdOf(pass, ring, pass > 1 ? 0 : shape);
        if (!crowd.mesh.visible) { crowd.mesh.visible = true; crowd.count = 0; crowd.mesh.renderOrder = away; }
        if (crowd.count >= most) continue;
        crowd.corners.array.set(corner, crowd.count * 4);
        crowd.spans.array.set(pass > 1 ? ALWAYS : span, crowd.count++ * 4);
      }
      for (const { mesh, corners, spans, count } of crowds.values()) {
        if (!mesh.visible) continue;
        mesh.geometry.instanceCount = count * BLOCK * BLOCK;
        for (const what of [corners, spans]) {
          what.addUpdateRange(0, count * 4);
          what.needsUpdate = true;
        }
      }
    },
  };
}
