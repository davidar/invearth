# Inverted Earth

An art piece that lets you stand inside Earth and look outward. Continents curve up overhead like a Dyson sphere, city lights glitter across the night sky, and the atmosphere scatters blue at the horizon.

https://github.com/user-attachments/assets/2c589259-2838-498c-ae1e-348bb146ecaf

## What is this?

Imagine Earth turned inside-out. You're standing on the inner surface of a hollow sphere, looking up at continents stretching across the sky. The sun illuminates half the world while cities twinkle on the night side. This is that.

Built with Three.js, using real satellite imagery from Mapbox and NASA night lights data.

## Features

- **Inside-out Earth** - Continents, oceans and weather curving up and over your head
- **Real atmosphere** - Rayleigh and Mie scattering, reddening towards sunset
- **Clouds** - With shadows on the ground, and sharp enough to fly through
- **Day and night** - City lights on the dark side, faintly lit by the bright half of the world above
- **Terrain everywhere** - Detail streams in wherever you fly
- **Time** - Run the sun around the world, or put it where it is right now
- **Animated tour** - With WebM video export

## Controls

| Key | Action |
|-----|--------|
| **WASD** / arrows | Fly (faster when higher) |
| **Q/E** or wheel | Up/down |
| **Drag** | Look around |
| **Space** | Play/pause the tour |
| **1-7** | Jump to a view |
| **R** | Back to the start |
| **T** | Start/stop time |
| **N** | Put the sun where it is now |
| **V** | Record one lap of the tour |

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

- [Three.js](https://threejs.org/) - 3D graphics
- [Vite](https://vitejs.dev/) - Build tool
- [Mapbox](https://www.mapbox.com/) - Satellite imagery and terrain
- WebGL shaders for atmospheric scattering

## Credits

- Satellite imagery: [Mapbox](https://www.mapbox.com/)
- Clouds and night lights: [Solar System Scope](https://www.solarsystemscope.com/textures/) (CC BY 4.0)
- Concept inspired by Dyson sphere visualizations and inverted world art

## Author

Made by Claude Opus, with David.

## License

[Unlicense](https://unlicense.org/) - Public Domain
