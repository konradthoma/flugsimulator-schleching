import * as THREE from 'three';
import { mat, VehicleBase, VehicleModel } from './vehicle';
import { animateGait, buildHumanoid, Gait, Humanoid, resetPose } from './humanoid';

/** Fallschirmspringer bzw. Soldat zu Fuß (nur in der Mission „Operation Nachtfalke“). */
export interface PersonStats extends VehicleBase {
  kind: 'person';
  build: () => VehicleModel;
}

export const PERSON: PersonStats = {
  id: 'springer',
  kind: 'person',
  name: 'Fallschirmspringer',
  description: 'Springt ab, gleitet am Schirm und schleicht zu Fuß.',
  price: 0,
  maxSpeed: 60,
  agility: 0.5,
  cameraDistance: 6,
  size: 1.6,
  build: buildPerson,
};

/** Höhe der Hüfte über den Füßen (Bezugspunkt der Figur) */
export const HIP = 1.0;

/**
 * Figur mit Helm, Rucksack und Fallschirm (Gleitschirm-Form).
 * Bezugspunkt ist die Hüfte, die Füße liegen 1 m tiefer.
 */
function buildPerson(): VehicleModel {
  const model = new THREE.Group();
  const rig = buildHumanoid({
    uniform: '#4f5b3a',
    gear: '#343d29',
    skin: '#d9a988',
    boots: '#1c1d1f',
    headwear: 'helmet',
    headwearColor: '#2c3324',
    pack: '#2c3324',
  });
  model.add(rig.root);
  const body = rig.root;

  // Gleitschirm: gewölbte Kappe aus Zellen, Leinen zu den Schultern
  const canopy = new THREE.Group();
  const cellA = mat('#3d4a30', 0.9);
  const cellB = mat('#2f3a26', 0.9);
  const cells = 9;
  const span = 8.6;
  for (let i = 0; i < cells; i++) {
    const t = (i + 0.5) / cells - 0.5; // -0.5 .. 0.5
    const a = t * 1.5; // Wölbung
    const cell = new THREE.Mesh(new THREE.BoxGeometry(span / cells + 0.02, 0.32, 3.0), i % 2 ? cellA : cellB);
    cell.position.set(Math.sin(a) * span * 0.62, Math.cos(a) * span * 0.62 - span * 0.62 + 6.4, 0);
    cell.rotation.z = -a;
    canopy.add(cell);
  }
  const lineGeo = new THREE.BufferGeometry();
  const pts: number[] = [];
  for (let i = 0; i <= cells; i += 2) {
    const t = i / cells - 0.5;
    const a = t * 1.5;
    const x = Math.sin(a) * span * 0.62;
    const y = Math.cos(a) * span * 0.62 - span * 0.62 + 6.25;
    for (const z of [-1.2, 1.2]) pts.push(Math.sign(x) * 0.25, 0.65, 0, x, y, z);
  }
  lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  canopy.add(new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: '#222', transparent: true, opacity: 0.6 })));
  canopy.visible = false;
  model.add(canopy);

  model.userData.rig = rig;
  return { model, parts: { body, canopy } };
}

/** Haltung je nach Bewegungsart: an Bord, freier Fall, am Schirm oder zu Fuß. */
export function animatePerson(
  m: VehicleModel,
  pose: { mode: string; step: number; speed: number; gait: Gait; crouch: boolean; canopyOpen: number; brake: number },
) {
  const rig = m.model.userData.rig as Humanoid;
  const canopy = m.parts!.canopy;
  canopy.visible = pose.canopyOpen > 0.01;
  if (canopy.visible) {
    const k = pose.canopyOpen;
    canopy.scale.set(0.25 + 0.75 * k, k, 0.6 + 0.4 * k);
  }
  if (pose.mode === 'freefall') {
    // Bauch nach unten, Hohlkreuz, Arme und Beine gespreizt und angewinkelt
    resetPose(rig);
    rig.root.rotation.x = -1.35;
    rig.chest.rotation.x = 0.15;
    rig.head.rotation.x = -0.5;
    rig.thighL.rotation.set(-0.15, 0, -0.35);
    rig.thighR.rotation.set(-0.15, 0, 0.35);
    rig.shinL.rotation.x = -0.9;
    rig.shinR.rotation.x = -0.9;
    rig.upperArmL.rotation.set(0, 0, -1.6);
    rig.upperArmR.rotation.set(0, 0, 1.6);
    rig.foreArmL.rotation.set(0, 0, -0.9);
    rig.foreArmR.rotation.set(0, 0, 0.9);
    return;
  }
  if (pose.mode === 'canopy') {
    // hängt im Gurtzeug, Hände an den Steuerleinen; Bremsen zieht sie herunter,
    // beim Abfangen gehen die Beine zur Landung nach vorne
    resetPose(rig);
    const b = pose.brake;
    rig.thighL.rotation.set(0.35 + b * 0.35, 0, -0.04);
    rig.thighR.rotation.set(0.35 + b * 0.35, 0, 0.04);
    rig.shinL.rotation.x = -0.35 - b * 0.2;
    rig.shinR.rotation.x = -0.35 - b * 0.2;
    const up = 2.75 - b * 1.6;
    rig.upperArmL.rotation.set(0, 0, -up);
    rig.upperArmR.rotation.set(0, 0, up);
    rig.foreArmL.rotation.set(0, 0, -0.3 - b * 0.6);
    rig.foreArmR.rotation.set(0, 0, 0.3 + b * 0.6);
    rig.head.rotation.x = 0.25;
    return;
  }
  animateGait(rig, { phase: pose.step, speed: pose.speed, gait: pose.gait, crouch: pose.crouch });
}
