import * as THREE from 'three';
import { EARTH_RADIUS, frameAt } from './geo.js';
import {
  fullscreenVertex, noiseFragment, cloudFragment, compositeFragment, taaFragment,
  downsampleFragment, upsampleFragment, exposureFragment, finalFragment,
} from '../shaders/passes.js';

const { HalfFloatType, FloatType, LinearFilter, NearestFilter } = THREE;
const NOISE_SIZE = 128;
const SHADOW_SIZE = 2048;
const BLOOM_LEVELS = 7;
const WAVE_PERIOD = 8; // km; matches swell() in the composite shader

/**
 * One frame:
 *   terrain -> G-buffer, sun -> shadow maps, clouds (half size)
 *   -> composite (all lighting) -> temporal filter -> bloom -> grade
 */
export function createPipeline(renderer, terrain, maps) {
  renderer.autoClear = false;
  const screen = new THREE.Scene();
  const screenCamera = new THREE.Camera();
  const triangle = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position',
    new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)));
  triangle.frustumCulled = false;
  screen.add(triangle);

  const world = new THREE.Scene();
  world.add(terrain.group);
  world.matrixWorldAutoUpdate = false;
  const camera = new THREE.PerspectiveCamera();

  function pass(fragmentShader, uniforms) {
    return new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: fullscreenVertex, fragmentShader, uniforms,
      depthTest: false, depthWrite: false, toneMapped: false,
    });
  }
  function draw(material, target, layer = 0) {
    triangle.material = material;
    renderer.setRenderTarget(target, layer);
    renderer.render(screen, screenCamera);
  }
  const u = (value) => ({ value });
  const target = (w, h, options = {}) => new THREE.WebGLRenderTarget(w, h, {
    type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter,
    depthBuffer: false, generateMipmaps: false, ...options,
  });

  // --- noise volume ---
  const noise = new THREE.WebGL3DRenderTarget(NOISE_SIZE, NOISE_SIZE, NOISE_SIZE, {
    depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter,
  });
  for (const axis of ['wrapS', 'wrapT', 'wrapR']) noise.texture[axis] = THREE.RepeatWrapping;
  const noisePass = pass(noiseFragment, { uSlice: u(0) });
  for (let i = 0; i < NOISE_SIZE; i++) {
    noisePass.uniforms.uSlice.value = (i + 0.5) / NOISE_SIZE;
    draw(noisePass, noise, i);
  }
  noisePass.dispose();

  // --- shared uniforms ---
  const shared = {
    uK: u(0), uAlt: u(0), uFrame: u(new THREE.Matrix3()), uSun: u(new THREE.Vector3()),
    uTime: u(0), uCamRot: u(new THREE.Matrix3()), uTan: u(new THREE.Vector2()),
    uJitter: u(new THREE.Vector2()), uResolution: u(new THREE.Vector2()), uFrameIndex: u(0),
    uCloudMap: u(maps.clouds), uCloudDrift: u(0.05), uNoise: u(noise.texture),
  };

  // --- shadow maps ---
  const shadows = [0, 1].map(() => {
    const depthTexture = new THREE.DepthTexture(SHADOW_SIZE, SHADOW_SIZE, THREE.UnsignedIntType);
    depthTexture.compareFunction = THREE.LessEqualCompare;
    depthTexture.minFilter = depthTexture.magFilter = LinearFilter;
    return {
      camera: new THREE.OrthographicCamera(),
      matrix: new THREE.Matrix4(),
      target: new THREE.WebGLRenderTarget(SHADOW_SIZE, SHADOW_SIZE, { depthTexture }),
    };
  });

  // Allocate them now: the composite binds them even before the first use
  for (const s of shadows) {
    renderer.setRenderTarget(s.target);
    renderer.clear();
  }

  const clouds = pass(cloudFragment, { ...shared, uGDist: u(null), uResolution: u(new THREE.Vector2()) });
  const composite = pass(compositeFragment, {
    ...shared,
    uGAlbedo: u(null), uGNormal: u(null), uGDist: u(null), uCloudLight: u(null), uCloudDepth: u(null),
    uMercator: u(maps.mercator ?? maps.marble), uMarble: u(maps.marble), uNightMap: u(maps.night),
    uHasMercator: u(maps.mercator ? 1 : 0),
    uShadow0: u(shadows[0].target.depthTexture), uShadow1: u(shadows[1].target.depthTexture),
    uShadowMat0: u(shadows[0].matrix), uShadowMat1: u(shadows[1].matrix), uShadowOn: u(0), uShadowBias: u(new THREE.Vector2()),
    uAirDensity: u(1), uNoiseOrigin: u(new THREE.Vector3()), uStars: u(1),
  });
  const taa = pass(taaFragment, {
    ...shared, uCurrent: u(null), uHistory: u(null), uPrevRigid: u(new THREE.Matrix4()),
    uPrevCamRot: u(new THREE.Matrix3()), uPrevAlt: u(0), uPrevK: u(0),
    uPrevTan: u(new THREE.Vector2()), uReset: u(1),
  });
  const down = pass(downsampleFragment, { uInput: u(null), uFirst: u(0) });
  const up = pass(upsampleFragment, { uInput: u(null), uBase: u(null) });
  const expose = pass(exposureFragment, { uInput: u(null), uPrevious: u(null), uRate: u(1), uMax: u(1) });
  const final = pass(finalFragment, {
    uInput: u(null), uBloom: u(null), uExposure: u(null), uFade: u(1),
    uFrameIndex: shared.uFrameIndex, uAspect: u(1),
  });

  const exposures = [0, 1].map(() => target(1, 1, { type: FloatType, minFilter: NearestFilter, magFilter: NearestFilter }));
  let buffers = null;
  let width = 0;
  let height = 0;

  function resize(w, h) {
    if (w === width && h === height) return;
    width = w;
    height = h;
    buffers?.all.forEach((b) => b.dispose());
    const gbuffer = target(w, h, {
      count: 3, depthBuffer: true, minFilter: NearestFilter, magFilter: NearestFilter,
    });
    gbuffer.textures[0].type = THREE.UnsignedByteType;
    gbuffer.textures[2].type = FloatType;
    gbuffer.textures[2].format = THREE.RedFormat;
    const cw = Math.ceil(w / 2);
    const ch = Math.ceil(h / 2);
    const cloud = target(cw, ch, { count: 2 });
    cloud.textures[1].minFilter = cloud.textures[1].magFilter = NearestFilter;
    const lit = target(w, h, { type: FloatType, minFilter: NearestFilter, magFilter: NearestFilter });
    const history = [target(w, h), target(w, h)];
    const downs = [];
    const ups = [];
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      const size = [Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))];
      downs.push(target(...size));
      if (i < BLOOM_LEVELS - 1) ups.push(target(...size));
    }
    buffers = { gbuffer, cloud, lit, history, downs, ups, all: [gbuffer, cloud, lit, ...history, ...downs, ...ups] };
    shared.uResolution.value.set(w, h);
    clouds.uniforms.uResolution.value.set(cw, ch);
    taa.uniforms.uReset.value = 1;
  }

  // --- per-frame state ---
  let frameIndex = 0;
  let previous = null;
  const rotation = new THREE.Matrix4();
  const earthToLocal = new THREE.Matrix4();
  const frustum = new THREE.Frustum();
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();

  function halton(i, b) {
    let f = 1;
    let r = 0;
    while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); }
    return r;
  }

  function renderShadows(view, sunLocal, forward) {
    const on = view.altitude < 160 && sunLocal.y > -0.05;
    composite.uniforms.uShadowOn.value = on ? 1 : 0;
    if (!on) return;
    world.overrideMaterial = terrain.shadowMaterial;
    const near = 9 + view.altitude * 0.9;
    composite.uniforms.uShadowBias.value.set(1, 6).multiplyScalar((near * 2 * 2.5) / SHADOW_SIZE);
    [near, near * 6].forEach((radius, i) => {
      const s = shadows[i];
      const center = new THREE.Vector3(forward.x, 0, forward.z).multiplyScalar(radius * 0.72);
      const flat = center.length();
      center.y = 0.5 * flat * flat * view.k; // follow the bend of the ground
      s.camera.position.copy(center).addScaledVector(sunLocal, radius * 3);
      s.camera.up.set(Math.abs(sunLocal.y) > 0.99 ? 1 : 0, Math.abs(sunLocal.y) > 0.99 ? 0 : 1, 0);
      s.camera.lookAt(center);
      s.camera.left = s.camera.bottom = -radius;
      s.camera.right = s.camera.top = radius;
      s.camera.near = 0;
      s.camera.far = radius * 6;
      s.camera.updateProjectionMatrix();
      s.camera.updateMatrixWorld();
      s.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
        .multiply(s.camera.projectionMatrix).multiply(s.camera.matrixWorldInverse);
      terrain.prepareShadow(center, sunLocal, radius);
      renderer.setRenderTarget(s.target);
      renderer.clear();
      renderer.render(world, s.camera);
    });
    world.overrideMaterial = null;
    terrain.restore();
  }

  function render(view, { time, dt, fade = 1, cut = false, groundHeight = 0, outWidth, outHeight }) {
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
    camera.fov = view.fov;
    camera.aspect = aspect;
    camera.near = THREE.MathUtils.clamp((view.altitude - groundHeight) * 0.2, 0.04, 100);
    camera.far = 4 * EARTH_RADIUS + view.altitude;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    terrain.prepare(frustum, k, earthToLocal);

    const j = (frameIndex % 16) + 1;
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
    const tan = Math.tan(THREE.MathUtils.degToRad(view.fov / 2));
    shared.uTan.value.set(tan * aspect, tan);
    shared.uJitter.value.set(jx, jy);
    shared.uFrameIndex.value = frameIndex;
    composite.uniforms.uNoiseOrigin.value.copy(view.dir).multiplyScalar(EARTH_RADIUS);
    for (const c of ['x', 'y', 'z']) composite.uniforms.uNoiseOrigin.value[c] %= WAVE_PERIOD;

    const sunLocal = view.sun.clone().applyMatrix4(m4.copy(rotation).transpose());
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(quat);

    // Geometry
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(buffers.gbuffer);
    renderer.clear();
    renderer.render(world, camera);
    renderShadows(view, sunLocal, forward);

    const [albedo, normal, dist] = buffers.gbuffer.textures;
    clouds.uniforms.uGDist.value = dist;
    draw(clouds, buffers.cloud);

    const cu = composite.uniforms;
    cu.uGAlbedo.value = albedo;
    cu.uGNormal.value = normal;
    cu.uGDist.value = dist;
    cu.uCloudLight.value = buffers.cloud.textures[0];
    cu.uCloudDepth.value = buffers.cloud.textures[1];
    // The hollow world gets thinner air: the real thing would hide too much
    cu.uAirDensity.value = THREE.MathUtils.lerp(1, 0.42, THREE.MathUtils.smoothstep(view.bend, -0.6, 0.6));
    // The day sky drowns the stars, unless we're above it
    cu.uStars.value = Math.max(1 - THREE.MathUtils.smoothstep(view.sunAltitude, -16, -4),
      THREE.MathUtils.smoothstep(view.altitude, 30, 120));
    draw(composite, buffers.lit);

    // Temporal filter. Between two frames of constant curvature the world just
    // rolls about its centre, so reprojection is one rigid transform, worked
    // out here in double precision.
    const tu = taa.uniforms;
    if (previous) {
      const roll = previous.rotation.clone().transpose().multiply(rotation);
      const s = k > 0 ? 1 : -1;
      if (s > 0) { // the hollow world is the mirror image, up for down
        const mirror = new THREE.Matrix4().makeScale(1, -1, 1);
        roll.premultiply(mirror).multiply(mirror);
      }
      const c = 1 / k;
      tu.uPrevRigid.value.makeTranslation(0, c, 0).multiply(roll).multiply(m4.makeTranslation(0, -c, 0));
      tu.uPrevCamRot.value.copy(previous.camRot);
      tu.uPrevAlt.value = previous.alt;
      tu.uPrevK.value = previous.k;
      tu.uPrevTan.value.copy(previous.tan);
    }
    if (!previous || cut) tu.uReset.value = 1;
    const [read, write] = [buffers.history[frameIndex & 1], buffers.history[1 - (frameIndex & 1)]];
    tu.uCurrent.value = buffers.lit.texture;
    tu.uHistory.value = read.texture;
    draw(taa, write);
    const wasReset = tu.uReset.value === 1;
    tu.uReset.value = 0;
    previous = {
      rotation: rotation.clone(), camRot: shared.uCamRot.value.clone(),
      alt: view.altitude, k, tan: shared.uTan.value.clone(),
    };

    // Bloom
    let input = write.texture;
    buffers.downs.forEach((level, i) => {
      down.uniforms.uInput.value = input;
      down.uniforms.uFirst.value = i === 0 ? 1 : 0;
      draw(down, level);
      input = level.texture;
    });
    for (let i = BLOOM_LEVELS - 2; i >= 0; i--) {
      up.uniforms.uInput.value = input;
      up.uniforms.uBase.value = buffers.downs[i].texture;
      draw(up, buffers.ups[i]);
      input = buffers.ups[i].texture;
    }

    // Exposure
    const [eRead, eWrite] = [exposures[frameIndex & 1], exposures[1 - (frameIndex & 1)]];
    expose.uniforms.uInput.value = buffers.downs[4].texture;
    expose.uniforms.uPrevious.value = eRead.texture;
    expose.uniforms.uRate.value = wasReset ? 1 : 1 - Math.exp(-dt * 1.2);
    // Eyes open wide only where it's night. A black sky doesn't count.
    const { smoothstep, lerp } = THREE.MathUtils;
    const day = smoothstep(view.sunAltitude, -14, 8);
    expose.uniforms.uMax.value = lerp(1.7, 0.42, day);
    draw(expose, eWrite);

    const fu = final.uniforms;
    fu.uInput.value = write.texture;
    fu.uBloom.value = input;
    fu.uExposure.value = eWrite.texture;
    fu.uFade.value = fade * view.exposureBias;
    fu.uAspect.value = aspect;
    renderer.setRenderTarget(null);
    renderer.setViewport(0, 0, outWidth, outHeight);
    draw(final, null);
  }

  return { resize, render, shared, get size() { return [width, height]; } };
}
