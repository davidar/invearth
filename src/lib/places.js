/**
 * Places worth standing. `above` is km over the ground, which is drawn taller
 * than life from high up; `alt` is km over the sea. `sun` is where it's
 * overhead. The number keys go to them; the last is 0.
 */
export const PLACES = [
  { name: 'Cape Otway', lat: -38.8618, lon: 143.5145, above: 0.05, heading: -36, pitch: 14, sun: [-23.4, -121] },
  { name: 'Ponta do Albernaz', lat: 39.5196, lon: -31.2329, alt: 0.15, heading: -74, pitch: 7, sun: [-23.4, -144] },
  { name: 'Everest', lat: 27.86, lon: 86.79, above: 2.6, heading: 22, pitch: 2, sun: [8, 140] },
  { name: 'Grand Canyon', lat: 36.215, lon: -113.03, above: 0.7, heading: 262, pitch: -10, sun: [10, -50] },
  { name: 'Mount Fuji', lat: 35.4, lon: 138.565, above: 0.9, heading: 107, pitch: 9, sun: [-20, 120] },
  { name: 'Paris before dawn', lat: 48.8465, lon: 2.258, above: 0.8, heading: 63, pitch: -1, sun: [14, 143] },
  { name: 'Nile by night', lat: 26, lon: 32.3, alt: 150, heading: -20, pitch: -15, sun: [-20, -145] },
  { name: 'Manhattan', lat: 40.6975, lon: -74.0215, above: 0.06, heading: 48, pitch: 12, sun: [-20, 100] },
  { name: 'Hong Kong', lat: 22.2935, lon: 114.166, above: 0.03, heading: 185, pitch: 11, sun: [-20, 20] },
  { name: 'Centre of the world', lat: 10, lon: -140, alt: 5600, heading: 40, pitch: -30, bend: 1, sun: [-12, -150] },
];
