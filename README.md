# Meridian — Open World Driving

A realistic open-world driving game that runs entirely in the browser. Cruise a
procedurally-built city with live traffic, pedestrians, a full day/night cycle,
delivery missions, crash damage and four very different cars — no assets, no
build step beyond serving static files, everything is generated in code.

![Three.js](https://img.shields.io/badge/3D-Three.js-black) ![License](https://img.shields.io/badge/license-MIT-green)

## Play

```bash
npm install
npm run dev        # http://localhost:5173
```

Production build:

```bash
npm run build      # outputs dist/
npm run preview    # preview the production build
```

## The city

- **~600 × 600 m generated city** — 9×9 road grid, 64 blocks of towers, parks
  and parking lots, sidewalks, crosswalks, lane markings painted onto a
  2048² ground texture, street lamps, traffic lights, trees and a mountain
  skyline on the horizon.
- **Living streets** — traffic cars drive the lane network, turn at
  intersections, brake for obstacles and honk if you block them. Pedestrians
  stroll the sidewalks (and dive out of your way). Parked cars line the lots.
- **Day/night cycle** — the sun arcs across a gradient sky with dawn/dusk
  colours; at night windows light up, street lamps glow, stars come out and
  your headlights (real spotlights + light cones) cut through the dark.
- **Damage model** — hits cost speed and bodywork. Too much damage and the
  engine smokes… then catches fire. Repair at any orange **AUTO REPAIR** bay.

## Driving

| Key | Action |
| --- | --- |
| `W A S D` / arrows | Drive / steer |
| `Space` | Handbrake — drift |
| `C` | Chase → far → hood camera |
| `L` | Headlights (auto at night) |
| `H` | Horn |
| `R` | Reset car to nearest road |
| `Enter` | Accept a delivery run |
| `Tab` | Full city map |
| `M` | Mute |
| `Esc` / `P` | Pause & settings |

On touch devices, on-screen steering buttons and pedals appear automatically.

### Gameplay

Follow the **green beacon** to complete delivery stops against the clock and
earn cash, with a route bonus for finishing all three stops. Spend cash on
repairs; reckless driving near pedestrians earns a fine. Progress (cash, car,
settings) is saved to `localStorage`.

### Cars (Garage)

Four procedural cars with distinct handling, speed and bodywork:

- **VHR Swiftline** — nimble hatch, forgiving for beginners
- **KTW Aurora GT** — executive sedan, strong and stable
- **Spectre RS** — low sports coupé, huge top end, loves to drift
- **Titan BRX** — tall muscle SUV, tough and planted

Each has 10 paint colours and its own acceleration / braking / grip / steering
character, simulated with a simple bicycle-style arcade model: speed-sensitive
steering, velocity decomposed into forward/lateral components, grip vs.
handbrake drift, body pitch & roll, spinning/steering wheels and gear/RPM
simulation for the dashboard.

## Settings (pause menu)

- Traffic density (0–20 cars)
- Graphics quality (pixel ratio + shadow resolution)
- Day-cycle speed and one-click time-of-day presets (morning/noon/sunset/night)
- Camera shake, sound, auto-start delivery runs

## Tech

- **Three.js** (WebGL) — ACES tone mapping, PCF soft shadows that follow the
  player, PMREM room environment for car paint reflections, instanced trees
  and lamps, custom shaders for the sky dome and particles.
- **Procedural everything** — canvas-generated road/facade/minimap textures
  with lit-window emissive maps, cars modelled from code (clearcoat paint,
  glasshouses, brake-light materials), pedestrians with walk cycles.
- **Procedural audio** (WebAudio) — RPM-tracking engine, tyre skid, wind,
  horn, crashes and UI chimes. No audio files.
- **Vite** for development and bundling.

## Project structure

```
index.html        HUD, menus and panels markup
src/main.js       Game loop, player physics, traffic AI, missions, HUD, cameras
src/world.js      City generation: roads, buildings, parks, lamps, skyline
src/car.js        Car catalogue + procedural car model builder
src/audio.js      WebAudio engine/skid/crash synthesis
src/style.css     All UI styling
```

## Roadmap ideas

- Weather (rain, wet-road reflections), more districts, races, police,
  fuel/charging, photo mode, gamepad support.
