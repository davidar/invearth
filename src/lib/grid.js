/**
 * Heights of the ground, n x n of them, each measured in the middle of its cell.
 * So a tile's rim is half a cell away from the nearest of them, and its
 * neighbour's as well: there the ground goes on as steep as it was, or on every
 * slope there'd be a step between the two.
 */

/** A tile's mesh has so many squares across */
export const SEGMENTS = 64;

/** In a slope map's fourth channel the sea is 1, and rivers are up to this where they fall */
export const FALLS = 0.4;

/** A lake lower than this lies in a hollow. Above, it's the sea, and so is the Caspian, at -28 m */
export const HOLLOW = -40;

/**
 * How high to draw low land, in metres. Waves are up to two and a half, and would come
 * up through fields and streets. And land below the sea, behind dikes or in deserts,
 * can't be drawn where it is. In hollows it's a little higher still: that's how lakes
 * are told from the sea
 */
export function dry(h) {
  if (h > 20) return h;
  return h > 0 ? Math.cbrt(h * h * h + 17) : 2.57 + 1.8 * Math.min(Math.max((h + 20) / (HOLLOW + 20), 0), 1);
}

/** What comes before a, given those after it. Cliffs don't go on: they'd end in a spike */
function onward(a, b, c) {
  const last = a - b;
  const most = 2 * (b - c);
  return last * most <= 0 ? 0 : Math.abs(last) < Math.abs(most) ? last : most;
}

/** The height of a cell, which may also be a few cells past the rim */
export function cell(grid, n, i, j) {
  if (j < 0) return cell(grid, n, i, 0) - j * onward(cell(grid, n, i, 0), cell(grid, n, i, 1), cell(grid, n, i, 2));
  if (j >= n) return cell(grid, n, i, n - 1) + (j - n + 1) * onward(cell(grid, n, i, n - 1), cell(grid, n, i, n - 2), cell(grid, n, i, n - 3));
  const o = j * n;
  if (i < 0) return grid[o] - i * onward(grid[o], grid[o + 1], grid[o + 2]);
  if (i >= n) return grid[o + n - 1] + (i - n + 1) * onward(grid[o + n - 1], grid[o + n - 2], grid[o + n - 3]);
  return grid[o + i];
}

/** The height at a point of the tile, 0 to 1 across it */
export function sample(grid, n, u, v) {
  const x = u * n - 0.5;
  const y = v * n - 0.5;
  const i = Math.floor(x);
  const j = Math.floor(y);
  const fx = x - i;
  const fy = y - j;
  if (i >= 0 && j >= 0 && i < n - 1 && j < n - 1) {
    const o = j * n + i;
    return (grid[o] * (1 - fx) + grid[o + 1] * fx) * (1 - fy) + (grid[o + n] * (1 - fx) + grid[o + n + 1] * fx) * fy;
  }
  return (cell(grid, n, i, j) * (1 - fx) + cell(grid, n, i + 1, j) * fx) * (1 - fy)
       + (cell(grid, n, i, j + 1) * (1 - fx) + cell(grid, n, i + 1, j + 1) * fx) * fy;
}
