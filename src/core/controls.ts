import type { Input } from '../input';
import type { TouchControls } from '../ui/touch';
import type { VehicleStats } from '../vehicles';
import type { VehicleControls, VehiclePhysics } from '../vehicles/vehicle';
import { PersonPhysics } from '../physics/personPhysics';

const clampAxis = (v: number) => Math.max(-1, Math.min(1, v));

/** Tastatur und Touch → Steuerbefehle (zu Fuß auch Laufrichtung, Ducken, Rennen) */
export class ControlReader {
  invertPitch = false;
  assist = true;
  /** Handy zu Fuß: Blickrichtung beim Antippen des Joysticks */
  private stickRef = 0;
  private stickTouchSeen = -1;

  constructor(private input: Input, private touch: TouchControls) {}

  read(vehicle: VehiclePhysics, stats: VehicleStats): VehicleControls {
    const { input, touch } = this;
    const controls = {
      throttle: input.axis('KeyS', 'KeyW'),
      pitch: clampAxis(input.axis('ArrowUp', 'ArrowDown') + touch.pitch) * (this.invertPitch && stats.kind !== 'heli' && stats.kind !== 'person' ? -1 : 1),
      roll: clampAxis(input.axis('ArrowLeft', 'ArrowRight') + touch.roll),
      yaw: input.axis('KeyA', 'KeyD'),
      assist: this.assist,
      stick: touch.stickActive,
    };
    if (vehicle instanceof PersonPhysics) {
      vehicle.sneakKey = input.isDown('ShiftLeft') || input.isDown('ShiftRight') || touch.duck;
      vehicle.runKey = touch.runHeld;
      // Handy zu Fuß: Joystick zeigt die Laufrichtung (bezogen auf die Blickrichtung beim Antippen)
      if (touch.enabled && vehicle.mode === 'foot') {
        if (touch.stickTouch !== this.stickTouchSeen) {
          this.stickTouchSeen = touch.stickTouch;
          this.stickRef = vehicle.heading;
        }
        if (touch.stickActive) {
          const sx = touch.roll;
          const sy = touch.pitch;
          const amount = Math.min(1, Math.hypot(sx, sy));
          // vorne = (-sin, -cos), rechts = (cos, -sin)
          const ref = this.stickRef;
          const dx = -Math.sin(ref) * -sy + Math.cos(ref) * sx;
          const dz = -Math.cos(ref) * -sy - Math.sin(ref) * sx;
          const len = Math.hypot(dx, dz) || 1;
          vehicle.steer = { x: dx / len, z: dz / len, amount };
        } else vehicle.steer = null; // Joystick losgelassen: Tastatur (z. B. am iPad) geht weiter
      } else vehicle.steer = null;
      // am Schirm: Aktionsknopf bzw. E halten = abfangen
      if (vehicle.mode === 'canopy' && (touch.actionHeld || input.isDown('KeyE'))) controls.pitch = Math.max(controls.pitch, 1);
    }
    return controls;
  }
}
