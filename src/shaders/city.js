import { bendChunk, liftChunk } from './world.js';
import { wavesChunk } from './sea.js';

const place = /* glsl */ `
  ${bendChunk}
  ${liftChunk}
  in vec2 aAt;
  in vec4 aTall;           // the ground, height over it, whole height (dm); a number of its own
  uniform vec3 uCenter;
  uniform vec3 uEast;
  uniform vec3 uNorth;
  uniform float uSize;     // km across
  uniform float uLowest;   // the lowest ground a building here stands on
  uniform float uGrow;     // 0 to 1 as the tile comes in
  uniform vec3 uReach;     // where buildings sink into the ground: from this part of it on, km, and km for tall ones
  uniform float uStanding; // buildings this tall (dm) don't have to rise
  uniform vec3 uFrom;      // the camera

  // Where this corner is from the tile's centre, unbent
  vec3 stand(out float high) {
    vec2 at = (aAt / 16384.0 - 0.5) * vec2(uSize, -uSize);
    vec3 up = normalize(uCenter);
    vec3 foot = uEast * at.x + uNorth * at.y - up * dot(at, at) / (2.0 * R);
    up = normalize(uCenter + foot);
    foot += up * lift(uLowest + aTall.x * 1e-4);
    float away = length(bendPoint((modelMatrix * vec4(foot, 1.0)).xyz) - uFrom);
    // The tall ones show from further off
    float reach = mix(uReach.y * clamp(0.62 + aTall.z * 1e-3, 0.62, 1.0), uReach.z, smoothstep(600.0, 1300.0, aTall.z));
    float own = aTall.w / 65535.0;
    float rise = (1.0 - smoothstep(reach * uReach.x, reach, away)) * (aTall.z >= uStanding ? 1.0 : smoothstep(own * 0.6, own * 0.6 + 0.4, uGrow));
    high = aTall.y > 0.0 ? mix(-0.006, aTall.y * 1e-4, rise) : -0.006;
    return foot + up * high;
  }
`;

export const cityVertex = /* glsl */ `
  ${place}
  in vec2 aWall;
  in vec4 aLook;
  out vec3 vRel;
  out vec3 vLocal;
  out vec2 vTile;
  out vec2 vWall;            // along the wall and up it, metres
  flat out vec4 vWhole;      // whole height, a number of its own, what kind, how long the wall is
  flat out vec3 vPaint;
  void main() {
    float high;
    vRel = stand(high);
    vTile = aAt / 16384.0;
    vWall = vec2(aWall.x * 0.05, high * 1000.0);
    // Flat, or the number of windows in a wall changes from one pixel to the next
    vWhole = vec4(aTall.z * 0.1, aTall.w / 65535.0, aLook.a, aWall.y * 0.05);
    vPaint = pow(aLook.rgb / 255.0, vec3(2.2)) * (vWhole.w > 0.0 ? 0.70 : 1.0);
    vec3 p = bendPoint((modelMatrix * vec4(vRel, 1.0)).xyz);
    vLocal = p - cameraPosition;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

/** Footprints on the plants' map of the ground, with room around them: nothing grows there */
export const cityChartVertex = /* glsl */ `
  ${bendChunk}
  ${wavesChunk}
  in vec2 aAt;
  uniform vec3 uCenter;
  uniform vec3 uEast;
  uniform vec3 uNorth;
  uniform float uSize;
  uniform vec4 uMapView;
  uniform vec2 uNudge;
  void main() {
    vec2 at = (aAt / 16384.0 - 0.5) * vec2(uSize, -uSize);
    vec3 q = (modelMatrix * vec4(uEast * at.x + uNorth * at.y - normalize(uCenter) * dot(at, at) / (2.0 * R), 1.0)).xyz;
    gl_Position = vec4((toGround(q.xz) + uNudge + uMapView.xy) / uMapView.z, 0.0, 1.0);
  }
`;
export const cityChartFragment = /* glsl */ `
  layout(location = 0) out vec4 outGround;
  layout(location = 1) out vec4 outColor;
  void main() { outGround = outColor = vec4(0.0); }
`;

export const cityShadowVertex = /* glsl */ `
  ${place}
  void main() {
    float high;
    vec3 p = stand(high);
    gl_Position = projectionMatrix * viewMatrix * vec4(bendPoint((modelMatrix * vec4(p, 1.0)).xyz), 1.0);
  }
`;

export const cityFragment = /* glsl */ `
  uniform sampler2D uPhoto;
  uniform float uPlain;      // how much to trust the plain colour over the photograph
  uniform float uDark;       // 0 by day, 1 once every lamp is on
  uniform float uTime;
  uniform float uFrameIndex;
  uniform vec3 uCenter;
  in vec3 vRel;
  in vec3 vLocal;
  in vec2 vTile;
  in vec2 vWall;
  flat in vec4 vWhole;
  flat in vec3 vPaint;
  layout(location = 0) out vec4 outAlbedo;
  layout(location = 1) out vec4 outNormal;
  layout(location = 2) out vec4 outDist;

  float hash(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  // How much of a pixel w wide around x lies between a and b, repeating
  float between(float x, float w, float a, float b) {
    float f = fract(x);
    float sharp = clamp((f - a) / w + 0.5, 0.0, 1.0) - clamp((f - b) / w + 0.5, 0.0, 1.0);
    return mix(sharp, b - a, smoothstep(0.35, 0.9, w));
  }

  void main() {
    vec3 n = normalize(cross(dFdx(vRel), dFdy(vRel)));
    float seed = vWhole.y;
    int kind = int(vWhole.z + 0.5);
    vec3 color = vPaint, light = vec3(0.0);
    float glow = 0.0, glass = 0.0, proud = hash(vec3(seed * 53.0, 11.0, 6.0));

    if (vWhole.w < 0.05) {
      // The roof, as photographed: the colour of its middle steadies a picture
      // that was taken a little from the side
      color = mix(texture(uPhoto, vTile).rgb, vPaint, uPlain);
      // Lamps on the roofs of churches and palaces light their domes and spires
      if (kind > 5 && kind != 8) light = color * vec3(1.0, 0.76, 0.48) * uDark * (0.10 + 0.45 * proud + 0.9 * smoothstep(18.0, 60.0, vWhole.x)) * smoothstep(0.80, 0.2, dot(n, normalize(uCenter)));
#ifdef LATTICE
    } else if (kind == 5) {
      // Iron, crossed and crossed again, gilt by its own lamps. From further off
      // the crossings are drawn wider apart, so there's always sky between them
      float px = max(length(fwidth(vWall)), 0.02);
      float cell = 6.0 * exp2(max(ceil(log2(px * 11.0 / 6.0)), 0.0)), bar = max(0.40, px * 0.5);
      vec2 d = abs(fract(vec2(vWall.x + vWall.y, vWall.x - vWall.y) / cell) - 0.5) * cell;
      float side = min(vWall.x, vWhole.w - vWall.x), beam = abs(fract(vWall.y / (cell * 2.0)) - 0.5) * cell * 2.0;
      float strut = min(min(d.x, d.y) * 0.707, min(beam, side * 0.55));
      if (strut > bar) discard;
      vec3 lamp = vPaint.b > vPaint.r ? vec3(0.42, 0.66, 1.0) : sqrt(vPaint / vPaint.r) * vec3(1.0, 0.72, 0.28);
      float spark = step(0.992, hash(vec3(floor(vWall / max(3.0, px * 1.5)), floor(vWhole.y * 99.0))));
      // Lit from below, floor by floor
      glow = uDark * (0.30 + 0.75 * exp(-mod(vWall.y, 57.6) / 17.0) + 2.5 * spark);
      color = mix(vPaint, lamp, uDark);
#endif
    } else if (kind > 5) {
      // Churches have one row of high windows with pointed heads, palaces high storeys,
      // barns and ruins next to nothing, and monuments not even that
      vec2 w = max(fwidth(vWall), 1e-4);
      float panes = 0.0, tall = vWhole.x, y = vWall.y / tall, r = hash(vec3(floor(vWall.x / 5.2), seed * 87.0, 1.0));
      if (kind == 6 && tall > 4.5) {
        // High towers have several rows of them
        float rows = max(floor(tall / 17.0 + 0.4), 1.0);
        tall /= rows; y = fract(y * rows);
        float bays = max(floor(vWhole.w / 5.2 + 0.3), 1.0), bay = vWhole.w / bays;
        float x = abs(fract(vWall.x / bay) - 0.5) * bay, half_ = min(bay * 0.17, 1.1) * sqrt(clamp((0.80 - y) * 5.0, 0.0, 1.0));
        panes = step(3.0, vWhole.w) * clamp((half_ - x) / w.x + 0.5, 0.0, 1.0) * clamp((y - 0.26) * tall / w.y + 0.5, 0.0, 1.0) * step(y, 0.80);
        // Buttresses between them
        color *= 1.0 - 0.18 * clamp((x - bay * 0.5 + 0.45) / w.x + 0.5, 0.0, 1.0) * step(9.0, vWhole.w);
        color *= 1.0 + 0.12 * smoothstep(0.93, 0.94, y);
        tall = vWhole.x;
      } else if (kind == 7) {
        vec2 c = vec2(vWall.x / vWhole.w * max(floor(vWhole.w / 3.7 + 0.4), 1.0), y * max(floor(tall / 5.0 + 0.4), 1.0)), wc = max(fwidth(c), 1e-4);
        panes = between(c.x, wc.x, 0.31, 0.69) * between(c.y, wc.y, 0.20, 0.76) * step(0.0, vWall.y);
        // A string course at each storey, and a cornice
        color *= 1.0 + 0.12 * between(c.y, wc.y, 0.90, 0.99) + 0.10 * smoothstep(0.96, 0.97, y) - 0.10 * step(c.y, 1.0);
        r = hash(vec3(floor(c.x), floor(c.y), seed * 87.0));
      } else if (kind == 8 && tall > 3.0) {
        color *= 0.92 + 0.12 * between(vWall.x / 1.1, w.x / 1.1, 0.0, 0.5);
        float door = abs(fract(vWall.x / 16.0 + seed) - 0.5) * 16.0;
        if (tall > 3.4 && vWhole.w > 7.0) color *= 1.0 - 0.5 * clamp((1.7 - door) / w.x + 0.5, 0.0, 1.0) * clamp((2.9 - vWall.y) / w.y + 0.5, 0.0, 1.0);
      }
      color *= 0.93 + 0.12 * hash(vec3(floor(vWall / vec2(1.4, 0.7)), seed)) * (1.0 - smoothstep(0.2, 0.7, w.y)) + 0.06 * smoothstep(0.2, 0.7, w.y);
      color = mix(color, vec3(0.028, 0.032, 0.040), panes * 0.9);
      glass = panes * (1.0 - smoothstep(0.5, 1.5, w.x));
      float street = uDark * (0.45 * exp(-max(vWall.y, 0.0) / 7.0) + 0.05);
      light = color * vec3(1.0, 0.62, 0.30) * street;
      if (kind != 8) {
        // The greater it is, the more light
        light += color * mix(vec3(1.0, 0.76, 0.48), vec3(0.95, 0.95, 1.0), step(0.85, proud)) * uDark * (0.10 + 0.60 * proud + 1.1 * smoothstep(18.0, 60.0, tall)) * (0.22 + 0.78 * exp(-max(vWall.y, 0.0) / (0.40 * tall + 5.0)));
        light += vec3(1.0, 0.66, 0.32) * panes * uDark * (kind == 6 ? 0.16 * step(0.45, fract(proud * 7.0)) : 0.4 * step(r, 0.30));
      }
      color *= mix(0.72, 1.0, smoothstep(0.0, 9.0, vWall.y));
    } else {
      vec2 room = kind == 0 ? vec2(3.6, 2.9) : kind == 1 ? vec2(2.9, 3.0) : kind == 2 ? vec2(2.5, 3.5) : kind == 3 ? vec2(6.0, 3.6) : vec2(1.6, 3.8);
      vec4 pane = kind == 0 ? vec4(0.34, 0.66, 0.34, 0.80) : kind == 1 ? vec4(0.27, 0.73, 0.28, 0.80) : kind == 2 ? vec4(0.20, 0.80, 0.24, 0.84)
        : kind == 3 ? vec4(0.01, 0.99, 0.34, 0.88) : vec4(0.05, 0.95, 0.05, 0.95);
      float rooms = max(floor(vWhole.w / room.x + 0.4), 1.0), floors = max(floor(vWhole.x / room.y + 0.35), 1.0);
      vec2 c = vec2(vWall.x / vWhole.w * rooms, vWall.y / vWhole.x * floors);
      vec2 w = max(fwidth(c), 1e-4);
      float panes = between(c.x, w.x, pane.x, pane.y) * between(c.y, w.y, pane.z, pane.w);
      if (vWall.y < 0.0 || c.y > floors - 0.02) panes = 0.0;
      // Which of them have someone home. Seen from too far to tell rooms apart,
      // whole blocks of rooms stand in for one
      vec2 far = exp2(max(ceil(log2(w * 1.9)), 0.0));
      float own = seed * 977.0 + floor(vWhole.w * 7.0), storey = floor(c.y / far.y) + 0.5;
      // Offices are lit by the hall, homes by the room
      float run = kind < 2 ? 1.0 : 1.0 + floor(6.0 * hash(vec3(storey, own, 4.0)));
      vec3 id = vec3(floor(c.x / max(far.x, run) + hash(vec3(storey, own, 8.0)) * step(1.5, run)) + 0.5, storey, own);
      float r = hash(id), awake = (kind == 0 ? 0.36 : kind == 1 ? 0.30 : 0.22) * (0.35 + 1.3 * hash(vec3(seed * 131.0, 7.0, 3.0)));
      if (kind >= 2 && far.y < 1.5 && hash(vec3(storey, seed * 311.0, 5.0)) < 0.08) awake = 0.85;   // the cleaners
      // The more of them, the less any chance shows, but for the few bright ones
      float number = far.x * far.y, many = clamp(number - 1.0, 0.0, 1.0);
      float lit = mix(step(r, awake), awake * 0.5 + step(1.0 - min(awake * 0.7, 0.3), r) * 2.5 / sqrt(number), many) * smoothstep(r * 0.8, r * 0.8 + 0.2, uDark);
      // Shops
      bool shop = kind > 0 && vWall.y > 0.3 && vWall.y < 3.6 && vWhole.x > 7.0;
      if (shop) { panes = max(panes, 0.75); lit = uDark * step(hash(vec3(floor(vWall.x / 7.0), seed * 91.0, 2.0)), 0.6) * 1.6; }
      float warm = hash(id.yzx + 3.0);
      vec3 lamp = kind < 2 ? mix(vec3(1.0, 0.50, 0.19), vec3(1.0, 0.74, 0.45), warm)
        : mix(vec3(1.0, 0.64, 0.32), vec3(0.88, 0.94, 1.0), smoothstep(0.50, 0.95, warm * 0.35 + seed * 0.65));
      // Floors show even where there are no windows
      color *= 0.94 + 0.10 * hash(vec3(floor(c.y), seed * 57.0, 1.0));
      color = mix(color, kind == 4 ? vPaint * 0.35 : vec3(0.030, 0.035, 0.042), panes * 0.88);
      glass = panes * (kind >= 3 && !shop ? 1.0 : 1.0 - many);
      // No two panes of a glass front hang quite the same way
      if (kind >= 3) {
        vec3 pane_ = vec3(floor(c.x * (kind == 3 ? 4.0 : 1.0)), floor(c.y), own);
        n = normalize(n + (vec3(hash(pane_), hash(pane_.yzx), hash(pane_.zxy)) - 0.5) * 0.014 * (1.0 - many));
      }
      // Rooms are lit from their ceilings, and none like the next
      float mood = hash(id.zxy);
      float shine = panes * lit * mix((0.22 + 1.5 * mood * mood * mood) * mix(0.75 + 0.5 * smoothstep(pane.z, pane.w, fract(c.y)), 1.0, many), 0.70, many);
      if (many < 1.0) {
        // Curtains half drawn at home, window frames at work
        float drawn = hash(id.yzx * 1.7), x = fract(c.x);
        if (kind < 2) shine *= mix(1.0, 0.30 + 0.7 * smoothstep(drawn - w.x, drawn + w.x, x), step(0.35, mood));
        else { float bars = between(c.x * (kind == 3 ? 4.0 : 2.0), w.x * (kind == 3 ? 4.0 : 2.0), 0.0, 0.10); shine *= 1.0 - bars * 0.8; }
      }
      // Light from the street climbs the walls
      float street = uDark * (0.45 * exp(-max(vWall.y, 0.0) / 7.0) + 0.10 * exp(-max(vWall.y, 0.0) / 60.0) + 0.025);
      light = lamp * shine + color * vec3(1.0, 0.62, 0.30) * street;
      // Streets are deep, and see little of the sky
      color *= mix(0.62, 1.0, smoothstep(0.0, 14.0, vWall.y));
      float left = vWhole.x - vWall.y, px = max(length(fwidth(vWall)), 0.02);
      if (vWhole.x > 95.0) {
        // The proudest light up their crowns; the tallest must warn aircraft
        if (proud < 0.30) light += color * mix(vec3(1.0, 0.80, 0.55), vec3(0.60, 0.80, 1.0), step(0.24, proud)) * uDark * 2.4 * smoothstep(0.84, 0.90, vWall.y / vWhole.x) * exp(-mod(left, 9.0) / 9.0);
        float big = max(0.8, px * 0.9);
        if (vWhole.x > 150.0 && vWhole.w > 9.0 && left < big * 1.4 && vWall.x < big) light = vec3(1.0, 0.03, 0.01) * uDark * (0.3 + 4.0 * smoothstep(0.35, 0.9, sin(uTime * 2.1 + seed * 40.0))) / (1.0 + px * 0.5);
      }
    }
    float most = max(light.r, max(light.g, light.b));
    if (most > 0.004) {
      // One number carries the light, the colour has to carry its hue
      color = mix(color, light / most, clamp(most * 6.0, 0.0, 1.0));
      glow = most / max(max(color.r, color.g), 1e-3);
    }
    // It has few steps for faint light: be now on this one, now on that
    float chance = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(uFrameIndex, 64.0), vec2(0.06711056, 0.00583715))));
    outAlbedo = vec4(sqrt(clamp(color, 0.0, 1.0)), glow > 0.0 ? clamp(glow / 24.0 + (chance - 0.5) / 255.0, 0.0, 1.0) : 0.0);
    // 3.7: coated glass. At night only where nobody is in
    bool coated = kind >= 3 && kind < 5 && vWhole.w >= 0.05 && glow < 0.02;
    outNormal = vec4(n, glass > 0.5 && (uDark < 0.5 || coated) ? (kind >= 3 && kind < 6 ? 3.7 : 4.0) : 2.0);
    outDist = vec4(length(vLocal));
  }
`;
