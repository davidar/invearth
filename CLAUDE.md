# Inverted Earth Visualization

## Project Overview
An art piece. It starts above the ordinary Earth, comes down to a lighthouse, and then the
horizon lifts and the whole planet curls up and closes overhead, leaving you standing inside it.
Then you can fly anywhere. Three.js + Vite, WebGL2, no framework.

## The one big idea: curvature is a dial
- `view.bend` runs from -1 (Earth as we know it) through 0 (flat) to +1 (inside out).
  `uK = bend / EARTH_RADIUS` in shaders. It must never be exactly 0 (`View.k` guards this)
- Positions are stored in ordinary right-handed Earth-centred coordinates (`lib/geo.js`,
  1 unit = 1 km, +Y north pole). The hollow world is never stored, only drawn
- Everything is drawn in a **local frame**: origin at sea level below the camera, x east, y up,
  z south. The ground is a sheet tangent to the origin with curvature uK
- Distance and direction along the ground from the camera don't change with the bend. So any
  local point converts to a real place (`locate()` -> `Place`) and maps, sunlight and weather
  never need to know about the curvature
- Vectors at a place (sun, normals) go Earth -> bent local with `toLocal(place, v)`
- `shell(uy, h0, h)` intersects a ray with the bent sheet at altitude h. It is written to stay
  precise near the ground and near uK = 0; don't "simplify" it
- Vertex shaders use `bendPoint()`; `bend()` in geo.js is the same thing for the CPU (culling)
- Altitude always means height above sea level; up is up in both worlds

## A frame (lib/pipeline.js, shaders/passes.js)
1. Terrain into a G-buffer: sqrt(albedo), Earth-frame normal + water mask, distance
2. Terrain into two sun shadow maps (near cascade, and one 6x wider)
3. Volumetric clouds near the camera, half resolution, with their mean distance
4. Composite: ground, sea, city lights, flat distant clouds, aurora, air, sun and stars.
   Alpha carries a distance for step 5
5. Temporal filter. With constant bend the world rolls rigidly, so reprojection is one matrix
   computed in doubles; while bending it goes through `locate()`
6. Bloom, eye adaptation (1x1 target; only opens wide at night), grade, grain

Notes
- Clouds hand over from volumetric to flat between 200 and 340 km; both read the same map
- A hollow-world ray meets air twice, near you and at the far side: two `march()` calls
- Light is linear until `finalFragment`
- `uAirDensity` thins the air in the hollow world, or haze would hide the land curving up
- Wave noise repeats every 8 km (`WAVE_PERIOD`); wave sizes in `swell()` must divide it
- Resolution drops automatically if frames run slow; `?scale=1` pins it

## Terrain (lib/terrain.js)
- Mapbox quadtree z5-z14, streamed around the camera and around the film's next cut
- A tile is replaced only when all 4 children are ready: no holes, no overlaps
- Terrain-RGB 404 = open ocean, not an error. 3x vertical exaggeration
- Vertices are relative to the tile centre: float32 is too coarse at Earth scale

## The rest
- `lib/view.js` - Camera state; `travel()` moves along great circles
- `lib/film.js` - The film: shots, captions, timing. `lib/places.js` - Places to jump to
- `lib/score.js` - Generated music. `lib/controls.js` - Flying. `src/main.js` - Modes, interface
- `tools/render-film.mjs` - Renders the film to video offline

## Gotchas & Lessons Learned
1. **THREE vector methods mutate**: aliasing a vector in `travel()` once made W spin the camera
2. **Pointer lock** is unreliable in Flatpak Chrome - use click-and-drag
3. **Tile Y increases SOUTHWARD** (opposite of lat)
4. **Depth textures** must be allocated (cleared) before a shader binds them as shadow samplers
5. **Testing**: `?manual` stops the loop and exposes `window.invearth` (`seek`, `frame`,
   `stream`, `arrive`). Occluded windows are throttled to 1 fps, so use headless Chrome:
   `--headless=new --use-angle=gl-egl`. Editing source reloads pages mid-render

## Current Location
Cape Otway Lighthouse, Victoria, Australia
- lat: -38.8539766
- lon: 143.5105863

## Environment
- Mapbox token in `.env` as `VITE_MAPBOX_TOKEN`
- Run with `npm run dev`
- Flatpak Chrome needs `--ozone-platform=x11` for WebGL
