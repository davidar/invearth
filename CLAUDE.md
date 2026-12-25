# Inverted Earth Visualization

## Project Overview
An art piece showing Earth from the inside - standing on a sphere looking outward, with continents curving up overhead like a Dyson sphere. Built with Three.js + Vite.

## Key Concepts

### Inverted World Coordinate System
- Camera is INSIDE the sphere (radius - offset)
- "Up" points TOWARD sphere center (inverted gravity)
- "Down" points AWAY from center (outward toward globe surface)
- We look OUTWARD at the inner surface of the sphere (the "ground" curves up around us)
- Globe uses `BackSide` rendering so we see the texture from inside

### Radius and Altitude
- 1 unit = 1 km. Sea level is `EARTH_RADIUS` (6371); `altitude = EARTH_RADIUS - |position|`
- **Higher altitude = SMALLER radius = closer to the centre**
- Conversions live in `src/lib/geo.js`; use those rather than redoing the trig

### Coordinate Conversions
```javascript
// Lat/lon to Three.js spherical
phi = (90 - lat) * (Math.PI / 180)
theta = -lon * Math.PI / 180  // negative because of texture flip + globe rotation

// Position on sphere - THREE.js convention (IMPORTANT: don't swap x/z!)
x = radius * Math.sin(phi) * Math.sin(theta)
y = radius * Math.cos(phi)
z = radius * Math.sin(phi) * Math.cos(theta)

// Or use the helper:
position.setFromSphericalCoords(radius, phi, theta)

// Local directions at a point
dir = position.normalize()          // outward, i.e. down
up = -dir
east = normalize(-dir.z, 0, dir.x)  // negating lon mirrors the world, so NOT up x north
north = normalize(worldNorth - dir * dir.y)
```

### Lighting (src/lib/atmosphere.js)
- One GLSL chunk, `lightingShaderChunk`, is shared by globe and terrain so they match:
  `shadeGround()` lights a surface, then `applySky()` puts clouds and air in front of it
- Air is real Rayleigh + Mie with exponential falloff, ray-marched. A ray that looks up crosses
  the empty middle of the world, so the near and far stretches of air are integrated separately
- Sunlight is a parallel beam travelling ALONG `uSunDirection`; `dot(dir, uSunDirection)` is the
  cosine of the sun's zenith angle. There is deliberately no sun disc
- "Earthshine": the night side is lit by the bright hemisphere hanging over it
- `VIEW_DENSITY` thins the air for viewing (real density hides too much land)
- Everything is computed in linear light. Shaders must end with `outputShaderChunk`
  (tone mapping + sRGB); without it the picture comes out far too dark
- Texture lookups that need derivatives must stay outside branches; use `sampleWrapped()` for
  equirectangular maps or there's a seam at the date line

### Globe (src/lib/globe.js)
- The mesh only covers the screen; the shader intersects each ray with a perfect sphere
- Mapbox z3 imagery stays in Web Mercator and is reprojected in the shader; Blue Marble fills in
  beyond 85 degrees, and stands in for everything when there's no Mapbox token
- Drawn last at the far plane, so terrain always wins and nothing z-fights

### Terrain (src/lib/terrain.js)
- Quadtree z5-z14, streamed around the camera out to 2500 km
- Split when `distance < size * SPLIT_FACTOR`; a tile is replaced only once all 4 children are
  ready, so there are no holes or overlaps. LRU cache of 500 tiles
- Terrain-RGB 404s mean open ocean (sea level), not failure
- 3x vertical exaggeration, seabed flattened to sea level
- Vertices are relative to the tile centre because float32 is too coarse at Earth scale
- Slope textures hold relief at full heightmap resolution; the mesh is 64x64

### Camera Animation System
- Keyframe-based camera flythrough in `src/lib/cameraAnimation.js`
- Each keyframe specifies: camera position (lat/lon/altitude) + target to look at (lookAtLat/lookAtLon)
- Much simpler than pitch/yaw: just specify where to look, math handles the rest
- Smooth interpolation between keyframes using lerp for position and lookAt target
- Easing via smoothstep function for natural acceleration/deceleration
- Controls: Space (play/pause), R (reset), V (record), 1-7 (jump to keyframe); flying or dragging takes over from the tour
- Default tour: Australia → rise → Asia (night) → N.America → S.America → Antarctica → return

### Video Recording
- WebM recording via browser MediaRecorder API (VP9 codec, 8Mbps)
- Press V to record one full animation cycle (~43 seconds)
- Automatically resets to start, plays animation, stops and downloads when cycle completes
- Canvas captured at 60fps via `captureStream()`

## File Structure
- `src/main.js` - Setup, keyboard shortcuts, render loop
- `src/lib/geo.js` - Lat/lon/altitude conversions
- `src/lib/atmosphere.js` - Shared lighting shader: sun, air, clouds, city lights; sun position
- `src/lib/globe.js` - The whole-Earth backdrop
- `src/lib/terrain.js` - Streaming quadtree terrain
- `src/lib/mapbox.js` - Tile URLs and image loading
- `src/lib/controls.js` - Drag look, WASD, altitude
- `src/lib/cameraAnimation.js` - Keyframed tour
- `src/lib/recorder.js` - WebM recording

## Gotchas & Lessons Learned
1. **THREE.js spherical coords**: x = r*sin(φ)*sin(θ), z = r*sin(φ)*cos(θ). Don't swap them!
2. **Pointer lock**: unreliable in Flatpak Chrome - use click-and-drag instead
3. **Tile Y increases SOUTHWARD** (opposite of lat)
4. **Camera orientation**: aim with lookAt at a lat/lon rather than pitch/yaw
5. **Testing**: `window.invearth` exposes the internals in dev. Occluded browser windows are
   throttled to 1 fps, so measure in headless Chrome: `--headless=new --use-angle=gl-egl`

## Current Location
Cape Otway Lighthouse, Victoria, Australia
- lat: -38.8539766
- lon: 143.5105863

## Potential Next Steps
- Clouds with volume, and shadows cast by mountains
- More tours (Himalaya looking into Tibet is spectacular)

## Environment
- Mapbox token in `.env` as `VITE_MAPBOX_TOKEN`
- Run with `npm run dev`
- Flatpak Chrome needs `--ozone-platform=x11` for WebGL
