import { worldChunk, skyChunk, toneChunk } from './world.js';
import { viewChunk, cloudDensityChunk, neverChunk } from './passes.js';
import { wavesChunk } from './sea.js';
import { HILLS } from '../lib/lighthouses.js';

/**
 * Light everything: ground, sea, cities, weather, air, stars.
 *
 * With PANORAMA defined it draws a small map of the sky instead (or, in the
 * hollow world, of the far side), which then lights the ground and is
 * reflected in the sea.
 */
export const compositeFragment = /* glsl */ `
  ${worldChunk}
  ${skyChunk}
  ${viewChunk}
  ${cloudDensityChunk}
  ${wavesChunk}
  ${toneChunk}
  ${neverChunk}
  uniform sampler2D uMercator;
  uniform sampler2D uMarble;
  uniform float uHasMercator;
  uniform float uStars;
  uniform float uAirDensity;
  uniform float uDusk;                // light left in the world as the film ends; the lamps keep theirs
  uniform float uAirFar;              // and what's left of that 250 km from us
  uniform float uAirAbove;            // how much of it there is overhead
#ifndef PANORAMA
  uniform sampler2D uGAlbedo;         // sqrt of colour; a: depth of water, or glow
  uniform sampler2D uGNormal;         // Earth frame; w: 0..1 water, 2 built, 3 leaves, 3.7 coated glass, 4 clear glass, 5 birds
  uniform sampler2D uGDist;
  uniform sampler2D uSea;             // sideways drift, height (m); distance
  uniform highp sampler2DArray uWaveSlope;
  uniform sampler2D uSky;
  uniform sampler2D uCloudLight;
  uniform sampler2D uCloudDepth;
  uniform highp sampler2DShadow uShadowMap;   // three cascades, in three quarters of it
  uniform mat4 uShadowMat[3];
  uniform float uShadowOn;
  uniform vec3 uShadowBias;
  uniform float uSeaOn;
  uniform int uMirror;                // steps to look for reflections of what's near; 0: none
  uniform int uAround;                // looks around for what hides the sky; 0: none
  uniform vec4 uLamp[2];              // lanterns, in the bent world; w: whether lit
  uniform float uLampGlint[2];        // how squarely a beam points at us
  uniform float uLampStar[2];         // and what's left of it between beams, from far away
  uniform sampler2D uLampHills;       // how steeply the land rises towards each lamp's light: see lib/lighthouses.js
  uniform mat3 uLampFrame[2];         // east, up and south at the lanterns
  uniform vec4 uBeam[7];              // directions; three from the first lamp, four from the second
  uniform vec4 uShip[5];              // from the camera on the ground's own map, km; heading
  uniform vec2 uShipSize[5];          // length km, speed km/s
  uniform vec4 uTrail[3];             // vapour trails: great circles, and how far along the aircraft is
  uniform vec4 uTrailFrom[3];         // where each began, and how strong it is
  uniform float uAurora;              // whether it could be above the horizon
#endif
  uniform int uAirSteps;
  uniform int uOne;                   // 1. Loops up to so many times uOne can't be unrolled: written out in full,
                                      // some graphics cards would take ten seconds to compile them
  out vec4 outColor;                  // rgb light, a distance for reprojection

  // ---- maps ----

  struct Grads { vec2 uv, dx, dy; };

  Grads mapGrads(vec3 d, vec3 ddx, vec3 ddy) {
    Grads g;
    g.uv = equirectUv(d);
    g.dx = equirectUv(ddx) - g.uv;
    g.dy = equirectUv(ddy) - g.uv;
    g.dx.x -= floor(g.dx.x + 0.5);
    g.dy.x -= floor(g.dy.x + 0.5);
    return g;
  }

  float mercY(float sinLat) { return 0.5 + atanh(clamp(sinLat, -0.9975, 0.9975)) / (2.0 * PI); }

  // Towards the poles the photographs are patchwork, then stop. This map has
  // the ice sheets whole, and the sea ice; add floes and leads to that.
  vec3 polar(vec3 albedo, inout float water, vec3 d, float px) {
    float amount = smoothstep(0.85, 0.88, abs(d.y));
    if (amount <= 0.0) return albedo;
    float lod = log2(max(px / (9.8 * max(sqrt(1.0 - d.y * d.y), 0.15)), 1.0));
    vec3 map = textureLod(uMarble, equirectUv(d), min(lod, 4.0)).rgb;
    float ice = smoothstep(0.16, 0.62, min(map.r, map.b));
    if (d.y < 0.0) ice = max(ice, 1.0 - smoothstep(0.05, 0.13, map.b - map.r));
    // Ice sheets only from afar: close up, the photographs are fine. In the north what's as
    // bright but lies on water is pack ice, and where we have no photographs all of it is.
    // Not in Greenland, though our shallow tiles think it's water: an ellipse round 74 N, 41 W
    float afloat = max(water, smoothstep(0.980, 0.992, d.y));
    if (d.y > 0.0) afloat *= smoothstep(0.90, 1.15, length(vec2(dot(d, vec3(0.656, 0.0, -0.755)) / 0.105, dot(d - vec3(0.208, 0.961, 0.181), vec3(-0.726, 0.275, -0.631)) / 0.21)));
    float sheet = smoothstep(0.62, 0.80, min(map.r, map.b)) * (1.0 - (d.y > 0.0 ? afloat : 0.0));
    amount = max(amount * sheet * smoothstep(0.15, 1.2, px),
                 smoothstep(0.895, 0.925, abs(d.y)) * max(afloat, smoothstep(0.15, 1.2, px)));
    float sea = afloat * (1.0 - sheet);
    // Round the north pole the map has the pack ice end in a line. Let it thin out
    // over a few hundred km
    float high = sea * smoothstep(0.955, 0.978, d.y);
    float pack = high > 0.0 ? smoothstep(0.10, 0.62, dot(textureLod(uMarble, equirectUv(d), 5.0).rb, vec2(0.5))) : 0.0;
    if (amount <= 0.0 || max(ice, pack) <= 0.0) return albedo;
    vec3 q = d * R;
    vec4 broad = textureLod(uNoise, q / 1900.0, log2(max(px * 128.0 / 1900.0, 1.0)));
    vec4 fine = textureLod(uNoise, q / 260.0 + broad.a * 0.3, log2(max(px * 128.0 / 260.0, 1.0)));
    float n = (broad.a - 0.5) * 0.9 + (broad.g - 0.5) * 0.8 + (fine.g - 0.5) * 0.5;
    ice = smoothstep(0.25, 0.75, ice + n * mix(0.3, 1.0, sea) * (1.0 - abs(2.0 * ice - 1.0)));
    if (high > 0.0) {
      vec4 mid = textureLod(uNoise, q / 640.0 + broad.a * 0.4, log2(max(px * 128.0 / 640.0, 1.0)));
      float floes = pack * 1.5 + (broad.a - 0.5) * 1.1 + (mid.g - 0.5) * 0.9 + (fine.g - 0.5) * 0.9;
      ice = mix(ice, smoothstep(0.52, 0.70, floes) * smoothstep(0.0, 0.1, pack), high);
      albedo = mix(albedo, vec3(0.010, 0.022, 0.048), high * amount);
      water = mix(water, 1.0, high * amount);
    }
    // Floes: cells with dark water between, more of it towards the edge
    float gaps = max(1.0 - smoothstep(0.30, 0.46, broad.g), 0.7 * (1.0 - smoothstep(0.26, 0.44, fine.g)));
    vec3 snow = vec3(0.80, 0.84, 0.88) * mix(1.0, 0.88 + 0.5 * n, 0.4 + 0.6 * sea) * mix(1.0, clamp(map.r / 0.86, 0.6, 1.0), 0.5);
    snow = mix(snow, vec3(0.10, 0.16, 0.22), sea * gaps * 0.7);
    // An ice sheet as bright as it is would be a blank. Leave room for clouds to be whiter,
    // and bring out what little the map shows of its domes, ridges and streams
    float tone = map.g / max(textureLod(uMarble, equirectUv(d), 5.5).g, 0.01);
    snow = mix(snow, vec3(0.25, 0.32, 0.42) * clamp(pow(tone, 9.0), 0.45, 2.2) * (1.0 + 0.7 * n), sheet);
    ice *= amount;
    water *= 1.0 - ice;
    return mix(albedo, snow, ice);
  }

  vec3 globeAlbedo(vec3 d, vec3 ddx, vec3 ddy) {
    Grads g = mapGrads(d, ddx, ddy);
    // Longitude races round near the poles; unclamped, the footprint covers the
    // whole map and the pole turns the average colour of the Earth
    vec3 marble = textureGrad(uMarble, g.uv, clamp(g.dx, -0.01, 0.01), clamp(g.dy, -0.01, 0.01)).rgb;
    if (uHasMercator < 0.5) return marble;
    float y = mercY(d.y);
    vec3 sat = calm(textureGrad(uMercator, vec2(g.uv.x, y),
      vec2(g.dx.x, mercY(ddx.y) - y), vec2(g.dy.x, mercY(ddy.y) - y)).rgb);
    return mix(sat, marble, smoothstep(0.985, 0.995, abs(d.y)));
  }

  // Water, going by colour: dark, and bluer than it is red
  float seaMask(vec3 albedo) {
    return smoothstep(0.004, 0.03, albedo.b - albedo.r) * (1.0 - smoothstep(0.10, 0.25, albedo.g));
  }

  // The clouds of cloudDensity(), from above: the same billows in the same places
  float billows(vec3 d, float c, float px) {
    if (c < 0.05) return 0.0;
    c = smoothstep(0.05, 0.85, c);
    vec3 q = d * (R + mix(CLOUD_LO, CLOUD_HI, mix(0.14, 0.40, c)));
    float base = remap(textureLod(uNoise, q / 27.0 + vec3(uTime * 0.0004, 0.0, 0.0), log2(max(px * 4.7, 1.0))).r, 1.0 - mix(0.45, 1.0, c), 1.0);
    if (base <= 0.0) return 0.0;
    vec3 e = textureLod(uNoise, q / 6.1 - vec3(0.0, uTime * 0.002, 0.0), log2(max(px * 21.0, 1.0))).rgb;
    base = remap(base, (1.0 - e.g * 0.55 - e.b * 0.45) * mix(0.93, 0.62, c) * (1.0 - base * 0.5), 1.0);
    base = remap(base, 0.17 * (1.0 - smoothstep(0.25, 0.8, px)), 1.0);   // what the finest details take off
    return 0.55 * smoothstep(0.0, 0.10 + 0.45 * min(px, 1.0), base) + 0.45 * sqrt(base);   // softer, the less of an edge fits a pixel
  }

  // Flat clouds, for everything too far away to march through.
  // How thick the weather is, 0 to 1: the map, with billows finer than it can
  // hold carved into the thinner parts. Nearer by, just what we'd fly between
  float solidity(float px) { return 1.0 - smoothstep(0.35, 1.7, px); }
  float weather(vec3 d, float px, float lod, Wind w) {
    vec2 uv = cloudUv(d);
    float solid = solidity(px), sum = 0.0;
    for (int i = 0; i < 2 * uOne; i++) {
      float share = i == 0 ? 1.0 - w.melt : w.melt;
      vec2 off = i == 0 ? w.from.xy : w.from.zw;
      if (share <= 0.0) continue;
      float c = textureLod(uCloudMap, uv + off, lod).r;
      if (c < 0.02) continue;
      // The billows go with it: east and north along the ground, per turn of the map
      vec3 from = d + vec3(d.z, 0.0, -d.x) * (2.0 * PI * off.x) + (vec3(0.0, 1.0, 0.0) - d * d.y) * (PI * off.y / max(length(d.xz), 0.1));
      float near = solid > 0.0 ? billows(from, c, px) : 0.0;
      if (solid < 1.0) {
        vec3 q = from * R;
        vec4 mean = textureLod(uNoise, vec3(0.5), 7.0);
        vec4 big = textureLod(uNoise, q / 96.0, log2(max(px * 1.33, 1.0))) - mean;
        vec4 small = textureLod(uNoise, q / 23.0 + big.a * 0.3, log2(max(px * 5.6, 1.0))) - mean;
        float n = big.g * 0.75 + big.b * 0.35 + small.g * 0.40 + small.b * 0.2;
        float close = 1.0 - smoothstep(0.4, 2.0, px);
        if (close > 0.0) {
          vec4 tiny = textureLod(uNoise, q / 5.3 + small.a * 0.5, log2(max(px * 24.0, 1.0))) - mean;
          n += (big.g * 0.35 + small.g * 0.35 + tiny.g * 0.45 + tiny.b * 0.25) * close;
        }
        near = mix(clamp(c + n * smoothstep(0.02, 0.22, c) * (1.0 - 0.88 * smoothstep(0.28, 0.62, c)), 0.0, 1.0), near, solid);
      }
      sum += near * share;
    }
    return sum;
  }

  // Along the ground towards the sun, and how far that way we look to see whether they rise
  vec3 sunward(vec3 d, float mu) {
    vec3 side = uSun - d * mu;
    return side / max(length(side), 1e-3);
  }
  float relief(float px) { return mix(max(px * 1.6, 5.0), max(px * 1.6, 0.9), solidity(px)); }

  // Colour and cover; or just how thick, for what lies in their shade
  vec4 flatClouds(vec3 d, float px, float far, bool shade) {
    Wind w = windAt(d);
    float lod = log2(max(px / cloudMapPixel(), 0.001));
    float mu = dot(d, uSun);
    // Relief: bright towards the light, and in the shade of whatever rises there
    float c = 0.0, next = 0.0;
    for (int i = 0; i < 2 * uOne; i++) {
      next = weather(i == 0 ? d : normalize(d + sunward(d, mu) * relief(px) / R), px, lod, w);
      if (i > 0) break;
      c = next;
      if (shade || c <= 0.0) return vec4(c);
    }
    vec3 side = sunward(d, mu);
    float day = dayAmount(mu), light = max(mu, 0.0), sn = sqrt(max(1.0 - mu * mu, 1e-6)), wide = max(px * 1.6, 5.0), s = relief(px);
    // Clouds have hard edges, once we're near enough to see them
    float close = 1.0 - smoothstep(0.4, 2.0, px);
    float cover = 1.0 - exp(-mix(5.0, 15.0, close) * pow(c, mix(1.9, 2.8, close)));
    float slope = (next - c) * mix(9.0, 5.0, close) / s, steep = 1.0 / sqrt(1.0 + slope * slope);
    if (day > 0.0) {
      float lit = (max(mu, 0.02) - slope * sn) * steep;
      float beyond = cloudMap(cloudUv(normalize(d + side * wide * 4.0 / R)), lod + 1.5, w);
      float shade = smoothstep(-0.10, 0.25, (beyond - c) * 13.0 / (wide * 4.0) - max(mu, 0.0) / sn);
      light = mix(light, max(lit, 0.0), 0.75) * (1.0 - 0.55 * shade);
    }
    // Too small to see from here, their tops and sides stand up into the last light
    float rough = 0.30 * smoothstep(-0.075, 0.015, mu) * exp(-3.0 * max(mu, 0.0));
    light = sqrt(light * light + rough * rough);
    vec3 sun = pow(sunTransmittance(mu, 7.0), vec3(2.0 - smoothstep(-0.06, 0.03, mu)));
    // By night the same, by the light of the far side
    vec3 from = dayside(d, mu);
    float moonlit = max((dot(from, d) - slope * 2.2 * dot(from, side)) * steep, 0.0);
    cover *= far;
    vec3 color = SUN / PI * mix(0.16, 0.66, smoothstep(0.10, 0.78, c))
      * (sun * (0.10 + 0.90 * light) + vec3(0.05, 0.075, 0.11) * day + vec3(0.0091, 0.0131, 0.0209) * (0.30 + 1.10 * moonlit));
    // Towns shine through what's thin, and are drawn brighter than life from space, as below
    if (mu < 0.10) color += townGlow(d) * mix(1.0, 0.30, smoothstep(0.15, 0.80, c)) * (1.0 - smoothstep(-0.10, 0.10, mu))
      * mix(1.0, 3.0, smoothstep(0.0, 3.0, log2(max(px, 0.01))));
    color += vec3(0.7, 0.8, 1.0) * lightning(d, px, w) * 2.4 * cover * (1.0 - day);
    return vec4(color, cover);
  }

  // How much sun gets through the deck to a point below it
  float cloudShadow(Place g, float px, Wind w) {
    if (g.h > CLOUD_HI) return 1.0;
    cloudPixel = px;
    float mu = max(dot(g.dir, uSun), 0.12);
    float d = 0.0;
    for (int i = 0; i < 2 * uOne; i++) {
      float h = mix(4.6, 6.4, float(i));
      if (h < g.h) continue;
      vec3 q = g.dir * R + uSun * ((h - g.h) / mu);
      d += cloudDensity(normalize(q), h, false, 0.0, w);
    }
    return mix(0.22, 1.0, exp(-d * 1.6));
  }

  // ---- the sky, as light ----

  // The sky as a disc, straight up in the middle. Finer towards the horizon,
  // where most reflections go
  vec2 skyUv(vec3 d) {
    float r = 1.0 - sqrt(asin(clamp(d.y, 0.0, 1.0)) / (0.5 * PI)), l = length(d.xz);
    return 0.5 + 0.49 * r * (l > 1e-6 ? d.xz / l : vec2(0.0));
  }
  vec3 skyRay(vec2 uv) {
    vec2 q = (uv - 0.5) / 0.49;
    float l = length(q), y = 1.0 - min(l, 1.0), el = y * y * 0.5 * PI;
    return vec3(cos(el) * (l > 1e-6 ? q / l : vec2(1.0, 0.0)), sin(el)).xzy;
  }

  // The same, for places too far away to share our sky
  vec3 farSky(float mu) {
    return SUN / PI * (vec3(0.05, 0.085, 0.14) * dayAmount(mu) + vec3(0.012, 0.020, 0.036));
  }

  // The colour of open sea: clear indigo in the great gyres, greener towards the
  // poles and where cold water wells up, and stirred into eddies
  vec3 openSea(vec3 d, float px) {
    vec3 q = d * R;
    vec4 broad = textureLod(uNoise, q / 9000.0, log2(max(px * 128.0 / 9000.0, 1.0)));
    vec4 eddies = textureLod(uNoise, q / 2300.0 + (broad.rgb - 0.5) * 0.4, log2(max(px * 128.0 / 2300.0, 1.0)));
    float rich = 0.75 * smoothstep(0.52, 0.92, abs(d.y)) + 0.35 * exp(-d.y * d.y / 0.005)
               + (broad.g - 0.45) * 1.3 + (eddies.g - 0.45) * 1.1;
    return mix(vec3(0.0013, 0.0078, 0.0200), vec3(0.0045, 0.0245, 0.0240), clamp(rich + 0.15, 0.0, 1.0));
  }

#ifndef PANORAMA
  // By night eyes hardly see colours. finalFragment sees to that, but in the hollow world day and
  // night are in one picture, and it can't tell: deserts were mustard, shallow seas emerald
  vec3 nightly(vec3 c, float mu, float t) {
    float dark = (1.0 - smoothstep(-0.14, 0.02, mu)) * smoothstep(150.0, 1200.0, t) * smoothstep(0.0, 0.5, uK * R);
    return mix(c, dot(c, vec3(0.15, 0.60, 0.25)) * vec3(0.72, 0.84, 1.12), 0.65 * dark);
  }

  // Average light from a direction, spread over some angle
  vec3 skyLight(Place g, vec3 local, float lod, float near) {
    vec3 far = farSky(dot(g.dir, uSun));
    if (near <= 0.0) return far;
    // Tilt the direction back upright: our sky serves for all the ground nearby
    vec2 az = vec2(g.B.z, -g.B.x);
    vec3 d = vec3(az * dot(local, g.T) + g.B.xz * dot(local, g.B), dot(local, g.up)).xzy;
    d.y = max(d.y, 0.0);
    return mix(far, textureLod(uSky, skyUv(normalize(d + 1e-5)), lod).rgb, near);
  }

  // ---- shadows ----

  float shadowTap(vec3 c, int i, float spread) {
    float a = dither() * 6.2832, s = 0.0;
    vec2 corner = vec2(float(i & 1), float(i >> 1)) * 0.5;
    vec2 px = spread / vec2(textureSize(uShadowMap, 0));
    for (int k = 0; k < 4 * uOne; k++) {
      float an = a + float(k) * 1.5708, r = 0.5 + 0.5 * float(k);
      s += texture(uShadowMap, vec3(corner + c.xy * 0.5 + vec2(cos(an), sin(an)) * r * px, c.z));
    }
    return s * 0.25;
  }
  // wide: how soft its edge is, km
  float castShadow(vec3 p, vec3 n, float wide) {
    if (uShadowOn < 0.5) return 1.0;
    for (int i = 0; i < 3 * uOne; i++) {
      vec3 c = (uShadowMat[i] * vec4(p + n * uShadowBias[i], 1.0)).xyz;
      vec3 e = abs(c - 0.5);
      float edge = max(e.x, e.y);
      if (edge < 0.48 && e.z < 0.5) {
        float s = shadowTap(c, i, max(wide * 1.1 / uShadowBias[i], 1.6));   // two texels are a bit less than the bias
        return i == 2 ? mix(s, 1.0, smoothstep(0.40, 0.48, edge)) : s;
      }
    }
    return 1.0;
  }

  // ---- lighthouses ----

  const vec3 LAMP = vec3(1.0, 0.845, 0.60);
  const float BEAM_WIDTH = 0.0135;      // radians
  const float LENS = 0.0010;            // km

  // Does a lamp's light get there, or are there hills in the way? v: from the lamp, soft: how wide the edge is, as a slope
  float lampSees(int i, vec3 v, float soft) {
    vec3 q = v * uLampFrame[i];
    float s = max(length(q.xz), 1e-4);
    vec2 at = vec2(atan(q.x, -q.z) / 6.2831853, (float(i) * ${HILLS.far}.0 + 0.5 + clamp(log(s * 0.9 / ${HILLS.from}) / ${Math.log(HILLS.to / HILLS.from).toFixed(5)}, 0.0, 1.0) * ${HILLS.far - 1}.0) / ${HILLS.far * 2}.0);
    return max(smoothstep(-soft, soft, q.y / s - textureLod(uLampHills, at, 0.0).r), 1.0 - smoothstep(${HILLS.from}, ${HILLS.from * 2}, s));
  }

  // Light falling on a surface
  vec3 lampLight(vec3 p, vec3 n) {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 7 * uOne; i++) {
      vec4 b = uBeam[i];
      if (b.w <= 0.0) continue;
      vec3 v = p - uLamp[i < 3 ? 0 : 1].xyz;
      float s = dot(v, b.xyz);
      if (s <= 0.0) continue;
      float r = s * BEAM_WIDTH + LENS, m2 = dot(v, v) - s * s;
      float within = exp(-m2 / (r * r));
      if (within < 1e-4) continue;
      within *= lampSees(i < 3 ? 0 : 1, v, 0.002 + 0.0006 / s);
      sum += LAMP * b.w * 1.6e-3 / (r * r + 2e-5) * within * exp(-s / 30.0) * (0.15 + 0.85 * max(-dot(n, b.xyz), 0.0));
    }
    for (int i = 0; i < 2 * uOne; i++) {
      // Spill, below and around the lantern
      float dark = i == 0 ? uBeam[0].w : uBeam[3].w;
      if (dark <= 0.0) continue;
      vec3 v = p - uLamp[i].xyz;
      float d2 = dot(v, v);
      sum += LAMP * dark * 5.5e-5 / (d2 + 6e-5) * max(0.2 - 0.8 * dot(n, v) / sqrt(d2 + 1e-9), 0.0);
    }
    return sum;
  }

  // Drops of spray adrift in a beam close by: at is where we look, from the lamp
  float spray(vec3 at, vec3 rd, float t, float pixel) {
    float sum = 0.0;
    for (int k = 0; k < 4 * uOne; k++) {
      const float CELL = 0.00034;
      vec3 q = at + rd * (float(k) - 1.5) * 0.00042 - vec3(0.7, 0.12, 0.25) * 0.0011 * uTime;
      vec3 c = floor(q / CELL);
      float own = hash13(c + 0.5);
      if (own < 0.55) continue;
      vec3 v = (c + 0.5 + 0.7 * (vec3(hash13(c + 3.7), hash13(c + 11.3), hash13(c + 23.9)) - 0.5)) * CELL - q;
      v -= rd * dot(v, rd);
      float size = max(pixel * t * 0.75, 0.0000035);
      sum += exp(-dot(v, v) / (size * size)) * pow((own - 0.55) / 0.45, 5.0);
    }
    return sum;
  }

  // Light scattered towards us out of the beams, by damp sea air
  vec3 beamGlow(vec3 ro, vec3 rd, float tEnd, float pixel) {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 7 * uOne; i++) {
      vec4 b = uBeam[i];
      if (b.w <= 0.0) continue;
      vec3 o = ro - uLamp[i < 3 ? 0 : 1].xyz;
      float c = dot(rd, b.xyz), ob = dot(o, b.xyz);
      // The part of our view that lies ahead of the lamp
      vec2 span = vec2(0.0, tEnd);
      float edge = -ob / (abs(c) > 1e-4 ? c : c < 0.0 ? -1e-4 : 1e-4);
      if (c > 0.0) span.x = max(span.x, edge); else span.y = min(span.y, edge);
      if (span.y <= span.x) continue;
      // Where we look deepest into it. That's not where we pass closest: it widens like a
      // cone, and near its vanishing point goes on for ever. Across the beam we are at
      // side, and get along by over
      vec3 side = o - b.xyz * ob, over = rd - b.xyz * c;
      float sin2 = max(dot(over, over), 1e-12), sn = sqrt(sin2), near = dot(side, over);
      float w = ob * BEAM_WIDTH + LENS, dw = c * BEAM_WIDTH, down = sin2 * w - dw * near;
      float tc = down > 0.0 ? min((dw * dot(side, side) - near * w) / down, FAR) : FAR;
      float t = clamp(tc, span.x, span.y), s = ob + c * t;
      // From high up a beam is thinner than a pixel: spread it out
      float blur = mix(0.7, 1.7, smoothstep(2.0, 12.0, t)) * pixel;
      float r = length(vec2(s * BEAM_WIDTH + LENS, blur * t)), rc = length(vec2(max(ob + c * tc, 0.0) * BEAM_WIDTH + LENS, blur * tc));
      vec3 gap = side + over * tc;
      float q = dot(gap, gap) / (rc * rc);
      if (q > 9.0) continue;
      // How much of the beam's thickness is in front of whatever we see there
      vec2 cut = clamp((span - tc) * sn / r * 1.2, -8.0, 8.0);
      float part = 0.5 * (tanh(cut.y) - tanh(cut.x));
      vec3 at = o + rd * t;
      part *= lampSees(i < 3 ? 0 : 1, at, BEAM_WIDTH);
      if (part <= 0.0) continue;
      // The flatter we look into the beam the longer is our way through it, and
      // near its vanishing point we see only the average of the mist
      float spans = log2(max(r * 0.7 / max(sn, 1e-3) * 366.0, 1.0));
      float mist = 0.55 + 0.9 * mix(textureLod(uNoise, (at + vec3(uTime * 0.004, 0.0, 0.0)) / 0.35, spans).a, 0.5, smoothstep(0.5, 4.0, spans));
      float phase = 0.35 + 1.3 * pow(max(c * -1.0, 0.0), 6.0) + 0.4 * c * c;
      // Only the lowest air is misty. And the higher we are the larger than life:
      // a slow star, turning on the sea
      float murk = exp(-min(t, 7.0 / max(abs(rd.y), 0.04)) / 40.0) * (1.0 + 0.10 * t) * (1.0 + 7.0 * smoothstep(1.5, 24.0, t));
      // Right over our heads we see the shafts in it, the mist blowing through, and every drop.
      // It's cooler than the lamp there, for a dim warm light against the dark looks like dust
      float close = sin2 * sin2 * exp(-t * t / 0.00022), over_ = min(close * 1.6, 1.0);
      vec3 tint = mix(LAMP, vec3(0.62, 0.80, 1.0), 0.85 * max(over_, min(1.6 * sin2 * exp(-t * t / 0.0035), 1.0)));
      if (close > 0.01) {
        float shaft = textureLod(uNoise, (at - b.xyz * dot(at, b.xyz) * 0.94) / 0.0052, 0.0).a;
        float wisp = textureLod(uNoise, (at - vec3(0.7, 0.12, 0.25) * 0.0011 * uTime) / 0.0125, 0.0).r;
        mist *= mix(1.0, (0.45 + 0.9 * smoothstep(0.34, 0.70, shaft)) * (0.6 + 0.6 * smoothstep(0.18, 0.80, wisp)), over_);
        sum += tint * b.w * spray(at, rd, t, pixel) * exp(-q * 0.8) * part * close * 5200.0;
      }
      murk *= 1.0 + 1.6 * close;
      murk *= 1.0 - 0.62 * smoothstep(0.35, 0.80, -c) * smoothstep(0.0, 0.34, sin2);
      // Standing beside it we have all of it before us as far as the eye reaches, crowded into the last
      // few degrees. So it has to be gone sooner for us, or it ends like a tube of neon
      float reach = min(0.45 + 1.1 * length(side), 3.0) + 0.07 * t;
      sum += tint * b.w * phase * mist * exp(-q) * part / (r * sqrt(sin2 + 0.008)) * exp(-s / reach) * murk;
    }
    return sum * 0.00042;
  }

  // The lantern itself, blazing when a beam comes round. From afar it's a point with a glow
  float farLamp(float off, float size) { return exp(-off * off / (size * size)) + 0.12 * exp(-off / (size * 2.6)); }

  // How much of a lamp we see. The glow round it is in our eye, not out there: it lies over whatever is nearer
  // than the lamp as well, or the cliff below would be cut out of it, black. It only goes when the lamp is hidden
  float lampShows(vec3 v, float d) {
    vec3 c = v * uCamRot;
    if (c.z >= 0.0) return 0.0;
    vec2 at = (0.5 - 0.5 * c.xy / (c.z * uTan)) * uResolution;
    if (any(lessThan(at, vec2(2.0))) || any(greaterThan(at, uResolution - 3.0))) return 1.0;
    float world = firstHit(shell(v.y / d, uAlt, 0.0)), sum = 0.0;
    for (int k = 0; k < 5 * uOne; k++) {
      float t = texelFetch(uGDist, ivec2(at + (k == 4 ? vec2(0.0) : vec2(k & 1, k >> 1) * 3.0 - 1.5)), 0).r;
      sum += d > (t > 0.0 ? t : world) * 1.0005 + 0.004 ? 0.0 : 0.2;
    }
    return sum;
  }

  vec3 lampGlare(vec3 ro, vec3 rd, float tEnd, float pixel) {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 2 * uOne; i++) {
      if (uLamp[i].w <= 0.0) continue;
      vec3 v = uLamp[i].xyz - ro;
      float d = length(v);
      // The rays of a far one reach over ground that's a little nearer
      if (d > 400.0 && d > tEnd * 1.25) continue;
      float off = length(cross(rd, v / d)) + (dot(rd, v) < 0.0 ? 10.0 : 0.0);
      if (d > 400.0) {
        // A lone star on the far side of the world, larger than life. It never
        // quite goes out, and throws rays when a beam comes round.
        if (off > 0.3) continue;
        vec3 us = rd * uCamRot, it = v * uCamRot;
        vec2 o = us.xy / us.z - it.xy / it.z;
        vec2 ray = abs(mat2(0.966, 0.259, -0.259, 0.966) * o);
        float glint = uLampGlint[i], size = max(0.0014, pixel * 0.95), burst = min(glint, 1.5);
        float rays = exp(-ray.x / (size * 0.5) - ray.y / (size * (2.0 + 13.0 * burst))) + exp(-ray.y / (size * 0.5) - ray.x / (size * (2.0 + 13.0 * burst)));
        sum += LAMP * (farLamp(off, size) * (24.0 * glint + 5.0 * uLampStar[i])
          + glint * (6.0 * rays + 0.9 * exp(-off / (size * 3.0)) + 0.16 * exp(-off / (size * 16.0)))) * exp(-0.02 * min(tEnd, 60.0));
        continue;
      }
      if (off > 1.0) continue;
      float shows = lampShows(v, d);
      if (shows <= 0.0) continue;
      // Until we're beside it, it never quite goes out: the star we steer by
      float star = smoothstep(2.0, 14.0, d), glint = max(uLampGlint[i], 0.30 * smoothstep(0.3, 4.0, d));
      float away = smoothstep(0.4, 3.0, d), size = max(LENS * 0.8 / d, max(pixel * mix(0.8, 1.1, star), 0.0012 * away));
      float wide = 0.05 * exp(-off / 0.018) + 0.010 * exp(-off / 0.09);
      // Close by we see the lens itself, and what's in front of it
      float lens = mix(d > tEnd * 1.0005 + 0.004 ? 0.0 : 1.0, shows, away);
      sum += LAMP * exp(-0.02 * min(d, 60.0)) * glint * (lens * mix(90.0, 14.0, star) * exp(-off * off / (size * size)) + shows * (away * (1.7 * exp(-off / (size * 2.6)) + 0.5 * exp(-off / (size * 7.0)))
        + wide * 3.2 * max(1.0 / (1.0 + d * 0.6), 0.22 * star)));
    }
    return sum;
  }

  // ---- the sea ----

  struct Waves {
    vec2 slope;       // seen, in ground axes
    float rough;      // mean square slope too fine to see
    float foam;
  };

  Waves waves(vec2 g, vec2 dA, vec2 dB) {
    Waves w = Waves(vec2(0.0), 0.0, 0.0);
    for (int i = 0; i < 3 * uOne; i++) {
      float s = WAVE_SCALE[i];
      vec4 v = textureGrad(uWaveSlope, vec3(uWaveShift[i] + g * s, float(i)), dA * s, dB * s);
      w.slope += v.xy;
      w.rough += max(v.z - dot(v.xy, v.xy), 0.0);
      w.foam = 1.0 - (1.0 - w.foam) * (1.0 - v.w);
    }
    return w;
  }

  // Lace: what foam looks like once it has spread out. Thick in the middle, and
  // at its edges thin and full of holes
  float lace(vec2 g, float amount, float px) {
    // Three sizes of it, each turned against the last: one would show its repeats
    const mat2 TURN = mat2(0.788, 0.616, -0.616, 0.788);
    vec2 q = g * 1000.0;
    float m = px * 1000.0 * 128.0, now = uTime * 0.006;
    vec4 broad = textureLod(uNoise, vec3(q.x, now * 60.0, q.y) / 113.0, log2(max(m / 113.0, 1.0)));
    vec2 warp = broad.ra - 0.5;
    q = TURN * q + warp * 9.0;
    float a = textureLod(uNoise, vec3(q.x / 37.0, now, q.y / 37.0), log2(max(m / 37.0, 1.0))).g;
    q = TURN * q + warp * 3.0;
    float b = textureLod(uNoise, vec3(q.x / 13.7, now * 1.7, q.y / 13.7), log2(max(m / 13.7, 1.0))).g;
    q = TURN * q;
    float c = textureLod(uNoise, vec3(q.x / 4.9, now * 2.6, q.y / 4.9), log2(max(m / 4.9, 1.0))).b;
    q = TURN * q + (c - 0.5) * 1.2;
    float strings = 1.0 - abs(2.0 * textureLod(uNoise, vec3(q.x / 2.3, now * 4.0, q.y / 2.3), log2(max(m / 2.3, 1.0))).g - 1.0);
    float t = broad.g * 0.18 + a * 0.29 + b * 0.27 + c * 0.16 + strings * 0.10;
    float soft = 0.05 + 0.20 * smoothstep(0.1, 2.5, px * 1000.0), over = t - 0.98 + amount * 0.62;
    float thick = smoothstep(0.02, 0.26, over);
    return smoothstep(-soft, soft, over - 0.20 * (1.0 - strings) * (1.0 - thick)) * mix(0.34, 1.0, thick) * min(amount * 2.0, 1.0);
  }

  // Churned water behind ships: a white lane, and the two arms of the wake. And, long after
  // that, a lane where the waves lie down (y)
  vec2 wakes(vec2 at) {
    float foam = 0.0, slick = 0.0;
    for (int i = 0; i < 5 * uOne; i++) {
      vec2 d = at - (uGround.xy + uShip[i].xy);
      vec2 size = uShipSize[i];
      float back = -dot(d, uShip[i].zw), side = abs(d.x * uShip[i].w - d.y * uShip[i].z);
      float len = size.x, behind = back + len * 0.5;
      if (behind < 0.0 || behind > len * 26.0 || side > 0.4 * behind + len) continue;
      float breakup = textureLod(uNoise, vec3(at.x, uTime * 0.004, at.y) / 0.09, 0.0).g;
      float lane = len * 0.07 + behind * 0.018;
      float within = exp(-side * side / (lane * lane)) * smoothstep(0.5, 1.0, behind / len);
      foam += within * exp(-behind / (len * 8.0)) * (0.95 + 0.35 * breakup);
      slick += within * (1.0 - smoothstep(8.0, 26.0, behind / len)) * (0.6 + 0.6 * breakup);
      float arm = (side - 0.30 * behind - len * 0.02) / (len * 0.03 + behind * 0.035);
      foam += exp(-arm * arm) * exp(-behind / (len * 2.6)) * (0.25 + 0.9 * breakup) * 0.6;
    }
    return min(vec2(foam, slick), 1.0);
  }

  // What water or glass reflects: where a ray goes from there, what of the sky is in its colour, and what share
  // of all we see that is. What stands in front of that sky is looked for at the very end, for both in one
  // place: until then too much would have to be kept in mind, and that makes the whole shader slower
  struct Mirror { vec3 ray, sky; float much; };

  // What stands by the water shows in it, upside down: follow the reflected ray
  // through the picture until it passes behind something. xy: where, z: how surely
  vec3 reflection(vec3 p, vec3 r, float t) {
    vec3 ro = vec3(0.0, uAlt, 0.0);
    float s = max(t * 0.008, 0.003) * (0.6 + 0.8 * dither()), before = t;
    for (int i = 0; i < uMirror; i++) {
      vec3 q = p + r * s;
      vec3 c = (q - ro) * uCamRot;
      if (c.z > -1e-5) break;
      vec2 uv = 0.5 - 0.5 * c.xy / (c.z * uTan);
      // A ripple can send it past the sides of the picture, where it goes on much the same
      float beyond = max(-uv.x, uv.x - 1.0), rim = min(uv.y, 1.0 - uv.y);
      if (beyond > 0.12 || rim < 0.0) break;
      uv.x = 1.0 - abs(1.0 - abs(uv.x));
      ivec2 at = ivec2(uv * uResolution);
      float far = length(q - ro), d = texelFetch(uGDist, at, 0).r;
      if (d > 0.0 && d < far && d > before - s * 0.1) {
        float kind = texelFetch(uGNormal, at, 0).w;
        if (kind < 0.011 || kind > 1.5) return vec3(uv, smoothstep(0.0, 0.06, rim) * (1.0 - smoothstep(0.02, 0.12, beyond)));
      }
      before = far;
      s *= uMirror > 20 ? 1.38 : uMirror > 10 ? 1.72 : 2.3;
    }
    return vec3(0.0);
  }

  const vec3 OTWAY = vec3(-0.62606, -0.62738, -0.46307), ALBERNAZ = vec3(0.65958, 0.63635, 0.40002);
  // sun: its light, shade: how much of that gets here, lamps: the lighthouses' light. What this
  // does is in such an order that as little as possible has to be kept for later
  vec3 shadeSea(vec3 photo, float depth, vec2 drift, float height, vec3 sun, float shade, vec3 lamps, Place g, vec3 rd, float t, float pixel, inout Mirror mirror) {
    float mu = dot(g.dir, uSun);
    vec2 az = vec2(g.B.z, -g.B.x);
    // From below the camera, and on the map of the ground: what doesn't come along with us
    // goes by that
    vec2 off = toGround(az * g.a * R) - drift * 0.001, at = uGround.xy + off;
    // How much sea this pixel covers: long along the view, narrow across
    float graze = max(abs(dot(rd, g.up)), 0.004), px = t * pixel / sqrt(graze);
    // Rivers and lakes: no swell gets there, only ripples
    bool inland = depth < 0.0;
    if (inland) depth = 3.0;

    // The water itself. Where it washes over the shore it's dark on Flores, whose stones are black
    if (depth == 0.0) photo *= mix(0.36, 1.0, smoothstep(3.0, 9.0, distance(g.dir, ALBERNAZ) * R));
    // Foam and glare in the photograph aren't its colour
    // Coral seas are turquoise, and so is the water below both our lighthouses. Harbours
    // far from the equator aren't, whatever the haze in the photograph makes of them
    float warm = max(1.0 - smoothstep(0.50, 0.62, abs(g.dir.y)), 1.0 - smoothstep(30.0, 70.0, min(distance(g.dir, OTWAY), distance(g.dir, ALBERNAZ)) * R));
    float pale = min(photo.r, photo.b), bright = smoothstep(0.055, 0.20, pale);
    float lagoon = smoothstep(0.12, 0.40, (photo.g - photo.r) / (photo.g + photo.r + 0.01)) * warm;
    float offing = smoothstep(9.0, 17.5, depth);
    float churned = bright * (1.0 - lagoon) * (1.0 - offing);
    vec3 below = mix(vec3(0.014, 0.032, 0.034), vec3(0.010, 0.085, 0.095), warm);
    if (churned > 0.01 && !inland) {
      // Where waves have broken the water is full of bubbles: milky, in drifting clouds
      float m = log2(max(px, 1e-5) * 128.0);
      float milk = 0.45 * textureLod(uNoise, vec3(at.x, uTime * 0.0012, at.y) / 0.083, max(m + 3.59, 0.0)).g
                 + 0.35 * textureLod(uNoise, vec3(-at.y, uTime * 0.0007, at.x) / 0.019, max(m + 5.72, 0.0)).g
                 + 0.20 * textureLod(uNoise, vec3(at.x, uTime * 0.0004, -at.y) / 0.0047, max(m + 7.73, 0.0)).b;
      below = mix(below, mix(vec3(0.085, 0.125, 0.125), vec3(0.130, 0.310, 0.315), warm), 0.85 * smoothstep(0.24, 0.62, milk));
    }
    vec3 tint = mix(photo, below, churned);
    float most = max(tint.r, max(tint.g, tint.b)) / 0.045;
    tint *= mix(inversesqrt(1.0 + most * most), 1.0, warm);   // as a whole: colours that hit a limit one by one leave contour lines
    // Out at sea, trust the photograph only where it's plainly a lagoon
    vec3 deep = openSea(g.dir, px);
    tint = mix(tint, deep, offing * (1.0 - lagoon * smoothstep(0.045, 0.12, photo.g)));
    // Deeper water swallows red first, then green
    float deeper = smoothstep(1.0, 7.0, depth);
    tint.b = max(tint.b, tint.g * mix(0.72, 1.12, deeper));
    tint.r = min(tint.r, tint.g * mix(0.95, 0.35, deeper));
    // Every river and lake has a colour of its own, which the photograph knows: milky, brown or black.
    // Much of what's grey in it is the sky of that day, and we have our own
    if (inland) {
      tint = (photo - 0.6 * pale) / (1.0 + 0.8 * photo.g);
      tint.g = max(tint.g, 0.5 * (tint.r + tint.b) * (1.0 - smoothstep(0.04, 0.12, photo.r))); // black, not purple
      deep *= 0.2;
    }
    vec3 body = nightly(max(tint * 0.85, deep), mu, t);

    // Its surface: waves
    vec3 fwd = rd - g.up * dot(rd, g.up);
    vec2 along = az * dot(fwd, g.T) + g.B.xz * dot(fwd, g.B);
    along = length(along) > 1e-5 ? normalize(along) : vec2(1.0, 0.0);
    Waves w = waves(off, toGround(along) * t * pixel / graze, toGround(vec2(-along.y, along.x)) * t * pixel);   // adds where we are by itself
    // Cat's paws: wind is never even, and from high up that's all you see
    float gust = 0.5;
    for (int i = 0; i < 3 * uOne; i++) {
      float size = i == 0 ? 9.7 : i == 1 ? 83.0 : 1400.0;
      gust += (textureLod(uNoise, vec3(at.x, uTime * 0.02, at.y) / size, 0.0).a - 0.5) * 0.9 * (1.0 - smoothstep(0.02, 0.09, px / size));
    }
    gust = smoothstep(0.1, 0.9, gust);
    if (inland) { w.slope *= 0.16; w.rough = w.rough * 0.10 - 0.0055; w.foam = 0.0; }
    float calm = smoothstep(0.0, 2.5, depth);
    w.slope *= mix(0.35, 1.0, calm);
    w.rough = (w.rough + 0.0085) * mix(0.55, 1.45, gust);
    // Where a big city meets the sea there's a harbour, and still water
    float harbour = smoothstep(0.02, 0.25, pow(textureLod(uNightMap, equirectUv(g.dir), 2.0).r, 2.2)) * (1.0 - smoothstep(30.0, 90.0, t));
    w.slope *= mix(1.0, 0.42, harbour);
    w.rough *= mix(1.0, 0.24, harbour);
    w.foam *= 1.0 - harbour;
    vec2 wake = px < 0.02 ? wakes(at) * (1.0 - smoothstep(0.006, 0.02, px)) : vec2(0.0);
    w.slope *= 1.0 - 0.75 * wake.y;
    w.rough *= 1.0 - 0.6 * wake.y;

    // White water: crests that have broken, and surf wherever the photograph has it
    float reachIn = inland ? 0.0 : 1.0 - smoothstep(9.0, 16.0, depth);
    float surf = smoothstep(0.055, 0.42, pale) * reachIn;
    if (surf > 0.01 || (depth < 6.0 && !inland)) {
      float swellIn = depth * 0.62 + 2.0 * textureLod(uNoise, vec3(at.x / 0.23, uTime * 0.01, at.y / 0.23), 0.0).a * 3.0;
      float roller = pow(0.5 + 0.5 * sin(swellIn + uTime * 0.62), 3.0);
      float ragged = textureLod(uNoise, vec3(at.x, uTime * 0.0006, at.y) / 0.047, 0.0).g;
      surf = surf * (0.52 + 0.62 * roller) + (1.0 - smoothstep(0.0, 1.2 + 1.5 * roller, depth + ragged * 1.6 - 0.4)) * (0.30 + 0.35 * ragged)
        * (1.0 - smoothstep(0.015, 0.07, px));
    }
    if (inland) surf = smoothstep(0.20, 0.62, pale); // rapids
    float amount = clamp(w.foam * 1.1 * calm + surf + wake.x, 0.0, 1.0), cover = 0.0, fresh = 0.0;
    if (amount > 0.01) {
      float detail = 1.0 - smoothstep(0.0025, 0.012, px);
      // The powers make both cover the same share of the water
      cover = mix(0.70 * amount * amount * amount, detail > 0.0 ? lace(at, pow(amount, 0.65), px) : 0.0, detail);
      fresh = smoothstep(0.35, 0.95, cover * (0.55 + 0.9 * textureLod(uNoise, vec3(at.x, uTime * 0.0004, at.y) / 0.021, log2(max(px * 6100.0, 1.0))).g));
    }

    // Local axes: ground x, up, ground z
    vec3 L = toLocal(g, uSun);
    vec2 slope = fromGround(w.slope);
    vec3 ex = g.T * az.x - g.B * az.y, ez = g.T * az.y + g.B * az.x;
    vec3 n = normalize(g.up - ex * slope.x - ez * slope.y);
    float nv = -dot(n, rd);
    if (nv < 0.03) { n = normalize(n - rd * (0.03 - nv)); nv = 0.03; }
    float sigma = sqrt(w.rough);
    float fres = 0.02 + 0.98 * pow(max(1.0 - nv, 0.0), 5.0 * exp(-2.69 * sigma)) / (1.0 + 22.7 * pow(sigma, 1.5));

    // Glitter: how likely is a wave to be tilted just so
    vec3 h = normalize(L - rd);
    float hu = max(dot(h, g.up), 1e-3);
    vec2 need = -vec2(dot(h, ex), dot(h, ez)) / hu - slope;
    float s2 = w.rough * 0.5 + 0.00025;
    float chance = exp(-dot(need, need) / (2.0 * s2)) / (2.0 * PI * s2);
    float fh = 0.02 + 0.98 * pow(max(1.0 - max(dot(L, h), 0.0), 0.0), 5.0);
    float hide = 1.0 / ((1.0 + 0.6 * sigma / max(-dot(rd, g.up), 0.01)) * (1.0 + 0.9 * sigma / max(mu, 0.02)));
    // Across the world it would paint every cloudless coast in metal, above all overhead
    hide *= mix(1.0, mix(0.16, 0.03, clamp(uK * R, 0.0, 1.0)), smoothstep(700.0, 5000.0, t));
    float glitter = fh * min(chance * hide / (4.0 * max(nv, 0.06) * hu * hu * hu * hu), 60.0) * smoothstep(-0.02, 0.04, mu);
    // Sun through the crests
    float thin = max(height * 0.22 + 0.25, 0.0) * pow(max(dot(L, rd), 0.0), 3.0) * (1.0 - nv) + 0.10 * max(dot(w.slope, w.slope) * 8.0, 0.0);
    // Fresh foam is white; as it thins, the water shows through. All that isn't foam comes below
    float clear = 1.0 - cover;
    vec3 white = mix(vec3(0.30, 0.47, 0.47), vec3(0.74, 0.79, 0.80), fresh) * cover;
    vec3 color = white / PI * (sun * shade * max(dot(normalize(n + g.up), L), 0.0) + lamps)
      + clear * (sun * ((body / PI * mix(1.0, shade, 0.78) * max(mu, 0.0) + shade * thin * calm * vec3(0.004, 0.050, 0.042)) * (1.0 - fres) + glitter * shade) + lamps * (body + 0.06));

    // Reflection, softened by the waves too small to see
    vec3 r = reflect(rd, n);
    r += g.up * (sigma * 0.55 + max(0.02 - dot(r, g.up), 0.0));
    if (uMirror > 0 && t < 30.0 && fres > 0.03) {
      // Every ripple tilts the mirror another way: lights are drawn out towards us
      float a = 6.2832 * dither(), b = dither2();
      vec2 tilt = vec2(cos(a), sin(a)) * sigma * 0.7 * sqrt(-log(1.0 - 0.96 * b));
      vec3 m = reflect(rd, normalize(n + ex * tilt.x + ez * tilt.y));
      // Those that would look down meet another wave, and bounce up again
      m -= g.up * 2.0 * min(dot(m, g.up), 0.0);
      mirror.ray = m;
      mirror.much = fres * clear;
    }
    float near = 1.0 - smoothstep(60.0, 260.0, t);
    color += (body * (1.0 - fres) * clear + white) * skyLight(g, g.up, 5.0, near);
    // Tilting a mirror turns what it shows by twice as much; the map of the sky
    // has 0.7 degrees to a texel
    mirror.sky = skyLight(g, normalize(r), clamp(log2(sigma * 164.0), 0.5, 5.5), near);
    return color + mirror.sky * fres * clear;
  }

  // ---- ground ----

  // street: what the ground knows about its street lights, as the terrain shader
  // packed it; less than 0 for none at all
  vec3 cityLights(Place g, vec3 albedo, float px, float street) {
    float lod = log2(max(px / 4.9, 0.001));
    float l = pow(textureLod(uNightMap, equirectUv(g.dir), lod).r, 2.2);
    vec3 q = g.dir * R;
    vec3 real = vec3(0.0);
    float known = 0.0;
    if (street != 0.0) known = 1.0 - smoothstep(0.22, 0.9, px);
    if (street > 0.0 && known > 0.0) {
      float code = floor(street * 255.0 + 0.5);
      bool pale = code > 127.5;
      float light = (code - (pale ? 128.0 : 1.0)) / 126.0;
      // No two lamps alike, and lonely roads are hardly lit
      light *= light * (0.25 + 1.6 * textureLod(uNoise, q / 5.9, log2(max(px * 22.0, 1.0))).b);
      // What a lamp throws on the ground is lit ground; the lamp is itself
      vec3 lamps = min(light, 0.10) * mix(albedo * 5.0 + 0.10, vec3(1.0), smoothstep(0.004, 0.02, px)) + max(light - 0.10, 0.0);
      real = (pale ? vec3(1.0, 0.74, 0.43) : vec3(1.0, 0.45, 0.12)) * lamps * 6.0;
      // Villages don't get to outshine lighthouses, and from high up country roads are dark
      real *= mix(1.0, mix(0.20, 0.05, smoothstep(0.035, 0.070, px)), (1.0 - smoothstep(0.0, 0.12, l)) * smoothstep(0.0012, 0.005, px));
    }
    if (l < 0.006) return real * known;
    vec3 lamp = mix(vec3(1.0, 0.50, 0.16), vec3(1.0, 0.82, 0.55), smoothstep(0.1, 0.8, l));
    // Towns are drawn brighter than life from space, to be seen at all
    float space = smoothstep(0.0, 1.0, log2(max(px, 0.01)) / 3.0);
    float glow = max(l - 0.006, 0.0) * 0.8 * pow(11.0, space);
    // The map is a blur up close: gather its light into towns and districts
    if (px < 6.0) {
      float n = 0.0, size = 170.0;
      for (int i = 0; i < 4 * uOne; i++) {
        n += (textureLod(uNoise, q / size, log2(max(px * 128.0 / size, 1.0))).g - 0.45) * (1.0 - smoothstep(0.02, 0.12, px / size * 2.0));
        size *= 0.31;
      }
      glow *= mix(clamp(0.9 + 3.4 * n, 0.06, 4.0), 1.0, smoothstep(0.25, 0.9, l) * 0.55);
      // The middle outshines the suburbs, and main roads join them up
      vec2 road = 1.0 - abs(2.0 * vec2(textureLod(uNoise, q / 43.0, log2(max(px * 2.0, 1.0))).a, textureLod(uNoise, q.zxy / 31.0, log2(max(px * 2.7, 1.0))).a) - 1.0);
      road = smoothstep(0.84, 1.0, road);
      glow *= mix(1.0, 0.24 + 0.36 * l * l + 0.62 * (road.x + road.y), 1.0 - smoothstep(1.5, 6.0, px));
    }
    // Until we know the streets, scatter lamps by brightness, in villages where
    // there are few of them
    float close = 1.0 - smoothstep(0.25, 1.2, px);
    if (close * (1.0 - known) > 0.0) {
      float village = smoothstep(0.40, 0.66, noise3(q / 2.1) * 0.65 + noise3(q / 0.8) * 0.35) * 1.9;
      float many = clamp(l * 3.0 + 0.12 * smoothstep(0.006, 0.05, l), 0.0, 0.85) * mix(village, 1.0, smoothstep(0.12, 0.6, l));
      float pts = 0.0, size = 0.5;
      for (int i = 0; i < 3 * uOne; i++) {
        vec3 c = floor(q / size), f = fract(q / size) - 0.5;
        float r = hash13(c + float(i) * 19.0);
        vec3 o = (vec3(hash13(c + 7.0), hash13(c + 13.0), hash13(c + 29.0)) - 0.5) * 0.6;
        float w = max(0.10, px / size * 0.8);
        float lit = step(1.0 - many, r);
        pts += lit * exp(-dot(f - o, f - o) / (w * w)) * min(1.0, 0.02 / (w * w * w) * 0.12 + 0.35);
        size *= 0.46;
      }
      close *= 1.0 - smoothstep(0.06, 0.45, px); // too small to tell apart
      glow = mix(glow, glow * 0.4 + pts * (2.0 + 4.0 * l), close);
    }
    // Up close the streets are bright, not the whole town
    vec3 town = mix(albedo * 0.09, vec3(0.02), smoothstep(0.004, 0.05, px)) * min(glow, 1.0);
    // From higher up the map only has the main roads, and between them is the glitter of all the others. Where
    // that is, the photograph knows: towns are grey in it, warehouses white, and parks and creeks neither
    float homes = smoothstep(0.012, 0.06, px) * known;
    if (homes > 0.0) {
      float most = max(albedo.r, max(albedo.g, albedo.b)), least = min(albedo.r, min(albedo.g, albedo.b));
      float tint = (most - least) / max(most, 0.001), built = 0.12 + 0.88 * smoothstep(0.80, 0.50, tint), roofs = smoothstep(0.60, 0.36, tint);
      vec4 fine = textureLod(uNoise, q.zxy / 0.71, log2(max(px * 180.0, 1.0)));
      float points = mix(smoothstep(0.38, 0.95, fine.b) * (0.5 + fine.r), 0.25, smoothstep(0.05, 0.13, px));
      town = mix(town, (vec3(1.0, 0.76, 0.50) * built * smoothstep(0.04, 0.17, most) * (0.36 * points + 0.40 * most) + vec3(1.0, 0.90, 0.76) * roofs * 0.45 * most) * min(l * 1.3, 1.0), homes);
      real *= mix(1.0, 0.42 + 0.75 * smoothstep(0.15, 0.95, l), homes);
    }
    return mix(lamp * glow * mix(0.10, 1.0, smoothstep(0.2, 2.0, px)), real + lamp * town, known);
  }

  // How much of the sky is left open by what stands around, as far as the picture shows it, and
  // stands out from the slope by more than some amount
  float openness(vec3 p, vec3 n, float t, float pixel, float least) {
    float wide = clamp(t * 0.07, 0.0010, 0.036), reach = min(wide / (t * pixel), uResolution.y * 0.12);
    if (uAround < 1 || reach < 2.0) return 1.0;
    vec3 ro = vec3(0.0, uAlt, 0.0);
    float j = dither(), a = 6.2832 * fract(j * 7.13), hidden = 0.0;
    for (int i = 0; i < uAround; i++) {
      a += 2.39996;
      ivec2 at = ivec2(gl_FragCoord.xy + vec2(cos(a), sin(a)) * reach * (float(i) + j) / float(uAround));
      if (any(lessThan(at, ivec2(0))) || any(greaterThanEqual(at, ivec2(uResolution)))) continue;
      float d = texelFetch(uGDist, at, 0).r;
      if (d <= 0.0) continue;
      vec3 v = ro + viewRay((vec2(at) + 0.5) / uResolution) * d - p;
      float l = length(v);
      // A look at ourselves finds nothing but rounding errors. They have a direction too, and draw stripes
      hidden += max(dot(v, n) / max(l, t * pixel) - least, 0.0) * max(1.0 - l / wide, 0.0);
    }
    return clamp(1.0 - 3.2 * hidden / float(uAround), 0.12, 1.0);
  }

  // lamp: its own light if it's something built, and else what we know of the street lights there. seen: how much of
  // the sky it sees
  vec3 shadeGround(vec3 albedo, vec4 surface, float lamp, float seen, vec3 direct, vec3 lamps, Place g, vec3 rd, float t, float px, inout Mirror mirror) {
    vec3 n = normalize(surface.xyz);
    // How it faces the sun and the sky, and how the sun stands to the way we look
    float mu = dot(g.dir, uSun), facing = dot(n, uSun), open = 0.5 + 0.5 * dot(n, g.dir), across = dot(rd, toLocal(g, uSun));
    n = toLocal(g, n);
    albedo = nightly(albedo, mu, t);
    float birds = step(4.5, surface.w), glass = step(3.5, surface.w) - birds, leaves = step(2.5, surface.w) - glass - birds;
    float near = 1.0 - smoothstep(60.0, 260.0, t);
    vec3 color = vec3(0.0);
    if (glass > 0.5) {
      // A lantern's panes are clear, those of towers are coated
      float coated = step(surface.w, 3.85);
      float f = mix(0.05, 0.26, coated) + mix(0.95, 0.74, coated) * pow(max(1.0 - max(dot(n, -rd), 0.0), 0.0), 5.0);
      vec3 r = reflect(rd, n), mirrored = skyLight(g, r, 1.0, near);
      if (coated > 0.5) {
        // Low down they see each other, and what of that is in the picture we know
        vec3 town = 0.17 * (direct * max(mu, 0.0) / PI * 0.7 + skyLight(g, g.up, 5.0, near));
        mirrored = mix(town, mirrored, smoothstep(-0.05, 0.40, dot(r, g.up)));
        if (uMirror > 0 && t < 5.0) mirror = Mirror(r, mirrored, f);
      }
      color = mirrored * f + direct * f * 30.0 * pow(clamp((facing - dot(n, rd)) * inversesqrt(max(2.0 - 2.0 * across, 1e-5)), 0.0, 1.0), 700.0);
    }
    vec3 sky = skyLight(g, normalize(n + g.up * 0.6), 5.0, near) * open;
    // With the sun high up shade gets a fifth as much light as what's in the sun
    sky *= 1.0 + 0.9 * near * smoothstep(0.17, 0.50, mu);
    // Not all of it comes straight from the blue: things around throw some back
    sky = mix(sky, dot(sky, vec3(0.25, 0.60, 0.15)) * vec3(1.06, 1.0, 0.92), 0.35);
    sky = seen * (sky * (1.0 + 0.45 * leaves) + (direct * max(mu, 0.0) / PI + skyLight(g, g.up, 5.0, near)) * 0.11 * (1.0 - open));
    vec3 lit = vec3(max(facing, 0.0));
    // Leaves let some light through, which turns it yellow-green
    if (leaves > 0.5) lit = lit * 0.75 + vec3(0.72, 1.30, 0.40) * (0.17 * max(0.35 + facing, 0.0) + 0.70 * pow(max(across, 0.0), 3.0));
    if (birds > 0.5) lit = lit * 0.75 + 0.25 * max(0.35 + facing, 0.0) + 0.35 * pow(max(across, 0.0), 4.0);
    color += albedo * (sky + direct * lit / PI) * (1.0 - 0.5 * glass);
    color += albedo * (surface.w > 1.5 ? lamp * 24.0 : 0.0) + albedo / PI * lamps;
    color += cityLights(g, albedo, px, surface.w < 0.011 ? lamp : -1.0) * (1.0 - smoothstep(-0.06, 0.10, mu)) * step(surface.w, 1.5);
    return color;
  }

  // What's at some point of the picture, roughly lit: for reflections
  vec3 glimpse(vec2 uv, float pixel) {
    ivec2 at = ivec2(uv * uResolution);
    float d = texelFetch(uGDist, at, 0).r;
    vec4 surface = texelFetch(uGNormal, at, 0), a = texelFetch(uGAlbedo, at, 0);
    vec3 albedo = a.rgb * a.rgb;
    Place g = locate(vec3(0.0, uAlt, 0.0) + viewRay(uv) * d);
    float mu = dot(g.dir, uSun);
    vec3 color = albedo * (SUN * sunTransmittance(mu, g.h) * max(dot(surface.xyz, uSun), 0.0) / PI * 0.8 + skyLight(g, g.up, 5.0, 1.0) * 0.7);
    if (surface.w > 1.5) color += albedo * a.a * 24.0;
    else if (mu < 0.10) color += cityLights(g, albedo, max(d * pixel * 2.0, 0.002), a.a) * (1.0 - smoothstep(-0.06, 0.10, mu));
    return min(color, 12.0);
  }
#endif

  // ---- above ----

  vec3 aurora(vec3 rd, float tEnd) {
    const vec3 POLE = vec3(0.0531, 0.9863, 0.1562);   // geomagnetic north
    vec3 sum = vec3(0.0);
    float j = dither();
    for (int i = 0; i < 6 * uOne; i++) {
      float f = (float(i) + j) / 6.0;
      float h = 95.0 + 190.0 * f * f;
      vec2 r = shell(rd.y, uAlt, h);
      for (int s = 0; s < 2 * uOne; s++) {
        float t = s == 0 ? r.x : r.y;
        if (t <= 0.0 || t > tEnd) continue;
        Place g = locate(vec3(0.0, uAlt, 0.0) + rd * t);
        if (g.a > PI) continue;
        float m = clamp(dot(g.dir, POLE), -1.0, 1.0);
        if (abs(m) < 0.82) continue;
        float night = 1.0 - smoothstep(-0.22, 0.02, dot(g.dir, uSun));
        if (night <= 0.0) continue;
        vec3 q = g.dir * R;
        float lat = asin(abs(m)) * 57.2958;
        // An oval of faint light, meandering slowly...
        float middle = 67.6 + 5.0 * (noise3(q / 1500.0 + uTime * 0.004) - 0.5);
        float veil = (lat - middle) / 2.4;
        veil = exp(-veil * veil);
        if (veil < 0.01) continue;
        // ...and in it thin curtains, folded, here bright and there gone
        float fold = 4.4 * (noise3(q / 520.0 + uTime * 0.012) - 0.5) + 1.7 * (noise3(q / 130.0 - uTime * 0.03) - 0.5);
        float thin = 0.16 + t * 4.0e-5;
        float c1 = (lat - middle - 0.7 + fold) / thin, c2 = (lat - middle + 1.5 + fold * 0.7) / (thin * 1.5);
        float c = (exp(-c1 * c1) + 0.55 * exp(-c2 * c2)) * 0.30 / thin;
        c *= 0.10 + 1.5 * smoothstep(0.42, 0.72, noise3(q / 760.0 - uTime * 0.01));
        float rays = 0.25 + 1.5 * pow(noise3(q / 24.0 + vec3(uTime * 0.15, 0.0, 0.0)), 2.0)
                   * (0.4 + 1.2 * noise3(q / 7.0 - uTime * 0.2));
        rays = mix(rays, 0.62, smoothstep(1500.0, 6000.0, t));
        vec3 tint = mix(vec3(0.10, 1.0, 0.42), vec3(0.62, 0.12, 0.75), smoothstep(0.15, 0.95, f));
        sum += tint * veil * (0.10 + c * rays) * night * exp(-2.2 * f) / max(abs(dot(rd, g.up)), 0.18);
      }
    }
    return sum * 0.15;
  }

  vec3 stars(vec3 rdE) {
    vec3 col = vec3(0.0);
    for (int i = 0; i < 2 * uOne; i++) {
      float k = i == 0 ? 130.0 : 260.0;
      vec3 q = rdE * k, c = floor(q);
      float r = hash13(c + 3.0);
      if (r > 0.982) {
        vec3 o = c + 0.3 + 0.4 * vec3(hash13(c + 1.0), hash13(c + 2.0), hash13(c + 5.0));
        float d = length(cross(normalize(o), rdE)) * k;
        float b = pow((r - 0.982) / 0.018, 8.0) * 2.2 + 0.10;
        col += mix(vec3(1.0, 0.75, 0.55), vec3(0.65, 0.8, 1.0), hash13(c + 9.0)) * b * exp(-d * d * 110.0);
      }
    }
    float off = dot(rdE, normalize(vec3(0.4, 0.48, -0.78))) * 3.6;
    float band = exp(-off * off);
    float dust = noise3(rdE * 5.0) * 0.6 + noise3(rdE * 13.0) * 0.4;
    return (col + vec3(0.010, 0.011, 0.015) * band * dust * dust * 2.0) * uStars;
  }

#ifndef PANORAMA
  // Vapour trails, spreading and fading with age
  vec4 trails(vec3 rd, float tEnd, float pixel) {
    vec2 r = shell(rd.y, uAlt, 10.6);
    float t = r.x > 0.0 ? r.x : r.y;
    if (t <= 0.0 || t > min(tEnd, 420.0)) return vec4(0.0);
    Place g = locate(vec3(0.0, uAlt, 0.0) + rd * t);
    float a = 0.0;
    for (int i = 0; i < 3 * uOne; i++) {
      float off = asin(clamp(dot(g.dir, uTrail[i].xyz), -1.0, 1.0)) * R;
      if (abs(off) > 4.0) continue;
      vec3 from = uTrailFrom[i].xyz;
      float along = atan(dot(g.dir, cross(uTrail[i].xyz, from)), dot(g.dir, from)) * R;
      float behind = uTrail[i].w - along;
      if (behind < 0.03) continue;
      float age = behind / 0.24;
      vec4 n = textureLod(uNoise, vec3(along / 7.0, float(i) * 0.37, uTime * 0.0004), 0.0);
      float wander = (n.a - 0.5) * 0.9 * smoothstep(20.0, 500.0, age);
      float wide = 0.016 + 0.36 * (1.0 - exp(-age / 420.0)) * (0.5 + 1.1 * n.g);
      float px = t * pixel / max(abs(dot(rd, g.up)), 0.1);
      float blur = sqrt(wide * wide + px * px);
      float q = (off + wander) / blur;
      a += uTrailFrom[i].w * exp(-q * q) * (wide / blur) * exp(-age / 700.0) * smoothstep(0.03, 0.30, behind) * smoothstep(0.0, 12.0, along)
         * mix(1.0, smoothstep(0.30, 0.62, n.r + 0.12), smoothstep(100.0, 700.0, age));
    }
    if (a < 0.002) return vec4(0.0);
    float mu = dot(g.dir, uSun);
    return vec4(SUN / PI * 0.62 * (sunTransmittance(mu, 10.6) + vec3(0.05, 0.075, 0.11) * dayAmount(mu)), min(a * 0.85, 0.85));
  }
#endif

  vec3 sunDisc(vec3 rd) {
    float c = dot(uFrame * rd, uSun);
    float d = acos(clamp(c, -1.0, 1.0));
    float disc = 1.0 - smoothstep(0.0070, 0.0085, d);
    return vec3(1.0, 0.93, 0.82) * (disc * 1600.0 + 5.0 * exp(-d * 60.0) + 0.5 * exp(-d * 11.0));
  }

  // Air over [t0, t1]. mark is the distance of the volumetric cloud: its light goes
  // in between, and what's behind it only gets through as far as it lets it
  void march(vec3 rd, float t0, float t1, float warp, bool shafts,
             float mark, vec4 cloud, inout vec3 color) {
    float len = t1 - t0;
    vec3 light = vec3(0.0), trans = vec3(1.0);
    bool marked = mark <= t0;
    if (marked) { light = cloud.rgb; trans *= cloud.a; }
    if (len > 0.0) {
      vec3 ro = vec3(0.0, uAlt, 0.0);
      float j = 0.25 + 0.5 * dither();
      Place g0 = locate(ro + rd * (warp < 0.0 ? t1 : t0));
      float c = dot(rd, toLocal(g0, uSun));
      float phaseR = 0.0596831 * (1.0 + c * c);
      float gm = 0.76;
      float phaseM = 0.1193662 * (1.0 - gm * gm) * (1.0 + c * c)
                   / ((2.0 + gm * gm) * pow(1.0 + gm * gm - 2.0 * gm * c, 1.5));
      float prev = 0.0;
      float density = uAirDensity * mix(1.0, uAirAbove, smoothstep(0.04, 0.6, rd.y));
      for (int i = 1; i <= uAirSteps; i++) {
        float u = float(i) / float(uAirSteps);
        float w = warp > 0.0 ? u * u : (warp < 0.0 ? 1.0 - (1.0 - u) * (1.0 - u) : u);
        float ds = (w - prev) * len;
        float t = t0 + mix(prev, w, j) * len;
        prev = w;
        if (!marked && t > mark) { light += trans * cloud.rgb; trans *= cloud.a; marked = true; }
        Place g = locate(ro + rd * t);
        if (g.a > PI) continue;
        float h = max(g.h, 0.0);
        float thick = density * mix(1.0, uAirFar, smoothstep(20.0, 250.0, t));
        vec3 sR = thick * BETA_R * exp(-h / H_R);
        float sM = thick * BETA_M * exp(-h / H_M);
        vec3 ext = sR + sM * 1.1;
        float mu = dot(g.dir, uSun);
        vec3 sun = sunTransmittance(mu, h);
        float sh = shafts && t < 260.0 && h < CLOUD_LO + 1.0 && sun.r > 1e-4 ? cloudShadow(g, 0.5, STILL) : 1.0;
        vec3 source = SUN * (sun * sh * (sR * phaseR + sM * phaseM)
          + (sR + sM) * (0.035 * mix(sun, vec3(dayAmount(mu)), 0.4) * (0.5 + 0.5 * sh)
                         + vec3(0.0035, 0.0050, 0.0080)));
        vec3 a = exp(-ext * ds);
        light += trans * source * (1.0 - a) / ext;
        trans *= a;
      }
    }
    if (!marked && mark < FAR) { light += trans * cloud.rgb; trans *= cloud.a; }
    color = light + trans * color;
  }

  void main() {
#ifdef PANORAMA
    vec3 rd = skyRay(vUv);
    float pixel = 0.02;
    float tEnd = 0.0;
#else
    vec3 rd = viewRay(vUv);
    ivec2 ip = ivec2(gl_FragCoord.xy);
    float pixel = 2.0 * uTan.y / uResolution.y;
    float tEnd = texelFetch(uGDist, ip, 0).r;
#endif
    vec3 ro = vec3(0.0, uAlt, 0.0);
    vec3 color = vec3(0.0);

    // First how far away whatever is here is, then the clouds, and only then what it is: a shader is as slow as
    // it has things to keep in mind at any one moment
    bool ground = false, afloat = false, hit = false;
#ifndef PANORAMA
    // Our map of the ground stops short of the poles. From outside we'd look in through the
    // hole and see the far side of the world from within
    ground = tEnd > 0.0 && (uK > 0.0 || tEnd < firstHit(shell(rd.y, uAlt, -3.0)));
    // Is there sea in front of whatever solid thing is there?
    float tLand = tEnd;
    float tSea = uSeaOn > 0.5 ? texelFetch(uSea, ip, 0).w : 0.0;
    afloat = tSea > 0.0 && (!ground || tSea < tEnd);
    if (afloat) tEnd = tSea;
    hit = ground || afloat;
#endif
    if (!hit) {
      // No terrain out there: the whole ball
      tEnd = firstHit(shell(rd.y, uAlt, 0.0));
      hit = tEnd < FAR && locate(ro + rd * tEnd).a <= PI * 1.00001;
      if (!hit) tEnd = FAR;
#ifdef PANORAMA
      else {
        vec3 d = locate(ro + rd * tEnd).dir;
        float mu = dot(d, uSun);
        color = textureLod(uMarble, equirectUv(d), 3.0).rgb * (SUN / PI * sunTransmittance(mu, 0.0) * max(mu, 0.0) + farSky(mu));
      }
#endif
    }

    // The flat clouds beyond the void, those near us, and what they keep from the ground: all in one
    // loop, and before anything is drawn, so that weather() is written out only once
    vec2 deck = shell(rd.y, uAlt, CLOUD_MID);
    float shade = 1.0;
    uvec2 layer[2] = uvec2[2](uvec2(0u), uvec2(0u));   // two by two as half floats: they wait until all else is drawn
#ifdef PANORAMA
    const int LAYERS = 2;
#else
    const int LAYERS = 3;
    float outside = smoothstep(0.0, 2.0, max(uAlt - CLOUD_HI, CLOUD_LO - uAlt));
#endif
    for (int i = 0; i < LAYERS * uOne; i++) {
      float t = i == 0 ? deck.y : i == 1 ? deck.x : hit ? tEnd : 0.0, far = 1.0;
      if (t <= 0.0 || (i < 2 && t >= tEnd)) continue;
#ifdef PANORAMA
      // Just under the deck a single cloud would fill the sky, and every reflection
      far = t > 2000.0 ? 1.0 : smoothstep(0.2, 4.0, CLOUD_MID - uAlt);
#else
      if (i < 2) far = smoothstep(200.0, 320.0, t);
#endif
      if (far <= 0.0) continue;
      Place g = locate(ro + rd * t);
      if (g.a > PI) continue;
      float px = t * pixel / sqrt(max(abs(dot(rd, g.up)), 0.04));
      vec3 d = g.dir;
#ifndef PANORAMA
      if (i == 2) {
        // cloudShadow() looks above the tops of small clouds. Seen from high up their shadows lie beside them
        far = smoothstep(0.05, 0.14, px) * (1.0 - smoothstep(1.5, 3.0, px)) * step(CLOUD_HI, uAlt);
        if (far <= 0.0 || g.h > CLOUD_LO || dot(d, uSun) < -0.15) continue;
        d = normalize(d * R + uSun * ((4.5 - g.h) / max(dot(d, uSun), 0.12)));
      } else if (t < 900.0 && outside > 0.0) {
        // Small ones float lower than great ones. Seen from the side they'd be a little way off from where
        // they were when we flew among them, and as one kind gives way to the other they'd be there twice
        float c = smoothstep(0.05, 0.85, cloudMap(cloudUv(d), max(log2(px / cloudMapPixel()), 0.0), STILL));
        vec2 own = shell(rd.y, uAlt, mix(mix(CLOUD_LO, CLOUD_HI, mix(0.17, 0.45, c)), CLOUD_MID, max(smoothstep(500.0, 900.0, t), 1.0 - outside)));
        t = i == 0 ? own.y : own.x;
        if (t <= 0.0 || t >= tEnd) continue;
        d = locate(ro + rd * t).dir;
      }
#endif
      vec4 cloud = flatClouds(d, px, far, i == 2);
      if (i == 2) shade = 1.0 - 0.78 * far * (1.0 - exp(-12.0 * pow(cloud.x, 3.0)));
      else layer[i] = uvec2(packHalf2x16(cloud.rg), packHalf2x16(cloud.ba));
    }

#ifndef PANORAMA
    float mark = 0.0;   // for the temporal filter: 1 where water mirrors something, -1 for birds
    if (hit) {
      vec3 p = ro + rd * tEnd;
      Place g = locate(p);
      float mu = dot(g.dir, uSun), px = tEnd * pixel / sqrt(max(abs(dot(rd, g.up)), 0.03));

      // What's here: land, water, or both. Only then draw it, each in one place for all cases, or it
      // takes much longer to compile
      vec4 a = texelFetch(uGAlbedo, ip, 0), surface = texelFetch(uGNormal, ip, 0);
      vec3 albedo = a.rgb * a.rgb;
      float water = surface.w, depth = a.a * 18.0, lamp = 0.0;
      bool wet = surface.w <= 1.0 && surface.w > 0.01, wading = afloat && ground && !wet, icy = false;
      if (wading) {
        // The shore shows through the first metre or so
        depth = 0.0;
        water = 1.0 - exp(-(tLand - tEnd) * 1000.0 * 0.9 - 0.12);
      } else if (afloat) {
        water = 1.0;
        if (!ground) { albedo = vec3(0.0); depth = 18.0; }
      } else if (ground) {
        if (abs(a.a * 255.0 - 254.0) < 0.5) depth = -1.0;
        if (surface.w > 1.5) water = 0.0;
        lamp = a.a;
        icy = surface.w < 1.5;
        // Ease into the globe's imagery so the edge of the terrain doesn't show
        float edge = smoothstep(1300.0, 2200.0, tEnd);
        if (edge > 0.0) {
          float lod = log2(max(px / 9.8, 1.0));
          vec2 uv = equirectUv(g.dir);
          vec3 far = uHasMercator > 0.5 && abs(g.dir.y) < 0.99
            ? calm(textureLod(uMercator, vec2(uv.x, mercY(g.dir.y)), lod).rgb) : textureLod(uMarble, uv, lod).rgb;
          albedo = mix(albedo, far, edge);
          water = mix(water, seaMask(far), edge);
          depth = mix(depth, 18.0, edge);
        }
      } else {
        vec3 rx = viewRay(vUv + vec2(1.0 / uResolution.x, 0.0));
        vec3 ry = viewRay(vUv + vec2(0.0, 1.0 / uResolution.y));
        float tx = firstHit(shell(rx.y, uAlt, 0.0)), ty = firstHit(shell(ry.y, uAlt, 0.0));
        albedo = globeAlbedo(g.dir, tx < FAR ? locate(ro + rx * tx).dir : g.dir, ty < FAR ? locate(ro + ry * ty).dir : g.dir);
        water = seaMask(albedo);
        depth = 18.0;
        surface = vec4(g.dir, 0.0);
        icy = true;
      }
      if (icy) albedo = polar(albedo, water, g.dir, px);

      if (ground && !afloat && surface.w > 4.5) mark = -1.0;

      // How much of the sky it sees. Far off the facets of the mesh are as large as what we look for. On a
      // mountain they'd be all we find
      bool level = wading || water > 0.5;
      float seen = 1.0;
      if (tLand < 20.0 && ground && (wading || !level)) {
        float facets = step(surface.w, 0.005) * smoothstep(0.97, 0.80, dot(normalize(surface.xyz), g.dir)) * smoothstep(1.0, 4.0, tLand);
        seen = openness(ro + rd * tLand, toLocal(g, normalize(surface.xyz)), tLand, pixel, 0.08 + 0.5 * facets);
      }

      // The light that falls on it
      vec3 sun = SUN * sunTransmittance(mu, g.h);
      bool sunny = sun.r > 1e-4;
      if (sunny) {
        Wind w = windAt(g.dir);
        sun *= mix(1.0, min(cloudShadow(g, px, w), shade), smoothstep(0.0, 0.05, dayAmount(mu)));
      }
      vec3 up = level ? g.up : toLocal(g, normalize(surface.xyz));
      float sunlit = 1.0;
      if (sunny && tEnd < 400.0) {
        // On a mountainside the facets of the mesh would cast shadows on each other. At the capes
        // it's fine enough
        float rough = surface.w == 0.0 ? smoothstep(0.10, 0.45, 1.0 - dot(up, g.up)) * smoothstep(1.6, 4.0, min(distance(p, uLamp[0].xyz), distance(p, uLamp[1].xyz))) : 0.0;
        // Water passes light on sideways: a shadow on it is soft
        sunlit = castShadow(p + (level ? g.up * 0.0004 : up * rough * clamp(tEnd * 0.007, 0.002, 0.030)), up, level ? 0.022 * smoothstep(0.2, 2.5, tEnd) : 0.0);
      }
      vec3 lamps = lampLight(p, up);
      Mirror mirror = Mirror(vec3(0.0), vec3(0.0), 0.0);
      if (water > 0.01) {
        vec4 swell = afloat ? texelFetch(uSea, ivec2(gl_FragCoord.xy), 0) : vec4(0.0);
        color = shadeSea(wading ? vec3(0.02, 0.10, 0.10) : albedo, depth, swell.xy, swell.z, sun, sunlit, lamps, g, rd, tEnd, pixel, mirror);
        mirror.much *= water;
      }
      if (water < 0.99) {
        if (wading) albedo *= 0.5;
        else tLand = tEnd;
        // Where that is we know already, if we aren't wading, and which way it faces. But having it in mind while
        // the sea is drawn costs more than finding out again
        g = locate(ro + rd * tLand);
        surface = ground ? texelFetch(uGNormal, ivec2(gl_FragCoord.xy), 0) : vec4(g.dir, 0.0);
        float share = water > 0.01 ? water : 0.0;
        color = mix(shadeGround(albedo, surface, lamp, seen, sun * sunlit, lamps, g, rd, tLand, px, mirror), color, share);
      }
      if (mirror.much > 0.0) {
        // A wall begins a little out from itself, or it would find nothing else. Half way between the two rays is its normal
        vec3 there = reflection(ro + rd * tEnd + normalize(mirror.ray - rd) * (water > 0.01 ? 0.0 : 0.0004), mirror.ray, tEnd);
        there.z *= 1.0 - smoothstep(18.0, 30.0, tEnd);
        if (there.z > 0.0) {
          color += (glimpse(there.xy, pixel) - mirror.sky) * there.z * mirror.much;
          if (water > 0.01) mark = 1.0;
        }
      }
    } else color = stars(uFrame * rd) + sunDisc(rd);
#endif

    // Where the ray is in air: k > 0 leaves a void between the roots, k < 0
    // leaves air between them
    vec2 air = shell(rd.y, uAlt, AIR_TOP);
    // In the hollow world a ray that gets far leaves the air near us and comes
    // down into it at the far side; or stays inside it, highest half way
    float top = uK > 0.0 ? rd.y * (1.0 / uK - uAlt) : 0.0;
    bool crossesVoid = uK > 0.0 && air.y > 0.0 && air.y < tEnd;
    if (uK > 0.0 && air.y <= 0.0 && top > 0.0 && top < tEnd) { crossesVoid = true; air = vec2(top); }

    const vec4 CLEAR = vec4(0.0, 0.0, 0.0, 1.0);
#ifdef PANORAMA
    vec4 cloud = CLEAR;
    float cloudDist = FAR;
    vec3 lights = vec3(0.0);
#else
    float cloudDist = within(uCloudDepth, vUv, uCloudSize).r;
    vec4 cloud = CLEAR;
    if (cloudDist < 1000.0 && !(tEnd < NEAR && tEnd < cloudDist)) {
      // Dithered, and maybe at half resolution: smooth it over a small tent. Where a ridge
      // stands before a cloud, though, neither side of its edge can borrow from the other
      vec2 size = uCloudSize, at = vUv * size;
      bool open = tEnd > cloudDist;
      float sum = 0.0;
      vec4 all = vec4(0.0);
      for (int i = 0; i < 9 * uOne; i++) {
        ivec2 q = clamp(ivec2(at) + ivec2(i % 3 - 1, i / 3 - 1), ivec2(0), ivec2(size) - 1);
        float d = within(uGDist, (vec2(q) + 0.5) / size, uResolution).r;
        if ((d <= 0.0 || d < NEAR || d > cloudDist) != open) continue;
        vec2 w = max(1.0 - 0.555 * abs(vec2(q) + 0.5 - at), 0.0);
        all += texelFetch(uCloudLight, q, 0) * w.x * w.y;
        sum += w.x * w.y;
      }
      if (sum > 0.0) cloud = all / sum;
    }
    vec3 lights = uAurora > 0.5 ? aurora(rd, tEnd) : vec3(0.0);
#endif

#ifndef PANORAMA
    vec4 trail = uAlt < 10.0 ? trails(rd, tEnd, pixel) : vec4(0.0);
#else
    vec4 trail = vec4(0.0);
#endif
    vec4 deckFar = vec4(unpackHalf2x16(layer[0].x), unpackHalf2x16(layer[0].y)), deckNear = vec4(unpackHalf2x16(layer[1].x), unpackHalf2x16(layer[1].y));
    color = mix(color, deckFar.rgb, deckFar.a);
    // What's between the air at the far side and that near us, from back to front
#ifndef PANORAMA
    // The sun hangs in the hollow, in front of the far side
    if (crossesVoid && hit) lights += sunDisc(rd) * smoothstep(500.0, 2200.0, tEnd) * dayAmount(dot(uFrame[1], uSun));
#endif
    vec4 between = vec4(mix(mix(lights, trail.rgb, trail.a), deckNear.rgb, deckNear.a), (1.0 - trail.a) * (1.0 - deckNear.a));
    // The air: at the far side of the void first, if we look across it, and then near us
    for (int i = crossesVoid ? 0 : 1; i < 2 * uOne; i++) {
      float t0 = 0.0, t1 = tEnd, warp = -1.0;
      if (i == 0) {
        t0 = air.y;
        if (locate(ro + rd * t0).a >= PI) continue;
      } else {
        color = between.rgb + color * between.a;
        if (crossesVoid) {
          t1 = max(air.x, 0.0);
          warp = 1.0;
        } else {
          if (uK < 0.0) {
            t0 = max(air.x, 0.0);
            t1 = min(tEnd, max(air.y, 0.0));
          } else if (!hit && air.x > 0.0) {
            t1 = air.x;
          }
          warp = uAlt < AIR_TOP && !hit ? 1.0 : 0.0;
        }
      }
      march(rd, t0, t1, warp, i > 0, i > 0 ? cloudDist : FAR, cloud, color);
    }

#ifndef PANORAMA
    color = (color + beamGlow(ro, rd, tEnd, pixel)) * uDusk + lampGlare(ro, rd, tEnd, pixel);
#endif
    float back = min(cloud.a < 0.9 ? cloudDist : tEnd, NEVER);
#ifndef PANORAMA
    back = note(back, mark > 0.0 && cloud.a > 0.5);
    // Birds are gone before the temporal filter could learn their shape: a
    // negative distance tells it not to try
    if (mark < 0.0) back = -back;
#endif
    outColor = vec4(min(max(color, 0.0), 6.0e3), back);
  }
`;
