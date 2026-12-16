import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildCar, randomTrafficSpec, CARS_DB, PAINT_COLORS } from './car.js';
import { createWorld, createSky, ROAD_COORDS, CITY_HALF, CELL, LANE_OFF } from './world.js';
import { GameAudio } from './audio.js';
import { stepVehicle, makeDriveState, SkidMarks } from './physics.js';
import './style.css';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const fmtMoney = (n) => '$' + Math.round(n).toLocaleString('en-US');
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
function angleLerp(a, b, t) { return a + wrapAngle(b - a) * t; }

// ------------------------------------------------------------------- save
const SAVE_KEY = 'meridian-drive-save-v1';
const save = {
  cash: 500,
  carId: 'swiftline',
  colorIdx: 0,
  timeOfDay: 15.66,
  settings: { traffic: 12, quality: 'high', timeSpeed: 0.25, shake: true, sound: true, autoMission: true, abs: true, tc: true, sc: true, weather: 'clear' },
  upgrades: { engine: 0, tires: 0, brakes: 0, weight: 0, aero: 0 },
  tuning: { steer: 1, brakeBias: 60, diff: 50, aero: 1 },
};
try {
  const raw = localStorage.getItem(SAVE_KEY);
  if (raw) {
    const parsed = JSON.parse(raw);
    Object.assign(save, parsed);
    save.settings = { ...save.settings, ...(parsed.settings || {}) };
    save.upgrades = { engine: 0, tires: 0, brakes: 0, weight: 0, aero: 0, ...(parsed.upgrades || {}) };
    save.tuning = { steer: 1, brakeBias: 60, diff: 50, aero: 1, ...(parsed.tuning || {}) };
  }
} catch (e) { /* fresh start */ }
if (!CARS_DB.some((c) => c.id === save.carId)) save.carId = 'swiftline';
save.colorIdx = clamp(save.colorIdx | 0, 0, PAINT_COLORS.length - 1);
function persist() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* ignore */ }
}

// ------------------------------------------------------------------- renderer / scene
const app = $('app');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xbfe0f5, 140, 1150);

const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.1, 6000);
camera.position.set(-160, 12, 170);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.38, 0.55, 0.85);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());
let useBloom = save.settings.quality === 'high';

// Dynamic environment reflections baked from the sky itself (sunset tints the paintwork, etc.)
const pmrem = new THREE.PMREMGenerator(renderer);
let _envScene = null;
let lastEnvHour = -99, lastEnvWeather = '', lastEnvRealMs = 0;
function refreshEnvironment() {
  if (!_envScene) {
    _envScene = new THREE.Scene();
    _envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), sky.material));
  }
  const tex = pmrem.fromScene(_envScene, 0.04).texture;
  if (scene.environment) scene.environment.dispose();
  scene.environment = tex;
  lastEnvHour = save.timeOfDay;
  lastEnvWeather = save.settings.weather;
  lastEnvRealMs = performance.now();
}

const sky = createSky();
scene.add(sky.mesh);
refreshEnvironment();

const hemi = new THREE.HemisphereLight(0xbcd9ff, 0x5d6b4a, 0.7);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xffffff, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -180; sun.shadow.camera.right = 180;
sun.shadow.camera.top = 180; sun.shadow.camera.bottom = -180;
sun.shadow.camera.near = 10; sun.shadow.camera.far = 800;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.6;
scene.add(sun, sun.target);

const world = createWorld(scene);
const skidMarks = new SkidMarks(scene);
const audio = new GameAudio();
audio.muted = !save.settings.sound;

// soft round sprite texture for glows / particles
function makeGlowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  return t;
}
const glowTex = makeGlowTexture();

function makeRainTexture() {
  const c = document.createElement('canvas'); c.width = 16; c.height = 64;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.85)');
  g.addColorStop(1, 'rgba(255,255,255,0.25)');
  x.fillStyle = g; x.fillRect(6, 0, 4, 64);
  return new THREE.CanvasTexture(c);
}
const RAIN_N = 900;
const rainPos = new Float32Array(RAIN_N * 3);
for (let i = 0; i < RAIN_N; i++) {
  rainPos[i * 3] = -184 + rand(-45, 45);
  rainPos[i * 3 + 1] = rand(0, 45);
  rainPos[i * 3 + 2] = 72 + rand(-45, 45);
}
const rainGeo = new THREE.BufferGeometry();
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
const rainPoints = new THREE.Points(rainGeo, new THREE.PointsMaterial({
  size: 0.55, map: makeRainTexture(), transparent: true, opacity: 0.5, color: 0xa9c4de,
  depthWrite: false, sizeAttenuation: true,
}));
rainPoints.visible = false;
rainPoints.frustumCulled = false;
scene.add(rainPoints);
function updateRain(dt) {
  const raining = save.settings.weather === 'rain';
  rainPoints.visible = raining;
  if (!raining || dt <= 0) return;
  const p = player.group.position;
  const fall = (26 + Math.abs(player.vel.z) * 0.12) * dt;
  for (let i = 0; i < RAIN_N; i++) {
    const j = i * 3;
    rainPos[j + 1] -= fall;
    rainPos[j] += dt * 2.2;
    if (rainPos[j + 1] < 0 || Math.abs(rainPos[j] - p.x) > 48 || Math.abs(rainPos[j + 2] - p.z) > 48) {
      rainPos[j] = p.x + rand(-45, 45);
      rainPos[j + 1] = 38 + rand(0, 8);
      rainPos[j + 2] = p.z + rand(-45, 45);
    }
  }
  rainGeo.attributes.position.needsUpdate = true;
}

// ------------------------------------------------------------------- particle system (points shader)
class ParticlePool {
  constructor(capacity, blending) {
    this.cap = capacity;
    this.pos = new Float32Array(capacity * 3);
    this.col = new Float32Array(capacity * 3);
    this.sizeA = new Float32Array(capacity);
    this.alphaA = new Float32Array(capacity);
    this.vel = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.grow = new Float32Array(capacity);
    this.baseSize = new Float32Array(capacity);
    this.baseAlpha = new Float32Array(capacity);
    this.head = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizeA, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphaA, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending,
      vertexShader: `
        attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
        varying float vA; varying vec3 vC;
        void main() {
          vA = aAlpha; vC = aColor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * (760.0 / max(1.0, -mv.z));
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying float vA; varying vec3 vC;
        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv) * 2.0;
          float a = smoothstep(1.0, 0.15, d) * vA;
          if (a < 0.004) discard;
          gl_FragColor = vec4(vC, a);
        }`,
    });
    this.mesh = new THREE.Points(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    scene.add(this.mesh);
  }
  spawn(px, py, pz, vx, vy, vz, life, size, color, alpha = 1, grow = 0) {
    const i = this.head; this.head = (this.head + 1) % this.cap;
    this.pos.set([px, py, pz], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.col.set([color.r, color.g, color.b], i * 3);
    this.life[i] = life; this.maxLife[i] = life;
    this.baseSize[i] = size; this.baseAlpha[i] = alpha; this.grow[i] = grow;
    this.sizeA[i] = size; this.alphaA[i] = alpha;
  }
  update(dt) {
    for (let i = 0; i < this.cap; i++) {
      if (this.life[i] <= 0) { this.alphaA[i] = 0; continue; }
      this.life[i] -= dt;
      const j = i * 3;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      const f = Math.max(0, this.life[i] / this.maxLife[i]);
      this.alphaA[i] = this.baseAlpha[i] * Math.min(1, f * 2.2);
      this.sizeA[i] = this.baseSize[i] * (1 + this.grow[i] * (1 - f));
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.aColor.needsUpdate = true;
    this.mesh.geometry.attributes.aSize.needsUpdate = true;
    this.mesh.geometry.attributes.aAlpha.needsUpdate = true;
  }
}
const smokePool = new ParticlePool(260, THREE.NormalBlending);
const sparkPool = new ParticlePool(320, THREE.AdditiveBlending);
const C_SMOKE = new THREE.Color(0x555a60), C_SMOKE_DARK = new THREE.Color(0x2c2e30);
const C_FIRE = new THREE.Color(0xff7a26), C_SPARK = new THREE.Color(0xffc266), C_CASH = new THREE.Color(0x5dff8f);
const C_TIRE_SMOKE = new THREE.Color(0x9aa0a3), C_SPRAY = new THREE.Color(0xa8bfd4);

function burstSparks(at, n = 16, col = C_SPARK) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, up = rand(0.5, 3.2), sp = rand(1.5, 6);
    sparkPool.spawn(at.x, at.y + rand(0, 0.7), at.z,
      Math.cos(a) * sp, up, Math.sin(a) * sp,
      rand(0.2, 0.55), rand(0.05, 0.13), col, 1, 0.2);
  }
}

// ------------------------------------------------------------------- player car
const SPAWN = { x: -184, z: 72 + LANE_OFF, heading: Math.PI / 2 }; // eastbound on road z=72
const player = {
  group: new THREE.Group(),       // position + heading
  tilt: new THREE.Group(),        // body pitch/roll
  model: null,
  spec: null,
  heading: SPAWN.heading,
  drive: makeDriveState(),
  vel: new THREE.Vector3(),
  steer: 0,
  damage: 0,
  wheelSpin: 0,
  rpm: 0.15,
  gear: 1,
  vf: 0, vl: 0,
  lightsOn: false,
  spots: [],
  cones: [],
  glowSprite: null,
  smokeAcc: 0,
  crashCooldown: 0,
};
scene.add(player.group);
player.group.add(player.tilt);

function disposeCar(group) {
  group.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.isMesh && o.material && o.material.userData && o.material.userData.owned) o.material.dispose();
  });
}

function getEffectiveSpec(base) {
  const s = { ...base, gearSpeeds: [...base.gearSpeeds] };
  const up = save.upgrades;
  s.powerKw *= 1 + 0.07 * up.engine;
  s.torque *= 1 + 0.05 * up.engine;
  s.mu *= 1 + 0.035 * up.tires;
  s.tireW = 1 + 0.06 * up.tires;
  s.brake *= 1 + 0.06 * up.brakes;
  s.mass *= 1 - 0.025 * up.weight;
  s.cgHeight *= 1 - 0.015 * up.weight;
  s.aeroDown *= 1 + 0.18 * up.aero;
  s.CdA *= 1 + 0.012 * up.aero;
  s.topSpeed = base.topSpeed * (1 + 0.012 * up.engine - 0.004 * up.aero);
  if (up.aero >= 3) s.spoiler = true;
  return s;
}

function buildPlayerCar() {
  const spec = getEffectiveSpec(CARS_DB.find((c) => c.id === save.carId) || CARS_DB[0]);
  const colorHex = PAINT_COLORS[save.colorIdx].hex;
  if (player.model) { player.tilt.remove(player.model); disposeCar(player.model); }
  const model = buildCar(spec, colorHex);
  model.userData.headMat.userData.owned = true;
  model.userData.tailMat.userData.owned = true;
  model.userData.paintMat.userData.owned = true;
  player.tilt.add(model);
  player.model = model;
  player.spec = spec;
  player.spots = [];
  player.cones = [];

  // real headlights (spotlights) + fake volumetric cones + glow sprite
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xffdf9a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  const coneGeo = new THREE.ConeGeometry(2.7, 12, 18, 1, true);
  coneGeo.rotateX(-Math.PI / 2);
  coneGeo.translate(0, 0, 6);
  for (const hp of model.userData.headlightLocalPos) {
    const spot = new THREE.SpotLight(0xffe2ae, 0, 85, 0.5, 0.55, 1.35);
    spot.position.copy(hp);
    const tgt = new THREE.Object3D();
    tgt.position.set(hp.x * 1.35, 0.1, hp.z + 24);
    model.add(tgt);
    spot.target = tgt;
    model.add(spot);
    player.spots.push(spot);

    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.copy(hp);
    cone.rotation.x = 0.07;
    cone.renderOrder = 15;
    model.add(cone);
    player.cones.push(cone);
  }
  const glowMat = new THREE.SpriteMaterial({
    map: glowTex, color: 0xffe9b8, transparent: true, opacity: 0.5,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
  const glow = new THREE.Sprite(glowMat);
  glow.scale.set(3.4, 1.4, 1);
  glow.position.set(0, 0.72, spec.length / 2 + 0.3);
  model.add(glow);
  player.glowSprite = glow;

  player.group.position.y = 0;
  setHeadlights(player.lightsOn);
  updateMenuCarInfo();
  return model;
}

function placePlayerAtSpawn() {
  player.heading = SPAWN.heading;
  player.vel.set(0, 0, 0);
  player.group.position.set(SPAWN.x, 0, SPAWN.z);
  player.group.rotation.y = player.heading;
  player.steer = 0;
  player.damage = 0;
  player.drive = makeDriveState();
  for (const k of ['FL', 'FR', 'RL', 'RR']) skidMarks.reset(k);
}
let nightFactor = 0;
let weatherMuCurrent = save.settings.weather === 'rain' ? 0.72 : 1;
let currentWet = save.settings.weather === 'rain' ? 1 : 0;
player.group.position.set(SPAWN.x, 0, SPAWN.z);
buildPlayerCar();
player.group.rotation.y = player.heading;

// ------------------------------------------------------------------- traffic
const TRAFFIC_POOL = 20;
const DIRS4 = [
  { x: 1, z: 0 }, { x: 0, z: 1 }, { x: -1, z: 0 }, { x: 0, z: -1 },
]; // E, S, W, N (clockwise seen from above with +Z south)
function lanePoint(ix, iz, dir, along = 0) {
  const r = { x: -dir.z, z: dir.x };
  return new THREE.Vector3(
    ROAD_COORDS[ix] + r.x * LANE_OFF + dir.x * along,
    0,
    ROAD_COORDS[iz] + r.z * LANE_OFF + dir.z * along
  );
}
class TrafficCar {
  constructor() {
    this.spec = randomTrafficSpec(Math.random);
    this.color = pick(PAINT_COLORS).hex;
    this.group = buildCar(this.spec, this.color, { detail: false });
    this.heading = 0;
    this.speed = 0;
    this.cruise = rand(8.5, 13.5);
    this.wp = [];
    this.ix = 4; this.iz = 4;
    this.dir = { x: 1, z: 0 };
    this.queue = [];
    this.swerve = 0;
    this.honkCd = rand(2, 8);
    this.blockedTime = 0;
    scene.add(this.group);
    // headlight glow sprite (cheap night presence)
    const gm = new THREE.SpriteMaterial({
      map: glowTex, color: 0xffe9b8, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });
    this.glow = new THREE.Sprite(gm);
    this.glow.scale.set(2.6, 1.0, 1);
    this.glow.position.set(0, 0.75, this.spec.length / 2 + 0.2);
    this.group.add(this.glow);
    this.spawn(true);
  }
  spawn(anywhere = false) {
    const opts = [];
    for (let d = 0; d < 4; d++) {
      const dir = DIRS4[d];
      for (let ix = 0; ix < 9; ix++) for (let iz = 0; iz < 9; iz++) {
        const nix = ix + dir.x, niz = iz + dir.z;
        if (nix < 0 || nix > 8 || niz < 0 || niz > 8) continue;
        opts.push({ ix, iz, dir });
      }
    }
    let chosen = pick(opts);
    if (!anywhere) {
      // find an intersection a sensible distance from the player
      for (let tries = 0; tries < 30; tries++) {
        const c = pick(opts);
        const p = lanePoint(c.ix, c.iz, c.dir);
        const d = Math.hypot(p.x - player.group.position.x, p.z - player.group.position.z);
        if (d > 170 && d < 420) { chosen = c; break; }
      }
    }
    this.ix = chosen.ix; this.iz = chosen.iz; this.dir = chosen.dir;
    const p = lanePoint(this.ix, this.iz, this.dir, rand(-16, 14));
    this.group.position.copy(p);
    this.heading = Math.atan2(this.dir.x, this.dir.z);
    this.group.rotation.y = this.heading;
    this.speed = this.cruise * 0.7;
    this.queue = [];
    this.swerve = 0;
    this.planNext();
  }
  planNext() {
    if (this.queue.length) return;
    let nix = this.ix + this.dir.x, niz = this.iz + this.dir.z;
    if (nix < 0 || nix > 8 || niz < 0 || niz > 8) {
      // at the city edge intersection: turn around and head back
      this.dir = { x: -this.dir.x, z: -this.dir.z };
      nix = this.ix + this.dir.x; niz = this.iz + this.dir.z;
    }
    const cx = ROAD_COORDS[nix], cz = ROAD_COORDS[niz];
    const rc = { x: -this.dir.z, z: this.dir.x };
    const curIdx = DIRS4.findIndex((d) => d.x === this.dir.x && d.z === this.dir.z);
    const cands = [
      { d: this.dir, w: 0.52 },
      { d: DIRS4[(curIdx + 1) % 4], w: 0.24 },
      { d: DIRS4[(curIdx + 3) % 4], w: 0.24 },
    ].filter((c) => {
      const tx = nix + c.d.x, tz = niz + c.d.z;
      return tx >= 0 && tx <= 8 && tz >= 0 && tz <= 8;
    });
    let total = cands.reduce((s, c) => s + c.w, 0), roll = Math.random() * total, chosenD = cands[0].d;
    for (const c of cands) { roll -= c.w; if (roll <= 0) { chosenD = c.d; break; } }
    const rn = { x: -chosenD.z, z: chosenD.x };
    const centre = new THREE.Vector3(cx, 0, cz);
    const approach = centre.clone().add(new THREE.Vector3(rc.x * LANE_OFF - this.dir.x * 5, 0, rc.z * LANE_OFF - this.dir.z * 5));
    const corner = chosenD === this.dir
      ? centre.clone().add(new THREE.Vector3(rc.x * LANE_OFF, 0, rc.z * LANE_OFF))
      : centre.clone().add(new THREE.Vector3(rc.x * LANE_OFF + rn.x * LANE_OFF, 0, rc.z * LANE_OFF + rn.z * LANE_OFF));
    const exit = centre.clone().add(new THREE.Vector3(rn.x * LANE_OFF + chosenD.x * 24, 0, rn.z * LANE_OFF + chosenD.z * 24));
    this.queue.push(approach, corner, exit);
    this.pendingTurn = { nix, niz, dir: chosenD };
  }
  commitTurn() {
    if (!this.pendingTurn) return;
    this.ix = this.pendingTurn.nix;
    this.iz = this.pendingTurn.niz;
    this.dir = this.pendingTurn.dir;
    this.pendingTurn = null;
  }
  update(dt, active) {
    this.honkCd -= dt;
    if (!this.queue.length) this.planNext();
    const target = this.queue[0];
    if (!target) return;
    const pos = this.group.position;
    const dx = target.x - pos.x, dz = target.z - pos.z;
    const distT = Math.hypot(dx, dz);
    if (distT < (this.queue.length === 1 ? 6 : 3.4)) {
      this.queue.shift();
      if (!this.queue.length && this.pendingTurn) this.commitTurn();
      return;
    }
    const desired = Math.atan2(dx, dz);
    const diff = wrapAngle(desired - this.heading);
    const turnRate = 1.5;
    this.heading += clamp(diff, -turnRate * dt, turnRate * dt);
    this.group.rotation.y = this.heading;

    // obstacle avoidance (player + other traffic)
    let targetSpeed = this.cruise * clamp(Math.cos(diff), 0.3, 1);
    const fwd = { x: Math.sin(this.heading), z: Math.cos(this.heading) };
    const checkAhead = (ox, oz, oSpeed) => {
      const rx = ox - pos.x, rz = oz - pos.z;
      const ahead = rx * fwd.x + rz * fwd.z;
      if (ahead < 0 || ahead > 12) return;
      const lat = Math.abs(rx * fwd.z - rz * fwd.x);
      if (lat < 2.3) {
        if (ahead < 5.5) targetSpeed = 0;
        else targetSpeed = Math.min(targetSpeed, Math.max(0, oSpeed * 0.85 + (ahead - 5.5) * 0.4));
      }
    };
    checkAhead(player.group.position.x, player.group.position.z, player.vf);
    if (active) for (const o of active) {
      if (o === this) continue;
      checkAhead(o.group.position.x, o.group.position.z, o.speed);
    }
    if (targetSpeed === 0) this.blockedTime += dt; else this.blockedTime = 0;
    if (this.blockedTime > 2.2 && this.honkCd <= 0) {
      this.honkCd = rand(4, 9);
      const dP = Math.hypot(player.group.position.x - pos.x, player.group.position.z - pos.z);
      if (dP < 45) audio.horn();
    }
    const accel = targetSpeed > this.speed ? 3.2 : 7;
    const prevSpeed = this.speed;
    this.speed += clamp(targetSpeed - this.speed, -accel * dt, accel * dt);
    if (this.swerve > 0) { this.swerve -= dt; this.speed *= Math.exp(-1.2 * dt); }

    pos.x += fwd.x * this.speed * dt;
    pos.z += fwd.z * this.speed * dt;
    pos.y = 0;

    const ud = this.group.userData;
    const spin = this.speed * dt / (ud.wheelR || 0.34);
    for (const s of ud.spinGroups) s.rotation.x += spin;
    const steerVis = clamp(diff * 1.6, -0.5, 0.5);
    ud.steerGroups[0].rotation.y = steerVis;
    ud.steerGroups[1].rotation.y = steerVis;
    ud.tailMat.emissiveIntensity = (this.speed < prevSpeed - 0.5) ? 3.2 : 0.85;
  }
}
const trafficCars = [];
for (let i = 0; i < TRAFFIC_POOL; i++) trafficCars.push(new TrafficCar());
function activeTraffic() { return trafficCars.slice(0, save.settings.traffic); }
function applyTrafficVisibility() {
  trafficCars.forEach((c, i) => { c.group.visible = i < save.settings.traffic; });
}
applyTrafficVisibility();

// parked cars
const parkedCars = [];
{
  const spots = [...world.parkedSpots];
  // deterministic shuffle + take a subset
  const rng = mulberry32Safe(777);
  for (let i = spots.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [spots[i], spots[j]] = [spots[j], spots[i]]; }
  for (const s of spots.slice(0, 34)) {
    const spec = randomTrafficSpec(Math.random);
    const g = buildCar(spec, pick(PAINT_COLORS).hex, { detail: false });
    g.position.set(s.x, 0, s.z);
    g.rotation.y = s.heading;
    scene.add(g);
    parkedCars.push({ group: g, x: s.x, z: s.z, heading: s.heading, len: spec.length, wid: spec.width });
  }
}
function mulberry32Safe(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------- pedestrians
const PED_COLORS = [0xc0392b, 0x2471a3, 0x229954, 0xd4ac0d, 0x6c3483, 0xd35400, 0x2e4053, 0xb03a2e, 0x117a65, 0x808b96]
  .map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }));
const SKIN_MATS = [0xf1c27d, 0xe0ac69, 0x8d5524, 0xffdbac, 0xc68642]
  .map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 }));
const _pedGeos = {
  torso: new THREE.CylinderGeometry(0.15, 0.185, 0.62, 8),
  head: new THREE.SphereGeometry(0.13, 10, 8),
  leg: new THREE.BoxGeometry(0.11, 0.82, 0.13),
  legGeoT: null,
  arm: new THREE.BoxGeometry(0.08, 0.55, 0.09),
};
_pedGeos.legGeoT = _pedGeos.leg.clone(); _pedGeos.legGeoT.translate(0, -0.41, 0);
const _pedArmGeo = _pedGeos.arm.clone(); _pedArmGeo.translate(0, -0.26, 0);
const DARK_MAT = new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.95 });

const pedestrians = [];
function pedPerimeterPos(p) {
  const h = p.half, per = h * 8;
  let s = ((p.s % per) + per) % per;
  const seg = Math.floor(s / (h * 2));
  const t = (s % (h * 2)) - h;
  switch (seg) {
    case 0: return { x: p.cx + t, z: p.cz - h, hx: 1, hz: 0 };
    case 1: return { x: p.cx + h, z: p.cz + t, hx: 0, hz: 1 };
    case 2: return { x: p.cx - t, z: p.cz + h, hx: -1, hz: 0 };
    default: return { x: p.cx - h, z: p.cz - t, hx: 0, hz: -1 };
  }
}
for (let i = 0; i < 22; i++) {
  const circ = world.sidewalkPeds[Math.floor(Math.random() * world.sidewalkPeds.length)];
  const g = new THREE.Group();
  const legL = new THREE.Group(); legL.position.set(-0.09, 0.82, 0);
  const legR = new THREE.Group(); legR.position.set(0.09, 0.82, 0);
  const mLegL = new THREE.Mesh(_pedGeos.legGeoT, DARK_MAT); mLegL.castShadow = true;
  const mLegR = new THREE.Mesh(_pedGeos.legGeoT, DARK_MAT); mLegR.castShadow = true;
  legL.add(mLegL); legR.add(mLegR);
  const torso = new THREE.Mesh(_pedGeos.torso, pick(PED_COLORS));
  torso.position.y = 1.14; torso.castShadow = true;
  const head = new THREE.Mesh(_pedGeos.head, pick(SKIN_MATS));
  head.position.y = 1.62; head.castShadow = true;
  const armL = new THREE.Group(); armL.position.set(-0.24, 1.38, 0);
  const armR = new THREE.Group(); armR.position.set(0.24, 1.38, 0);
  const mArmL = new THREE.Mesh(_pedArmGeo, torso.material);
  const mArmR = new THREE.Mesh(_pedArmGeo, torso.material);
  armL.add(mArmL); armR.add(mArmR);
  g.add(legL, legR, torso, head, armL, armR);
  scene.add(g);
  pedestrians.push({
    group: g, legL, legR, armL, armR,
    cx: circ.cx, cz: circ.cz, half: circ.half,
    s: Math.random() * circ.half * 8,
    dir: Math.random() > 0.5 ? 1 : -1,
    speed: rand(1.05, 1.75),
    phase: Math.random() * 6,
    state: 'walk', fallT: 0,
  });
}
function updatePedestrians(dt) {
  const pp = player.group.position;
  for (const p of pedestrians) {
    if (p.state === 'fallen') {
      p.fallT -= dt;
      if (p.fallT <= 0) { p.state = 'walk'; p.group.rotation.set(0, p.group.rotation.y, 0); p.group.position.y = 0; }
      continue;
    }
    const posNow = pedPerimeterPos(p);
    const dPlayer = Math.hypot(posNow.x - pp.x, posNow.z - pp.z);
    const pSpeed = player.vf;
    let moving = p.speed;
    if (dPlayer < 4.2 && Math.abs(pSpeed) > 2.5) moving = 0;           // freeze as a car bears down
    else if (dPlayer < 2.6) moving = p.speed * 1.9;                     // scurry away
    p.s += moving * p.dir * dt;
    p.phase += moving * dt * 3.6;
    const pos = pedPerimeterPos(p);
    const hx = pos.hx * p.dir, hz = pos.hz * p.dir;
    p.group.position.set(pos.x, Math.abs(Math.sin(p.phase)) * 0.045, pos.z);
    p.group.rotation.y = Math.atan2(hx, hz);
    const swing = moving > 0.05 ? Math.sin(p.phase) * 0.55 : 0;
    p.legL.rotation.x = swing; p.legR.rotation.x = -swing;
    p.armL.rotation.x = -swing * 0.7; p.armR.rotation.x = swing * 0.7;
    // struck by the player?
    if (mode === 'playing' && dPlayer < 1.85 && Math.abs(player.vf) > 2.2) {
      p.state = 'fallen'; p.fallT = 3.2;
      p.group.rotation.x = -Math.PI / 2 + 0.12;
      p.group.position.y = 0.16;
      const fine = Math.min(save.cash, 75);
      save.cash -= fine; persist();
      showCenterMsg('⚠ RECKLESS DRIVING!', 'bad', 1600);
      toast(`You brushed a pedestrian. -$${fine} fine. They'll be fine — drive slower near sidewalks.`, 'bad');
      audio.thud();
      shakeAmt = Math.max(shakeAmt, 0.25);
      updateCashHUD();
    }
  }
}

// ------------------------------------------------------------------- mission beacon
const beacon = new THREE.Group();
{
  const pillarMat = new THREE.MeshBasicMaterial({
    color: 0x37d67a, transparent: true, opacity: 0.16, side: THREE.DoubleSide,
    depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  });
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 90, 24, 1, true), pillarMat);
  pillar.position.y = 45;
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x37d67a, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.6, 40), ringMat);
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.12;
  const gem = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.9),
    new THREE.MeshStandardMaterial({ color: 0x37d67a, emissive: 0x37d67a, emissiveIntensity: 1.6, roughness: 0.2 })
  );
  gem.position.y = 5.2;
  gem.name = 'gem';
  beacon.add(pillar, ring, gem);
  beacon.visible = false;
  scene.add(beacon);
}

let mission = null;   // {state:'offer'|'active', target:V3, timeLeft, totalTime, reward, chain}
let missionScheduleT = 2.5;
function randomDestination(from) {
  for (let tries = 0; tries < 40; tries++) {
    const vertical = Math.random() > 0.5;
    const road = pick(ROAD_COORDS);
    const along = rand(-CITY_HALF + 40, CITY_HALF - 40);
    const p = vertical
      ? new THREE.Vector3(road + (Math.random() > 0.5 ? LANE_OFF : -LANE_OFF), 0, along)
      : new THREE.Vector3(along, 0, road + (Math.random() > 0.5 ? LANE_OFF : -LANE_OFF));
    const d = Math.hypot(p.x - from.x, p.z - from.z);
    if (d > 240 && d < 780) return { point: p, dist: d };
  }
  return { point: new THREE.Vector3(288, 0, 288), dist: 400 };
}
function makeOffer(chain = 1) {
  const from = player.group.position;
  const { point, dist } = randomDestination(from);
  const reward = Math.round((380 + dist * 1.15) / 10) * 10;
  mission = {
    state: save.settings.autoMission ? 'active' : 'offer',
    target: point, dist, reward, chain,
    timeLeft: dist / 12.5 * 1.55 + 30,
    totalTime: 0,
  };
  mission.totalTime = mission.timeLeft;
  if (chain === 1) { mission.routeStart = elapsed; mission.routePar = mission.timeLeft; }
  if (mission.state === 'active') beginMissionBanner();
  else showOfferBanner();
  beacon.visible = true;
  beacon.position.copy(point);
  $('missionBanner').classList.remove('hidden');
}
function beginMissionBanner() {
  $('missionTitle').textContent = `Delivery run · stop ${mission.chain}/3`;
  $('missionReward').textContent = fmtMoney(mission.reward);
  $('missionIcon').textContent = '◎';
}
function showOfferBanner() {
  $('missionTitle').textContent = `Delivery run available — press ENTER`;
  $('missionReward').textContent = fmtMoney(mission.reward);
  $('missionIcon').textContent = '⬢';
  $('missionTimer').textContent = '--:--';
  $('timerFill').style.width = '100%';
}
function acceptMission() {
  if (!mission || mission.state !== 'offer') return;
  mission.state = 'active';
  if (mission.chain === 1) { mission.routeStart = elapsed; mission.routePar = mission.totalTime; }
  beginMissionBanner();
  audio.chime([660, 880]);
  toast('Delivery accepted. Follow the green beacon!', 'good');
}
function clearMission() {
  mission = null;
  beacon.visible = false;
  $('missionBanner').classList.add('hidden');
  missionScheduleT = 5;
}
function completeLeg() {
  const m = mission;
  save.cash += m.reward; persist();
  updateCashHUD();
  audio.cash();
  burstSparks(new THREE.Vector3(m.target.x, 1.2, m.target.z), 42, C_CASH);
  burstSparks(new THREE.Vector3(m.target.x, 1.2, m.target.z), 18, C_SPARK);
  if (m.chain >= 3) {
    const routeTime = m.routeStart !== undefined ? elapsed - m.routeStart : (m.routePar || 0);
    const ratioT = m.routePar ? routeTime / m.routePar : 9;
    const medal = ratioT <= 0.85 ? '⭐⭐⭐' : ratioT <= 1.05 ? '⭐⭐' : ratioT <= 1.35 ? '⭐' : '';
    const medalRate = ratioT <= 0.85 ? 0.35 : ratioT <= 1.05 ? 0.18 : ratioT <= 1.35 ? 0.08 : 0;
    const bonus = 300 + Math.round(m.reward * medalRate);
    save.cash += bonus; persist(); updateCashHUD();
    showCenterMsg(`ROUTE COMPLETE ${medal} +${fmtMoney(m.reward + bonus)}`, 'gold', 3000);
    toast(`All 3 stops delivered in ${fmtTime(routeTime)}${m.routePar ? ` (par ${fmtTime(m.routePar)})` : ''} ${medal}. Route bonus +${fmtMoney(bonus)}!`, 'good');
    clearMission();
  } else {
    showCenterMsg(`STOP ${m.chain} DELIVERED  +${fmtMoney(m.reward)}`, 'good', 2200);
    const from = player.group.position;
    const { point, dist } = randomDestination(from);
    m.target = point; m.dist = dist;
    m.reward = Math.round((380 + dist * 1.15) / 10) * 10;
    m.chain += 1;
    m.timeLeft = dist / 12.5 * 1.55 + 30;
    m.totalTime = m.timeLeft;
    m.routePar = (m.routePar || 0) + m.timeLeft;
    beacon.position.copy(point);
    beginMissionBanner();
  }
}
function failMission() {
  audio.fail();
  showCenterMsg('⏰ TIME UP — RUN FAILED', 'bad', 2200);
  toast('The delivery window closed. A new run will be offered shortly.', 'bad');
  clearMission();
}
function fmtTime(sec) {
  sec = Math.max(0, Math.ceil(sec));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}
function updateMission(dt) {
  if (!mission) {
    if (mode === 'playing') {
      missionScheduleT -= dt;
      if (missionScheduleT <= 0) makeOffer(1);
    }
    return;
  }
  const p = player.group.position;
  const d = Math.hypot(mission.target.x - p.x, mission.target.z - p.z);
  $('missionDist').textContent = `${Math.round(d)} m`;
  // nav arrow
  const bearing = Math.atan2(mission.target.x - p.x, mission.target.z - p.z);
  const rel = wrapAngle(bearing - player.heading) * 180 / Math.PI;
  $('navArrow').style.transform = `rotate(${-rel - 90}deg)`;
  if (mission.state === 'active') {
    mission.timeLeft -= dt;
    $('missionTimer').textContent = fmtTime(mission.timeLeft);
    $('missionTimer').classList.toggle('low', mission.timeLeft < 12);
    $('timerFill').style.width = `${clamp(mission.timeLeft / mission.totalTime * 100, 0, 100)}%`;
    if (mission.timeLeft <= 0) { failMission(); return; }
    if (d < 7.5) completeLeg();
  }
}

// ------------------------------------------------------------------- day / night
const SKY_STOPS = [
  { h: 0,    top: 0x050914, hor: 0x0d1626, bot: 0x0a0f14, sun: 0xbfd0ff, fog: 0x0d1626, sunI: 0.25 },
  { h: 5.2,  top: 0x0a1224, hor: 0x27324a, bot: 0x10151c, sun: 0xbfd0ff, fog: 0x1a2436, sunI: 0.1 },
  { h: 6.6,  top: 0x3d5a8a, hor: 0xffb377, bot: 0x5a5a52, sun: 0xffb377, fog: 0xd8a06a, sunI: 1.2 },
  { h: 9,    top: 0x2f6fd0, hor: 0xbfe0f5, bot: 0x7d9473, sun: 0xfff0c0, fog: 0xbfe0f5, sunI: 2.6 },
  { h: 13,   top: 0x2a6cd4, hor: 0xc6e6f8, bot: 0x829a76, sun: 0xfff6da, fog: 0xc6e6f8, sunI: 3.0 },
  { h: 17,   top: 0x3368b8, hor: 0xbcd7ec, bot: 0x7a8a6c, sun: 0xffe9b0, fog: 0xafc8dd, sunI: 2.4 },
  { h: 18.8, top: 0x35477e, hor: 0xff8a4d, bot: 0x4c4f4a, sun: 0xff8a4d, fog: 0xd98a5a, sunI: 1.1 },
  { h: 19.8, top: 0x0c1428, hor: 0x3a3f5e, bot: 0x14181f, sun: 0xe8a0ff, fog: 0x232a44, sunI: 0.2 },
  { h: 24,   top: 0x050914, hor: 0x0d1626, bot: 0x0a0f14, sun: 0xbfd0ff, fog: 0x0d1626, sunI: 0.25 },
];
const _cA = new THREE.Color(), _cB = new THREE.Color();
function skyStopLerp(h, key, out) {
  let a = SKY_STOPS[0], b = SKY_STOPS[SKY_STOPS.length - 1];
  for (let i = 0; i < SKY_STOPS.length - 1; i++) {
    if (h >= SKY_STOPS[i].h && h <= SKY_STOPS[i + 1].h) { a = SKY_STOPS[i]; b = SKY_STOPS[i + 1]; break; }
  }
  const t = clamp((h - a.h) / Math.max(0.001, b.h - a.h), 0, 1);
  if (typeof a[key] === 'number' && key !== 'h' && key !== 'sunI') {
    out.setHex(a[key]).lerp(_cB.setHex(b[key]), t); return out;
  }
  return lerp(a[key], b[key], t);
}
const cloudMat = world.cloudGroup.children[0]?.material || null;
// nightFactor / weather state are declared up by the player setup (buildPlayerCar reads them via setHeadlights)
function updateDayNight(dt, advance) {
  if (advance) {
    save.timeOfDay = (save.timeOfDay + dt * save.settings.timeSpeed / 60) % 24;
  }
  const h = save.timeOfDay;
  const dayFrac = (h - 6) / 12;
  const elevRad = Math.sin(clamp(dayFrac, -0.35, 1.35) * Math.PI) * 1.05;
  const sunDir = new THREE.Vector3(
    Math.cos(dayFrac * Math.PI),
    Math.sin(clamp(dayFrac, -0.4, 1.4) * Math.PI),
    0.45
  ).normalize();
  const elevDeg = elevRad * 180 / Math.PI;
  nightFactor = clamp(1 - (elevDeg + 5) / 13, 0, 1);
  const duskFactor = clamp(1 - Math.abs(elevDeg) / 9, 0, 1) * (h > 4 && h < 21 ? 1 : 0);

  const top = skyStopLerp(h, 'top', _cA).clone();
  const hor = skyStopLerp(h, 'hor', _cA).clone();
  const bot = skyStopLerp(h, 'bot', _cA).clone();
  const sunCol = skyStopLerp(h, 'sun', _cA).clone();
  const fogCol = skyStopLerp(h, 'fog', _cA).clone();
  let sunI = skyStopLerp(h, 'sunI', null);
  const weatherKind = save.settings.weather;
  const overcastAmt = weatherKind === 'rain' ? 0.85 : weatherKind === 'overcast' ? 1 : 0;
  sunI *= (1 - overcastAmt * 0.62);
  if (overcastAmt > 0) {
    const dayness = 1 - nightFactor * 0.65;
    top.lerp(_cA.setHex(0x8fa2b5), overcastAmt * 0.62 * dayness);
    hor.lerp(_cA.setHex(0xb4bfc6), overcastAmt * 0.55 * dayness);
    bot.lerp(_cA.setHex(0x555c58), overcastAmt * 0.4 * dayness);
    fogCol.lerp(_cA.setHex(0x9fb0bc), overcastAmt * 0.6 * dayness);
  }

  sky.uniforms.topColor.value.copy(top);
  sky.uniforms.horizonColor.value.copy(hor);
  sky.uniforms.bottomColor.value.copy(bot);
  sky.uniforms.sunColor.value.copy(sunCol);
  sky.uniforms.sunDirection.value.copy(sunDir);
  sky.uniforms.sunIntensity.value = clamp(sunI, 0, 1.4);

  scene.fog.color.copy(fogCol);
  scene.fog.near = lerp(150, 55, nightFactor) * (1 - overcastAmt * 0.3);
  scene.fog.far = lerp(1500, 680, nightFactor) * (1 - overcastAmt * 0.35);
  hemi.intensity = lerp(0.75, 0.16, nightFactor);
  if ('environmentIntensity' in scene) scene.environmentIntensity = lerp(0.5, 0.14, nightFactor);
  hemi.color.copy(top).lerp(new THREE.Color(0xffffff), 0.35);
  hemi.groundColor.setHex(0x5d6b4a).multiplyScalar(lerp(1, 0.25, nightFactor));
  renderer.toneMappingExposure = lerp(1.08, 0.82, nightFactor) + duskFactor * 0.05;

  const pp = player.group.position;
  const moonDir = sunDir.clone(); moonDir.y = Math.abs(moonDir.y) * -1; // not used directly
  void moonDir;
  const effectiveDir = sunDir.y > -0.08 ? sunDir : sunDir.clone().setY(Math.abs(sunDir.y) + 0.35).normalize();
  sun.position.set(pp.x + effectiveDir.x * 320, Math.max(30, effectiveDir.y * 320), pp.z + effectiveDir.z * 320);
  sun.target.position.copy(pp);
  sun.target.updateMatrixWorld();
  if (sunDir.y > -0.02) {
    sun.intensity = sunI;
    sun.color.copy(sunCol);
  } else {
    sun.intensity = 0.32;
    sun.color.setHex(0x8fb0e8);
  }

  for (const m of world.windowMaterials) m.emissiveIntensity = nightFactor * 1.5;
  world.lampHeadMat.emissiveIntensity = nightFactor * 3.2;
  world.lampGlowMat.opacity = nightFactor * 0.5;
  world.starMat.opacity = nightFactor * 0.95;
  if (cloudMat) {
    cloudMat.color.copy(new THREE.Color(0xffffff)).lerp(new THREE.Color(0x2a3242), nightFactor);
    cloudMat.color.lerp(_cA.setHex(0x707b88), overcastAmt * 0.55);
    cloudMat.emissive.copy(new THREE.Color(0xffffff)).multiplyScalar(lerp(0.18, 0.02, nightFactor));
    cloudMat.opacity = 0.72 + overcastAmt * 0.24;
  }
  // wet roads: grip + surface reflections ease in/out with the weather
  const wetTarget = weatherKind === 'rain' ? 1 : 0;
  currentWet = dt === 0 ? wetTarget : lerp(currentWet, wetTarget, Math.min(1, dt * 0.7));
  const muTarget = weatherKind === 'rain' ? 0.72 : weatherKind === 'overcast' ? 0.97 : 1;
  weatherMuCurrent = dt === 0 ? muTarget : lerp(weatherMuCurrent, muTarget, Math.min(1, dt * 2));
  if (world.groundMat) {
    world.groundMat.roughness = lerp(0.96, 0.38, currentWet);
    world.groundMat.envMapIntensity = lerp(0.5, 1.7, currentWet);
  }
  updateRain(dt);
  // player headlight auto mode
  if (lightsMode === 'auto') setHeadlights(nightFactor > 0.3);
  // clock HUD
  const hh = Math.floor(h), mm = Math.floor((h - hh) * 60);
  $('clockVal').textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  $('clockIcon').textContent = nightFactor > 0.6 ? '🌙' : (h < 8.5 ? '🌅' : (h > 17.5 ? '🌇' : '☀️'));
  if ((Math.abs(h - lastEnvHour) > 0.25 || weatherKind !== lastEnvWeather) && performance.now() - lastEnvRealMs > 4000) refreshEnvironment();
}

// ------------------------------------------------------------------- input
const keys = new Set();
const touch = { left: false, right: false, gas: false, brake: false, handbrake: false };
let mode = 'menu';            // menu | playing | paused
let lightsMode = 'auto';      // auto | on | off
let camModeIdx = 0;
const CAM_MODES = ['Chase', 'Far', 'Hood', 'Cockpit'];
let transitionT = 1;
const transitionFrom = new THREE.Vector3();
const transitionLookFrom = new THREE.Vector3();
let shakeAmt = 0;
let flashAmt = 0;
let garageFrom = 'menu';
let photoMode = false;
const photo = { yaw: 0.7, pitch: 0.3, dist: 9, auto: true, filterIdx: 0 };
let photoDrag = null;

addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) e.preventDefault();
  if (e.repeat) { keys.add(e.code); return; }
  keys.add(e.code);
  if (e.code === 'KeyM') toggleSound();
  if (mode === 'playing') {
    if (e.code === 'KeyC') cycleCamera();
    if (e.code === 'KeyF') togglePhoto();
    if (e.code === 'KeyL') {
      lightsMode = lightsMode === 'on' ? 'off' : 'on';
      setHeadlights(lightsMode === 'on');
      toast(lightsMode === 'on' ? 'Headlights on' : 'Headlights off (auto at night)');
    }
    if (e.code === 'KeyH') { audio.init(); audio.horn(); }
    if (e.code === 'KeyR') resetCarToRoad();
    if (e.code === 'Enter') acceptMission();
    if (e.code === 'Tab') toggleBigMap();
  } else if (mode === 'menu') {
    if (e.code === 'Enter') startDrive();
  }
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (photoMode) { exitPhoto(); return; }
    if (!$('garagePanel').classList.contains('hidden')) { closeGarage(); return; }
    if (!$('helpPanel').classList.contains('hidden')) { $('helpPanel').classList.add('hidden'); return; }
    if (!$('bigMapPanel').classList.contains('hidden')) { $('bigMapPanel').classList.add('hidden'); return; }
    if (mode === 'playing') openPause();
    else if (mode === 'paused') closePause();
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

function readInput() {
  const left = keys.has('KeyA') || keys.has('ArrowLeft') || touch.left;
  const right = keys.has('KeyD') || keys.has('ArrowRight') || touch.right;
  return {
    steer: (left ? 1 : 0) - (right ? 1 : 0),
    throttle: (keys.has('KeyW') || keys.has('ArrowUp') || touch.gas) ? 1 : 0,
    brake: (keys.has('KeyS') || keys.has('ArrowDown') || touch.brake) ? 1 : 0,
    handbrake: keys.has('Space') || touch.handbrake,
  };
}

// touch buttons
let isTouch = false;
document.querySelectorAll('[data-touch]').forEach((btn) => {
  const key = btn.dataset.touch;
  const on = (e) => { e.preventDefault(); isTouch = true; touch[key] = true; btn.classList.add('held'); };
  const off = (e) => { e.preventDefault(); touch[key] = false; btn.classList.remove('held'); };
  btn.addEventListener('pointerdown', on);
  btn.addEventListener('pointerup', off);
  btn.addEventListener('pointercancel', off);
  btn.addEventListener('pointerleave', off);
});
if ('ontouchstart' in window || navigator.maxTouchPoints > 0) isTouch = true;

// ------------------------------------------------------------------- physics helpers
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3();
function addCrashDamage(amount, atPoint) {
  player.damage = clamp(player.damage + amount, 0, 100);
  if (amount > 1.2) {
    shakeAmt = Math.max(shakeAmt, clamp(amount * 0.045, 0.15, 0.85));
    flashAmt = Math.max(flashAmt, clamp(amount * 0.05, 0.15, 0.8));
    if (atPoint) burstSparks(atPoint, Math.min(26, 6 + amount * 1.6 | 0));
  }
  updateDamageHUD();
}
function collideBuildings() {
  const pos = player.group.position;
  const fwd = _v1.set(Math.sin(player.heading), 0, Math.cos(player.heading));
  const off = player.spec.wheelbase / 2;
  const centres = [
    { x: pos.x + fwd.x * off, z: pos.z + fwd.z * off },
    { x: pos.x - fwd.x * off, z: pos.z - fwd.z * off },
  ];
  const radius = Math.min(1.05, player.spec.width * 0.48);
  for (const c of centres) {
    for (const b of world.colliders) {
      if (c.x < b.minX - 3 || c.x > b.maxX + 3 || c.z < b.minZ - 3 || c.z > b.maxZ + 3) continue;
      const cx = clamp(c.x, b.minX, b.maxX), cz = clamp(c.z, b.minZ, b.maxZ);
      let dx = c.x - cx, dz = c.z - cz;
      let dist = Math.hypot(dx, dz);
      if (dist >= radius) continue;
      let nx, nz;
      if (dist < 1e-4) {
        // centre inside the box: push out along the smallest penetration axis
        const exits = [
          { d: c.x - b.minX, nx: -1, nz: 0 }, { d: b.maxX - c.x, nx: 1, nz: 0 },
          { d: c.z - b.minZ, nx: 0, nz: -1 }, { d: b.maxZ - c.z, nx: 0, nz: 1 },
        ].sort((a, b2) => a.d - b2.d);
        nx = exits[0].nx; nz = exits[0].nz;
        const push = exits[0].d + radius;
        pos.x += nx * push; pos.z += nz * push;
        dx = nx; dz = nz; dist = 1;
      } else {
        nx = dx / dist; nz = dz / dist;
        const push = radius - dist;
        pos.x += nx * push; pos.z += nz * push;
      }
      const vn = player.vel.x * nx + player.vel.z * nz;
      if (vn < 0) {
        const impact = -vn;
        player.vel.x -= 1.35 * vn * nx;
        player.vel.z -= 1.35 * vn * nz;
        player.vel.multiplyScalar(0.72);
        if (impact > 2.4 && player.crashCooldown <= 0) {
          addCrashDamage(impact * 1.35, new THREE.Vector3(cx, 0.9, cz));
          audio.crash(clamp(impact / 16, 0.15, 1));
          player.crashCooldown = 0.22;
        } else if (impact > 1.2) {
          audio.thud();
        }
      }
    }
  }
}
function collideCircles(list, radiusAdd, dmgScale, soundType) {
  const pos = player.group.position;
  const fwdX = Math.sin(player.heading), fwdZ = Math.cos(player.heading);
  const centres = [
    { x: pos.x + fwdX * 1.35, z: pos.z + fwdZ * 1.35 },
    { x: pos.x - fwdX * 1.35, z: pos.z - fwdZ * 1.35 },
  ];
  const carR = Math.min(1.05, player.spec.width * 0.46);
  for (const c of centres) {
    for (const o of list) {
      const rr = carR + (o.r || radiusAdd);
      const dx = c.x - o.x, dz = c.z - o.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > rr * rr || d2 < 1e-8) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d, nz = dz / d;
      const push = rr - d;
      pos.x += nx * push; pos.z += nz * push;
      const vn = player.vel.x * nx + player.vel.z * nz;
      if (vn < 0) {
        const impact = -vn;
        player.vel.x -= 1.3 * vn * nx;
        player.vel.z -= 1.3 * vn * nz;
        player.vel.multiplyScalar(0.8);
        if (impact > 2.6 && player.crashCooldown <= 0) {
          addCrashDamage(impact * dmgScale, new THREE.Vector3(o.x, 0.8, o.z));
          if (soundType === 'crash') audio.crash(clamp(impact / 15, 0.15, 1));
          else audio.thud();
          player.crashCooldown = 0.22;
        }
      }
    }
  }
}
function collideTrafficAndParked() {
  const pos = player.group.position;
  const fwdX = Math.sin(player.heading), fwdZ = Math.cos(player.heading);
  const centres = [
    { x: pos.x + fwdX * 1.3, z: pos.z + fwdZ * 1.3 },
    { x: pos.x - fwdX * 1.3, z: pos.z - fwdZ * 1.3 },
  ];
  const carR = 1.0;
  const actors = [];
  for (const t of activeTraffic()) actors.push({ x: t.group.position.x, z: t.group.position.z, r: (t.spec.length || 4.4) * 0.36, car: t, parked: false });
  for (const p of parkedCars) actors.push({ x: p.x, z: p.z, r: p.len * 0.36, parked: true });
  for (const c of centres) {
    for (const o of actors) {
      const rr = carR + o.r;
      const dx = c.x - o.x, dz = c.z - o.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > rr * rr || d2 < 1e-8) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d, nz = dz / d;
      pos.x += nx * (rr - d) * 0.8; pos.z += nz * (rr - d) * 0.8;
      if (o.car) { o.car.group.position.x -= nx * (rr - d) * 0.45; o.car.group.position.z -= nz * (rr - d) * 0.45; }
      const vn = player.vel.x * nx + player.vel.z * nz;
      if (vn < -1) {
        const impact = -vn;
        player.vel.x -= 1.3 * vn * nx;
        player.vel.z -= 1.3 * vn * nz;
        player.vel.multiplyScalar(0.68);
        if (o.car) { o.car.speed *= 0.25; o.car.swerve = 1.6; }
        if (impact > 2.2 && player.crashCooldown <= 0) {
          addCrashDamage(impact * 1.5, new THREE.Vector3(o.x, 0.8, o.z));
          audio.crash(clamp(impact / 14, 0.2, 1));
          player.crashCooldown = 0.25;
          if (impact > 6 && o.car && Math.random() > 0.4) {
            toast('Collision! Drive more carefully — damages cost cash to repair.', 'bad');
          }
        } else if (impact > 1) audio.thud();
      }
    }
  }
}
function isOnRoad(x, z) {
  const near = (v) => ROAD_COORDS.some((rc) => Math.abs(v - rc) < ROAD_W_HALF);
  return near(x) || near(z);
}
const ROAD_W_HALF = 8;

let suspensionDist = 0;
function updateTireFx(dt, tel) {
  if (!tel || !player.model) return;
  const spec = player.spec;
  const leftX = Math.cos(player.heading), leftZ = -Math.sin(player.heading);
  const contact = (sx, sz) => player.model.localToWorld(new THREE.Vector3(sx * (spec.width / 2 - 0.02), 0.05, sz * spec.wheelbase / 2));
  const spd = tel.spdTot;
  const rearSliding = Math.abs(tel.alphaR) > 0.17 || tel.lockedR || tel.slipR > 0.22;
  const frontSliding = Math.abs(tel.alphaF) > 0.22 || tel.lockedF || tel.slipF > 0.22;
  const tireW = spec.wheelR * 0.72 * (spec.tireW || 1) * 0.95;
  const mark = (key, sx, sz, strength) => {
    const c = contact(sx, sz);
    skidMarks.addPoint(key, c.x, c.z, leftX, leftZ, tireW, strength);
  };
  if (rearSliding && spd > 2.5) {
    const st = clamp(Math.abs(tel.alphaR) * 1.8 + tel.slipR, 0.3, 1);
    mark('RL', -1, -1, st); mark('RR', 1, -1, st);
  } else { skidMarks.reset('RL'); skidMarks.reset('RR'); }
  if (frontSliding && spd > 2.5) {
    const st = clamp(Math.abs(tel.alphaF) * 1.8, 0.3, 1);
    mark('FL', -1, 1, st); mark('FR', 1, 1, st);
  } else { skidMarks.reset('FL'); skidMarks.reset('FR'); }
  // tire smoke while sliding / spinning
  if (spd > 4 && (rearSliding || frontSliding)) {
    player._tireSmokeAcc = (player._tireSmokeAcc || 0) + dt * (4 + Math.abs(tel.alphaR) * 20 + tel.slipR * 8);
    while (player._tireSmokeAcc > 1) {
      player._tireSmokeAcc -= 1;
      const rear = Math.random() < 0.75;
      const c = contact(Math.random() < 0.5 ? -1 : 1, rear ? -1 : 1);
      smokePool.spawn(c.x, 0.25, c.z,
        player.vel.x * 0.2 + rand(-0.4, 0.4), rand(0.5, 1.4), player.vel.z * 0.2 + rand(-0.4, 0.4),
        rand(0.5, 1.1), rand(0.3, 0.55), C_TIRE_SMOKE, 0.32, 2.2);
    }
  } else {
    player._tireSmokeAcc = 0;
  }
  // rain spray off the rear tires
  if (save.settings.weather === 'rain' && spd > 7) {
    player._sprayAcc = (player._sprayAcc || 0) + dt * spd * 0.55;
    const fwdX = Math.sin(player.heading), fwdZ = Math.cos(player.heading);
    while (player._sprayAcc > 1) {
      player._sprayAcc -= 1;
      const c = contact(Math.random() < 0.5 ? -1 : 1, -1);
      smokePool.spawn(c.x, 0.2, c.z,
        -fwdX * spd * 0.28 + rand(-0.5, 0.5), rand(0.6, 1.6), -fwdZ * spd * 0.28 + rand(-0.5, 0.5),
        rand(0.3, 0.6), rand(0.18, 0.34), C_SPRAY, 0.4, 1.2);
    }
  }
}
function updatePlayer(dt) {
  const spec = player.spec;
  const raw = readInput();
  player.crashCooldown = Math.max(0, player.crashCooldown - dt);
  // smooth the pedals; steering is smoothed by the rack model in physics.js
  player._thr = lerp(player._thr || 0, raw.throttle, Math.min(1, dt * (raw.throttle ? 4.5 : 7)));
  player._brk = lerp(player._brk || 0, raw.brake, Math.min(1, dt * (raw.brake ? 6 : 8)));
  if (Math.abs(player._thr) < 0.01) player._thr = 0;
  if (Math.abs(player._brk) < 0.01) player._brk = 0;
  const inp = { steer: raw.steer, throttle: player._thr, brake: player._brk, handbrake: raw.handbrake };
  player.steer = lerp(player.steer, raw.steer, Math.min(1, dt * 9));

  const offroad = !isOnRoad(player.group.position.x, player.group.position.z);
  const env = {
    abs: save.settings.abs !== false,
    tc: save.settings.tc !== false,
    sc: save.settings.sc !== false,
    muFactor: (offroad ? 0.55 : 1) * weatherMuCurrent,
    rolling: offroad ? 0.05 : 0.011,
    tuning: save.tuning,
  };
  const nSub = clamp(Math.ceil(dt / 0.004), 1, 14);
  const h = dt / nSub;
  let tel = player._tel;
  for (let i = 0; i < nSub; i++) tel = stepVehicle(player, h, inp, env);
  player._tel = tel;
  const vf = tel.u, vl = tel.v;
  const speedAbs = tel.spdTot;
  player.vf = vf; player.vl = vl;
  player.gear = tel.gear;

  player.group.position.y = 0;

  // world bounds
  const lim = CITY_HALF - 2;
  const pos = player.group.position;
  if (pos.x < -lim || pos.x > lim || pos.z < -lim || pos.z > lim) {
    pos.x = clamp(pos.x, -lim, lim);
    pos.z = clamp(pos.z, -lim, lim);
    if (Math.abs(player.vel.x) > 0 || Math.abs(player.vel.z) > 0) {
      player.vel.multiplyScalar(0.4);
      if (player.crashCooldown <= 0) { audio.thud(); player.crashCooldown = 0.3; }
    }
    player.drive.u = player.vel.x * Math.sin(player.heading) + player.vel.z * Math.cos(player.heading);
    player.drive.v = player.vel.x * Math.cos(player.heading) - player.vel.z * Math.sin(player.heading);
  }

  const preColSpeed = player.vel.length();
  collideBuildings();
  collideCircles(world.circleColliders, 0.4, 1.1, 'thud');
  collideTrafficAndParked();
  if (preColSpeed > 6 && player.vel.length() < preColSpeed * 0.62) player.drive.r *= 0.35;
  player.drive.u = player.vel.x * Math.sin(player.heading) + player.vel.z * Math.cos(player.heading);
  player.drive.v = player.vel.x * Math.cos(player.heading) - player.vel.z * Math.sin(player.heading);

  // --- visuals ---
  player.group.rotation.y = player.heading;
  suspensionDist += Math.abs(vf) * dt;
  const bump = offroad ? Math.sin(suspensionDist * 1.7) * 0.03 * clamp(speedAbs / 8, 0, 1) : Math.sin(suspensionDist * 0.9) * 0.006;
  const pitch = clamp(-(tel.ax || 0) * 0.0055, -0.055, 0.055) + (inp.brake > 0.05 && vf > 1 ? 0.012 : 0);
  const roll = clamp((tel.ay || 0) * 0.0062, -0.07, 0.07);
  player.tilt.rotation.x = lerp(player.tilt.rotation.x, pitch, Math.min(1, dt * 7));
  player.tilt.rotation.z = lerp(player.tilt.rotation.z, roll, Math.min(1, dt * 6));
  player.tilt.position.y = bump;

  // wheels (front/rear spin independently — lock & wheelspin included)
  const ud = player.model.userData;
  const roadWheelAngle = tel.steerAngle || 0;
  ud.steerGroups[0].rotation.y = roadWheelAngle;
  ud.steerGroups[1].rotation.y = roadWheelAngle;
  ud.spinGroups[0].rotation.x = player.drive.wheelAngF;
  ud.spinGroups[1].rotation.x = player.drive.wheelAngF;
  ud.spinGroups[2].rotation.x = player.drive.wheelAngR;
  ud.spinGroups[3].rotation.x = player.drive.wheelAngR;
  if (ud.steeringWheel) ud.steeringWheel.rotation.z = roadWheelAngle * 3.1;
  if (ud.discMat) ud.discMat.emissiveIntensity = clamp(player.drive.brakeHeat * 1.7, 0, 1.9);
  updateTireFx(dt, tel);

  // brake lights + headlight materials
  const braking = inp.brake > 0.02 || inp.handbrake;
  ud.tailMat.emissiveIntensity = braking ? 4.2 : (player.lightsOn ? 1.6 : 0.8);
  ud.headMat.emissiveIntensity = player.lightsOn ? 3.4 : 0.45;

  // RPM / gear from the powertrain model
  player.rpm = lerp(player.rpm, clamp(tel.rpm / 7600, 0.06, 1), Math.min(1, dt * 10));
  player.gear = tel.gear;
  // exhaust backfire on a sharp throttle lift at high rpm
  if ((player._prevThr || 0) > 0.65 && inp.throttle < 0.15 && player.rpm > 0.55 && Math.random() < 0.35) audio.backfire();
  player._prevThr = inp.throttle;

  // smoke / fire from a wrecked engine
  if (player.damage > 52) {
    player.smokeAcc += dt * (player.damage - 52) * 0.55;
    const hoodZ = spec.length / 2 - (spec.nose || 1.2) * 0.55;
    const hood = player.model.localToWorld(new THREE.Vector3(0, ud.hoodWorldY + 0.15, hoodZ));
    while (player.smokeAcc > 1) {
      player.smokeAcc -= 1;
      const fire = player.damage > 86 && Math.random() < 0.4;
      const col = fire ? C_FIRE : (Math.random() > 0.45 ? C_SMOKE : C_SMOKE_DARK);
      smokePool.spawn(
        hood.x + rand(-0.25, 0.25), hood.y, hood.z + rand(-0.25, 0.25),
        player.vel.x * 0.25 + rand(-0.3, 0.3), rand(1.2, 2.4), player.vel.z * 0.25 + rand(-0.3, 0.3),
        rand(0.9, 1.9), fire ? rand(0.14, 0.3) : rand(0.28, 0.5), col, fire ? 0.85 : 0.5, fire ? 0.4 : 2.4
      );
    }
  } else {
    player.smokeAcc = 0;
  }
}

function resetCarToRoad() {
  const pos = player.group.position;
  // nearest intersection
  const nearest = (v) => {
    let best = ROAD_COORDS[0], bd = 1e9;
    for (const rc of ROAD_COORDS) { const d = Math.abs(v - rc); if (d < bd) { bd = d; best = rc; } }
    return best;
  };
  const ix = nearest(pos.x), iz = nearest(pos.z);
  const hNorm = ((player.heading % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const snapped = Math.round(hNorm / (Math.PI / 2)) % 4;
  const dirs = [{ x: 0, z: 1 }, { x: 1, z: 0 }, { x: 0, z: -1 }, { x: -1, z: 0 }]; // heading 0,PI/2,PI,-PI/2 mapping below
  const dirMap = { 0: { x: 0, z: 1 }, 1: { x: 1, z: 0 }, 2: { x: 0, z: -1 }, 3: { x: -1, z: 0 } };
  const d = dirMap[((snapped % 4) + 4) % 4] || dirs[0];
  const r = { x: -d.z, z: d.x };
  const onVertical = d.x !== 0;
  player.heading = Math.atan2(d.x, d.z);
  if (onVertical) {
    const laneZ = iz + r.z * LANE_OFF;
    const startX = ix + d.x * -16;
    pos.set(clamp(startX, -CITY_HALF + 10, CITY_HALF - 10), 0, laneZ);
  } else {
    const laneX = ix + r.x * LANE_OFF;
    const startZ = iz + d.z * -16;
    pos.set(laneX, 0, clamp(startZ, -CITY_HALF + 10, CITY_HALF - 10));
  }
  player.vel.set(0, 0, 0);
  player.vf = 0; player.vl = 0;
  player.group.rotation.y = player.heading;
  player.drive = makeDriveState();
  player._thr = 0; player._brk = 0;
  for (const k of ['FL', 'FR', 'RL', 'RR']) skidMarks.reset(k);
  toast('Car reset to the nearest road.');
  audio.thud();
}

// ------------------------------------------------------------------- headlights
function setHeadlights(on) {
  player.lightsOn = on;
  for (const s of player.spots) s.intensity = on ? 150 : 0;
  for (const c of player.cones) c.material.opacity = on ? 0.10 + nightFactor * 0.10 : 0;
  if (player.glowSprite) player.glowSprite.material.opacity = on ? 0.55 : 0.06;
  $('indLights').classList.toggle('on', on);
  $('btnLights').classList.toggle('off', !on);
}

// ------------------------------------------------------------------- camera
const camPos = new THREE.Vector3(SPAWN.x - 10, 4, SPAWN.z + 4);
let menuOrbitA = 0.7;
function updateCamera(dt) {
  const pos = player.group.position;
  const fwdX = Math.sin(player.heading), fwdZ = Math.cos(player.heading);
  if (mode === 'menu') {
    menuOrbitA += dt * 0.14;
    const cx = pos.x + Math.sin(menuOrbitA) * 11;
    const cz = pos.z + Math.cos(menuOrbitA) * 6.8;
    const cy = 2.1 + Math.sin(menuOrbitA * 0.7) * 0.8;
    camPos.set(cx, cy, cz);
    camera.position.copy(camPos);
    camera.lookAt(pos.x, 0.9, pos.z);
    camera.near = 0.1;
    camera.fov = lerp(camera.fov, 54, Math.min(1, dt * 3));
    camera.updateProjectionMatrix();
    return;
  }
  if (photoMode) {
    if (photo.auto && !photoDrag) photo.yaw += dt * 0.1;
    const cp = Math.cos(photo.pitch);
    camera.position.set(
      pos.x + Math.sin(photo.yaw) * cp * photo.dist,
      Math.max(0.6, pos.y + 1.1 + Math.sin(photo.pitch) * photo.dist),
      pos.z + Math.cos(photo.yaw) * cp * photo.dist
    );
    camera.lookAt(pos.x, pos.y + 1.0, pos.z);
    camera.near = 0.1;
    camera.fov = lerp(camera.fov, 50, Math.min(1, dt * 4));
    camera.updateProjectionMatrix();
    return;
  }
  const modeName = CAM_MODES[camModeIdx];
  let desired = _v1;
  let lookTarget = _v2;
  let fovTarget = 66;
  if (modeName === 'Cockpit') {
    const ud = player.model.userData;
    const headY = ud.cabinY + player.spec.cabinH * 0.28;
    desired.copy(player.model.localToWorld(new THREE.Vector3(ud.driverX, headY, ud.cabinCenterZ + 0.02)));
    lookTarget.copy(player.model.localToWorld(new THREE.Vector3(ud.driverX, ud.cabinY + 0.02, ud.cabinCenterZ + 16)));
    fovTarget = 68;
    camera.near = 0.05;
    camera.position.copy(desired);
  } else if (modeName === 'Hood') {
    const camZ = player.spec.length / 2 - (player.spec.nose || 1.2) + 0.1;
    const local = new THREE.Vector3(0, 1.26, camZ);
    desired.copy(player.model.localToWorld(local.clone()));
    const ahead = player.model.localToWorld(new THREE.Vector3(0, 0.95, camZ + 14));
    lookTarget.copy(ahead);
    fovTarget = 74;
    camera.near = 0.1;
    camera.position.copy(desired);
  } else {
    camera.near = 0.1;
    const dist = modeName === 'Far' ? 14.5 : 8.6;
    const height = modeName === 'Far' ? 5.2 : 3.1;
    // lag the camera heading slightly behind velocity for a dynamic feel
    desired.set(
      pos.x - fwdX * dist - player.vel.x * 0.06,
      pos.y + height,
      pos.z - fwdZ * dist - player.vel.z * 0.06
    );
    const k = 1 - Math.exp(-dt * (modeName === 'Far' ? 3.2 : 5.2));
    camPos.lerp(desired, transitionT < 1 ? 1 : k);
    if (camPos.y < 0.7) camPos.y = 0.7;
    camera.position.copy(camPos);
    // keep the camera out of buildings: clamp along the car->camera ray
    {
      const ox = pos.x, oy = pos.y + 1.25, oz = pos.z;
      const dx = camPos.x - ox, dy = camPos.y - oy, dz = camPos.z - oz;
      let bestT = 1;
      for (const b of world.colliders) {
        const minx = b.minX - 0.3, maxx = b.maxX + 0.3, minz = b.minZ - 0.3, maxz = b.maxZ + 0.3;
        let tmin = 0, tmax = 1, ok = true;
        const slab = (o, d, lo, hi) => {
          if (Math.abs(d) < 1e-8) { if (o < lo || o > hi) ok = false; return; }
          let t1 = (lo - o) / d, t2 = (hi - o) / d;
          if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
          tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
          if (tmin > tmax) ok = false;
        };
        slab(ox, dx, minx, maxx); slab(oz, dz, minz, maxz);
        if (ok && oy > 0 && oy < 90) { if (tmin > 0.02 && tmin < bestT) bestT = tmin; }
        if (!ok) continue;
      }
      if (bestT < 1) {
        const t = Math.max(0.06, bestT * 0.88);
        camera.position.set(ox + dx * t, Math.max(0.55, oy + dy * t), oz + dz * t);
      }
    }
    lookTarget.set(
      pos.x + fwdX * 7 + player.vel.x * 0.12,
      pos.y + 1.15,
      pos.z + fwdZ * 7 + player.vel.z * 0.12
    );
    fovTarget = 66 + clamp(Math.abs(player.vf) / player.spec.topSpeed, 0, 1) * 11;
  }
  if (transitionT < 1) {
    transitionT = Math.min(1, transitionT + dt / 1.15);
    const t = transitionT * transitionT * (3 - 2 * transitionT);
    const blendPos = transitionFrom.clone().lerp(camera.position, t);
    camera.position.copy(blendPos);
    const lt = transitionLookFrom.clone().lerp(lookTarget, t);
    camera.lookAt(lt.x, lt.y, lt.z);
  } else {
    camera.lookAt(lookTarget);
  }
  camera.fov = lerp(camera.fov, fovTarget, Math.min(1, dt * 4));
  camera.updateProjectionMatrix();
  if (shakeAmt > 0.004) {
    camera.position.x += rand(-1, 1) * shakeAmt * 0.14;
    camera.position.y += rand(-1, 1) * shakeAmt * 0.12;
    camera.rotation.z += rand(-1, 1) * shakeAmt * 0.02;
  }
}
function cycleCamera() {
  camModeIdx = (camModeIdx + 1) % CAM_MODES.length;
  toast(`📷 Camera: ${CAM_MODES[camModeIdx]}`);
  // snap chase divergence so the camera re-anchors smoothly
  const pos = player.group.position;
  camPos.set(pos.x - Math.sin(player.heading) * 9, 3.2, pos.z - Math.cos(player.heading) * 9);
}

// ------------------------------------------------------------------- HUD
function updateCashHUD() { $('cashVal').textContent = fmtMoney(save.cash); }
function updateDamageHUD() {
  const d = Math.round(player.damage);
  $('damageFill').style.width = d + '%';
  $('damageVal').textContent = d + '%';
}
updateCashHUD();
updateDamageHUD();

let centerMsgTimer = null;
function showCenterMsg(text, cls = '', dur = 2000) {
  const el = $('centerMsg');
  el.textContent = text;
  el.className = cls;
  el.classList.remove('hidden');
  clearTimeout(centerMsgTimer);
  centerMsgTimer = setTimeout(() => el.classList.add('hidden'), dur);
}
function toast(msg, type = '') {
  const box = $('toasts');
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = msg;
  box.appendChild(el);
  while (box.children.length > 4) box.firstChild.remove();
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 450); }, 3600);
}

const ARC_LEN = 396;
function updateSpeedoHUD(inp) {
  const kmh = Math.hypot(player.vf || 0, player.vl || 0) * 3.6;
  const frac = clamp(kmh / 260, 0, 1);
  $('speedVal').textContent = Math.round(kmh);
  $('speedArc').style.strokeDashoffset = ARC_LEN * (1 - frac);
  $('speedNeedle').style.transform = `rotate(${-135 + frac * 270}deg)`;
  $('gearVal').textContent = player.gear === 0 ? 'R' : 'D' + player.gear;
  const lit = Math.round(player.rpm * 10);
  document.querySelectorAll('.rpm-seg').forEach((seg, i) => seg.classList.toggle('on', i < lit));
  $('indHandbrake').classList.toggle('on', !!(inp && inp.handbrake));
}

// minimap
const mmCtx = $('minimap').getContext('2d');
const mmImg = world.minimapTexture.image;
function drawMinimap() {
  const S = 360, viewM = 270;
  const ctx = mmCtx;
  ctx.clearRect(0, 0, S, S);
  ctx.save();
  ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); ctx.clip();
  const pxPerM = S / viewM;
  const tex = world.groundWorldToMinimap(player.group.position.x, player.group.position.z, 1024);
  const ratio = pxPerM / (1024 / 780);
  ctx.setTransform(ratio, 0, 0, ratio, S / 2 - tex.x * ratio, S / 2 - tex.y * ratio);
  ctx.drawImage(mmImg, 0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const toMap = (x, z) => ({ x: S / 2 + (x - player.group.position.x) * pxPerM, y: S / 2 + (z - player.group.position.z) * pxPerM });
  // repair stations
  for (const st of world.repairStations) {
    const p = toMap(st.x, st.z);
    if (Math.hypot(p.x - S / 2, p.y - S / 2) > S / 2) continue;
    ctx.fillStyle = '#ff8a3d';
    ctx.beginPath(); ctx.arc(p.x, p.y, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#111'; ctx.font = 'bold 9px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('🔧', p.x, p.y + 0.5);
  }
  // traffic
  ctx.fillStyle = '#7cc4ff';
  for (const t of activeTraffic()) {
    const p = toMap(t.group.position.x, t.group.position.z);
    if (Math.hypot(p.x - S / 2, p.y - S / 2) > S / 2 - 4) continue;
    ctx.beginPath(); ctx.arc(p.x, p.y, 3.4, 0, Math.PI * 2); ctx.fill();
  }
  // destination
  if (mission) {
    const p = toMap(mission.target.x, mission.target.z);
    if (Math.hypot(p.x - S / 2, p.y - S / 2) < S / 2 - 4) {
      const pulse = 6 + Math.sin(performance.now() / 180) * 2;
      ctx.strokeStyle = '#37d67a'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(p.x, p.y, pulse + 3, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#37d67a';
      ctx.beginPath(); ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2); ctx.fill();
    }
  }
  // player arrow
  ctx.translate(S / 2, S / 2);
  ctx.rotate(Math.PI - player.heading);
  // NOTE: canvas rotate() is clockwise for +angle because y is down; forward=(sin,cos) in world maps to screen (x=sin, y=cos).
  ctx.fillStyle = '#ffb02e';
  ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, -11); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2 - 1, 0, Math.PI * 2); ctx.stroke();
}

// big map
const bigCtx = $('bigMapCanvas').getContext('2d');
function drawBigMap() {
  const S = 900;
  const ctx = bigCtx;
  ctx.clearRect(0, 0, S, S);
  ctx.drawImage(mmImg, 0, 0, S, S);
  const toMap = (x, z) => world.groundWorldToMinimap(x, z, S);
  // stations
  for (const st of world.repairStations) {
    const p = toMap(st.x, st.z);
    ctx.fillStyle = '#ff8a3d';
    ctx.beginPath(); ctx.arc(p.x, p.y, 13, 0, Math.PI * 2); ctx.fill();
    ctx.font = 'bold 13px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#141414'; ctx.fillText('🔧', p.x, p.y + 1);
  }
  ctx.fillStyle = '#7cc4ff';
  for (const t of activeTraffic()) {
    const p = toMap(t.group.position.x, t.group.position.z);
    ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, Math.PI * 2); ctx.fill();
  }
  if (mission) {
    const p = toMap(mission.target.x, mission.target.z);
    ctx.strokeStyle = '#37d67a'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(p.x, p.y, 14 + Math.sin(performance.now() / 200) * 3, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#37d67a';
    ctx.beginPath(); ctx.arc(p.x, p.y, 7, 0, Math.PI * 2); ctx.fill();
  }
  const pp = toMap(player.group.position.x, player.group.position.z);
  ctx.save();
  ctx.translate(pp.x, pp.y);
  ctx.rotate(Math.PI - player.heading);
  ctx.fillStyle = '#ffb02e'; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(10, 12); ctx.lineTo(0, 6); ctx.lineTo(-10, 12); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
}
function toggleBigMap(force) {
  const panel = $('bigMapPanel');
  const show = force !== undefined ? force : panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !show);
  if (show) drawBigMap();
}

// ------------------------------------------------------------------- repair logic
let repairProgress = 0;
let repairMsgCd = 0;
function updateRepair(dt) {
  repairMsgCd -= dt;
  const pos = player.group.position;
  let station = null;
  for (const st of world.repairStations) {
    if (Math.hypot(pos.x - st.x, pos.z - st.z) < st.r) { station = st; break; }
  }
  const prompt = $('repairPrompt');
  if (station && player.damage > 1 && Math.abs(player.vf) < 0.6) {
    if (save.cash < 120) {
      prompt.classList.remove('hidden');
      prompt.firstElementChild.textContent = `🔧 Repair costs $120 — you only have ${fmtMoney(save.cash)}`;
      $('repairFill').style.width = '0%';
      if (repairMsgCd <= 0) { toast('You need $120 for a repair. Earn cash on delivery runs!', 'bad'); repairMsgCd = 6; }
      repairProgress = 0;
      return;
    }
    prompt.classList.remove('hidden');
    prompt.firstElementChild.textContent = '🔧 Repairing… hold still';
    repairProgress += dt / 2.4;
    $('repairFill').style.width = `${clamp(repairProgress * 100, 0, 100)}%`;
    if (repairProgress >= 1) {
      repairProgress = 0;
      save.cash -= 120; persist();
      player.damage = 0;
      prompt.classList.add('hidden');
      updateCashHUD(); updateDamageHUD();
      audio.cash();
      showCenterMsg('🔧 REPAIRED! -$120', 'good', 1800);
      burstSparks(new THREE.Vector3(pos.x, 1.4, pos.z), 22, C_CASH);
    }
  } else {
    repairProgress = 0;
    if (station && player.damage > 1) {
      prompt.classList.remove('hidden');
      prompt.firstElementChild.textContent = '🔧 Stop inside the repair bay to fix damage ($120)';
      $('repairFill').style.width = '0%';
    } else if (station && player.damage <= 1) {
      prompt.classList.add('hidden');
    } else {
      prompt.classList.add('hidden');
    }
  }
}

// ------------------------------------------------------------------- menus / garage
function specById(id) { return CARS_DB.find((c) => c.id === id) || CARS_DB[0]; }
function updateMenuCarInfo() {
  const spec = specById(save.carId);
  $('menuCarName').textContent = spec.name;
  $('menuCarMeta').textContent = `${spec.type} · ${PAINT_COLORS[save.colorIdx].name}`;
}
updateMenuCarInfo();

const CAR_EMOJI = { swiftline: '🚗', aurora: '🚙', spectre: '🏎️', titan: '🛻' };
const UPGRADE_DEFS = [
  { id: 'engine', name: 'Engine', icon: '🔧', desc: '+7% power, +5% torque per level', costs: [300, 550, 900, 1500, 2400] },
  { id: 'tires', name: 'Tires', icon: '🛞', desc: '+3.5% grip and wider rubber per level', costs: [250, 450, 750, 1200, 2000] },
  { id: 'brakes', name: 'Brakes', icon: '🛑', desc: '+6% brake force per level', costs: [250, 450, 750, 1200, 2000] },
  { id: 'weight', name: 'Weight reduction', icon: '🪶', desc: '−2.5% mass per level (sharper everywhere)', costs: [300, 550, 900, 1500, 2400] },
  { id: 'aero', name: 'Aerodynamics', icon: '🌬️', desc: '+18% downforce per level (adds drag; lvl 3 adds a wing)', costs: [300, 550, 900, 1500, 2400] },
];
function renderUpgrades() {
  const box = $('upgradeList');
  box.innerHTML = '';
  for (const def of UPGRADE_DEFS) {
    const lvl = save.upgrades[def.id] || 0;
    const maxed = lvl >= 5;
    const cost = maxed ? 0 : def.costs[lvl];
    const row = document.createElement('div');
    row.className = 'upgrade-row';
    const pips = '●'.repeat(lvl) + '○'.repeat(5 - lvl);
    row.innerHTML = `
      <div class="upgrade-info">
        <div class="upgrade-name">${def.icon} ${def.name} <span class="pips">${pips}</span></div>
        <div class="upgrade-desc">${def.desc}</div>
      </div>`;
    const btn = document.createElement('button');
    btn.className = 'upgrade-buy' + (maxed ? ' maxed' : '');
    btn.textContent = maxed ? 'MAX' : fmtMoney(cost);
    btn.disabled = maxed || save.cash < cost;
    btn.addEventListener('click', () => {
      if (save.cash < cost) { toast('Not enough cash — finish delivery runs to earn more.', 'bad'); audio.fail(); return; }
      save.cash -= cost;
      save.upgrades[def.id] = lvl + 1;
      persist();
      updateCashHUD();
      buildPlayerCar();
      renderGarage();
      audio.cash();
      toast(`${def.icon} ${def.name} upgraded to level ${lvl + 1}!`, 'good');
    });
    row.appendChild(btn);
    box.appendChild(row);
  }
}

function renderGarage() {
  const cards = $('carCards');
  cards.innerHTML = '';
  for (const c of CARS_DB) {
    const el = document.createElement('div');
    el.className = 'car-card' + (c.id === save.carId ? ' selected' : '');
    el.innerHTML = `<div class="car-emoji">${CAR_EMOJI[c.id] || '🚗'}</div><div class="car-name">${c.name}</div><div class="car-type">${c.type}</div>`;
    el.addEventListener('click', () => {
      save.carId = c.id; persist();
      buildPlayerCar();
      renderGarage();
      audio.click();
    });
    cards.appendChild(el);
  }
  const spec = getEffectiveSpec(specById(save.carId));
  $('garageCarName').textContent = spec.name;
  $('garageCarDesc').textContent = spec.desc;
  const stats = [
    ['TOP SPEED', `${Math.round(spec.topSpeed * 3.6)} km/h`, spec.topSpeed / 70 * 100],
    ['ACCELERATION', `${spec.accel.toFixed(1)} m/s²`, spec.accel / 10 * 100],
    ['HANDLING', `${Math.round(spec.steerRate * 48)}`, spec.steerRate / 2.5 * 100],
    ['GRIP', `${spec.grip.toFixed(1)}`, spec.grip / 13 * 100],
    ['BRAKING', `${spec.brake} m/s²`, spec.brake / 18 * 100],
  ];
  $('garageStats').innerHTML = stats.map(([label, val, pct]) => `
    <div class="stat-row">
      <span class="stat-label">${label}</span>
      <div class="stat-track"><div class="stat-fill" style="width:${clamp(pct, 3, 100)}%"></div></div>
      <span class="stat-val">${val}</span>
    </div>`).join('');
  const sw = $('colorSwatches');
  sw.innerHTML = '';
  PAINT_COLORS.forEach((col, i) => {
    const el = document.createElement('div');
    el.className = 'swatch' + (i === save.colorIdx ? ' selected' : '');
    el.style.background = '#' + col.hex.toString(16).padStart(6, '0');
    el.title = col.name;
    el.addEventListener('click', () => {
      save.colorIdx = i; persist();
      buildPlayerCar();
      renderGarage();
      audio.click();
    });
    sw.appendChild(el);
  });
  $('colorName').textContent = PAINT_COLORS[save.colorIdx].name;
  renderUpgrades();
  updateMenuCarInfo();
}
renderGarage();

function openGarage(from) {
  audio.init();
  garageFrom = from;
  if (from === 'pause') $('pausePanel').classList.add('hidden');
  renderGarage();
  $('garagePanel').classList.remove('hidden');
}
function closeGarage() {
  $('garagePanel').classList.add('hidden');
  if (garageFrom === 'pause' && mode === 'paused') $('pausePanel').classList.remove('hidden');
}

function openPause() {
  if (mode !== 'playing') return;
  mode = 'paused';
  $('pausePanel').classList.remove('hidden');
  audio.update(0, 0, 0, 0, false);
}
function closePause() {
  if (mode !== 'paused') return;
  mode = 'playing';
  $('pausePanel').classList.add('hidden');
}

function startDrive() {
  audio.init();
  if (mode === 'playing') return;
  const fromMenu = mode === 'menu';
  mode = 'playing';
  $('menuScreen').classList.add('hidden');
  $('pausePanel').classList.add('hidden');
  $('hud').classList.remove('hidden');
  if (isTouch) $('touchControls').classList.remove('hidden');
  if (fromMenu) {
    transitionFrom.copy(camera.position);
    transitionLookFrom.copy(player.group.position).y += 1.1;
    transitionT = 0;
    missionScheduleT = 2.2;
    setTimeout(() => {
      if (mode === 'playing') $('controlHint').classList.add('faded');
    }, 9000);
    showCenterMsg('MERIDIAN CITY', 'gold', 2200);
    if (save.settings.autoMission) toast('A delivery run will be offered in a moment — or just cruise. Press R if you get stuck, Esc for settings.');
  }
  setHeadlights(lightsMode === 'on' || (lightsMode === 'auto' && nightFactor > 0.3));
}
function quitToMenu() {
  if (photoMode) exitPhoto();
  mode = 'menu';
  closePause();
  $('pausePanel').classList.add('hidden');
  $('garagePanel').classList.add('hidden');
  $('bigMapPanel').classList.add('hidden');
  $('hud').classList.add('hidden');
  $('touchControls').classList.add('hidden');
  $('menuScreen').classList.remove('hidden');
  clearMission();
  missionScheduleT = 2.5;
  placePlayerAtSpawn();
  player.damage = 0;
  updateDamageHUD();
  camPos.set(SPAWN.x - 10, 3, SPAWN.z + 6);
}

const PHOTO_FILTERS = [
  { name: 'Vivid', css: '' },
  { name: 'Golden Hour', css: 'sepia(0.35) saturate(1.3) hue-rotate(-12deg) contrast(1.05)' },
  { name: 'Noir', css: 'grayscale(1) contrast(1.25)' },
  { name: 'Cross-processed', css: 'saturate(1.7) hue-rotate(15deg) contrast(1.1)' },
];
function applyPhotoFilter() {
  renderer.domElement.style.filter = PHOTO_FILTERS[photo.filterIdx].css;
  $('photoFilter').textContent = 'Filter: ' + PHOTO_FILTERS[photo.filterIdx].name;
}
function enterPhoto() {
  if (mode !== 'playing' || photoMode) return;
  photoMode = true;
  keys.clear();
  player.vf = 0; player.vl = 0;
  $('hud').classList.add('hidden');
  $('bigMapPanel').classList.add('hidden');
  $('touchControls').classList.add('hidden');
  $('photoBar').classList.remove('hidden');
  applyPhotoFilter();
}
function exitPhoto() {
  if (!photoMode) return;
  photoMode = false;
  photoDrag = null;
  renderer.domElement.style.filter = '';
  $('photoBar').classList.add('hidden');
  if (mode === 'playing') {
    $('hud').classList.remove('hidden');
    if (isTouch) $('touchControls').classList.remove('hidden');
  }
  keys.clear();
  const pp = player.group.position;
  camPos.set(pp.x - Math.sin(player.heading) * 9, 3.2, pp.z - Math.cos(player.heading) * 9);
  transitionFrom.copy(camera.position);
  transitionLookFrom.copy(pp); transitionLookFrom.y += 1.1;
  transitionT = 0;
}
function togglePhoto() { if (photoMode) exitPhoto(); else enterPhoto(); }
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (!photoMode) return;
  photoDrag = { x: e.clientX, y: e.clientY };
});
addEventListener('pointermove', (e) => {
  if (!photoDrag || !photoMode) return;
  photo.yaw -= (e.clientX - photoDrag.x) * 0.005;
  photo.pitch = clamp(photo.pitch - (e.clientY - photoDrag.y) * 0.004, 0.03, 1.35);
  photoDrag = { x: e.clientX, y: e.clientY };
});
addEventListener('pointerup', () => { photoDrag = null; });
addEventListener('pointercancel', () => { photoDrag = null; });
renderer.domElement.addEventListener('wheel', (e) => {
  if (!photoMode) return;
  e.preventDefault();
  photo.dist = clamp(photo.dist + Math.sign(e.deltaY) * 1.2, 3.5, 28);
}, { passive: false });

// wire buttons
$('btnDrive').addEventListener('click', startDrive);
$('btnGarageMenu').addEventListener('click', () => openGarage('menu'));
$('btnHelpMenu').addEventListener('click', () => $('helpPanel').classList.remove('hidden'));
$('btnMapMenu').addEventListener('click', () => { drawBigMap(); $('bigMapPanel').classList.remove('hidden'); });
document.querySelector('[data-close-help]').addEventListener('click', () => $('helpPanel').classList.add('hidden'));
document.querySelector('[data-close-garage]').addEventListener('click', closeGarage);
document.querySelector('[data-close-map]').addEventListener('click', () => $('bigMapPanel').classList.add('hidden'));
document.querySelector('[data-close-pause]').addEventListener('click', closePause);
$('btnResume').addEventListener('click', closePause);
$('btnGaragePause').addEventListener('click', () => openGarage('pause'));
$('btnResetCar').addEventListener('click', () => { resetCarToRoad(); closePause(); });
$('btnQuitMenu').addEventListener('click', quitToMenu);
$('btnCamera').addEventListener('click', cycleCamera);
$('btnLights').addEventListener('click', () => {
  lightsMode = lightsMode === 'on' ? 'off' : 'on';
  setHeadlights(lightsMode === 'on');
});
$('btnSound').addEventListener('click', toggleSound);
$('btnMap').addEventListener('click', () => toggleBigMap());
$('btnPause').addEventListener('click', () => (mode === 'playing' ? openPause() : closePause()));
$('btnPhoto').addEventListener('click', togglePhoto);
$('photoDone').addEventListener('click', exitPhoto);
$('photoAuto').addEventListener('click', (e) => {
  photo.auto = !photo.auto;
  e.currentTarget.classList.toggle('on', photo.auto);
});
$('photoFilter').addEventListener('click', () => {
  photo.filterIdx = (photo.filterIdx + 1) % PHOTO_FILTERS.length;
  applyPhotoFilter();
});
$('missionBanner').addEventListener('click', acceptMission);
$('minimapWrap').addEventListener('click', () => toggleBigMap(true));

function toggleSound() {
  save.settings.sound = !save.settings.sound;
  audio.setMuted(!save.settings.sound);
  $('setSound').checked = save.settings.sound;
  $('btnSound').textContent = save.settings.sound ? '🔊' : '🔇';
  $('btnSound').classList.toggle('off', !save.settings.sound);
  persist();
  toast(save.settings.sound ? '🔊 Sound on' : '🔇 Sound muted');
}

// settings wiring
function applyQuality() {
  const q = save.settings.quality;
  useBloom = q === 'high';
  composer.setPixelRatio(q === 'high' ? Math.min(devicePixelRatio, 2) : q === 'medium' ? Math.min(devicePixelRatio, 1.5) : 1);
  composer.setSize(innerWidth, innerHeight);
  if (q === 'high') {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    sun.castShadow = true;
    if (sun.shadow.mapSize.x !== 2048) { sun.shadow.mapSize.set(2048, 2048); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  } else if (q === 'medium') {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    sun.castShadow = true;
    if (sun.shadow.mapSize.x !== 1024) { sun.shadow.mapSize.set(1024, 1024); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  } else {
    renderer.setPixelRatio(1);
    sun.castShadow = false;
  }
}
function updateTuningLabels() {
  $('setSteerSpeedVal').textContent = Number(save.tuning.steer).toFixed(2) + '×';
  $('setBrakeBiasVal').textContent = Math.round(save.tuning.brakeBias) + '%';
  $('setDiffVal').textContent = Math.round(save.tuning.diff) + '%';
  $('setAeroVal').textContent = Number(save.tuning.aero).toFixed(1) + '×';
}
function applySettingsToUI() {
  $('setTraffic').value = save.settings.traffic;
  $('setTrafficVal').textContent = `${save.settings.traffic} cars`;
  $('setQuality').value = save.settings.quality;
  $('setTimeSpeed').value = String(save.settings.timeSpeed);
  $('setShake').checked = save.settings.shake;
  $('setSound').checked = save.settings.sound;
  $('setAutoMission').checked = save.settings.autoMission;
  $('btnSound').textContent = save.settings.sound ? '🔊' : '🔇';
  $('btnSound').classList.toggle('off', !save.settings.sound);
  $('setWeather').value = save.settings.weather || 'clear';
  $('setABS').checked = save.settings.abs !== false;
  $('setTC').checked = save.settings.tc !== false;
  $('setSC').checked = save.settings.sc !== false;
  $('setSteerSpeed').value = save.tuning.steer;
  $('setBrakeBias').value = save.tuning.brakeBias;
  $('setDiff').value = save.tuning.diff;
  $('setAero').value = save.tuning.aero;
  updateTuningLabels();
}
applySettingsToUI();
applyQuality();

$('setTraffic').addEventListener('input', (e) => {
  save.settings.traffic = parseInt(e.target.value, 10);
  $('setTrafficVal').textContent = `${save.settings.traffic} cars`;
  applyTrafficVisibility();
  persist();
});
$('setQuality').addEventListener('change', (e) => { save.settings.quality = e.target.value; applyQuality(); persist(); });
$('setTimeSpeed').addEventListener('change', (e) => { save.settings.timeSpeed = parseFloat(e.target.value); persist(); });
$('setShake').addEventListener('change', (e) => { save.settings.shake = e.target.checked; persist(); });
$('setSound').addEventListener('change', (e) => {
  save.settings.sound = e.target.checked;
  audio.setMuted(!save.settings.sound);
  $('btnSound').textContent = save.settings.sound ? '🔊' : '🔇';
  $('btnSound').classList.toggle('off', !save.settings.sound);
  persist();
});
$('setAutoMission').addEventListener('change', (e) => {
  save.settings.autoMission = e.target.checked;
  persist();
  if (save.settings.autoMission && mission && mission.state === 'offer') acceptMission();
});
$('setWeather').addEventListener('change', (e) => {
  save.settings.weather = e.target.value;
  persist();
  refreshEnvironment();
  const names = { clear: '☀️ Clear skies', overcast: '☁️ Overcast', rain: '🌧️ Rain — roads are wet, grip is down' };
  toast(names[save.settings.weather]);
});
$('setABS').addEventListener('change', (e) => {
  save.settings.abs = e.target.checked; persist();
  toast(e.target.checked ? 'ABS on' : '⚠️ ABS off — wheels can lock up under hard braking');
});
$('setTC').addEventListener('change', (e) => {
  save.settings.tc = e.target.checked; persist();
  toast(e.target.checked ? 'Traction control on' : '⚠️ TC off — expect wheelspin off the line');
});
$('setSC').addEventListener('change', (e) => {
  save.settings.sc = e.target.checked; persist();
  toast(e.target.checked ? 'Stability control on' : '⚠️ Stability off — the car will happily spin (counter-steer!)');
});
$('setSteerSpeed').addEventListener('input', (e) => { save.tuning.steer = parseFloat(e.target.value); updateTuningLabels(); persist(); });
$('setBrakeBias').addEventListener('input', (e) => { save.tuning.brakeBias = parseInt(e.target.value, 10); updateTuningLabels(); persist(); });
$('setDiff').addEventListener('input', (e) => { save.tuning.diff = parseInt(e.target.value, 10); updateTuningLabels(); persist(); });
$('setAero').addEventListener('input', (e) => { save.tuning.aero = parseFloat(e.target.value); updateTuningLabels(); persist(); });

document.querySelectorAll('[data-time]').forEach((btn) => {
  btn.addEventListener('click', () => {
    save.timeOfDay = parseFloat(btn.dataset.time);
    persist();
    toast(`🕒 Time set to ${btn.textContent.trim()}`);
  });
});

// ------------------------------------------------------------------- resize
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

// ------------------------------------------------------------------- main loop
const clock = new THREE.Clock();
let elapsed = 0;
let firstFrame = true;
let hudTick = 0;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  elapsed += dt;

  if (mode !== 'paused') {
    const advanceTime = mode === 'playing' || mode === 'menu';
    updateDayNight(dt, advanceTime);
    world.updateTrafficLights(elapsed);
    world.cloudGroup.rotation.y += dt * 0.0022;

    const trafficActive = activeTraffic();
    for (let i = 0; i < trafficActive.length; i++) {
      const t = trafficActive[i];
      t.update(dt, trafficActive);
      t.glow.material.opacity = nightFactor * 0.55;
      t.group.userData.headMat.emissiveIntensity = 0.5 + nightFactor * 2.6;
      // recycle cars that end up very far away
      const d = Math.hypot(t.group.position.x - player.group.position.x, t.group.position.z - player.group.position.z);
      if (d > 520 && mode === 'playing') t.spawn(false);
    }
    updatePedestrians(dt);

    if (mode === 'playing') {
      if (!photoMode) updatePlayer(dt);
      if (!photoMode) updateMission(dt);
      updateRepair(dt);
      smokePool.update(dt);
      sparkPool.update(dt);
      // beacon animation
      if (beacon.visible) {
        const gem = beacon.getObjectByName('gem');
        if (gem) { gem.rotation.y += dt * 2.2; gem.position.y = 5.2 + Math.sin(elapsed * 2.4) * 0.5; }
      }
      // audio
      const skid = clamp((Math.abs(player.vl) - 1.6) / 7, 0, 1) * clamp(Math.abs(player.vf) / 16, 0, 1);
      if (photoMode) audio.update(0, 0, 0, 0, false);
      else audio.update(player.rpm, Math.abs(player.vf) / (player.spec?.topSpeed || 50), readInput().throttle, skid, true);
      // HUD (throttled text bits at ~30Hz)
      hudTick += dt;
      if (hudTick > 0.033) {
        hudTick = 0;
        updateSpeedoHUD(readInput());
        $('indHandbrake').classList.toggle('on', readInput().handbrake);
      }
      if (!$('bigMapPanel').classList.contains('hidden')) drawBigMap();
    } else {
      // menu idle: engine off, keep particles calm
      audio.update(0, 0, 0, 0, false);
      smokePool.update(dt);
      sparkPool.update(dt);
    }
  } else {
    audio.update(0, 0, 0, 0, false);
  }

  shakeAmt *= Math.exp(-3.2 * dt);
  flashAmt *= Math.exp(-4.5 * dt);
  $('damageVignette').style.opacity = clamp(player.damage / 100 * 0.5 + flashAmt * 0.55, 0, 0.85);
  $('flashVignette').style.opacity = flashAmt * 0.8;

  updateCamera(dt);
  if (mode === 'playing') drawMinimap();

  if (useBloom) composer.render();
  else renderer.render(scene, camera);
  if (firstFrame) {
    firstFrame = false;
    $('loading').style.display = 'none';
  }
}

// initial camera framing (menu orbit anchor)
camPos.set(SPAWN.x + Math.sin(menuOrbitA) * 10.5, 2.4, SPAWN.z + Math.cos(menuOrbitA) * 10.5);
setHeadlights(false);
updateDayNight(0, false);
animate();
