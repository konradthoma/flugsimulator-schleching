import * as THREE from 'three';
import { drapeMaterial } from '../mapfeatures';
import { glowTexture, radialTexture } from '../../util/textures';
import { buildMig29 } from '../../vehicles/plane';
import type { Box, EnemyBase } from '../enemybase';
import { BEAM } from './lights';
import {
  BARRACKS,
  CONTROL_TOWER,
  CRATES,
  FENCE,
  FENCE_HEIGHT,
  FLOODLIGHTS,
  FUEL_TANKS,
  GATE,
  GUARDHOUSE,
  HOLE_W,
  HOLES,
  PAVED,
  RUNWAY,
  SHELTERS,
  TRUCKS,
  WATCHTOWER_HEIGHT,
  WATCHTOWERS,
  WORKSHOP,
} from './layout';

/** Baut alle Teile der Basis nach den Lage-Daten und trägt Kollisionskästen, Türme und Lichter ein. */
export function buildBase(b: EnemyBase) {
  buildGround(b);
  buildBuildings(b);
  buildFence(b);
  buildTowers(b);
  buildFloodlights(b);
}

/** Rechteck auf dem Boden (dem Gelände folgend) */
function flat(b: EnemyBase, u0: number, u1: number, v0: number, v1: number, material: THREE.Material, lift: number) {
  const lu = u1 - u0;
  const lv = v1 - v0;
  const geo = new THREE.PlaneGeometry(lv, lu, Math.max(1, Math.round(lv / 12)), Math.max(1, Math.round(lu / 12))).rotateX(-Math.PI / 2);
  geo.rotateY(b.heading);
  const c = b.world((u0 + u1) / 2, (v0 + v1) / 2);
  geo.translate(c.x, 0, c.z);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, b.groundAt(pos.getX(i), pos.getZ(i)) + lift);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  b.group.add(mesh);
  return mesh;
}

function buildGround(b: EnemyBase) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 1024;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#4a4d50';
  g.fillRect(0, 0, 64, 1024);
  g.fillStyle = '#e8e8e2';
  g.fillRect(3, 0, 2, 1024);
  g.fillRect(59, 0, 2, 1024);
  for (let y = 60; y < 964; y += 40) g.fillRect(31, y, 3, 22);
  for (const y of [6, 990]) for (let x = 9; x < 56; x += 6) g.fillRect(x, y, 3, 28);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const concrete = (color: string, map?: THREE.Texture) => drapeMaterial(new THREE.MeshStandardMaterial({ color: map ? '#ffffff' : color, map, roughness: 0.95 }), 0.5, 0.0016);
  flat(b, -RUNWAY.length / 2, RUNWAY.length / 2, -RUNWAY.width / 2, RUNWAY.width / 2, concrete('', tex), 0.5);
  const grey = concrete('#6b6e70');
  for (const [u0, u1, v0, v1] of PAVED) flat(b, u0, u1, v0, v1, grey, 0.45);
  // gemähter Rasen innerhalb des Zauns (etwas gelblicher als draußen)
  flat(b, FENCE.u0, FENCE.u1, FENCE.v0, FENCE.v1, drapeMaterial(new THREE.MeshStandardMaterial({ color: '#7c9248', roughness: 1 }), 0.2, 0.001), 0.25);
}

function addBox(b: EnemyBase, u: number, v: number, lu: number, lv: number, h: number, material: THREE.Material, seeThrough = false) {
  const p = b.world(u, v);
  // auf den tiefsten Punkt stellen, damit nichts schwebt
  let ground = Infinity;
  for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) ground = Math.min(ground, b.world(u + (x * lu) / 2, v + (y * lv) / 2).y);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(lv, h + 1, lu), material);
  mesh.position.set(p.x, ground + (h - 1) / 2, p.z);
  mesh.rotation.y = b.heading;
  b.group.add(mesh);
  b.boxes.push({ u0: u - lu / 2, u1: u + lu / 2, v0: v - lv / 2, v1: v + lv / 2, top: ground + h, seeThrough });
  return mesh;
}

function buildBuildings(b: EnemyBase) {
  const m = (color: string, rough = 0.85) => new THREE.MeshStandardMaterial({ color, roughness: rough, flatShading: true });
  const concrete = m('#8b8d83');
  const camo = m('#5d6650');
  const roof = m('#3f4639');
  const glassMat = m('#28323b', 0.3);
  // Flugzeug-Schutzbauten (gewölbt, Tor zum Vorfeld)
  const S = SHELTERS;
  for (const u of S.us) {
    const p = b.world(u, S.v);
    const shelter = new THREE.Group();
    shelter.add(new THREE.Mesh(new THREE.CylinderGeometry(S.halfWidth, S.halfWidth, S.halfDepth * 2, 14, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).scale(1, 0.62, 1), camo));
    const door = new THREE.Mesh(new THREE.BoxGeometry(22, 7, 0.4), m('#454b44'));
    door.position.set(0, 3.5, -S.halfDepth);
    shelter.add(door);
    shelter.position.set(p.x, p.y - 0.3, p.z);
    shelter.rotation.y = b.headingOf(0, -1);
    b.group.add(shelter);
    b.boxes.push({ u0: u - S.halfWidth, u1: u + S.halfWidth, v0: S.v - S.halfDepth, v1: S.v + S.halfDepth, top: p.y + S.height });
  }
  // Kontrollturm
  const C = CONTROL_TOWER;
  const tower = addBox(b, C.u, C.v, C.size, C.size, C.height, concrete);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(11, 3.2, 11), glassMat);
  cab.position.copy(tower.position).setY(tower.position.y + 7.6);
  cab.rotation.y = b.heading;
  b.group.add(cab);
  const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(12, 0.5, 12), roof);
  cabRoof.position.copy(cab.position).setY(cab.position.y + 1.85);
  cabRoof.rotation.y = b.heading;
  b.group.add(cabRoof);
  // Unterkünfte
  for (const [u, v] of BARRACKS) {
    addBox(b, u, v, 34, 12, 5.5, concrete);
    const p = b.world(u, v);
    const r = new THREE.Mesh(new THREE.BoxGeometry(13, 0.6, 35), roof);
    r.position.set(p.x, p.y + 5.6, p.z);
    r.rotation.y = b.heading;
    b.group.add(r);
  }
  // Werkstatthalle
  addBox(b, WORKSHOP.u, WORKSHOP.v, WORKSHOP.lu, WORKSHOP.lv, WORKSHOP.height, camo);
  // Wachhaus am Tor und Schranke
  addBox(b, GUARDHOUSE.u, GUARDHOUSE.v, GUARDHOUSE.lu, GUARDHOUSE.lv, GUARDHOUSE.height, concrete);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, 15), m('#d23a2a'));
  bar.position.set(b.gate.x, b.gate.y + 1.1, b.gate.z);
  bar.rotation.y = b.heading;
  b.group.add(bar);
  // Tanklager
  const T = FUEL_TANKS;
  for (const u of T.us) {
    const p = b.world(u, T.v);
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(T.radius, T.radius, T.height, 16), m('#a7a99c', 0.6));
    tank.position.set(p.x, p.y + T.height / 2, p.z);
    b.group.add(tank);
    const r = T.radius - 0.5;
    b.boxes.push({ u0: u - r, u1: u + r, v0: T.v - r, v1: T.v + r, top: p.y + T.height });
  }
  // Lastwagen und Kisten als Deckung
  for (const [u, v, a] of TRUCKS) {
    const p = b.world(u, v);
    const truck = new THREE.Group();
    truck.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.4, 6).translate(0, 1.6, 0.8), camo));
    truck.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.0, 2).translate(0, 1.4, -3.2), m('#4a5242')));
    truck.position.set(p.x, p.y, p.z);
    truck.rotation.y = b.heading + a;
    b.group.add(truck);
    b.boxes.push({ u0: u - 3.5, u1: u + 3.5, v0: v - 3.5, v1: v + 3.5, top: p.y + 2.8 });
  }
  for (const [u, v] of CRATES) addBox(b, u, v, 3, 2.2, 1.6, m('#6a5a3a'));
}

function buildFence(b: EnemyBase) {
  // Maschendraht als halbdurchsichtige Textur
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!;
  g.strokeStyle = 'rgba(190,195,200,0.9)';
  g.lineWidth = 2;
  for (let i = -64; i < 128; i += 16) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 64, 64);
    g.moveTo(i + 64, 0);
    g.lineTo(i, 64);
    g.stroke();
  }
  g.fillStyle = 'rgba(190,195,200,1)';
  g.fillRect(0, 0, 64, 3);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.3 });
  const posts: THREE.Vector3[] = [];
  /** Zaunstrecke als eigenes Netz mit Kollisionskasten */
  const segment = (ua: number, va: number, ub: number, vb: number) => {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const len = Math.hypot(ub - ua, vb - va);
    const n = Math.max(1, Math.round(len / 4));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p = b.world(ua + (ub - ua) * t, va + (vb - va) * t);
      positions.push(p.x, p.y - 0.2, p.z, p.x, p.y + FENCE_HEIGHT, p.z);
      uvs.push((t * len) / 3, 0, (t * len) / 3, 1);
      if (i > 0) {
        const k = (i - 1) * 2;
        indices.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
      }
      posts.push(p);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    b.group.add(mesh);
    // Kollision: dünner Kasten entlang der Strecke
    const top = Math.max(b.world(ua, va).y, b.world(ub, vb).y) + FENCE_HEIGHT;
    const box: Box = { u0: Math.min(ua, ub) - 0.2, u1: Math.max(ua, ub) + 0.2, v0: Math.min(va, vb) - 0.2, v1: Math.max(va, vb) + 0.2, top, seeThrough: true };
    b.boxes.push(box);
    return { mesh, box };
  };
  const { u0, u1, v0, v1 } = FENCE;
  // Seite mit Lücken an den möglichen Löchern; die Lücken bekommen eigene Zaunstücke
  const withHoles = (side: 'v0' | 'u0', from: number, to: number, line: (t: number) => [number, number]) => {
    const holes = HOLES.map((h, i) => ({ ...h, i })).filter((h) => h.side === side).sort((a, c) => a.at - c.at);
    let at = from;
    for (const h of holes) {
      const a = h.at - HOLE_W / 2;
      const c = h.at + HOLE_W / 2;
      segment(...line(at), ...line(a));
      const patch = segment(...line(a), ...line(c));
      const torn = new THREE.Mesh(new THREE.PlaneGeometry(HOLE_W, 1.6), mat);
      const mid = b.holeWorld(h.i);
      torn.position.set(mid.x, mid.y + 0.5, mid.z);
      torn.rotation.y = b.heading + (side === 'u0' ? Math.PI / 2 : 0);
      torn.rotateX(-1.1);
      b.group.add(torn);
      b.patches[h.i] = { ...patch, torn };
      at = c;
    }
    segment(...line(at), ...line(to));
  };
  withHoles('v0', u0, u1, (t) => [t, v0]);
  segment(u1, v0, u1, v1);
  segment(u1, v1, GATE.to, v1);
  segment(GATE.from, v1, u0, v1);
  withHoles('u0', v0, v1, (t) => [u0, t]);
  const postMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.06, FENCE_HEIGHT + 0.3, 5).translate(0, FENCE_HEIGHT / 2, 0), new THREE.MeshStandardMaterial({ color: '#7b8086' }), posts.length);
  const mtx = new THREE.Matrix4();
  posts.forEach((p, i) => postMesh.setMatrixAt(i, mtx.makeTranslation(p.x, p.y - 0.2, p.z)));
  b.group.add(postMesh);
}

function buildTowers(b: EnemyBase) {
  const wood = new THREE.MeshStandardMaterial({ color: '#5a4a36', roughness: 0.9, flatShading: true });
  const beamMat = new THREE.MeshBasicMaterial({ color: '#fff6d8', transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const spotMat = drapeMaterial(new THREE.MeshBasicMaterial({ color: '#fff3c4', map: glowTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0.8)'), transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }), 1.5, 0.002);
  const H = WATCHTOWER_HEIGHT;
  for (const [u, v, phase] of WATCHTOWERS) {
    const p = b.world(u, v);
    const t = new THREE.Group();
    for (const [x, z] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) {
      t.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, H, 0.3).translate(x, H / 2, z), wood));
    }
    t.add(new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.3, 4.2).translate(0, H, 0), wood));
    t.add(new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.1, 0.15).translate(0, H + 0.7, 2.05), wood));
    t.add(new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.1, 0.15).translate(0, H + 0.7, -2.05), wood));
    t.add(new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.1, 4.2).translate(2.05, H + 0.7, 0), wood));
    t.add(new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.1, 4.2).translate(-2.05, H + 0.7, 0), wood));
    t.add(new THREE.Mesh(new THREE.ConeGeometry(3.4, 1.6, 4).rotateY(Math.PI / 4).translate(0, H + 3.2, 0), wood));
    t.position.copy(p);
    t.rotation.y = b.heading;
    b.group.add(t);
    b.boxes.push({ u0: u - 2.1, u1: u + 2.1, v0: v - 2.1, v1: v + 2.1, top: p.y + H + 1.3 });
    // Lichtkegel: Länge 1 entlang +z, wird auf das Ziel gestreckt
    const beam = new THREE.Mesh(new THREE.ConeGeometry(BEAM.radius, 1, 16, 1, true).rotateX(-Math.PI / 2).translate(0, 0, 0.5), beamMat);
    beam.visible = false;
    b.group.add(beam);
    const spot = new THREE.Mesh(new THREE.PlaneGeometry(17, 17).rotateX(-Math.PI / 2), spotMat);
    spot.visible = false;
    b.group.add(spot);
    const bulbMat = new THREE.SpriteMaterial({ map: glowTexture(), color: '#fff3c4', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    const bulb = new THREE.Sprite(bulbMat);
    bulb.scale.setScalar(4);
    bulb.position.set(p.x, p.y + H + 1.6, p.z);
    b.group.add(bulb);
    b.nightParts.push({ mat: bulbMat, full: 1 });
    b.towers.push({ pos: p, lamp: p.clone().setY(p.y + H + 1.6), target: b.world(u + 40, v + 40), beam, spot, phase });
  }
  b.aimBeams();
}

function buildFloodlights(b: EnemyBase) {
  const glow = glowTexture('rgba(255,236,190,1)', 'rgba(255,220,150,0.35)');
  const poleMat = new THREE.MeshStandardMaterial({ color: '#6c7176' });
  // Verlauf wie die Helligkeit für die Wachen: 1 − (d/r)²
  const stops: [number, string][] = [];
  for (let i = 0; i <= 10; i++) {
    const d = i / 10;
    stops.push([d, `rgba(255,255,255,${(1 - d * d).toFixed(3)})`]);
  }
  const poolTex = radialTexture(stops, 128);
  for (const [u, v, r] of FLOODLIGHTS) {
    const p = b.world(u, v);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 12, 6).translate(0, 6, 0), poleMat);
    pole.position.copy(p);
    b.group.add(pole);
    const lampMat = new THREE.MeshBasicMaterial({ color: '#fff0c8' });
    b.lampMats.push(lampMat);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.4, 0.8), lampMat);
    lamp.position.set(p.x, p.y + 12, p.z);
    b.group.add(lamp);
    const haloMat = new THREE.SpriteMaterial({ map: glow, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    const halo = new THREE.Sprite(haloMat);
    halo.scale.setScalar(9);
    halo.position.copy(lamp.position);
    b.group.add(halo);
    b.nightParts.push({ mat: haloMat, full: 0.9 });
    // Lichtfleck auf dem Boden: so hell, wie die Wachen es auch nehmen (litAt)
    const poolMat = drapeMaterial(new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, color: '#ffe7b0' }), 1.2, 0.002) as THREE.MeshBasicMaterial;
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2).rotateX(-Math.PI / 2), poolMat);
    pool.position.set(p.x, p.y + 0.7, p.z);
    b.group.add(pool);
    b.nightParts.push({ mat: poolMat, full: 0.7 });
    b.floods.push({ x: p.x, z: p.z, r });
    b.boxes.push({ u0: u - 0.3, u1: u + 0.3, v0: v - 0.3, v1: v + 0.3, top: p.y + 12, seeThrough: true });
  }
}

/** MiG-29 als Modell auf den Platz stellen */
export function placeJet(b: EnemyBase, u: number, v: number, turn: number) {
  const jet = buildMig29();
  const p = b.world(u, v);
  jet.model.position.set(p.x, p.y + 1.4, p.z);
  jet.model.rotation.y = b.heading + turn;
  for (const f of jet.flames ?? []) f.visible = false;
  b.group.add(jet.model);
  return jet.model;
}
