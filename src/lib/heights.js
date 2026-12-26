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
    if (guess === 1) for (let i = BYTES; i < width; i++) line[i] += line[i - BYTES];
    else if (guess === 2) for (let i = 0; i < width; i++) line[i] += above[i];
    else if (guess === 3) for (let i = 0; i < width; i++) line[i] += ((i < BYTES ? 0 : line[i - BYTES]) + above[i]) >> 1;
    else if (guess === 4) for (let i = 0; i < width; i++) line[i] += i < BYTES ? above[i] : nearest(line[i - BYTES], above[i], above[i - BYTES]);
    for (let i = 0; i < DEM; i++) {
      const k = i * BYTES;
      heights[j * DEM + i] = -10000 + (line[k] * 65536 + line[k + 1] * 256 + line[k + 2]) * 0.1;
    }
    above = line;
  }
  iron(heights, 1, DEM);
  iron(heights, DEM, 1);
  return heights;
}

/**
 * In some countries the heights were blown up from coarser ones, each of which is
 * now a small plateau, with a step up to the next: whole mountain ranges in terraces.
 * Averaged over just as far as a plateau is wide, they're slopes again. At the tile's
 * edge nothing moves, or it wouldn't fit its neighbour any more. Nor does the sea: a small island all by
 * itself has a beat as well, and would be spread over the water around it. `step` leads from
 * one cell to the next, `line` to the next row of them
 */
function iron(heights, step, line) {
  const wide = plateaus(heights, step, line);
  if (!wide) return;
  const last = DEM - 1;
  const before = heights.slice();
  // Once for the slopes, and once more to take the edge off where they meet
  for (const width of [wide, wide * 0.7]) {
    const whole = Math.floor(width / 2 - 0.5);  // so many cells on either side, and a part of the next
    const part = width / 2 - 0.5 - whole;
    const reach = whole + 1;
    const row = new Float64Array(DEM + 2 * reach);
    for (let j = 0; j < DEM; j++) {
      const start = j * line;
      for (let i = 0; i < DEM; i++) row[reach + i] = heights[start + i * step];
      for (let k = 1; k <= reach; k++) {
        row[reach - k] = 2 * row[reach] - row[reach + k];
        row[reach + last + k] = 2 * row[reach + last] - row[reach + last - k];
      }
      let sum = 0;
      for (let k = 1; k <= 2 * whole; k++) sum += row[k];
      for (let i = 0; i < DEM; i++) {
        sum += row[i + 1 + 2 * whole];
        heights[start + i * step] = (sum + part * (row[i] + row[i + 2 * reach])) / width;
        sum -= row[i + 1];
      }
    }
  }
  for (let k = 0; k < before.length; k++) if (before[k] <= 0.5) heights[k] = before[k];
}

/** How many cells wide the plateaus are, or 0 if there are none: what does the climb from one cell to the next repeat after? */
function plateaus(heights, step, line) {
  const climb = new Float64Array(DEM - 1);
  let all = 0;
  for (let j = 0; j < DEM; j++) {
    for (let i = 0; i < DEM - 1; i++) {
      const h = Math.abs(heights[j * line + (i + 1) * step] - heights[j * line + i * step]);
      climb[i] += h;
      all += h;
    }
  }
  let uneven = 0;
  for (let i = 1; i < DEM - 2; i++) uneven += Math.abs(climb[i] - (climb[i - 1] + climb[i + 1]) / 2);
  if (all < DEM * DEM * 0.02 || uneven < 0.12 * all) return 0;
  let most = 0;
  let best = 0;
  const listen = (f) => {
    let x = 0;
    let y = 0;
    for (let i = 0; i < climb.length; i++) {
      const w = climb[i] * (1 - Math.cos((2 * Math.PI * (i + 0.5)) / climb.length)); // fading in and out
      x += w * Math.cos(2 * Math.PI * f * i);
      y += w * Math.sin(2 * Math.PI * f * i);
    }
    const strong = Math.hypot(x, y);
    if (strong > most) { most = strong; best = f; }
  };
  for (let f = 1 / 48; f <= 0.5; f += 1 / 512) listen(f);
  for (let k = -5, f = best; k <= 5; k++) listen(f + k / 3072);
  return most > 0.25 * all ? 1 / best : 0;
}

/** Which of the three is closest to where they lead */
function nearest(left, up, corner) {
  const a = Math.abs(up - corner);
  const b = Math.abs(left - corner);
  const c = Math.abs(left + up - 2 * corner);
  return a <= b && a <= c ? left : b <= c ? up : corner;
}
