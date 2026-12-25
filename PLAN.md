# This round: from one lighthouse to the other

`inside-out` has the last finished state (729833c). Not pushed; pushing `master` deploys the
site, so don't without David's say-so. David wants this taken as far as it can go, with full
creative freedom. Judge the result in motion, and redo what is merely good enough.

## The film

One unbroken shot, about 3:30. Straight up from Cape Otway, through the hollow, is Flores in the
Azores (4.1 degrees from the antipode; the chord passes 229 km from the centre of the world), and
it has a lighthouse too. So: from one lighthouse to the other, through the middle of the world.
It is dawn at Otway and nightfall at Flores throughout.

1. Space, ordinary Earth. "The Earth, as you know it." Fall to the sea off Cape Otway
2. Skim the swell, rise up the cliff to the tower. "The ground falls away from you, over the
   horizon, forever."
3. The birds go up. The horizon lifts. "Now imagine it didn't."
4. The world closes. "Straight up, it is still yesterday." A light blinks there. "And someone has
   left a light on."
5. Up through the clouds; cities, storms, aircraft. "There are no stars here. Only cities."
6. The middle. "From everywhere on Earth, this is straight up." "From here, everywhere is down."
7. The ceiling becomes the ground, without the camera turning over. Night, sea, the beam
8. Look up the tower: Australia in the morning sun. "Straight up, it is already tomorrow."

Music: Otway flashes three times every 18 s, Albernaz once every 5 s. Three notes that never
resolve, all film long, until the far lighthouse gives the fourth.

## Facts

- Otway tower: -38.856762, 143.511926 (the coordinates in the old CLAUDE.md are 330 m off).
  White stone cone, 20 m, ground about 72 m, red gallery rail, white dome. Fl(3) W 18s
- Albernaz tower: 39.520007, -31.235751. Red lantern, tower 15 m, light 103 m up, behind a long
  low building with two chimneys. Fl W 5s
- Mapbox satellite is sharp to z18 at both; terrain-RGB to z15. Its Otway cliffs are smoothed to
  ramps, so both capes are sculpted by hand
- Sun over lat -23.4, lon -120 (start) to -160 (end): Otway +10 to +40, Flores -14 to -44

## Work

- [ ] Film path (log-altitude spline, logistic crossing), orientation in the hollow's own frame
- [ ] Terrain: z3-z18, worker, colours matched between zooms, exaggeration 1x near ground to 3x high
- [ ] Sculpted capes, lighthouses, buildings, beams
- [ ] Sea: FFT waves, surf along the shore
- [ ] Trees; birds, ships, aircraft and trails
- [ ] Weather that swirls; rain; sharper clouds up close
- [ ] Score and placed sound
- [ ] Phones, full recording test, interface
- [ ] Render the film, replace demo.mp4, update README and CLAUDE.md, delete this file

## Testing

Headless Chrome on the NVIDIA GPU:

    flatpak run --env=__NV_PRIME_RENDER_OFFLOAD=1 --env=__GLX_VENDOR_LIBRARY_NAME=nvidia \
      --env=__EGL_VENDOR_LIBRARY_FILENAMES=/usr/lib/x86_64-linux-gnu/GL/glvnd/egl_vendor.d/10_nvidia.json \
      com.google.Chrome --headless=new --remote-debugging-port=9333 --no-first-run \
      --user-data-dir=$HOME/.var/app/com.google.Chrome/cache/invearth-headless \
      --ignore-gpu-blocklist --use-angle=gl-egl about:blank

Leave out the three `--env` flags to test on the integrated Radeon (the slow case).

- Stills: `node tools/still.mjs <out-prefix> 1920x1080 28 place:3 'name={"lat":..,"lon":..,"alt":..}'`
  Needs `npx vite --port 5199 --strictPort`
- playwright-core is in `~/.npm/_npx/9833c18b2d85bc59/node_modules/`
- At most 2 render pages at once: 3 on the integrated GPU nearly used up the RAM
- Don't edit `src/` during a render; it reloads the pages
- Offline score: schedule notes as it goes with `OfflineAudioContext.suspend()`; queueing them all
  up front is far too slow
