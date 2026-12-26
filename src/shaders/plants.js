import { bendChunk, liftChunk, toneChunk } from './world.js';
import { wavesChunk } from './sea.js';

/** Draws the terrain from straight above, as a map of the ground around us */
export const mapVertex = /* glsl */ `
  ${bendChunk}
  ${wavesChunk}
  in vec2 aHeight;
  uniform vec4 uMapView;    // from the middle of the map to the camera, half its width, and the height it counts from; km
  out vec2 vUv;
  out float vHeight;
  void main() {
    vUv = uv;
    vHeight = (aHeight.x - uMapView.w) * 1000.0;
    vec3 q = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = vec4((toGround(q.xz) + uMapView.xy) / uMapView.z, 0.0, 1.0);
  }
`;
export const mapFragment = /* glsl */ `
  ${wavesChunk}
  uniform sampler2D uSatellite;
  uniform sampler2D uSlope;
  uniform vec3 uWindow;
  in vec2 vUv;
  in float vHeight;
  layout(location = 0) out vec4 outGround;   // height in m, how it climbs, land. Half floats: hence from near where we are
  layout(location = 1) out vec4 outColor;
  void main() {
    vec4 slope = texture(uSlope, vUv);
    vec2 s = (slope.rg * 255.0 - 128.0) / 127.0;
    float up = sqrt(max(1.0 - dot(s, s), 0.02));
    vec2 real = s / up / 3.0;            // stored at three times life, and leaning downhill
    outGround = vec4(vHeight, toGround(vec2(-real.x, real.y)), max(1.0 - 1.7 * slope.b, 0.0));
    outColor = vec4(sqrt(texture(uSatellite, uWindow.xy + vUv * uWindow.z).rgb), 1.0);
  }
`;

// How likely things are to grow somewhere: with the photograph's colour, the
// slant of the ground, and for grass a patchy noise. lib/tile-worker.js uses
// the same limits to find bare ground
const growthChunk = /* glsl */ `
  float lightOf(vec3 c) { return dot(c, vec3(0.25, 0.6, 0.15)); }
  float greenOf(vec3 c) { return (c.g - 0.5 * (c.r + c.b)) / (c.g + 0.004); }
  bool isLand(vec4 ground) { return ground.a > 0.5 && ground.r >= 2.0; }
  float bushChance(vec3 c, float slant) {
    return smoothstep(0.07, 0.20, greenOf(c)) * (1.0 - smoothstep(0.050, 0.095, lightOf(c))) * (1.0 - smoothstep(0.7, 1.3, slant));
  }
  float grassChance(vec3 c, float slant, float rank) {
    return smoothstep(-0.03, 0.05, greenOf(c)) * (1.0 - smoothstep(0.10, 0.19, lightOf(c))) * (1.0 - smoothstep(0.5, 1.0, slant)) * smoothstep(0.22, 0.52, rank);
  }
`;

const plantChunk = /* glsl */ `
  ${bendChunk}
  ${liftChunk}
  ${wavesChunk}
  uniform sampler2D uMap0;        // ground near us, and further out
  uniform sampler2D uMap1;
  uniform sampler2D uColor0;
  uniform sampler2D uColor1;
  uniform vec4 uMapView0;         // middle of the map to the camera, half its width, whether it's there
  uniform vec4 uMapView1;
  uniform vec2 uMapFrom;          // the heights they count from, m
  uniform float uTime;
  uniform float uCell;            // spacing, km
  uniform vec4 uReachIn;          // fade in and out with distance; km
  uniform vec3 uClear;            // a yard, where nothing grows
  uniform float uHeath;           // 1 for the grey scrub of Cape Otway, 0 where the photograph knows better
  uniform vec3 uHigh;             // seen from high up: how many are gone, how plain they are, how much grass is gone
  uniform float uScale;           // of distances: less at lower levels of detail
  uniform highp sampler3D uNoise;
  uniform float uClearance;       // how high we are above the ground, km
  in vec4 aSpan;                  // this shape grows in between the first two distances from us, and shrinks away between the others; km
  in vec4 aBlock;                 // corner of a block of plants, from the camera in ground axes, km; and its number
  ${growthChunk}
  ${toneChunk}

  float hash(ivec2 p, int n) {
    uvec3 q = uvec3(uint(p.x) * 1597334673u, uint(p.y) * 3812015801u, uint(n) * 2798796415u);
    uint h = (q.x ^ q.y ^ q.z) * 1597334673u;
    h ^= h >> 15; h *= 2246822519u; h ^= h >> 13;
    return float(h >> 8) / 16777216.0;
  }

  // From the camera's place on the map to the map's own. Whatever differs from plant to plant
  // goes by this, or bushes would grow and shrink as we pass
  vec2 onMap(vec2 at) { return at - aBlock.xy + aBlock.zw * uCell; }

  // Where a plant stands, how the ground climbs there, and what it's like. Returns false if nothing grows.
  bool grow(out vec3 foot, out vec2 climb, out vec3 size, out vec3 color, out float seed) {
    ivec2 cell = ivec2(gl_InstanceID % BLOCK, gl_InstanceID / BLOCK % BLOCK), id = ivec2(aBlock.zw) + cell;
    vec2 at = aBlock.xy + (vec2(cell) + 0.5 + 0.9 * (vec2(hash(id, 1), hash(id, 2)) - 0.5)) * uCell;
    seed = hash(id, 3);
    float away = length(at);
    float keep = smoothstep(uReachIn.x, uReachIn.y, away) * (1.0 - smoothstep(uReachIn.z, uReachIn.w, away));
#ifdef GRASS
    keep *= 1.0 - uHigh.z;
#else
    keep *= 1.0 - uHigh.x;
#endif
    // Nothing comes or goes at once: it grows out of the ground, or shrinks into it. And one shape grows inside
    // the last before that one goes
    float eye = length(vec2(away, uClearance));
    float grownUp = smoothstep(0.0, 1.0, (keep * 1.25 - seed) * 4.0) * smoothstep(aSpan.x, aSpan.y, eye) * (1.0 - smoothstep(aSpan.z, aSpan.w, eye));
    if (keep <= 0.0 || grownUp <= 0.01) return false;
    if (distance(at, uClear.xy) < uClear.z) return false;
    vec2 uv0 = (at + uMapView0.xy) / uMapView0.z * 0.5 + 0.5;
    vec2 uv1 = (at + uMapView1.xy) / uMapView1.z * 0.5 + 0.5;
    bool fine = uMapView0.w > 0.5 && all(greaterThan(uv0, vec2(0.01))) && all(lessThan(uv0, vec2(0.99)));
    if (!fine && (uMapView1.w < 0.5 || any(lessThan(uv1, vec2(0.0))) || any(greaterThan(uv1, vec2(1.0))))) return false;
    vec4 ground = fine ? textureLod(uMap0, uv0, 0.0) : textureLod(uMap1, uv1, 0.0);
    // Colour averaged over a few metres: single pixels are shadows
    vec3 c = fine ? textureLod(uColor0, uv0, 2.0).rgb : textureLod(uColor1, uv1, 0.5).rgb;
    c *= c;
    ground.r += fine ? uMapFrom.x : uMapFrom.y;
    if (!isLand(ground)) return false;
    climb = ground.gb * liftSlope(ground.r * 0.001);
    float slant = length(ground.gb);
#ifdef GRASS
    // Grass, rank or grazed, where it's green or straw-coloured and not too steep
    vec2 world = vec2(id) * uCell;
    float rank = textureLod(uNoise, vec3(world, 0.03) / 0.062, 0.0).g * 0.6 + textureLod(uNoise, vec3(world, 0.01) / 0.019, 0.0).g * 0.5;
    // What the photograph says changes a little as finer ones arrive: a plant it's not sure of is a small one
    grownUp *= smoothstep(-0.02, 0.10, grassChance(c, slant, rank) - hash(id, 4) * 0.8);
    if (grownUp <= 0.01) return false;
    float grown = (0.5 + 0.8 * hash(id, 5)) * mix(0.6, 1.35, smoothstep(0.35, 0.85, rank));
    float near = 1.0 - smoothstep(0.034, 0.048, away);
    size = vec3(vec2(mix(0.62, 0.40, near), mix(0.46, 0.34, near)) * grown * grownUp, 0.0).xyx;
    foot = vec3(at, lift((ground.r - 0.03) * 0.001));
    float dry = hash(id, 7);
    color = c * mix(vec3(0.66, 0.78, 0.56), vec3(1.25, 1.10, 0.74), dry * dry * (1.0 - smoothstep(0.40, 0.75, rank))) * (0.75 + 0.5 * hash(id, 9));
    color = mix(color, c * 0.72, smoothstep(0.10, 0.24, away));
    return true;
#endif
    grownUp *= smoothstep(-0.02, 0.10, bushChance(c, slant) - hash(id, 4));
    if (grownUp <= 0.01) return false;
    vec2 wave = sin(onMap(at) * vec2(21.0, 17.0));
    float big = hash(id, 5);
    big = 0.55 + 0.75 * big * big;
    float wide = uCell * 1000.0 * big * 1.05;
    float tall = mix(2.0, 3.6, 0.5 + 0.5 * wave.x * wave.y) * (0.7 + 0.5 * big) * (1.0 - 0.45 * smoothstep(0.2, 0.8, slant));
    size = vec3(wide, max(tall, wide * 0.66), wide * (0.8 + 0.4 * hash(id, 6))) * grownUp;
    foot = vec3(at, lift((ground.r - 0.25 - slant * wide * 0.1) * 0.001));
    // The photograph has the canopy's own shade in it; leaves are lighter
    vec3 tint = mix(vec3(0.062, 0.100, 0.034), vec3(0.128, 0.138, 0.058), hash(id, 7));
    tint = mix(tint, vec3(0.185, 0.200, 0.142), step(0.84, hash(id, 8)));
    color = mix(tint, c * 2.6, 0.40) * (0.75 + 0.5 * hash(id, 9));
    vec3 leaf = natural(c);
    leaf *= mix(1.7, 0.085 / max(lightOf(leaf), 0.02), 0.5) * mix(vec3(1.22, 1.04, 0.82), vec3(0.80, 0.94, 0.98), hash(id, 7));
    color = mix(leaf * (0.62 + 0.66 * hash(id, 9)), color, uHeath);
    // Further off, melt into the photograph
    color = mix(color, natural(c) * 1.55, max(smoothstep(0.15, 0.60, away / uScale) * 0.92, uHigh.y));
    return true;
  }

  // Turned, and squashed a little, so no two look alike
  vec3 pose(vec3 p, float seed) {
    float a = seed * 40.0, c = cos(a), s = sin(a);
    p.xz = vec2(p.x * c - p.z * s, p.x * s + p.z * c);
    return p;
  }

  // Foliage hangs down to the ground all round. Set level into a slope, a bush would show its dark
  // foot to whoever looks up at it
  float hang(float high) { return mix(1.0, 0.3, clamp(high, 0.0, 1.0)); }
`;

export const plantVertex = /* glsl */ `
  ${plantChunk}
  in float aSpray;
  in vec3 aTwig;        // along and across a twig, and which it is; or less than 0
  uniform float uPixel;
  out vec3 vNormal;
  out vec3 vTwig;
  flat out float vSeed;
  out vec3 vColor;
  out vec3 vLeaf;       // metres within the plant
  out vec3 vLocal;
  out float vHigh;
  void main() {
    vec3 foot, size, color;
    vec2 climb;
    float seed;
    if (!grow(foot, climb, size, color, seed)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec3 p = pose(position, seed);
    // Wind leans on the crowns
    vec2 spot = onMap(foot.xy);
    float sway = 0.05 * p.y * sin(uTime * 1.9 + seed * 20.0 + spot.x * 60.0) * size.y;
    vec3 m = p * size;
#ifdef GRASS
    sway *= 5.0;
    // Never thinner than a pixel, or it would sparkle
    vec3 mid = pose(vec3(position.xz * dot(position.xz, normal.xz) / dot(normal.xz, normal.xz), 0.0).xzy, seed);
    mid.xz = pose(vec3(normal.x, 0.0, normal.z), seed).xz * dot(position.xz, normal.xz) / dot(normal.xz, normal.xz);
    vec2 across = (p.xz - mid.xz) * size.x;
    float thin = length(across);
    if (thin > 0.0) m.xz += across * (max(1.0, length(vec2(length(foot.xy), cameraPosition.y - foot.z)) * uPixel * 600.0 / thin) - 1.0);
#endif
    m.xz += sway;
#ifndef GRASS
    // Twigs stir on their own, as gusts pass over
    float gust = 0.35 + 0.65 * smoothstep(-0.2, 1.0, sin(uTime * 0.8 + spot.x * 34.0) * sin(uTime * 0.47 + spot.y * 41.0));
    m += step(0.0, aTwig.z) * aTwig.x * gust * 0.05 * sin(uTime * vec3(4.1, 5.3, 3.7) + aTwig.z * vec3(50.0, 31.0, 71.0) + seed * 40.0) * vec3(1.0, 0.5, 1.0);
#endif
    vLeaf = m + seed * 71.0;
    vTwig = aTwig;
    vSeed = seed;
    vec3 n = normalize(pose(normal, seed) / size);
    vHigh = clamp(m.y / size.y, 0.0, 1.0);
    climb *= hang(vHigh);
    m.y += dot(climb, m.xz);
    n.xz = fromGround(n.xz - climb * n.y);
    vNormal = n;
#ifdef GRASS
    vHigh = mix(vHigh, 0.85, smoothstep(0.06, 0.18, length(foot.xy)));   // from afar, or they'd be dark specks
#endif
    vColor = color * (0.78 + 0.44 * aSpray);
    vec3 b = bendArc(fromGround(foot.xy + m.xz * 0.001), foot.z + m.y * 0.001);
    vLocal = b - cameraPosition;
    gl_Position = projectionMatrix * viewMatrix * vec4(b, 1.0);
  }
`;

export const plantFragment = /* glsl */ `
  uniform mat3 uFrame;
  uniform highp sampler3D uNoise;
  in vec3 vNormal;
  in vec3 vColor;
  in vec3 vLeaf;
  in vec3 vLocal;
  in float vHigh;
  in vec3 vTwig;
  flat in float vSeed;
  layout(location = 0) out vec4 outAlbedo;
  layout(location = 1) out vec4 outNormal;
  layout(location = 2) out vec4 outDist;

  float chance(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }

  // Leaves in two rows along a stem, leaning forward. p: along the stem from 0 to 1,
  // and across, 1 where it is widest. Gives how far inside a leaf we are, how far
  // along it, how far to the side of its middle, and which it is
  vec4 rows(vec2 p, float many, float fat, float id) {
    float right = step(0.0, p.y), y = abs(p.y), k = (p.x - y * 0.3) * many + right * 0.5, i = floor(k);
    float from = (i + 0.5 - right * 0.5) / many, luck = chance(vec3(i + right * 40.0, id * 91.0, many));
    float along = y / max(min(5.0 * from, 1.25 * (1.0 - from)) * (0.50 + 0.62 * luck), 0.02), across = k - i - 0.5;
    return vec4(0.5 * fat * min(2.6 * sqrt(along) * (1.0 - along), 1.0) - abs(across), along, across, luck);
  }

  void main() {
#ifdef GRASS
    outAlbedo = vec4(sqrt(vColor * mix(0.45, 1.15, vHigh)), 0.0);
    outNormal = vec4(uFrame * normalize(vNormal), 3.0);
    outDist = vec4(length(vLocal));
    return;
#endif
    vec3 n = normalize(vNormal), v = normalize(vLocal);
    float px = length(fwidth(vLeaf));
    vec2 dt = fwidth(vTwig.xy);
    if (vTwig.z >= 0.0) {
      // A twig: side shoots, each with two rows of leaves, on some bushes long and narrow
      vec2 p = vTwig.xy;
      p.y += 0.22 * sin(p.x * 5.0 + vTwig.z * 40.0) * p.x;
      float narrow = step(0.62, fract(vSeed * 13.0)), many = mix(5.0, 3.0, narrow), leaves = mix(8.0, 7.0, narrow), id = vTwig.z + vSeed;
      float clear = 1.0 - smoothstep(0.5, 1.4, (dt.x + 0.3 * dt.y) * many), small = 1.0 - smoothstep(0.35, 1.1, dt.y * leaves);
      vec4 shoot = rows(p, many, mix(0.62, 1.0, small), id);
      if (shoot.x < -0.6 * (1.0 - clear)) discard;
      vec4 leaf = rows(shoot.yz * vec2(1.0, 2.0), leaves, mix(0.95, 0.62, narrow), shoot.w + id);
      if (leaf.x < -0.6 * (1.0 - small)) discard;
      vec3 lean = vec3(leaf.w, fract(leaf.w * 7.3), fract(leaf.w * 23.7)) - 0.5;
      n = normalize(n + (lean * 1.3 + sign(leaf.z) * (vec3(shoot.w, fract(shoot.w * 5.1), fract(shoot.w * 17.3)) - 0.5) * 0.7) * small + vec3(0.0, 0.12, 0.0));
      vec3 color = vColor * mix(0.30, 1.12, smoothstep(0.0, 0.75, vHigh)) * mix(0.74, 0.70 + 0.62 * fract(leaf.w * 3.7), small);
      color = mix(color, color * vec3(1.5, 1.05, 0.6), step(0.93, leaf.w) * small);           // a few have turned
      color *= 1.0 + 0.35 * small * (1.0 - smoothstep(0.03, 0.09, abs(leaf.z)));              // the rib
      outAlbedo = vec4(sqrt(color), 0.0);
      outNormal = vec4(uFrame * n, 3.0);
      outDist = vec4(length(vLocal));
      return;
    }
    // Leaves close by; further off, only their sprays
    float fine = 1.0 - smoothstep(0.03, 0.16, px), some = 1.0 - smoothstep(0.25, 1.1, px);
    vec4 a = texture(uNoise, vLeaf / 5.3), b = texture(uNoise, vLeaf / 1.31);
    float leaves = a.g * 0.42 + b.g * 0.58;
    // Ragged against the sky, with gaps between the sprays
    float edge = 1.0 - abs(dot(n, v));
    if (leaves < mix(0.0, 0.26 + 0.40 * edge * edge, some)) discard;
    vec3 wobble = vec3(a.b - 0.5, a.a - 0.5, a.r - 0.5) * 1.6 * some + vec3(b.b - 0.5, b.a - 0.5, b.r - 0.5) * 1.5 * fine;
    n = normalize(n + wobble + vec3(0.0, 0.15, 0.0));
    float deep = smoothstep(0.0, 0.75, vHigh);
    vec3 color = vColor * mix(0.16, 1.05, deep) * mix(0.85, 0.30 + 1.10 * smoothstep(0.25, 0.8, leaves), some);
    outAlbedo = vec4(sqrt(color), 0.0);
    outNormal = vec4(uFrame * n, 3.0);
    outDist = vec4(length(vLocal));
  }
`;

export const plantShadowVertex = /* glsl */ `
  ${plantChunk}
  void main() {
    vec3 foot, size, color;
    vec2 climb;
    float seed;
    if (!grow(foot, climb, size, color, seed)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec3 m = pose(position, seed) * size * 0.86;
    m.y += dot(climb, m.xz) * hang(position.y);
    gl_Position = projectionMatrix * viewMatrix * vec4(bendArc(fromGround(foot.xy + m.xz * 0.001), foot.z + m.y * 0.001), 1.0);
  }
`;
