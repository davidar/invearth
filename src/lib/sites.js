/**
 * The two capes the film flies between, traced from satellite imagery for a
 * kilometre each way.
 *
 * Distances here are metres east (x) and south (y) of each lighthouse. The
 * elevation data smooths both headlands into ramps, so near the towers the
 * ground is rebuilt from two outlines: the waterline, and the top of the cliff.
 *
 * Imported by the tile worker too: keep it free of anything from the page.
 */
const M_PER_DEG = (Math.PI * 6371000) / 180;

// Up to where a site's own formula says how high the plateau is, m
const KNOWN = [330, 460];

export const OTWAY = {
  name: 'Cape Otway',
  lat: -38.856762,
  lon: 143.511926,
  ground: 72,            // metres above the sea at the foot of the tower
  radius: [1000, 1200],  // sculpted inside, elevation data outside
  // Three white flashes every eighteen seconds: the optic turns once, carrying
  // three beams that pass at these times
  light: { height: 14.5, turn: 18, beams: [0, 2.6, 5.2] },
  water: [
    [-1098, -1085], [-1090, -1038], [-1081, -1008], [-1065, -988], [-1062, -967], [-1069, -956], [-1088, -954],
    [-1085, -931], [-1069, -915], [-1048, -898], [-1040, -881], [-1023, -865], [-1012, -850], [-981, -840],
    [-958, -835], [-942, -837], [-923, -846], [-908, -850], [-888, -852], [-865, -842], [-854, -823], [-850, -804],
    [-848, -781], [-852, -758], [-862, -742], [-871, -723], [-865, -704], [-844, -696], [-831, -681], [-835, -658],
    [-842, -635], [-852, -615], [-856, -588], [-842, -569], [-815, -554], [-802, -538], [-794, -515], [-804, -500],
    [-821, -492], [-815, -473], [-796, -450], [-777, -431], [-754, -427], [-731, -425], [-712, -428], [-692, -416],
    [-687, -408], [-675, -393], [-671, -368], [-654, -355], [-635, -339], [-610, -331], [-599, -336], [-592, -351],
    [-572, -358], [-552, -350], [-540, -338], [-535, -324], [-519, -305], [-510, -289], [-515, -274], [-519, -255],
    [-515, -228], [-510, -212], [-504, -193], [-485, -178], [-465, -162], [-446, -150], [-431, -151], [-412, -151],
    [-402, -141], [-385, -128], [-365, -116], [-349, -102], [-302, -96], [-270, -92], [-252, -77], [-226, -62],
    [-205, -53], [-185, -27], [-161, -2], [-138, 23], [-120, 46], [-111, 70], [-118, 102], [-108, 122], [-91, 124],
    [-77, 110], [-67, 95], [-52, 104], [-42, 122], [-27, 123], [-19, 108], [-8, 98], [3, 82], [19, 78], [31, 60],
    [45, 44], [68, 40], [85, 36], [105, 27], [128, 31], [138, 33], [168, 26], [184, 15], [216, 3], [239, -9],
    [286, -42], [327, -65], [342, -73], [369, -85], [400, -91], [427, -97], [450, -104], [465, -112], [485, -123],
    [500, -135], [515, -146], [535, -155], [550, -164], [569, -172], [585, -179], [600, -181], [627, -183],
    [646, -182], [669, -182], [688, -176], [708, -168], [727, -158], [746, -147], [758, -133], [765, -118],
    [781, -107], [800, -100], [823, -91], [838, -82], [865, -80], [900, -82], [919, -89], [942, -94], [965, -95],
    [996, -98], [1019, -97], [1037, -90], [1048, -93], [1058, -103], [1077, -112], [1096, -116], [1119, -116],
    [1142, -114], [1162, -112], [1185, -107], [1208, -104], [1223, -97], [1237, -82], [1250, -62], [1262, -45],
    [1277, -39], [1288, -51], [1296, -74], [1312, -89], [1331, -83], [1358, -72],
  ],
  top: [
    [-1019, -1085, 81], [-1004, -1050, 84], [-998, -1015, 76], [-1004, -985, 54], [-1019, -965, 30],
    [-1035, -954, 51], [-1004, -938, 58], [-981, -910, 53], [-942, -906, 57], [-912, -911, 66], [-865, -908, 73],
    [-835, -898, 73], [-792, -887, 78], [-775, -869, 82], [-773, -835, 84], [-769, -781, 84], [-763, -731, 82],
    [-750, -692, 81], [-723, -683, 87], [-723, -635, 84], [-706, -592, 82], [-723, -565, 74], [-733, -535, 68],
    [-737, -500, 65], [-713, -478, 68], [-688, -475, 70], [-660, -472, 77], [-623, -465, 84], [-604, -445, 82],
    [-590, -426, 81], [-560, -423, 81], [-537, -428, 83], [-504, -438, 86], [-481, -443, 89], [-467, -420, 88],
    [-442, -393, 86], [-423, -366, 84], [-404, -347, 83], [-415, -312, 76], [-442, -285, 69], [-442, -251, 70],
    [-431, -237, 71], [-408, -224, 73], [-385, -212, 75], [-361, -207, 78], [-300, -190, 85], [-262, -165, 83],
    [-215, -140, 80], [-196, -100, 65], [-190, -76, 62], [-146, -60, 67], [-120, -52, 70], [-92, -46, 75],
    [-66, -34, 70], [-45, -8, 60], [-22, 12, 57], [-4, 16, 57], [11, 11, 45], [16, -6, 43], [25, -27, 62],
    [40, -38, 76], [62, -34, 71], [84, -37, 70], [104, -44, 70], [122, -41, 70], [150, -46, 72], [172, -43, 70],
    [196, -38, 69], [222, -52, 70], [250, -74, 71], [290, -100, 70], [340, -128, 73], [400, -162, 68],
    [431, -178, 67], [454, -203, 68], [481, -216, 66], [515, -243, 65], [554, -268, 67], [600, -287, 69],
    [646, -289, 69], [688, -276, 72], [715, -255, 69], [738, -247, 66], [758, -230, 63], [775, -226, 64],
    [798, -193, 62], [813, -174, 61], [833, -158, 61], [860, -145, 59], [873, -128, 56], [892, -137, 58],
    [915, -137, 58], [935, -155, 61], [958, -174, 69], [981, -170, 62], [1012, -155, 49], [1038, -135, 39],
    [1058, -133, 43], [1081, -143, 43], [1108, -174, 47], [1123, -189, 48], [1150, -203, 48], [1169, -182, 45],
    [1192, -170, 44], [1223, -170, 44], [1246, -164, 41], [1265, -137, 38], [1281, -120, 38], [1315, -137, 40],
    [1358, -133, 37],
  ],
  // Rocks awash: x, y, radius, height
  reefs: [
    [-819, -383, 24, 9], [-802, -388, 17, 8], [-837, -379, 15, 6], [-1137, -865, 12, 3.2], [-1115, -862, 13, 3.4],
    [-1065, -833, 9, 1.8], [-1054, -846, 7, 1.4], [-1019, -812, 7, 1.2], [-925, -484, 9, 2.2], [-954, -473, 7, 1.8],
    [-973, -463, 7, 1.8], [-917, -415, 9, 2], [-883, -410, 10, 2.2], [-854, -435, 8, 1.6], [-973, -654, 12, 2.4],
    [-974, -625, 7, 1.8], [-875, -537, 7, 1.2], [-881, -527, 6, 1.2], [-846, -400, 8, 1.4], [-1081, -837, 6, 1.4],
    [-692, -326, 9, 2.4], [-650, -328, 7, 1.6], [-684, -372, 8, 2.2], [-676, -355, 6, 1.6], [-585, -331, 7, 1.6],
    [-597, -328, 5, 1.2], [-569, -158, 10, 2.4], [-565, -139, 7, 1.6], [-540, -133, 8, 1.6], [-527, -132, 6, 1.2],
    [-558, -102, 11, 2.6], [-606, -135, 7, 1.8], [-529, -192, 6, 1.4], [-512, -216, 8, 1.8], [-540, -285, 6, 1.4],
    [-540, -255, 6, 1.4], [-444, -76, 6, 1.2], [-403, -3, 6, 1.2], [-519, -295, 6, 2], [-202, 38, 9, 1.4],
    [-193, 108, 8, 1], [-232, 126, 10, 1.6], [-264, 44, 7, 0.8], [-402, -24, 12, 1.5], [86, 208, 13, 2.2],
    [139, 158, 9, 1.4], [242, 141, 9, 1.8], [395, -1, 8, 1.2], [442, 5, 10, 1.6], [98, 105, 7, 1], [159, 44, 9, 1.4],
    [206, 58, 10, 1.6], [277, 8, 8, 1.2], [339, -53, 9, 1.5], [312, -24, 8, 1.2], [-88, 140, 7, 2.4],
    [-35, 136, 6, 1.8], [-128, 88, 8, 2.8], [427, -28, 7, 1.2], [475, -74, 5, 1.2], [558, -5, 9, 1.8],
    [660, -122, 7, 1.6], [398, -28, 5, 1], [1053, -2, 6, 1.4], [1258, -35, 10, 2], [1246, -41, 7, 1.4],
  ],
  plateau(x, y) {
    return 72 + 11 * smooth(-y / 170) - 14 * smooth((Math.abs(x - 20) - 120) / 300);
  },
  shelving: 0.055,       // how steeply the bottom falls off. Surf breaks far out here
  rock: [0.36, 0.27, 0.17],
  beds: 1,
};

export const ALBERNAZ = {
  name: 'Ponta do Albernaz',
  lat: 39.520007,
  lon: -31.235751,
  ground: 88,
  radius: [1000, 1200],
  // One white flash every five seconds: four beams on an optic that turns in twenty
  light: { height: 14.1, turn: 20, beams: [0, 5, 10, 15] },
  water: [
    [1407, -26], [1371, -26], [1336, -24], [1300, -27], [1279, -33], [1254, -38], [1229, -45], [1200, -38],
    [1157, -33], [1121, -33], [1104, -36], [1071, -44], [1043, -49], [1014, -48], [1000, -52], [971, -45], [936, -47],
    [914, -52], [889, -58], [861, -61], [851, -64], [816, -67], [780, -65], [744, -69], [709, -70], [691, -72],
    [666, -76], [637, -78], [601, -86], [573, -92], [551, -88], [530, -86], [501, -92], [480, -95], [459, -96],
    [437, -99], [416, -101], [398, -96], [366, -93], [323, -91], [301, -82], [279, -82], [253, -86], [223, -91],
    [192, -93], [166, -91], [131, -95], [110, -95], [88, -89], [53, -80], [18, -73], [-16, -65], [-51, -58],
    [-77, -58], [-104, -52], [-121, -36], [-125, -6], [-123, 24], [-119, 55], [-108, 76], [-86, 98], [-73, 120],
    [-62, 150], [-47, 168], [-46, 189], [-25, 203], [-12, 229], [1, 255], [18, 290], [20, 324], [31, 355], [62, 372],
    [101, 385], [125, 423], [145, 450], [168, 479], [191, 504], [210, 531], [225, 550], [241, 569], [250, 592],
    [258, 619], [258, 654], [262, 671], [254, 688], [243, 704], [229, 727], [222, 754], [220, 781], [222, 819],
    [225, 842], [214, 873], [208, 904], [198, 931], [187, 950], [175, 960], [168, 981], [156, 1004], [152, 1031],
    [148, 1054], [133, 1085], [118, 1115], [102, 1146], [87, 1177], [68, 1212], [45, 1246], [18, 1285], [-5, 1315],
  ],
  top: [
    [1407, -7, 66], [1357, -4, 69], [1329, 1, 73], [1300, -8, 77], [1257, -10, 80], [1229, -10, 80], [1193, -11, 77],
    [1168, -7, 77], [1143, -9, 75], [1114, -13, 74], [1086, -19, 72], [1068, -26, 69], [1050, -32, 69],
    [1025, -33, 68], [1000, -39, 67], [979, -36, 67], [954, -38, 63], [925, -40, 60], [900, -40, 59], [871, -37, 63],
    [851, -41, 68], [816, -45, 72], [780, -47, 70], [744, -49, 67], [726, -36, 64], [709, -23, 54], [691, -22, 53],
    [668, -31, 66], [655, -43, 76], [637, -47, 76], [612, -50, 77], [587, -50, 78], [566, -52, 80], [544, -51, 82],
    [530, -54, 82], [509, -60, 82], [487, -67, 82], [466, -71, 83], [437, -70, 84], [420, -66, 85], [375, -63, 87],
    [349, -62, 87], [318, -52, 88], [279, -53, 90], [257, -62, 88], [231, -60, 89], [210, -50, 89], [175, -50, 86],
    [144, -54, 85], [123, -43, 84], [96, -40, 83], [70, -41, 83], [44, -40, 83], [23, -34, 81], [1, -31, 77],
    [-25, -29, 64], [-44, -26, 67], [-51, -16, 77], [-45, 11, 79], [-39, 37, 80], [-31, 63, 81], [-12, 98, 84],
    [5, 124, 84], [23, 144, 83], [40, 174, 88], [57, 198, 92], [70, 220, 93], [83, 250, 95], [101, 290, 93],
    [123, 320, 93], [153, 350, 98], [183, 381, 104], [210, 398, 106], [245, 415, 109], [264, 427, 109],
    [291, 438, 109], [310, 454, 110], [325, 481, 113], [337, 508, 118], [339, 531, 121], [345, 562, 123],
    [356, 592, 126], [368, 619, 128], [387, 638, 131], [395, 669, 141], [398, 704, 148], [395, 735, 154],
    [391, 765, 159], [377, 800, 160], [370, 850, 162], [368, 896, 166], [367, 942, 172], [360, 973, 176],
    [352, 1015, 179], [348, 1054, 179], [337, 1092, 185], [333, 1127, 193], [325, 1165, 198], [331, 1208, 201],
    [333, 1238, 207], [322, 1273, 211], [314, 1308, 213],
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
  // How far to trust the elevation data. In the south the cliffs give way to broad, terraced slopes
  sound(x, y) {
    return smooth((y - 430) / 130);
  },
  shelving: 0.11,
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
export function noise(x, y) {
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

/**
 * An outline as numbers in a row, which are much quicker to go through: of each
 * edge the start, direction and length squared, and how high it lies
 */
const EDGE = 7;
function trace(line) {
  return Float64Array.from(line.slice(1).flatMap(([x, y, h = 0], i) => {
    const [ax, ay, ah = 0] = line[i];
    const [bx, by] = [x - ax, y - ay];
    return [ax, ay, bx, by, bx * bx + by * by, ah, h - ah];
  }));
}
/** From a point to an edge, squared */
function apart(edges, i, x, y) {
  const px = x - edges[i];
  const py = y - edges[i + 1];
  const t = Math.min(1, Math.max(0, (px * edges[i + 2] + py * edges[i + 3]) / edges[i + 4]));
  return (px - edges[i + 2] * t) ** 2 + (py - edges[i + 3] * t) ** 2;
}

const REACH = 250;         // m: an outline further off than this makes no difference
const CELL = 50;
const AROUND = CELL * 0.75; // from the middle of a cell to its corners, and a little more
/** What is near a point: the edges of an outline, or all of it that counts for one side */
function near(line, x, y) {
  const edges = line.edges ??= trace(line);
  const cells = line.cells ??= new Map();
  const [i, j] = [Math.round(x / CELL), Math.round(y / CELL)];
  const key = i * 4096 + j;
  let cell = cells.get(key);
  if (!cell) {
    const list = [];
    for (let k = 0; k < edges.length; k += EDGE) if (apart(edges, k, i * CELL, j * CELL) < (REACH + AROUND) ** 2) list.push(k);
    cell = { edges: Int32Array.from(list), side: null };
    if (!list.length) cell.side = sideOf(edges, Array.from({ length: edges.length / EDGE }, (_, k) => k * EDGE), i * CELL, j * CELL);
    cells.set(key, cell);
  }
  return cell;
}
/** Which side of an outline a point is on: negative ashore. Goes by the nearest of some edges */
function sideOf(edges, list, x, y) {
  let best = Infinity;
  let nearest = 0;
  for (const k of list) {
    const d = apart(edges, k, x, y);
    if (d < best - 1e-6) { best = d; nearest = k; }
  }
  return beside(edges, nearest, x, y);
}
function beside(edges, i, x, y) {
  const side = (k) => edges[k + 2] * (y - edges[k + 1]) - edges[k + 3] * (x - edges[k]);
  const after = i + EDGE;
  const end = (x - edges[i]) * edges[i + 2] + (y - edges[i + 1]) * edges[i + 3] >= edges[i + 4];
  // The nearest point is a corner. Off a left turn you're on the left only
  // if you're left of both edges; off a right turn, of either.
  if (!end || after >= edges.length) return side(i);
  const turn = edges[i + 2] * edges[after + 3] - edges[i + 3] * edges[after + 2];
  return turn > 0 ? Math.min(side(i), side(after)) : Math.max(side(i), side(after));
}

/**
 * Distance to an open outline, whether we're on the land side of it, and how
 * high it is there. The distance is a blend of those to all its parts: that to
 * the nearest alone has a sharp crease wherever another becomes the nearest.
 */
function measure(line, x, y) {
  const { edges: list, side } = near(line, x, y);
  const { edges } = line;
  let best = REACH * REACH;
  let nearest = -1;
  let sum = 0;
  let high = 0;
  for (let n = 0; n < list.length; n++) {
    const i = list[n];
    const px = x - edges[i];
    const py = y - edges[i + 1];
    const bx = edges[i + 2];
    const by = edges[i + 3];
    const t = Math.min(1, Math.max(0, (px * bx + py * by) / edges[i + 4]));
    const dx = px - bx * t;
    const dy = py - by * t;
    const d = dx * dx + dy * dy;
    const close = 1 / (d + 1e-9) - 1 / (REACH * REACH);
    if (close <= 0) continue;
    const weight = close * close * close;
    sum += weight;
    high += weight * (edges[i + 5] + edges[i + 6] * t);
    if (d < best - 1e-6) { best = d; nearest = i; }
  }
  if (nearest < 0) return [REACH, (side ?? sideOf(edges, list, x, y)) < 0, 0];
  return [1 / Math.sqrt(Math.cbrt(sum) + 1 / (REACH * REACH)), beside(edges, nearest, x, y) < 0, high / sum];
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
  // By the tower we know how the land lies
  const known = 1 - smooth((away - KNOWN[0]) / (KNOWN[1] - KNOWN[0]));
  if (!ashore) {
    h = -Math.min(0.6 + toWater * (site.shelving + (0.11 - site.shelving) * known), 22);
  } else {
    const [toTop, above, rim] = measure(site.top, wx, wy);
    // Further off we know the plateau's rim, and inland the elevation data are right
    const inland = above ? smooth(toTop / 110) : 0;
    let plateau = known < 1 ? rim + (dem - rim) * inland : 0;
    if (known > 0) plateau += (site.plateau(x, y) - plateau) * known;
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
    // Slopes too wide to be smeared. Only their foot is: it's a beach of boulders and a low cliff
    const sound = site.sound ? site.sound(x, y) : 0;
    if (sound > 0) {
      const foot = -0.6 + 0.2 * Math.min(toWater, 20) + 2.4 * Math.max(0, toWater - 20 - 9 * noise(x / 31, y / 31 + 8)) + Math.min(1, toWater / 8) * Math.max(0, fbm(x / 9, y / 9, 2));
      const relief = above ? 0 : 11 * fbm(x / 52, y / 52, 4) * smooth(toTop / 40) * smooth((toWater - 20) / 40);
      h += (Math.min(Math.max(dem + relief, 3), foot) - h) * sound;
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
