import * as THREE from 'three';
import { LAND, Terrain } from '../world/terrain';
import { glowTexture } from '../util/textures';
import { seededRandom } from '../util/noise';
import type { Mission, MissionEvent } from './missions';
import { headingOf } from '../util/geo';

interface Hotspot {
  pos: THREE.Vector3;
  health: number;
  burning: boolean;
  flames: THREE.Group;
  scorch: THREE.Mesh;
  phase: number;
}

/** Gleiche Ereignisse wie bei den anderen Missionen */
export type FireEvent = MissionEvent;

const WATER_POOL = 520;
const SMOKE_POOL = 320;
const START_FIRES = 5;
const MAX_FIRES = 14;
/** Alle so viele Sekunden springt das Feuer weiter */
const SPREAD_EVERY = 110;
/** Wirkung eines Wassertropfens auf einen Brandherd */
const HIT = 1 / 20;
const HIT_RADIUS = 24;

/** Bevorzugte Stelle für den Brand: Waldhang zwischen Rottau und Bernau, ca. 5 km vom Chiemsee */
const PREFERRED = new THREE.Vector2(300, -7800);

/**
 * Mission "Waldbrand löschen":
 * Im Wald südlich des Chiemsees brennt es. Mit dem Löschflugzeug setzt man auf dem See auf und
 * füllt beim Gleiten über das Wasser den Tank (ca. 9 s); mit dem Hubschrauber schwebt man tief
 * über dem Wasser und füllt den Löschbehälter am Seil. Dann tief über den Brand fliegen und
 * abwerfen. Das Wasser fällt mit der Fluggeschwindigkeit nach vorne – also etwas früher auslösen!
 * Das Feuer breitet sich aus; bei 14 Brandherden ist es außer Kontrolle.
 */
export class FireMission {
  readonly group = new THREE.Group();
  readonly mission: Mission;
  readonly center: THREE.Vector3;
  readonly scoopPoint: THREE.Vector3;
  readonly light = new THREE.PointLight('#ff7a2a', 0, 900, 1.4);

  active = false;
  /** Füllstand 0..1 */
  tank = 0;
  elapsed = 0;
  private heli = false;
  private hotspots: Hotspot[] = [];
  private spreadTimer = 0;
  private dropLeft = 0;
  private finished = false;
  private rand = seededRandom(5);
  private lastFill = 0;

  private flameGeo = new THREE.ConeGeometry(1, 1, 7, 1, true).translate(0, 0.5, 0);
  private flameMats = [
    new THREE.MeshBasicMaterial({ color: '#ff5a14', transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    new THREE.MeshBasicMaterial({ color: '#ffb02e', transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
  ];
  /** Brandfleck: eine gemeinsame Form für alle Herde (wird beim Neustart nicht neu gebaut) */
  private scorchGeo = new THREE.CircleGeometry(16, 12).rotateX(-Math.PI / 2);
  private scorchMat = new THREE.MeshBasicMaterial({ color: '#1b1612', transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });

  // Wassertropfen, Rauch und Dampf als Punktwolken
  private water = this.pool(WATER_POOL, '#dff1ff', 4.5, 0.85);
  private waterVel = new Float32Array(WATER_POOL * 3);
  private waterKind = new Uint8Array(WATER_POOL); // 0 = frei, 1 = Löschwasser, 2 = Gischt
  private smoke = this.pool(SMOKE_POOL, '#4a4440', 130, 0.62);
  private smokeAge = new Float32Array(SMOKE_POOL).fill(999);
  private steam = this.pool(120, '#f4f4f4', 45, 0.55);
  private steamAge = new Float32Array(120).fill(999);
  private nextWater = 0;
  private nextSmoke = 0;
  private nextSteam = 0;
  private smokeTimer = 0;

  // Löschbehälter unter dem Hubschrauber
  private bucket: THREE.Group;
  private bucketLine: THREE.Line;
  private bucketPos = new THREE.Vector3();
  private bucketVel = new THREE.Vector3();

  constructor(private terrain: Terrain) {
    this.center = this.findFireSpot();
    this.scoopPoint = this.findScoopPoint();
    this.group.add(this.water.points, this.smoke.points, this.steam.points, this.light);
    this.light.position.copy(this.center).y += 40;

    const bucketMat = new THREE.MeshStandardMaterial({ color: '#e23b22', roughness: 0.7, flatShading: true });
    this.bucket = new THREE.Group();
    this.bucket.add(new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.7, 1.6, 10), bucketMat));
    this.bucketLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: '#222' }));
    this.bucketLine.frustumCulled = false;
    this.bucket.visible = this.bucketLine.visible = false;
    this.group.add(this.bucket, this.bucketLine);

    // Start: in der Luft zwischen Brand und See, Blick zum See
    const t = terrain;
    const start = this.center.clone().lerp(this.scoopPoint, 0.5);
    let maxH = 0;
    for (let k = 0; k <= 10; k++) {
      const p = this.center.clone().lerp(this.scoopPoint, k / 10);
      maxH = Math.max(maxH, t.heightAt(p.x, p.z));
    }
    start.y = maxH + 320;
    const heading = headingOf(this.scoopPoint.x - start.x, this.scoopPoint.z - start.z);
    this.mission = {
      id: 'loeschflug',
      name: '🔥 Waldbrand löschen',
      description: 'Im Wald südlich des Chiemsees brennt es! Tanke Wasser auf dem See (Löschflugzeug: aufsetzen und übers Wasser gleiten, Hubschrauber: tief schweben) und wirf es über dem Feuer ab (B).',
      reward: 150,
      waterBomber: true,
      start: { position: start, heading, onGround: false },
      steps: [],
    };
    this.group.visible = false;
  }

  private pool(count: number, color: string, size: number, opacity: number) {
    const geo = new THREE.BufferGeometry();
    const arr = new Float32Array(count * 3).fill(-1e5);
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const mat = new THREE.PointsMaterial({ color, size, map: glowTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0.7)'), transparent: true, opacity, depthWrite: false });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    return { points, arr, attr: geo.attributes.position as THREE.BufferAttribute };
  }

  /** Waldstück mit mäßiger Neigung, möglichst nah an der bevorzugten Stelle */
  private findFireSpot(): THREE.Vector3 {
    const t = this.terrain;
    let best: THREE.Vector3 | null = null;
    let bestD = Infinity;
    for (let x = PREFERRED.x - 2500; x <= PREFERRED.x + 2500; x += 100) {
      for (let z = PREFERRED.y - 2500; z <= PREFERRED.y + 2500; z += 100) {
        const d = Math.hypot(x - PREFERRED.x, z - PREFERRED.y);
        if (d >= bestD || t.landAt(x, z) !== LAND.forest) continue;
        const slope = t.slopeAt(x, z);
        if (slope < 0.05 || slope > 0.45) continue;
        let forest = 0;
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2;
          if (t.landAt(x + Math.cos(a) * 120, z + Math.sin(a) * 120) === LAND.forest) forest++;
        }
        if (forest < 10) continue;
        bestD = d;
        best = new THREE.Vector3(x, t.heightAt(x, z), z);
      }
    }
    return best ?? new THREE.Vector3(PREFERRED.x, t.heightAt(PREFERRED.x, PREFERRED.y), PREFERRED.y);
  }

  /** Stelle auf dem Chiemsee: vom Brand nach Norden bis zum See, dann ein Stück hinaus */
  private findScoopPoint(): THREE.Vector3 {
    const t = this.terrain;
    for (let d = 200; d < 15000; d += 100) {
      const x = this.center.x;
      const z = this.center.z - d;
      if (t.isLake(x, z) && t.lakeName(x, z) === 'Chiemsee') {
        const p = new THREE.Vector3(x, t.surfaceAt(x, z - 1100), z - 1100);
        if (t.isLake(p.x, p.z)) return p;
        return new THREE.Vector3(x, t.surfaceAt(x, z - 400), z - 400);
      }
    }
    return new THREE.Vector3(this.center.x, 515, this.center.z - 6000);
  }

  begin(heli: boolean) {
    this.active = true;
    this.heli = heli;
    this.group.visible = true;
    this.tank = 0;
    this.elapsed = 0;
    this.spreadTimer = 0;
    this.dropLeft = 0;
    this.finished = false;
    this.lastFill = 0;
    for (const h of this.hotspots) this.group.remove(h.flames, h.scorch);
    this.hotspots = [];
    this.rand = seededRandom(5);
    this.addHotspot(this.center);
    while (this.hotspots.length < START_FIRES) this.spread();
    this.water.arr.fill(-1e5);
    this.waterKind.fill(0);
    this.smoke.arr.fill(-1e5);
    this.smokeAge.fill(999);
    this.steam.arr.fill(-1e5);
    this.steamAge.fill(999);
    this.bucket.visible = this.bucketLine.visible = heli;
    this.bucketPos.set(0, -1e5, 0);
  }

  stop() {
    this.active = false;
    this.group.visible = false;
    this.light.intensity = 0;
  }

  get burning(): number {
    let n = 0;
    for (const h of this.hotspots) if (h.burning) n++;
    return n;
  }

  private addHotspot(p: THREE.Vector3) {
    const flames = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(this.flameGeo, this.flameMats[i % 2]);
      m.position.set((this.rand() - 0.5) * 12, 0, (this.rand() - 0.5) * 12);
      m.scale.set(4 + this.rand() * 3, 10 + this.rand() * 10, 4 + this.rand() * 3);
      flames.add(m);
    }
    const y = this.terrain.heightAt(p.x, p.z);
    flames.position.set(p.x, y + 2, p.z);
    const scorch = new THREE.Mesh(this.scorchGeo, this.scorchMat);
    scorch.position.set(p.x, y + 0.6, p.z);
    this.group.add(flames, scorch);
    this.hotspots.push({ pos: new THREE.Vector3(p.x, y, p.z), health: 1, burning: true, flames, scorch, phase: this.rand() * 10 });
  }

  /** Feuer springt auf ein Waldstück neben einem brennenden Herd über */
  private spread() {
    const burning = this.hotspots.filter((h) => h.burning);
    const from = burning.length ? burning[Math.floor(this.rand() * burning.length)] : this.hotspots[0];
    for (let tries = 0; tries < 20; tries++) {
      const a = this.rand() * Math.PI * 2;
      const r = 32 + this.rand() * 22;
      const x = from.pos.x + Math.cos(a) * r;
      const z = from.pos.z + Math.sin(a) * r;
      if (this.terrain.isWater(x, z)) continue;
      if (Math.hypot(x - this.center.x, z - this.center.z) > 260) continue;
      if (this.hotspots.some((h) => h.burning && Math.hypot(h.pos.x - x, h.pos.z - z) < 22)) continue;
      this.addHotspot(new THREE.Vector3(x, 0, z));
      return;
    }
  }

  /** Ziel für den Pfeil */
  get target(): THREE.Vector3 {
    return this.tank > 0.15 || this.dropLeft > 0 ? this.center : this.scoopPoint;
  }

  statusText(agl: number, scooper: boolean): string {
    const pct = Math.round(this.tank * 100);
    if (this.dropLeft > 0) return '💧 Wasser marsch!';
    if (this.lastFill > 0) return `Wasser tanken … ${pct} %`;
    if (this.tank >= 0.99) {
      const d = Math.hypot(this.center.x - this.bucketOrVehicle.x, this.center.z - this.bucketOrVehicle.z);
      if (d < 700) return agl > 110 ? `Tiefer! Unter 100 m abwerfen (jetzt ${Math.round(agl)} m)` : 'Gleich abwerfen – Wasser fällt nach vorne, etwas früher auslösen!';
      return `💧 Tank voll – flieg zum Brand (${(d / 1000).toFixed(1).replace('.', ',')} km)`;
    }
    if (this.tank > 0.15) return `💧 ${pct} % im Tank – nachtanken oder abwerfen`;
    return scooper ? 'Flieg zum Chiemsee: auf dem Wasser aufsetzen und mit Tempo übers Wasser gleiten' : 'Flieg zum Chiemsee und schwebe tief übers Wasser, um den Behälter zu füllen';
  }

  private bucketOrVehicle = new THREE.Vector3();
  private tmpFrom = new THREE.Vector3();
  private tmpVel = new THREE.Vector3();

  /**
   * Ein Schritt. vel = Geschwindigkeit des Fluggeräts (m/s, Welt),
   * drop = Abwurfknopf gedrückt, wind = Grundwind.
   */
  update(dt: number, pos: THREE.Vector3, vel: THREE.Vector3, onGround: boolean, agl: number, drop: boolean, wind: THREE.Vector3): FireEvent | null {
    if (!this.active) return null;
    // mehrere Meldungen im selben Schritt (z. B. Tank voll und gelöscht) gehen nicht verloren
    const texts: string[] = [];
    if (!this.finished) this.elapsed += dt;
    const t = this.terrain;
    const speed = vel.length();

    // --- Hubschrauber: Behälter pendelt am Seil ---
    if (this.heli) {
      const hang = pos.clone().setY(pos.y - 13);
      if (this.bucketPos.distanceTo(hang) > 60) {
        this.bucketPos.copy(hang);
        this.bucketVel.set(0, 0, 0);
      }
      this.bucketVel.addScaledVector(hang.clone().sub(this.bucketPos), dt * 6).multiplyScalar(Math.exp(-dt * 2.5));
      this.bucketPos.addScaledVector(this.bucketVel, dt);
      const ground = t.surfaceAt(this.bucketPos.x, this.bucketPos.z) + 0.8;
      if (this.bucketPos.y < ground) this.bucketPos.y = ground;
      this.bucket.position.copy(this.bucketPos);
      const lp = this.bucketLine.geometry.attributes.position as THREE.BufferAttribute;
      lp.setXYZ(0, pos.x, pos.y - 1, pos.z);
      lp.setXYZ(1, this.bucketPos.x, this.bucketPos.y + 0.8, this.bucketPos.z);
      lp.needsUpdate = true;
    }
    this.bucketOrVehicle.copy(this.heli ? this.bucketPos : pos);

    // --- Wasser aufnehmen ---
    this.lastFill = Math.max(0, this.lastFill - dt);
    if (!this.finished && this.dropLeft <= 0 && this.tank < 1) {
      let filling = false;
      if (this.heli) {
        const dip = this.bucketPos.y - t.surfaceAt(this.bucketPos.x, this.bucketPos.z) < 2.5;
        filling = dip && t.isLake(this.bucketPos.x, this.bucketPos.z) && speed < 9;
        if (filling) this.tank = Math.min(1, this.tank + dt / 4);
      } else {
        filling = onGround && t.isLake(pos.x, pos.z) && speed > 16;
        if (filling) {
          this.tank = Math.min(1, this.tank + dt / 9);
          // Gischt hinter dem Rumpf
          for (let k = 0; k < 3; k++) {
            const from = this.tmpFrom.set((this.rand() - 0.5) * 3, -0.8, 0).add(pos);
            this.emitWater(from, this.tmpVel.set((this.rand() - 0.5) * 6, 3 + this.rand() * 5, (this.rand() - 0.5) * 6).addScaledVector(vel, 0.4), 2);
          }
        }
      }
      if (filling) {
        this.lastFill = 0.4;
        if (this.tank >= 1) texts.push('Tank voll! 💧');
      }
    }

    // --- Abwerfen ---
    if (drop && this.tank > 0.05 && this.dropLeft <= 0 && !this.finished) this.dropLeft = 1.6 * this.tank;
    if (this.dropLeft > 0) {
      const capacity = this.heli ? 160 : 280;
      const perSecond = capacity / 1.6;
      const n = Math.round(perSecond * dt + this.rand() * 0.5);
      const from = this.heli ? this.tmpFrom.copy(this.bucketPos).setY(this.bucketPos.y - 0.8) : this.tmpFrom.copy(pos).setY(pos.y - 1.4);
      // aus großer Höhe zerstäubt das Wasser und verdunstet zum Teil
      const spread = 11 + Math.max(0, agl - 60) * 0.06;
      for (let k = 0; k < n; k++) {
        const v = this.tmpVel.set((this.rand() - 0.5) * spread, -this.rand() * 2, (this.rand() - 0.5) * spread).addScaledVector(vel, this.heli ? 0.6 : 0.85);
        if (this.rand() < THREE.MathUtils.clamp((agl - 110) / 220, 0, 0.75)) continue;
        this.emitWater(from, v, 1);
      }
      this.dropLeft -= dt;
      this.tank = Math.max(0, this.tank - dt / 1.6);
      if (this.dropLeft <= 0) this.tank = 0;
    }

    // --- Wassertropfen fliegen ---
    const arr = this.water.arr;
    for (let i = 0; i < WATER_POOL; i++) {
      if (!this.waterKind[i]) continue;
      const k = i * 3;
      this.waterVel[k + 1] -= 9.81 * dt;
      const drag = Math.exp(-dt * 0.7);
      this.waterVel[k] = (this.waterVel[k] - wind.x) * drag + wind.x;
      this.waterVel[k + 2] = (this.waterVel[k + 2] - wind.z) * drag + wind.z;
      this.waterVel[k + 1] *= Math.exp(-dt * 0.15);
      arr[k] += this.waterVel[k] * dt;
      arr[k + 1] += this.waterVel[k + 1] * dt;
      arr[k + 2] += this.waterVel[k + 2] * dt;
      const ground = t.surfaceAt(arr[k], arr[k + 2]);
      if (arr[k + 1] <= ground) {
        if (this.waterKind[i] === 1) {
          for (const h of this.hotspots) {
            if (!h.burning) continue;
            if (Math.hypot(h.pos.x - arr[k], h.pos.z - arr[k + 2]) < HIT_RADIUS) {
              h.health -= HIT;
              if (this.rand() < 0.3) this.emitSteam(h.pos);
              if (h.health <= 0) {
                h.burning = false;
                h.flames.visible = false;
                for (let s = 0; s < 6; s++) this.emitSteam(h.pos);
                texts.push(this.burning === 0 ? 'Gelöscht! 🎉' : `Brandherd gelöscht! Noch ${this.burning}`);
              }
            }
          }
        }
        this.waterKind[i] = 0;
        arr[k + 1] = -1e5;
      }
    }
    this.water.attr.needsUpdate = true;

    // --- Feuer: flackern, ausbreiten, Rauch ---
    const burning = this.burning;
    if (!this.finished) {
      this.spreadTimer += dt;
      if (this.spreadTimer > SPREAD_EVERY && burning > 0) {
        this.spreadTimer = 0;
        this.spread();
        texts.push('⚠ Das Feuer breitet sich aus!');
      }
      if (this.burning >= MAX_FIRES) {
        this.finished = true;
        return { type: 'fail', reason: 'Der Waldbrand ist außer Kontrolle!' };
      }
      if (burning === 0) {
        this.finished = true;
        return { type: 'done', time: this.elapsed };
      }
    }
    this.animate(dt, wind);
    return texts.length ? { type: 'step', text: texts.join(' · ') } : null;
  }

  private emitWater(from: THREE.Vector3, vel: THREE.Vector3, kind: 1 | 2) {
    const i = this.nextWater;
    this.nextWater = (this.nextWater + 1) % WATER_POOL;
    this.waterKind[i] = kind;
    const k = i * 3;
    const arr = this.water.arr;
    arr[k] = from.x;
    arr[k + 1] = from.y;
    arr[k + 2] = from.z;
    this.waterVel[k] = vel.x;
    this.waterVel[k + 1] = vel.y;
    this.waterVel[k + 2] = vel.z;
  }

  private emitSteam(p: THREE.Vector3) {
    const i = this.nextSteam;
    this.nextSteam = (this.nextSteam + 1) % this.steamAge.length;
    this.steamAge[i] = 0;
    const arr = this.steam.arr;
    arr[i * 3] = p.x + (this.rand() - 0.5) * 20;
    arr[i * 3 + 1] = p.y + 4;
    arr[i * 3 + 2] = p.z + (this.rand() - 0.5) * 20;
  }

  /** Flammen, Licht, Rauch und Dampf bewegen (läuft auch ohne aktiven Abwurf) */
  private animate(dt: number, wind: THREE.Vector3) {
    let lit = 0;
    for (const h of this.hotspots) {
      if (!h.burning) continue;
      lit++;
      h.phase += dt * 7;
      const life = 0.5 + h.health * 0.5;
      h.flames.children.forEach((m, i) => {
        m.scale.y = (10 + Math.sin(h.phase + i * 1.7) * 3 + Math.sin(h.phase * 2.3 + i) * 2) * life;
      });
    }
    this.light.intensity = lit ? (3 + Math.sin(this.elapsed * 13) * 0.6) * Math.min(1, lit / 4) * 4000 : 0;

    // Rauch steigt aus jedem Brandherd, treibt mit dem Wind und dehnt sich aus
    this.smokeTimer += dt * (3 + lit * 1.6);
    while (this.smokeTimer > 1) {
      this.smokeTimer -= 1;
      // zufälligen brennenden Herd wählen (lit = Anzahl der brennenden)
      let pick = Math.floor(this.rand() * lit);
      const h = lit ? this.hotspots.find((s) => s.burning && pick-- === 0) : undefined;
      if (!h) break;
      const i = this.nextSmoke;
      this.nextSmoke = (this.nextSmoke + 1) % SMOKE_POOL;
      this.smokeAge[i] = 0;
      const arr = this.smoke.arr;
      arr[i * 3] = h.pos.x + (this.rand() - 0.5) * 10;
      arr[i * 3 + 1] = h.pos.y + 15;
      arr[i * 3 + 2] = h.pos.z + (this.rand() - 0.5) * 10;
    }
    for (let i = 0; i < SMOKE_POOL; i++) {
      if (this.smokeAge[i] > 60) continue;
      this.smokeAge[i] += dt;
      const k = i * 3;
      const rise = 12 * Math.exp(-this.smokeAge[i] / 45);
      this.smoke.arr[k] += (wind.x * 1.2 + Math.sin(i + this.smokeAge[i] * 0.3) * 1.2) * dt;
      this.smoke.arr[k + 1] += rise * dt;
      this.smoke.arr[k + 2] += (wind.z * 1.2 + Math.cos(i * 1.3 + this.smokeAge[i] * 0.3) * 1.2) * dt;
      if (this.smokeAge[i] > 60) this.smoke.arr[k + 1] = -1e5;
    }
    this.smoke.attr.needsUpdate = true;
    for (let i = 0; i < this.steamAge.length; i++) {
      if (this.steamAge[i] > 6) continue;
      this.steamAge[i] += dt;
      this.steam.arr[i * 3 + 1] += 6 * dt;
      if (this.steamAge[i] > 6) this.steam.arr[i * 3 + 1] = -1e5;
    }
    this.steam.attr.needsUpdate = true;
  }

  /** Läuft weiter, wenn die Mission vorbei ist (Rauch verzieht sich) */
  idle(dt: number, wind: THREE.Vector3) {
    if (this.active) this.animate(dt, wind);
  }
}
