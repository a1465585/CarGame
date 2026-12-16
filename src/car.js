import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/**
 * Car catalogue. Dimensions are in metres. The car model faces +Z
 * (front at +Z), which keeps `heading = atan2(dir.x, dir.z)` true.
 */
export const CARS_DB = [
  {
    id: 'swiftline',
    name: 'VHR Swiftline',
    type: 'Compact Hatch',
    desc: 'Nimble city hatch. Forgiving handling and a peppy turbo engine — perfect for learning these streets.',
    topSpeed: 47,        // m/s  (~169 km/h)
    accel: 5.4,         // m/s^2 at low speed
    brake: 13,
    mass: 1220, cgFront: 1.35, cgRear: 1.20, cgHeight: 0.48, drive: 'FWD',
    torque: 320, powerKw: 118, mu: 1.08, CdA: 1.85, aeroDown: 0.25, brakeBias: 0.62,
    gearSpeeds: [13, 20, 27, 35, 49],
    grip: 9.5,
    steerRate: 2.15,
    length: 4.15, width: 1.82, wheelbase: 2.55, wheelR: 0.33, groundClear: 0.16,
    cabinLen: 2.3, cabinH: 0.52, nose: 1.12, hoodSlope: 0.10,
    spoiler: false, scoop: false, suv: false,
  },
  {
    id: 'aurora',
    name: 'KTW Aurora GT',
    type: 'Executive Sedan',
    desc: 'A refined grand tourer with strong mid-range punch and excellent high-speed stability.',
    topSpeed: 56,        // ~202 km/h
    accel: 6.4,
    brake: 14,
    mass: 1680, cgFront: 1.45, cgRear: 1.45, cgHeight: 0.46, drive: 'RWD',
    torque: 550, powerKw: 280, mu: 1.15, CdA: 1.75, aeroDown: 0.5, brakeBias: 0.58,
    gearSpeeds: [15, 23, 31, 41, 50, 58],
    grip: 10.5,
    steerRate: 1.95,
    length: 4.85, width: 1.92, wheelbase: 2.9, wheelR: 0.35, groundClear: 0.15,
    cabinLen: 2.35, cabinH: 0.5, nose: 1.42, hoodSlope: 0.13,
    spoiler: false, scoop: false, suv: false,
  },
  {
    id: 'spectre',
    name: 'Spectre RS',
    type: 'Sports Coupé',
    desc: 'Lightweight, low and vicious. Huge top end, razor steering — and it loves to drift. Handle with care.',
    topSpeed: 68,        // ~245 km/h
    accel: 8.8,
    brake: 16,
    mass: 1350, cgFront: 1.30, cgRear: 1.40, cgHeight: 0.38, drive: 'RWD',
    torque: 650, powerKw: 420, mu: 1.30, CdA: 1.55, aeroDown: 1.15, brakeBias: 0.60,
    gearSpeeds: [16, 25, 34, 45, 56, 64, 71],
    grip: 11.5,
    steerRate: 2.35,
    length: 4.45, width: 1.98, wheelbase: 2.7, wheelR: 0.36, groundClear: 0.11,
    cabinLen: 1.9, cabinH: 0.42, nose: 1.52, hoodSlope: 0.2,
    spoiler: true, scoop: false, suv: false,
  },
  {
    id: 'titan',
    name: 'Titan BRX',
    type: 'Muscle SUV',
    desc: 'Big block V8, all-wheel drive and a chassis that shrugs off kerbs and fender-benders. Slow to turn, hard to stop — in a fun way.',
    topSpeed: 52,        // ~187 km/h
    accel: 7.0,
    brake: 12,
    mass: 2350, cgFront: 1.55, cgRear: 1.45, cgHeight: 0.62, drive: 'AWD',
    torque: 700, powerKw: 360, mu: 1.05, CdA: 2.6, aeroDown: 0.35, brakeBias: 0.58,
    gearSpeeds: [14, 22, 30, 39, 47, 54],
    grip: 8.0,
    steerRate: 1.55,
    length: 4.95, width: 2.08, wheelbase: 3.0, wheelR: 0.42, groundClear: 0.24,
    cabinLen: 2.9, cabinH: 0.62, nose: 1.5, hoodSlope: 0.05,
    spoiler: false, scoop: true, suv: true,
  },
];

export const PAINT_COLORS = [
  { name: 'Glacier White', hex: 0xf2f3f5 },
  { name: 'Midnight Black', hex: 0x17181c },
  { name: 'Crimson Red', hex: 0xb01e24 },
  { name: 'Azure Blue', hex: 0x1d4fa3 },
  { name: 'British Green', hex: 0x175230 },
  { name: 'Solar Orange', hex: 0xe8641b },
  { name: 'Champagne', hex: 0xc9b48a },
  { name: 'Stealth Grey', hex: 0x4a4d52 },
  { name: 'Royal Purple', hex: 0x5b2a86 },
  { name: 'Taxi Yellow', hex: 0xf2b705 },
];

// Shared assets (created lazily, reused by every car instance)
let _tireGeo = null, _rimGeo = null, _hubGeo = null;
let _glassMat = null, _blackMat = null, _chromeMat = null, _tireMat = null, _rimMat = null;
let _headMat = null, _tailMat = null, _indicatorMat = null, _plateMat = null, _grilleMat = null;
let _interiorMat = null;
let _seatMat = null, _dashMat = null, _screenMat = null, _caliperMat = null, _discBaseMat = null;

function makeTireTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#17181a'; x.fillRect(0, 0, 256, 64);
  for (let i = 0; i < 900; i++) {
    x.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`;
    x.fillRect(Math.random() * 256, Math.random() * 64, 2, 2);
  }
  x.strokeStyle = 'rgba(0,0,0,0.85)'; x.lineWidth = 5;
  for (let i = -2; i < 14; i++) { // chevron tread grooves
    x.beginPath(); x.moveTo(i * 24, 66); x.lineTo(i * 24 + 18, 0); x.stroke();
    x.beginPath(); x.moveTo(i * 24 + 18, 66); x.lineTo(i * 24, 0); x.stroke();
  }
  x.fillStyle = 'rgba(0,0,0,0.5)'; x.fillRect(0, 28, 256, 8); // centre rib
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(7, 1);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function sharedAssets() {
  if (_tireMat) return;
  const tireTex = makeTireTexture();
  _tireMat = new THREE.MeshStandardMaterial({ map: tireTex, bumpMap: tireTex, bumpScale: 0.4, roughness: 0.94, metalness: 0.02 });
  _rimMat = new THREE.MeshStandardMaterial({ color: 0xb9bec6, roughness: 0.28, metalness: 0.95 });
  _glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x2b3d4e, roughness: 0.05, metalness: 0.1, envMapIntensity: 1.7,
    clearcoat: 1, clearcoatRoughness: 0.04, transparent: true, opacity: 0.5, depthWrite: false,
  });
  _seatMat = new THREE.MeshStandardMaterial({ color: 0x26282d, roughness: 0.72, metalness: 0.05, envMapIntensity: 0.5 });
  _dashMat = new THREE.MeshStandardMaterial({ color: 0x191b1e, roughness: 0.88, metalness: 0.05, envMapIntensity: 0.4 });
  _screenMat = new THREE.MeshStandardMaterial({ color: 0x081318, emissive: 0x3fb9d8, emissiveIntensity: 1.1, roughness: 0.3 });
  _caliperMat = new THREE.MeshStandardMaterial({ color: 0xb02318, roughness: 0.42, metalness: 0.35 });
  _discBaseMat = new THREE.MeshStandardMaterial({ color: 0xa7adb5, roughness: 0.34, metalness: 0.95, emissive: 0xff3c00, emissiveIntensity: 0 });
  _blackMat = new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.55, metalness: 0.35 });
  _chromeMat = new THREE.MeshStandardMaterial({ color: 0xd7dbe0, roughness: 0.15, metalness: 1.0 });
  _grilleMat = new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 0.4, metalness: 0.6 });
  _interiorMat = new THREE.MeshStandardMaterial({ color: 0x222226, roughness: 0.95, metalness: 0 });
  _headMat = new THREE.MeshStandardMaterial({
    color: 0xfff6da, emissive: 0xffedb8, emissiveIntensity: 0.6, roughness: 0.2, metalness: 0.1,
  });
  _tailMat = new THREE.MeshStandardMaterial({
    color: 0x7a0d12, emissive: 0xd61a22, emissiveIntensity: 0.7, roughness: 0.25, metalness: 0.1,
  });
  _indicatorMat = new THREE.MeshStandardMaterial({
    color: 0xcc7a12, emissive: 0xff9500, emissiveIntensity: 0.35, roughness: 0.3,
  });
  _plateMat = new THREE.MeshStandardMaterial({ color: 0xe8eaec, roughness: 0.5, metalness: 0.1 });
}

function box(w, h, d, mat, x = 0, y = 0, z = 0, rounded = 0) {
  const geo = rounded > 0
    ? new RoundedBoxGeometry(w, h, d, 2, rounded)
    : new THREE.BoxGeometry(w, h, d);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/**
 * Build a detailed procedural car.
 * @param {object} spec  entry from CARS_DB (or any object with same fields)
 * @param {number} color paint colour hex
 * @param {object} [opts] { detail:boolean (false = cheap traffic car), plates:string }
 * @returns {THREE.Group} with userData: {wheelsFL... , steerGroups, spinGroups, tailMats, headMats, spec, length,width}
 */
export function buildCar(spec, color, opts = {}) {
  sharedAssets();
  const detail = opts.detail !== false;
  const L = spec.length, W = spec.width;
  const group = new THREE.Group();
  group.name = spec.id || 'car';

  const paintMat = new THREE.MeshPhysicalMaterial({
    color, metalness: 0.35, roughness: 0.32,
    clearcoat: 1.0, clearcoatRoughness: 0.08, envMapIntensity: 1.15,
  });

  // Per-car cloneable light materials so the player car can flash brakes / lights.
  const headMat = _headMat.clone();
  const tailMat = _tailMat.clone();

  const bodyBaseY = spec.groundClear + 0.28;      // centreline of the lower body
  const bodyH = 0.52 + (spec.suv ? 0.18 : 0);

  // ---- main lower body ----
  const mainBody = box(W, bodyH, L, paintMat, 0, bodyBaseY, 0, 0.09);
  group.add(mainBody);

  // shoulder / beltline slab (gives the sculpted side profile)
  const shoulder = box(W * 0.99, bodyH * 0.42, L * 0.97, paintMat, 0, bodyBaseY + bodyH * 0.34, 0, 0.08);
  group.add(shoulder);

  // sloped hood panel at the front
  const hoodLen = L * 0.34;
  const hood = box(W * 0.9, 0.09, hoodLen, paintMat, 0, bodyBaseY + bodyH * 0.52, L / 2 - hoodLen / 2, 0.04);
  hood.rotation.x = spec.hoodSlope;
  group.add(hood);

  if (spec.scoop) {
    const scoop = box(W * 0.34, 0.11, 0.55, _blackMat, 0, bodyBaseY + bodyH * 0.58 + 0.03, L / 2 - hoodLen - 0.15, 0.03);
    group.add(scoop);
  }

  // ---- cabin / greenhouse ----
  const nose = spec.nose ?? L * 0.3;
  const cabinCenterZ = L / 2 - nose - spec.cabinLen / 2;
  const cabinY = bodyBaseY + bodyH * 0.5 + spec.cabinH / 2;
  const cabinFrontZ = cabinCenterZ + spec.cabinLen / 2;
  const cabinRearZ = cabinCenterZ - spec.cabinLen / 2;
  const driverX = W * 0.19; // left-hand drive (local +X is the car's left)
  let steeringWheel = null;
  if (detail) {
    const inner = new THREE.Group();
    const ibox = (w, h, d, mat, x2, y2, z2, r2 = 0.03) => {
      const m = box(w, h, d, mat, x2, y2, z2, r2);
      m.castShadow = false; m.receiveShadow = false;
      inner.add(m); return m;
    };
    ibox(W * 0.82, 0.08, spec.cabinLen * 0.96, _dashMat, 0, cabinY - spec.cabinH * 0.4, cabinCenterZ); // floor
    ibox(W * 0.8, 0.3, 0.4, _dashMat, 0, cabinY - 0.03, cabinFrontZ - 0.3, 0.06); // dashboard
    ibox(0.52, 0.13, 0.22, _dashMat, driverX, cabinY + 0.08, cabinFrontZ - 0.42, 0.04); // instrument binnacle
    ibox(0.22, 0.2, 0.72, _dashMat, 0, cabinY - 0.2, cabinCenterZ + 0.22, 0.04); // centre console
    // infotainment screen
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.21), _screenMat);
    scr.position.set(0, cabinY + 0.1, cabinFrontZ - 0.47);
    scr.rotation.y = Math.PI; scr.rotation.x = 0.12;
    inner.add(scr);
    // steering column + wheel (driver side)
    const colGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.42, 8);
    const col = new THREE.Mesh(colGeo, _dashMat);
    col.position.set(driverX, cabinY, cabinFrontZ - 0.5);
    col.rotation.x = Math.PI / 2 - 0.42;
    inner.add(col);
    const swGroup = new THREE.Group();
    swGroup.position.set(driverX, cabinY - 0.02, cabinFrontZ - 0.66);
    swGroup.rotation.x = -0.42;
    const swSpin = new THREE.Group();
    const rim3 = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.024, 10, 28), _dashMat);
    swSpin.add(rim3);
    const spokeH = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.045, 0.03), _dashMat); swSpin.add(spokeH);
    const spokeV = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.19, 0.03), _dashMat);
    spokeV.position.y = -0.09; swSpin.add(spokeV);
    const hubGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.07, 12); hubGeo.rotateX(Math.PI / 2);
    swSpin.add(new THREE.Mesh(hubGeo, _blackMat));
    swGroup.add(swSpin);
    inner.add(swGroup);
    steeringWheel = swSpin;
    // seats
    for (const sx of [-W * 0.19, W * 0.19]) {
      ibox(0.54, 0.16, 0.58, _seatMat, sx, cabinY - spec.cabinH * 0.35, cabinCenterZ + 0.24, 0.05);
      const back = ibox(0.54, spec.cabinH * 0.85, 0.15, _seatMat, sx, cabinY - spec.cabinH * 0.05, cabinCenterZ - 0.08, 0.05);
      back.rotation.x = -0.16;
      const headr = ibox(0.3, 0.13, 0.12, _seatMat, sx, cabinY + spec.cabinH * 0.38, cabinCenterZ - 0.16, 0.04);
      headr.rotation.x = -0.16;
    }
    // rear bench
    ibox(W * 0.66, 0.16, 0.5, _seatMat, 0, cabinY - spec.cabinH * 0.37, cabinRearZ + 0.38, 0.05);
    const rback = ibox(W * 0.66, spec.cabinH * 0.8, 0.14, _seatMat, 0, cabinY - spec.cabinH * 0.02, cabinRearZ + 0.16, 0.05);
    rback.rotation.x = -0.13;
    // rear-view mirror
    ibox(0.34, 0.09, 0.03, _glassMat, 0, cabinY + spec.cabinH * 0.4, cabinFrontZ - 0.16, 0.01);
    group.add(inner);
  } else {
    // cheap dark core for traffic / parked cars
    const interior = box(W * 0.8, spec.cabinH * 0.92, spec.cabinLen * 0.96, _interiorMat, 0, cabinY, cabinCenterZ, 0.06);
    interior.castShadow = false;
    group.add(interior);
  }
  // glasshouse (smoked, transparent so the interior reads)
  const glass = box(W * 0.84, spec.cabinH, spec.cabinLen, _glassMat, 0, cabinY, cabinCenterZ, 0.1);
  glass.castShadow = false;
  glass.renderOrder = 4;
  group.add(glass);
  // roof panel in body colour with pillars of glass showing at the edges
  const roof = box(W * 0.78, 0.07, spec.cabinLen * 0.86, paintMat, 0, cabinY + spec.cabinH / 2 + 0.02, cabinCenterZ, 0.03);
  group.add(roof);
  if (spec.suv) {
    // roof rails
    for (const s of [-1, 1]) {
      const rail = box(0.05, 0.05, spec.cabinLen * 0.8, _chromeMat, s * W * 0.34, cabinY + spec.cabinH / 2 + 0.09, cabinCenterZ + 0.05);
      group.add(rail);
    }
  }

  if (detail) {
    group.add(box(W * 0.96, 0.05, 0.36, _blackMat, 0, spec.groundClear + 0.06, L / 2 - 0.08, 0.02)); // front splitter
    for (const s of [-1, 1]) group.add(box(0.07, 0.13, spec.cabinLen * 0.9, _blackMat, s * (W / 2 - 0.01), spec.groundClear + 0.1, cabinCenterZ));
    group.add(box(W * 0.8, 0.15, 0.3, _blackMat, 0, spec.groundClear + 0.1, -L / 2 + 0.04, 0.02)); // diffuser
    for (let i = -2; i <= 2; i++) group.add(box(0.03, 0.2, 0.26, _blackMat, i * W * 0.17, spec.groundClear + 0.12, -L / 2 - 0.02));
  }

  // ---- front & rear fascias ----
  const frontZ = L / 2;
  group.add(box(W * 0.72, 0.22, 0.06, _grilleMat, 0, bodyBaseY + 0.02, frontZ + 0.012, 0.02)); // grille
  group.add(box(W * 0.98, 0.2, 0.14, _blackMat, 0, spec.groundClear + 0.12, frontZ - 0.02, 0.04)); // front bumper/valance
  group.add(box(W * 0.98, 0.2, 0.14, _blackMat, 0, spec.groundClear + 0.13, -frontZ + 0.02, 0.04)); // rear bumper

  // headlights
  const headGeo = new RoundedBoxGeometry(W * 0.22, 0.13, 0.06, 2, 0.02);
  for (const s of [-1, 1]) {
    const hl = new THREE.Mesh(headGeo, headMat);
    hl.position.set(s * W * 0.33, bodyBaseY + bodyH * 0.28, frontZ + 0.015);
    hl.rotation.y = -s * 0.12;
    group.add(hl);
    const ind = new THREE.Mesh(new THREE.BoxGeometry(W * 0.1, 0.07, 0.05), _indicatorMat);
    ind.position.set(s * W * 0.46, bodyBaseY + bodyH * 0.28, frontZ + 0.005);
    group.add(ind);
  }
  // taillight bar
  const tail = new THREE.Mesh(new RoundedBoxGeometry(W * 0.82, 0.11, 0.06, 2, 0.02), tailMat);
  tail.position.set(0, bodyBaseY + bodyH * 0.34, -frontZ - 0.015);
  group.add(tail);
  // licence plate
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.13, 0.02), _plateMat);
  plate.position.set(0, bodyBaseY - 0.08, -frontZ - 0.06);
  group.add(plate);

  // exhaust tips
  const exGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.16, 10);
  exGeo.rotateX(Math.PI / 2);
  for (const s of [-1, 1]) {
    const ex = new THREE.Mesh(exGeo, _chromeMat);
    ex.position.set(s * W * 0.3, spec.groundClear + 0.14, -frontZ - 0.05);
    group.add(ex);
  }

  // mirrors + handles (detail cars only)
  if (detail) {
    for (const s of [-1, 1]) {
      const stalk = box(0.16, 0.035, 0.035, _blackMat, s * (W / 2 + 0.05), cabinY + 0.08, cabinCenterZ + spec.cabinLen / 2 - 0.12);
      const mir = box(0.05, 0.11, 0.19, paintMat, s * (W / 2 + 0.13), cabinY + 0.1, cabinCenterZ + spec.cabinLen / 2 - 0.12, 0.02);
      group.add(stalk, mir);
      for (let i = 0; i < 2; i++) {
        const hz = cabinCenterZ + spec.cabinLen * (0.22 - i * 0.42);
        group.add(box(0.02, 0.035, 0.17, _blackMat, s * (W / 2 + 0.005), bodyBaseY + bodyH * 0.42, hz));
      }
    }
  }

  // spoiler (sports cars)
  if (spec.spoiler) {
    const wz = -L / 2 + 0.28;
    const wy = bodyBaseY + bodyH * 0.62;
    for (const s of [-1, 1]) group.add(box(0.05, 0.22, 0.16, _blackMat, s * W * 0.3, wy, wz));
    const wing = box(W * 0.92, 0.045, 0.3, paintMat, 0, wy + 0.14, wz - 0.04, 0.02);
    wing.rotation.x = 0.1;
    group.add(wing);
  }

  // dark underbody tray so the chassis reads properly from low angles
  const tray = box(W * 0.9, 0.16, L * 0.92, _blackMat, 0, spec.groundClear + 0.02, 0);
  tray.castShadow = false;
  group.add(tray);

  // ---- wheels ----
  const steerGroups = [], spinGroups = [];
  const wheelPositions = [
    { x: -W / 2 + 0.02, z: spec.wheelbase / 2 },   // FL
    { x: W / 2 - 0.02, z: spec.wheelbase / 2 },    // FR
    { x: -W / 2 + 0.02, z: -spec.wheelbase / 2 },  // RL
    { x: W / 2 - 0.02, z: -spec.wheelbase / 2 },   // RR
  ];
  const discMat = _discBaseMat.clone();
  const tireGeo = new THREE.CylinderGeometry(spec.wheelR, spec.wheelR, spec.wheelR * 0.72 * (spec.tireW || 1), 24);
  tireGeo.rotateZ(Math.PI / 2);
  const discGeo = new THREE.CylinderGeometry(spec.wheelR * 0.58, spec.wheelR * 0.58, 0.045, 20);
  discGeo.rotateZ(Math.PI / 2);
  const lipGeo = new THREE.TorusGeometry(spec.wheelR * 0.6, 0.03, 8, 24);
  lipGeo.rotateY(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(spec.wheelR * 0.58, spec.wheelR * 0.58, spec.wheelR * 0.74, 12);
  rimGeo.rotateZ(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(spec.wheelR * 0.16, spec.wheelR * 1.02, spec.wheelR * 0.2);
  for (let i = 0; i < wheelPositions.length; i++) {
    const wp = wheelPositions[i];
    const steerG = new THREE.Group();
    steerG.position.set(wp.x, spec.wheelR, wp.z);
    const spinG = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, _tireMat);
    tire.castShadow = true;
    spinG.add(tire);
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.x = -Math.sign(wp.x) * 0.05;
    spinG.add(disc);
    if (detail) {
      const caliper = box(0.08, 0.2, 0.15, _caliperMat, -Math.sign(wp.x) * 0.05, spec.wheelR * 0.16, -spec.wheelR * 0.4, 0.02);
      caliper.castShadow = false;
      steerG.add(caliper);
      const lip = new THREE.Mesh(lipGeo, _chromeMat);
      lip.position.x = Math.sign(wp.x) * spec.wheelR * 0.32;
      spinG.add(lip);
    }
    if (detail || i < 2) {
      const rim = new THREE.Mesh(rimGeo, _rimMat);
      spinG.add(rim);
      for (let k = 0; k < 5; k++) {
        const spoke = new THREE.Mesh(spokeGeo, _rimMat);
        spoke.rotation.x = (k / 5) * Math.PI * 2;
        spinG.add(spoke);
      }
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(spec.wheelR * 0.16, spec.wheelR * 0.16, spec.wheelR * 0.8, 10), _chromeMat);
      hub.geometry.rotateZ(Math.PI / 2);
      spinG.add(hub);
    }
    steerG.add(spinG);
    group.add(steerG);
    steerGroups.push(steerG);
    spinGroups.push(spinG);
  }

  group.userData = {
    spec, paintMat, headMat, tailMat,
    steerGroups, spinGroups, discMat, steeringWheel,
    cabinCenterZ, cabinFrontZ: cabinCenterZ + spec.cabinLen / 2, driverX: W * 0.19, cabinY,
    wheelR: spec.wheelR,
    length: L, width: W,
    headlightLocalPos: [
      new THREE.Vector3(-W * 0.33, bodyBaseY + bodyH * 0.28, frontZ + 0.05),
      new THREE.Vector3(W * 0.33, bodyBaseY + bodyH * 0.28, frontZ + 0.05),
    ],
    hoodWorldY: bodyBaseY + bodyH * 0.55,
  };
  return group;
}

/** Cheap random traffic-car specification based on a catalogue car. */
export function randomTrafficSpec(rng) {
  const base = CARS_DB[Math.floor(rng() * CARS_DB.length)];
  // Slight per-car variation so traffic doesn't look cloned.
  return {
    ...base,
    length: base.length * (0.96 + rng() * 0.1),
    width: base.width * (0.97 + rng() * 0.06),
  };
}
