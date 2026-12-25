# Inverted Earth

An art piece about turning the world inside out.

You begin above the Earth as you know it, and come down to a lighthouse on the southern coast of Australia. Then the horizon lifts. Australia climbs into the sky, Asia follows with its cities lit, and the planet closes over your head.

[Watch the film](demo.mp4) (2 minutes), or run it and fly.

## Features

- **A world that bends** - One slider takes the Earth from round, to flat, to inside out, while you stand on it
- **Real geography** - Satellite imagery and terrain for the whole planet, streamed as you fly
- **Real light** - Scattering, sunsets, light shafts and mountain shadows, with the sun where it should be
- **Weather** - Clouds you can fly through nearby, and weather systems hanging overhead
- **Night** - City lights, aurora around the poles, lightning in the storms
- **Water** - A sea that reflects the continents above it
- **A film and a score** - Both generated live in the browser

## Controls

| Key | Action |
|-----|--------|
| **Drag** | Look around |
| **WASD** / arrows | Fly (faster when higher) |
| **Q/E** or wheel | Up/down |
| **B** | Turn the world inside out, or back |
| **[ ]** | Bend it by hand |
| **1-9** | Places |
| **T** / **N** | Run time / put the sun where it is now |
| **F** | Play the film (**Space** pauses, **Esc** leaves) |
| **P** / **V** | Photo / record the film |
| **M** / **H** | Mute / hide the interface |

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
- [Mapbox](https://www.mapbox.com/) satellite imagery and terrain
- Web Audio

## Credits

- Satellite imagery: [Mapbox](https://www.mapbox.com/)
- Clouds and night lights: [Solar System Scope](https://www.solarsystemscope.com/textures/) (CC BY 4.0)
- Concept inspired by Dyson sphere visualizations and inverted world art

## Author

Made by Claude Opus, with David.

## License

[Unlicense](https://unlicense.org/) - Public Domain
