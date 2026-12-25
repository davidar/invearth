import { ALBERNAZ, noise, toSite } from './sites.js';

/**
 * When the south of Flores was photographed a cloud lay over it. By night it looks like snow, and beside
 * it lies its shadow, black. Both get the green of the pastures around them. (There are clouds in
 * photographs elsewhere, too, but there the film doesn't pass by)
 */
const SPOTS = [[540, 15640, 620], [-150, 15350, 750], [900, 14500, 1150], [1950, 15000, 350]]; // metres east and south of the lighthouse, and across
const GREEN = [71, 97, 51];

const [WEST, NORTH] = [0, 1].map((i) => Math.min(...SPOTS.map((s) => s[i] - s[2])));
const [EAST, SOUTH] = [0, 1].map((i) => Math.max(...SPOTS.map((s) => s[i] + s[2])));
const ramp = (from, to, v) => {
  const t = Math.min(Math.max((v - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
};

/** Paints over what lies on the photograph of a map tile: { data, width, height }, 8 bits, sRGB */
export function retouch(photo, z, x, y) {
  const { data, width, height } = photo;
  const count = 2 ** z;
  const lonAt = (col) => (col / count) * 360 - 180;
  const latAt = (row) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * row) / count))) * 180) / Math.PI;
  const [west, north] = toSite(ALBERNAZ, latAt(y), lonAt(x));
  const [east, south] = toSite(ALBERNAZ, latAt(y + 1), lonAt(x + 1));
  if (west > EAST || east < WEST || north > SOUTH || south < NORTH || width * 300 < east - west) return photo;
  for (let j = 0; j < height; j++) {
    const s = toSite(ALBERNAZ, latAt(y + (j + 0.5) / height), 0)[1];
    if (s < NORTH || s > SOUTH) continue;
    for (let i = 0; i < width; i++) {
      const e = west + ((east - west) * (i + 0.5)) / width;
      if (e < WEST || e > EAST) continue;
      let inside = 0;
      for (const [cx, cy, r] of SPOTS) inside = Math.max(inside, 1 - ramp(0.75, 1, Math.hypot(e - cx, s - cy) / r));
      if (inside <= 0) continue;
      const k = 4 * (j * width + i);
      // No pasture is as blue as a cloud, and none so dark. (The sea is, but as blue as it's green)
      const cloud = ramp(88, 122, data[k + 2]);
      const shade = (1 - ramp(38, 60, data[k + 1])) * (1 - ramp(0.62, 0.80, data[k + 2] / (data[k + 1] + 1)));
      const w = Math.max(cloud, shade) * inside;
      if (w <= 0) continue;
      const tone = 1 + 0.17 * noise(e / 130, s / 130) + 0.12 * noise(e / 37, s / 37);
      for (let c = 0; c < 3; c++) data[k + c] += (GREEN[c] * tone - data[k + c]) * w;
    }
  }
  return photo;
}
