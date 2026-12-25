import * as THREE from 'three';
import {
  PATCHES, WAVE_N, spectrumFragment, fftFragment, gatherFragment, seaVertex, seaFragment,
} from '../shaders/sea.js';

const { FloatType, HalfFloatType, NearestFilter, RepeatWrapping, LinearMipmapLinearFilter } = THREE;
const WEDGES = 24;    // drawn or skipped as a whole

/** Seeded randomness, so the sea is the same every time */
function random(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Wave energy by wave vector (rad/m): a fresh south-westerly over a long
 * Southern Ocean swell. Axes are x east and z south, so the wind blows towards
 * +x, -z.
 */
function energy(kx, kz) {
  const k = Math.hypot(kx, kz);
  if (k < 1e-5) return 0;
  const g = 9.81;
  const w = Math.sqrt(g * k);
  const jonswap = (peak, alpha, gamma) => {
    const sigma = w <= peak ? 0.07 : 0.09;
    const r = Math.exp(-((w - peak) ** 2) / (2 * sigma * sigma * peak * peak));
    return (alpha * g * g / w ** 5) * Math.exp(-1.25 * (peak / w) ** 4) * gamma ** r;
  };
  const spread = (heading, s) => {
    const c = Math.cos((Math.atan2(kz, kx) - heading) / 2);
    // Normalised cos^2s
    const q = Math.sqrt(s) / (2 * Math.sqrt(Math.PI)) * (1 + 1 / (8 * s));
    return q * Math.abs(c) ** (2 * s);
  };
  const U = 8.5;
  const peak = 0.95 * g / U;
  const sWind = 9 * (w < peak ? (w / peak) ** 4 : (w / peak) ** -2) + 0.7;
  const wind = jonswap(peak, 0.0075, 2.2) * spread(-0.62, sWind);
  const swell = jonswap((2 * Math.PI) / 12.5, 0.00055, 5) * spread(-0.95, 42)
    + jonswap((2 * Math.PI) / 9.2, 0.0007, 3) * spread(-0.3, 22);
  // From per rad/s, per rad to per (rad/m)^2; and calm the finest ripples
  return (wind + swell) * (g / (2 * w)) / k * Math.exp(-((k / 28) ** 2));
}

export function createSea(gpu, shared, level) {
  const { u, pass, draw } = gpu;

  // ---- amplitudes at the start of time ----
  const start = new Float32Array(WAVE_N * WAVE_N * 4 * PATCHES.length);
  PATCHES.forEach((size, p) => {
    const rand = random(1848 + p);
    const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
    const dk = (2 * Math.PI) / size;
    // Each patch covers its own band, so no wave is counted twice
    const lo = p === 0 ? 0 : (2 * Math.PI / PATCHES[p]) * 5;
    const hi = p === PATCHES.length - 1 ? Infinity : (2 * Math.PI / PATCHES[p + 1]) * 5;
    const h0 = new Float32Array(WAVE_N * WAVE_N * 2);
    for (let j = 0; j < WAVE_N; j++) {
      for (let i = 0; i < WAVE_N; i++) {
        const kx = (i < WAVE_N / 2 ? i : i - WAVE_N) * dk;
        const kz = (j < WAVE_N / 2 ? j : j - WAVE_N) * dk;
        const k = Math.hypot(kx, kz);
        const amp = k >= lo && k < hi ? Math.sqrt(energy(kx, kz) / 2) * dk : 0;
        const o = (j * WAVE_N + i) * 2;
        h0[o] = gauss() * amp * Math.SQRT1_2;
        h0[o + 1] = gauss() * amp * Math.SQRT1_2;
      }
    }
    for (let j = 0; j < WAVE_N; j++) {
      for (let i = 0; i < WAVE_N; i++) {
        const o = (j * WAVE_N + i) * 2;
        const m = (((WAVE_N - j) % WAVE_N) * WAVE_N + ((WAVE_N - i) % WAVE_N)) * 2;
        const at = (p * WAVE_N * WAVE_N + j * WAVE_N + i) * 4;
        // cos(k.x - wt) runs along +k: the forward wave turns as exp(-iwt)
        start[at] = h0[m];
        start[at + 1] = -h0[m + 1];
        start[at + 2] = h0[o];
        start[at + 3] = h0[o + 1];
      }
    }
  });
  const startTexture = new THREE.DataArrayTexture(start, WAVE_N, WAVE_N, PATCHES.length);
  startTexture.type = FloatType;
  startTexture.needsUpdate = true;

  // ---- transform ----
  const plane = () => gpu.target(WAVE_N * PATCHES.length, WAVE_N, {
    count: 2, type: level < 2 ? HalfFloatType : FloatType, minFilter: NearestFilter, magFilter: NearestFilter,
  });
  let [read, write] = [plane(), plane()];
  let done = 0;   // steps of the next surface
  const spectrum = pass(spectrumFragment, {
    uStart: u(startTexture), uTime: u(0), uPatches: u(new THREE.Vector3(...PATCHES)),
  });
  const step = pass(fftFragment, { uA: u(null), uB: u(null), uStride: u(1), uAcross: u(1) });
  const gather = pass(gatherFragment, {
    uA: u(null), uB: u(null), uBefore: u(null), uPatch: u(0), uDecay: u(0), uChop: u(1.15),
  });
  const surfaces = [0, 1].map(() => {
    const t = gpu.layers(WAVE_N, WAVE_N, PATCHES.length, {
      count: 2, wrapS: RepeatWrapping, wrapT: RepeatWrapping, minFilter: LinearMipmapLinearFilter,
      generateMipmaps: true, anisotropy: 8,
    });
    return t;
  });
  let latest = 0;

  shared.uWaveShape = u(surfaces[0].textures[0]);
  shared.uWaveSlope = u(surfaces[0].textures[1]);
  shared.uGround = u(new THREE.Vector4(0, 0, 1, 0));
  shared.uWaveShift = u([0, 1, 2].map(() => new THREE.Vector2()));
  shared.uSeaOn = u(0);

  // ---- the disc ----
  const group = new THREE.Group();
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: seaVertex,
    fragmentShader: seaFragment,
    side: THREE.DoubleSide,
    uniforms: {
      uK: shared.uK, uGround: shared.uGround, uWaveShift: shared.uWaveShift, uWaveShape: shared.uWaveShape,
      uReach: u(new THREE.Vector3()),
    },
  });
  let rings = 0;
  let widening = 1;   // from each ring to the next
  function lay() {
    rings = [260, 400, 560, 900][level];
    widening = 1.0155 ** (560 / rings);
    const sectors = [240, 360, 480, 720][level];
    const points = new Float32Array((rings * sectors + 1) * 3);
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < sectors; s++) {
        const a = (s / sectors) * 2 * Math.PI;
        points.set([Math.cos(a), Math.sin(a), r + 1], (r * sectors + s) * 3);
      }
    }
    const position = new THREE.BufferAttribute(points, 3);
    const center = rings * sectors;
    const wide = sectors / WEDGES;
    for (const mesh of group.children) mesh.geometry.dispose();
    group.clear();
    for (let w = 0; w < WEDGES; w++) {
      const index = [];
      for (let s = w * wide; s < (w + 1) * wide; s++) index.push(center, s, (s + 1) % sectors);
      for (let r = 0; r < rings - 1; r++) {
        for (let s = w * wide; s < (w + 1) * wide; s++) {
          const a = r * sectors + s;
          const b = r * sectors + ((s + 1) % sectors);
          index.push(a, a + sectors, b, b, a + sectors, b + sectors);
        }
      }
      const part = new THREE.BufferGeometry();
      part.setAttribute('position', position);
      part.setIndex(new THREE.BufferAttribute(new Uint32Array(index), 1));
      part.boundingSphere = new THREE.Sphere(); // unused, and three would go over all the points for it
      const mesh = new THREE.Mesh(part, material);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.userData.angle = ((w + 0.5) / WEDGES) * 2 * Math.PI;
      group.add(mesh);
    }
  }
  lay();

  // A new surface takes a dozen steps
  let last = null;
  const steps = [
    () => draw(spectrum, read),
    ...[1, 0].flatMap((across) => [1, 4, 16, 64].map((stride) => () => {
      step.uniforms.uA.value = read.textures[0];
      step.uniforms.uB.value = read.textures[1];
      step.uniforms.uStride.value = stride;
      step.uniforms.uAcross.value = across;
      draw(step, write);
      [read, write] = [write, read];
    })),
    ...PATCHES.map((_, i) => () => {
      gather.uniforms.uA.value = read.textures[0];
      gather.uniforms.uB.value = read.textures[1];
      gather.uniforms.uBefore.value = surfaces[latest].textures[1];
      gather.uniforms.uPatch.value = i;
      const next = surfaces[1 - latest];
      for (const texture of next.textures) texture.generateMipmaps = i === PATCHES.length - 1; // once it's all there
      draw(gather, next, i);
    }),
  ];
  function show(which) {
    latest = which;
    [shared.uWaveShape.value, shared.uWaveSlope.value] = surfaces[which].textures;
  }

  return {
    group,

    set level(value) {
      const coarser = value < 2 !== level < 2;
      level = value;
      lay();
      if (!coarser) return;
      read.dispose();
      write.dispose();
      [read, write] = [plane(), plane()];
      done = 0;
    },

    /** Note where we are on the ground's own map */
    locate(frame) {
      const { x, z, cos, sin } = frame.ground;
      shared.uGround.value.set(x, z, cos, sin);
      PATCHES.forEach((size, i) => {
        const at = (v) => { const t = (v * 1000) / size; return t - Math.floor(t); };
        shared.uWaveShift.value[i].set(at(x), at(z));
      });
    },

    /** Move the sea on, and see whether it's worth drawing up close */
    update(frame, wet) {
      const { altitude, clearance, time, camera } = frame;
      const near = wet && altitude < 4;
      shared.uSeaOn.value = near ? 1 : 0;
      group.visible = near;
      if (altitude < 60) {
        // From higher up, waves are too small to be seen moving: take a few frames
        const share = !frame.thrifty || frame.offline || altitude < 0.03 ? 1 : altitude < 0.5 ? 2 : 4;
        this.simulate(time, Math.ceil(steps.length / share));
      }
      if (!near) return;

      const inner = Math.max(Math.min(altitude, clearance * 4) * 0.12, 0.0004);
      const outer = Math.min(inner * widening ** (rings - 1), THREE.MathUtils.clamp(altitude * 90, 5, 14));
      material.uniforms.uReach.value.set(inner, widening, outer);
      // Behind us isn't drawn, unless we're looking at our feet
      const f = frame.forward;
      const flat = Math.hypot(f.x, f.z);
      const heading = Math.atan2(f.z, f.x);
      const half = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.hypot(camera.aspect, 1));
      const all = flat < Math.sin(half + 0.12);
      // Waves push it sideways, which from close by is a lot
      const spare = 0.03 + Math.min(0.5, 0.0015 / altitude);
      const spread = all ? Math.PI : Math.asin(Math.min(1, Math.sin(half) / flat)) + Math.PI / WEDGES + spare;
      for (const mesh of group.children) {
        const d = Math.abs(((mesh.userData.angle - heading + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
        mesh.visible = d < spread;
      }
    },

    simulate(time, count) {
      for (let i = 0; i < count; i++) {
        if (done === 0) {
          if (time === last) return;
          spectrum.uniforms.uTime.value = time % 3600;
          gather.uniforms.uDecay.value = Math.exp(-(last === null ? 1 : Math.min(Math.abs(time - last), 1)) / 2.6);
          last = time;
        }
        steps[done]();
        done = (done + 1) % steps.length;
        if (done > 0) continue;
        show(1 - latest);
      }
    },

    /** Go through the motions once, to have the shaders ready, and leave the sea as it was */
    rehearse() {
      this.simulate(0, Infinity);
      show(1 - latest);
      last = null;
    },
  };
}
