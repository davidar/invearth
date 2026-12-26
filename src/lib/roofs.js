/**
 * The map knows how high a building is, but not what shape its roof has. That can often
 * be told from what the building is for, and from how its parts stand on each other.
 *
 * Outlines are [x, y, x, y …] in map units, y pointing south, and `unit` is how many
 * metres one of those is. What's on top of a piece of a building is its cap: walls go up to
 * `from`, and from there it's the same outline over and over, at heights and scaled about x, y
 * (first by `foot`, if that isn't 1).
 */
export const SACRED = 6;    // high windows, and lit from below by night
export const GRAND = 7;     // high storeys: palaces, museums, stations
export const BARE = 8;      // hardly a window: barns, garages, ruins
export const CARVED = 9;    // none at all, but lit: gates, columns, temples of the ancients

const SORTS = [
  [CARVED, /monument|memorial|gate$|gateway|triumphal|obelisk|stupa|column$|statue/],
  [SACRED, /church|cathedral|chapel|mosque|synagogue|temple|shrine|monastery|basilica|religious|pagoda/],
  [GRAND, /government|palace|castle|museum|library|theatre|train_station|townhall|courthouse|parliament|opera/],
  [BARE, /ruins|tomb|mausoleum|garage|shed|barn|warehouse|hangar|industrial|tank|silo|roof|shelter|carport|bunker|transportation|service|stable|toilets|hut|cowshed|sty|factory|depot|grandstand|tower|gatehouse|subway/],
];
const UNSAID = /^(building|building:part|yes|landmark)$/;

/** What kind of building it is, by its type, and by how many parts somebody took the trouble to draw it in, if nobody says what it is */
export function sortOf(type, { ancient }, parts = 0, size = 0) {
  if ((ancient && type === 'temple') || (UNSAID.test(type) && parts >= 12 && size / parts < 110)) return CARVED;
  return SORTS.find(([, words]) => words.test(type))?.[0] ?? 0;
}
export const isCanopy = (type) => /^(roof|carport|shelter)$/.test(type);

/** What churches look like somewhere, and whether temples there are those of the ancients */
export function customs(lat, lon) {
  return {
    ancient: lat > 15 && lat < 44 && lon > -12 && lon < 60,
    belfries: lat > 29 && lat < 62 && lon > -12 && lon < 45,
    steep: lat > 45.5 || (lon < -50 && lat > 27) || lat < -33,                          // spires, not just a low roof on the tower
    onions: lon > 23.5 && lat > 43.5 && !(lat > 54 && lon < 28) && !(lat < 48 && lon > 48),
  };
}

/** How high a church or a mosque is likely to be if nobody has measured it */
export const likelyHeight = (type, size) => (/mosque/.test(type) ? Math.min(18, 4 + 0.25 * Math.sqrt(size)) : Math.min(26, 5 + 0.38 * Math.sqrt(size)));

const dome = (from, high, onion) => ({
  from,
  steps: onion
    ? [[0.10, 1.07], [0.26, 1.16], [0.42, 1.08], [0.58, 0.80], [0.72, 0.44], [0.85, 0.18], [1, 0.02]].map(([y, s]) => [from + high * y, s])
    : [1, 2, 3, 4, 5, 6, 7].map((i) => [from + high * Math.sin((i / 7) * (Math.PI / 2)), Math.max(0.01, Math.cos((i / 7) * (Math.PI / 2)))]),
});
/** One that ends at a lantern so many times as wide as itself */
const shoulder = (from, high, inner) => {
  const end = Math.acos(inner);
  return { from, steps: [1, 2, 3, 4, 5, 6].map((i) => [from + (high * Math.sin((i / 6) * end)) / Math.sin(end), Math.cos((i / 6) * end)]) };
};
const spire = (from, high, end = 0.01) => ({ from, steps: [[from + high, end]] });
const ball = (from, high) => ({ from, foot: 0.02, steps: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => [from + high * (0.5 - 0.5 * Math.cos((i / 10) * Math.PI)), Math.sin((i / 10) * Math.PI)]).concat([[from + high, 0.02]]) });

/**
 * Some towers are on the map twice: as their parts, and again as one block around them all, which nobody
 * says is only that. Leave out the block if there are others that go up to the same height, but don't start at the ground
 */
export function unwrapped(buildings) {
  const high = buildings.filter((b) => b.height > 25);
  const wraps = (b) => b.from < 3 && b.height > 25 && b.height > 2.2 * Math.sqrt(b.size)
    && high.some((p) => p !== b && Math.abs(p.height - b.height) < 0.06 * b.height && p.from > 0.3 * b.height && p.from < 0.95 * b.height && p.size < 1.3 * b.size && holds(b.outer, p.cx, p.cy))
    && high.some((p) => p !== b && p.from < 5 && p.height < 0.9 * b.height && holds(p.outer, b.cx, b.cy));
  return buildings.filter((b) => !wraps(b));
}

/** Where the outline around a building's parts is as high as the highest of them, it would hide them all: keep it below */
export function duck(pieces) {
  const shell = pieces.find((b) => b.alone && b.from < 3 && pieces.every((p) => p.size <= b.size));
  const parts = pieces.filter((p) => p !== shell && p.from < 3);
  if (!shell || parts.reduce((sum, p) => sum + p.size, 0) < 0.35 * shell.size || Math.max(...parts.map((p) => p.height)) < 0.75 * shell.height) return;
  const lowest = Math.min(...parts.filter((p) => p.size > 0.04 * shell.size).map((p) => p.height));
  shell.height = Math.min(shell.height, Math.max(3, lowest * (shell.sort === SACRED ? 0.65 : 0.95)));
}

/** Parts that aren't said to be of any building belong to the one they stand in, or around */
export function adopt(buildings, unit) {
  for (const b of buildings) {
    if (b.type !== 'building:part' || !b.alone) continue;
    const home = buildings.find((p) => !(p.type === 'building:part' && p.alone) && Math.hypot(p.cx - b.cx, p.cy - b.cy) * unit < 60
      && (holds(p.outer, b.cx, b.cy) || (p.size < b.size && holds(b.outer, p.cx, p.cy))));
    if (home) Object.assign(b, { whole: home.whole, type: home.type, sort: home.sort });
  }
}

/**
 * Nothing floats. What has something neither under it nor beside it comes down to what's next below, or to
 * the ground: some part is missing. Arches and bridges lean on what's beside them. What was cut at the edge
 * of the tile may do so on the other side
 */
export function carry(buildings, unit, extent) {
  const reach = new Map();
  const reachOf = (b) => {
    if (!reach.has(b)) {
      let most = 0;
      for (let i = 0; i < b.outer.length; i += 2) most = Math.max(most, Math.hypot(b.outer[i] - b.cx, b.outer[i + 1] - b.cy));
      reach.set(b, most);
    }
    return reach.get(b);
  };
  const close = 1.5 / unit;
  for (const b of buildings) {
    if (b.from < 3 || isCanopy(b.type) || b.outer.some((v) => v <= 0 || v >= extent)) continue;
    let below = 0;
    let isCarried = false;
    for (const p of buildings) {
      if (p === b || p.from > b.from - 0.5 || Math.hypot(p.cx - b.cx, p.cy - b.cy) > reachOf(p) + reachOf(b) + close) continue;
      if (p.height < b.from - 1) { if (holds(p.outer, b.cx, b.cy)) below = Math.max(below, p.height - 0.5); }
      else if (meets(p.outer, b.outer, close) || meets(b.outer, p.outer, close)) { isCarried = true; break; }
    }
    if (!isCarried) b.from = below;
  }
}

/** Is a corner of one inside the other, or next to it? */
function meets(ring, corners, close) {
  for (let k = 0; k < corners.length; k += 2) {
    const [x, y] = [corners[k], corners[k + 1]];
    if (holds(ring, x, y)) return true;
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      const [dx, dy] = [ring[j] - ring[i], ring[j + 1] - ring[i + 1]];
      const t = Math.min(1, Math.max(0, ((x - ring[i]) * dx + (y - ring[i + 1]) * dy) / (dx * dx + dy * dy || 1)));
      if (Math.hypot(x - ring[i] - t * dx, y - ring[i + 1] - t * dy) < close) return true;
    }
  }
  return false;
}

/** Steps and terraces around a monument are part of it */
export function surround(buildings, unit) {
  const carved = buildings.filter((b) => b.sort === CARVED && b.size > 60);
  if (!carved.length) return;
  for (const b of buildings) {
    if (b.sort || b.height > 9 || !UNSAID.test(b.type) || !carved.some((p) => p.whole !== b.whole && Math.hypot(p.cx - b.cx, p.cy - b.cy) * unit < 120
      && (meets(p.outer, b.outer, 1.5 / unit) || meets(b.outer, p.outer, 1.5 / unit)))) continue;
    b.sort = CARVED;
    if (b.unknown) b.height = 1.6;
  }
}

/** What has a great dome on it is old, and of stone, if nobody says otherwise */
export function age(pieces) {
  if (UNSAID.test(pieces[0].type) && pieces.some((b) => b.cap?.steps.length === 7 && b.size > 60)) for (const b of pieces) b.sort ||= GRAND;
}

/**
 * Bell towers are often just buildings on the map, or pieces of a town hall. Where there are any, little else
 * is as slender as that
 */
export function findBelfries(pieces, { belfries }) {
  const { type, sort } = pieces[0];
  if (sort === SACRED) return;
  const isTower = /^(tower|campanile|minaret|belfry|.*bell.*)$/.test(type);
  if (!isTower && !(belfries && /^(building|building:part|townhall|government|civic|public|monument|castle|palace|museum)$/.test(type))) return;
  const all = pieces.reduce((sum, b) => sum + b.size, 0);
  for (const b of pieces) {
    if (b.from > 0 || b.size > 450 || b.size < 7) continue;
    const on = pieces.filter((p) => p === b || (p.size < 1.25 * b.size && holds(b.outer, p.cx, p.cy)));
    const height = Math.max(...on.map((p) => p.height));
    const wide = 2 * Math.sqrt(Math.max(...on.map((p) => p.size)) / Math.PI);
    const tapers = on.some((p) => p.height > height - 1 && p.size < 0.2 * b.size);
    if (wide > (tapers ? 24 : 17.5) || height < 18 || height > 125 || height < (isTower ? 2.2 : 3.4) * wide) continue;
    if (pieces.some((p) => p.size > Math.max(b.size, 0.06 * all) && p.height * 1.5 > height && !on.includes(p))) continue;
    for (const p of on) p.sort = SACRED;
  }
}

/**
 * Domes for the round pieces of a building, spires for the slender ones. What counts is how much of a piece
 * shows: many start at the ground, though they stand inside of broader ones. So the broadest go first
 */
export function crown(pieces, unit, extent, customs) {
  const all = pieces.reduce((sum, b) => sum + b.size, 0);
  for (const b of [...pieces].sort((p, q) => q.size - p.size)) b.cap ??= capOf(b, pieces, all, unit, extent, customs);
}

function capOf(b, pieces, all, unit, extent, { onions, steep }) {
  let shows = b.from;
  let body = 0;       // how high the rest of the building is
  let lantern = 0;    // how broad what stands on it is
  let under = Infinity; // how broad what it comes out of is
  for (const p of pieces) {
    if (p === b) continue;
    if (p.size > b.size) {
      if (p.size > 0.06 * all) body = Math.max(body, p.height);
      // Galleries around it don't count, and out of a spire comes what's in it
      const top = !p.cap ? p.height : p.cap.steps.length > 1 ? p.height - 1 : p.cap.from;
      if (top < b.height - 0.5 && top > shows && p.height - p.from > 3 && holds(p.outer, b.cx, b.cy)) [shows, under] = [top, p.size / b.size];
      else if (p.from > Math.max(3, b.from) && p.from < b.height + 3 && p.height > b.height + 0.5 && holds(p.outer, b.cx, b.cy)) lantern = 1;
    } else if (p.height > b.height + 0.5 && p.from < b.height + 3 && p.size > 0.16 * b.size && holds(b.outer, p.cx, p.cy)) {
      // In its middle, or off to a side?
      lantern = Math.max(lantern, Math.hypot(p.cx - b.cx, p.cy - b.cy) * unit < 0.12 * Math.sqrt(b.size) ? Math.sqrt(p.size / b.size) : 1);
    }
  }
  const high = b.height - shows;
  const wide = 2 * Math.sqrt(b.size / Math.PI);
  const isSpecial = b.sort === SACRED || b.sort === GRAND || b.sort === CARVED;
  if (lantern && !(isSpecial && lantern < 0.75 && b.outer.length >= 16)) return null;
  const round = circleOf(b.outer, extent);
  if (lantern) {
    const r = round ? round.r * unit : 0;
    const up = Math.min(high, 1.15 * r * (1 - lantern));
    return r > 3 && r < 40 && up > 0.6 ? { ...shoulder(b.height - up, up, lantern), x: round.x, y: round.y, circle: round.cut ? round : null } : null;
  }
  if (round && (b.outer.length >= 24 || /mosque/.test(b.type) || high < 2.4 * round.r * unit)) {
    const r = round.r * unit;
    const about = { x: round.x, y: round.y, circle: round.cut ? round : null };
    // As high as it's wide, up in the air, and nothing as broad below: a ball
    if (b.from > 3 && shows === b.from && Math.abs(high - 2 * r) < 0.4 * r && !pieces.some((p) => p.size > 0.5 * b.size && Math.abs(p.height - b.from) < 2 && holds(p.outer, b.cx, b.cy))) return { ...ball(b.from, high), ...about };
    if (high > 3.4 * r) return isSpecial && r < 6 ? { ...spire(b.height - Math.min(3.2 * r, high * 0.4), Math.min(3.2 * r, high * 0.4)), ...about } : null;
    if (high < 0.3 * r || r < 1.5 || !(isSpecial || (r > 4 && r < 26 && b.height < 130 && pieces.length > 1))) return null;
    const onion = onions && b.sort === SACRED && r < 5.5;
    // If somebody drew it from there on, all of it is the dome
    const up = Math.min(high, onion ? 2.5 * r : b.from > 0 && shows === b.from && high < 2.4 * r ? high : 1.1 * r);
    return { ...dome(b.height - up, up, onion), ...about };
  }
  if (b.sort === SACRED && wide < 22 && b.height > 1.2 * body && (b.outer.length <= 32 || high > 5 * wide)) {
    // Out of a tower a spire grows as a needle, and so do small ones on the roofs of naves. Of a tower that
    // stands alone nobody says where it begins. The topmost piece may be the roof itself
    const isChurch = /church|cathedral|chapel/.test(b.type);
    const isRoof = b.from > 0 && shows === b.from && high > 0.8 * wide && high < 3.5 * wide && !pieces.some((p) => p.height > b.height);
    const up = isRoof ? high : high > 2.4 * wide && shows > b.from && (under < 6 || (isChurch && wide < 6)) ? Math.min(high * 0.94, Math.max(3.4 * wide, 62))
      : high > 3.4 * wide && steep && isChurch ? Math.min(high * 0.5, 4.2 * wide) : high > 1.2 * wide && wide < 18 ? 0.45 * wide : 0;
    if (up) return { ...spire(b.height - up, up), x: b.cx, y: b.cy };
  }
  // The masts on skyscrapers
  if (b.height > 90 && high > 4 * wide && wide < 9) return { ...spire(shows + high * 0.25, high * 0.75, 0.12), x: b.cx, y: b.cy };
  return null;
}

/** What to add to a church or a mosque that's known only by its outline: a tower or two, or a dome and minarets. They're `top` high, if somebody knows */
export function adorn(b, type, top, unit, { steep, onions }, random) {
  const { outer, seed, size } = b;
  if (size < 90 || size > 9000) return [];
  const [mx, my] = middleOf(outer);
  if (!holds(outer, mx, my)) return [];
  const [ax, ay] = axisOf(outer, mx, my);
  let [a0, a1, b0, b1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < outer.length; i += 2) {
    const [x, y] = [outer[i] - mx, outer[i + 1] - my];
    [a0, a1] = [Math.min(a0, x * ax + y * ay), Math.max(a1, x * ax + y * ay)];
    [b0, b1] = [Math.min(b0, y * ax - x * ay), Math.max(b1, y * ax - x * ay)];
  }
  const across = Math.min(a1 - a0, b1 - b0) * unit;
  const piece = (x, y, half, corners, height, cap) => ({
    ...b, outer: rosette(x, y, half / unit, corners, corners === 4 ? [ax, ay] : [1, 0]), holes: [], cx: x, cy: y, size: half * half * 3, height, from: 0, cap: { ...cap, x, y },
  });
  if (/mosque/.test(type)) {
    const r = Math.min(0.3 * across, 15);
    if (r < 2.5) return [];
    const drum = b.height + 0.3 * r;
    const out = [piece(mx, my, r, 20, drum + 1.05 * r, dome(drum, 1.05 * r))];
    const tall = Math.max(top, Math.min(1.5 * (drum + r) + 6, 62));
    // At the corners that are furthest from the middle
    const corners = [];
    for (let i = 0; i < outer.length; i += 2) corners.push([outer[i], outer[i + 1], Math.hypot(outer[i] - mx, outer[i + 1] - my)]);
    corners.sort((p, q) => q[2] - p[2]);
    const [x0, y0, d0] = corners[0];
    const spots = [[x0, y0, d0]];
    if (size > 700) spots.push(corners.find(([x, y]) => Math.hypot(x - x0, y - y0) > 0.8 * d0) ?? corners[1]);
    for (const [x, y, d] of spots) {
      const t = 1 - 2.4 / unit / d;
      out.push(piece(mx + (x - mx) * t, my + (y - my) * t, 1.35, 10, tall, spire(tall - 6, 6)));
    }
    return out;
  }
  if (!/church|cathedral|chapel|basilica/.test(type) || (!top && random(seed * 977) > 0.82)) return [];
  const chapel = /chapel/.test(type) || size < 160;
  const half = Math.min(Math.max(across * 0.16, chapel ? 1.3 : 1.9), 4.6);
  // At the west end, as is the custom, if there is one
  const west = Math.abs(ax) > 0.35 ? (ax > 0 ? a0 : a1) : seed > 0.5 ? a0 : a1;
  const mid = (b0 + b1) / 2;
  const up = half * 2 * (onions ? 1.6 : steep ? 1.5 + 2 * random(seed * 71) : 0.45);
  const walls = top ? Math.max(top - up, b.height * 0.9) : b.height * (chapel ? 1.05 : 1.25 + 0.5 * random(seed * 131)) + (chapel ? 1 : 2);
  const tower = (x, y) => (onions ? piece(x, y, half, 8, walls + up, dome(walls, up, true)) : piece(x, y, half, 4, walls + up, spire(walls, up)));
  // The greatest often have two of them
  const apart = size > 1100 && across > 20 && random(seed * 53) < 0.6 ? (b1 - b0) / 2 - half / unit - 0.8 / unit : 0;
  for (const inwards of [half + 0.4, half + 2.5, half + 6]) {
    const along = west - Math.sign(west) * (inwards / unit);
    const at = (off) => [mx + ax * along - ay * (mid + off), my + ay * along + ax * (mid + off)];
    if (apart && holds(outer, ...at(apart)) && holds(outer, ...at(-apart))) return [tower(...at(apart)), tower(...at(-apart))];
    if (holds(outer, ...at(0))) return [tower(...at(0))];
  }
  return [];
}

/** The two ends of the ridge, if a roof can have gables: that needs four corners. The first is above the side from corner 1 to 2, or 0 to 1 if that's shorter */
export function gablesOf(ring) {
  if (ring.length !== 8) return null;
  const side = (i) => { const j = (i + 2) % 8; return Math.hypot(ring[j] - ring[i], ring[j + 1] - ring[i + 1]); };
  const [s0, s1, s2, s3] = [side(0), side(2), side(4), side(6)];
  if (Math.abs(s0 - s2) > 0.25 * s0 || Math.abs(s1 - s3) > 0.25 * s1) return null;
  const from = s0 + s2 > s1 + s3 ? 0 : 2;  // where a long side starts
  const turned = [...ring.slice(from), ...ring.slice(0, from)];
  const [ax, ay, bx, by, cx, cy, dx, dy] = turned;
  return { ring: turned, near: [(bx + cx) / 2, (by + cy) / 2], far: [(dx + ax) / 2, (dy + ay) / 2], half: Math.min(s0 + s2, s1 + s3) / 4 };
}

/**
 * The circle that an outline goes round, if it does. Where the map was cut it may only be a
 * part of one, so go by the corners inside
 */
function circleOf(ring, extent) {
  const P = [];
  for (let i = 0; i < ring.length; i += 2) if (ring[i] > 0 && ring[i + 1] > 0 && ring[i] < extent && ring[i + 1] < extent) P.push([ring[i], ring[i + 1]]);
  const n = P.length;
  const cut = n < ring.length / 2;
  if (n < (cut ? 4 : 7)) return null;
  const [mx, my] = [P.reduce((s, p) => s + p[0], 0) / n, P.reduce((s, p) => s + p[1], 0) / n];
  let [uu, vv, uv, uq, vq] = [0, 0, 0, 0, 0];
  for (const [x, y] of P) {
    const [u, v] = [x - mx, y - my];
    const q = u * u + v * v;
    uu += u * u; vv += v * v; uv += u * v; uq += u * q; vq += v * q;
  }
  const det = 2 * (uu * vv - uv * uv);
  if (det < 1e-6) return null;
  const [cu, cv] = [(vv * uq - uv * vq) / det, (uu * vq - uv * uq) / det];
  const r = Math.sqrt(cu * cu + cv * cv + (uu + vv) / n);
  const [x, y] = [mx + cu, my + cv];
  if (P.some((p) => Math.abs(Math.hypot(p[0] - x, p[1] - y) - r) > (cut ? 0.03 : 0.06) * r)) return null;
  // All the way round, not just a bay
  const angles = P.map((p) => Math.atan2(p[1] - y, p[0] - x)).sort((a, b) => a - b);
  const gap = Math.max(...angles.map((a, i) => (i ? a - angles[i - 1] : a + 2 * Math.PI - angles[n - 1])));
  return gap < 1.1 || (cut && gap < 4.4) ? { x, y, r, cut } : null;
}

/** A regular outline: round, or square and turned */
export function rosette(x, y, half, corners, [ax, ay] = [1, 0]) {
  const out = [];
  const r = corners === 4 ? half * Math.SQRT2 : half;
  for (let i = 0; i < corners; i++) {
    const a = ((i + 0.5) / corners) * 2 * Math.PI;
    const [c, s] = [Math.cos(a) * r, Math.sin(a) * r];
    out.push(x + ax * c - ay * s, y + ay * c + ax * s);
  }
  return out;
}

export function holds(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    if ((ring[i + 1] > y) !== (ring[j + 1] > y) && x < ((ring[j] - ring[i]) * (y - ring[i + 1])) / (ring[j + 1] - ring[i + 1]) + ring[i]) inside = !inside;
  }
  return inside;
}

function middleOf(ring) {
  let [sum, x, y] = [0, 0, 0];
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length;
    const turn = ring[i] * ring[j + 1] - ring[j] * ring[i + 1];
    sum += turn;
    x += (ring[i] + ring[j]) * turn;
    y += (ring[i + 1] + ring[j + 1]) * turn;
  }
  return [x / (3 * sum), y / (3 * sum)];
}

/** Which way it's long */
function axisOf(ring, mx, my) {
  let [xx, yy, xy] = [0, 0, 0];
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length;
    const len = Math.hypot(ring[j] - ring[i], ring[j + 1] - ring[i + 1]);
    const [x, y] = [(ring[i] + ring[j]) / 2 - mx, (ring[i + 1] + ring[j + 1]) / 2 - my];
    xx += x * x * len; yy += y * y * len; xy += x * y * len;
  }
  const a = 0.5 * Math.atan2(2 * xy, xx - yy);
  return [Math.cos(a), Math.sin(a)];
}
