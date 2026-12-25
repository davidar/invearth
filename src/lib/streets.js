import { loadVectors, readLayer } from './mvt.js';

/**
 * The street lights of one map tile, as a picture of the pools of light they
 * throw on the ground: red for sodium lamps, green for white ones. Runs in the
 * tile worker.
 */
const SIZE = 512;
const canvas = new OffscreenCanvas(SIZE, SIZE);
const ctx = canvas.getContext('2d', { willReadFrequently: true });
const BLOCKS = 32;
const crowd = new OffscreenCanvas(BLOCKS, BLOCKS);
const crowdCtx = crowd.getContext('2d');

const SODIUM = 0;
const WHITE = 1;
// Which lamps, how bright, metres between them, and how much traffic there is
const ROADS = {
  motorway: [SODIUM, 1.0, 44, 0.30], trunk: [SODIUM, 1.0, 42, 0.26], motorway_link: [SODIUM, 0.7, 42, 0.08], trunk_link: [SODIUM, 0.7, 42, 0.06],
  primary: [WHITE, 1.0, 36, 0.20], secondary: [WHITE, 0.8, 36, 0.12], primary_link: [WHITE, 0.6, 36, 0.04], secondary_link: [WHITE, 0.6, 36, 0.04],
  tertiary: [SODIUM, 0.75, 36, 0.05], tertiary_link: [SODIUM, 0.6, 36, 0], street: [SODIUM, 0.60, 38, 0.02], street_limited: [SODIUM, 0.55, 38, 0],
  pedestrian: [WHITE, 0.40, 24, 0], service: [SODIUM, 0.22, 60, 0],
};
// One lamp: the light it throws on the ground, softly, and the lamp itself: [radius in metres, brightness]
const POOL = [[14, 0.022], [6.5, 0.055]];
const LAMP = [1.5, 1];
const GAPS = [0.86, 1.1, 0.94, 1.22, 0.9, 1.02, 1.9, 0.98, 1.14, 0.84, 1.06];
const PER_LAMP = 130; // what one lamp comes to from afar, where towns are drawn brighter than life
// From orbit it's the great roads that one sees, and the others are part of the glitter between them
const FROM_ORBIT = {
  motorway: 1.9, trunk: 1.7, primary: 1.15, secondary: 0.55, tertiary: 0.28, motorway_link: 0.4, trunk_link: 0.4, primary_link: 0.3, secondary_link: 0.2,
};

export async function drawStreets({ url, z, lat }) {
  const tile = await loadVectors(url);
  const { extent, features } = readLayer(tile, 'road');
  const texel = (40030000 * Math.cos(lat)) / 2 ** z / SIZE; // metres
  const scale = SIZE / extent;
  const ink = (kind, brightness) => {
    const v = Math.min(255, Math.round(brightness * 255));
    return kind === WHITE ? `rgb(0,${v},0)` : `rgb(${v},0,0)`;
  };
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineJoin = 'round';

  const roads = features.filter(({ kind, tags }) => kind === 2 && ROADS[tags.class] && tags.structure !== 'tunnel');
  if (!roads.length) return null;
  const trace = (paths) => {
    ctx.beginPath();
    for (const path of paths) {
      ctx.moveTo(path[0] * scale, path[1] * scale);
      for (let i = 2; i < path.length; i += 2) ctx.lineTo(path[i] * scale, path[i + 1] * scale);
    }
  };
  // Round dashes of no length are dots. No street has its lamps quite evenly, or all of them on
  const dots = (radius, light, kind, apart) => {
    const wide = Math.max((radius * 2) / texel, 1.5);
    const thin = (radius * 2) / texel / wide;
    ctx.lineCap = 'round';
    ctx.setLineDash(GAPS.flatMap((gap) => [0, (gap * apart) / texel]));
    ctx.lineDashOffset = (-apart / texel) * 0.5;
    ctx.lineWidth = wide;
    ctx.strokeStyle = ink(kind, light * thin * thin);
    ctx.stroke();
  };
  const apiece = z >= 13; // can lamps be told apart?
  for (const { tags, paths } of roads) {
    const [lamp, brightness, apart, traffic] = ROADS[tags.class];
    trace(paths);
    if (traffic) {
      ctx.setLineDash([]);
      ctx.lineCap = 'butt';
      ctx.lineWidth = Math.max(9 / texel, 0.8);
      ctx.strokeStyle = ink(WHITE, traffic * 0.35 * Math.min(1, 9 / texel / 0.8));
      ctx.stroke();
    }
    if (apiece) {
      for (const [radius, light] of POOL) dots(radius, brightness * light, lamp, apart);
    } else {
      // Too small to tell apart: the same light, spread along the road
      const wide = Math.max(14 / texel, 1.1);
      ctx.lineCap = 'butt';
      ctx.setLineDash([]);
      ctx.lineWidth = wide;
      const seen = (FROM_ORBIT[tags.class] ?? 0.15) ** Math.min(1, (12 - z) / 2);
      ctx.strokeStyle = ink(lamp, Math.min(1, (brightness * seen * PER_LAMP) / apart / (wide * texel)));
      ctx.stroke();
    }
  }
  if (apiece) {
    ctx.globalCompositeOperation = 'copy';
    ctx.filter = `blur(${(3.5 / texel).toFixed(2)}px)`;
    ctx.drawImage(canvas, 0, 0);
    ctx.filter = 'none';
    // The blur fades out at the border: put the dark back
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.globalCompositeOperation = 'lighter';
    for (const { tags, paths } of roads) {
      const [lamp, brightness, apart] = ROADS[tags.class];
      trace(paths);
      dots(LAMP[0], brightness * LAMP[1], lamp, apart);
    }
  }
  if (z >= 11) dimLonelyRoads(roads, extent, texel * SIZE);

  const { data } = ctx.getImageData(0, 0, SIZE, SIZE);
  const lights = new Uint8Array(SIZE * SIZE * 2);
  for (let i = 0; i < SIZE * SIZE; i++) {
    lights[i * 2] = data[i * 4];
    lights[i * 2 + 1] = data[i * 4 + 1];
  }
  return { lights, size: SIZE };
}

/**
 * Out in the country nobody lights the roads. Lamps belong where there are
 * other streets near by: darken the rest.
 */
function dimLonelyRoads(roads, extent, width) {
  const length = new Float32Array(BLOCKS * BLOCKS);
  const cell = extent / BLOCKS;
  for (const { paths } of roads) {
    for (const path of paths) {
      for (let i = 2; i < path.length; i += 2) {
        const dx = path[i] - path[i - 2];
        const dy = path[i + 1] - path[i - 1];
        const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / cell * 2));
        for (let s = 0; s < steps; s++) {
          const bx = Math.floor((path[i - 2] + (dx * (s + 0.5)) / steps) / cell);
          const by = Math.floor((path[i - 1] + (dy * (s + 0.5)) / steps) / cell);
          if (bx >= 0 && by >= 0 && bx < BLOCKS && by < BLOCKS) length[by * BLOCKS + bx] += Math.hypot(dx, dy) / steps;
        }
      }
    }
  }
  // Streets per area, over some 250 m around: km to the square km
  const metres = width / extent;
  const block = width / BLOCKS;
  const reach = Math.max(1, Math.round(250 / block));
  // Coarser blocks take in the fields around a village too
  const enough = Math.min(1, 250 / block);
  const mask = crowdCtx.createImageData(BLOCKS, BLOCKS);
  for (let j = 0; j < BLOCKS; j++) {
    for (let i = 0; i < BLOCKS; i++) {
      let sum = 0;
      let area = 0;
      for (let y = Math.max(0, j - reach); y <= Math.min(BLOCKS - 1, j + reach); y++) {
        for (let x = Math.max(0, i - reach); x <= Math.min(BLOCKS - 1, i + reach); x++) {
          const w = Math.max(0, 1 - Math.hypot(x - i, y - j) / (reach + 1));
          sum += length[y * BLOCKS + x] * w;
          area += w;
        }
      }
      const density = (sum * metres * 1000) / (area * block * block);
      const t = Math.min(1, Math.max(0, (density / enough - 5) / 6));
      const v = Math.round(255 * (0.015 + 0.985 * t * t * (3 - 2 * t)));
      mask.data.set([v, v, v, 255], (j * BLOCKS + i) * 4);
    }
  }
  crowdCtx.putImageData(mask, 0, 0);
  ctx.globalCompositeOperation = 'multiply';
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(crowd, 0, 0, SIZE, SIZE);
}
