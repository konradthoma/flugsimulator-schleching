import * as THREE from 'three';
import { Terrain } from './terrain';
import { headingOf } from '../util/geo';
import { buildBase, placeJet } from './base/build';
import { CENTER, DIR_DEG, FENCE, GATE, HOLES, MIG, PARKED_JETS, PAVED, RUNWAY } from './base/layout';
import { LIGHTS_ON } from './base/lights';

/**
 * Feindliche Basis (erfunden) für die Mission „Operation Nachtfalke“.
 * Liegt auf einer ebenen Wiese im Norden des Gebiets. Alles wird in einem eigenen
 * Koordinatensystem geplant: u entlang der Startbahn (Richtung Heimat), v quer dazu.
 * Lage-Daten stehen in base/layout.ts, der Aufbau in base/build.ts; hier sind die Abfragen
 * (Kollision, Sichtlinie, Helligkeit, Lageplan).
 */

export interface Box {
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
  /** Welches Loch gerade offen ist */
  holeIndex = 0;

  // vom Aufbau (base/build.ts) gefüllt
  /** Kollisions- und Sichtkästen in u/v */
  readonly boxes: Box[] = [];
  /** Zaunstücke über den möglichen Löchern und das aufgebogene Stück je Loch */
  readonly patches: { mesh: THREE.Mesh; box: Box; torn: THREE.Mesh }[] = [];
  /** Flutlicht-Kreise (Welt) */
  readonly floods: { x: number; z: number; r: number }[] = [];
  readonly nightParts: { mat: THREE.Material & { opacity: number }; full: number }[] = [];
  readonly lampMats: THREE.MeshBasicMaterial[] = [];

  private layoutCache: ReturnType<EnemyBase['buildLayout']> | null = null;

  constructor(private terrain: Terrain) {
    const a = THREE.MathUtils.degToRad(DIR_DEG);
    this.dir.set(Math.sin(a), 0, -Math.cos(a));
    this.side.set(-this.dir.z, 0, this.dir.x);
    this.heading = headingOf(this.dir.x, this.dir.z);
    this.center.set(CENTER.x, terrain.heightAt(CENTER.x, CENTER.z), CENTER.z);
    this.migSpot = this.world(MIG.u, MIG.v);
    this.hole = this.holeWorld(0);
    this.gate = this.world((GATE.from + GATE.to) / 2, FENCE.v1);
    buildBase(this);
    this.setHole(0);
    this.migModel = placeJet(this, MIG.u, MIG.v, 0);
    for (const [u, v, turn] of PARKED_JETS) placeJet(this, u, v, turn);
  }

  /** Geländehöhe (Welt) */
  groundAt(x: number, z: number) {
    return this.terrain.heightAt(x, z);
  }

  /** Punkt in Basis-Koordinaten (auf dem Boden) */
  world(u: number, v: number, lift = 0): THREE.Vector3 {
    const x = this.center.x + this.dir.x * u + this.side.x * v;
    const z = this.center.z + this.dir.z * u + this.side.z * v;
    return new THREE.Vector3(x, this.terrain.heightAt(x, z) + lift, z);
  }

  local(x: number, z: number) {
    return { u: this.localU(x, z), v: this.localV(x, z) };
  }

  private localU(x: number, z: number) {
    return (x - this.center.x) * this.dir.x + (z - this.center.z) * this.dir.z;
  }

  private localV(x: number, z: number) {
    return (x - this.center.x) * this.side.x + (z - this.center.z) * this.side.z;
  }

  /** Richtung (rad) aus einer Richtung in Basis-Koordinaten */
  headingOf(du: number, dv: number) {
    const x = this.dir.x * du + this.side.x * dv;
    const z = this.dir.z * du + this.side.z * dv;
    return headingOf(x, z);
  }

  /** Keine Bäume und Häuser auf der Basis */
  blocks(x: number, z: number): boolean {
    const u = this.localU(x, z);
    const v = this.localV(x, z);
    return u > FENCE.u0 - 25 && u < FENCE.u1 + 25 && v > FENCE.v0 - 25 && v < FENCE.v1 + 25;
  }

  /** Innerhalb des Zauns? */
  inside(x: number, z: number): boolean {
    const u = this.localU(x, z);
    const v = this.localV(x, z);
    return u > FENCE.u0 && u < FENCE.u1 && v > FENCE.v0 && v < FENCE.v1;
  }

  /** Punkt in den Zaun holen (mindestens margin m vom Zaun entfernt); ändert p */
  clampInside(p: THREE.Vector3, margin: number) {
    const u = THREE.MathUtils.clamp(this.localU(p.x, p.z), FENCE.u0 + margin, FENCE.u1 - margin);
    const v = THREE.MathUtils.clamp(this.localV(p.x, p.z), FENCE.v0 + margin, FENCE.v1 - margin);
    p.x = this.center.x + this.dir.x * u + this.side.x * v;
    p.z = this.center.z + this.dir.z * u + this.side.z * v;
    return p;
  }

  /** Schiebt eine Figur aus Gebäuden und Zaun heraus. */
  collide(p: THREE.Vector3, radius: number) {
    const u0 = this.localU(p.x, p.z);
    const v0 = this.localV(p.x, p.z);
    if (u0 < FENCE.u0 - 50 || u0 > FENCE.u1 + 50 || v0 < FENCE.v0 - 50 || v0 > FENCE.v1 + 50) return;
    let u = u0;
    let v = v0;
    for (const b of this.boxes) {
      if (b.off) continue;
      if (u < b.u0 - radius || u > b.u1 + radius || v < b.v0 - radius || v > b.v1 + radius) continue;
      // kürzester Weg hinaus (bei Gleichstand gewinnt die erste Seite: u0, u1, v0, v1)
      const a = b.u0 - radius - u;
      const c = b.u1 + radius - u;
      const d = b.v0 - radius - v;
      const e = b.v1 + radius - v;
      let best = a;
      let alongU = true;
      if (Math.abs(c) < Math.abs(best)) best = c;
      if (Math.abs(d) < Math.abs(best)) {
        best = d;
        alongU = false;
      }
      if (Math.abs(e) < Math.abs(best)) {
        best = e;
        alongU = false;
      }
      if (alongU) u += best;
      else v += best;
    }
    if (u !== u0 || v !== v0) {
      p.x = this.center.x + this.dir.x * u + this.side.x * v;
      p.z = this.center.z + this.dir.z * u + this.side.z * v;
    }
  }

  /** Freie Sicht zwischen zwei Punkten (Gebäude und Gelände verdecken, der Zaun nicht) */
  lineClear(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const au = this.localU(a.x, a.z);
    const av = this.localV(a.x, a.z);
    const du = this.localU(b.x, b.z) - au;
    const dv = this.localV(b.x, b.z) - av;
    for (const box of this.boxes) {
      if (box.seeThrough || box.off) continue;
      // wer selbst auf oder in dem Kasten steht (Turmwache), sieht über ihn hinweg
      if (au > box.u0 && au < box.u1 && av > box.v0 && av < box.v1) continue;
      // Strecke gegen Rechteck (Slab-Verfahren), erst entlang u, dann v
      let t0 = 0;
      let t1 = 1;
      if (Math.abs(du) < 1e-9) {
        if (au < box.u0 || au > box.u1) continue;
      } else {
        let ta = (box.u0 - au) / du;
        let tb = (box.u1 - au) / du;
        if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta);
        t1 = Math.min(t1, tb);
        if (t0 > t1) continue;
      }
      if (Math.abs(dv) < 1e-9) {
        if (av < box.v0 || av > box.v1) continue;
      } else {
        let ta = (box.v0 - av) / dv;
        let tb = (box.v1 - av) / dv;
        if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta);
        t1 = Math.min(t1, tb);
        if (t0 > t1) continue;
      }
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

  /** Helligkeit durch das Flutlicht, wenn es an ist (0..1) */
  litAt(x: number, z: number): number {
    let best = 0;
    for (const f of this.floods) {
      const dx = x - f.x;
      const dz = z - f.z;
      const q = (dx * dx + dz * dz) / (f.r * f.r);
      if (q < 1) best = Math.max(best, 1 - q);
    }
    return best;
  }

  /** Nachtbeleuchtung ein- und ausblenden */
  setNight(night: number) {
    const on = night > LIGHTS_ON;
    for (const p of this.nightParts) p.mat.opacity = p.full * night;
    for (const m of this.lampMats) m.color.setScalar(0.35 + night * 0.65);
    for (const t of this.towers) {
      t.beam.visible = on;
      t.spot.visible = on;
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

  /** Mitte eines möglichen Lochs (Welt) */
  holeWorld(i: number) {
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
    this.layoutCache = null;
  }

  /** Grundriss für den Lageplan, alles in u/v (u entlang der Bahn, v quer) */
  layout() {
    if (!this.layoutCache) this.layoutCache = this.buildLayout();
    return this.layoutCache;
  }

  private buildLayout() {
    const l = (p: THREE.Vector3) => this.local(p.x, p.z);
    return {
      fence: FENCE,
      gate: GATE,
      runway: RUNWAY,
      paved: PAVED,
      buildings: this.boxes.filter((b) => !b.seeThrough && !b.off && b.u1 - b.u0 > 3),
      towers: this.towers.map((t) => l(t.pos)),
      floods: this.floods.map((f) => ({ ...this.local(f.x, f.z), r: f.r })),
      hole: l(this.hole),
      holeSide: HOLES[this.holeIndex].side,
      mig: l(this.migSpot),
    };
  }

  /** Anzahl der möglichen Löcher */
  get holeCount() {
    return HOLES.length;
  }
}
