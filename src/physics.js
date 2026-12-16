import * as THREE from 'three';

/**
 * Vehicle dynamics: a per-axle bicycle tire model in the wheel frame.
 *
 * Body frame: u = forward speed, v = leftward speed, r = yaw rate (positive = turning left).
 * Each axle's contact-patch velocity is decomposed into the wheel plane, slip angles are
 * formed there, tire forces are built with a friction ellipse (combined slip), then rotated
 * back into the body frame — so force direction, scrub deceleration, load transfer, locked
 * wheels, wheelspin and handbrake oversteer all emerge from the model instead of being faked.
 *
 * Longitudinal: torque-curve engine with gear ratios derived from each car's gear speeds,
 * traction/ABS limits per axle, engine braking, aero drag and rolling resistance.
 */

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const G = 9.81;

export function makeDriveState() {
  return {
    // kinematic / body state
    u: 0, v: 0, r: 0,
    steerAngle: 0,
    // gearbox
    gearIdx: 0, reverse: false, shiftTimer: 0, rpm: 1000, fwDrive: 0,
    // wheel lock (ABS off)
    lockF: 0, lockR: 0, lockedF: false, lockedR: false,
    // visuals / telemetry
    wheelAngF: 0, wheelAngR: 0,
    alphaF: 0, alphaR: 0,
    slipF: 0, slipR: 0,
    axSmooth: 0, aySmooth: 0,
    brakeHeat: 0,
  };
}

/** Total (gearbox × final drive) ratio that yields ~7200 rpm at that gear's top speed. */
export function gearRatioTotal(spec, idx) {
  const v = spec.gearSpeeds[clamp(idx | 0, 0, spec.gearSpeeds.length - 1)];
  return 754.0 / (v / spec.wheelR);
}

const TORQUE_PTS = [[1000, 0.72], [2500, 0.95], [4500, 1.0], [6000, 0.95], [7500, 0.78]];
export function torqueAt(rpm, spec) {
  const t = spec.torque;
  if (rpm <= TORQUE_PTS[0][0]) return t * TORQUE_PTS[0][1];
  for (let i = 0; i < TORQUE_PTS.length - 1; i++) {
    const [r0, f0] = TORQUE_PTS[i], [r1, f1] = TORQUE_PTS[i + 1];
    if (rpm >= r0 && rpm <= r1) return t * (f0 + (f1 - f0) * (rpm - r0) / (r1 - r0));
  }
  return t * TORQUE_PTS[TORQUE_PTS.length - 1][1];
}

/**
 * Advance the vehicle by one substep h (seconds).
 * @param {object} p player-like object: {spec, heading, vel{x,z}, group.position{x,z}, drive}
 * @param {number} h substep seconds (<= ~1/240 recommended)
 * @param {object} inp {steer -1..1 (left +), throttle 0..1, brake 0..1, handbrake bool}
 * @param {object} env {abs,tc,sc,muFactor,rolling,tuning:{steer,brakeBias,diff,aero}}
 * @returns {object} telemetry for visuals/HUD
 */
export function stepVehicle(p, h, inp, env) {
  const s = p.spec;
  const d = (p.drive ||= makeDriveState());
  const tun = env.tuning || { steer: 1, brakeBias: 60, diff: 50, aero: 1 };
  const a = s.cgFront, b = s.cgRear, L = a + b;
  const m = s.mass;
  const Iz = m * a * b * 1.35;

  // --- body-frame velocities ---
  let fwdX = Math.sin(p.heading), fwdZ = Math.cos(p.heading);
  let leftX = Math.cos(p.heading), leftZ = -Math.sin(p.heading);
  let u = p.vel.x * fwdX + p.vel.z * fwdZ;
  let v = p.vel.x * leftX + p.vel.z * leftZ;
  let r = d.r;
  const spdTot = Math.hypot(u, v);
  const mu = s.mu * (env.muFactor ?? 1);

  // --- loads (static + longitudinal transfer + downforce) ---
  const downTotal = (s.aeroDown || 0) * u * u * (tun.aero ?? 1);
  const downFrontFrac = s.aeroDownFront ?? 0.4;
  const transfer = clamp(m * d.axSmooth * s.cgHeight / L, -6000, 6000);
  const Fzf = Math.max(650, m * G * b / L - transfer + downTotal * downFrontFrac);
  const Fzr = Math.max(650, m * G * a / L + transfer + downTotal * (1 - downFrontFrac));

  // --- steering (speed-sensitive lock, ESC cap, rack rate) ---
  const maxSteer = clamp((0.06 + 0.50 / (1 + Math.pow(spdTot / 8, 1.8))) * (tun.steer || 1), 0.03, 0.72);
  let dTarget = inp.steer * maxSteer;
  if (env.sc && spdTot > 8) {
    const dCap = Math.atan(1.15 * mu * G * L / Math.max(spdTot * spdTot, 1));
    dTarget = clamp(dTarget, -dCap, dCap);
  }
  const rackRate = lerp(3.4, 1.1, clamp(spdTot / 45, 0, 1));
  d.steerAngle += clamp(dTarget - d.steerAngle, -rackRate * h, rackRate * h);
  const delta = d.steerAngle;

  // --- gearbox ---
  const reverseRequested = inp.brake > 0.05 && inp.throttle < 0.05 && u < 0.4 && spdTot < 7;
  if (reverseRequested) d.reverse = true;
  if (d.reverse && u > 0.2) d.reverse = false;
  if (!d.reverse) d.reverse = d.reverse && u < -0.3;
  if (d.shiftTimer > 0) d.shiftTimer -= h;

  let ratio;
  if (d.reverse) {
    ratio = gearRatioTotal(s, 0) * 0.62;
  } else {
    const maxG = s.gearSpeeds.length - 1;
    while (d.gearIdx < maxG && spdTot > s.gearSpeeds[d.gearIdx] * 0.98) d.gearIdx++;
    const rpmPrev = clamp(Math.abs(d.fwDrive) / s.wheelR * gearRatioTotal(s, d.gearIdx) * 60 / (2 * Math.PI), 900, 7600);
    if (rpmPrev > 7150 && d.gearIdx < maxG && inp.throttle > 0.05 && d.shiftTimer <= 0) {
      d.gearIdx++; d.shiftTimer = 0.16;
    } else if (d.gearIdx > 0 && spdTot < s.gearSpeeds[d.gearIdx - 1] * 0.42 && d.shiftTimer <= 0) {
      d.gearIdx--; d.shiftTimer = 0.12;
    }
    ratio = gearRatioTotal(s, d.gearIdx);
  }
  let rpm = clamp(Math.abs(d.fwDrive) / s.wheelR * ratio * 60 / (2 * Math.PI), 900, 7600);
  const driveInput = d.reverse ? inp.brake : inp.throttle;
  if (spdTot < 3) rpm = Math.max(rpm, 1100 + driveInput * 2600);
  d.rpm = rpm;

  // --- engine force (torque curve, power cap, top-speed governor) ---
  let engForce = 0;
  if (driveInput > 0.02 && d.shiftTimer <= 0) {
    let F = torqueAt(rpm, s) * ratio / s.wheelR * 0.88 * driveInput;
    const pwr = s.powerKw * 1000 * 1.06;
    if (spdTot > 3) F = Math.min(F, pwr / spdTot);
    if (!d.reverse && u > s.topSpeed) F *= Math.max(0, 1 - (u - s.topSpeed) / 3);
    if (d.reverse && u < -11) F = 0;
    engForce = d.reverse ? -F : F;
  }
  // engine braking when the throttle is lifted (signed body-forward force)
  let engBrakeTotal = 0;
  if (driveInput < 0.05 && spdTot > 0.3) {
    const mag = clamp(200 + ratio * 40, 0, 2600);
    engBrakeTotal = -Math.sign(u) * mag; // opposes the direction of travel
  }
  const totalReq = engForce + engBrakeTotal;

  // drivetrain split (diff tuning shifts AWD balance rearward with lock)
  let frontShare;
  if (s.drive === 'FWD') frontShare = 1;
  else if (s.drive === 'RWD') frontShare = 0;
  else frontShare = 0.5 - (((tun.diff ?? 50) / 100) - 0.5) * 0.18;
  const engF = totalReq * frontShare;
  const engR = totalReq * (1 - frontShare);
  const useEngineBrake = driveInput < 0.05 && spdTot > 0.3 && engForce === 0;
  const reqF = useEngineBrake ? engBrakeTotal * 0.58 : engF;
  const reqR = useEngineBrake ? engBrakeTotal * 0.42 : engR;

  // --- brakes + lock logic ---
  const braking = !d.reverse && u > 0.3 ? inp.brake : 0;
  const brakeTotal = braking * m * s.brake;
  const bias = clamp((tun.brakeBias ?? 60) / 100, 0.45, 0.78);
  const brakeF = brakeTotal * bias;
  const brakeR = brakeTotal * (1 - bias);

  if (env.abs) {
    d.lockF = Math.max(0, d.lockF - h * 8);
    d.lockR = Math.max(0, d.lockR - h * 8);
  } else {
    if (brakeF > mu * Fzf * 1.12 && spdTot > 3) d.lockF += h * 7; else d.lockF = Math.max(0, d.lockF - h * 3);
    if (brakeR > mu * Fzr * 1.12 && spdTot > 3) d.lockR += h * 7; else d.lockR = Math.max(0, d.lockR - h * 3);
  }
  d.lockedF = d.lockF >= 1;
  d.lockedR = d.lockR >= 1 || inp.handbrake;
  if (inp.handbrake) d.lockR = 1;

  // --- per-axle tire forces in the wheel frame ---
  function axle(reqEng, brakeMag, Fz, dist, isFront, locked) {
    const vAx = v + dist * r;
    const dl = isFront ? delta : 0;
    const cd = Math.cos(dl), sd = Math.sin(dl);
    const fw = u * cd + vAx * sd;
    const vw = -u * sd + vAx * cd;
    const alpha = Math.atan2(vw, Math.abs(fw));
    const cap = mu * Fz;
    let Fxw, Fyw;
    if (locked && Math.hypot(fw, vw) > 0.4) {
      const sp = Math.hypot(fw, vw);
      const muS = mu * 0.72 * Fz;
      Fxw = -muS * fw / sp;
      Fyw = -muS * vw / sp;
      d[isFront ? 'slipF' : 'slipR'] = 0;
    } else {
      const brakeDir = fw < 0 ? -1 : 1;
      Fxw = reqEng * cd - brakeMag * brakeDir;
      const capF = cap * (env.abs ? 1.0 : 1.12);
      Fxw = clamp(Fxw, -capF, capF);
      const C = Fz * 12;
      const fall = Math.exp(-Math.max(0, Math.abs(alpha) - 0.35) * 0.45);
      const latForce = (fx) => {
        const latCap = Math.sqrt(Math.max(cap * cap - fx * fx, (0.07 * cap) ** 2));
        return -latCap * Math.tanh(C * alpha / latCap) * fall;
      };
      Fyw = latForce(Fxw);
      const driven = s.drive === 'AWD' ? true : isFront ? s.drive === 'FWD' : s.drive === 'RWD';
      if (env.tc && driven) {
        const fxCap = Math.sqrt(Math.max(cap * cap - Fyw * Fyw, 0));
        if (Math.abs(Fxw) > fxCap) {
          Fxw = Math.sign(Fxw) * fxCap;
          Fyw = latForce(Fxw);
        }
      }
      const excess = Math.max(0, Math.abs(reqEng) - cap) / cap;
      let slipVal = driven ? clamp(excess, 0, 2) : 0;
      if (env.tc && driven) slipVal = Math.min(slipVal, 0.06);
      d[isFront ? 'slipF' : 'slipR'] = slipVal;
    }
    const Ffwd = Fxw * cd - Fyw * sd;
    const Flat = Fxw * sd + Fyw * cd;
    return { Ffwd, Flat, alpha, fw, vw };
  }

  const fAx = axle(reqF, brakeF, Fzf, a, true, d.lockedF);
  const rAx = axle(reqR, brakeR, Fzr, -b, false, d.lockedR);

  // --- assemble body forces ---
  let Fx = fAx.Ffwd + rAx.Ffwd;
  Fx -= 0.5 * 1.225 * s.CdA * u * Math.abs(u);
  const rolling = (env.rolling ?? 0.011) * m * G;
  if (Math.abs(u) > 0.05) Fx -= rolling * Math.sign(u);
  const Fy = fAx.Flat + rAx.Flat;

  const udot = Fx / m + v * r;
  const vdot = Fy / m - u * r;
  let rdot = (a * fAx.Flat - b * rAx.Flat) / Iz;

  // stability control: track a grip-limited yaw reference
  if (env.sc && Math.abs(u) > 2) {
    const rMax = mu * G / Math.max(spdTot, 3);
    const rRef = clamp(u * Math.tan(delta) / L, -rMax, rMax);
    const excess = r - rRef;
    if (Math.abs(excess) > 0.12) rdot -= excess * 7.0;
  }

  // --- integrate (semi-implicit), with low-speed kinematic blend ---
  const uOld = u, rOld = r;
  u += udot * h;
  v += vdot * h;
  r += rdot * h;
  r = clamp(r, -3.2, 3.2);
  const wDyn = clamp(spdTot / 3.5, 0, 1);
  if (wDyn < 1) {
    const rKin = u * Math.tan(delta) / L;
    r = rKin * (1 - wDyn) + r * wDyn;
    v *= Math.exp(-6 * (1 - wDyn) * h);
    if (Math.abs(u) < 0.05 && driveInput < 0.02 && !inp.handbrake) { u = 0; }
  }
  d.u = u; d.v = v; d.r = r;
  d.axSmooth = lerp(d.axSmooth, udot, 1 - Math.exp(-h * 10));
  d.aySmooth = lerp(d.aySmooth, vdot + uOld * rOld, 1 - Math.exp(-h * 10));
  d.alphaF = fAx.alpha; d.alphaR = rAx.alpha;
  d.fwDrive = s.drive === 'FWD' ? fAx.fw : s.drive === 'RWD' ? rAx.fw : (fAx.fw + rAx.fw) / 2;

  // heading + world velocity/position
  p.heading += r * h;
  fwdX = Math.sin(p.heading); fwdZ = Math.cos(p.heading);
  leftX = Math.cos(p.heading); leftZ = -Math.sin(p.heading);
  p.vel.x = fwdX * u + leftX * v;
  p.vel.z = fwdZ * u + leftZ * v;
  p.group.position.x += p.vel.x * h;
  p.group.position.z += p.vel.z * h;

  // wheel visual speeds (locked = 0, driven slip adds spin)
  const wF = d.lockedF ? 0 : u / s.wheelR + (s.drive !== 'RWD' ? d.slipF * 5 : 0);
  const wR = d.lockedR ? 0 : u / s.wheelR + (s.drive !== 'FWD' ? d.slipR * 5 : 0);
  d.wheelAngF += wF * h;
  d.wheelAngR += wR * h;

  // brake heat for disc glow
  const heatIn = braking * spdTot * 0.006;
  const cool = spdTot * 0.004 + 0.05;
  d.brakeHeat = clamp(d.brakeHeat + (heatIn - cool * d.brakeHeat) * h * 10, 0, 1);

  return {
    u, v, r,
    spdTot: Math.hypot(u, v),
    alphaF: fAx.alpha, alphaR: rAx.alpha,
    rpm: d.rpm,
    gear: d.reverse ? 0 : d.gearIdx + 1,
    reverse: d.reverse,
    lockedF: d.lockedF, lockedR: d.lockedR,
    slipF: d.slipF, slipR: d.slipR,
    ax: d.axSmooth, ay: d.aySmooth,
    steerAngle: delta,
    shifting: d.shiftTimer > 0,
  };
}

/**
 * Tire marks left on the road while sliding. Ring-buffer of quad segments,
 * one per wheel, fed by the physics telemetry each frame.
 */
export class SkidMarks {
  constructor(scene, capacity = 1600) {
    this.cap = capacity;
    this.head = 0;
    this.last = {};
    const verts = capacity * 4;
    this.positions = new Float32Array(verts * 3);
    this.alphas = new Float32Array(verts);
    const idx = [];
    for (let i = 0; i < capacity; i++) {
      const a0 = i * 4;
      idx.push(a0, a0 + 1, a0 + 2, a0, a0 + 2, a0 + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    geo.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: `
        attribute float aAlpha; varying float vA;
        void main(){ vA=aAlpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        varying float vA;
        void main(){ gl_FragColor = vec4(0.015,0.015,0.015, vA); }`,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
  }
  /** key: 'FL'|'FR'|'RL'|'RR'; (x,z) contact centre, (px,pz) car-left unit vector */
  addPoint(key, x, z, px, pz, width, strength) {
    const last = this.last[key];
    if (!last) { this.last[key] = { x, z, px, pz }; return; }
    const dx = x - last.x, dz = z - last.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.45) return; // keep the anchor until we've travelled far enough
    this.last[key] = { x, z, px, pz };
    if (dist > 4) return;    // teleport gap: restart the strip here
    const i = this.head;
    this.head = (this.head + 1) % this.cap;
    const v0 = i * 12;
    const hw = width / 2;
    const pts = [
      [last.x - last.px * hw, last.z - last.pz * hw],
      [last.x + last.px * hw, last.z + last.pz * hw],
      [x + px * hw, z + pz * hw],
      [x - px * hw, z - pz * hw],
    ];
    for (let k = 0; k < 4; k++) {
      this.positions[v0 + k * 3] = pts[k][0];
      this.positions[v0 + k * 3 + 1] = 0.03;
      this.positions[v0 + k * 3 + 2] = pts[k][1];
      this.alphas[i * 4 + k] = strength * 0.62;
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.aAlpha.needsUpdate = true;
  }
  reset(key) { delete this.last[key]; }
}
