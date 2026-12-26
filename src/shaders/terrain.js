import { FALLS } from '../lib/grid.js';
import { bendChunk, liftChunk, toneChunk } from './world.js';

export const ROCKY = 1.6; // km from the lighthouses that cliffs are drawn as bare rock

/** How much of its own shape a tile has. With the rest it's still like the part of its parent that it melts out of */
export const meltChunk = /* glsl */ `
  uniform float uMorph;   // distance at which this tile takes over from its parent
  uniform float uFade;    // and how far it has, since it came
  float ownShape(vec3 at, vec3 eye) { return min(uFade, 1.0 - smoothstep(0.72, 1.0, length(at - eye) / uMorph)); }
  // From where that's measured: the higher of the two shapes, as tiles are chosen by their highest point
  float crest(vec2 heights) { return lift(max(max(heights.x, heights.y), 0.0)); }
`;

export const terrainVertex = /* glsl */ `
  ${bendChunk}
  ${liftChunk}
  ${meltChunk}
  in vec2 aHeight;        // true height, and the same as the parent tile has it; km
  uniform vec3 uCenter;
  out vec2 vUv;
  out vec3 vLocal;        // from the camera, in the bent world
  out vec3 vRel;          // from the tile's centre, unbent, in the Earth frame
  out float vHeight;
  out float vFine;
  void main() {
    vUv = uv;
    vec3 up = normalize(uCenter + position);
    vFine = ownShape(bendPoint((modelMatrix * vec4(position + up * crest(aHeight), 1.0)).xyz), cameraPosition);
    vHeight = mix(aHeight.y, aHeight.x, vFine);
    // The sea bed is only drawn just below the surface: its true depth is noted instead
    vRel = position + up * lift(max(vHeight, -0.0025));
    vec3 p = bendPoint((modelMatrix * vec4(vRel, 1.0)).xyz);
    vLocal = p - cameraPosition;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

export const terrainFragment = /* glsl */ `
  uniform sampler2D uSatellite;
  uniform sampler2D uSlope;
  uniform sampler2D uParentSatellite;
  uniform sampler2D uParentSlope;
  uniform highp sampler3D uNoise;
  uniform vec3 uCenter;
  uniform vec3 uNoiseShift;    // the tile's centre within the repeating noise
  uniform vec3 uWindow;        // which part of the photograph is ours: corner, size
  uniform vec3 uParentWindow;
  uniform vec2 uQuadrant;
  uniform vec2 uCoarse;        // whether this tile, and its parent, are the low-zoom imagery
  uniform float uHasParent;
  uniform vec3 uCape;          // the lighthouse, seen from the tile's centre
  uniform vec4 uRock;          // colour of bare cliffs near it, and how much to use it
  uniform float uBeds;         // layered sandstone, or columns of lava
  uniform vec2 uVeiled;        // the photograph, and its parent's: 1 may be faded near the sea; more, and the map is certain of its water
  uniform sampler2D uStreets;  // street lights: sodium, white
  uniform sampler2D uParentStreets;
  uniform vec3 uStreetWindow;
  uniform vec3 uParentStreetWindow;
  uniform vec4 uLit;           // how far these, and the parent's, have come on
  in vec2 vUv;
  in vec3 vLocal;
  in vec3 vRel;
  in float vHeight;
  in float vFine;
  layout(location = 0) out vec4 outAlbedo;
  layout(location = 1) out vec4 outNormal;   // Earth frame; w: water 0..1
  layout(location = 2) out vec4 outDist;

  ${toneChunk}
  ${liftChunk}
  vec3 tone(vec3 c, float coarse) { return coarse < 0.5 ? c : calm(c); }

  // From afar the photographs of small islands are faded into the sea. Where
  // there's land, take the sea back out.
  vec3 unveil(vec3 c, float land) {
    const vec3 SEA = vec3(0.0012, 0.0044, 0.0116);
    float veil = clamp((c.b - max(c.g * 0.6, c.r)) / 0.012, 0.0, 0.62) * land * (1.0 - smoothstep(0.03, 0.08, c.g));
    return max(c - veil * SEA, 0.0) / (1.0 - veil) * mix(vec3(1.0), vec3(1.55, 1.05, 0.62), veil / 0.62);
  }

  // Streets in the shade of tall buildings come out as blue as canals. We have
  // shadows of our own: where it's surely land, take the blue out
  vec3 unshade(vec3 c, float land) {
    float shade = smoothstep(0.002, 0.018, c.b - max(c.r, c.g * 0.92)) * (1.0 - smoothstep(0.10, 0.25, c.b)) * land;
    return mix(c, vec3(1.08, 1.02, 0.94) * dot(c, vec3(0.3, 0.5, 0.2)) * 1.5, shade);
  }
  vec3 mend(vec3 c, float how, float land) { return how > 1.5 ? unshade(c, land) : how > 0.5 ? unveil(c, land) : c; }

  float hash1(float x) { x = fract(x * 0.1031); x *= x + 33.33; return fract(2.0 * x * x); } // no sin(): every card has its own
  float noise1(float x) {
    float i = floor(x), f = fract(x);
    return mix(hash1(i), hash1(i + 1.0), f * f * (3.0 - 2.0 * f));
  }

  // Tilt a normal by a height field, from screen-space differences alone
  vec3 bump(vec3 n, vec3 p, float h) {
    vec3 dx = dFdx(p), dy = dFdy(p);
    vec3 r1 = cross(dy, n), r2 = cross(n, dx);
    float det = dot(dx, r1);
    vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
    vec3 b = abs(det) * n - g;
    return dot(b, b) > 0.0 ? normalize(b) : n;   // from close to, great tiles are too coarse for differences
  }

  void main() {
    vec3 dir = normalize(uCenter + vRel);
    vec3 east = normalize(vec3(dir.z, 0.0, -dir.x));
    vec3 north = cross(dir, east);
    vec4 slope = texture(uSlope, vUv);
    vec3 albedo = tone(texture(uSatellite, uWindow.xy + vUv * uWindow.z).rgb, uCoarse.x);
    albedo = mend(albedo, uVeiled.x, 1.0 - slope.b);
    if (uHasParent > 0.5 && vFine < 0.999) {
      vec2 uv = uQuadrant + vUv * 0.5;
      vec3 before = texture(uParentSatellite, uParentWindow.xy + uv * uParentWindow.z).rgb;
      before = tone(before, uCoarse.y);
      before = mend(before, uVeiled.y, 1.0 - texture(uParentSlope, uv).b);
      albedo = mix(before, albedo, vFine);
      slope = mix(texture(uParentSlope, uv), slope, vFine);
    }
    vec2 s = (slope.rg * 255.0 - 128.0) / 127.0;
    // Slopes that lay in shadow that day are nearly black in the photographs, or
    // pure green. No land is, least of all where it's steep
    float shaded = smoothstep(0.08, 0.40, dot(s, s) / (9.0 - 8.0 * min(dot(s, s), 1.0)));
    albedo += vec3(0.0125, 0.0150, 0.0090) * mix(1.0, 2.3, shaded) * (1.0 - smoothstep(0.0, mix(0.030, 0.056, shaded), dot(albedo, vec3(0.3, 0.6, 0.1)))) * (1.0 - slope.b);
    albedo = mix(natural(albedo), albedo, slope.b);
    // Snow that lay in the shade is blue in them. It's white, and we have shadows of our own
    float cold = smoothstep(0.72, 0.92, albedo.b / (albedo.g + 0.002)) * smoothstep(0.02, 0.12, (max(albedo.b, albedo.g) - albedo.r) / (albedo.r + albedo.g + albedo.b + 0.002));
    albedo = mix(albedo, dot(albedo, vec3(0.30, 0.55, 0.15)) * vec3(1.32, 1.28, 1.24), cold * smoothstep(1.0, 1.8, vHeight) * (1.0 - slope.b));
    vec3 n = vec3(s, sqrt(max(1.0 - dot(s, s), 0.02)));
    n.xy *= liftSlope(vHeight) / 3.0;   // slopes are stored at three times life
    vec3 normal = normalize(east * n.x + north * n.y + dir * n.z);

    float certain = step(1.1, uVeiled.x), kind = slope.a / max(slope.b, 0.004), sea = smoothstep(0.5, 0.9, kind);
    float run = (1.0 - sea) * min(kind / ${FALLS.toFixed(1)}, 1.0);   // up to 0.2 rapids, and above that it falls
    float still = certain * slope.b * (1.0 - min(run * 5.0, 1.0));
    if (still > 0.0) {
      // Boats, whitecaps and noise are brighter than the water around them. And where all of it
      // is white and grey, though it lies level, that was the sun in it that day
      vec3 around = tone(textureLod(uSatellite, uWindow.xy + vUv * uWindow.z, 5.0).rgb, uCoarse.x);
      float least = min(around.r, around.b), most = max(around.r, max(around.g, around.b));
      albedo = mix(albedo, min(albedo, around * 1.2 + 0.004), still);
      albedo = mix(albedo, vec3(0.026, 0.056, 0.049), still * (1.0 - sea) * smoothstep(0.07, 0.22, least) * smoothstep(0.50, 0.72, least / (most + 0.001)));
    }
    // Sand is warm, water isn't. Glint and surf in the photograph still count: they're a
    // little warm in all, but hardly for how bright they are. And there are brown rivers:
    // where the map says water, only what's as bright as sand is sand
    float sand = (albedo.r - albedo.b) * min(0.30 / (albedo.r + albedo.b + 0.001), 1.0) * mix(1.0, smoothstep(0.45, 0.70, albedo.r + albedo.b), certain);
    float water = slope.b * (1.0 - smoothstep(0.02, 0.05, sand * (1.0 - slope.b * 0.6)));
    // Fading out along the coast: if whole tiles had it or not, cliffs would change at their edges
    float bare = uRock.a * (1.0 - smoothstep(0.7, ${ROCKY.toFixed(1)}, distance(vRel, uCape)));
    // The mesh is coarser than the coast. Where it climbs out of the sea that's the shore:
    // what the photograph has there, surf and all, belongs at its foot. (Rivers and lakes lie level)
    vec3 facet = cross(dFdx(vRel), dFdy(vRel));
    vec2 across = dFdx(vUv), along = dFdy(vUv);
    vec2 uphill = vec2(along.y * dFdx(vHeight) - across.y * dFdy(vHeight), across.x * dFdy(vHeight) - along.x * dFdx(vHeight)) * sign(across.x * along.y - across.y * along.x);
    // By the lighthouses there are none: what's level is a reef, or a beach
    float ashore = sea * max(smoothstep(0.0003, 0.0012, vHeight) * smoothstep(0.008, 0.035, 1.0 - abs(dot(facet, dir)) / max(length(facet), 1e-24)),
      uRock.a * smoothstep(-0.0003, 0.0002, vHeight));
    // And where a river falls it's no mirror, but white, as in the photograph
    float falls = max(run - 0.2, 0.0) * 1.25 * smoothstep(0.16, 0.40, dot(albedo, vec3(0.3, 0.6, 0.1)));
    water *= 1.0 - max(ashore, falls);
    if (water < 0.012) water = 0.0;    // land or not: what goes into alpha hangs on it
    if (ashore * slope.b > 0.01) {
      // It looks like the land further up
      vec2 at = vUv, up = uphill / max(length(uphill), 1e-20) * 0.008;
      for (int i = 0; i < 4 && textureLod(uSlope, at, 0.0).b > 0.1; i++) at += up;
      vec3 land = natural(tone(textureGrad(uSatellite, uWindow.xy + clamp(at + up, 0.0, 1.0) * uWindow.z, across * uWindow.z, along * uWindow.z).rgb, uCoarse.x));
      albedo = mix(albedo, mix(land, vec3(0.072, 0.066, 0.055), bare), ashore * slope.b);
    }

    // Up close the photograph runs out: add grain, and make bare rock of the
    // cliffs, where a photograph from above is only a smear
    float px = length(fwidth(vRel));
    float relief = 0.0;
    float close = (1.0 - smoothstep(0.0025, 0.012, px)) * (1.0 - smoothstep(0.75, 0.96, water));
    if (close > 0.0 && water < 0.99) {
      vec3 ground = uNoiseShift + vRel - dir * lift(vHeight);
      vec3 q = ground + dir * vHeight;
      vec4 grain = texture(uNoise, q / 0.0078125);
      vec4 coarse = texture(uNoise, q / 0.0625);
      float slant = 1.0 - dot(normal, dir);
      float steep = smoothstep(0.16, 0.34, slant + (coarse.b - 0.5) * 0.14) * bare;
      // Grass holds on where it's not a wall, and where it does the photograph is green
      float green = (albedo.g - 0.5 * (albedo.r + albedo.b)) / (albedo.g + 0.004);
      steep *= 1.0 - smoothstep(0.12, 0.34, green) * (1.0 - smoothstep(0.26, 0.42, slant + (coarse.g - 0.45) * 0.16));
      vec4 chip = texture(uNoise, q / 0.0021);
      float near = 1.0 - smoothstep(0.0003, 0.0014, px);
      // Every kind of relief is level on average, or there'd be a step wherever one
      // gives way to another
      const float MEAN = 0.45;
      relief = ((coarse.g - MEAN) * 1.2 + (grain.g - MEAN) * 0.30) * 0.0006;
      // Our cliffs reach a little further out than those in the photograph, which has sea there, or
      // surf. White on top of Cape Otway is a path, though
      float warmth = (albedo.r - albedo.b) / (albedo.r + albedo.b + 0.01);
      float surfy = smoothstep(0.20, 0.38, albedo.b) * (1.0 - smoothstep(0.06, 0.14, warmth)) * (1.0 - smoothstep(0.7, 0.9, uBeds) * smoothstep(0.012, 0.030, vHeight));
      float marine = max(smoothstep(0.02, 0.20, -warmth), surfy) * bare * (1.0 - smoothstep(0.0, 0.05, water));
      // Weed, and where it's lava boulders above it
      float stony = (1.0 - smoothstep(0.7, 0.9, uBeds)) * smoothstep(0.0009, 0.0024, vHeight + (coarse.a - 0.5) * 0.002);
      vec3 shore = mix(vec3(0.062, 0.078, 0.034) * (0.55 + coarse.g), uRock.rgb * vec3(1.15, 1.25, 1.33) * (0.35 + 1.4 * smoothstep(0.25, 0.75, grain.g * 0.6 + chip.g * 0.4)), stony);
      albedo = mix(albedo, shore, marine * close);
      if (steep < 0.99) {
        // Turf: rank tussocks, grazed lawns between them, and paler, drier spots
        float turf = smoothstep(0.02, 0.12, green) * (1.0 - steep);
        vec4 broad = texture(uNoise, q / 0.171);
        float tuft = smoothstep(0.28, 0.78, coarse.g * 0.30 + grain.g * 0.42 + chip.g * 0.32);
        vec3 sward = albedo * mix(vec3(0.46, 0.50, 0.44), vec3(1.42, 1.36, 1.22), tuft);
        sward *= mix(vec3(0.80, 0.92, 0.84), vec3(1.30, 1.12, 0.90), smoothstep(0.35, 0.70, broad.g * 0.6 + coarse.a * 0.4));
        albedo = mix(albedo, sward, turf * close);
        relief += turf * ((grain.g - MEAN) * 0.45 + (chip.g - MEAN) * 0.16 * near) * 0.0006;
      }
      if (steep > 0.01) {
        // Fluted downwards, bedded across, weathered in patches
        vec4 flute = texture(uNoise, (ground + dir * vHeight * mix(0.14, 0.42, uBeds)) / 0.0625);
        vec4 crag = texture(uNoise, (ground + dir * vHeight * mix(0.30, 0.95, uBeds) + 0.003) / 0.03125);
        vec4 patches = texture(uNoise, q / 0.25);
        float bed = vHeight * 1000.0 + (patches.a - 0.5) * 7.0 + (coarse.a - 0.5) * 2.4 + (grain.a - 0.5) * 0.8;
        float beds = smoothstep(0.25, 0.75, noise1(bed * 0.31)) * 0.6 + smoothstep(0.35, 0.65, noise1(bed * 1.3 + 9.0)) * 0.4;
        // Beds come and go; they aren't ruled lines
        beds = mix(0.5, beds, uBeds * smoothstep(0.34, 0.62, coarse.b * 0.4 + crag.a * 0.3 + patches.b * 0.3) * smoothstep(0.35, 0.95, steep));
        float hollow = flute.g * 0.36 + crag.g * 0.30 + grain.g * 0.20 + mix(0.5, chip.g, near) * 0.14;
        vec3 rock = uRock.rgb * mix(vec3(0.62, 0.60, 0.60), vec3(1.30, 1.18, 1.04), smoothstep(0.30, 0.72, patches.g + (beds - 0.5) * 0.40 + (crag.r - 0.5) * 0.35));
        rock *= 0.45 + 1.0 * smoothstep(0.25, 0.80, hollow) * (0.72 + 0.4 * beds);
        // Lava cracks into columns as it cools. Between two flows lies rubble, baked red
        float lava = uBeds > 0.0 ? (1.0 - smoothstep(0.7, 0.9, uBeds)) * smoothstep(0.22, 0.42, slant) : 0.0, columns = 0.0;
        if (lava > 0.0) {
          vec4 bundle = texture(uNoise, (ground + dir * vHeight * 0.07) / 0.0135);
          vec4 column = texture(uNoise, (ground + dir * vHeight * 0.04) / 0.0044);
          columns = (bundle.g - MEAN) * 1.5 + (column.g - MEAN) * 0.55;
          float cracks = smoothstep(0.24, 0.60, bundle.g * 0.6 + column.g * 0.4);
          vec3 basalt = uRock.rgb * vec3(0.80, 0.83, 0.88) * mix(0.32, 1.10, cracks) * (0.70 + 0.6 * patches.g);
          float baked = smoothstep(0.56, 0.74, noise1(bed * 0.083 + 3.0)) * smoothstep(0.36, 0.58, patches.r * 0.6 + coarse.a * 0.4);
          basalt = mix(basalt, vec3(0.128, 0.072, 0.048) * (0.35 + 0.8 * cracks), 0.75 * baked);
          basalt = mix(basalt, vec3(0.200, 0.195, 0.160), 0.45 * smoothstep(0.50, 0.68, patches.b * 0.5 + grain.a * 0.5) * cracks);
          rock = mix(rock, basalt, lava);
        }
        // Scrub hangs on wherever it isn't too steep
        float hold = smoothstep(0.50, 0.68, patches.a + (crag.b - 0.5) * 0.5 - (slant - 0.35) * 0.9 + smoothstep(0.02, 0.07, vHeight) * 0.10);
        rock = mix(rock, vec3(0.040, 0.058, 0.024) * (0.55 + 1.1 * grain.b), hold);
        albedo = mix(albedo, rock, steep * close);
        relief = mix(relief, ((flute.g - MEAN) * 2.4 + (crag.g - MEAN) * 1.9 + (grain.g - MEAN) * 0.55 + (chip.g - MEAN) * 0.12 * near + (beds - 0.5) * 0.7 + columns * lava) * 0.001, steep);
      }
      // Photographs taken from above are stretched down any other cliff. Give it beds and
      // crags of its own, but not where it's all snow
      float snow = smoothstep(0.38, 0.58, albedo.b) * (1.0 - smoothstep(0.04, 0.14, (albedo.r - albedo.b) / (albedo.r + albedo.b)));
      // By a warm sea it's surf that the photograph has where our shore begins
      float surf = snow * (1.0 - smoothstep(0.03, 0.08, vHeight)) * (1.0 - smoothstep(0.80, 0.87, abs(dir.y))) * smoothstep(0.02, 0.10, slant);
      albedo = mix(albedo, vec3(0.070, 0.064, 0.056) * (0.5 + coarse.g), surf * close);
      snow -= surf;
      float wild = smoothstep(0.20, 0.50, slant + (coarse.b - 0.5) * 0.12) * (1.0 - bare) * (1.0 - snow);
      if (wild > 0.01) {
        vec4 warp = texture(uNoise, q / 0.71);
        vec4 crag = texture(uNoise, (ground + dir * vHeight * 0.55) / 0.147);
        float level = vHeight * 1000.0 + (warp.a - 0.5) * 60.0 + (crag.a - 0.5) * 14.0 + (coarse.a - 0.5) * 5.0;
        float beds = noise1(level * 0.0121) * 0.36 + noise1(level * 0.047 + 5.0) * 0.36 + noise1(level * 0.17 + 9.0) * 0.28;
        beds = smoothstep(0.26, 0.72, beds);
        float hollow = smoothstep(0.24, 0.70, crag.g * 0.62 + coarse.g * 0.38);
        // Only the colour of the photograph, without its streaks
        vec3 stone = mix(albedo, tone(textureLod(uSatellite, uWindow.xy + vUv * uWindow.z, 4.0).rgb, uCoarse.x), 0.8 * (1.0 - surf));
        // In dry country it's sandstone, in plain layers
        float dry = smoothstep(0.03, 0.22, (stone.r - stone.b) / (stone.r + stone.b + 0.002)) * smoothstep(0.10, 0.30, stone.r);
        beds = mix(mix(0.5, beds, 0.55), beds, dry);
        stone *= mix(mix(vec3(0.50, 0.46, 0.44), vec3(0.40, 0.27, 0.20), dry), vec3(1.14, 1.12, 1.08), beds) * (0.45 + 0.75 * hollow);
        albedo = mix(albedo, stone, wild * close);
        relief += wild * ((crag.g - MEAN) * 11.0 + (coarse.g - MEAN) * 3.0 + (beds - 0.5) * 5.0) * 0.001;
      }
      albedo *= 1.0 + close * ((grain.a - 0.5) * 0.7 + (coarse.b - 0.45) * 0.3);
      // Black and wet where the waves reach
      float dry = smoothstep(0.0015, 0.0062, vHeight + (coarse.a - 0.5) * 0.004);
      albedo = mix(min(albedo, vec3(0.055, 0.050, 0.045)) * (0.4 + grain.g), albedo, max(dry, 1.0 - bare * close));
    }
    // Out here, since there are no derivatives across the edge of a branch
    normal = normalize(mix(normal, bump(normal, vRel, relief * close), close));

    // Street lights, packed into what's left: 0 is unknown, then how bright, in
    // the lower half for sodium and the upper for white
    float street = 0.0;
    if (uLit.x + uLit.y > 0.0) {
      // From afar towns are drawn brighter than life; maps of whole roads already are
      float gain = mix(1.0, 4.6, smoothstep(0.0005, 0.007, px));
      vec2 lamps = texture(uStreets, uStreetWindow.xy + vUv * uStreetWindow.z).rg * (uLit.z < 0.0 ? -uLit.z : mix(1.0, gain, uLit.z));
      float on = uLit.x;
      if (uLit.y > 0.5) {
        lamps = mix(texture(uParentStreets, uParentStreetWindow.xy + vUv * uParentStreetWindow.z).rg * (uLit.w < 0.0 ? -uLit.w : mix(1.0, gain, uLit.w)), lamps, min(on, vFine));
        on = 1.0;
      }
      if (hash1(dot(gl_FragCoord.xy, vec2(0.7548777, 0.5698403)) + uLit.x) < on) {
        float light = floor(sqrt(min(lamps.r + lamps.g, 1.0)) * 126.0 + 0.5);
        street = ((lamps.g > lamps.r ? 128.0 : 1.0) + light) / 255.0;
      }
    }
    // Depth, of which one value is set aside for lakes and rivers: the sea skips it, or there'd be a line of river in it
    float depth = clamp(-vHeight / 0.018, 0.0, 1.0);
    depth = vHeight > 0.0032 ? 254.0 / 255.0 : depth > 253.4 / 255.0 ? 1.0 : depth;
    outAlbedo = vec4(sqrt(max(albedo, 0.0)), water > 0.0 ? depth : street);
    outNormal = vec4(normal, water);
    outDist = vec4(length(vLocal));
  }
`;
