import * as THREE from 'three';
import { Terrain } from './terrain';
import { drapeMaterial } from './mapfeatures';
import { glowTexture } from '../util/textures';
import { buildMig29 } from '../vehicles/plane';
import { headingOf } from '../util/geo';

/**
 * Feindliche Basis (erfunden) für die Mission „Operation Nachtfalke“.
 * Liegt auf einer ebenen Wiese im Norden des Gebiets. Alles wird in einem eigenen
 * Koordinatensystem geplant: u entlang der Startbahn (Richtung Heimat), v quer dazu.
 */

/** Mitte und Richtung der Startbahn (ebener Platz, mit dem Gelände geprüft) */
const CENTER = { x: -8700, z: -23900 };
const DIR_DEG = 150;
const RUNWAY_LENGTH = 1200;
const RUNWAY_WIDTH = 40;
/** Rollwege, Vorfeld, Wartefläche der Alarmrotte, Platz vor den Schutzbauten, Zufahrt zum Tor (u0, u1, v0, v1) */
const PAVED: [number, number, number, number][] = [
  [-470, -440, 20, 95],
  [170, 200, 20, 95],
  [-320, 230, 95, 160],
  [-600, -500, -25, 20],
  [-280, 40, 160, 186],
  [270, 290, 160, 370],
];
/** Reichweite der Suchscheinwerfer um ihren Turm (m) */
export const BEAM_REACH = 80;
/** Zaun (in u/v) */
export const FENCE = { u0: -720, u1: 720, v0: -90, v1: 330 };
const FENCE_HEIGHT = 3;
/** Lücken im Zaun: Tor und das Loch (u-Bereich bzw. v-Bereich auf einer Seite) */
const GATE = { side: 'v1' as const, from: 272, to: 288 };
/** Mögliche Löcher im Zaun: jede Mission ist eines davon offen (Seite und Mitte, 6 m breit) */
const HOLES: { side: 'v0' | 'u0'; at: number }[] = [
  { side: 'v0', at: -259 },
  { side: 'v0', at: 255 },
  { side: 'u0', at: 150 },
];
const HOLE_W = 6;

interface Box {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  /** Oberkante (m über NN) */
  top: number;
  /** Zaun: man sieht hindurch */
  seeThrough?: boolean;
  /** abgeschaltet (Zaunstück am offenen Loch) */
  off?: boolean;
}

export interface Tower {
  /** Fuß des Turms */
  pos: THREE.Vector3;
  /** Scheinwerfer oben */
  lamp: THREE.Vector3;
  /** Wohin der Scheinwerfer gerade leuchtet (Boden) */
  target: THREE.Vector3;
  beam: THREE.Mesh;
  spot: THREE.Mesh;
  phase: number;
}

export class EnemyBase {
  readonly group = new THREE.Group();
  readonly center = new THREE.Vector3();
  /** Richtung der Startbahn (zum Starten Richtung Heimat) */
  readonly dir = new THREE.Vector3();
  readonly side = new THREE.Vector3();
  readonly heading: number;
  /** Hier steht die startbereite MiG-29 */
  readonly migSpot: THREE.Vector3;
  readonly migModel: THREE.Group;
  readonly hole: THREE.Vector3;
  readonly gate: THREE.Vector3;
  readonly towers: Tower[] = [];
  private boxes: Box[] = [];
  /** Zaunstücke über den möglichen Löchern und das aufgebogene Stück je Loch */
  private patches: { mesh: THREE.Mesh; box: Box; torn: THREE.Mesh }[] = [];
  /** Welches Loch gerade offen ist */
  holeIndex = 0;
  private floods: { x: number; z: number; r: number }[] = [];
  private nightParts: { mat: THREE.Material & { opacity: number }; full: number }[] = [];
  private lampMats: THREE.MeshBasicMaterial[] = [];

  constructor(private terrain: Terrain) {
    const a = THREE.MathUtils.degToRad(DIR_DEG);
    this.dir.set(Math.sin(a), 0, -Math.cos(a));
    this.side.set(-this.dir.z, 0, this.dir.x);
    this.heading = headingOf(this.dir.x, this.dir.z);
    this.center.set(CENTER.x, terrain.heightAt(CENTER.x, CENTER.z), CENTER.z);
    this.migSpot = this.world(-555, 0);
    this.hole = this.holeWorld(0);
    this.gate = this.world((GATE.from + GATE.to) / 2, FENCE.v1);

    this.buildGround();
    this.buildBuildings();
    this.buildFence();
    this.buildTowers();
    this.buildFloodlights();
    this.migModel = this.placeJet(-555, 0, 0);
    this.placeJet(-160, 128, Math.PI / 2);
    this.placeJet(60, 128, Math.PI / 2);
  }

  /** Punkt in Basis-Koordinaten (auf dem Boden) */
  world(u: number, v: number, lift = 0): THREE.Vector3 {
    const x = this.center.x + this.dir.x * u + this.side.x * v;
    const z = this.center.z + this.dir.z * u + this.side.z * v;
    return new THREE.Vector3(x, this.terrain.heightAt(x, z) + lift, z);
  }

  local(x: number, z: number) {
    const dx = x - this.center.x;
    const dz = z - this.center.z;
    return { u: dx * this.dir.x + dz * this.dir.z, v: dx * this.side.x + dz * this.side.z };
  }

  /** Richtung (rad) aus einer Richtung in Basis-Koordinaten */
  headingOf(du: number, dv: number) {
    const x = this.dir.x * du + this.side.x * dv;
    const z = this.dir.z * du + this.side.z * dv;
    return headingOf(x, z);
  }

  /** Keine Bäume und Häuser auf der Basis */
  blocks(x: number, z: number): boolean {
    const { u, v } = this.local(x, z);
    return u > FENCE.u0 - 25 && u < FENCE.u1 + 25 && v > FENCE.v0 - 25 && v < FENCE.v1 + 25;
  }

  /** Innerhalb des Zauns? */
  inside(x: number, z: number): boolean {
    const { u, v } = this.local(x, z);
    return u > FENCE.u0 && u < FENCE.u1 && v > FENCE.v0 && v < FENCE.v1;
  }

  /** Schiebt eine Figur aus Gebäuden und Zaun heraus. */
  collide(p: THREE.Vector3, radius: number) {
    const l = this.local(p.x, p.z);
    if (l.u < FENCE.u0 - 50 || l.u > FENCE.u1 + 50 || l.v < FENCE.v0 - 50 || l.v > FENCE.v1 + 50) return;
    let { u, v } = l;
    for (const b of this.boxes) {
      if (b.off) continue;
      if (u < b.u0 - radius || u > b.u1 + radius || v < b.v0 - radius || v > b.v1 + radius) continue;
      // kürzester Weg hinaus
      const out = [b.u0 - radius - u, b.u1 + radius - u, b.v0 - radius - v, b.v1 + radius - v];
      const abs = out.map(Math.abs);
      const i = abs.indexOf(Math.min(...abs));
      if (i < 2) u += out[i];
      else v += out[i];
    }
    if (u !== l.u || v !== l.v) {
      p.x = this.center.x + this.dir.x * u + this.side.x * v;
      p.z = this.center.z + this.dir.z * u + this.side.z * v;
    }
  }

  /** Freie Sicht zwischen zwei Punkten (Gebäude und Gelände verdecken, der Zaun nicht) */
  lineClear(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const la = this.local(a.x, a.z);
    const lb = this.local(b.x, b.z);
    const du = lb.u - la.u;
    const dv = lb.v - la.v;
    for (const box of this.boxes) {
      if (box.seeThrough) continue;
      // wer selbst auf oder in dem Kasten steht (Turmwache), sieht über ihn hinweg
      if (la.u > box.u0 && la.u < box.u1 && la.v > box.v0 && la.v < box.v1) continue;
      // Strecke gegen Rechteck (Slab-Verfahren)
      let t0 = 0;
      let t1 = 1;
      const slab = (p: number, d: number, lo: number, hi: number) => {
        if (Math.abs(d) < 1e-9) return p >= lo && p <= hi;
        let ta = (lo - p) / d;
        let tb = (hi - p) / d;
        if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta);
        t1 = Math.min(t1, tb);
        return t0 <= t1;
      };
      if (!slab(la.u, du, box.u0, box.u1) || !slab(la.v, dv, box.v0, box.v1)) continue;
      // Höhe der Sichtlinie im Rechteck: verdeckt, wenn sie irgendwo unter dem Dach liegt
      const y0 = a.y + (b.y - a.y) * t0;
      const y1 = a.y + (b.y - a.y) * t1;
      if (Math.min(y0, y1) < box.top) return false;
    }
    // Gelände (Hügel, Böschungen)
    for (let i = 1; i < 8; i++) {
      const t = i / 8;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      if (this.terrain.heightAt(x, z) > a.y + (b.y - a.y) * t) return false;
    }
    return true;
  }

  /** Wie hell ist es hier nachts durch das Flutlicht? (0..1) */
  litAt(x: number, z: number): number {
    let best = 0;
    for (const f of this.floods) {
      const d = Math.hypot(x - f.x, z - f.z);
      if (d < f.r) best = Math.max(best, 1 - (d / f.r) ** 2);
    }
    return best;
  }

  /** Nachtbeleuchtung ein- und ausblenden */
  setNight(night: number) {
    for (const p of this.nightParts) p.mat.opacity = p.full * night;
    for (const m of this.lampMats) m.color.setScalar(0.35 + night * 0.65);
    for (const t of this.towers) {
      t.beam.visible = night > 0.15;
      t.spot.visible = night > 0.15;
    }
  }

  /** Scheinwerferkegel auf das aktuelle Ziel richten */
  aimBeams() {
    for (const t of this.towers) {
      const len = t.lamp.distanceTo(t.target);
      t.beam.position.copy(t.lamp);
      t.beam.lookAt(t.target);
      t.beam.scale.set(1, 1, len);
      t.spot.position.set(t.target.x, this.terrain.heightAt(t.target.x, t.target.z) + 0.6, t.target.z);
    }
  }

  // ---------- Aufbau ----------

  /** Rechteck auf dem Boden (dem Gelände folgend) */
  private flat(u0: number, u1: number, v0: number, v1: number, material: THREE.Material, lift: number) {
    const lu = u1 - u0;
    const lv = v1 - v0;
    const geo = new THREE.PlaneGeometry(lv, lu, Math.max(1, Math.round(lv / 12)), Math.max(1, Math.round(lu / 12))).rotateX(-Math.PI / 2);
    geo.rotateY(this.heading);
    const c = this.world((u0 + u1) / 2, (v0 + v1) / 2);
    geo.translate(c.x, 0, c.z);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setY(i, this.terrain.heightAt(pos.getX(i), pos.getZ(i)) + lift);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, material);
    this.group.add(mesh);
    return mesh;
  }

  private buildGround() {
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
    this.flat(-RUNWAY_LENGTH / 2, RUNWAY_LENGTH / 2, -RUNWAY_WIDTH / 2, RUNWAY_WIDTH / 2, concrete('', tex), 0.5);
    const grey = concrete('#6b6e70');
    for (const [u0, u1, v0, v1] of PAVED) this.flat(u0, u1, v0, v1, grey, 0.45);
    // gemähter Rasen innerhalb des Zauns (etwas gelblicher als draußen)
    this.flat(FENCE.u0, FENCE.u1, FENCE.v0, FENCE.v1, drapeMaterial(new THREE.MeshStandardMaterial({ color: '#7c9248', roughness: 1 }), 0.2, 0.001), 0.25);
  }

  private addBox(u: number, v: number, lu: number, lv: number, h: number, material: THREE.Material, seeThrough = false) {
    const p = this.world(u, v);
    // auf den tiefsten Punkt stellen, damit nichts schwebt
    let ground = Infinity;
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) ground = Math.min(ground, this.world(u + (a * lu) / 2, v + (b * lv) / 2).y);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(lv, h + 1, lu), material);
    mesh.position.set(p.x, ground + (h - 1) / 2, p.z);
    mesh.rotation.y = this.heading;
    this.group.add(mesh);
    this.boxes.push({ u0: u - lu / 2, u1: u + lu / 2, v0: v - lv / 2, v1: v + lv / 2, top: ground + h, seeThrough });
    return mesh;
  }

  private buildBuildings() {
    const m = (color: string, rough = 0.85) => new THREE.MeshStandardMaterial({ color, roughness: rough, flatShading: true });
    const concrete = m('#8b8d83');
    const camo = m('#5d6650');
    const roof = m('#3f4639');
    const glassMat = m('#28323b', 0.3);
    // Flugzeug-Schutzbauten (gewölbt, Tor zum Vorfeld)
    for (const u of [-220, -120, -20]) {
      const p = this.world(u, 205);
      const shelter = new THREE.Group();
      shelter.add(new THREE.Mesh(new THREE.CylinderGeometry(13, 13, 36, 14, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).scale(1, 0.62, 1), camo));
      const door = new THREE.Mesh(new THREE.BoxGeometry(22, 7, 0.4), m('#454b44'));
      door.position.set(0, 3.5, -18);
      shelter.add(door);
      shelter.position.set(p.x, p.y - 0.3, p.z);
      shelter.rotation.y = this.headingOf(0, -1);
      this.group.add(shelter);
      this.boxes.push({ u0: u - 13, u1: u + 13, v0: 187, v1: 223, top: p.y + 7.5 });
    }
    // Kontrollturm
    const tower = this.addBox(150, 205, 9, 9, 13, concrete);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(11, 3.2, 11), glassMat);
    cab.position.copy(tower.position).setY(tower.position.y + 7.6);
    cab.rotation.y = this.heading;
    this.group.add(cab);
    const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(12, 0.5, 12), roof);
    cabRoof.position.copy(cab.position).setY(cab.position.y + 1.85);
    cabRoof.rotation.y = this.heading;
    this.group.add(cabRoof);
    // Unterkünfte
    for (const [u, v] of [[240, 240], [300, 240], [240, 285], [300, 285]]) {
      this.addBox(u, v, 34, 12, 5.5, concrete);
      const p = this.world(u, v);
      const r = new THREE.Mesh(new THREE.BoxGeometry(13, 0.6, 35), roof);
      r.position.set(p.x, p.y + 5.6, p.z);
      r.rotation.y = this.heading;
      this.group.add(r);
    }
    // Werkstatthalle
    this.addBox(380, 185, 34, 24, 9, camo);
    // Wachhaus am Tor und Schranke
    this.addBox(300, FENCE.v1 - 8, 6, 5, 3.2, concrete);
    const gate = this.world((GATE.from + GATE.to) / 2, FENCE.v1);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, 15), m('#d23a2a'));
    bar.position.set(gate.x, gate.y + 1.1, gate.z);
    bar.rotation.y = this.heading;
    this.group.add(bar);
    // Tanklager
    for (const u of [-395, -365]) {
      const p = this.world(u, 240);
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 8, 16), m('#a7a99c', 0.6));
      tank.position.set(p.x, p.y + 4, p.z);
      this.group.add(tank);
      this.boxes.push({ u0: u - 6.5, u1: u + 6.5, v0: 233.5, v1: 246.5, top: p.y + 8 });
    }
    // Lastwagen und Kisten als Deckung
    for (const [u, v, a] of [[-90, 150, 0], [120, 170, 0.6], [-470, 40, 1.2], [-300, 260, 0.2]]) {
      const p = this.world(u, v);
      const truck = new THREE.Group();
      truck.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.4, 6).translate(0, 1.6, 0.8), camo));
      truck.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.0, 2).translate(0, 1.4, -3.2), m('#4a5242')));
      truck.position.set(p.x, p.y, p.z);
      truck.rotation.y = this.heading + a;
      this.group.add(truck);
      this.boxes.push({ u0: u - 3.5, u1: u + 3.5, v0: v - 3.5, v1: v + 3.5, top: p.y + 2.8 });
    }
    for (const [u, v] of [[-520, 70], [-430, 120], [-250, 60], [-600, -60], [-330, -60]]) {
      this.addBox(u, v, 3, 2.2, 1.6, m('#6a5a3a'));
    }
  }

  private buildFence() {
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
        const p = this.world(ua + (ub - ua) * t, va + (vb - va) * t);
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
      this.group.add(mesh);
      // Kollision: dünner Kasten entlang der Strecke
      const top = Math.max(this.world(ua, va).y, this.world(ub, vb).y) + FENCE_HEIGHT;
      const box: Box = { u0: Math.min(ua, ub) - 0.2, u1: Math.max(ua, ub) + 0.2, v0: Math.min(va, vb) - 0.2, v1: Math.max(va, vb) + 0.2, top, seeThrough: true };
      this.boxes.push(box);
      return { mesh, box };
    };
    const { u0, u1, v0, v1 } = FENCE;
    // Seite mit Lücken an den möglichen Löchern; die Lücken bekommen eigene Zaunstücke
    const withHoles = (side: 'v0' | 'u0', from: number, to: number, line: (t: number) => [number, number]) => {
      const holes = HOLES.map((h, i) => ({ ...h, i })).filter((h) => h.side === side).sort((a, b) => a.at - b.at);
      let at = from;
      for (const h of holes) {
        const a = h.at - HOLE_W / 2;
        const b = h.at + HOLE_W / 2;
        segment(...line(at), ...line(a));
        const patch = segment(...line(a), ...line(b));
        const torn = new THREE.Mesh(new THREE.PlaneGeometry(HOLE_W, 1.6), mat);
        const c = this.holeWorld(h.i);
        torn.position.set(c.x, c.y + 0.5, c.z);
        torn.rotation.y = this.heading + (side === 'u0' ? Math.PI / 2 : 0);
        torn.rotateX(-1.1);
        this.group.add(torn);
        this.patches[h.i] = { ...patch, torn };
        at = b;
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
    this.group.add(postMesh);
    this.setHole(0);
  }

  /** Mitte eines möglichen Lochs (Welt) */
  private holeWorld(i: number) {
    const h = HOLES[i];
    return h.side === 'v0' ? this.world(h.at, FENCE.v0) : this.world(FENCE.u0, h.at);
  }

  /** Öffnet eines der möglichen Löcher im Zaun, die anderen sind zu */
  setHole(i: number) {
    this.holeIndex = i;
    this.hole.copy(this.holeWorld(i));
    this.patches.forEach((p, k) => {
      p.mesh.visible = k !== i;
      p.box.off = k === i;
      p.torn.visible = k === i;
    });
  }

  /** Grundriss für den Lageplan, alles in u/v (u entlang der Bahn, v quer) */
  layout() {
    const l = (p: THREE.Vector3) => this.local(p.x, p.z);
    return {
      fence: FENCE,
      gate: GATE,
      runway: { length: RUNWAY_LENGTH, width: RUNWAY_WIDTH },
      paved: PAVED,
      buildings: this.boxes.filter((b) => !b.seeThrough && !b.off && b.u1 - b.u0 > 3),
      towers: this.towers.map((t) => l(t.pos)),
      hole: l(this.hole),
      holeSide: HOLES[this.holeIndex].side,
      mig: l(this.migSpot),
    };
  }

  /** Anzahl der möglichen Löcher */
  get holeCount() {
    return HOLES.length;
  }

  private buildTowers() {
    const wood = new THREE.MeshStandardMaterial({ color: '#5a4a36', roughness: 0.9, flatShading: true });
    const beamMat = new THREE.MeshBasicMaterial({ color: '#fff6d8', transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const spotMat = drapeMaterial(new THREE.MeshBasicMaterial({ color: '#fff3c4', map: glowTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0.8)'), transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }), 1.5, 0.002);
    const places: [number, number, number][] = [
      [-700, -72, 0],
      [-700, 312, 1.5],
      [690, -72, 3],
      [690, 312, 4.5],
      [-60, -72, 2.2],
    ];
    for (const [u, v, phase] of places) {
      const p = this.world(u, v);
      const t = new THREE.Group();
      for (const [a, b] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) {
        t.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 8, 0.3).translate(a, 4, b), wood));
      }
      t.add(new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.3, 4.2).translate(0, 8, 0), wood));
      t.add(new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.1, 0.15).translate(0, 8.7, 2.05), wood));
      t.add(new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.1, 0.15).translate(0, 8.7, -2.05), wood));
      t.add(new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.1, 4.2).translate(2.05, 8.7, 0), wood));
      t.add(new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.1, 4.2).translate(-2.05, 8.7, 0), wood));
      t.add(new THREE.Mesh(new THREE.ConeGeometry(3.4, 1.6, 4).rotateY(Math.PI / 4).translate(0, 11.2, 0), wood));
      t.position.copy(p);
      t.rotation.y = this.heading;
      this.group.add(t);
      this.boxes.push({ u0: u - 2.1, u1: u + 2.1, v0: v - 2.1, v1: v + 2.1, top: p.y + 9.3 });
      // Lichtkegel: Länge 1 entlang +z, wird auf das Ziel gestreckt
      const beam = new THREE.Mesh(new THREE.ConeGeometry(6, 1, 16, 1, true).rotateX(-Math.PI / 2).translate(0, 0, 0.5), beamMat);
      beam.visible = false;
      this.group.add(beam);
      const spot = new THREE.Mesh(new THREE.PlaneGeometry(17, 17).rotateX(-Math.PI / 2), spotMat);
      spot.visible = false;
      this.group.add(spot);
      const bulbMat = new THREE.SpriteMaterial({ map: glowTexture(), color: '#fff3c4', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const bulb = new THREE.Sprite(bulbMat);
      bulb.scale.setScalar(4);
      bulb.position.set(p.x, p.y + 9.6, p.z);
      this.group.add(bulb);
      this.nightParts.push({ mat: bulbMat, full: 1 });
      this.towers.push({ pos: p, lamp: p.clone().setY(p.y + 9.6), target: this.world(u + 40, v + 40), beam, spot, phase });
    }
    this.aimBeams();
  }

  private buildFloodlights() {
    const glow = glowTexture('rgba(255,236,190,1)', 'rgba(255,220,150,0.35)');
    const poleMat = new THREE.MeshStandardMaterial({ color: '#6c7176' });
    const lamps: [number, number, number][] = [
      [-300, 92, 34],
      [-60, 92, 34],
      [200, 92, 34],
      [-120, 250, 30],
      [270, 262, 32],
      [285, 318, 22],
      [-380, 212, 24],
      [-505, 38, 22],
    ];
    for (const [u, v, r] of lamps) {
      const p = this.world(u, v);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 12, 6).translate(0, 6, 0), poleMat);
      pole.position.copy(p);
      this.group.add(pole);
      const lampMat = new THREE.MeshBasicMaterial({ color: '#fff0c8' });
      this.lampMats.push(lampMat);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.4, 0.8), lampMat);
      lamp.position.set(p.x, p.y + 12, p.z);
      this.group.add(lamp);
      const haloMat = new THREE.SpriteMaterial({ map: glow, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const halo = new THREE.Sprite(haloMat);
      halo.scale.setScalar(9);
      halo.position.copy(lamp.position);
      this.group.add(halo);
      this.nightParts.push({ mat: haloMat, full: 0.9 });
      // Lichtfleck auf dem Boden
      const poolMat = drapeMaterial(new THREE.MeshBasicMaterial({ map: glow, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, color: '#ffe7b0' }), 1.2, 0.002) as THREE.MeshBasicMaterial;
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(r * 2.2, r * 2.2).rotateX(-Math.PI / 2), poolMat);
      pool.position.set(p.x, p.y + 0.7, p.z);
      this.group.add(pool);
      this.nightParts.push({ mat: poolMat, full: 0.7 });
      this.floods.push({ x: p.x, z: p.z, r });
      this.boxes.push({ u0: u - 0.3, u1: u + 0.3, v0: v - 0.3, v1: v + 0.3, top: p.y + 12, seeThrough: true });
    }
  }

  private placeJet(u: number, v: number, turn: number) {
    const jet = buildMig29();
    const p = this.world(u, v);
    jet.model.position.set(p.x, p.y + 1.4, p.z);
    jet.model.rotation.y = this.heading + turn;
    for (const f of jet.flames ?? []) f.visible = false;
    this.group.add(jet.model);
    return jet.model;
  }
}
