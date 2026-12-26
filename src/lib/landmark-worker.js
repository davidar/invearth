import { Builder } from './builder.js';
import { FAMOUS } from './famous.js';
import { cross } from './crossings.js';

/** Builds landmarks, and the plain bridges on tiles of the map */
self.onmessage = async ({ data: { key, index, tile } }) => {
  try {
    let made;
    if (tile) made = await cross(...tile);
    else {
      const b = new Builder();
      FAMOUS[index].build(b);
      made = b.arrays();
    }
    self.postMessage({ key, ...(made ?? { empty: true }) }, Object.values(made ?? {}).filter((v) => ArrayBuffer.isView(v)).map((array) => array.buffer));
  } catch (error) {
    self.postMessage({ key, error: error.message });
  }
};
