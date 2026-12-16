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
- **Forza-style handling** — per-axle tire model with slip angles, friction-ellipse
  combined grip, load transfer, locked-wheel detection and engine torque curves
  through real gear ratios. Optional ABS, traction and stability control.
- **Cockpit view** — full interior (seats, dashboard, working steering wheel)
  with a driver's-eye camera. Plus chase, far and hood cameras.
- **Weather** — clear, overcast or rain: wet reflective roads, visible rain
  streaks, tire spray and reduced grip.
- **Photo mode** (F) — orbit/zoom the camera around the car with cinematic
  filters and auto-orbit.
- **Upgrades & tuning** — spend delivery cash on engine, tires, brakes,
  weight and aero levels per car; tune steering speed, brake bias, differential
  lock and downforce in the pause menu.

## Driving

| Key | Action |
| --- | --- |
| `W A S D` / arrows | Drive / steer |
| `Space` | Handbrake — drift |
| `C` | Chase → far → hood → cockpit camera |
| `F` | Photo mode (drag to orbit, scroll to zoom) |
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

Each has 10 paint colours and its own mass, weight distribution, drivetrain
(FWD/RWD/AWD), torque curve and gear speeds, simulated with a per-axle bicycle
tire model: slip angles in the wheel frame, friction-ellipse combined slip,
longitudinal load transfer, downforce, per-axle ABS/TC limits, handbrake rear
lock, engine braking and shift delays — body pitch & roll and independent
front/rear wheel spin all come out of the physics. Delivery routes are timed
against par with ⭐ medals and cash bonuses for fast runs.

## Settings (pause menu)

- Traffic density (0–20 cars)
- Graphics quality (pixel ratio + shadow resolution; High enables bloom)
- Day-cycle speed and one-click time-of-day presets (morning/noon/sunset/night)
- Weather: clear / overcast / rain (rain = wet roads, ~28% less grip)
- Driving aids: ABS, traction control, stability control (turn them off for
  wheelspin, lock-ups and proper spins)
- Tuning: steering speed, brake bias, differential lock, aero downforce
- Camera shake, sound, auto-start delivery runs

## Tech

- **Three.js** (WebGL) — ACES tone mapping, bloom post-processing on High,
  PCF soft shadows that follow the player, PMREM environment baked from the
  sky shader (sunsets tint the paintwork), skid-mark decals, instanced trees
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
src/main.js       Game loop, traffic AI, missions, HUD, cameras, weather, photo mode
src/physics.js    Vehicle dynamics (tire model, powertrain) + skid marks
src/world.js      City generation: roads, buildings, parks, lamps, skyline
src/car.js        Car catalogue + procedural car/interior model builder
src/audio.js      WebAudio engine/skid/crash synthesis
src/style.css     All UI styling
```

## Roadmap ideas

- More districts, circuit/sprint race events with leaderboards, police
  pursuits, fuel/charging, gamepad support, replay mode.
