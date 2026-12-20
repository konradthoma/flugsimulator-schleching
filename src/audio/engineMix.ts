import * as THREE from 'three';
import type { Sound } from '../game/sound';
import type { Launch } from '../game/launch';
import type { VehicleStats } from '../vehicles';
import type { VehicleModel, VehiclePhysics } from '../vehicles/vehicle';
import { PersonPhysics } from '../physics/personPhysics';

/**
 * Motor- und Windgeräusch passend zum Fluggerät.
 * spool: Triebwerk läuft gerade erst an (0…1), sonst null.
 */
export function mixEngine(sound: Sound, vehicle: VehiclePhysics, stats: VehicleStats, model: VehicleModel, launch: Launch, flying: boolean, spool: number | null) {
  if (vehicle instanceof PersonPhysics) {
    // in der Hercules brummen die Propeller, im Fall rauscht der Wind
    const m = vehicle.mode;
    sound.engine('prop', 0.9, 70, flying && m === 'aboard');
    sound.airflow(m === 'freefall' ? vehicle.speed * 1.3 : vehicle.speed * 2, flying && (m === 'freefall' || m === 'canopy'));
    sound.vario(null);
  } else if (stats.kind === 'glider') {
    // kein Motor: Fahrtwind, Vario und im Schlepp das Schleppflugzeug vor einem
    const tug = launch.tugThrottle > 0 && launch.phase !== 'idle' ? THREE.MathUtils.clamp(1 - launch.tugDistance / 900, 0, 1) : 0;
    sound.engine('prop', tug, 30, flying && tug > 0.05);
    sound.airflow(vehicle.speed, flying);
    sound.vario(flying && !vehicle.onGround ? vehicle.verticalSpeed : null);
  } else {
    const engineKind = stats.kind === 'heli' ? 'heli' : model.flame || model.flames ? 'jet' : 'prop';
    const starting = spool !== null;
    sound.engine(engineKind, starting ? spool * 0.3 : vehicle.throttle, vehicle.speed, flying && (!starting || spool > 0.05));
    sound.airflow(0, false);
    sound.vario(null);
  }
}
