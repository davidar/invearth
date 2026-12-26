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
