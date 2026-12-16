import * as THREE from 'three';

/** World layout constants (metres) */
export const CELL = 72;                    // spacing between road centrelines
export const ROAD_W = 16;                  // road width (4 lanes)
export const ROAD_COORDS = [];             // [-288 ... 288]
for (let v = -288; v <= 288; v += CELL) ROAD_COORDS.push(v);
export const CITY_HALF = 304;              // city slab half-size
export const WORLD_SPAN = 780;             // textured ground span (-390..390)
export const BLOCK_CENTERS = [];
for (let i = 0; i < ROAD_COORDS.length - 1; i++) BLOCK_CENTERS.push((ROAD_COORDS[i] + ROAD_COORDS[i + 1]) / 2);

// Lane offset (centre of the right-hand carriageway) used by traffic & parking
export const LANE_OFF = 3.8;

/** Deterministic RNG so the city is identical on every load. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Rotate a heading direction vector to its right-hand side. */
export function rightOf(dx, dz) { return { x: -dz, z: dx }; }

// ---------------------------------------------------------------- textures

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function makeFacadeVariant(rng, base, opts = {}) {
  const S = 256;
  const mapC = canvas(S, S), emC = canvas(S, S);
  const m = mapC.getContext('2d'), e = emC.getContext('2d');
  const glassy = !!opts.glassy;
  m.fillStyle = base; m.fillRect(0, 0, S, S);
  // subtle grime / brick noise
  for (let i = 0; i < 900; i++) {
    m.fillStyle = `rgba(${rng() > 0.5 ? '255,255,255' : '0,0,0'},${0.03 + rng() * 0.05})`;
    m.fillRect(rng() * S, rng() * S, 2 + rng() * 5, 1 + rng() * 3);
  }
  e.fillStyle = '#000'; e.fillRect(0, 0, S, S);

  const cols = glassy ? 5 : 4, rows = 4;
  const mx = 14, my = 12, gw = (S - mx * 2), gh = (S - my * 2);
  const cw = gw / cols, ch = gh / rows;
  for (let ix = 0; ix < cols; ix++) {
    for (let iy = 0; iy < rows; iy++) {
      const x = mx + ix * cw + cw * 0.16, y = my + iy * ch + ch * 0.18;
      const w = cw * (glassy ? 0.72 : 0.62), h = ch * (glassy ? 0.66 : 0.6);
      // window glass
      const g = m.createLinearGradient(x, y, x + w, y + h);
      const hue = glassy ? ['#2c4256', '#3d5a73', '#24384c'] : ['#2a3542', '#36434f', '#212b36', '#46545f'];
      g.addColorStop(0, hue[Math.floor(rng() * hue.length)]);
      g.addColorStop(1, '#141b24');
      m.fillStyle = g; m.fillRect(x, y, w, h);
      // sky reflection streak
      m.fillStyle = 'rgba(200,225,245,0.20)';
      m.beginPath();
      m.moveTo(x + w * 0.15, y + h); m.lineTo(x + w * 0.5, y); m.lineTo(x + w * 0.72, y); m.lineTo(x + w * 0.37, y + h);
      m.closePath(); m.fill();
      // mullions
      m.fillStyle = 'rgba(10,12,14,0.55)';
      m.fillRect(x + w / 2 - 1, y, 2, h);
      // lit window for the night emissive map (~32% lit)
      if (rng() < 0.32) {
        const warm = rng() > 0.18;
        e.fillStyle = warm ? `rgba(255,${165 + Math.floor(rng() * 45)},80,${0.75 + rng() * 0.25})` : 'rgba(200,225,255,0.9)';
        e.fillRect(x, y, w, h);
        if (rng() > 0.6) { // half-lit / blind drawn
          e.fillStyle = 'rgba(0,0,0,0.55)';
          e.fillRect(x, y, w, h * (0.3 + rng() * 0.4));
        }
      } else if (rng() < 0.18) {
        e.fillStyle = 'rgba(120,160,200,0.12)';
        e.fillRect(x, y, w, h);
      }
    }
  }
  // floor slab lines
  m.fillStyle = 'rgba(0,0,0,0.16)';
  for (let iy = 0; iy <= rows; iy++) m.fillRect(0, my + iy * ch - 1, S, 2);

  const map = new THREE.CanvasTexture(mapC);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const emissiveMap = new THREE.CanvasTexture(emC);
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({
    map, emissiveMap, emissive: 0xffffff, emissiveIntensity: 0,
    roughness: glassy ? 0.35 : 0.85, metalness: glassy ? 0.55 : 0.05,
  });
  return mat;
}

function makeGlowTexture() {
  const c = canvas(128, 128);
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.4)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function makeSignTexture(text, sub, bg, fg) {
  const c = canvas(512, 128);
  const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, 512, 128);
  x.fillStyle = fg; x.textAlign = 'center';
  x.font = '700 52px system-ui, Arial, sans-serif';
  x.fillText(text, 256, 58);
  x.font = '400 25px system-ui, Arial, sans-serif';
  x.globalAlpha = 0.85;
  x.fillText(sub, 256, 98);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Ground painting -----------------------------------------------------------

function worldToPx(v, size) { return ((v + WORLD_SPAN / 2) / WORLD_SPAN) * size; }

function drawGround(size, detailed) {
  const rng = mulberry32(1337);
  const c = canvas(size, size);
  const x = c.getContext('2d');
  const S = size / WORLD_SPAN;
  const R = (wx, wz, w, d, fill) => { x.fillStyle = fill; x.fillRect(worldToPx(wx, size), worldToPx(wz, size), w * S, d * S); };

  // base grass with patchiness
  x.fillStyle = detailed ? '#587040' : '#5d7a4a';
  x.fillRect(0, 0, size, size);
  if (detailed) {
    for (let i = 0; i < 2600; i++) {
      x.fillStyle = `rgba(${rng() > 0.5 ? '255,255,220' : '10,40,10'},${0.04 + rng() * 0.05})`;
      const px = rng() * size, py = rng() * size, s = 3 + rng() * 16;
      x.fillRect(px, py, s, s * 0.6);
    }
  }
  // city slab (pavement)
  R(-CITY_HALF, -CITY_HALF, CITY_HALF * 2, CITY_HALF * 2, detailed ? '#92989c' : '#8b9094');

  const half = CELL / 2 - ROAD_W / 2; // 28

  // blocks
  for (const bx of BLOCK_CENTERS) for (const bz of BLOCK_CENTERS) {
    const key = `${bx},${bz}`;
    const type = BLOCK_TYPES.get(key) || 'buildings';
    if (type === 'park') {
      R(bx - half, bz - half, half * 2, half * 2, detailed ? '#5f8a47' : '#67955c');
      if (detailed) {
        // paths
        R(bx - half, bz - 1.6, half * 2, 3.2, '#b9b2a4');
        R(bx - 1.6, bz - half, 3.2, half * 2, '#b9b2a4');
        // pond
        x.fillStyle = '#3f6f8e';
        x.beginPath();
        x.ellipse(worldToPx(bx + 11, size), worldToPx(bz - 11, size), 9 * S, 6.5 * S, 0.4, 0, Math.PI * 2);
        x.fill();
      }
    } else if (type === 'parking') {
      R(bx - half, bz - half, half * 2, half * 2, '#43464a');
      if (detailed) {
        x.strokeStyle = 'rgba(240,240,240,0.75)'; x.lineWidth = Math.max(1, 0.18 * S);
        for (let i = -2; i <= 2; i++) {
          // stall lines top & bottom rows
          x.beginPath(); x.moveTo(worldToPx(bx + i * 7 - 2.5, size), worldToPx(bz - half + 1, size));
          x.lineTo(worldToPx(bx + i * 7 - 2.5, size), worldToPx(bz - half + 6, size)); x.stroke();
          x.beginPath(); x.moveTo(worldToPx(bx + i * 7 - 2.5, size), worldToPx(bz + half - 6, size));
          x.lineTo(worldToPx(bx + i * 7 - 2.5, size), worldToPx(bz + half - 1, size)); x.stroke();
        }
      }
    } else {
      R(bx - half + 2.5, bz - half + 2.5, (half - 2.5) * 2, (half - 2.5) * 2, detailed ? '#a3a8ab' : '#9aa0a3');
      if (detailed) {
        // courtyard tint variation
        for (let i = 0; i < 8; i++) {
          x.fillStyle = `rgba(${rng() > 0.5 ? '90,110,70' : '70,75,80'},0.10)`;
          x.fillRect(worldToPx(bx - half + rng() * half * 2, size), worldToPx(bz - half + rng() * half * 2, size), 40 * S, 30 * S);
        }
      }
    }
  }

  // asphalt roads
  const ext = CITY_HALF;
  for (const rc of ROAD_COORDS) {
    R(rc - ROAD_W / 2, -ext, ROAD_W, ext * 2, detailed ? '#2f3034' : '#3c3e42');
    R(-ext, rc - ROAD_W / 2, ext * 2, ROAD_W, detailed ? '#2f3034' : '#3c3e42');
  }

  if (detailed) {
    const nearInter = (v) => ROAD_COORDS.some((rc) => Math.abs(v - rc) < ROAD_W / 2 + 4.5);
    x.lineWidth = Math.max(1, 0.22 * S);
    // centre double-yellow + lane dashes along each road, skipping intersections
    for (const rc of ROAD_COORDS) {
      for (const vertical of [true, false]) {
        const segs = [];
        let start = -ext;
        for (const ic of [...ROAD_COORDS].sort((a, b) => a - b)) {
          const a = ic - ROAD_W / 2 - 4.5, b = ic + ROAD_W / 2 + 4.5;
          if (a > start) segs.push([start, a]);
          start = Math.max(start, b);
        }
        if (start < ext) segs.push([start, ext]);
        for (const [a, b] of segs) {
          const line = (off, style, wdt, dash) => {
            x.strokeStyle = style; x.lineWidth = Math.max(1, wdt * S);
            x.setLineDash(dash ? [3.2 * S, 3.4 * S] : []);
            x.beginPath();
            if (vertical) { x.moveTo(worldToPx(rc + off, size), worldToPx(a, size)); x.lineTo(worldToPx(rc + off, size), worldToPx(b, size)); }
            else { x.moveTo(worldToPx(a, size), worldToPx(rc + off, size)); x.lineTo(worldToPx(b, size), worldToPx(rc + off, size)); }
            x.stroke();
          };
          line(-0.38, '#d8b93a', 0.2, false);
          line(0.38, '#d8b93a', 0.2, false);
          line(-4, 'rgba(240,240,240,0.85)', 0.18, true);
          line(4, 'rgba(240,240,240,0.85)', 0.18, true);
          line(-7.3, 'rgba(240,240,240,0.9)', 0.2, false);
          line(7.3, 'rgba(240,240,240,0.9)', 0.2, false);
        }
      }
    }
    x.setLineDash([]);
    // crosswalks + stop lines
    for (const cx of ROAD_COORDS) for (const cz of ROAD_COORDS) {
      x.fillStyle = 'rgba(245,245,245,0.88)';
      const zebra = (alongX, sign) => {
        // crossing band just outside the intersection box
        for (let s = -7; s <= 7; s += 2.1) {
          if (alongX) x.fillRect(worldToPx(cx + s - 0.8, size), worldToPx(cz + sign * (ROAD_W / 2 + 1.2), size) - (sign > 0 ? 2.6 * S : 0), 1.6 * S, 2.6 * S);
          else x.fillRect(worldToPx(cx + sign * (ROAD_W / 2 + 1.2), size) - (sign > 0 ? 2.6 * S : 0), worldToPx(cz + s - 0.8, size), 2.6 * S, 1.6 * S);
        }
      };
      zebra(true, -1); zebra(true, 1); zebra(false, -1); zebra(false, 1);
    }
    void nearInter;
  } else {
    // minimap centre lines
    x.strokeStyle = 'rgba(255,255,255,0.5)'; x.lineWidth = Math.max(1, 0.3 * S);
    for (const rc of ROAD_COORDS) {
      x.beginPath(); x.moveTo(worldToPx(rc, size), 0); x.lineTo(worldToPx(rc, size), size); x.stroke();
      x.beginPath(); x.moveTo(0, worldToPx(rc, size)); x.lineTo(size, worldToPx(rc, size)); x.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Block plan (shared between texture painting and 3D placement) ------------
const BLOCK_TYPES = new Map();
{
  const rng = mulberry32(4242);
  for (const bx of BLOCK_CENTERS) for (const bz of BLOCK_CENTERS) {
    const d = Math.hypot(bx, bz);
    let type = 'buildings';
    const r = rng();
    if (d > 90 && r < 0.13) type = 'park';
    else if (r < 0.22) type = 'parking';
    BLOCK_TYPES.set(`${bx},${bz}`, type);
  }
  // two guaranteed repair garages in reachable spots
  BLOCK_TYPES.set('-180,-180', 'garage');
  BLOCK_TYPES.set('180,108', 'garage');
  BLOCK_TYPES.set('108,-180', 'garage');
}

function scaledBoxUV(geo, w, h, d) {
  // BoxGeometry face order: +x,-x,+y,-y,+z,-z (4 verts each)
  const uv = geo.attributes.uv;
  const faceDims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      let u = uv.getX(i), vv = uv.getY(i);
      if (f === 2) { // roof: sample a plain corner of the texture
        uv.setXY(i, 0.01 + u * 0.05, 0.99 - vv * 0.05);
      } else if (f === 3) {
        uv.setXY(i, 0.01 + u * 0.05, 0.01 + vv * 0.05);
      } else {
        const [fw, fh] = faceDims[f];
        uv.setXY(i, u * Math.max(1, Math.round(fw / 13)), vv * Math.max(1, Math.round(fh / 13)));
      }
    }
  }
  uv.needsUpdate = true;
}

// ------------------------------------------------------------------- world

export function createWorld(scene) {
  const rng = mulberry32(98765);
  const colliders = [];        // AABBs {minX,maxX,minZ,maxZ}
  const circleColliders = [];  // {x,z,r}
  const repairStations = [];
  const parkedSpots = [];
  const sidewalkPeds = [];     // spawnable pedestrian circuits {cx,cz}
  const windowMaterials = [];

  const facadeDefs = [
    { base: '#b3a284' }, { base: '#8a5140' }, { base: '#9aa0a6' },
    { base: '#c2b299' }, { base: '#5d7186', glassy: true },
    { base: '#a9704f' }, { base: '#565a61' }, { base: '#7d8b99', glassy: true },
  ];
  const facadeMats = facadeDefs.map((d) => {
    const m = makeFacadeVariant(mulberry32(1000 + windowMaterials.length * 77), d.base, d);
    windowMaterials.push(m);
    return m;
  });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.95 });

  // ---- ground ----
  const groundTex = drawGround(2048, true);
  const groundMat = new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.96, metalness: 0, envMapIntensity: 0.5 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_SPAN, WORLD_SPAN), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const outer = new THREE.Mesh(
    new THREE.CircleGeometry(2400, 48),
    new THREE.MeshStandardMaterial({ color: 0x4c663c, roughness: 1 })
  );
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = -0.08;
  outer.receiveShadow = true;
  scene.add(outer);

  const minimapTexture = drawGround(1024, false);

  // ---- mountains ring ----
  {
    const segs = 180;
    const pos = [], col = [], idx = [];
    const cLow = new THREE.Color(0x5b6470), cMid = new THREE.Color(0x8b93a0), cTop = new THREE.Color(0xe8edf2);
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const n = Math.sin(a * 3.1 + 1.7) * 0.5 + Math.sin(a * 7.3 + 0.6) * 0.3 + Math.sin(a * 13.7) * 0.2;
      const hh = 90 + (n * 0.5 + 0.5) * 210;
      const rB = 1050 + Math.sin(a * 5.3) * 160 + (n * 0.5) * 120;
      const rT = rB * 0.9;
      pos.push(Math.cos(a) * rB, -5, Math.sin(a) * rB);
      pos.push(Math.cos(a) * rT, hh, Math.sin(a) * rT);
      const c1 = cLow.clone().lerp(cMid, rng() * 0.5);
      const c2 = cMid.clone().lerp(cTop, Math.max(0, (hh - 150) / 160));
      col.push(c1.r, c1.g, c1.b, c2.r, c2.g, c2.b);
      if (i < segs) {
        const b = i * 2;
        idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const mountains = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
      vertexColors: true, flatShading: true, roughness: 1, side: THREE.DoubleSide,
    }));
    scene.add(mountains);
  }

  // ---- buildings / parks / lots ----
  const treeSpots = [];
  const buildingGroup = new THREE.Group();
  scene.add(buildingGroup);

  const addBuilding = (cx, cz, w, d, h, matIdx) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    scaledBoxUV(geo, w, h, d);
    const mesh = new THREE.Mesh(geo, facadeMats[matIdx % facadeMats.length]);
    mesh.position.set(cx, h / 2, cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    buildingGroup.add(mesh);
    colliders.push({ minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2 });
    // rooftop clutter
    if (rng() > 0.45) {
      const rw = w * (0.22 + rng() * 0.2), rh = 1.4 + rng() * 2.2;
      const roofBox = new THREE.Mesh(new THREE.BoxGeometry(rw, rh, d * 0.3), roofMat);
      roofBox.position.set(cx + (rng() - 0.5) * w * 0.4, h + rh / 2, cz + (rng() - 0.5) * d * 0.4);
      roofBox.castShadow = true;
      buildingGroup.add(roofBox);
    }
    return mesh;
  };

  for (const bx of BLOCK_CENTERS) for (const bz of BLOCK_CENTERS) {
    const type = BLOCK_TYPES.get(`${bx},${bz}`);
    const distC = Math.hypot(bx, bz);

    if (type === 'park') {
      sidewalkPeds.push({ cx: bx, cz: bz, half: 21 });
      // scattered trees inside, pond collider avoided roughly at offset (11,-11)
      for (let i = 0; i < 16; i++) {
        const tx = bx + (rng() - 0.5) * 46, tz = bz + (rng() - 0.5) * 46;
        if (Math.hypot(tx - (bx + 11), tz - (bz - 11)) < 10) continue;
        if (Math.abs(tx - bx) < 3 || Math.abs(tz - bz) < 3) continue; // keep paths clear-ish
        treeSpots.push({ x: tx, z: tz, s: 0.9 + rng() * 0.9 });
        circleColliders.push({ x: tx, z: tz, r: 0.5 });
      }
      continue;
    }
    if (type === 'parking') {
      // parked cars in two rows
      for (let i = -2; i <= 2; i++) {
        parkedSpots.push({ x: bx + i * 7.5, z: bz - 19, heading: Math.PI });       // facing north (-Z -> heading PI? see main)
        parkedSpots.push({ x: bx + i * 7.5, z: bz + 19, heading: 0 });
      }
      continue;
    }
    if (type === 'garage') {
      const h = 8;
      const b = addBuilding(bx, bz - 11, 40, 17, h, 2);
      void b;
      // forecourt apron (visual handled by ground block tint) + sign
      const signTex = makeSignTexture('AUTO REPAIR', 'SERVICE • PARTS • 24H', '#14425e', '#ffd97a');
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(22, 5.5),
        new THREE.MeshStandardMaterial({ map: signTex, emissive: 0xffffff, emissiveMap: signTex, emissiveIntensity: 0.12, roughness: 0.6 })
      );
      sign.position.set(bx, h - 1.6, bz - 11 + 8.56);
      buildingGroup.add(sign);
      repairStations.push({ x: bx, z: bz + 8, r: 8 });
      // a couple of cars awaiting repair look
      parkedSpots.push({ x: bx - 14, z: bz + 2, heading: Math.PI / 2 });
      continue;
    }

    // buildings: 2x2 lots
    for (const lx of [-13, 13]) for (const lz of [-13, 13]) {
      if (rng() < 0.12) { // empty courtyard lot with a tree or two
        treeSpots.push({ x: bx + lx, z: bz + lz, s: 1 + rng() * 0.6 });
        continue;
      }
      const w = 17 + rng() * 6, d = 17 + rng() * 6;
      const centrality = Math.max(0, 1 - distC / 380);
      let h = 11 + rng() * 15 + centrality * centrality * 62 * (0.45 + rng() * 0.8);
      h = Math.min(h, 88);
      const matIdx = centrality > 0.55 && rng() > 0.4 ? 4 + Math.floor(rng() * 2) * 3 : Math.floor(rng() * facadeMats.length);
      addBuilding(bx + lx + (rng() - 0.5) * 2, bz + lz + (rng() - 0.5) * 2, w, d, h, matIdx);
    }
    sidewalkPeds.push({ cx: bx, cz: bz, half: 27.6 });
  }

  // street trees along block perimeters
  for (const bx of BLOCK_CENTERS) for (const bz of BLOCK_CENTERS) {
    const half = 26.5;
    for (let t = -half; t <= half; t += 15 + rng() * 6) {
      if (rng() < 0.3) continue;
      treeSpots.push({ x: bx + t, z: bz - half, s: 0.75 + rng() * 0.7 });
      treeSpots.push({ x: bx + t, z: bz + half, s: 0.75 + rng() * 0.7 });
      treeSpots.push({ x: bx - half, z: bz + t, s: 0.75 + rng() * 0.7 });
      treeSpots.push({ x: bx + half, z: bz + t, s: 0.75 + rng() * 0.7 });
    }
  }
  for (const t of treeSpots) {
    // avoid trees sitting in the middle of repair forecourts / roads (perimeter is on sidewalk, fine)
    circleColliders.push({ x: t.x, z: t.z, r: 0.45 });
  }

  // instanced trees
  {
    const trunkGeo = new THREE.CylinderGeometry(0.13, 0.2, 2.4, 6);
    trunkGeo.translate(0, 1.2, 0);
    const canGeo = new THREE.IcosahedronGeometry(1.7, 1);
    canGeo.translate(0, 3.4, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5d4630, roughness: 1 });
    const canMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeSpots.length);
    const canopies = new THREE.InstancedMesh(canGeo, canMat, treeSpots.length);
    trunks.castShadow = canopies.castShadow = true;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), scl = new THREE.Vector3(), pv = new THREE.Vector3();
    const cInst = new THREE.Color();
    treeSpots.forEach((t, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * Math.PI * 2);
      scl.set(t.s * (0.9 + rng() * 0.25), t.s * (0.9 + rng() * 0.35), t.s * (0.9 + rng() * 0.25));
      pv.set(t.x, 0, t.z);
      m4.compose(pv, q, scl);
      trunks.setMatrixAt(i, m4);
      canopies.setMatrixAt(i, m4);
      cInst.setHSL(0.26 + rng() * 0.06, 0.42 + rng() * 0.2, 0.3 + rng() * 0.16);
      canopies.setColorAt(i, cInst);
    });
    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
    scene.add(trunks, canopies);
  }

  // ---- street lamps ----
  const lampHeadMat = new THREE.MeshStandardMaterial({
    color: 0xfff1cf, emissive: 0xffc26b, emissiveIntensity: 0, roughness: 0.4,
  });
  const lampGlowMat = new THREE.PointsMaterial({
    color: 0xffbf70, size: 7, sizeAttenuation: true, transparent: true, opacity: 0,
    depthWrite: false, blending: THREE.AdditiveBlending,
  });
  {
    const spots = [];
    for (const rc of ROAD_COORDS) {
      for (const vertical of [true, false]) {
        for (let v = -CITY_HALF + 14; v <= CITY_HALF - 10; v += 36) {
          if (ROAD_COORDS.some((ic) => Math.abs(v - ic) < 13)) continue;
          const side = ((Math.round(v / 36) % 2) === 0) ? 1 : -1;
          const off = side * (ROAD_W / 2 + 1.6);
          const p = vertical ? { x: rc + off, z: v, face: -side } : { x: v, z: rc + off, face: -side };
          spots.push(p);
        }
      }
    }
    const poleGeo = new THREE.CylinderGeometry(0.07, 0.11, 6.2, 8);
    poleGeo.translate(0, 3.1, 0);
    const headGeo = new THREE.SphereGeometry(0.19, 10, 8);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x3c4044, roughness: 0.6, metalness: 0.7 });
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, spots.length);
    const heads = new THREE.InstancedMesh(headGeo, lampHeadMat, spots.length);
    poles.castShadow = true;
    const m4 = new THREE.Matrix4();
    const glowPos = new Float32Array(spots.length * 3);
    spots.forEach((p, i) => {
      m4.makeTranslation(p.x, 0, p.z);
      poles.setMatrixAt(i, m4);
      // head reaches toward the road
      const hx = p.x + (p.face !== 0 && Math.abs(p.x) > 0 ? 0 : 0);
      void hx;
      m4.makeTranslation(p.x, 6.2, p.z);
      heads.setMatrixAt(i, m4);
      glowPos[i * 3] = p.x; glowPos[i * 3 + 1] = 6.2; glowPos[i * 3 + 2] = p.z;
      circleColliders.push({ x: p.x, z: p.z, r: 0.3 });
    });
    poles.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    scene.add(poles, heads);
    const glowGeo = new THREE.BufferGeometry();
    glowGeo.setAttribute('position', new THREE.BufferAttribute(glowPos, 3));
    const glow = new THREE.Points(glowGeo, lampGlowMat);
    scene.add(glow);
  }

  // ---- traffic lights (central intersections) ----
  const trafficLights = [];
  {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x2c2f33, roughness: 0.5, metalness: 0.7 });
    const boxMat = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.6 });
    for (const cx of ROAD_COORDS) for (const cz of ROAD_COORDS) {
      if (Math.abs(cx) > 216 || Math.abs(cz) > 216) continue;
      if (rng() < 0.35) continue;
      const g = new THREE.Group();
      const px = cx + ROAD_W / 2 + 1.8, pz = cz + ROAD_W / 2 + 1.8;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 5.4, 8), poleMat);
      pole.position.y = 2.7; pole.castShadow = true;
      g.add(pole);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.25, 0.3), boxMat);
      head.position.y = 4.6;
      g.add(head);
      const lamps = {};
      const colsDef = [['red', 0xff2a2a, 5.02], ['amber', 0xffa500, 4.6], ['green', 0x2dff6a, 4.18]];
      for (const [name, col, y] of colsDef) {
        const lm = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: col, emissiveIntensity: 0, roughness: 0.4 });
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), lm);
        bulb.position.set(0, y, 0.17);
        const bulb2 = bulb.clone();
        bulb2.position.z = -0.17;
        g.add(bulb, bulb2);
        lamps[name] = lm;
      }
      g.position.set(px, 0, pz);
      g.rotation.y = Math.PI * 0.75;
      scene.add(g);
      circleColliders.push({ x: px, z: pz, r: 0.35 });
      trafficLights.push(lamps);
    }
  }
  function updateTrafficLights(t) {
    const cycle = (t % 28);
    const nsGreen = cycle < 12;
    const amber = (cycle >= 12 && cycle < 14) || (cycle >= 26);
    for (const l of trafficLights) {
      l.green.emissiveIntensity = nsGreen && !amber ? 2.4 : 0.05;
      l.red.emissiveIntensity = (!nsGreen || amber) && !nsGreen ? 2.4 : (nsGreen ? 0.05 : 2.4);
      l.amber.emissiveIntensity = amber ? 2.2 : 0.05;
      if (nsGreen && !amber) l.red.emissiveIntensity = 0.05;
      if (!nsGreen && !amber) { l.red.emissiveIntensity = 2.4; l.green.emissiveIntensity = 0.05; }
    }
  }

  // ---- clouds ----
  const cloudGroup = new THREE.Group();
  {
    const geo = new THREE.IcosahedronGeometry(1, 1);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 1, flatShading: true, transparent: true, opacity: 0.72,
      emissive: 0xffffff, emissiveIntensity: 0.18,
    });
    const N = 170;
    const inst = new THREE.InstancedMesh(geo, mat, N);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    let placed = 0;
    while (placed < N) {
      const a = rng() * Math.PI * 2, r = rng() * 850;
      const cx = Math.cos(a) * r, cz = Math.sin(a) * r, cy = 135 + rng() * 70;
      const blobs = 3 + Math.floor(rng() * 4);
      for (let b = 0; b < blobs && placed < N; b++, placed++) {
        e.set(0, rng() * Math.PI, 0); q.setFromEuler(e);
        m4.compose(
          new THREE.Vector3(cx + (rng() - 0.5) * 34, cy + (rng() - 0.5) * 5, cz + (rng() - 0.5) * 18),
          q,
          new THREE.Vector3(9 + rng() * 15, 2.6 + rng() * 2.2, 6 + rng() * 9)
        );
        inst.setMatrixAt(placed, m4);
      }
    }
    inst.instanceMatrix.needsUpdate = true;
    cloudGroup.add(inst);
    scene.add(cloudGroup);
  }

  // stars
  const starMat = new THREE.PointsMaterial({
    color: 0xcfe0ff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false,
  });
  {
    const N = 900;
    const positions = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const a = rng() * Math.PI * 2, el = Math.acos(rng() * 0.95);
      const r = 1500;
      positions[i * 3] = Math.cos(a) * Math.sin(el) * r;
      positions[i * 3 + 1] = Math.cos(el) * r + 40;
      positions[i * 3 + 2] = Math.sin(a) * Math.sin(el) * r;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const stars = new THREE.Points(g, starMat);
    stars.frustumCulled = false;
    scene.add(stars);
  }

  return {
    colliders, circleColliders, repairStations, parkedSpots, sidewalkPeds,
    windowMaterials, lampHeadMat, lampGlowMat, starMat,
    minimapTexture, cloudGroup, updateTrafficLights, groundMat,
    groundWorldToMinimap: (wx, wz, size) => ({
      x: ((wx + WORLD_SPAN / 2) / WORLD_SPAN) * size,
      y: ((wz + WORLD_SPAN / 2) / WORLD_SPAN) * size,
    }),
  };
}

/** Gradient sky dome with sun glow. */
export function createSky() {
  const uniforms = {
    topColor: { value: new THREE.Color(0x3a7bd5) },
    horizonColor: { value: new THREE.Color(0xbfe0f5) },
    bottomColor: { value: new THREE.Color(0x8a9a7a) },
    sunDirection: { value: new THREE.Vector3(0, 1, 0) },
    sunColor: { value: new THREE.Color(0xffe9b0) },
    sunIntensity: { value: 1.0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 topColor, horizonColor, bottomColor, sunDirection, sunColor;
      uniform float sunIntensity;
      varying vec3 vWorldPos;
      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = dir.y;
        vec3 col = h > 0.0
          ? mix(horizonColor, topColor, pow(min(h * 1.6, 1.0), 0.72))
          : mix(horizonColor, bottomColor, pow(min(-h * 2.2, 1.0), 0.8));
        float s = max(dot(dir, normalize(sunDirection)), 0.0);
        col += sunColor * (pow(s, 350.0) * 1.6 + pow(s, 18.0) * 0.28) * sunIntensity;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(2600, 32, 16), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, uniforms };
}
