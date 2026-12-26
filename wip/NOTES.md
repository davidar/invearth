# Set aside on 26 December 2026, unfinished

For flying around only: the film doesn't pass any of it. The branch builds on `inside-out`.

- `src/lib/monuments-europe.js`: Eiffel Tower, Big Ben, Palace of Westminster, London Eye, the Shard, St Paul's, Arc de
  Triomphe, Notre-Dame (the last ones may be half done), and pieces of Sacré-Cœur
- `src/lib/monuments-world.js`: Sydney Opera House, Statue of Liberty, Christ the Redeemer (half done)
- `src/lib/bridges.js`: Brooklyn Bridge (half done) besides the two that are in use
- `*.diff` here: what these need in `builder.js`, `props.js`, `famous.js` and `level.js`, and, from Europe, how to keep
  bushes from growing through landmarks (`plants.js`, `city.js`, `landmarks.js`; that one was cut from an older version).
  None of it is merged. To use a list, apply its patches and add it to `FAMOUS` in `famous.js`
- `src/lib/spans.js`, `src/lib/crossings.js`: plain bridges for every road over water, made by rule from the map. They
  build, and have never been drawn. `landmark-worker.js` already takes `{ key, tile }`, `landmarks.js` doesn't send it yet
- `src/lib/rivers.js`: the water code out of `tile-worker.js`. Tiles come out the same as before, bit by bit, except that
  from zoom 14 on there's water under bridges

Next, for the plain bridges:
1. Heights in `crossings.js` have to come from `watered()`, `settled()` and `bedded()` at zoom 15, not from the bare
   elevation data, which put the Seine anywhere between 24 and 44 m
2. Lines on different layers mustn't share a deck (Porto has two above each other), and gaps of up to 7.5 m between road
   and pavement belong to one bridge (Pont Neuf)
3. `landmarks.js`: marks for zoom 14 tiles within 3.5, 5, 7 or 9 km by level, only when exploring; far off only the
   great ones
4. Before building more landmarks by hand, look for ready-made models with a free licence
