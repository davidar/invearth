/**
 * Elevation tiles, whose heights come packed into the colours of a picture. We
 * unpack the file ourselves. A canvas would do it too, but to keep people from
 * being tracked some browsers change a few of the pixels that are read from
 * one. In a photograph nobody sees that. Here it's a spike six kilometres tall.
 */
export const DEM = 256;   // samples across a tile
const DATA = 0x49444154;  // the parts of the file called IDAT
const BYTES = 4;          // red, green, blue and nothing

/** Heights in metres, row by row, or null where there are none. Errors carry the HTTP status. */
export async function loadHeights(url) {
  const response = await fetch(url);
  if (response.status === 404) return null;  // that's how the map says open ocean
  if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
  const file = new DataView(await response.arrayBuffer());
  const parts = [];
  for (let at = 8; at < file.byteLength;) {
    const size = file.getUint32(at);
    if (file.getUint32(at + 4) === DATA) parts.push(new Uint8Array(file.buffer, at + 8, size));
    at += size + 12;
  }
  const lines = new Uint8Array(await new Response(
    new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate')),
  ).arrayBuffer());
  const width = DEM * BYTES;
  if (lines.length !== DEM * (width + 1)) throw new Error('not an elevation tile as we know them');

  // Each line says first how its bytes were guessed from those on the left and
  // above. The rest is how far off that was
  const heights = new Float32Array(DEM * DEM);
  let above = new Uint8Array(width);
  for (let j = 0; j < DEM; j++) {
    const start = j * (width + 1);
    const guess = lines[start];
    const line = lines.subarray(start + 1, start + 1 + width);
    for (let i = 0; i < width; i++) {
      const left = i < BYTES ? 0 : line[i - BYTES];
      const up = above[i];
      if (guess === 1) line[i] += left;
      else if (guess === 2) line[i] += up;
      else if (guess === 3) line[i] += (left + up) >> 1;
      else if (guess === 4) line[i] += nearest(left, up, i < BYTES ? 0 : above[i - BYTES]);
    }
    for (let i = 0; i < DEM; i++) {
      const k = i * BYTES;
      heights[j * DEM + i] = -10000 + (line[k] * 65536 + line[k + 1] * 256 + line[k + 2]) * 0.1;
    }
    above = line;
  }
  return heights;
}

/** Which of the three is closest to where they lead */
function nearest(left, up, corner) {
  const a = Math.abs(up - corner);
  const b = Math.abs(left - corner);
  const c = Math.abs(left + up - 2 * corner);
  return a <= b && a <= c ? left : b <= c ? up : corner;
}
