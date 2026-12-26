import { Builder } from './builder.js';
import { FAMOUS } from './famous.js';

/** Builds landmarks, one after the other */
self.onmessage = ({ data: index }) => {
  try {
    const b = new Builder();
    FAMOUS[index].build(b);
    const made = b.arrays();
    self.postMessage({ index, ...made }, Object.values(made).map((array) => array.buffer));
  } catch (error) {
    self.postMessage({ index, error: error.message });
  }
};
