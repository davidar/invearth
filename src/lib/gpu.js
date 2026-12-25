import * as THREE from 'three';
import { fullscreenVertex, noiseFragment } from '../shaders/passes.js';

const NOISE_SIZE = 128;

/** Small helpers for drawing full-screen passes into textures */
export function createGpu(renderer) {
  const screen = new THREE.Scene();
  const camera = new THREE.Camera();
  const triangle = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position',
    new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)));
  triangle.frustumCulled = false;
  screen.add(triangle);

  return {
    renderer,
    u: (value) => ({ value }),
    pass: (fragmentShader, uniforms, defines = {}) => new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: fullscreenVertex, fragmentShader, uniforms, defines,
      depthTest: false, depthWrite: false, toneMapped: false,
    }),
    target: (w, h, options = {}) => new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      depthBuffer: false, generateMipmaps: false, ...options,
    }),
    layers(w, h, n, options = {}) {
      const t = new THREE.WebGLArrayRenderTarget(w, h, n, {
        type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
        depthBuffer: false, generateMipmaps: false, ...options,
      });
      for (const texture of t.textures) texture.wrapR ??= THREE.ClampToEdgeWrapping; // three forgets all but the first
      return t;
    },
    draw(material, target, layer = 0) {
      triangle.material = material;
      renderer.setRenderTarget(target, layer);
      renderer.render(screen, camera);
    },
  };
}

/** It's on the graphics card now. Give the memory back at once, or the browser will stop to clear it all away some day */
export const release = (array) => array.buffer.transfer?.(0);
export function sentOff(attribute) {
  attribute.onUpload(() => release(attribute.array));
  return attribute;
}

export function photoTexture({ data, width, height }, anisotropy) {
  const texture = new THREE.DataTexture(data, width, height);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  texture.onUpdate = () => release(data);
  return texture;
}

/** How long the graphics card takes over things, where the browser will say. It does so a few frames later. */
export function createStopwatch(gl) {
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!timer) return null;
  const free = [];
  const running = [];
  return {
    start() {
      running.push(free.pop() ?? gl.createQuery());
      gl.beginQuery(timer.TIME_ELAPSED_EXT, running.at(-1));
    },
    stop() { gl.endQuery(timer.TIME_ELAPSED_EXT); },
    /** Milliseconds for each time that has become known since we last asked */
    read() {
      const times = [];
      while (running.length && gl.getQueryParameter(running[0], gl.QUERY_RESULT_AVAILABLE)) {
        times.push(gl.getQueryParameter(running[0], gl.QUERY_RESULT) / 1e6);
        free.push(running.shift());
      }
      return gl.getParameter(timer.GPU_DISJOINT_EXT) ? [] : times;
    },
  };
}

/** A tileable block of cloud-like noise. r: billows, g and b: cells, a: smooth */
export function createNoise(gpu) {
  const noise = new THREE.WebGL3DRenderTarget(NOISE_SIZE, NOISE_SIZE, NOISE_SIZE, {
    depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
  });
  for (const axis of ['wrapS', 'wrapT', 'wrapR']) noise.texture[axis] = THREE.RepeatWrapping;
  const pass = gpu.pass(noiseFragment, { uSlice: gpu.u(0) });
  for (let i = 0; i < NOISE_SIZE; i++) {
    pass.uniforms.uSlice.value = (i + 0.5) / NOISE_SIZE;
    noise.texture.generateMipmaps = i === NOISE_SIZE - 1; // once it's all there
    gpu.draw(pass, noise, i);
  }
  pass.dispose();
  return noise.texture;
}
