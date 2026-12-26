import { bendChunk } from './world.js';

export const propVertex = /* glsl */ `
  ${bendChunk}
  in vec3 aColor;     // its root
  in vec2 aMade;
  in vec2 aRun;
  out vec3 vColor;
  out vec3 vAt;       // metres, from the foot of it
  out vec2 vRun;      // along a wall and up it, or along a road and across
  out vec3 vNormal;
  out vec3 vLocal;
  flat out vec2 vMade;
  uniform float uPixel;     // its angle
  uniform float uNight;
  void main() {
    vColor = aColor * aColor;
    vAt = position;
    vRun = aRun;
    vNormal = normal;
    vMade = aMade;
    if (aMade.x == 14.0 && aRun.x > 0.0) {
      // By night no lamp is smaller than a pixel, or one would lose sight of it. Its normals point away from its middle
      float grown = max(1.0, length((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition) * uPixel * 1000.0 / aRun.x);
      vAt += normal * aRun.x * (grown - 1.0) * uNight;
      vMade.y = (vMade.y + 0.25) / grown - 0.25;
    }
    vec3 p = bendPoint((modelMatrix * vec4(vAt, 1.0)).xyz);
    vLocal = p - cameraPosition;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

export const propShadowVertex = /* glsl */ `
  ${bendChunk}
  void main() {
    gl_Position = projectionMatrix * viewMatrix * vec4(bendPoint((modelMatrix * vec4(position, 1.0)).xyz), 1.0);
  }
`;

export const propFragment = /* glsl */ `
  uniform mat3 uSite;       // its axes in the Earth frame
  uniform float uFlash;     // how squarely a lighthouse's beam points at us
  uniform float uNight;
  uniform float uTall;      // how high it is, m
  uniform vec4 uFlood;      // what it's lit with by night, from below, and how strongly
  uniform float uTime;
  uniform float uFrameIndex;
  uniform vec3 uEye;        // where we are, as vAt
  in vec3 vColor;
  in vec3 vAt;
  in vec2 vRun;
  in vec3 vNormal;
  in vec3 vLocal;
  flat in vec2 vMade;
  layout(location = 0) out vec4 outAlbedo;
  layout(location = 1) out vec4 outNormal;
  layout(location = 2) out vec4 outDist;

  float hash(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  vec3 bump(vec3 n, vec3 p, float h) {
    vec3 dx = dFdx(p), dy = dFdy(p);
    vec3 r1 = cross(dy, n), r2 = cross(n, dx);
    float det = dot(dx, r1);
    vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
    return normalize(abs(det) * n - g);
  }
  // 1 on a line every 'size', fading out when lines get thinner than a pixel
  float line(float x, float size, float width) {
    float px = fwidth(x);
    float d = abs(fract(x / size + 0.5) - 0.5) * size;
    return (1.0 - smoothstep(width, width + px * 1.5, d)) * clamp(1.0 - px / size * 2.5, 0.0, 1.0) * min(1.0, 2.0 * width / px);
  }

  // How much of a pixel w wide around x lies between a and b, repeating
  float between(float x, float w, float a, float b) {
    float f = fract(x);
    float sharp = clamp((f - a) / w + 0.5, 0.0, 1.0) - clamp((f - b) / w + 0.5, 0.0, 1.0);
    return mix(sharp, b - a, smoothstep(0.35, 0.9, w));
  }

  // Different for each pixel and frame
  float chance() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(uFrameIndex, 64.0), vec2(0.06711056, 0.00583715)))); }
  // Faint light is only a few steps of what's kept of it: be now on this one, now on that
  float keep(float glow) { return glow > 0.0 ? clamp(glow / 24.0 + (chance() - 0.5) / 255.0, 0.0, 1.0) : 0.0; }

  // Iron that's lit as brightly as the Eiffel Tower glitters like it as well, for a while every now and then. In the
  // film that's when we come by
  float glitter(float px) {
    if (uFlood.w < 4.0) return 0.0;
    float size = max(0.6, px * 1.4);
    vec3 lamp = floor(vAt / size);
    return uNight * step(0.62, sin(uTime * 0.07 - 2.73)) * step(1.0 - min(0.03 * size * size, 0.12), hash(lamp + 17.0 * floor(uTime * 6.0 + 3.0 * hash(lamp))));
  }

#ifdef OPEN
  // Work one can see through. What's thinner than a pixel is there only now and then
  void main() {
    float size = vMade.y * 10.0, px = max(length(fwidth(vRun)), 1e-3), share;
    if (vMade.x < 20.5) {
      // Bars from corner to corner of each square, and along its edges
      vec2 q = vRun / size;
      float bar = max(size * 0.035, 0.09), wide = max(bar, px * 0.5), thin = bar / wide;
      vec3 d = abs(fract(vec3((q.x + q.y), (q.x - q.y), q.y) + 0.5) - 0.5) * size * vec3(0.707, 0.707, 1.0);
      // From afar as much of it is there as from near by, and a little more, for real bars aren't flat
      float all = 1.0 - pow(max(1.0 - 3.7 * bar / size, 0.0), 2.0) * max(1.0 - 3.0 * bar / size, 0.0);
      share = mix(step(min(d.x, min(d.y, d.z)), wide) * thin, all, smoothstep(0.12, 0.35, px / size));
    } else {
      float d = abs(fract(vRun.x / size + 0.5) - 0.5) * size, wide = max(0.09, px * 0.5);
      share = mix(step(d, wide) * 0.09 / wide, 0.18 / size, smoothstep(0.25, 0.6, px / size));
    }
    if (share <= chance()) discard;
    float low = exp(-max(vAt.y, 0.0) / (uTall * 0.55)), spark = glitter(px);
    outAlbedo = vec4(sqrt(clamp(mix(vColor * mix(vec3(1.0), uFlood.rgb, uNight), vec3(1.0), spark), 0.0, 1.0)), keep(uNight * uFlood.w * (0.25 + 0.75 * low) + 18.0 * spark));
    outNormal = vec4(uSite * normalize(gl_FrontFacing ? vNormal : -vNormal), 2.0);
    outDist = vec4(length(vLocal));
  }
#else
  void main() {
    vec3 n = normalize(gl_FrontFacing ? vNormal : -vNormal);
    vec3 color = vColor;
    int made = int(vMade.x + 0.5);
    float px = length(fwidth(vAt));
    float fine = 1.0 - smoothstep(0.02, 0.12, px), seen = 1.0 - smoothstep(0.25, 1.1, px);
    float glow = 0.0, kind = 2.0, relief = 0.0, flood = uFlood.w, nearer = 0.0;
    float weather = mix(0.5, noise(vAt * vec3(0.9, 0.35, 0.9) + vMade.y * 9.0), seen);
    // Great things weather on a great scale as well
    if (uTall > 40.0) weather = weather * 0.45 + 0.55 * noise(vAt * vec3(0.11, 0.028, 0.11) + vMade.y * 7.0);
    // Along the wall, whichever way it faces
    float along = abs(n.y) > 0.7 ? vAt.x : dot(vAt.xz, normalize(vec2(-n.z, n.x) + 1e-5));
    if (made == 0 || made == 1) {
      color *= 0.86 + 0.20 * weather;
      // Streaks where the rain runs
      float streak = noise(vec3(vAt.x * 5.0, vAt.y * 0.35, vAt.z * 5.0)) * noise(vec3(vAt.xz * 1.3, 4.0).xzy);
      color *= mix(vec3(1.0), vec3(0.80, 0.74, 0.64), mix(0.08, smoothstep(0.35, 0.75, streak), seen) * 0.55);
      if (made == 1) {
        // Dressed blocks. Round the tower they follow the curve.
        bool round_ = length(vAt.xz) < 3.4 && uTall < 40.0;
        float around = round_ ? atan(vAt.z, vAt.x) * 2.55 : along;
        float course = floor(vAt.y / 0.46);
        float shift = mod(course, 2.0) * 0.42 + hash(vec3(course)) * 0.2;
        float joints = max(line(vAt.y, 0.46, 0.012), line(around + shift, 0.84, 0.012));
        float block = hash(vec3(course, floor((around + shift) / 0.84 + 0.5), vMade.y));
        color *= 0.93 + 0.13 * block * fine;
        color *= 1.0 - 0.30 * joints;
        relief = -joints * 0.014 + noise(vAt * 7.0) * 0.012 + block * 0.006;
      }
      relief += noise(vAt * 23.0) * 0.003;
      // Splashed and mossy at the foot
      color *= mix(vec3(0.72, 0.73, 0.62), vec3(1.0), smoothstep(-0.1, 0.9, vAt.y + weather * 0.4));
    } else if (made == 2) {
      relief = 0.012 * sin((abs(n.x) > abs(n.z) ? vAt.z : vAt.x) * 41.0);
      color *= 0.80 + 0.35 * weather;
      color = mix(color, vec3(0.24, 0.12, 0.06), smoothstep(0.62, 0.9, noise(vAt * vec3(1.7, 0.6, 1.7) + 7.0)) * 0.45);
    } else if (made == 3) {
      color *= 0.82 + 0.30 * weather;
      color = mix(color, vec3(0.16, 0.07, 0.035), smoothstep(0.66, 0.9, noise(vAt * 5.0)) * 0.5);
    } else if (made == 4) {
      kind = 4.0;
    } else if (made == 5) {
      // The lens: rings of prisms, alight when the lamp comes round
      kind = 4.0;
      float a = atan(vAt.z, vAt.x);
      float panel = abs(fract(a / 0.785398) - 0.5) * 2.0;
      relief = 0.02 * sin(length(vec2(panel * 0.4, (vAt.y - 14.4) * 0.8)) * 60.0);
      color = mix(color, vec3(0.30, 0.25, 0.12), smoothstep(0.93, 0.97, panel));
      glow = 24.0 * uNight * (0.05 + 0.95 * uFlash);
    } else if (made == 6) {
      // Piled lava, no two stones alike
      vec3 q = vAt * vec3(2.6, 3.4, 2.6);
      q += noise(q * 0.5) * 0.8;
      vec3 c = floor(q), f = fract(q) - 0.5;
      float r = hash(c);
      float gap = smoothstep(0.30, 0.52, max(abs(f.x), max(abs(f.y), abs(f.z))));
      color *= 0.55 + 1.3 * r;
      color = mix(color, vec3(0.34, 0.35, 0.28), smoothstep(0.55, 0.8, noise(vAt * 4.0)) * 0.5);   // lichen
      color *= 1.0 - 0.8 * gap * fine;
      relief = (1.0 - gap) * 0.06 + noise(q * 4.0) * 0.015;
    } else if (made == 7) {
      color *= 0.75 + 0.35 * weather + 0.15 * (noise(vAt * 19.0) - 0.5);
      relief = noise(vAt * 31.0) * 0.003;
    } else if (made == 8) {
      // A window with the lamps on: brighter low down, with a hint of curtain
      vec3 warm = vec3(1.0, 0.50, 0.18);
      color = mix(vec3(0.02, 0.024, 0.03), warm * (0.55 + 0.45 * noise(vAt * vec3(9.0, 0.6, 9.0))), uNight);
      glow = 3.84 * uNight;
      kind = uNight > 0.5 ? 2.0 : 4.0;
    } else if (made == 10) {
      // Plates, riveted together, that have been painted time and again
      float seams = max(line(vAt.y, 3.6, 0.03), line(along, 2.4, 0.02));
      color *= (0.86 + 0.26 * weather) * (1.0 - 0.20 * seams);
      color = mix(color, color * vec3(0.72, 0.62, 0.54), smoothstep(0.60, 0.95, noise(vAt * vec3(1.9, 0.25, 1.9))) * 0.35 * seen);
      relief = -seams * 0.01;
    } else if (made == 11) {
      // Blocks as high as a man's chest, each course a step back from the last. Close by one sees
      // the steps by the light on them, further off just how unevenly time has worn them
      float y = vAt.y / 0.95, course = floor(y), up = fract(y), w = max(fwidth(y), 1e-4);
      float block = floor(along / 1.35 + hash(vec3(course, vMade.y * 7.0, 1.0)));
      float luck = hash(vec3(block, course, floor(vMade.y * 31.0))), close = 1.0 - smoothstep(0.25, 0.8, w);
      float riser = between(y, w, 0.04 * luck, 0.62 + 0.16 * luck);
      vec3 out_ = normalize(vec3(n.x, 0.0, n.z) + vec3(0.0, 0.05, 0.0));
      color *= mix(1.0, 0.70 + 0.50 * luck, close) * (0.76 + 0.46 * weather) * (0.88 + 0.24 * mix(0.5, hash(vec3(course, 5.0, 2.0)), 1.0 - smoothstep(0.6, 2.5, w)));
      n = normalize(mix(n, mix(vec3(0.0, 1.0, 0.0), out_, riser), close));
      color *= 1.0 - 0.45 * close * (1.0 - smoothstep(0.0, 0.18, up)) * (1.0 - riser * 0.4);
      relief = noise(vAt * 9.0) * 0.02;
    } else if (made == 12) {
      // Glass between posts, a storey high. By night some are still at work
      vec2 c = vRun / vec2(max(vMade.y * 10.0, 0.4), 3.9), w = max(fwidth(c), 1e-4);
      float pane = between(c.x, w.x, 0.05, 0.95) * between(c.y, w.y, 0.08, 0.97), far = smoothstep(0.25, 0.9, max(w.x * 0.3, w.y));
      float lit = mix(step(hash(vec3(floor(c.x / 3.0), floor(c.y), 3.0)), 0.26), 0.26, far) * pane * uNight;
      kind = pane > 0.5 ? 3.7 : 2.0;
      vec3 id = vec3(floor(c), 7.0);
      n = normalize(n + (vec3(hash(id), hash(id.yzx), hash(id.zxy)) - 0.5) * 0.012 * (1.0 - far));
      color = mix(color, color * 0.4, pane);
      if (lit > 0.02) { color = mix(vec3(1.0, 0.72, 0.42), vec3(0.95, 0.96, 1.0), hash(vec3(floor(c.y), 2.0, 9.0))); glow = lit * 0.55; kind = 2.0; }
    } else if (made == 13) {
      // A road. Its lanes are painted on, and there's traffic
      float lanes = ceil(vMade.y - 0.01), x = vRun.x, y = vRun.y / 3.4 + lanes * 0.5, w = max(fwidth(vRun.y), 1e-3), lane = floor(y);
      bool on = y > 0.0 && y < lanes;
      color *= 0.85 + 0.3 * weather;
      float edge = max(line(vRun.y - lanes * 1.7, lanes * 3.4, 0.06), line(vRun.y, max(lanes, 2.0) * 3.4, 0.08) * step(1.5, lanes));
      float dashes = line(vRun.y + lanes * 1.7, 3.4, 0.05) * between(x / 12.0, max(fwidth(x) / 12.0, 1e-4), 0.0, 0.3);
      color = mix(color, vec3(0.55, 0.54, 0.50), max(edge, on ? dashes : 0.0) * 0.8);
      // Which way it runs, and how we look at it, in its own terms: along, across, up
      vec3 ax = dFdx(vAt), ay = dFdy(vAt);
      vec2 rx = dFdx(vRun), ry = dFdy(vRun);
      float det = rx.x * ry.y - rx.y * ry.x, side = det < 0.0 ? -1.0 : 1.0;
      vec3 along_ = normalize((ax * ry.y - ay * rx.y) * side), across = normalize((ay * rx.x - ax * ry.x) * side), up = n;
      vec3 back = normalize(uEye - vAt), ray = vec3(dot(back, along_), dot(back, across), max(dot(back, up), 0.01));
      // Cars are boxes that the ray meets on its way to the road
      vec3 light = vec3(0.0);
      float gone = 1.0 - smoothstep(0.5, 1.0, w);
      for (int i = 0; i < 6; i++) {
        float at_ = lane + float(i / 2) * sign(ray.y), way = at_ < lanes * 0.5 ? 1.0 : -1.0;
        if (at_ < 0.0 || at_ >= lanes || (i > 1 && gone == 0.0)) continue;
        float s = x * way - uTime * (17.0 + 5.0 * hash(vec3(at_, 3.0, 8.0))), slot = floor(s / 34.0) + float(i & 1) * sign(ray.x * way);
        if (hash(vec3(slot, at_, 6.0)) > 0.55) continue;
        float tone = hash(vec3(slot, at_, 11.0));
        vec3 o = vec3(s - slot * 34.0 - 7.0 - 20.0 * hash(vec3(slot, at_, 4.0)), vRun.y - (at_ + 0.5 - lanes * 0.5) * 3.4, 0.0), d = vec3(ray.x * way, ray.yz);
        bool lorry = tone > 0.90;
        vec3 paint = tone < 0.35 ? vec3(0.50) : tone < 0.6 ? vec3(0.035) : tone < 0.75 ? vec3(0.17, 0.18, 0.19) : tone < 0.83 ? vec3(0.17, 0.018, 0.016) : tone < 0.90 ? vec3(0.022, 0.045, 0.10) : vec3(0.46, 0.45, 0.42);
        vec3 hull = lorry ? vec3(5.0, 1.25, 1.75) : vec3(2.2, 0.9, 0.42);
        for (int k = 0; k < 2 && gone > 0.0; k++) {
          if (k == 1 && lorry) break;
          vec3 half_ = k == 0 ? hull : vec3(1.25, 0.76, 0.34), c = k == 0 ? vec3(0.0, 0.0, half_.z + 0.18) : vec3(-0.25, 0.0, 1.1);
          vec3 a = (-half_ - o + c) / d, b = (half_ - o + c) / d, lo = min(a, b), hi = max(a, b);
          float leaves = min(hi.x, min(hi.y, hi.z));
          if (leaves <= max(max(lo.x, max(lo.y, lo.z)), nearer)) continue;
          nearer = leaves;
          vec3 face = step(hi.xyz, hi.yzx) * step(hi.xyz, hi.zxy);
          color = k == 1 && face.z < 0.5 ? vec3(0.02, 0.024, 0.03) : paint;
          light = vec3(0.0);
          if (k == 0 && face.x > 0.5) {
            vec3 q = o + d * leaves;
            light = (d.x > 0.0 ? vec3(1.0, 0.92, 0.78) * 14.0 : vec3(1.0, 0.05, 0.02) * 4.0) * (1.0 - smoothstep(0.06, 0.15, length(vec2(abs(q.y) - half_.y + 0.24, q.z - 0.64))));
          }
          face *= sign(d);
          n = normalize(along_ * way * face.x + across * face.y + up * face.z + 1e-4);
        }
        // It keeps the light off the road under it
        if (nearer == 0.0) color *= 1.0 - 0.75 * gone * exp(-2.2 * length(max(abs(o.xy) - hull.xy + 0.25, 0.0)));
        // Its lamps: white if it's coming, red if it's going. Seen from afar they're as bright, all told, as from near by
        bool comes = d.x > 0.0;
        float big = max(0.35, px * 0.6), off = length(vec2(o.x - (comes ? hull.x : -hull.x), abs(o.y) - 0.65));
        light += (comes ? vec3(1.0, 0.92, 0.78) * 9.0 : vec3(1.0, 0.05, 0.02) * 2.5) * exp(-off * off / (big * big)) * min(1.0, 0.16 / (big * big)) * mix(0.12, 1.0, smoothstep(0.05, 0.3, px));
        if (nearer == 0.0) light += color * vec3(1.0, 0.92, 0.78) * 1.3 * step(hull.x, o.x) * exp(-(o.x - hull.x) / 9.0 - pow(o.y / (0.6 + 0.05 * o.x), 2.0));
      }
      if (fract(vMade.y - 0.01) > 0.6) light += color * vec3(1.0, 0.66, 0.34) * (0.35 + 1.1 * exp(-pow((fract(x / 46.0) - 0.5) * 46.0 / 11.0, 2.0)));
      light *= uNight;
      flood = 0.0;
      glow = max(light.r, max(light.g, light.b));
      if (glow > 0.004) {
        // One number carries the light, the colour has to carry its hue
        color = mix(color, light / glow, clamp(glow * 6.0, 0.0, 1.0));
        glow /= max(max(color.r, color.g), 1e-3);
      }
    } else if (made == 14) {
      glow = uNight * (0.6 + 2.4 * vMade.y);
      color = mix(vec3(0.5), color, uNight);
      flood = 0.0;
    } else {
      color *= 0.86 + 0.2 * weather;
      relief = noise(vAt * vec3(30.0, 3.0, 30.0)) * 0.004;
    }
    n = normalize(mix(n, bump(n, vAt, relief), fine));
    // Floodlights stand at its foot, and light what faces them
    if (made == 7 && uFlood.w > 4.0) flood *= 0.06; // those of a tower of iron aren't meant for the square it stands on
    if (flood > 0.0 && kind == 2.0 && glow == 0.0) {
      glow = uNight * flood * (0.22 + 0.78 * exp(-max(vAt.y, 0.0) / (uTall * 0.55))) * (0.75 - 0.6 * n.y);
      float spark = made == 10 ? glitter(px) : 0.0;
      color = mix(color * mix(vec3(1.0), uFlood.rgb, uNight), vec3(1.0), spark);
      glow += 18.0 * spark;
    }
    outAlbedo = vec4(sqrt(clamp(color, 0.0, 1.0)), keep(glow));
    outNormal = vec4(uSite * n, kind);
    outDist = vec4(length(vLocal) - nearer * 0.001);
  }
#endif
`;
