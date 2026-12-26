# To finish the film

The film is done, and its final render in 4K is on its way: 80 of 231 seconds are there, and checked. What's left:

1. `bash render/resume.sh` goes on where it was stopped, and can be stopped again at any time. About 12 minutes for each
   of the 19 pieces left, so a bit under four hours. (`render/` isn't in the repository: this only works on David's computer)
2. Look at the rest: `bash render/joins.sh` for the joins between the pieces, and with your own eyes from 80 s on
3. `cp render/demo.mp4 demo.mp4` (1080p, about 85 MB; GitHub takes no more than 100). Until then `demo.mp4` is still the old
   film, and the README promises more than there is
4. Delete this file, `render/code` and `render/work`, and commit
5. Ask David whether to merge `inside-out` into `master` and push. That deploys the site. The README's link to it shows the
   old version until then, and links to the page have no preview picture

Not tested since towns got their roofs and landmarks (aeb25c1), except that the film looks the same and the published build
starts, plays and flies: how fast it runs and starts on the NVIDIA card, levels 0 and 1 in towns, phones, Firefox.

Landmarks and bridges for flying around are set aside on the branch `landmarks`, see `wip/NOTES.md` there.

## When looking at the rest of the film

Known, and left alone: a lime-green spot where the beam hits grass (176-178 s), a faint straight seam in north-west Victoria
(13-15 s), spray that's slightly regular, pale rectangles in the lagoon of Lagos, slopes in high country up to 1.45 times too
steep. As good as they get, so don't touch them: 33-46, 60-74, 104-112, 134-150, 164-171 and 187-207 s, the first
lighthouse's star at the very end, and the words.

The pieces were made with 65b4765, which `render/code` holds. Later code draws the same film: at 8 moments compared, no more
than a few dozen pixels differ.

## To compare with, at 1080p and level 2 on the NVIDIA card, before towns changed

The film with sound: 16.7 ms a frame, none over 40 ms. A first visit is ready after 6.4 s, with nothing in the cache. Going
somewhere takes 2.4 to 4.3 s in the dark. Recording runs at 57 frames a second, at 720p at 59.

## Known in free flight, and left alone

- Things jump once an hour (`time % 3600`), and the flat map moves on every 300 km
- At levels 0 and 1 woods look a little like green pebbles. Bare slopes have dotted lines from 2 m off
- Boats in marinas are white water, Stockholm has white quays, parts of the Sahara are green
- Venice stands on a ragged white cliff. St Peter's has a tower with windows for a dome, Versailles is too low, the cathedral
  of Puebla and the Château Frontenac look like offices, the foot of Ostankino's tower is a fat cylinder

## To tell David at the end

- `spec.md` still describes the first version
- For a player in the README, as it once had: drag the film into it in GitHub's own editor
- `recorder.js` was rewritten, and the two maps of clouds retouched. The originals:
  `git show 7e9aa88:public/textures/earth_clouds.jpg`, and `earth_clouds_small.jpg`
