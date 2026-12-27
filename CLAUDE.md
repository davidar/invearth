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
   is, distance. In two depth ranges: one depth buffer can't span a railing and a continent. What
   goes in which is decided by depth, not distance, or the ground has a gap where they meet
2. Three sun shadow maps in one texture; in the far ones shallower tiles stand in for deep ones, and
   nothing is drawn whose shadow falls outside the picture (`falls()`). How much they cover goes by
   height above the ground, never above the sea
   And none is larger or deeper than `SHADED` and the sun allow: in the hollow world the ground itself climbs in front of
   the sun some way off, and there was a band of shadow across Australia
3. The sea: FFT waves (lib/sea.js), a mesh in rings around the camera, its own small buffer
4. Volumetric clouds near the camera, with their own temporal filter
5. The sky (or the far side of the world) as a small map, for light and reflections
6. Composite: ground, sea, surf, city lights, flat distant clouds, aurora, air, beams, sun, stars.
   First how far away what's at a pixel is, then the clouds in front of it, then what it is; land, sea
   and, last of all, what they mirror are drawn in one place each. The order matters (20). Alpha carries a
   distance for step 8
7. Lights of ships and aircraft
8. Temporal filter. While the world is whole (bend -1 or 1) it rolls rigidly, so reprojection is
   one matrix computed in doubles; flat, half open or bending it goes through `locate()`. A frame's
   colour at the middle of a pixel is gathered from the nine samples around it: one sample alone is
   all or nothing at an edge, and edges shimmer
   - What water mirrors of the land is one random ray per pixel and frame. Where there's much of it
     around, the filter takes longer over it and shares between neighbours (`uChance`). Such pixels are
     marked in the last bit of their distance (`note()`). What it knew must still fit in with all that's
     around, or a beam sweeping over water would light it too late, and too long
   - Close by, leaves uncover each other all the time. So it knows how far away things were a frame ago
     (`uBefore`: `buffers.lit` is there twice) and only believes what was at the same distance
   - Birds have a negative distance, and leave -100 in the history's alpha: nothing of them is kept. So nothing
     else may ever be less than 0 there, not even by rounding, or edges speckle as soon as we stand still
9. Bloom, eye adaptation (1x1 target; opens wide at night, and by day only where all is dark: in the shade, or
   straight down over woods and sea; it
   also notes the average colour of the picture, a little of which strays everywhere and keeps shade from
   being pitch black), sharpening, motion blur, grade, grain. Things are blurred along their way for half a
   frame, like on film (`uShutter`). In free flight turning doesn't blur (`uTurned`), only what we fly past;
   in video that pass leaves it alone: every frame there is made of many
   moments, and each is smeared until the next as it's added (`smearFragment`), or grass rushing past would be a comb

Notes
- Clouds hand over from volumetric to flat between 200 and 340 km. Both read the same map and have
  the same billows in the same places (`billows()`, which has to follow whatever `cloudDensity()` does), and as
  high up: small clouds float lower than great ones, and would be there twice, one beside the other.
  Volumetric ones are drawn small, and smoothed only on their own side of an edge, or a ridge in front of
  them gets a bright outline. A pixel moves with the cloud as soon as there's any of it to be seen, or its
  rim is there twice. Strides through a cloud never end in the same places twice (`dither2()`), or there
  are level lines on it
- Seen from afar the weather moves, far faster than life: `lib/wind.js`. It turns the storms on the cloud
  map about their centres, which are listed there by hand: with another map they'd be elsewhere. Near us
  and at the lighthouses it's still, so volumetric clouds know nothing of it, and composed skies stay
- By night the light comes from the day on the far side: `dayside()`. Before the world has closed,
  call it the moon. Towns light the clouds above them: `townGlow()`
- In the normal's w exactly 0 is land, 0.012 to 1 water, and there must be nothing in between:
  street light and depth of water share the albedo's alpha. There 254 of 255 means a river or lake, and the
  sea skips it
- A hollow-world ray meets air twice, near you and at the far side: `march()` runs twice, in a loop
- Light is linear until `finalFragment`
- `uAirDensity` thins the air in the hollow world and from high up, or haze would hide the land. There
  `uAirFar` thins it again from 20 km on: the sky stays blue, and one sees the land climb behind the horizon
- `level` (0 to 2) is how much detail to draw: chosen by timing the title at start-up, lowered if
  frames run slow, and resolution adapts within it, by the graphics card's own clock where the
  browser has one (`follow()`), else by whether frames are late (`guess()`). `?level=` and `?scale=1`
  pin them. Level 3 is for rendering video and never chosen live, but tables by level need a fourth
  entry for it
- **We draw into a corner of our buffers** (`resize()`): they are as large as the window, and how much
  of them is in use changes from frame to frame. So read what's on screen with `texelFetch()`, or with
  `within()`, which knows how much that is; never with plain `texture()`
- The two wide shadow maps take turns, below level 2 all three. There the sea also takes a few frames
  over a new surface when seen from higher up, and targets are half floats. `offline` frames never
  spread work, so that stills and video always come out the same
- `use()` compiles every shader before the title shows, and `rehearse()` draws each of them once.
  Anything drawn later for the first time would make the film falter, so a new shader needs a mesh
  that takes part in that. (The ground's own and that of ships' lamps don't: they're in use before the
  title shows)
- A beam is a cone, and is evaluated where a ray gets deepest into it, not where it passes closest
  (`beamGlow()`): near its end the two are far apart
- The glow round a lamp is in our eye, not out there: it lies over everything, however near, as long as the lamp itself
  can be seen (`lampShows()`). Tested pixel by pixel, the cliff below was cut out of it as a black wedge
- Water and coated glass reflect what's on screen (`reflection()`, folded back at the sides of the
  picture), then the small sky map. `openness()` darkens corners; what it finds within a pixel of us is
  ourselves. Both cost nothing at level 0
- In the hollow world a ray that never leaves the air is split at its highest point, or clouds near
  the horizon get a dead straight edge

## Terrain (lib/terrain.js, lib/tile-worker.js)
- Mapbox quadtree z3-z18 (z20 on the capes), streamed around the camera and the film's path ahead
- How far off a tile is counts from its own land (`reach()`, `spanOf()`), never from the sea below it. Most of the
  world lies high up: Mexico City was once drawn as if from two kilometres above its roofs. The shaders melt
  tiles by the same measure (`crest()`)
- A tile is replaced only when all 4 children are ready, and children melt out of their parent, or into it the
  further off they are. So do their shadows (`meltChunk` is in both materials): a rim that would be higher if it
  were nearer mustn't shade the one that's drawn, or there are black blotches along cliffs
- The film loads for views 1, 2.5 and 5 s ahead (`look()` in main.js). Below level 2 the later ones only
  load (`wanted`) and nothing's drawn finer for them (`visible`): that took a third of the draw calls
- A download that fails is tried again, and until then the ground isn't "settled" (`waiting`)
- In the dark, going somewhere, all there will be is asked for at once (`foresee()`), and what blurs the picture
  most comes first. What arrives before the tile it's part of waits for that. By night the street lights of
  tiles two steps up come before anything else (`firstLit`): they serve sixteen each, and look nearly as good
  In flight as well they jump the queue wherever there are none yet, or only some far too coarse. To see what slow downloads
  do to a scene, hold back each request by a quarter of a second: on a fast line nothing shows
- What a tile melts out of are its parent's own heights (`inherit()`): each zoom is measured afresh, and in
  steep country they're tens of metres apart
- The finest tile there is counts as sharp however near it is (`isSharp()`), or close to the ground one would
  wait in the dark for everything else
- `stream()` in main.js, which loads the ground for video, must not move the terrain's clock or change what's
  drawn: tiles then never melted but jumped
- Photographs go to the graphics card as plain pixels, two tiles a frame, and `sentOff()` lets go of
  them and of the meshes once they're there. What stays would have to be cleared away in mid-film
- Heights are unpacked from the PNG files (`lib/heights.js`), never read off a canvas: Brave, and Firefox
  and Safari in private windows, change what one reads there, and the land is full of spikes
- Workers decode, and sculpt the two capes from outlines in `lib/sites.js`: the elevation data has
  no cliffs, only ramps that reach a hundred metres out to sea. The outlines are traced from the photographs for
  a kilometre each way, that of the cliff's top with its height (the data's, 60 m further inland). Close to the
  towers a formula says how high the plateau is (`KNOWN`), and in the south of Flores, where slopes are broad, the
  data are right (`sound()`). An outline counts only up to 250 m off, so each cell of a map knows its edges.
  Inside a cape's radius our outlines say what is sea, outside it the map does.
  Terrain-RGB 404 = open ocean, not an error. On the capes slopes are half floats: in 8 bits, light
  falls on a cliff in stripes
- In some countries (western Canada, Alaska, Egypt, Oman, Yemen) they've been blown up from coarser ones, and mountains
  are all terraces. `iron()` finds out how wide these are by their regular beat, and averages over just as much. It leaves
  the sea alone: a lone island has a beat too, and once lay in a block of dark water
- Heights are measured in the middle of cells, so a tile's rim is half a cell past the last of them:
  `lib/grid.js` goes on there as steeply as before. Clamp them instead and there's a step between tiles
- `lib/retouch.js` paints over a cloud that lay on the south of Flores when it was photographed
- Photographs have shade in them. Steep slopes that were dark that day are lightened (`shaded` in
  shaders/terrain.js), and shadows are looked up a little out from mountainsides (`rough` in
  composite.js), or the facets of the mesh would cast them on each other
- Greenland and Antarctica have heights only from zoom 6 on, and shallower tiles of them are blank:
  zoom 4 and 5 are put together from those below (`isHoled()`, `patchwork()`), zoom 3 passes for water,
  so `polar()` in composite.js tells ice sheets from pack ice. In Antarctica the last rows of a tile
  are often missing too, which `mend()` fills, or there'd be trenches miles deep between tiles
- The tiles end at 85 degrees. Seen from outside, the holes at the poles are drawn as sea (`ground` in
  composite.js), and `polar()` puts ice on it
- The mesh is coarser than the coast. Where it climbs out of the sea, that's shore (`ashore` in
  shaders/terrain.js), and looks like the photograph further uphill
- Elevation data smear steep banks out over the water below. So rivers and lakes are lowered to the lowest
  water close by and raised again (`settle()`, after which waterfalls are where they were), and banks begin
  a facet of the mesh behind the shore (`embank()`). Where that lowered the water a little, in towns above
  all, the banks come down with it, or the Seine would run in a canyon. What's tidal is decided on a
  shallower tile (`tides()`): one tile alone sees too little of a river, and takes a bridge for a sandbank.
  All of it looks across a tile's edge, or there'd be steps.
  Slope maps say how much is water, and in the last channel whether that's the sea, a rapid or falls (`FALLS`)
- Without the map's water (in the film, and from far off) what's below 0.6 m is sea, unless it's warm in the
  photograph: that's a field, or the Netherlands would be drowned
- Waves are up to 2.5 m high, so low land is drawn a little higher than they get, and land below the sea as well
  (`dry()`). What's in a hollow (`HOLLOW`) is higher still, since the sea is told from lakes by its height.
  Light falls on it all as the data have it
- Where the map is sure of its water (`uVeiled` above 1.1) the photograph is corrected there: nothing much brighter
  than the water around, and no glint of that day's sun
- Every river and lake has the colour it has in the photograph, less the grey of that day's sky, and what's
  white there is rapids (`inland` in `shadeSea()`). By the coasts the photograph's brightness is limited as
  a whole, never colour by colour, or there are contour lines on the water
- Near the capes steep ground is painted as bare rock, fading out along the coast (`ROCKY`). Never
  decide such things by the tile: they'd change along its edges
- Below level 2 a tile is drawn with every second, fourth or eighth row of its mesh where that's off
  by less than a pixel (`weaveFor()`). Never by more than 100 m, or it reaches up to the clouds
- Land is drawn taller from high up, true to life near the ground, and high mountains are
  stretched much less than hills: `lift()`, in both terrain.js and shaders/world.js
- Vertices are relative to the tile centre: float32 is too coarse at Earth scale

## Towns
- `lib/mvt.js` decodes Mapbox vector tiles. `lib/streets.js` draws their roads as maps of street
  light, which the terrain packs into the G-buffer's alpha: sodium in the lower half, white above.
  From orbit great roads outshine the others (`FROM_ORBIT`), and what's between them glitters where the
  photograph is grey (`homes` in composite.js): parks, creeks and fields are dark
- `lib/city.js`, `lib/city-worker.js` - Buildings, in full nearby and as a skyline further off.
  Windows are drawn by the shader, coated glass has its own kind in the normal's w (3.7)
- `lib/roofs.js` - The map knows how high buildings are, and hardly anything else. So what they are is guessed from their
  type and from how many parts somebody took the trouble to draw (`sortOf()`: churches, palaces, barns, or a monument
  of bare stone), and from that and the customs of the place (`customs()`) come domes, spires, minarets, belfries and
  cornices. Parts that nothing carries are let down to the ground (`carry()`), and outlines drawn around their own
  parts are left out, or they'd hide them (`unwrapped()`, `duck()`). Heights of exactly 3 m mean that nobody knows
- What everybody knows by its shape is built by hand: `lib/famous.js` lists it and says what an entry consists of,
  `lib/landmarks.js` has it built by a worker once we come near and draws it. So far the pyramids of Giza
  (`lib/monuments.js`), the Golden Gate and the Sydney Harbour Bridge (`lib/bridges.js`), and nine in Paris and London
  (`lib/monuments-europe.js`). Great buildings are hills in the elevation data, which `lib/level.js` takes down. The film
  passes those of Paris. The Eiffel Tower glitters now and then (`glitter()` in props.js), timed so that it does when the film comes by
- Traffic on such bridges, windows, stone and steelwork are drawn by `shaders/props.js`, by what a surface is made of
  (`MADE` in builder.js). Under all bridges, these as well, there's still a strip of land instead of water
- Harbours, found on the night map, have calmer water. Rivers and lakes are only fetched when
  exploring, and over Paris. No plants grow where a building stands: footprints are blanked out of the plants' map

## The rest
- `lib/film.js` - The film: path, captions, timing. Beside a lighthouse we are so many degrees round
  it, so far off (`about()`). The score's chords fall on the flashes as seen from the sides in
  `beat`; wherever we really are, `view.lamps` turns the lamp by the difference. So the path can
  change and the music stays right. At the end the world loses its light (`dusk`) and the lamps keep theirs:
  Cape Otway goes out last. `lib/view.js` - Camera state
  On the way down there's a detour over Paris by night (`DETOUR`, `paris`), put in later: every other time in the file leaves
  it out, and `before()` turns the film's time into those. Its length must be a multiple of 5 s, or the flashes on Flores leave
  the music; Cape Otway's lamp is held back as long (`view.late`). Flores' lamp is turned towards
  Paris meanwhile, and slowly back (`paris.lamp()`): it once jumped where the detour ends. The score's times are the film's real ones.
  Paris is fetched well ahead (`AHEAD`), and it's the only place in the film with rivers from the map (`isParis()`)
- `lib/lighthouses.js`, `lib/builder.js` - Towers, cottages, fences, walls, and their beams.
  Hills stand in the way of the light: a table says how steeply they rise round each lamp (`createHills()`, `lampSees()`).
  From high up the land is so coarse that a tower stands inside it: that much is taken off (`buried`), or all its beams go out
  `lib/plants.js` - Bushes and grass, twigs with leaves on them, instanced where the photograph is
  green; blocks that look alike are drawn all at once, and those on bare ground or out of sight
  skipped: tile workers mark where anything could grow, and how high that is (`plots`). Plants grow and shrink with
  distance, and one shape grows inside the last before that one goes (`aSpan`): nothing may come or go at once. All
  shapes, and the bare photograph they end in, must look alike from afar, or one sees the border move along with us. Their maps say
  how the ground climbs, and foliage hangs down to it all round.
  Heights on the plants' maps count from the ground below us (`uMapFrom`): half floats are too coarse
  for metres a mile up.
  `lib/birds.js` - Gulls, which take fright and leave as the horizon lifts. `lib/traffic.js`
- `lib/score.js` plays `public/audio`; the film's clock follows it. The music is made by
  `tools/score` (`publish.sh` renders and encodes it all, about a minute)
- `lib/recorder.js` - Records the film from the page. Captions and credits are HTML, so it writes them
  onto each frame itself, where the page has them
- `lib/controls.js` - Flying, by mouse, keys or touch. We keep to the height we chose, and hills
  lift us over them (`follow()`). While the world isn't whole its middle is a ceiling (`roof()`), and
  whoever sets the bend outright must call `fit()`: past the middle there's nothing to draw. `src/main.js` - Modes, interface, links. `lib/places.js` - Places
- Going somewhere (`jump` in main.js) waits in the dark until the land in view is there, and its houses and street
  lights too, unless they take more than four seconds. It goes dark from
  as bright as the last frame was (`seen`), whatever was fading then. `hover` keeps our height while the
  ground is still changing under us
- `lib/gazetteer.js` - Names, for the corner of the screen: where we are, what's in the middle of the
  view (`view.depth`, `view.ahead()`) and what's overhead. `readings` in main.js take turns, so that
  no frame pays for them all. New names need letters that are in `public/fonts/serif.woff2`
- `public/textures/earth_clouds*.jpg` are retouched: two storms off Mexico had flat, cut-off tops, a
  sheet over the Lesser Antilles ended in a dead straight line, which from Flores we look along, the
  ice of East Antarctica was down as cloud, and a few small clouds were added east of Flores, for the way down.
  Only the retouched blocks were coded again (`jpegtran -drop`). Mind that the map drifts: `uCloudDrift`
- Phones start at level 0 with a smaller cloud map. Touch screens get a pad to fly with; what's
  different about them is under "Touch" in style.css. An upright screen sees more (`view.opening`)
- A phone may take the graphics card away from a page in the background. All that was on it is lost,
  so when it's given back the page reloads, and flying goes on where it was
- `tools/render-film.mjs` - Renders the film to video offline: level 3, several moments blended into each
  frame, the sun moving across its disc between them. About an hour in 1080p, four in 4K. It works in pieces of 8 s and
  goes on where it was stopped; `SHRINK` makes a smaller film of the same pieces
- `lib/short.js` - A film for telephones, upright and 46 s long: one shot with a way of its own, from Cape Otway straight up
  to Paris. The page shows it with `?short`, `PAGE='&short'` makes the tools draw it (`still.mjs`, `render-film.mjs`), and its score is
  `tools/score/short.mjs`. `tools/short.mjs` makes the video, words and all, and `tools/motion.mjs` finds jolts in how the camera moves.
  It was first cut together from the film's own shots, and that didn't work: they're paced for four minutes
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
   `--headless=new --use-angle=gl-egl`. Editing source reloads pages mid-render. Read the canvas right
   after a frame, without waiting: it's empty then. Firefox has no clock for the graphics card, and with
   `privacy.resistFingerprinting` too few textures for our shaders, which the page says at the start
9. **No derivatives inside a branch** (`dFdx`, `fwidth`, plain `texture`): they are NaN along its
   edge, and 0 x NaN is still NaN. Set the value inside, differentiate outside
10. **Try both graphics cards.** NVIDIA's compiler dropped a term of `dx + turn(dz)` in the wave
   spectrum and the sea lost its crests. It's written as one complex product now
   (`flatpak run --env=__NV_PRIME_RENDER_OFFLOAD=1 --env=__GLX_VENDOR_LIBRARY_NAME=nvidia
   --env=__EGL_VENDOR_LIBRARY_FILENAMES=/usr/lib/x86_64-linux-gnu/GL/glvnd/egl_vendor.d/10_nvidia.json com.google.Chrome`
   takes the NVIDIA card, without them it's the Radeon. There each page borrows 2 to 3 GB of ordinary memory)
11. **Relief must be level on average.** Where one kind gives way to another, a difference between
   their averages becomes a step, drawn as a dark line
12. **Never read back from the GPU**, or ask a program anything after the start: each such question
   waits for all work in flight. Three does it by itself on a program's first use, and goes over
   every point of a mesh it has no bounding sphere for, even one it isn't to cull
13. **As the world passes through flat** (about 51.8 s) rays run for a million km. Check that moment
   after touching anything that divides by uK
14. **NVIDIA's driver stops at firsts**: 10 ms for a new render target, 50 to 150 for a program's first
   triangle, even if it was compiled and linked long ago. Make and draw everything at the start
15. **A first visit waits for every shader to compile.** Functions are written out wherever they're
   called and loops of a fixed length unrolled: NVIDIA's compiler once took ten seconds over the composite.
   Call the big ones from one place only, and write loops up to `n * uOne`. And a big shader pays
   everywhere for what it does anywhere: a second reflected ray, however written, cost every pixel
16. **At low resolution it's triangles that cost**, not pixels. Count them (`renderer.info`) before
   making a shader cheaper
17. **Stills don't show everything.** They load only what the view needs. The running film loads for
   the views ahead too, so its tiles split earlier, and seams can show that no still has. And whatever the
   temporal filter does wrong shows only in motion: draw a moment in motion and the same one standing still,
   and look at the difference
18. **What differs from wall to wall must be `flat`** (city): interpolated, it changes a little across
   a wall, and windows flicker
19. **Every card has its own `sin()`.** A hash made of one gives everybody different rocks. Use
   `hash1()`, `hash13()`
20. **A shader is as slow as the most it has to keep in mind at once**, wherever that is. NVIDIA works on
   four bundles of pixels side by side as long as they need no more than 128 registers, and on three above:
   three harmless lines too many in the composite made every pixel 20% dearer. So work things out where
   they're needed, hand on few numbers (`packHalf2x16()`), nothing in globals, and leave for the end what
   needs only a ray. With Mesa `AMD_DEBUG=ps,stats` tells how many there are; else time it, old and new in turn
21. **What outlives a thing mustn't hold on to it.** The capes' tiles are never dropped, but the street
   lights they use may be. Three sends a texture off again once it's been disposed of, and ours are empty by then
22. **A fresh `THREE.Vector4()` is 0, 0, 0, 1.** Where w is how strongly something shines, that's not nothing: a
   lighthouse once stood there black

## Locations
- Cape Otway Lighthouse, Victoria: -38.856762, 143.511926. Three flashes every 18 s
- Farol da Ponta do Albernaz, Flores: 39.520007, -31.235751. A flash every 5 s

## Environment
- Mapbox token in `.env` as `VITE_MAPBOX_TOKEN`
- Run with `npm run dev`. Pushing `master` deploys to GitHub Pages
- Flatpak Chrome needs `--ozone-platform=x11` for WebGL
