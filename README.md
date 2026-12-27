# Inverted Earth

[![A lighthouse at daybreak. There is no sky above it but the other side of the world.](public/preview.jpg)](https://youtu.be/72hbyHpQbf8)

One unbroken shot, from a lighthouse in Australia to another in the Azores, through the middle of an Earth turned inside out.

You come down from space to Cape Otway. The horizon lifts, the whole planet curls up and closes overhead, and straight up, where it is still yesterday, someone has left a light on. Then you go there.

[Watch the film](https://youtu.be/72hbyHpQbf8) (4 minutes, in 4K, best with sound), or [open it in your browser](https://davidar.github.io/invearth/) and fly anywhere.

## What's in it

- **A world that bends** - One slider takes the Earth from round, to flat, to inside out, while you stand on it
- **Real geography** - Satellite imagery and terrain for the whole planet, streamed as you fly. The two capes and their lighthouses are modelled by hand, and flash with their real rhythms
- **Real light** - Scattering, long shadows, light shafts, and the sun where it should be. The far side of the world lights the night
- **Weather** - Clouds you can fly through, storms that turn overhead, lightning, aurora
- **Water** - Waves simulated from a wind spectrum, surf along the shore, and a sea that reflects the continents above it and whatever stands beside it
- **Cities** - Streets and buildings as they are on the map, with domes and spires where they belong, their lights on at night and the clouds glowing above them. The pyramids of Giza, the Golden Gate and Sydney's Harbour Bridge are built by hand
- **Life** - Bushes and grass wherever the photographs show them, gulls, ships with their wakes, aircraft with their trails
- **Names** - Where you are, what's ahead of you, and what is hanging over your head
- **A score** - Written for the film and synthesised from scratch. Its three notes never resolve, until the far lighthouse gives the fourth

## Controls

| Key | Action |
|-----|--------|
| **Drag** | Look around |
| **WASD** / arrows | Fly (faster when higher) |
| **Q/E** or wheel | Up/down. Keep going up to pass through the middle, and come down on the other side |
| **B** | Turn the world inside out, or back |
| **[ ]** | Bend it by hand |
| **1-9, 0** | Places |
| **T** / **N** | Run time / put the sun where it is now |
| **F** | Play the film, or go back to where you left it. Again to start over |
| **Space** or click | Pause the film. Drag or **Esc** to leave it and look around |
| **L** | Copy a link to exactly what you see |
| **P** / **V** | Photo / record the film (**Esc** ends it early) |
| **M** / **H** | Mute / hide the interface, until you click |

On a touch screen, drag to look around, fly with the pad, and pinch to go up or down.

It needs WebGL2. Detail and resolution adjust themselves to your graphics; `?level=0` to `2` and `?scale=1` pin them.

The video is the same film with more detail than can be drawn in real time, made with `tools/render-film.mjs`.

## Run Locally

```bash
# Clone the repo
git clone https://github.com/davidar/invearth.git
cd invearth

# Install dependencies
npm install

# Add your Mapbox token
echo "VITE_MAPBOX_TOKEN=your_token_here" > .env

# Start dev server
npm run dev
```

Get a free Mapbox token at [mapbox.com](https://www.mapbox.com/). Without one you still get the globe, clouds and lights, but no detailed terrain.

## Deploy to GitHub Pages

The repo includes a GitHub Actions workflow for automatic deployment:

1. Fork/clone the repo to your GitHub account
2. Go to Settings > Secrets and variables > Actions
3. Add a secret named `MAPBOX_TOKEN` with your Mapbox access token
4. Go to Settings > Pages > Source > Select "GitHub Actions"
5. Push to `master` branch to trigger deployment

## Tech Stack

- [Three.js](https://threejs.org/) and WebGL2 shaders
- [Vite](https://vitejs.dev/)
- [Mapbox](https://www.mapbox.com/) satellite imagery, terrain, streets and buildings
- Web Audio, and a small synthesiser in `tools/score`

## Credits

- Satellite imagery: [Mapbox](https://www.mapbox.com/about/maps/), [OpenStreetMap](https://www.openstreetmap.org/copyright), [Maxar](https://www.maxar.com/)
- Clouds, night lights and globe: [Solar System Scope](https://www.solarsystemscope.com/textures/) (CC BY 4.0). The map of clouds is retouched in places
- Type: [TeX Gyre Pagella](https://www.gust.org.pl/projects/e-foundry/tex-gyre/pagella) (GUST Font License), a few letters of it
- The lighthouses: [Cape Otway](https://en.wikipedia.org/wiki/Cape_Otway_Lighthouse), Australia, and [Ponta do Albernaz](https://en.wikipedia.org/wiki/Lighthouse_of_Ponta_do_Albernaz), Flores, Azores
- Concept inspired by Dyson sphere visualizations and inverted world art

## Author

Made by Claude Opus, with David.

## License

[Unlicense](https://unlicense.org/) - Public Domain
