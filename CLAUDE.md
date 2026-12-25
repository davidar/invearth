# Inverted Earth Visualization

## Project Overview
An art piece. One unbroken shot from Cape Otway Lighthouse in Australia to the lighthouse of
Ponta do Albernaz in the Azores, nearly its antipode, through the middle of an Earth turned
inside out. Then you can fly anywhere. Three.js + Vite, WebGL2, no framework.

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
- Altitude always means height above sea level; up is up in both worlds. Past the centre of the
  closed world you are above the far side: `cross()` in controls.js, `hollowBasis()` in geo.js
- Waves, plants, ships and the capes live on a flat map of the ground centred on the nearest
  lighthouse (`uGround`: where we are on it, and how it's turned)

## A frame (lib/pipeline.js, shaders/composite.js, shaders/passes.js)
1. Terrain, plants, buildings, birds into a G-buffer: sqrt(albedo), Earth-frame normal + what it
   is, distance. In two depth ranges: one depth buffer can't span a railing and a continent
2. Three sun shadow maps in one texture; in the far ones shallower tiles stand in for deep ones
3. The sea: FFT waves (lib/sea.js), a mesh in rings around the camera, its own small buffer
4. Volumetric clouds near the camera, with their own temporal filter
5. The sky (or the far side of the world) as a small map, for light and reflections
6. Composite: ground, sea, surf, city lights, flat distant clouds, aurora, air, beams, sun, stars.
   Alpha carries a distance for step 8
7. Lights of ships and aircraft
8. Temporal filter. With constant bend the world rolls rigidly, so reprojection is one matrix
   computed in doubles; while bending it goes through `locate()`
9. Bloom, eye adaptation (1x1 target; only opens wide at night), grade, grain

Notes
- Clouds hand over from volumetric to flat between 200 and 340 km; both read the same map
- A hollow-world ray meets air twice, near you and at the far side: two `march()` calls
- Light is linear until `finalFragment`
- `uAirDensity` thins the air in the hollow world and from high up, or haze would hide the land
- `level` (0 to 2) is how much detail to draw: chosen by timing the title at start-up, lowered if
  frames run slow, and resolution adapts within it. `?level=` and `?scale=1` pin them. Level 3 is
  for rendering video and never chosen live
- Water and coated glass reflect what's on screen (`reflection()`), then the small sky map.
  `openness()` darkens corners. Both cost nothing at level 0
- In the hollow world a ray that never leaves the air is split at its highest point, or clouds near
  the horizon get a dead straight edge

## Terrain (lib/terrain.js, lib/tile-worker.js)
- Mapbox quadtree z3-z18 (z20 on the capes), streamed around the camera and the film's path ahead
- A tile is replaced only when all 4 children are ready, and children melt out of their parent
- Workers decode, and sculpt the two capes from outlines in `lib/sites.js`: the elevation data has
  no cliffs. Terrain-RGB 404 = open ocean, not an error. On the capes slopes are half floats: in 8
  bits, light falls on a cliff in stripes
- Land is drawn taller from high up, true to life near the ground, and high mountains are
  stretched much less than hills: `lift()`, in both terrain.js and shaders/world.js
- Vertices are relative to the tile centre: float32 is too coarse at Earth scale

## Towns
- `lib/mvt.js` decodes Mapbox vector tiles. `lib/streets.js` draws their roads as maps of street
  light, which the terrain packs into the G-buffer's alpha: sodium in the lower half, white above
- `lib/city.js`, `lib/city-worker.js` - Buildings, in full nearby and as a skyline further off.
  Windows are drawn by the shader, coated glass has its own kind in the normal's w (3.7)
- Harbours, found on the night map, have calmer water. Rivers and lakes are only fetched when
  exploring. No plants grow where a building stands: footprints are blanked out of the plants' map
- `lib/gazetteer.js` - Names of places, to say where we are

## The rest
- `lib/film.js` - The film: path, captions, timing. `lib/view.js` - Camera state
- `lib/lighthouses.js`, `lib/builder.js` - Towers, cottages, fences, walls, and their beams.
  `lib/plants.js` - Bushes and grass, instanced where the photograph is green; blocks of bare
  ground are skipped using a small map read back from the GPU. `lib/birds.js`, `lib/traffic.js`
- `lib/score.js` plays `public/audio`; the film's clock follows it. The music is made by
  `tools/score` (`publish.sh` renders and encodes it all, about a minute)
- `lib/controls.js` - Flying. `src/main.js` - Modes, interface, links. `lib/places.js` - Places
- `tools/render-film.mjs` - Renders the film to video offline: level 3, 16 moments blended into each
  frame, the sun moving across its disc between them. About an hour
- `tools/still.mjs` - Stills of any moment, place or pose; the quickest way to see a change
- `tools/jumps.mjs` - Steps through the film looking for things that pop. Run it after any change
  to the sky or the terrain; it should list only flashes of the lighthouses

## Gotchas & Lessons Learned
1. **THREE vector methods mutate**: aliasing a vector in `travel()` once made W spin the camera
2. **Pointer lock** is unreliable in Flatpak Chrome - use click-and-drag
3. **Tile Y increases SOUTHWARD** (opposite of lat)
4. **Depth textures** must be allocated (cleared) before a shader binds them as shadow samplers
5. **Noise and maps need the right mip level**, from far away above all: reading them at level 0
   shimmers, and tripled the cost of a frame
6. **Half-float targets saturate at 65504**: "nothing there" distances must be compared with care
7. GPU `sin()` is imprecise for tiny angles: use `sine()` and `sinc()` from world.js
8. **Testing**: `?manual` stops the loop and exposes `window.invearth` (`seek`, `frame`,
   `stream`, `arrive`). Occluded windows are throttled to 1 fps, so use headless Chrome:
   `--headless=new --use-angle=gl-egl`. Editing source reloads pages mid-render
9. **No derivatives inside a branch** (`dFdx`, `fwidth`, plain `texture`): they are NaN along its
   edge, and 0 x NaN is still NaN. Set the value inside, differentiate outside
10. **Try both graphics cards.** NVIDIA's compiler dropped a term of `dx + turn(dz)` in the wave
   spectrum and the sea lost its crests. It's written as one complex product now
11. **Relief must be level on average.** Where one kind gives way to another, a difference between
   their averages becomes a step, drawn as a dark line
12. **As the world passes through flat** (about 55.8 s) rays run for a million km. Check that moment
   after touching anything that divides by uK

## Locations
- Cape Otway Lighthouse, Victoria: -38.856762, 143.511926. Three flashes every 18 s
- Farol da Ponta do Albernaz, Flores: 39.520007, -31.235751. A flash every 5 s

## Environment
- Mapbox token in `.env` as `VITE_MAPBOX_TOKEN`
- Run with `npm run dev`. Pushing `master` deploys to GitHub Pages
- Flatpak Chrome needs `--ozone-platform=x11` for WebGL
