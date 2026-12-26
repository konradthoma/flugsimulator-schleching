import * as THREE from 'three';
import type { Terrain } from '../world/terrain';
import { radialTexture } from '../util/textures';

/** Etwas, das der Laser treffen kann */
export interface LaserTarget {
  readonly position: THREE.Vector3;
  /** Größe (m) */
  readonly radius: number;
  /** So viele Sekunden Strahl hält es insgesamt aus */
  readonly maxHp: number;
  /** Rest davon; 0 = zerstört */
  hp: number;
  /** Für die Pfeile am Bildrand: Rang (kleiner = wichtiger) und Zeichen */
  readonly rank?: number;
  readonly mark?: string;
}

/** Reichweite (m) */
export const LASER_RANGE = 1500;
/** Dauerfeuer bis zur Überhitzung und Abkühlen von ganz heiß bis kalt (s) */
const HEAT_TIME = 3;
const COOL_TIME = 2.5;
/** Zielhilfe: so weit darf ein Ziel neben der Nase liegen (Grad) */
const CONE_MOUSE = 5;
const CONE_TOUCH = 7;
/** Ein erfasstes Ziel geht erst etwas später wieder verloren (sonst flackert es am Rand) */
const KEEP = 1.35;

/**
 * Laserkanone: durchgehender Strahl ohne Flugzeit. Rastet auf Ziele nahe der Flugrichtung ein,
 * wird bei Dauerfeuer heiß und muss dann ganz abkühlen.
 */
export class Laser {
  readonly group = new THREE.Group();
  /** 0 = kalt, 1 = überhitzt */
  heat = 0;
  overheated = false;
  /** Strahl ist gerade an */
  firing = false;
  /** Von der Zielhilfe erfasst (auch ohne zu feuern) */
  locked: LaserTarget | null = null;

  private readonly cone: number;
  private beam: THREE.Group;
  private spark: THREE.Sprite;
  private muzzle = new THREE.Vector3();
  private forward = new THREE.Vector3();
  private end = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private p = new THREE.Vector3();

  constructor(private terrain: Terrain, touch: boolean) {
    this.cone = THREE.MathUtils.degToRad(touch ? CONE_TOUCH : CONE_MOUSE);
    // Strahl entlang -z mit Länge 1: heller Kern und weicher Schein
    this.beam = new THREE.Group();
    for (const [r, color, opacity] of [
      [0.22, '#f2ffff', 1],
      [0.6, '#58dcff', 0.5],
      [1.5, '#2a8cff', 0.18],
    ] as const) {
      const geo = new THREE.CylinderGeometry(r, r, 1, 8, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.5);
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
      const mesh = new THREE.Mesh(geo, mat);
      // der Strahl ist sehr lang und dünn: nie wegen der Hüllkugel weglassen
      mesh.frustumCulled = false;
      this.beam.add(mesh);
    }
    this.spark = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: radialTexture([
          [0, 'rgba(255,255,255,1)'],
          [0.25, 'rgba(150,235,255,0.9)'],
          [1, 'rgba(40,140,255,0)'],
        ]),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    this.group.add(this.beam, this.spark);
    this.stop();
  }

  /** Aus und kalt (Start, Ende, Menü) */
  stop() {
    this.heat = 0;
    this.overheated = false;
    this.off();
  }

  /** Strahl und Zielerfassung aus (Hitze bleibt) */
  off() {
    this.firing = false;
    this.locked = null;
    this.beam.visible = false;
    this.spark.visible = false;
  }

  /** Nach dem Setzen der Kamera: aus dem Cockpit sitzt man fast auf dem Strahl, dort ist er dünner */
  view(camera: THREE.Camera) {
    if (!this.beam.visible) return;
    const w = (camera.position.distanceTo(this.muzzle) < 12 ? 0.22 : 1) * (0.85 + Math.random() * 0.3);
    this.beam.scale.set(w, w, this.beam.scale.z);
  }

  /** Winkel zwischen Flugrichtung und Ziel, abzüglich seiner Größe; Infinity = außer Reichweite */
  private angleTo(t: LaserTarget): number {
    const d = this.p.subVectors(t.position, this.muzzle).length();
    if (t.hp <= 0 || d > LASER_RANGE + t.radius) return Infinity;
    const cos = this.p.dot(this.forward) / Math.max(d, 1e-3);
    return Math.max(0, Math.acos(THREE.MathUtils.clamp(cos, -1, 1)) - Math.atan(t.radius / Math.max(d, 1)));
  }

  /** Weg entlang des Strahls bis zum Boden (m), höchstens max */
  private groundDistance(dir: THREE.Vector3, max: number): number {
    const STEP = 25;
    for (let s = STEP; s < max; s += STEP) {
      const q = this.p.copy(this.muzzle).addScaledVector(dir, s);
      if (q.y < this.terrain.surfaceAt(q.x, q.z)) return s;
    }
    return max;
  }

  private visible(t: LaserTarget): boolean {
    const d = this.dir.subVectors(t.position, this.muzzle).length();
    this.dir.divideScalar(Math.max(d, 1e-3));
    const reach = Math.max(0, d - t.radius);
    return this.groundDistance(this.dir, reach) >= reach;
  }

  private acquire(targets: readonly LaserTarget[]) {
    const old = this.locked;
    if (old && targets.includes(old) && this.angleTo(old) < this.cone * KEEP && this.visible(old)) return;
    this.locked = null;
    let best = this.cone;
    for (const t of targets) {
      const a = this.angleTo(t);
      if (a < best && this.visible(t)) {
        best = a;
        this.locked = t;
      }
    }
  }

  /**
   * Ein Simulationsschritt. fire = Feuertaste gehalten.
   * Liefert das Ziel, das in diesem Schritt zerstört wurde, sonst null.
   */
  update(dt: number, position: THREE.Vector3, quaternion: THREE.Quaternion, muzzle: readonly [number, number, number], fire: boolean, targets: readonly LaserTarget[]): LaserTarget | null {
    this.muzzle.set(...muzzle).applyQuaternion(quaternion).add(position);
    this.forward.set(0, 0, -1).applyQuaternion(quaternion);
    this.acquire(targets);

    this.firing = fire && !this.overheated;
    if (this.firing) {
      this.heat = Math.min(1, this.heat + dt / HEAT_TIME);
      if (this.heat >= 1) this.overheated = true;
    } else {
      this.heat = Math.max(0, this.heat - dt / COOL_TIME);
      if (this.heat === 0) this.overheated = false;
    }

    this.beam.visible = this.firing;
    this.spark.visible = false;
    if (!this.firing) return null;

    const t = this.locked;
    let length: number;
    if (t) {
      length = Math.max(1, this.dir.subVectors(t.position, this.muzzle).length());
      this.dir.divideScalar(length);
      // am Rand des Ziels enden, nicht in seiner Mitte
      length = Math.max(1, length - t.radius * 0.7);
    } else {
      this.dir.copy(this.forward);
      length = this.groundDistance(this.dir, LASER_RANGE);
    }
    this.end.copy(this.muzzle).addScaledVector(this.dir, length);
    this.beam.position.copy(this.muzzle);
    this.beam.lookAt(this.p.copy(this.muzzle).sub(this.dir)); // +z zeigt nach hinten, der Strahl nach vorn
    this.beam.scale.set(1, 1, length);
    if (t || length < LASER_RANGE) {
      this.spark.visible = true;
      this.spark.position.copy(this.end);
      this.spark.scale.setScalar((t ? t.radius * 2.2 : 14) * (0.8 + Math.random() * 0.5));
    }
    if (!t) return null;
    t.hp = Math.max(0, t.hp - dt);
    if (t.hp > 0) return null;
    this.locked = null;
    return t;
  }
}
