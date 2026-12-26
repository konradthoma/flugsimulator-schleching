import * as THREE from 'three';
import type { Terrain } from '../world/terrain';
import { glowTexture } from '../util/textures';
import type { LaserTarget } from './laser';

/** Farben und Formen einmal für alle UFOs */
let shared: ReturnType<typeof makeShared> | null = null;
function makeShared() {
  const metal = new THREE.MeshStandardMaterial({ color: '#8b98a8', emissive: '#26323c', roughness: 0.35, metalness: 0.5, flatShading: true });
  const dark = new THREE.MeshStandardMaterial({ color: '#39434f', emissive: '#10181c', roughness: 0.5, metalness: 0.4, flatShading: true });
  const dome = new THREE.MeshStandardMaterial({ color: '#7dffb0', emissive: '#35d873', emissiveIntensity: 0.9, roughness: 0.2, flatShading: true });
  const lights = new THREE.MeshBasicMaterial({ color: '#8effb4' });
  // Untertasse mit Radius 1, Rand in der Mitte
  const profile = [[0, -0.22], [0.45, -0.2], [0.95, -0.03], [1, 0.02], [0.9, 0.08], [0.45, 0.24], [0, 0.26]].map(([x, y]) => new THREE.Vector2(x, y));
  return {
    metal,
    dark,
    dome,
    lights,
    saucer: new THREE.LatheGeometry(profile, 20),
    cabin: new THREE.SphereGeometry(0.42, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
    ring: new THREE.TorusGeometry(0.93, 0.035, 5, 28).rotateX(Math.PI / 2),
    bulb: new THREE.SphereGeometry(0.06, 6, 4),
    leg: new THREE.CylinderGeometry(0.03, 0.05, 0.5, 5),
    belly: new THREE.CylinderGeometry(0.34, 0.5, 0.2, 12),
  };
}
const parts = () => (shared ??= makeShared());

function saucer(radius: number) {
  const s = parts();
  const body = new THREE.Group();
  body.scale.setScalar(radius);
  const cabin = new THREE.Mesh(s.cabin, s.dome);
  cabin.position.y = 0.16;
  body.add(new THREE.Mesh(s.saucer, s.metal), cabin, new THREE.Mesh(s.ring, s.lights));
  return body;
}

function glow(color: string) {
  return new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
}

/** Gemeinsames aller UFOs: Ziel für den Laser */
export abstract class Ufo implements LaserTarget {
  readonly group = new THREE.Group();
  readonly position = this.group.position;
  hp: number;
  /** Reihenfolge und Zeichen für die Pfeile am Bildrand */
  abstract readonly rank: number;
  abstract readonly mark: string;

  constructor(
    readonly radius: number,
    readonly maxHp: number,
  ) {
    this.hp = maxHp;
    this.group.visible = false;
  }

  get alive() {
    return this.hp > 0;
  }
}

/** Abstand, den Späher zum Jet halten (m) */
const KEEP_DISTANCE = 620;
const SCOUT_SPEED = 225;
const SCOUT_ACCEL = 130;
/** Haken: vorher blinkt der Späher, dann springt er zur Seite */
const BLINK_TIME = 0.55;
const DASH_TIME = 0.6;
const DASH_SPEED = 230;

/** Kleiner, schneller Späher: hält sich vor dem Jet, schlägt Haken und schießt */
export class Scout extends Ufo {
  readonly rank = 2;
  readonly mark = '◎';
  readonly velocity = new THREE.Vector3();
  private body = saucer(9);
  private lamp = glow('#6dffa0');
  private t = 0;
  /** Zeit bis zum nächsten Haken (läuft unter 0: Haken im Gang) */
  private jink = 0;
  private dash = new THREE.Vector3();
  private want = new THREE.Vector3();
  private side = new THREE.Vector3();

  constructor(
    private index: number,
    private random: () => number,
  ) {
    super(9, 0.9);
    this.group.add(this.body, this.lamp);
    this.lamp.position.y = -2.5;
  }

  spawn(at: THREE.Vector3) {
    this.hp = this.maxHp;
    this.group.visible = true;
    this.position.copy(at);
    this.velocity.set(0, 0, 60);
    this.t = this.index;
    this.jink = 3 + this.index * 0.9;
  }

  /** Blinkt gerade und schlägt gleich einen Haken? */
  get warning() {
    return this.jink > 0 && this.jink < BLINK_TIME;
  }

  update(dt: number, terrain: Terrain, player: THREE.Vector3, playerForward: THREE.Vector3) {
    this.t += dt;
    const before = this.jink;
    this.jink -= dt;
    const p = this.position;
    const d = Math.max(1, p.distanceTo(player));

    // Platz vor dem Jet: jeder Späher hat seine eigene Seite
    const yaw = Math.atan2(playerForward.x, -playerForward.z) + ((this.index % 2 ? 1 : -1) * (0.18 + 0.2 * (this.index >> 1)) + Math.sin(this.t * 0.35 + this.index) * 0.22);
    const w = this.want.set(player.x + Math.sin(yaw) * KEEP_DISTANCE, player.y + playerForward.y * 200 + Math.sin(this.t * 0.6 + this.index * 2) * 50, player.z - Math.cos(yaw) * KEEP_DISTANCE);
    w.sub(p);
    w.multiplyScalar(Math.min(SCOUT_SPEED, w.length() * 0.9) / Math.max(1, w.length()));
    // nie direkt in den Jet hinein
    if (d < 170) w.addScaledVector(this.side.subVectors(p, player), (SCOUT_SPEED * 1.4) / d);

    if (before > 0 && this.jink <= 0) {
      // Haken quer zur Blicklinie
      this.side.subVectors(p, player).setY(0).normalize();
      const s = this.random() < 0.5 ? -1 : 1;
      this.dash.set(-this.side.z * s, (this.random() - 0.4) * 0.9, this.side.x * s).normalize().multiplyScalar(DASH_SPEED);
    }
    if (this.jink < 0) {
      this.velocity.lerp(this.dash, 1 - Math.exp(-dt * 12));
      if (this.jink < -DASH_TIME) this.jink = 2.6 + this.random() * 2;
    } else {
      w.sub(this.velocity);
      const step = Math.min(w.length(), SCOUT_ACCEL * dt);
      if (step > 1e-4) this.velocity.addScaledVector(w.normalize(), step);
    }
    p.addScaledVector(this.velocity, dt);

    // über dem Gelände und auf der Karte bleiben (auch dort, wo er gleich ist)
    const ahead = Math.max(terrain.surfaceAt(p.x, p.z), terrain.surfaceAt(p.x + this.velocity.x, p.z + this.velocity.z));
    const low = ahead + 90 - p.y;
    if (low > 0) {
      p.y += Math.min(low, 160 * dt);
      p.y = Math.max(p.y, terrain.surfaceAt(p.x, p.z) + 25);
      this.velocity.y = Math.max(0, this.velocity.y);
    }
    p.x = THREE.MathUtils.clamp(p.x, terrain.minX + 200, terrain.maxX - 200);
    p.z = THREE.MathUtils.clamp(p.z, terrain.minZ + 200, terrain.maxZ - 200);

    // in die Bewegung neigen; vor dem Haken rot blinken
    this.body.rotation.set(THREE.MathUtils.clamp(this.velocity.z / 300, -0.6, 0.6), this.t * 1.5, THREE.MathUtils.clamp(-this.velocity.x / 300, -0.6, 0.6), 'ZXY');
    const blink = this.warning && Math.floor(this.t * 14) % 2 === 0;
    this.lamp.material.color.set(this.warning ? '#ff5038' : '#6dffa0');
    this.lamp.scale.setScalar(blink ? 60 : 26 + Math.sin(this.t * 8) * 3);
  }
}

/** Landeschiff: sinkt gerade zum Schloss, setzt auf und strahlt es an */
export class Lander extends Ufo {
  readonly velocity = new THREE.Vector3();
  landed = false;
  /** Strahl zum Schloss */
  readonly ray: THREE.Mesh;
  private body = saucer(20);
  private lamp = glow('#6dffa0');
  private from = new THREE.Vector3();
  private t = 0;
  private flight = 1;

  constructor(
    private spot: THREE.Vector3,
    private aim: THREE.Vector3,
  ) {
    super(20, 1.5);
    const s = parts();
    const belly = new THREE.Mesh(s.belly, s.dark);
    belly.position.y = -0.28;
    this.body.add(belly);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const leg = new THREE.Mesh(s.leg, s.dark);
      leg.position.set(Math.cos(a) * 0.55, -0.42, Math.sin(a) * 0.55);
      this.body.add(leg);
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const bulb = new THREE.Mesh(s.bulb, s.lights);
      bulb.position.set(Math.cos(a) * 0.72, 0.16, Math.sin(a) * 0.72);
      this.body.add(bulb);
    }
    this.lamp.position.y = -9;
    this.group.add(this.body, this.lamp);
    this.ray = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5),
      new THREE.MeshBasicMaterial({ color: '#4dff8a', transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }),
    );
    this.ray.visible = false;
  }

  get rank() {
    return this.landed ? 0 : 1;
  }

  get mark() {
    return this.landed ? '⚠' : '▼';
  }

  /** flight: Sekunden bis zur Landung */
  spawn(from: THREE.Vector3, flight: number) {
    this.hp = this.maxHp;
    this.landed = false;
    this.ray.visible = false;
    this.group.visible = true;
    this.from.copy(from);
    this.flight = flight;
    this.t = 0;
    this.move();
  }

  private move() {
    // gerade Linie, zum Schluss langsamer
    const rest = Math.max(0, 1 - this.t / this.flight) ** 1.5;
    this.position.lerpVectors(this.spot, this.from, rest);
  }

  /** true, wenn es in diesem Schritt aufgesetzt hat */
  update(dt: number): boolean {
    this.t += dt;
    let touched = false;
    if (!this.landed) {
      this.move();
      if (this.t >= this.flight) this.landed = touched = true;
    }
    this.body.rotation.y = this.landed ? this.body.rotation.y : this.t * 0.6;
    this.lamp.scale.setScalar((this.landed ? 40 : 58) + Math.sin(this.t * 5) * 8);
    if (this.landed) {
      this.ray.visible = true;
      this.ray.position.copy(this.position);
      this.ray.lookAt(this.aim);
      const w = 1.5 + Math.sin(this.t * 9) * 0.5;
      this.ray.scale.set(w, w, this.position.distanceTo(this.aim));
    }
    return touched;
  }
}
