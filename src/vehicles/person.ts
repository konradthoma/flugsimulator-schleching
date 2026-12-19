import * as THREE from 'three';
import { adder, mat, VehicleBase, VehicleModel } from './vehicle';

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
  const uniform = mat('#4f5b3a', 0.9);
  const dark = mat('#2c3324', 0.9);
  const skin = mat('#d9a988', 0.8);
  const black = mat('#1c1d1f', 0.7);
  const model = new THREE.Group();
  const body = new THREE.Group();
  model.add(body);
  const add = adder(body);

  add(new THREE.BoxGeometry(0.46, 0.62, 0.28), uniform, 0, 0.36, 0); // Oberkörper
  add(new THREE.BoxGeometry(0.4, 0.5, 0.2), dark, 0, 0.38, 0.22); // Fallschirm-Packsack
  add(new THREE.SphereGeometry(0.13, 8, 6), skin, 0, 0.8, 0); // Kopf
  add(new THREE.SphereGeometry(0.16, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), dark, 0, 0.83, 0); // Helm
  add(new THREE.BoxGeometry(0.2, 0.06, 0.05), black, 0, 0.82, -0.13); // Nachtsichtgerät

  const limb = (w: number, h: number, material: THREE.Material, x: number, y: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w).translate(0, -h / 2, 0), material);
    pivot.add(m);
    body.add(pivot);
    return pivot;
  };
  const legL = limb(0.17, 0.95, uniform, -0.12, 0.05);
  const legR = limb(0.17, 0.95, uniform, 0.12, 0.05);
  const armL = limb(0.12, 0.62, uniform, -0.3, 0.64);
  const armR = limb(0.12, 0.62, uniform, 0.3, 0.64);
  for (const leg of [legL, legR]) {
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.3), black);
    boot.position.set(0, -0.95, -0.05);
    leg.add(boot);
  }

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

  return { model, parts: { body, legL, legR, armL, armR, canopy } };
}

/** Haltung je nach Bewegungsart: an Bord, freier Fall, am Schirm oder zu Fuß. */
export function animatePerson(
  m: VehicleModel,
  pose: { mode: string; step: number; speed: number; crouch: boolean; canopyOpen: number; brake: number },
) {
  const p = m.parts!;
  const body = p.body;
  const legSwing = Math.sin(pose.step) * Math.min(0.7, pose.speed * 0.16);
  body.rotation.set(0, 0, 0);
  body.position.set(0, 0, 0);
  p.canopy.visible = pose.canopyOpen > 0.01;
  if (p.canopy.visible) {
    const k = pose.canopyOpen;
    p.canopy.scale.set(0.25 + 0.75 * k, k, 0.6 + 0.4 * k);
  }
  if (pose.mode === 'freefall') {
    // Bauch nach unten, Arme und Beine gespreizt
    body.rotation.x = -1.35;
    p.legL.rotation.set(0.35, 0, -0.25);
    p.legR.rotation.set(0.35, 0, 0.25);
    p.armL.rotation.set(0, 0, -1.9);
    p.armR.rotation.set(0, 0, 1.9);
    return;
  }
  if (pose.mode === 'canopy') {
    // hängt in den Gurten, Hände an den Steuerleinen
    p.legL.rotation.set(0.25, 0, -0.05);
    p.legR.rotation.set(0.25, 0, 0.05);
    const pull = 2.9 - pose.brake * 0.9;
    p.armL.rotation.set(0, 0, -pull);
    p.armR.rotation.set(0, 0, pull);
    return;
  }
  // zu Fuß (oder an Bord stehend)
  p.legL.rotation.set(legSwing, 0, 0);
  p.legR.rotation.set(-legSwing, 0, 0);
  p.armL.rotation.set(-legSwing * 0.8, 0, -0.08);
  p.armR.rotation.set(legSwing * 0.8, 0, 0.08);
  if (pose.crouch) {
    // geduckt schleichen
    body.rotation.x = -0.45;
    body.position.y = -0.28;
    p.legL.rotation.x += 0.6;
    p.legR.rotation.x += 0.6;
  }
}
