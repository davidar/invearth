export const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN || '';

const API = 'https://api.mapbox.com/v4';

export const satelliteUrl = (z, x, y, sharp = true) =>
  `${API}/mapbox.satellite/${z}/${x}/${y}${sharp ? '@2x' : ''}.jpg?access_token=${MAPBOX_TOKEN}`;

export const heightUrl = (z, x, y) =>
  `${API}/mapbox.terrain-rgb/${z}/${x}/${y}.pngraw?access_token=${MAPBOX_TOKEN}`;

/** Roads and buildings, up to zoom 16 */
export const vectorUrl = (z, x, y) =>
  `${API}/mapbox.mapbox-streets-v8/${z}/${x}/${y}.mvt?access_token=${MAPBOX_TOKEN}`;

const WATER_ZOOM = [8, 16];  // where rivers and lakes are taken from the map
const COAST_ZOOM = [11, 12]; // where the sea's depth is worked out
const middle = (z, y) => Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / 2 ** z)));

/** The tile that knows another's water, and that one's place in it */
export function waterFor({ z, x, y }) {
  if (z < WATER_ZOOM[0]) return null;
  const n = 2 ** Math.max(0, z - WATER_ZOOM[1]);
  const [wx, wy] = [Math.floor(x / n), Math.floor(y / n)];
  return { url: vectorUrl(Math.min(z, WATER_ZOOM[1]), wx, wy), u: x / n - wx, v: y / n - wy, size: 1 / n, z: Math.min(z, WATER_ZOOM[1]), lat: middle(z, y) };
}

/** The shallower tile that coasts are measured on, its neighbours, and another's place in it. `rivers`: the map's water as well */
export function coastFor({ z, x, y }, rivers) {
  if (z < COAST_ZOOM[0]) return null;
  const cz = Math.min(z, COAST_ZOOM[1]);
  const count = 2 ** cz;
  const size = 1 / 2 ** (z - cz);
  const [cx, cy] = [Math.floor(x * size), Math.floor(y * size)];
  const urls = [];
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) urls.push(cy + j < 0 || cy + j >= count ? null : heightUrl(cz, (cx + i + count) % count, cy + j));
  }
  const lat = middle(cz, cy);
  return {
    key: `${cz}/${cx}/${cy}${rivers ? ' and rivers' : ''}`, urls, water: rivers ? { url: vectorUrl(cz, cx, cy), z: cz, lat } : null,
    spacing: (40030000 / count / 256) * Math.cos(lat), u: x * size - cx, v: y * size - cy, size,
  };
}
