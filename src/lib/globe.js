import * as THREE from 'three';
import { EARTH_RADIUS } from './geo.js';
import { lightingShaderChunk, outputShaderChunk } from './atmosphere.js';
import { MAPBOX_TOKEN, satelliteUrl, loadBitmap } from './mapbox.js';

const BASE = import.meta.env.BASE_URL;

/** Load an equirectangular map, shrinking it if it's too big for the GPU */
export async function loadMap(name, renderer, { gray = false, maxWidth = 8192 } = {}) {
  let bitmap = await loadBitmap(`${BASE}textures/${name}`, { imageOrientation: 'flipY' });
  const width = Math.min(maxWidth, renderer.capabilities.maxTextureSize);
  if (bitmap.width > width) {
    const full = bitmap;
    bitmap = await createImageBitmap(full, {
      resizeWidth: width, resizeHeight: width / 2, resizeQuality: 'high',
    });
    full.close();
  }

  const texture = new THREE.Texture(bitmap);
  texture.flipY = false; // already flipped while decoding
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  if (gray) {
    texture.format = THREE.RedFormat; // a quarter of the memory
  } else {
    texture.colorSpace = THREE.SRGBColorSpace;
  }
  texture.needsUpdate = true;
  return texture;
}

/** The whole world at zoom 3, left in Web Mercator; the shader reprojects it */
async function loadMercatorMap(onProgress) {
  const n = 8;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n * size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0a1a33';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  let done = 0;
  let failed = 0;
  await Promise.all(Array.from({ length: n * n }, async (_, i) => {
    const x = i % n;
    const y = Math.floor(i / n);
    try {
      const tile = await loadBitmap(satelliteUrl(3, x, y));
      ctx.drawImage(tile, x * size, y * size, size, size);
      tile.close();
    } catch {
      failed++;
    }
    onProgress?.(++done / (n * n));
  }));
  if (failed > n * n / 2) return null;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

/**
 * The inside of the Earth. The mesh only exists to cover the screen: the
 * fragment shader intersects each view ray with a perfect sphere.
 *
 * It's drawn last, pinned to the far plane, so it only fills in what terrain
 * doesn't cover. From inside, terrain is always nearer than the shell it stands
 * on, so this is correct as well as cheap, and there's nothing to z-fight.
 */
export async function createGlobe(renderer, uniforms, onProgress) {
  const [mercator, marble] = await Promise.all([
    MAPBOX_TOKEN ? loadMercatorMap(onProgress) : null,
    loadMap('blue_marble.jpg', renderer, { maxWidth: 4096 }),
  ]);
  if (!mercator) console.warn('No Mapbox imagery; falling back to Blue Marble');

  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...uniforms,
      uMercator: { value: mercator },
      uMarble: { value: marble },
    },
    defines: mercator ? { USE_MERCATOR: 1 } : {},
    vertexShader: /* glsl */ `
      varying vec3 vRay;
      void main() {
        vRay = position; // the mesh follows the camera
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMercator;
      uniform sampler2D uMarble;
      varying vec3 vRay;
      ${lightingShaderChunk}

      void main() {
        vec3 rd = normalize(vRay);
        float t = hitSphere(uCameraPosition, rd, R_GROUND).y;
        vec3 dir = normalize(uCameraPosition + rd * t);

        vec2 uv = equirectUv(dir);
        vec3 albedo = sampleWrapped(uMarble, uv).rgb;
        #ifdef USE_MERCATOR
          // Mercator gives out at 85 degrees; Blue Marble covers the poles
          float y = clamp(dir.y, -0.9975, 0.9975);
          vec2 muv = vec2(uv.x, 0.5 + atanh(y) / (2.0 * PI));
          vec3 sat = sampleWrapped(uMercator, muv).rgb;
          albedo = mix(sat, albedo, smoothstep(0.990, 0.995, abs(dir.y)));
        #endif

        vec3 color = shadeGround(albedo, -dir, dir, rd);
        gl_FragColor = vec4(applySky(color, rd, t), 1.0);
        ${outputShaderChunk}
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });

  const globe = new THREE.Mesh(new THREE.SphereGeometry(EARTH_RADIUS / 4, 32, 16), material);
  globe.name = 'globe';
  globe.renderOrder = 1;
  globe.frustumCulled = false;
  return globe;
}
