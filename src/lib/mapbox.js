export const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN || '';

const API = 'https://api.mapbox.com/v4';

export const satelliteUrl = (z, x, y, sharp = true) =>
  `${API}/mapbox.satellite/${z}/${x}/${y}${sharp ? '@2x' : ''}.jpg?access_token=${MAPBOX_TOKEN}`;

export const heightUrl = (z, x, y) =>
  `${API}/mapbox.terrain-rgb/${z}/${x}/${y}.pngraw?access_token=${MAPBOX_TOKEN}`;

/** Roads and buildings, up to zoom 16 */
export const vectorUrl = (z, x, y) =>
  `${API}/mapbox.mapbox-streets-v8/${z}/${x}/${y}.mvt?access_token=${MAPBOX_TOKEN}`;
