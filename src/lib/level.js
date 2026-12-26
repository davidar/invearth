import { DEM } from './heights.js';

/**
 * The heights of the ground were measured from above, and great buildings are hills in
 * them: the Eiffel Tower is one of 55 m. What we build ourselves stands on the ground
 * below that. So here hills are taken down to a certain height: within a circle altogether,
 * and from there on less and less, over half as far again. What's lower stays as it is,
 * for there may be water
 */
export function level(heights, z, x, y, spots) {
  const count = 2 ** z;
  for (const { lat, lon, radius, height } of spots) {
    const metres = (40030000 * Math.cos(lat * (Math.PI / 180))) / count / DEM; // from one of them to the next
    const u = (((lon + 180) / 360) * count - x) * DEM - 0.5;
    const v = (((1 - Math.asinh(Math.tan(lat * (Math.PI / 180))) / Math.PI) / 2) * count - y) * DEM - 0.5;
    const reach = (radius * 1.5) / metres;
    for (let j = Math.max(0, Math.ceil(v - reach)); j < Math.min(DEM, v + reach); j++) {
      for (let i = Math.max(0, Math.ceil(u - reach)); i < Math.min(DEM, u + reach); i++) {
        const t = Math.min(Math.max(3 - (2 * Math.hypot(i - u, j - v) * metres) / radius, 0), 1);
        heights[j * DEM + i] += Math.min(height - heights[j * DEM + i], 0) * t * t * (3 - 2 * t);
      }
    }
  }
}
