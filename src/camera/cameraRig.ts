import * as THREE from 'three';
import type { Terrain } from '../world/terrain';
import type { VehicleStats } from '../vehicles';
import type { VehiclePhysics } from '../vehicles/vehicle';

/** Augpunkt im Cockpit (relativ zum Fluggerät) */
export function cockpitEye(stats: VehicleStats, out: THREE.Vector3): THREE.Vector3 {
  if (stats.kind === 'plane' && stats.cockpit) return out.set(...stats.cockpit);
  if (stats.kind === 'heli') return out.set(0, 0.5, -1.4);
  if (stats.kind === 'glider') return out.set(0, 0.55, -1.5);
  return out.set(0, 1.0, -0.6);
}

/** Verfolger- und Cockpitkamera */
export class CameraRig {
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private tmp = new THREE.Vector3();

  constructor(private camera: THREE.PerspectiveCamera, private terrain: Terrain) {}

  private chaseTarget(v: VehiclePhysics, stats: VehicleStats, out: THREE.Vector3) {
    v.getCameraForward(this.fwd);
    const dist = v.cameraDistance ?? stats.cameraDistance;
    out.copy(v.position).addScaledVector(this.fwd, -dist);
    out.y += dist * 0.3;
    return out;
  }

  /** Kamera ohne Nachziehen hinter das Fluggerät setzen */
  snap(v: VehiclePhysics, stats: VehicleStats) {
    const camPos = this.chaseTarget(v, stats, this.pos);
    camPos.y = Math.max(camPos.y, this.terrain.surfaceAt(camPos.x, camPos.z) + 3);
    this.camera.position.copy(camPos);
    this.look.copy(v.position);
    this.camera.lookAt(this.look);
  }

  cockpit(v: VehiclePhysics, stats: VehicleStats) {
    const offset = cockpitEye(stats, this.tmp);
    this.camera.position.copy(v.position).add(offset.applyQuaternion(v.quaternion));
    this.camera.quaternion.copy(v.quaternion);
  }

  chase(v: VehiclePhysics, stats: VehicleStats, dt: number) {
    const k = 1 - Math.exp(-dt * (stats.cameraFollow ?? 4));
    const tmp = this.chaseTarget(v, stats, this.tmp);
    const camPos = this.pos;
    camPos.lerp(tmp, k);
    const minY = this.terrain.surfaceAt(camPos.x, camPos.z) + 3;
    if (camPos.y < minY) camPos.y = minY;
    this.camera.position.copy(camPos);
    v.getCameraForward(this.fwd);
    this.look.lerp(tmp.copy(v.position).addScaledVector(this.fwd, 15), 1 - Math.exp(-dt * Math.max(8, stats.cameraFollow ?? 0)));
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.look);
  }

  /** Erdbeben am Vulkan */
  shake(s: number) {
    this.camera.position.x += (Math.random() - 0.5) * s;
    this.camera.position.y += (Math.random() - 0.5) * s;
    this.camera.position.z += (Math.random() - 0.5) * s;
  }
}
