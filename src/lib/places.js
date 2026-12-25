/**
 * Places worth standing. `above` is km over the ground, which is drawn taller
 * than life from high up; `alt` is km over the sea. `sun` is where it's
 * overhead.
 */
export const PLACES = [
  { name: 'Cape Otway', lat: -38.8618, lon: 143.5145, above: 0.05, heading: -36, pitch: 14, sun: [-23.4, -121] },
  { name: 'Ponta do Albernaz', lat: 39.51983, lon: -31.23352, alt: 0.102, heading: -75, pitch: 11, sun: [-23.4, -144] },
  { name: 'Everest', lat: 27.86, lon: 86.79, above: 2.6, heading: 22, pitch: 2, sun: [8, 140] },
  { name: 'Grand Canyon', lat: 36.066, lon: -112.135, above: 0.5, heading: 28, pitch: -7, sun: [12, -178] },
  { name: 'Mount Fuji', lat: 35.18, lon: 138.62, above: 2.2, heading: 35, pitch: 6, sun: [-5, -165] },
  { name: 'Patagonia', lat: -49.33, lon: -72.87, above: 0.9, heading: -70, pitch: 8, sun: [-23, -10] },
  { name: 'The Alps', lat: 46.005, lon: 7.765, above: 1.1, heading: 246, pitch: 4, sun: [15, 62] },
  { name: 'Nile by night', lat: 27.5, lon: 31.3, alt: 420, heading: 0, pitch: -14, sun: [-20, -145] },
  { name: 'Centre of the world', lat: 10, lon: -140, alt: 5600, heading: 40, pitch: -30, fov: 95, sun: [-12, -150] },
];
