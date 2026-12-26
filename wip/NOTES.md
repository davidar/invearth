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
5. How high a bridge's ends are: go by the lower ones of the bare heights 5 to 35 m behind them, for buildings are lumps in the
   data. The ground as drawn is level with the water for some 18 m from the shore (`embank()`), so the deck has to go on
   over land until the ground meets it
6. A bridge longer than a tile is drawn in pieces, by tiles that each know only part of it. So nothing about it may then depend
   on its length or its middle (`chance()`, `pitch`, `thick`), and its deck is level except within 130 m of its ends
7. A famous bridge's `deck` and `wide` are the strip on the photograph, which leans away from where the bridge is: that's
   what has to become water. Other lines within `wide` / 2 + 10 m of it belong to it

Poses to look from, with `node tools/still.mjs`:

    gg-side={"lat":37.8199,"lon":-122.4950,"above":0.15,"heading":90,"pitch":-2,"sun":[15,-170],"bend":1}
    gg-night={"lat":37.807972,"lon":-122.484949,"alt":0.06,"heading":31.1,"pitch":1.5,"sun":[-15,63],"bend":1}
    syd-side={"lat":-33.859365,"lon":151.217235,"alt":0.09,"heading":322.4,"pitch":-1.6,"sun":[-10,95],"bend":1}
    syd-night={"lat":-33.850521,"lon":151.214339,"alt":0.03,"heading":245.3,"pitch":5.3,"sun":[-15,-14],"bend":1}
    paris={"lat":48.856,"lon":2.345,"above":0.2,"heading":290,"pitch":-16,"sun":[10,30],"bend":1}

What towns can't get right by rule: Saint Basil's, the Atomium, the dome of St Peter's, the arch of the Gateway of India, the
petals of the Lotus Temple, Versailles, and the ground under Venice (an entry with only `level`, 2300 m round at 1.6 m, might do).
More pyramids (lat, lon, metres along a side, high): Red 29.8086, 31.2062, 214 x 208, 104. Bent 29.7903, 31.2092, 189 wide up to
47 m, then steeper, 105. Luxor in Las Vegas 36.0955, -115.1761, 185, 111. Memphis 35.1556, -90.0519, 170, 91. Two of the
queens' lie 57 m west of 29.9785, 31.1368: one 41 m north, 44 x 44, one 69 m south, 46 x 48, each 30 m high.
