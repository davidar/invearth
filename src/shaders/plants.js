import { bendChunk, liftChunk, toneChunk } from './world.js';
import { wavesChunk } from './sea.js';

/** Draws the terrain from straight above, as a map of the ground around us */
export const mapVertex = /* glsl */ `
  ${bendChunk}
  ${wavesChunk}
  in vec2 aHeight;
  uniform vec3 uCenter;
  uniform vec3 uMapView;    // from the middle of the map to the camera, and half its width; km
  out vec2 vUv;
  out float vHeight;
  out float vFine;
  void main() {
    vUv = uv;
    vFine = 1.0;
    vHeight = aHeight.x * 1000.0;
    vec3 q = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = vec4((toGround(q.xz) + uMapView.xy) / uMapView.z, 0.0, 1.0);
  }
`;
export const mapFragment = /* glsl */ `
  uniform sampler2D uSatellite;
  uniform sampler2D uSlope;
  uniform vec3 uWindow;
  in vec2 vUv;
  in float vHeight;
  layout(location = 0) out vec4 outGround;   // height in m, slant, water
  layout(location = 1) out vec4 outColor;
  void main() {
    vec4 slope = texture(uSlope, vUv);
    vec2 s = (slope.rg * 255.0 - 128.0) / 127.0;
    float up = sqrt(max(1.0 - dot(s, s), 0.02));
    vec2 real = s / up / 3.0;            // stored at three times life
    outGround = vec4(vHeight, length(real), slope.b, 1.0);
    outColor = vec4(sqrt(texture(uSatellite, uWindow.xy + vUv * uWindow.z).rgb), 1.0);
  }
`;

// How likely things are to grow somewhere: with the photograph's colour, the
// slant of the ground, and for grass a patchy noise
const growthChunk = /* glsl */ `
  float lightOf(vec3 c) { return dot(c, vec3(0.25, 0.6, 0.15)); }
  float greenOf(vec3 c) { return (c.g - 0.5 * (c.r + c.b)) / (c.g + 0.004); }
  bool isLand(vec4 ground) { return ground.a > 0.5 && ground.b <= 0.3 && ground.r >= 2.0; }
  float bushChance(vec3 c, float slant) {
    return smoothstep(0.07, 0.20, greenOf(c)) * (1.0 - smoothstep(0.050, 0.095, lightOf(c))) * (1.0 - smoothstep(0.7, 1.3, slant));
  }
  float grassChance(vec3 c, float slant, float rank) {
    return smoothstep(-0.03, 0.05, greenOf(c)) * (1.0 - smoothstep(0.10, 0.19, lightOf(c))) * (1.0 - smoothstep(0.5, 1.0, slant)) * smoothstep(0.22, 0.52, rank);
  }
`;

/** Is there anything on each square of the map? For skipping the bare ones. */
export const growthFragment = /* glsl */ `
  uniform sampler2D uGroundMap;
  uniform sampler2D uColorMap;
  uniform float uFine;
  in vec2 vUv;
  out vec4 outColor;
  ${growthChunk}
  void main() {
    ivec2 size = textureSize(uGroundMap, 0), square = size / PATCHES, corner = ivec2(gl_FragCoord.xy) * square;
    vec2 most = vec2(0.0);
    for (int j = 0; j < square.y; j++) {
      for (int i = 0; i < square.x; i++) {
        ivec2 p = corner + ivec2(i, j);
        vec4 ground = texelFetch(uGroundMap, p, 0);
        if (!isLand(ground)) continue;
        vec3 c = textureLod(uColorMap, (vec2(p) + 0.5) / vec2(size), uFine > 0.5 ? 2.0 : 0.5).rgb;
        c *= c;
        most = max(most, vec2(bushChance(c, ground.g), grassChance(c, ground.g, 1.0)));
      }
    }
    outColor = vec4(step(0.004, most), 0.0, 1.0);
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
  uniform float uTime;
  uniform vec2 uBlock;            // corner of this block of plants, from the camera in ground axes; km
  uniform ivec2 uBlockId;
  uniform float uCell;            // spacing, km
  uniform vec4 uReachIn;          // fade in and out with distance; km
  uniform vec3 uClear;            // a yard, where nothing grows
  uniform float uHeath;           // 1 for the grey scrub of Cape Otway, 0 where the photograph knows better
  uniform vec3 uHigh;             // seen from high up: how many are gone, how plain they are, how much grass is gone
  uniform highp sampler3D uNoise;
  in vec2 aCell;
  ${growthChunk}
  ${toneChunk}

  float hash(ivec2 p, int n) {
    uvec3 q = uvec3(uint(p.x) * 1597334673u, uint(p.y) * 3812015801u, uint(n) * 2798796415u);
    uint h = (q.x ^ q.y ^ q.z) * 1597334673u;
    h ^= h >> 15; h *= 2246822519u; h ^= h >> 13;
    return float(h >> 8) / 16777216.0;
  }

  // Where a plant stands and what it's like. Returns false if nothing grows.
  bool grow(out vec3 foot, out vec3 size, out vec3 color, out float seed) {
    ivec2 id = uBlockId + ivec2(aCell);
    vec2 at = uBlock + (aCell + 0.5 + 0.9 * (vec2(hash(id, 1), hash(id, 2)) - 0.5)) * uCell;
    seed = hash(id, 3);
    float away = length(at);
    float keep = smoothstep(uReachIn.x, uReachIn.y, away) * (1.0 - smoothstep(uReachIn.z, uReachIn.w, away));
#ifdef GRASS
    keep *= 1.0 - uHigh.z;
#else
    keep *= 1.0 - uHigh.x;
#endif
    if (keep <= 0.0 || seed > keep) return false;
    if (distance(at, uClear.xy) < uClear.z) return false;
    vec2 uv0 = (at + uMapView0.xy) / uMapView0.z * 0.5 + 0.5;
    vec2 uv1 = (at + uMapView1.xy) / uMapView1.z * 0.5 + 0.5;
    bool fine = uMapView0.w > 0.5 && all(greaterThan(uv0, vec2(0.01))) && all(lessThan(uv0, vec2(0.99)));
    if (!fine && (uMapView1.w < 0.5 || any(lessThan(uv1, vec2(0.0))) || any(greaterThan(uv1, vec2(1.0))))) return false;
    vec4 ground = fine ? textureLod(uMap0, uv0, 0.0) : textureLod(uMap1, uv1, 0.0);
    // Colour averaged over a few metres: single pixels are shadows
    vec3 c = fine ? textureLod(uColor0, uv0, 2.0).rgb : textureLod(uColor1, uv1, 0.5).rgb;
    c *= c;
    if (!isLand(ground)) return false;
#ifdef GRASS
    // Grass, rank or grazed, where it's green or straw-coloured and not too steep
    vec2 world = vec2(id) * uCell;
    float rank = textureLod(uNoise, vec3(world, 0.03) / 0.062, 0.0).g * 0.6 + textureLod(uNoise, vec3(world, 0.01) / 0.019, 0.0).g * 0.5;
    if (hash(id, 4) * 0.8 > grassChance(c, ground.g, rank)) return false;
    float grown = (0.5 + 0.8 * hash(id, 5)) * mix(0.6, 1.35, smoothstep(0.35, 0.85, rank));
    float near = 1.0 - smoothstep(0.034, 0.048, away);
    size = vec3(vec2(mix(0.62, 0.40, near), mix(0.46, 0.34, near)) * grown, 0.0).xyx;
    foot = vec3(at, lift((ground.r - 0.03) * 0.001));
    float dry = hash(id, 7);
    color = c * mix(vec3(0.66, 0.78, 0.56), vec3(1.25, 1.10, 0.74), dry * dry * smoothstep(0.75, 0.40, rank)) * (0.75 + 0.5 * hash(id, 9));
    color = mix(color, c * 0.72, smoothstep(0.10, 0.24, away));
    return true;
#endif
    if (hash(id, 4) > bushChance(c, ground.g)) return false;
    float patch_ = 0.5 + 0.5 * sin(at.x * 21.0 + float(uBlockId.x) * uCell * 21.0) * sin(at.y * 17.0 + float(uBlockId.y) * uCell * 17.0);
    float big = hash(id, 5);
    big = 0.55 + 0.75 * big * big;
    float wide = uCell * 1000.0 * big * 1.05;
    float tall = mix(2.0, 3.6, patch_) * (0.7 + 0.5 * big) * (1.0 - 0.45 * smoothstep(0.2, 0.8, ground.g));
    size = vec3(wide, max(tall, wide * 0.66), wide * (0.8 + 0.4 * hash(id, 6)));
    foot = vec3(at, lift((ground.r - 0.25 - ground.g * wide * 0.4) * 0.001));
    // The photograph has the canopy's own shade in it; leaves are lighter
    vec3 tint = mix(vec3(0.115, 0.140, 0.048), vec3(0.205, 0.190, 0.080), hash(id, 7));
    tint = mix(tint, vec3(0.27, 0.25, 0.165), step(0.86, hash(id, 8)));
    color = mix(tint, c * 2.6, 0.40) * (0.75 + 0.5 * hash(id, 9));
    vec3 leaf = natural(c);
    leaf *= mix(1.7, 0.085 / max(lightOf(leaf), 0.02), 0.5) * mix(vec3(1.22, 1.04, 0.82), vec3(0.80, 0.94, 0.98), hash(id, 7));
    color = mix(leaf * (0.62 + 0.66 * hash(id, 9)), color, uHeath);
    // Further off, melt into the photograph
    color = mix(color, natural(c) * 1.55, max(smoothstep(0.25, 1.0, away) * 0.92, uHigh.y));
    return true;
  }

  // Turned, and squashed a little, so no two look alike
  vec3 pose(vec3 p, float seed) {
    float a = seed * 40.0, c = cos(a), s = sin(a);
    p.xz = vec2(p.x * c - p.z * s, p.x * s + p.z * c);
    return p;
  }
`;

export const plantVertex = /* glsl */ `
  ${plantChunk}
  in float aSpray;
  uniform float uPixel;
  out vec3 vNormal;
  out vec3 vColor;
  out vec3 vLeaf;       // metres within the plant
  out vec3 vLocal;
  out float vHigh;
  void main() {
    vec3 foot, size, color;
    float seed;
    if (!grow(foot, size, color, seed)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec3 p = pose(position, seed);
    // Wind leans on the crowns
    float sway = 0.05 * p.y * sin(uTime * 1.9 + seed * 20.0 + foot.x * 60.0) * size.y;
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
    vLeaf = m + seed * 71.0;
    vec3 n = normalize(pose(normal, seed) / size);
    n.xz = fromGround(n.xz);
    vNormal = n;
    vHigh = clamp(m.y / size.y, 0.0, 1.0);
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
  layout(location = 0) out vec4 outAlbedo;
  layout(location = 1) out vec4 outNormal;
  layout(location = 2) out vec4 outDist;
  void main() {
#ifdef GRASS
    outAlbedo = vec4(sqrt(vColor * mix(0.45, 1.15, vHigh)), 0.0);
    outNormal = vec4(uFrame * normalize(vNormal), 3.0);
    outDist = vec4(length(vLocal));
    return;
#endif
    vec3 n = normalize(vNormal), v = normalize(vLocal);
    float px = length(fwidth(vLeaf));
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
    float seed;
    if (!grow(foot, size, color, seed)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec3 m = pose(position, seed) * size * 0.94;
    gl_Position = projectionMatrix * viewMatrix * vec4(bendArc(fromGround(foot.xy + m.xz * 0.001), foot.z + m.y * 0.001), 1.0);
  }
`;
