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
