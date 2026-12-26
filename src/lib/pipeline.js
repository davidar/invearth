import * as THREE from 'three';
import { EARTH_RADIUS, frameAt, bend, latLonToDirection } from './geo.js';
import { SITES } from './sites.js';
import { createGpu, createNoise } from './gpu.js';
import { blueNoise, BLUE_SIZE } from './blue-noise.js';
import { createSea } from './sea.js';
import { createWind } from './wind.js';
import { createLighthouses } from './lighthouses.js';
import { createTraffic } from './traffic.js';
import {
  cloudFragment, cloudFilterFragment, taaFragment, downsampleFragment, upsampleFragment, exposureFragment, smearFragment, finalFragment,
} from '../shaders/passes.js';
import { compositeFragment } from '../shaders/composite.js';

const { FloatType, HalfFloatType, LinearFilter, NearestFilter } = THREE;
// How hard to work, from phones to proper graphics cards
const LEVELS = [
  { shadowSize: 1024, cloudSteps: 24, cloudScale: 0.5, airSteps: 6, mirror: 0, around: 0, type: HalfFloatType },
  { shadowSize: 2048, cloudSteps: 36, cloudScale: 0.5, airSteps: 6, mirror: 9, around: 6, type: HalfFloatType },
  { shadowSize: 2048, cloudSteps: 52, cloudScale: 1, airSteps: 9, mirror: 14, around: 10, type: FloatType },
  { shadowSize: 4096, cloudSteps: 100, cloudScale: 1, airSteps: 9, mirror: 24, around: 20, type: FloatType },   // for rendering video
];
const CASCADES = [1, 6, 36];    // relative sizes
const SHADED = 420;             // km: none is larger, for further off than 400 nothing asks for shadows
const TURNS = [[0, 1], [0, 2]];   // which to draw in each frame,
const FEW = [[0], [1], [0], [2]];  // and when being thrifty
const BLOOM_LEVELS = 7;
const SITE_DIRECTIONS = SITES.map((s) => latLonToDirection(s.lat, s.lon));
const SKY_SIZE = [256, 256];
const AURORA = { pole: new THREE.Vector3(0.0531, 0.9863, 0.1562), top: 285, edge: Math.asin(0.82) }; // as in the shader

/**
 * One frame:
 *   terrain and everything standing on it -> G-buffer, sun -> shadow maps,
 *   clouds -> composite (all lighting) -> temporal filter
 *   -> bloom -> grade
 */
export function createPipeline(renderer, maps, level = 2) {
  renderer.autoClear = false;
  const gpu = createGpu(renderer);
  const { u, pass, target, draw } = gpu;
  let terrain = null;
  let parts = [];                      // things with { group, prepare(frame) }
  const land = new THREE.Scene();
  const things = new THREE.Scene();
  land.matrixWorldAutoUpdate = things.matrixWorldAutoUpdate = false;
  const camera = new THREE.PerspectiveCamera();

  // --- shared uniforms ---
  const blue = new THREE.DataTexture(blueNoise(), BLUE_SIZE, BLUE_SIZE, THREE.RedFormat);
  blue.needsUpdate = true;
  const shared = {
    uK: u(0), uAlt: u(0), uFrame: u(new THREE.Matrix3()), uSun: u(new THREE.Vector3()),
    uTime: u(0), uCamRot: u(new THREE.Matrix3()), uTan: u(new THREE.Vector2()),
    uJitter: u(new THREE.Vector2()), uResolution: u(new THREE.Vector2()), uCloudSize: u(new THREE.Vector2()), uFrameIndex: u(0),
    uPixel: u(0.001), uAirDensity: u(1), uAirAbove: u(1), uAirFar: u(1), uDusk: u(1), uStars: u(1), uCloudMap: u(maps.clouds), uCloudDrift: u(0.05), uWind: u(null), uStage: u(0), uNoise: u(createNoise(gpu)), uBlue: u(blue),
  };

  // --- shadow maps: three cascades sharing one texture ---
  let { shadowSize, cloudSteps, cloudScale, airSteps, type } = LEVELS[level];
  let thrifty = level < 2;             // spread work over frames where it won't show
  const shadowTexture = new THREE.DepthTexture(shadowSize * 2, shadowSize * 2, THREE.UnsignedIntType);
  shadowTexture.compareFunction = THREE.LessEqualCompare;
  shadowTexture.minFilter = shadowTexture.magFilter = LinearFilter;
  const shadowTarget = new THREE.WebGLRenderTarget(shadowSize * 2, shadowSize * 2, { depthTexture: shadowTexture, format: THREE.RedFormat });
  shadowTarget.scissorTest = true;
  const shadows = CASCADES.map((scale, i) => ({
    scale,
    corner: [i & 1, i >> 1],
    camera: new THREE.OrthographicCamera(),
    matrix: new THREE.Matrix4(),
    drawn: false,
  }));
  // Allocate now: the composite binds it even before the first use
  function clearShadows() {
    shadowTarget.scissor.set(0, 0, shadowSize * 2, shadowSize * 2);
    renderer.setRenderTarget(shadowTarget);
    renderer.clear();
    for (const shadow of shadows) shadow.drawn = false;
  }
  clearShadows();

  const clouds = pass(cloudFragment, {
    ...shared, uGDist: u(null), uSteps: u(cloudSteps), uNightMap: u(maps.night),
  });
  const sea = createSea(gpu, shared, level);
  const wind = createWind(gpu, shared);
  const lighthouses = createLighthouses(shared);
  const traffic = createTraffic(shared);
  const canAdd = () => type === HalfFloatType || renderer.extensions.has('EXT_float_blend'); // lights are added to a texture
  const waters = new THREE.Scene();
  waters.matrixWorldAutoUpdate = false;
  waters.add(sea.group);

  const everywhere = {
    ...shared,
    uMercator: u(maps.mercator ?? maps.marble), uMarble: u(maps.marble), uNightMap: u(maps.night),
    uHasMercator: u(maps.mercator ? 1 : 0), uAirSteps: u(airSteps), uOne: u(1),
  };
  const sky = target(...SKY_SIZE, {
    generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
  });
  const panorama = pass(compositeFragment, everywhere, { PANORAMA: 1 });
  const composite = pass(compositeFragment, {
    ...everywhere,
    uGAlbedo: u(null), uGNormal: u(null), uGDist: u(null), uSea: u(null), uSky: u(sky.texture),
    uCloudLight: u(null), uCloudDepth: u(null),
    uShadowMap: u(shadowTexture), uShadowMat: u(shadows.map((s) => s.matrix)),
    uShadowOn: u(0), uShadowBias: u(new THREE.Vector3()), uMirror: u(LEVELS[level].mirror), uAround: u(LEVELS[level].around), uAurora: u(1),
  });
  const past = {
    uPrevRigid: u(new THREE.Matrix4()), uPrevConvex: u(new THREE.Matrix4()), uPrevCamRot: u(new THREE.Matrix3()),
    uPrevAlt: u(0), uPrevK: u(0), uPrevTan: u(new THREE.Vector2()), uReset: u(1),
    uSizeBefore: u(new THREE.Vector2(1, 1)), uCloudSizeBefore: u(new THREE.Vector2(1, 1)),
  };
  const taa = pass(taaFragment, { ...shared, ...past, uCurrent: u(null), uBefore: u(null), uChance: u(new THREE.Vector3()), uHistory: u(null), uFresh: u(0) });
  const settle = pass(cloudFilterFragment, {
    ...shared, ...past, uLight: u(null), uDepth: u(null), uLightBefore: u(null), uDepthBefore: u(null),
  });
  const size = () => u(new THREE.Vector2());
  const down = pass(downsampleFragment, { uInput: u(null), uSize: size(), uFirst: u(0) });
  const up = pass(upsampleFragment, { uInput: u(null), uSize: size(), uBase: u(null) });
  const expose = pass(exposureFragment, { uDusk: shared.uDusk, uInput: u(null), uSize: size(), uPrevious: u(null), uRate: u(1), uMax: u(1), uShade: u(0), uTown: u(0), uNightMap: u(maps.night), uHere: u(new THREE.Vector2()) });
  const final = pass(finalFragment, {
    uInput: u(null), uSize: size(), uBloom: u(null), uBloomSize: size(), uAround: u(null), uAroundSize: size(), uExposure: u(null), uFade: u(1), uNight: u(1),
    ...shared, ...past, uCurrent: u(null), uShutter: u(0), uTurned: u(null), uAspect: u(1),
  });

  // Several moments blended into one, for rendering video
  const add = pass(smearFragment, { ...shared, ...past, uInput: u(null), uWeight: u(1), uCurrent: u(null), uShutter: u(0) });
  add.blending = THREE.CustomBlending;
  add.blendSrc = add.blendDst = THREE.OneFactor;
  add.transparent = true;
  let adapt = true;                    // eyes start afresh after a cut
  let adapted = 0;                     // which of the two exposures is the newest: not every frame has one, in video

  const exposures = [0, 1].map(() => target(1, 1, { type: FloatType, minFilter: NearestFilter, magFilter: NearestFilter }));
  let buffers = null;
  let last = null;                     // the last frame's, if we have others since
  let [whole, width, height] = [[0, 0], 0, 0];
  /**
   * Draw w by h pixels, in a corner of buffers for W by H. New buffers make
   * some drivers stop for a moment, but how much of them is in use may change
   * from frame to frame.
   */
  function resize(w, h, W = w, H = h) {
    if (!buffers || W !== whole[0] || H !== whole[1]) allocate(W, H);
    [width, height] = [w, h];
    const use = (t, x, y) => {
      t.viewport.set(0, 0, x, y);
      t.scissor.copy(t.viewport);
      t.scissorTest = true;
    };
    const { gbuffer, skies, seas, lit, history, downs, ups } = buffers;
    for (const t of [gbuffer, seas, ...lit, ...history]) use(t, w, h);
    for (const t of skies) use(t, Math.ceil(w * cloudScale), Math.ceil(h * cloudScale));
    for (const chain of [downs, ups]) chain.forEach((t, i) => use(t, Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
    shared.uResolution.value.set(w, h);
    shared.uCloudSize.value.set(skies[0].viewport.z, skies[0].viewport.w);
  }
  function allocate(W, H) {
    if (buffers) {
      last ??= { sky: buffers.skies[1 + (frameIndex + 1) % 2], picture: buffers.history[(frameIndex + 1) % 2], lit: buffers.lit[frameIndex % 2] };
      for (const b of buffers.all) if (!Object.values(last).includes(b)) b.dispose();
    }
    whole = [W, H];
    const sharp = { minFilter: NearestFilter, magFilter: NearestFilter };
    const gbuffer = target(W, H, { count: 3, depthBuffer: true, ...sharp });
    gbuffer.textures[0].type = THREE.UnsignedByteType;
    gbuffer.textures[2].type = FloatType;
    gbuffer.textures[2].format = THREE.RedFormat;
    const skies = [0, 1, 2].map(() => { // as marched, and settled, now and before
      const t = target(Math.ceil(W * cloudScale), Math.ceil(H * cloudScale), { count: 2 });
      Object.assign(t.textures[1], sharp);
      return t;
    });
    const seas = target(W, H, { type, depthBuffer: true, ...sharp });
    const lit = [target(W, H, { type, ...sharp }), target(W, H, { type, ...sharp })]; // now and before
    const history = [target(W, H), target(W, H)];
    const downs = [];
    const ups = [];
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      const size = [Math.max(2, W >> (i + 1)), Math.max(2, H >> (i + 1))];
      downs.push(target(...size));
      if (i < BLOOM_LEVELS - 1) ups.push(target(...size));
    }
    buffers = { gbuffer, skies, seas, lit, history, downs, ups, all: [gbuffer, ...skies, seas, ...lit, ...history, ...downs, ...ups] };
  }

  // --- per-frame state ---
  let frameIndex = 0;
  let previous = null;
  const hidden = new THREE.MeshBasicMaterial({ visible: false });
  const rotation = new THREE.Matrix4();
  const earthToLocal = new THREE.Matrix4();
  const frustum = new THREE.Frustum();
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const away = new THREE.Vector3();

  function halton(i, b) {
    let f = 1;
    let r = 0;
    while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); }
    return r;
  }

  /** Swap materials */
  function wear(outfit) {
    things.traverse((mesh) => {
      const material = mesh.userData[outfit];
      if (material !== undefined) mesh.material = material ?? hidden;
    });
  }
  /**
   * Of the things that know how big they are, show those that pass a test.
   * Passes: 0 and 1 to look at, far and near; 2 and 3 for near and far shadows
   */
  function sift(test, pass) {
    for (const part of parts) {
      if (part.sift) { part.sift(test, pass); continue; }
      for (const mesh of part.group.children) if (mesh.userData.sphere) mesh.visible = mesh.userData.on && test(mesh.userData.sphere, mesh.userData.seen);
    }
  }

  function renderShadows(frame, blend) {
    const { view, forward } = frame;
    const sunLocal = frame.sunLocal.clone();
    if (blend) {
      // Every moment sees another point of the sun's disc, so shadows soften with distance
      const [i, n] = blend;
      const [angle, off] = [i * 2.39996, 0.00465 * Math.sqrt((i + 0.5) / n)];
      const side = new THREE.Vector3(1, 0, 0).cross(sunLocal).normalize();
      const other = side.clone().cross(sunLocal);
      sunLocal.addScaledVector(side, Math.cos(angle) * off).addScaledVector(other, Math.sin(angle) * off).normalize();
    }
    const on = view.altitude < 160 && sunLocal.y > -0.05;
    composite.uniforms.uShadowOn.value = on ? 1 : 0;
    if (!on || frame.still || frame.offline) for (const shadow of shadows) shadow.drawn = false;
    if (!on) return;
    const nearest = 0.22 + 1.2 * frame.clearance;
    const sizes = CASCADES.map((scale) => Math.min(nearest * scale, SHADED));
    composite.uniforms.uShadowBias.value.fromArray(sizes).multiplyScalar((2 / shadowSize) * 2.2);
    land.overrideMaterial = terrain.shadowMaterial;
    const flat = new THREE.Vector3(forward.x, 0, forward.z);
    const turns = thrifty ? FEW : TURNS;
    for (const [i, shadow] of shadows.entries()) {
      const { scale, corner, camera: eye, matrix } = shadow;
      if (shadow.drawn && !turns[frameIndex % turns.length].includes(i)) {
        matrix.multiply(past.uPrevRigid.value); // the ground has moved under us since
        continue;
      }
      shadow.drawn = true;
      const radius = sizes[i];
      const center = flat.clone().multiplyScalar(radius * 0.72);
      center.y = 0.5 * center.lengthSq() * view.k + frame.groundHeight; // follow the bend of the ground
      // In the hollow world the ground climbs towards the sun, and further on it's in the way: a band of shadow across a
      // continent. So look for what casts them no further than half way there
      const tall = Math.max(Math.min(radius * 3, Math.max(radius * 1.2, EARTH_RADIUS * sunLocal.y)), 14);
      eye.position.copy(center).addScaledVector(sunLocal, tall);
      const steep = Math.abs(sunLocal.y) > 0.99;
      eye.up.set(steep ? 1 : 0, steep ? 0 : 1, 0);
      eye.lookAt(center);
      eye.updateMatrixWorld();
      // Move in whole texels against the ground, or edges crawl as we fly
      const step = (radius * 2) / shadowSize;
      const pin = frame.anchor.clone().applyMatrix4(eye.matrixWorldInverse);
      const dx = pin.x - Math.floor(pin.x / step) * step;
      const dy = pin.y - Math.floor(pin.y / step) * step;
      eye.left = -radius + dx;
      eye.right = radius + dx;
      eye.bottom = -radius + dy;
      eye.top = radius + dy;
      eye.near = 0;
      eye.far = tall * 2;
      eye.updateProjectionMatrix();
      matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
        .multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);
      // A shadow reaches down to the lowest ground there is. Does any of it fall on what's in view, now or in a moment?
      const lowest = Math.min(0, 0.5 * view.k * (radius * 1.8) ** 2) - 0.05;
      const falls = (from, size) => {
        const long = Math.min(tall * 2, Math.max(0, from.y + size - lowest) / Math.max(sunLocal.y, 1e-3));
        return frustum.planes.every(({ normal, constant }) =>
          normal.dot(from) + constant + Math.max(0, -normal.dot(sunLocal)) * long > -size - radius * 0.1);
      };
      terrain.prepareShadow(center, sunLocal, radius, tall, falls, scale > 1 ? step * 2.5 : 0, thrifty ? step * 0.2 : 0);
      shadowTarget.viewport.set(corner[0] * shadowSize, corner[1] * shadowSize, shadowSize, shadowSize);
      shadowTarget.scissor.copy(shadowTarget.viewport);
      renderer.setRenderTarget(shadowTarget);
      renderer.clear();
      renderer.render(land, eye);
      if (scale < 30) {
        wear('shadow');
        sift((s) => {
          if (s.radius > 1) return true;
          const d = away.subVectors(s.center, center);
          const along = d.dot(sunLocal);
          return Math.sqrt(Math.max(0, d.lengthSq() - along * along)) < radius * 1.45 + s.radius && falls(s.center, s.radius);
        }, scale > 1 ? 3 : 2);
        renderer.render(things, eye);
      }
    }
    land.overrideMaterial = null;
    terrain.restore();
  }

  // One depth buffer can't span a railing and a continent. Draw what's beyond
  // `split` first, then start the depth afresh for what's nearer.
  const ahead = new THREE.Vector3();
  function renderWorld() {
    const { near, far, position } = camera;
    const split = near * 1200;
    // It's a matter of depth, not of distance: they differ towards the sides
    camera.getWorldDirection(ahead);
    const depth = (p) => (p.x - position.x) * ahead.x + (p.y - position.y) * ahead.y + (p.z - position.z) * ahead.z;
    if (split < 300) {
      range(split * 0.99, far);
      terrain.only((tile) => depth(tile.bent) + tile.radius > split * 0.99);
      sift((s, seen) => seen && depth(s.center) + s.radius > split * 0.99, 0);
      renderer.render(land, camera);
      renderer.render(things, camera);
      renderer.clearDepth();
      range(near, split);
      terrain.only((tile) => depth(tile.bent) - tile.radius < split);
    }
    sift((s, seen) => seen && (split >= 300 || depth(s.center) - s.radius < split), 1);
    renderer.render(land, camera);
    renderer.render(things, camera);
    range(near, far);
    terrain.restore();
  }
  function range(near, far) {
    const e = camera.projectionMatrix.elements;
    e[10] = -(far + near) / (far - near);
    e[14] = (-2 * far * near) / (far - near);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }

  // Somewhere fixed to the ground, to pin patterns to
  const anchorDir = new THREE.Vector3(0, 0, 0);
  function placeAnchor(view, frame) {
    const near = SITE_DIRECTIONS.findIndex((d) => d.angleTo(view.dir) * EARTH_RADIUS < 300);
    frame.site = SITES[near] ?? null;
    if (near >= 0) anchorDir.copy(SITE_DIRECTIONS[near]);
    else if (anchorDir.angleTo(view.dir) * EARTH_RADIUS > 300 || anchorDir.lengthSq() < 0.5) anchorDir.copy(view.dir);
    const p = frame.anchor.copy(anchorDir).multiplyScalar(EARTH_RADIUS).applyMatrix4(frame.matrix);
    bend(p, view.k, p);
    // The camera on a flat map centred there, and how the map is turned
    const axes = frameAt(anchorDir).elements;
    const flat = (d) => {
      const e = d.x * axes[0] + d.y * axes[1] + d.z * axes[2];
      const s = d.x * axes[8] + d.y * axes[9] + d.z * axes[10];
      const rho = Math.hypot(e, s);
      const f = rho > 1e-12 ? (Math.atan2(rho, d.dot(anchorDir)) / rho) * EARTH_RADIUS : EARTH_RADIUS;
      return [e * f, s * f];
    };
    const [x, z] = flat(view.dir);
    const east = new THREE.Vector3().setFromMatrixColumn(rotation, 0);
    const [ex, ez] = flat(view.dir.clone().addScaledVector(east, 1e-4).normalize());
    const len = Math.hypot(ex - x, ez - z);
    frame.ground = { x, z, cos: (ex - x) / len, sin: (ez - z) / len };
  }

  /** How this frame's view relates to the last one's */
  function compare(view, cut) {
    const { k } = view;
    // While it's whole, one way or the other, the world just rolls about its
    // centre, so reprojection is one rigid transform, worked out here in double
    // precision. Half open it only does so nearby, as if it weren't bent.
    if (previous) {
      const roll = previous.rotation.clone().transpose().multiply(rotation);
      const s = k > 0 ? 1 : -1;
      if (s > 0) { // the hollow world is the mirror image, up for down
        const mirror = new THREE.Matrix4().makeScale(1, -1, 1);
        roll.premultiply(mirror).multiply(mirror);
      }
      const c = 1 / k;
      past.uPrevRigid.value.makeTranslation(0, c, 0).multiply(roll).multiply(m4.makeTranslation(0, -c, 0));
      const shift = view.dir.clone().sub(previous.dir).multiplyScalar(EARTH_RADIUS);
      past.uPrevConvex.value.copy(previous.rotation).transpose()
        .multiply(m4.makeTranslation(shift)).multiply(rotation);
      if (Math.abs(Math.abs(k * EARTH_RADIUS) - 1) > 1e-6) past.uPrevRigid.value.copy(past.uPrevConvex.value);
      past.uPrevCamRot.value.copy(previous.camRot);
      past.uPrevAlt.value = previous.alt;
      past.uPrevK.value = previous.k;
      past.uPrevTan.value.copy(previous.tan);
      past.uSizeBefore.value.copy(previous.size);
      past.uCloudSizeBefore.value.copy(previous.cloudSize);
    }
    if (!previous || cut) past.uReset.value = 1;
  }

  function render(view, { time, dt, fade = 1, dusk = 1, star = 1, cut = false, offline = false, blend = null, filming = false, groundHeight = 0, outWidth, outHeight }) {
    frameIndex++;
    const { k } = view;
    const aspect = width / height;

    // Frame below the camera
    frameAt(view.dir, rotation);
    earthToLocal.copy(rotation).transpose()
      .multiply(m4.makeTranslation(view.dir.clone().multiplyScalar(-EARTH_RADIUS)));
    view.quaternion(quat);
    camera.position.set(0, view.altitude, 0);
    camera.quaternion.copy(quat);
    camera.fov = view.opening(aspect);
    camera.aspect = aspect;
    const clearance = Math.max(view.altitude - groundHeight, 0.0015);
    camera.near = Math.min(clearance * 0.2, 100);
    camera.far = 4 * EARTH_RADIUS + view.altitude;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const frame = {
      view, k, frustum, camera, time, dt, star, offline, thrifty, index: frameIndex, clearance, groundHeight, altitude: view.altitude, terrain,
      matrix: earthToLocal, still: cut || !previous,
      sunLocal: view.sun.clone().applyMatrix4(m4.copy(rotation).transpose()),
      forward: new THREE.Vector3(0, 0, -1).applyQuaternion(quat),
      anchor: new THREE.Vector3(),
    };
    placeAnchor(view, frame);
    sea.locate(frame);
    shared.uFrame.value.setFromMatrix4(rotation);
    shared.uTime.value = time % 3600;
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    shared.uPixel.value = (2 * tan) / height; // its angle
    terrain.prepare(frame);
    for (const part of parts) part.prepare(frame);

    const j = blend ? blend[0] + 1 : (frameIndex % 16) + 1;
    const jx = (halton(j, 2) * 2 - 1) / width;
    const jy = (halton(j, 3) * 2 - 1) / height;
    camera.projectionMatrix.elements[8] -= jx;
    camera.projectionMatrix.elements[9] -= jy;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

    shared.uK.value = k;
    shared.uAlt.value = view.altitude;
    shared.uFrame.value.setFromMatrix4(rotation);
    shared.uSun.value.copy(view.sun);
    shared.uTime.value = time % 3600;
    shared.uCamRot.value.setFromMatrix4(m4.makeRotationFromQuaternion(quat));
    shared.uTan.value.set(tan * aspect, tan);
    shared.uJitter.value.set(jx, jy);
    shared.uFrameIndex.value = frameIndex;
    compare(view, cut);

    // Geometry
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(buffers.gbuffer);
    renderer.clear();
    wear('look');
    renderWorld();
    renderShadows(frame, blend);
    sea.update(frame, terrain.isWet(8));
    if (shared.uSeaOn.value) {
      renderer.setRenderTarget(buffers.seas);
      renderer.clear();
      range(Math.min(camera.near, 0.02), 60);
      renderer.render(waters, camera);
      range(camera.near, camera.far);
    }

    const [albedo, normal, dist] = buffers.gbuffer.textures;
    clouds.uniforms.uGDist.value = dist;
    const [marched, ...settled] = buffers.skies;
    draw(clouds, marched);
    const [skyBefore, skyNow] = [last?.sky ?? settled[frameIndex & 1], settled[1 - (frameIndex & 1)]];
    [settle.uniforms.uLight.value, settle.uniforms.uDepth.value] = marched.textures;
    [settle.uniforms.uLightBefore.value, settle.uniforms.uDepthBefore.value] = skyBefore.textures;
    draw(settle, skyNow);

    shared.uDusk.value = dusk;
    // The hollow world gets thinner air: the real thing would hide too much
    // Thin air shows the land through it: from space, and across the hollow world
    const { lerp, smoothstep } = THREE.MathUtils;
    const high = smoothstep(Math.log10(view.altitude), 1.3, 3);
    shared.uAirDensity.value = lerp(lerp(0.78, 0.36, high), lerp(0.42, 0.24, high), smoothstep(view.bend, -0.6, 0.6));
    // Near the ground the air around us stays thick, so that the sky is blue. What's thin there is the air further off,
    // or haze would draw the old horizon on the world as it closes, and hide the land that climbs behind it
    shared.uAirFar.value = lerp(1, 0.26, smoothstep(view.bend, 0, 0.15) * (1 - high));
    // When the sun is low here, the day overhead outshines our own sky by far
    shared.uAirAbove.value = lerp(1, lerp(0.22, 1, smoothstep(view.sunAltitude, 8, 35)), smoothstep(view.bend, 0.1, 0.8) * (1 - high));
    // The day sky drowns the stars, unless we're above it. The last of the sky, as the world closes, is full of them.
    shared.uStars.value = Math.max(1 - smoothstep(view.sunAltitude, -16, -4), smoothstep(view.altitude, 30, 120),
      6 * smoothstep(view.bend, 0.35, 0.8));
    wind.update(time, offline || frame.still);
    draw(panorama, sky);

    const cu = composite.uniforms;
    cu.uGAlbedo.value = albedo;
    cu.uGNormal.value = normal;
    cu.uGDist.value = dist;
    cu.uSea.value = buffers.seas.texture;
    [cu.uCloudLight.value, cu.uCloudDepth.value] = skyNow.textures;
    // On a round world the aurora is mostly below the horizon
    const round = Math.max(-k, 1e-9);
    const sees = (Math.acos(1 / (1 + view.altitude * round)) + Math.acos(1 / (1 + AURORA.top * round))) / round;
    const off = EARTH_RADIUS * (AURORA.edge - Math.asin(Math.min(1, Math.abs(view.dir.dot(AURORA.pole)))));
    cu.uAurora.value = off < sees ? 1 : 0;
    const lit = buffers.lit[frameIndex % 2];
    draw(composite, lit);
    if (canAdd()) {
      traffic.uniforms.uGDist.value = dist;
      traffic.uniforms.uCloudLight.value = skyNow.textures[0];
      renderer.render(traffic.lights, camera);
    }

    const tu = taa.uniforms;
    const [old, write] = [last?.picture ?? buffers.history[frameIndex & 1], buffers.history[1 - (frameIndex & 1)]];
    tu.uCurrent.value = lit.texture;
    tu.uBefore.value = (last?.lit ?? buffers.lit[1 - frameIndex % 2]).texture;
    tu.uHistory.value = old.texture;
    tu.uFresh.value = blend ? 0.3 : 0;
    if (!composite.uniforms.uMirror.value) tu.uChance.value.set(0, 0, 0);
    else if (blend) tu.uChance.value.set(0, 0.98, 0.7);
    else tu.uChance.value.set(0.9, 0.85, 0.45);
    draw(taa, write);
    last?.sky.dispose();
    last?.picture.dispose();
    last?.lit.dispose();
    last = null;
    const afresh = past.uReset.value === 1, since = previous ? time - previous.time : 0;
    adapt ||= afresh;
    past.uReset.value = 0;
    previous = {
      time, dir: view.dir.clone(), rotation: rotation.clone(), camRot: shared.uCamRot.value.clone(),
      alt: view.altitude, k, tan: shared.uTan.value.clone(),
      size: shared.uResolution.value.clone(), cloudSize: shared.uCloudSize.value.clone(),
    };

    let seen = write;
    if (blend) {
      const [i, n, apart = since] = blend;
      if (!buffers.sum) buffers.all.push(buffers.sum = target(width, height));
      add.uniforms.uInput.value = seen.texture;
      add.uniforms.uWeight.value = 1 / n;
      add.uniforms.uCurrent.value = lit.texture;
      add.uniforms.uShutter.value = afresh || since <= 0 ? 0 : Math.min(apart / since, 1);
      renderer.setRenderTarget(buffers.sum);
      renderer.setClearColor(0x000000, 0);
      if (i === 0) renderer.clear();
      draw(add, buffers.sum);
      if (i < n - 1) return;
      seen = buffers.sum;
      dt *= n;
    }

    // Bloom
    const read = (material, from, name = 'uInput', part = 'uSize') => {
      material.uniforms[name].value = from.texture;
      material.uniforms[part].value.set(from.viewport.z, from.viewport.w);
    };
    let input = seen;
    buffers.downs.forEach((level, i) => {
      read(down, input);
      down.uniforms.uFirst.value = i === 0 ? 1 : 0;
      draw(down, level);
      input = level;
    });
    for (let i = BLOOM_LEVELS - 2; i >= 0; i--) {
      read(up, input);
      up.uniforms.uBase.value = buffers.downs[i].texture;
      draw(up, buffers.ups[i]);
      input = buffers.ups[i];
    }

    // Exposure
    const eRead = exposures[adapted], eWrite = exposures[adapted = 1 - adapted];
    read(expose, buffers.downs[4]);
    expose.uniforms.uPrevious.value = eRead.texture;
    expose.uniforms.uRate.value = adapt ? 1 : 1 - Math.exp(-dt * 1.2);
    adapt = false;
    // Eyes open wide only where it's night. A black sky doesn't count.
    const day = lerp(smoothstep(view.sunAltitude, -14, 8), 0.8, smoothstep(view.altitude, 200, 2500));
    expose.uniforms.uMax.value = lerp(1.7, 0.62, day);
    expose.uniforms.uShade.value = smoothstep(day, 0.8, 1) * (1 - smoothstep(view.altitude, 60, 200));
    expose.uniforms.uTown.value = (1 - smoothstep(view.sunAltitude, -9, -2)) * (1 - smoothstep(view.altitude, 60, 300));
    expose.uniforms.uHere.value.set(0.5 + Math.atan2(-view.dir.z, view.dir.x) / (2 * Math.PI), 0.5 + Math.asin(view.dir.y) / Math.PI);
    draw(expose, eWrite);

    const fu = final.uniforms;
    read(final, seen);
    read(final, input, 'uBloom', 'uBloomSize');
    read(final, buffers.ups[3], 'uAround', 'uAroundSize');
    fu.uExposure.value = eWrite.texture;
    fu.uFade.value = fade;
    fu.uNight.value = 1 - smoothstep(day, 0.8, 1);
    fu.uAspect.value = aspect;
    fu.uCurrent.value = lit.texture;
    fu.uShutter.value = afresh || blend ? 0 : 0.5;     // in video every moment has been smeared already
    fu.uTurned.value = (filming ? past.uPrevCamRot : shared.uCamRot).value;
    renderer.setRenderTarget(null);
    renderer.setViewport(0, 0, outWidth, outHeight);
    draw(final, null);
  }

  return {
    resize,
    render,
    shared,
    gpu,
    /** What to draw: the terrain, and things standing on it */
    use(ground, others = []) {
      terrain = ground;
      parts = [lighthouses, traffic, ...others];
      terrain.home = land;
      for (const part of parts) things.add(part.group);
      // Compile everything now, or the film would falter where each thing first
      // appears. For a texture, any texture: shaders for the screen are different
      renderer.setRenderTarget(shadowTarget);
      for (const outfit of ['look', 'shadow']) { wear(outfit); renderer.compile(things, camera); }
      renderer.compile(waters, camera);
      renderer.compile(ground.blank, camera);
      for (const { charts } of parts) if (charts) renderer.compile(charts.scene, camera);
      sea.rehearse();
      // Three asks a few things about each before its first use, and has to wait for the answers
      for (const program of renderer.info.programs) program.getUniforms();
      things.traverse(({ geometry }) => geometry?.computeBoundingSphere()); // it wants these for sorting
    },
    /**
     * Some drivers leave much of the work until a shader first draws, and the film
     * would falter all the same. So have each draw a speck, into the kind of
     * texture that it's for, before anybody looks.
     */
    rehearse() {
      const size = [width, height];
      resize(4, 4, ...whole);
      const draw = (scene, target) => {
        const before = [];
        scene.traverse((thing) => {
          before.push([thing, thing.visible, thing.frustumCulled]);
          thing.visible = true;
          thing.frustumCulled = false;
        });
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
        for (const [thing, visible, frustumCulled] of before) Object.assign(thing, { visible, frustumCulled });
      };
      shadowTarget.viewport.set(0, 0, 4, 4);
      shadowTarget.scissor.copy(shadowTarget.viewport);
      wear('look');
      draw(things, buffers.gbuffer);
      draw(waters, buffers.seas);
      wear('shadow');
      draw(things, shadowTarget);
      draw(terrain.blank, shadowTarget);
      for (const { charts } of parts) if (charts) draw(charts.scene, charts.target);
      resize(...size, ...whole);
    },
    set level(value) {
      const next = LEVELS[value];
      thrifty = value < 2;
      sea.level = value;
      clouds.uniforms.uSteps.value = next.cloudSteps;
      everywhere.uAirSteps.value = next.airSteps;
      composite.uniforms.uMirror.value = next.mirror;
      composite.uniforms.uAround.value = next.around;
      if (next.cloudScale !== cloudScale) {
        ({ cloudScale, type } = next);
        allocate(...whole);
        resize(width, height, ...whole);
      }
      if (next.shadowSize === shadowSize) return;
      ({ shadowSize } = next);
      shadowTarget.setSize(shadowSize * 2, shadowSize * 2);
      clearShadows();
    },
    get size() { return [width, height]; },
    get buffers() { return buffers; },
  };
}
