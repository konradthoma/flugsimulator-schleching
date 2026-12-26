import * as THREE from 'three';
import type { Terrain } from '../world/terrain';
import type { Airfield } from '../world/airfield';
import { glowTexture } from '../util/textures';
import type { Mission } from './missions';
import type { LaserTarget } from './laser';

/** Kurz nach Sonnenuntergang: Laser und Ziele leuchten, die Landschaft ist noch zu sehen */
export const RANGE_HOUR = 21 + 20.5 / 60;

/** Übungsziele das Achental hinab bis über die Ebene am Chiemsee: x, Höhe über Grund, z, Kreisradius, Tempo (m/s) */
const COURSE: { x: number; agl: number; z: number; circle?: number; speed?: number; big?: boolean }[] = [
  { x: 4500, agl: 300, z: -2500 },
  { x: 4200, agl: 380, z: -4100 },
  { x: 4700, agl: 300, z: -5500 },
  { x: 3700, agl: 420, z: -7000 },
  { x: 2300, agl: 300, z: -8100, circle: 160, speed: 35 },
  { x: 4000, agl: 380, z: -8900, circle: 220, speed: 50 },
  { x: 1500, agl: 480, z: -9900, circle: 260, speed: 65 },
  { x: 2900, agl: 400, z: -11000, big: true },
];

/** Schwebende Übungsdrohne */
class Drone implements LaserTarget {
  readonly group = new THREE.Group();
  readonly position = new THREE.Vector3();
  readonly radius: number;
  readonly maxHp: number;
  hp: number;
  private ring: THREE.Mesh;
  private lamp: THREE.Sprite;
  private angle: number;
  private time: number;

  constructor(
    private center: THREE.Vector3,
    private circle: number,
    private speed: number,
    big: boolean,
    private phase: number,
  ) {
    this.radius = big ? 16 : 9;
    this.maxHp = this.hp = big ? 2 : 1.2;
    this.angle = this.time = phase;
    // selbst leuchtende Farben, damit man sie in der Dämmerung sieht
    const paint = (color: string, glow: number) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: glow, roughness: 0.5, flatShading: true });
    const k = this.radius;
    this.group.add(new THREE.Mesh(new THREE.OctahedronGeometry(k * 0.72, 1), paint('#ff7a1a', 0.45)));
    this.group.add(new THREE.Mesh(new THREE.CylinderGeometry(k * 0.75, k * 0.75, k * 0.2, 16), paint('#f4f4ee', 0.35)));
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(k, k * 0.09, 6, 24), paint('#ffd23a', 0.6));
    this.group.add(this.ring);
    this.lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#ff5a2a', blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    this.lamp.position.y = k * 0.95;
    this.group.add(this.lamp);
    this.reset();
  }

  reset() {
    this.hp = this.maxHp;
    this.angle = this.time = this.phase;
    this.group.visible = true;
    this.move(0);
  }

  move(dt: number) {
    this.time += dt;
    const c = this.center;
    if (this.circle > 0) this.angle += (this.speed / this.circle) * dt;
    this.position.set(c.x + Math.cos(this.angle) * this.circle, c.y + Math.sin(this.time * 0.8) * 4, c.z + Math.sin(this.angle) * this.circle);
    this.group.position.copy(this.position);
    this.ring.rotation.set(Math.PI / 2 + Math.sin(this.time * 0.9) * 0.5, 0, this.time);
    this.lamp.scale.setScalar(this.radius * (Math.sin(this.time * 6) > 0 ? 2.4 : 1));
  }
}

/**
 * Schießbahn für die Laserkanone: Übungsdrohnen im Achental, die man in beliebiger Reihenfolge abschießt.
 */
export class LaserRange {
  readonly group = new THREE.Group();
  readonly mission: Mission;
  elapsed = 0;
  private drones: Drone[];
  /** noch nicht getroffene Drohnen */
  private left: Drone[] = [];
  private closest = new THREE.Vector3();
  private path = new THREE.Line3();

  constructor(terrain: Terrain, airfield: Airfield) {
    this.drones = COURSE.map((c, i) => new Drone(new THREE.Vector3(c.x, terrain.surfaceAt(c.x, c.z) + c.agl, c.z), c.circle ?? 0, c.speed ?? 0, !!c.big, i * 1.7));
    this.group.add(...this.drones.map((d) => d.group));
    this.group.visible = false;
    this.mission = {
      id: 'erprobung',
      name: '⚡ Erprobungsflug Sturmfalke',
      description: `Teste den experimentellen Abfangjäger und seine Laserkanone: Starte in Unterwössen und schieß im Achental ${COURSE.length} Übungsdrohnen ab, so schnell du kannst.`,
      reward: 60,
      provided: {
        tag: '⚡ Sturmfalke mit Laser',
        start: `Los geht's – Alarmstart! ⚡`,
        hint: (touch) => `⚡ Der Sturmfalke wird gestellt, du brauchst kein eigenes Flugzeug. Der Flug findet immer in der Abenddämmerung bei klarem Wetter statt.<br />
          🎯 Der Laser rastet auf Ziele nahe dem Fadenkreuz ein und reicht 1,5 km weit. Nach 3 Sekunden Dauerfeuer überhitzt er – lieber kurz feuern.<br />
          ↩ Mit weniger Gas fliegst du engere Kurven.<br />
          ${touch ? 'Steuerung: Joystick und Gas wie immer, ⚡ halten = feuern.' : 'Steuerung wie immer, Leertaste oder F halten = feuern. Neustart mit der Leertaste geht erst nach dem Ende.'}`,
      },
      start: { position: airfield.threshold, heading: airfield.heading, onGround: true },
      steps: [],
    };
  }

  get total() {
    return this.drones.length;
  }

  get targets(): readonly LaserTarget[] {
    return this.left;
  }

  begin() {
    this.elapsed = 0;
    for (const d of this.drones) d.reset();
    this.left = [...this.drones];
    this.group.visible = true;
  }

  stop() {
    this.left = [];
    this.group.visible = false;
  }

  /** Drohnen bewegen; true = Zusammenstoß auf dem Weg from → to */
  update(dt: number, from: THREE.Vector3, to: THREE.Vector3): boolean {
    this.elapsed += dt;
    let hit = false;
    this.path.set(from, to);
    for (const d of this.left) {
      d.move(dt);
      this.path.closestPointToPoint(d.position, true, this.closest);
      if (this.closest.distanceTo(d.position) < d.radius + 5) hit = true;
    }
    return hit;
  }

  /** Abgeschossene Drohne entfernen; Rückgabe: wie viele noch da sind */
  destroy(t: LaserTarget): number {
    const i = this.left.findIndex((d) => d === t);
    if (i >= 0) this.left.splice(i, 1)[0].group.visible = false;
    return this.left.length;
  }

  nearest(p: THREE.Vector3): THREE.Vector3 | undefined {
    let best: Drone | undefined;
    for (const d of this.left) if (!best || d.position.distanceToSquared(p) < best.position.distanceToSquared(p)) best = d;
    return best?.position;
  }
}
