# Next round

State: the bendable-world rebuild is committed on `inside-out` (729833c), not pushed.
Pushing `master` deploys the site, so don't without David's say-so.

David wants this taken as far as it can go, with full creative freedom (rewrites, agents and
new tools are fine; ask if software needs installing). Take time over it. Judge the result in
motion, not only in stills, and redo what is merely good enough.

## In order

1. **One unbroken flight.** After the bend the film is a slideshow of fades. Replace it: from the
   lighthouse, up through the clouds, across the hollow middle, down to the far side, where up
   has become down. The shot only this world can give.
2. **The lighthouse.** The film lands at one you can't see. Model it, with its beam sweeping at
   night. Cape Otway Lighthouse: -38.8539766, 143.5105863.
3. **Ground close up.** Below about 2 km it's a stretched photo. Trees, rock and snow detail,
   surf on the beaches.
4. **Life, for scale.** Ships with wakes, aircraft trails curving up the sky, birds.
5. **Weather that moves.** Clouds come from one still image. Make systems swirl and evolve; rain
   under storms.
6. **A composed score.** A theme that arrives when the world closes; surf, wind and late thunder
   placed in space. (Claude can't hear it: check levels and spectrum, ask David about the rest.)
7. **Loose ends.** Square of different-coloured Mapbox imagery during the descent; nearest clouds
   are soft; phones untested; `V` recording only tested to start, never a full take.

Then re-render the film, replace `demo.mp4`, update README and CLAUDE.md, delete this file.

## Testing

Headless Chrome on the NVIDIA GPU:

    flatpak run --env=__NV_PRIME_RENDER_OFFLOAD=1 --env=__GLX_VENDOR_LIBRARY_NAME=nvidia \
      --env=__EGL_VENDOR_LIBRARY_FILENAMES=/usr/lib/x86_64-linux-gnu/GL/glvnd/egl_vendor.d/10_nvidia.json \
      com.google.Chrome --headless=new --remote-debugging-port=9333 --no-first-run \
      --user-data-dir=$HOME/.var/app/com.google.Chrome/cache/invearth-headless \
      --ignore-gpu-blocklist --use-angle=gl-egl about:blank

Leave out the three `--env` flags to test on the integrated Radeon (the slow case).

- Stills: `node tools/still.mjs <out-prefix> 1920x1080 28 place:3 'name={"lat":..,"lon":..,"alt":..}'`
  (a number is a film time in seconds). Needs `npm run dev` on port 5199:
  `npx vite --port 5199 --strictPort`
- Film: `tools/render-film.mjs`. Its list of stretches and joins is tied to the current shots
- playwright-core is in `~/.npm/_npx/9833c18b2d85bc59/node_modules/`
- At most 2 render pages at once: 3 on the integrated GPU nearly used up the RAM
- Don't edit `src/` during a render; it reloads the pages
- Offline score: schedule notes as it goes with `OfflineAudioContext.suspend()`; queueing them all
  up front is far too slow
