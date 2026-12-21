import * as THREE from 'three';
import { GroundFn, VehicleControls, VehiclePhysics } from '../vehicles/vehicle';
import { HIP } from '../vehicles/person';
import { headingOf, wrapAngle } from '../util/geo';
import { G, UP } from '../util/constants';

const NOSE = new THREE.Vector3(0, 0, -1);

export type PersonMode = 'aboard' | 'freefall' | 'canopy' | 'foot' | 'boarding';
export type Gait = 'still' | 'sneak' | 'walk' | 'run';

/** Fallgeschwindigkeit im freien Fall (m/s) */
const TERMINAL = 50;
/** Hier öffnet sich der Schirm von selbst (m über Grund) */
export const AUTO_OPEN = 220;
/** Unter dieser Höhe (m über Grund) wirkt das Abfangen */
export const FLARE_HEIGHT = 12;

/**
 * Gangarten zu Fuß an einem Ort: Reglerstellung, Tempo, Handy-Joystick und was die Wachen davon merken.
 * - Regler (W/S bzw. Handy): unter `sneakBelow` schleichen, über `runAbove` rennen, dazwischen gehen.
 * - `vis`: wie auffällig man ist (für Licht und Nähe), `noise`: so weit hört man einen (m).
 */
export const GAIT = {
  sneakBelow: 0.34,
  runAbove: 0.72,
  /** Höchsttempo (m/s) */
  speed: { sneak: 1.7, walk: 3.6, run: 7 },
  /** Reglerstellung, die der Handy-Joystick setzt; unter `touchSneakBelow` Ausschlag wird geschlichen */
  touch: { sneak: 0.2, walk: 0.5, run: 0.9 },
  touchSneakBelow: 0.6,
  vis: { crouchStill: 0.25, still: 0.5, sneak: 0.45, walk: 1, run: 1.4 },
  noise: { still: 0, sneak: 2.5, walk: 9, run: 28 },
} as const;

/**
 * Bewegung des Springers: freier Fall, Gleitschirm und zu Fuß.
 * - Freier Fall: ←/→ drehen, ↑ schneller vorwärts gleiten („tracken“), ↓ bremsen.
 * - Schirm: ←/→ Kurven, ↓ Steuerleinen ziehen (langsamer, kurz vor dem Boden abfangen), ↑ schneller.
 * - Zu Fuß: ↑/↓ vor und zurück, ←/→ drehen, A/D seitwärts; der Regler (W/S) wählt Schleichen, Gehen, Rennen.
 */
export class PersonPhysics implements VehiclePhysics {
  readonly kind = 'person';
  readonly position = new THREE.Vector3();
  readonly quaternion = new THREE.Quaternion();
  /** Bewegung (m/s) */
  readonly velocity = new THREE.Vector3();
  speed = 0;
  verticalSpeed = 0;
  /** Tempo zu Fuß: unten schleichen, Mitte gehen, oben rennen */
  throttle = 0.5;
  stalled = false;
  onGround = false;
  mode: PersonMode = 'foot';
  /** Blickrichtung (rad; 0 = Norden) */
  heading = 0;
  /** Schleichtaste gedrückt (Shift) */
  sneakKey = false;
  /** Schirm-Öffnung 0..1 */
  canopyOpen = 0;
  /** gezogene Steuerleinen 0..1 (für die Figur) */
  brake = 0;
  bank = 0;
  /** Schritt-Phase für die Beine */
  step = 0;
  /** Schirm hat sich von selbst geöffnet */
  autoOpened = false;
  /**
   * Handy: Laufrichtung (Welt, Länge 1) und Ausschlag 0..1 des Joysticks.
   * Die Figur dreht sich von selbst in diese Richtung. null = Tastatur-Steuerung.
   */
  steer: { x: number; z: number; amount: number } | null = null;
  /** Handy: Rennen-Knopf gehalten */
  runKey = false;
  /** Kollision mit Gebäuden und Zaun (schiebt die Position hinaus) */
  collide: ((p: THREE.Vector3, radius: number) => void) | null = null;
  /** Dort kann man nicht hinlaufen (Wasser) */
  blocked: ((x: number, z: number) => boolean) | null = null;
  private fwd = new THREE.Vector3();
  private tmpQ = new THREE.Quaternion();
  private want = new THREE.Vector3();
  private old = new THREE.Vector3();

  get cameraDistance() {
    return this.mode === 'aboard' ? 46 : this.mode === 'freefall' ? 9 : this.mode === 'canopy' ? 11 : 5.5;
  }

  get gait(): Gait {
    if (this.mode !== 'foot' || this.speed < 0.3) return 'still';
    if (this.crouched) return 'sneak';
    return this.throttle > GAIT.runAbove ? 'run' : 'walk';
  }

  get crouched() {
    return this.mode === 'foot' && (this.sneakKey || this.throttle < GAIT.sneakBelow);
  }

  /** Gewählte Gangart, auch im Stehen (für die Anzeige) */
  get chosenGait(): Exclude<Gait, 'still'> {
    return this.crouched ? 'sneak' : this.throttle > GAIT.runAbove ? 'run' : 'walk';
  }

  /** Höchsttempo der gewählten Gangart (m/s) */
  private get topSpeed() {
    return GAIT.speed[this.chosenGait];
  }

  get headingDeg() {
    return ((THREE.MathUtils.radToDeg(-this.heading) % 360) + 360) % 360;
  }

  getForward(target: THREE.Vector3) {
    return target.set(-Math.sin(this.heading), 0, -Math.cos(this.heading));
  }

  getCameraForward(target: THREE.Vector3) {
    this.getForward(target);
    // im Fallen schräg nach unten schauen, damit man das Ziel sieht
    const down = this.mode === 'freefall' ? 0.75 : this.mode === 'canopy' ? 0.4 : this.mode === 'aboard' ? 0.25 : 0.08;
    target.multiplyScalar(Math.cos(down));
    target.y = -Math.sin(down);
    return target;
  }

  reset(position: THREE.Vector3, headingRad: number, speed: number, onGround = true) {
    this.position.copy(position);
    if (onGround) this.position.y += HIP;
    this.heading = headingRad;
    this.getForward(this.fwd);
    this.velocity.copy(this.fwd).multiplyScalar(speed);
    this.speed = speed;
    this.verticalSpeed = 0;
    this.onGround = onGround;
    this.mode = onGround ? 'foot' : 'freefall';
    this.canopyOpen = 0;
    this.brake = 0;
    this.bank = 0;
    this.throttle = 0.5;
    this.autoOpened = false;
    this.syncQuaternion();
  }

  /** In der Hercules mitfliegen: Position und Richtung kommen vom Flugzeug */
  ride(position: THREE.Vector3, heading: number, velocity: THREE.Vector3) {
    this.mode = 'aboard';
    this.onGround = false;
    this.position.copy(position);
    this.heading = heading;
    this.velocity.copy(velocity);
    this.speed = velocity.length();
    this.verticalSpeed = velocity.y;
    this.canopyOpen = 0;
    this.syncQuaternion();
  }

  jump() {
    this.mode = 'freefall';
    this.autoOpened = false;
  }

  openCanopy(auto = false) {
    if (this.mode !== 'freefall') return;
    this.mode = 'canopy';
    this.autoOpened = auto;
  }

  update(dt: number, c: VehicleControls, ground: GroundFn, slope: GroundFn): string | null {
    if (this.mode === 'aboard') return null;
    if (this.mode === 'boarding') {
      this.velocity.set(0, 0, 0);
      this.speed = 0;
      return null;
    }
    const floor = ground(this.position.x, this.position.z) + HIP;
    if (this.mode === 'freefall') return this.updateFreefall(dt, c, floor);
    if (this.mode === 'canopy') return this.updateCanopy(dt, c, floor);
    this.updateFoot(dt, c, ground, slope);
    return null;
  }

  private updateFreefall(dt: number, c: VehicleControls, floor: number): string | null {
    this.heading -= c.roll * 1.5 * dt;
    this.getForward(this.fwd);
    // Vorwärtsgleiten im Fall: ↑ schneller, ↓ fast senkrecht
    const track = THREE.MathUtils.clamp(9 - c.pitch * 8, 2, 17);
    const k = Math.min(1, dt * 0.7);
    this.velocity.x += (this.fwd.x * track - this.velocity.x) * k;
    this.velocity.z += (this.fwd.z * track - this.velocity.z) * k;
    const vy = this.velocity.y;
    this.velocity.y = Math.max(-TERMINAL * 1.05, vy - G * (1 - Math.sign(-vy) * (vy / TERMINAL) ** 2) * dt);
    this.position.addScaledVector(this.velocity, dt);
    this.bank += (c.roll * 0.5 - this.bank) * Math.min(1, dt * 3);
    this.finishAir();
    if (this.position.y - floor < AUTO_OPEN) this.openCanopy(true);
    if (this.position.y <= floor) return 'Ohne Fallschirm aufgeschlagen!';
    return null;
  }

  private updateCanopy(dt: number, c: VehicleControls, floor: number): string | null {
    this.canopyOpen = Math.min(1, this.canopyOpen + dt / 2.2);
    const agl = this.position.y - floor;
    // ↓ = Steuerleinen ziehen; mit Flughilfe fängt der Springer kurz vor dem Boden von selbst ab
    let brake = Math.max(0, c.pitch);
    if (c.assist && agl < 4.5) brake = 1;
    const speedUp = Math.max(0, -c.pitch);
    this.brake += (brake - this.brake) * Math.min(1, dt * 5);
    let forward = 11 - 6 * this.brake + 4 * speedUp;
    let sink = 5.2 - 1.6 * this.brake + 3 * speedUp + Math.abs(c.roll) * 1.4;
    // Abfangen: unter 12 m bremst der Schirm umso stärker, je näher der Boden ist –
    // so landet man weich, auch wenn man etwas zu früh zieht
    if (this.brake > 0.5 && agl < FLARE_HEIGHT) {
      const k = (this.brake - 0.5) * 2;
      forward = THREE.MathUtils.lerp(forward, 3.5, k);
      sink = THREE.MathUtils.lerp(sink, THREE.MathUtils.clamp(0.5 + agl * 0.3, 1.1, 4), k);
    }
    this.heading -= c.roll * 0.6 * dt;
    this.getForward(this.fwd);
    const open = this.canopyOpen;
    const k = Math.min(1, dt * 1.4);
    this.velocity.x += (this.fwd.x * forward * open - this.velocity.x) * k;
    this.velocity.z += (this.fwd.z * forward * open - this.velocity.z) * k;
    // Öffnungsstoß: von der Fallgeschwindigkeit auf Sinken am Schirm
    this.velocity.y += (-sink - this.velocity.y) * Math.min(1, dt * (0.8 + open * 2.5));
    this.position.addScaledVector(this.velocity, dt);
    this.bank += (c.roll * 0.4 - this.bank) * Math.min(1, dt * 2);
    this.finishAir();
    if (this.position.y <= floor) {
      const hard = this.verticalSpeed < -4.6;
      this.position.y = floor;
      this.land();
      if (hard) return 'Zu hart gelandet – Bein verletzt! Kurz vor dem Boden abfangen (↓ bzw. Joystick nach unten).';
    }
    return null;
  }

  private land() {
    this.mode = 'foot';
    this.onGround = true;
    this.canopyOpen = 0;
    this.brake = 0;
    this.bank = 0;
    this.velocity.multiplyScalar(0.2);
    this.velocity.y = 0;
    this.verticalSpeed = 0;
    this.throttle = 0.25; // gleich leise weiter
    this.syncQuaternion();
  }

  private finishAir() {
    this.onGround = false;
    this.speed = this.velocity.length();
    this.verticalSpeed = this.velocity.y;
    this.syncQuaternion();
  }

  private updateFoot(dt: number, c: VehicleControls, ground: GroundFn, slope: GroundFn) {
    const want = this.want.set(0, 0, 0);
    const st = this.steer;
    if (st) {
      // Handy: wenig Ausschlag = schleichen, ganz = gehen, Renn-Knopf = rennen
      if (st.amount > 0.05) this.throttle = this.runKey ? GAIT.touch.run : st.amount < GAIT.touchSneakBelow ? GAIT.touch.sneak : GAIT.touch.walk;
      const top = this.topSpeed;
      if (st.amount > 0.05) {
        let diff = headingOf(st.x, st.z) - this.heading;
        diff = wrapAngle(diff);
        this.heading += THREE.MathUtils.clamp(diff, -8 * dt, 8 * dt);
        want.set(st.x, 0, st.z).multiplyScalar(top);
      }
    } else {
      this.throttle = THREE.MathUtils.clamp(this.throttle + c.throttle * 0.8 * dt, 0, 1);
      this.heading -= c.roll * 2.2 * dt;
      const top = this.topSpeed;
      const ahead = -c.pitch;
      this.getForward(this.fwd);
      const side = c.yaw;
      want.set(
        this.fwd.x * ahead * (ahead < 0 ? 0.5 : 1) - this.fwd.z * side * 0.7,
        0,
        this.fwd.z * ahead * (ahead < 0 ? 0.5 : 1) + this.fwd.x * side * 0.7,
      );
      if (want.lengthSq() > 1) want.normalize();
      want.multiplyScalar(top);
    }
    const k = Math.min(1, dt * 8);
    this.velocity.x += (want.x - this.velocity.x) * k;
    this.velocity.z += (want.z - this.velocity.z) * k;
    this.velocity.y = 0;
    const old = this.old.copy(this.position);
    // in kleinen Schritten bewegen und jedes Mal prüfen – sonst kann man bei wenigen Bildern
    // pro Sekunde durch den dünnen Zaun „durchtunneln“
    const dx = this.velocity.x * dt;
    const dz = this.velocity.z * dt;
    const parts = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.2));
    for (let i = 0; i < parts; i++) {
      this.position.x += dx / parts;
      this.position.z += dz / parts;
      this.collide?.(this.position, 0.45);
    }
    // nicht ins Wasser und keine Felswand hoch
    if (this.blocked?.(this.position.x, this.position.z) || slope(this.position.x, this.position.z) > 0.9) {
      this.position.x = old.x;
      this.position.z = old.z;
    }
    this.position.y = ground(this.position.x, this.position.z) + HIP;
    const moved = Math.hypot(this.position.x - old.x, this.position.z - old.z) / Math.max(dt, 1e-4);
    this.speed = moved;
    this.step += moved * dt * 2.1;
    this.onGround = true;
    this.verticalSpeed = 0;
    this.syncQuaternion();
  }

  private syncQuaternion() {
    this.quaternion.setFromAxisAngle(UP, this.heading);
    if (this.bank !== 0) {
      this.tmpQ.setFromAxisAngle(NOSE, -this.bank);
      this.quaternion.multiply(this.tmpQ);
    }
  }
}
