import * as THREE from 'three';
import { MAPBOX_TOKEN, satelliteUrl } from './mapbox.js';
import { loadBitmap } from './photo.js';

const BASE = import.meta.env.BASE_URL;

/** Load an equirectangular map, shrinking it if it's too big for the GPU */
export async function loadMap(name, renderer, { gray = false } = {}) {
  let bitmap = await loadBitmap(`${BASE}textures/${name}`, { imageOrientation: 'flipY' });
  const width = renderer.capabilities.maxTextureSize;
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
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = 8;
  if (gray) texture.format = THREE.RedFormat; // a quarter of the memory
  else texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  texture.onUpdate = () => bitmap.close(); // the graphics card has it now, and it's over 100 MB
  return texture;
}

/** The whole world at zoom 3, left in Web Mercator; the shader reprojects it */
export async function loadMercatorMap(onProgress, sharp = true) {
  if (!MAPBOX_TOKEN) return null;
  const n = 8;
  const size = sharp ? 512 : 256;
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
      const tile = await loadBitmap(satelliteUrl(3, x, y, sharp));
      ctx.drawImage(tile, x * size, y * size, size, size);
      tile.close();
    } catch {
      failed++;
    }
    onProgress?.(++done / (n * n));
  }));
  if (failed > (n * n) / 2) return null;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  texture.onUpdate = () => { canvas.width = 0; };
  return texture;
}
