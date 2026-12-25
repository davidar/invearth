/**
 * The two capes the film flies between, traced from satellite imagery.
 *
 * Distances here are metres east (x) and south (y) of each lighthouse. The
 * elevation data smooths both headlands into ramps, so near the towers the
 * ground is rebuilt from two outlines: the waterline, and the top of the cliff.
 *
 * Imported by the tile worker too: keep it free of anything from the page.
 */
const M_PER_DEG = (Math.PI * 6371000) / 180;

export const OTWAY = {
  name: 'Cape Otway',
  lat: -38.856762,
  lon: 143.511926,
  ground: 72,            // metres above the sea at the foot of the tower
  radius: [330, 460],    // sculpted inside, elevation data outside
  // Three white flashes every eighteen seconds: the optic turns once, carrying
  // three beams that pass at these times
  light: { height: 14.5, turn: 18, beams: [0, 2.6, 5.2] },
  water: [
    [-900, -560], [-600, -300], [-420, -153], [-385, -127], [-349, -102], [-302, -96], [-270, -92],
    [-252, -77], [-226, -62], [-205, -53], [-185, -27], [-161, -2], [-138, 23], [-120, 46],
    [-111, 70], [-118, 102], [-108, 122], [-91, 124], [-77, 110], [-67, 95], [-52, 104], [-42, 122],
    [-27, 123], [-19, 108], [-8, 98], [3, 82], [19, 78], [31, 60], [45, 44], [68, 40], [85, 36],
    [105, 27], [128, 31], [138, 33], [168, 26], [184, 15], [216, 3], [239, -9], [286, -42],
    [327, -68], [374, -95], [421, -104], [480, -115], [700, -160], [900, -230],
  ],
  top: [
    [-900, -640], [-600, -380], [-420, -235], [-361, -205], [-300, -190], [-262, -165], [-215, -140],
    [-196, -100], [-190, -76], [-146, -60], [-120, -52], [-92, -46], [-66, -34], [-45, -8], [-22, 12],
    [-4, 16], [11, 11], [16, -6], [25, -27], [40, -38], [62, -34], [84, -37], [104, -44], [122, -41],
    [150, -46], [172, -43], [196, -38], [222, -52], [250, -74], [290, -100], [340, -128],
    [400, -160], [480, -200], [700, -260], [900, -330],
  ],
  // Rocks awash: x, y, radius, height
  reefs: [
    [-202, 38, 9, 1.4], [-193, 108, 8, 1.0], [-232, 126, 10, 1.6], [-264, 44, 7, 0.8], [-402, -24, 12, 1.5],
    [86, 208, 13, 2.2], [139, 158, 9, 1.4], [242, 141, 9, 1.8], [395, -1, 8, 1.2], [442, 5, 10, 1.6],
    [98, 105, 7, 1.0], [159, 44, 9, 1.4], [206, 58, 10, 1.6], [277, 8, 8, 1.2], [339, -53, 9, 1.5],
    [312, -24, 8, 1.2], [-88, 140, 7, 2.4], [-35, 136, 6, 1.8], [-128, 88, 8, 2.8],
  ],
  plateau(x, y) {
    return 72 + 11 * smooth(-y / 170) - 14 * smooth((Math.abs(x - 20) - 120) / 300);
  },
  rock: [0.36, 0.27, 0.17],
  beds: 1,
};

export const ALBERNAZ = {
  name: 'Ponta do Albernaz',
  lat: 39.520007,
  lon: -31.235751,
  ground: 88,
  radius: [340, 440],
  // One white flash every five seconds: four beams on an optic that turns in twenty
  light: { height: 14.1, turn: 20, beams: [0, 5, 10, 15] },
  water: [
    [900, -120], [420, -93], [366, -93], [323, -91], [301, -82], [279, -82], [253, -86], [223, -91],
    [192, -93], [166, -91], [131, -95], [110, -95], [88, -89], [53, -80], [18, -73], [-16, -65],
    [-51, -58], [-77, -58], [-104, -52], [-121, -36], [-125, -6], [-123, 24], [-119, 55], [-108, 76],
    [-86, 98], [-73, 120], [-62, 150], [-47, 168], [-46, 189], [-25, 203], [-12, 229], [1, 255],
    [18, 290], [20, 324], [31, 355], [62, 372], [101, 385], [131, 416], [200, 480], [420, 640], [800, 900],
  ],
  top: [
    [900, -70], [420, -66], [375, -63], [349, -62], [318, -52], [279, -53], [257, -62], [231, -60],
    [210, -50], [175, -50], [144, -54], [123, -43], [96, -40], [70, -41], [44, -40], [23, -34],
    [1, -31], [-25, -29], [-44, -26], [-51, -16], [-45, 11], [-39, 37], [-31, 63], [-12, 98], [5, 124],
    [23, 144], [40, 174], [57, 198], [70, 220], [83, 250], [101, 290], [123, 320], [153, 350],
    [183, 381], [210, 398], [253, 420], [440, 560], [820, 820],
  ],
  reefs: [
    [-205, -112, 26, 3.4], [-180, -96, 18, 2.6], [-104, -140, 12, 2.4], [-212, 8, 22, 4.2],
    [-190, 14, 14, 2.6], [-204, 80, 18, 3.6], [-182, 60, 12, 2.2], [-255, 165, 12, 3.0],
    [-108, 207, 12, 2.4], [70, -146, 9, 2.0], [-98, 298, 9, 2.0], [-2, 392, 20, 3.0],
    [-178, -36, 11, 2.4], [-95, 362, 6, 1.6],
  ],
  plateau(x, y) {
    return 88 + 4 * smooth((x + y * 0.6 - 20) / 260) + 1.2 * Math.sin(x / 47) * Math.cos(y / 61);
  },
  rock: [0.105, 0.092, 0.080],
  beds: 0.55,
  flows: 6,
};

export const SITES = [OTWAY, ALBERNAZ];

function smooth(t) {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

/** Metres east and south of a lighthouse */
export function toSite(site, lat, lon) {
  let d = lon - site.lon;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return [d * Math.cos((site.lat * Math.PI) / 180) * M_PER_DEG, (site.lat - lat) * M_PER_DEG];
}

// ---- a little value noise, the same everywhere ----

function hash(i, j) {
  let h = Math.imul(i, 374761393) + Math.imul(j, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x, y) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = smooth(x - i);
  const v = smooth(y - j);
  const p = hash(i, j);
  const q = hash(i, j + 1);
  const a = p + (hash(i + 1, j) - p) * u;
  const b = q + (hash(i + 1, j + 1) - q) * u;
  return (a + (b - a) * v) * 2 - 1;
}
function fbm(x, y, octaves) {
  let sum = 0;
  let amp = 0.55;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(x, y);
    amp *= 0.5;
    x = x * 2.03 + 17.1;
    y = y * 2.03 - 9.7;
  }
  return sum;
}

/** An outline as numbers in a row, which are much quicker to go through: start, direction and length squared of each edge */
function trace(line) {
  return Float64Array.from(line.slice(1).flatMap(([x, y], i) => {
    const [bx, by] = [x - line[i][0], y - line[i][1]];
    return [...line[i], bx, by, bx * bx + by * by];
  }));
}
/**
 * Distance to an open outline, and whether we're on the land side of it. The
 * distance is a blend of those to all its parts: that to the nearest alone has
 * a sharp crease wherever another becomes the nearest.
 */
function measure(line, x, y) {
  const edges = line.edges ??= trace(line);
  let best = Infinity;
  let nearest = 0;
  let end = false;
  let sum = 0;
  for (let i = 0; i < edges.length; i += 5) {
    const px = x - edges[i];
    const py = y - edges[i + 1];
    const bx = edges[i + 2];
    const by = edges[i + 3];
    const t = Math.min(1, Math.max(0, (px * bx + py * by) / edges[i + 4]));
    const dx = px - bx * t;
    const dy = py - by * t;
    const d = dx * dx + dy * dy;
    const near = 1 / (d + 1e-9);
    sum += near * near * near;
    if (d < best - 1e-6) {
      best = d;
      nearest = i;
      end = t === 1;
    }
  }
  const sideOf = (i) => edges[i + 2] * (y - edges[i + 1]) - edges[i + 3] * (x - edges[i]);
  let side = sideOf(nearest);
  // The nearest point is a corner. Off a left turn you're on the left only
  // if you're left of both edges; off a right turn, of either.
  const after = nearest + 5;
  if (end && after < edges.length) {
    const turn = edges[nearest + 2] * edges[after + 3] - edges[nearest + 3] * edges[after + 2];
    side = turn > 0 ? Math.min(side, sideOf(after)) : Math.max(side, sideOf(after));
  }
  return [sum ** (-1 / 6), side < 0];
}

/**
 * A cliff of lava, which came down in one flow upon another. Each breaks off in
 * a wall, and on the rubble between two there's a ledge. They come and go along
 * the coast. `face` goes from 0 at the foot to 1 at the top.
 */
function terraces(face, x, y, flows) {
  const level = face * flows + 0.6 * noise(x / 61 + 5, y / 61) + 0.25 * noise(x / 19, y / 19 + 3);
  const i = Math.floor(level);
  const u = level - i;
  const wall = i + 0.2 * u + 0.8 * smooth((u - 0.44) / 0.42);
  const sharp = smooth(0.75 + 1.2 * noise(x / 43 - 9, y / 43)) * smooth(face / 0.12) * smooth((1 - face) / 0.08);
  return face + ((wall - level) / flows) * sharp;
}

/** Height in metres near a lighthouse, given what the elevation data says */
export function sculpt(site, x, y, dem) {
  const away = Math.sqrt(x * x + y * y); // hypot is slow
  if (away > site.radius[1]) return dem;
  const w = 1 - smooth((away - site.radius[0]) / (site.radius[1] - site.radius[0]));

  // Wandering outlines: gullies and buttresses rather than straight edges
  const wx = x + 8 * fbm(x / 37, y / 37, 3);
  const wy = y + 8 * fbm(x / 37 + 40, y / 37 - 31, 3);
  const [toWater, ashore] = measure(site.water, wx, wy);
  let h;
  if (!ashore) {
    h = -Math.min(0.6 + toWater * 0.11, 22);
  } else {
    const plateau = site.plateau(x, y);
    const [toTop, above] = measure(site.top, wx, wy);
    if (above) {
      h = plateau - 3.4 * Math.exp(-toTop / 9) + 0.3 * fbm(x / 14, y / 14, 2);
    } else {
      let f = toWater / (toWater + toTop + 1e-3);
      // Gullies, where water comes down
      if (site.flows) f -= 0.17 * Math.sin(Math.PI * f) * (1 - Math.abs(noise(x / 29 + 11, y / 29 - 4))) ** 5;
      // Boulders at the foot, a steep face with ledges, a rounded lip
      let face = 0.72 * smooth((f - 0.12) / 0.84) + 0.28 * Math.max(0, f - 0.12) / 0.88;
      if (site.flows) face = terraces(face, x, y, site.flows);
      const ledge = 0.034 * smooth(0.5 + 1.1 * noise(x / 19 + 7, y / 19)) * Math.sin(face * 19 + 5 * noise(x / 41, y / 41)) * Math.sin(Math.PI * face);
      // It comes out of the water at a slope that the mesh can follow: a step would give it teeth
      h = 1.0 - 1.6 * Math.exp(-toWater / 2.4) + (plateau - 4.4) * (0.07 * Math.min(1, f / 0.2) + 0.93 * face + ledge)
        + (1 - face) * (1 - Math.exp(-toWater / 2.4)) * 2.2 * Math.max(0, fbm(x / 9, y / 9, 2));
    }
  }
  const reefs = site.rocks ??= Float64Array.from(site.reefs.flat()); // in a row, like the outlines: much quicker
  for (let i = 0; i < reefs.length; i += 4) {
    const rx = reefs[i];
    const ry = reefs[i + 1];
    const r = reefs[i + 2];
    const away2 = (x - rx) * (x - rx) + (y - ry) * (y - ry);
    if (away2 > 5.76 * r * r) continue; // out of reach, however ragged it is
    const d = Math.sqrt(away2) / (r * (1 + 0.5 * noise(x / 7, y / 7)));
    if (d > 1.6) continue;
    const top = reefs[i + 3];
    // Ragged teeth, and between them a shelf that the waves wash over
    const tooth = Math.max(0, 1 - 1.9 * Math.abs(noise(x / 6.1 + rx, y / 6.1 + ry)));
    h = Math.max(h, top * (1 - d * d) * (0.42 + 1.15 * tooth * tooth) + 0.7 * noise(x / 2.7, y / 2.7) - 0.25);
  }
  // Level ground for the buildings
  const foot = smooth((away - 9) / 9);
  h = site.ground + (h - site.ground) * foot;
  return dem + (h - dem) * w;
}
