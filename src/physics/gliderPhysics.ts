import * as THREE from 'three';
import { GliderStats, polarSink } from '../vehicles/glider';
import { GroundFn, VehicleControls, VehiclePhysics } from '../vehicles/vehicle';
import { headingOf } from '../util/geo';
import { G } from '../util/constants';

const WORLD_UP = new THREE.Vector3(0, 1, 0);
/** Höhe des Rads unter dem Rumpf */
const GEAR = 0.65;

/**
 * Segelflug-Physik. Genauer als beim Motorflugzeug:
 * - Ohne Motor kommt die Energie nur aus der Höhe: Nase runter = schneller, Nase hoch = langsamer.
 * - Der Luftwiderstand folgt der Polare des Flugzeugs (bestes Gleiten ca. 1:34).
 * - In der Kurve steigt die Last: man sinkt schneller und reißt früher ab.
 * - Schieben (Querruder ohne Seitenruder) kostet Leistung; der Wollfaden zeigt es an.
 * - Bremsklappen erhöhen das Sinken; ganz gezogen bremsen sie am Boden auch das Rad.
 * - Aufwind (Thermik, Hang) hebt das ganze Flugzeug mit der Luft an.
 * - Ein Schleppseil (Winde oder Flugzeug) zieht über towAccel.
 */
export class GliderPhysics implements VehiclePhysics {
  readonly kind = 'glider';
  position = new THREE.Vector3();
  quaternion = new THREE.Quaternion();
  speed = 0;
  sinkSpeed = 0;
  verticalSpeed = 0;
  /** Bremsklappen 0..1 (wird im HUD wie "Gas" angezeigt) */
  throttle = 0;
  stalled = false;
  onGround = false;
  /** Schiebewinkel (-1..1) */
  slip = 0;
  /** Senkrechte Luftbewegung an der Stelle (m/s), von außen gesetzt */
  airVertical = 0;
  /** Zug des Schleppseils (m/s², Weltkoordinaten), von außen gesetzt */
  readonly towAccel = new THREE.Vector3();
  /** Lastvielfaches (1 = Geradeausflug) */
  load = 1;
  /** Beschleunigung entlang der Flugbahn im letzten Schritt (m/s²) */
  accel = 0;

  private forward = new THREE.Vector3();
  private right = new THREE.Vector3();
  private tmpQ = new THREE.Quaternion();
  private tmpV = new THREE.Vector3();

  constructor(public stats: GliderStats) {}

  reset(position: THREE.Vector3, headingRad: number, speed: number, onGround = false) {
    this.position.copy(position);
    this.quaternion.setFromAxisAngle(WORLD_UP, headingRad);
    this.speed = speed;
    this.sinkSpeed = 0;
    this.verticalSpeed = 0;
    this.throttle = 0;
    this.onGround = onGround;
    this.stalled = false;
    this.slip = 0;
    this.load = 1;
    this.towAccel.set(0, 0, 0);
    this.airVertical = 0;
  }

  getForward(target: THREE.Vector3) {
    return target.set(0, 0, -1).applyQuaternion(this.quaternion);
  }

  getCameraForward(target: THREE.Vector3) {
    return this.getForward(target);
  }

  /** Schräglage in rad: positiv = rechte Tragfläche unten. */
  get bank(): number {
    this.right.set(1, 0, 0).applyQuaternion(this.quaternion);
    return -Math.asin(THREE.MathUtils.clamp(this.right.y, -1, 1));
  }

  get pitchAngle(): number {
    this.getForward(this.forward);
    return Math.asin(THREE.MathUtils.clamp(this.forward.y, -1, 1));
  }

  get headingDeg(): number {
    this.getForward(this.forward);
    const deg = THREE.MathUtils.radToDeg(Math.atan2(this.forward.x, -this.forward.z));
    return (deg + 360) % 360;
  }

  private get headingRad(): number {
    this.getForward(this.forward);
    return headingOf(this.forward.x, this.forward.z);
  }

  private level(pitch: number) {
    this.quaternion.setFromAxisAngle(WORLD_UP, this.headingRad);
    this.rotateLocal(1, 0, 0, pitch);
  }

  /** Bremsung durch Luftwiderstand (m/s²) bei Geschwindigkeit v, ohne Kurve */
  private dragAccel(v: number): number {
    const s = this.stats;
    const vv = Math.max(v, 14);
    let d = (G * polarSink(s, vv)) / vv;
    if (v < 14) d *= (v / 14) ** 2;
    // Bremsklappen: Widerstand wächst mit v²
    d += ((this.throttle * s.brakeSink * G) / s.minSinkSpeed ** 3) * v * v;
    return d;
  }

  update(dt: number, c: VehicleControls, ground: GroundFn, slope: GroundFn): string | null {
    const s = this.stats;

    // --- Bremsklappen (W = einfahren, S = ausfahren) ---
    this.throttle = THREE.MathUtils.clamp(this.throttle - c.throttle * 0.9 * dt, 0, 1);

    // --- Last in der Kurve ---
    const bank = this.bank;
    this.load = this.onGround ? 1 : 1 / Math.max(0.35, Math.cos(THREE.MathUtils.clamp(bank, -1.3, 1.3)));
    const stallSpeed = s.stallSpeed * Math.sqrt(this.load);

    // --- Schieben: Querruder ohne Seitenruder dreht die Nase falsch herum ---
    const slipTarget = this.onGround ? 0 : THREE.MathUtils.clamp(c.roll * 0.55 - c.yaw * 0.75, -1, 1) * (c.assist ? 0.35 : 1);
    this.slip += (slipTarget - this.slip) * Math.min(1, dt * 3);

    // --- Geschwindigkeit ---
    this.getForward(this.forward);
    let accel = -G * this.forward.y - this.dragAccel(this.speed) * Math.pow(this.load, 1.5);
    accel -= (G * 1.2 * Math.abs(this.slip)) / Math.max(this.speed, 14);
    accel += this.towAccel.dot(this.forward);
    if (this.onGround) {
      accel -= 0.45 + (this.throttle > 0.85 ? 3.5 : 0); // Rollwiderstand, Radbremse am Ende des Klappenhebels
      if (this.speed < 0.3 && accel < 0) accel = 0;
    }
    this.accel = accel;
    this.speed = Math.max(0, this.speed + accel * dt);

    // --- Auftrieb / Strömungsabriss ---
    const lift = THREE.MathUtils.clamp((this.speed - stallSpeed * 0.7) / (stallSpeed * 0.3), 0, 1);
    this.stalled = !this.onGround && lift < 1;
    if (this.onGround) this.sinkSpeed = 0;
    else if (this.stalled) this.sinkSpeed = Math.min(12, this.sinkSpeed + G * (1 - lift) * dt);
    else this.sinkSpeed = Math.max(0, this.sinkSpeed - 12 * dt);

    const effect = THREE.MathUtils.clamp(this.speed / s.stallSpeed, 0.2, 1.3);

    if (this.onGround) {
      // Rollen: lenken mit Seitenruder (am Schlepp zieht das Seil in die Spur)
      const steer = THREE.MathUtils.clamp(c.yaw + c.roll, -1, 1) * 0.5 * THREE.MathUtils.clamp(this.speed / 10, 0, 1);
      this.tmpQ.setFromAxisAngle(WORLD_UP, -steer * dt);
      this.quaternion.premultiply(this.tmpQ);
      let pitch = this.pitchAngle;
      if (this.speed > s.stallSpeed * 0.8) pitch += Math.max(0, c.pitch) * s.pitchRate * 0.7 * dt;
      pitch -= 0.25 * dt;
      this.level(THREE.MathUtils.clamp(pitch, 0, 0.35));
    } else {
      let rollInput = c.roll * s.rollRate * effect;
      let pitchInput = c.pitch * s.pitchRate * effect;
      // Ein Segelflugzeug ist eigenstabil: es sucht sich seine Trimmgeschwindigkeit von selbst
      if (c.pitch === 0 && !this.stalled) pitchInput += (this.speed - s.trimSpeed) * 0.006 + this.accel * 0.01;
      if (c.assist) {
        if (c.roll === 0) rollInput += -bank * 1.0;
        // Thermikkreis: bei gehaltener Taste nicht steiler als ca. 40°
        if (Math.abs(bank) > 0.7 && Math.sign(c.roll) === Math.sign(bank)) rollInput = -Math.sign(bank) * (Math.abs(bank) - 0.7) * 3;
        if (c.pitch === 0) {
          // Nase sanft in die normale Gleitlage (ca. -2°) bringen, dazu Fahrt halten
          pitchInput += -(this.pitchAngle + 0.035) * 0.9;
          if (!this.stalled) pitchInput += (this.speed - s.trimSpeed) * 0.02 + this.accel * 0.05;
        }
      }
      this.rotateLocal(1, 0, 0, pitchInput * dt);
      this.rotateLocal(0, 0, -1, rollInput * dt);
      // Seitenruder dreht die Nase, Schieben dreht sie gegen die Kurve
      this.rotateLocal(0, -1, 0, (c.yaw * s.yawRate * effect - this.slip * 0.12) * dt);

      const b = THREE.MathUtils.clamp(bank, -1.3, 1.3);
      const turnRate = (G * Math.tan(b)) / THREE.MathUtils.clamp(this.speed, 15, 60);
      this.tmpQ.setFromAxisAngle(WORLD_UP, -turnRate * dt);
      this.quaternion.premultiply(this.tmpQ);

      // Seilzug dreht die Nase zur Zugrichtung (Schlepphaken vorne)
      const pull = this.tmpV.set(this.towAccel.x, 0, this.towAccel.z);
      if (pull.lengthSq() > 0.01) {
        const side = this.tmpV.dot(this.right.set(1, 0, 0).applyQuaternion(this.quaternion));
        this.tmpQ.setFromAxisAngle(WORLD_UP, -THREE.MathUtils.clamp(side * 0.04, -0.4, 0.4) * dt);
        this.quaternion.premultiply(this.tmpQ);
      }

      if (this.stalled && this.pitchAngle > -1.2) this.rotateLocal(1, 0, 0, -(1 - lift) * 1.1 * dt);
      // abgerissen in der Kurve: kippt über den Flügel ab
      if (this.stalled && Math.abs(bank) > 0.3) this.rotateLocal(0, 0, -1, Math.sign(bank) * (1 - lift) * 0.8 * dt);
    }
    this.quaternion.normalize();

    // --- Bewegen (mit der Luft: Thermik hebt alles mit) ---
    this.getForward(this.forward);
    const air = this.onGround ? 0 : this.airVertical;
    this.verticalSpeed = this.forward.y * this.speed - this.sinkSpeed + air;
    this.position.addScaledVector(this.forward, this.speed * dt);
    this.position.y += (air - this.sinkSpeed) * dt;

    // --- Boden ---
    const floor = ground(this.position.x, this.position.z) + GEAR;
    if (this.onGround) {
      if (lift >= 1 && this.pitchAngle > 0.04 && this.position.y >= floor) {
        this.onGround = false;
      } else {
        this.position.y = floor;
        if (this.speed > 10 && slope(this.position.x, this.position.z) > 0.35) return 'In den Hang gerollt!';
      }
    } else if (this.position.y <= floor) {
      if (slope(this.position.x, this.position.z) > 0.22) return 'Abgestürzt!';
      if (Math.abs(this.bank) > 0.25) return 'Mit der langen Tragfläche den Boden gestreift!';
      if (this.pitchAngle < -0.2) return 'Mit der Nase voraus aufgeschlagen!';
      if (this.verticalSpeed < -4) return 'Zu hart aufgesetzt!';
      this.onGround = true;
      this.position.y = floor;
      this.sinkSpeed = 0;
      this.level(THREE.MathUtils.clamp(this.pitchAngle, 0, 0.3));
    }
    return null;
  }

  private rotateLocal(x: number, y: number, z: number, angle: number) {
    if (angle === 0) return;
    this.tmpQ.setFromAxisAngle(this.tmpV.set(x, y, z), angle);
    this.quaternion.multiply(this.tmpQ);
  }
}
