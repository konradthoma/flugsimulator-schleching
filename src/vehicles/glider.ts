import * as THREE from 'three';
import { adder, mat, VehicleBase, VehicleModel } from './vehicle';

/**
 * Werte eines Segelflugzeugs.
 * Die Flugleistung steckt in der "Polare": wie schnell es bei welcher Geschwindigkeit sinkt.
 */
export interface GliderStats extends VehicleBase {
  kind: 'glider';
  /** Mindestgeschwindigkeit im Geradeausflug (m/s) */
  stallSpeed: number;
  /** Geschwindigkeit des geringsten Sinkens (m/s) */
  minSinkSpeed: number;
  /** Geringstes Sinken (m/s) */
  minSink: number;
  /** Wie stark das Sinken schneller und langsamer zunimmt */
  polarK: number;
  /** Zusätzliches Sinken mit voll ausgefahrenen Bremsklappen bei minSinkSpeed (m/s) */
  brakeSink: number;
  /** Geschwindigkeit, auf die die Flughilfe trimmt (m/s) */
  trimSpeed: number;
  pitchRate: number;
  rollRate: number;
  yawRate: number;
  build: () => VehicleModel;
}

/** Sinken im ruhigen Geradeausflug (m/s, positiv = nach unten) */
export function polarSink(s: GliderStats, v: number): number {
  return s.minSink + s.polarK * (v - s.minSinkSpeed) ** 2;
}

export const GLIDERS: GliderStats[] = [
  {
    id: 'milan',
    kind: 'glider',
    name: 'Milan',
    description: 'Segelflugzeug ohne Motor. Start an der Winde oder im Schlepp, oben hält dich nur die Thermik.',
    price: 200,
    maxSpeed: 70, // ca. 250 km/h (höchste erlaubte Geschwindigkeit)
    agility: 0.6,
    cameraDistance: 22,
    size: 15,
    stallSpeed: 18, // ca. 65 km/h
    minSinkSpeed: 21, // ca. 75 km/h
    minSink: 0.65,
    polarK: 0.0048, // bestes Gleiten ca. 1:34 bei 90 km/h
    brakeSink: 4,
    trimSpeed: 25,
    pitchRate: 0.9,
    rollRate: 0.75,
    yawRate: 0.45,
    build: buildMilan,
  },
];

// ---------- Modell (Nase zeigt in Richtung -z) ----------

function buildMilan(): VehicleModel {
  const white = mat('#f7f7f4', 0.35);
  const red = mat('#e0322a', 0.4);
  const glass = new THREE.MeshStandardMaterial({ color: '#2a3d52', transparent: true, opacity: 0.75, roughness: 0.05, flatShading: true });
  const dark = mat('#26292d', 0.6);
  const model = new THREE.Group();
  const add = adder(model);

  // schlanker Rumpf: vorne dick (Cockpit), hinten ein dünnes Leitwerksrohr
  add(new THREE.SphereGeometry(0.42, 12, 8).scale(1, 1.05, 2.2), white, 0, 0, -2.1); // Nase
  add(new THREE.CylinderGeometry(0.42, 0.3, 2.6, 12).rotateX(Math.PI / 2), white, 0, 0, -0.2);
  add(new THREE.CylinderGeometry(0.3, 0.1, 5.2, 10).rotateX(Math.PI / 2), white, 0, 0.08, 3.6);
  add(new THREE.SphereGeometry(0.4, 12, 8).scale(0.85, 0.7, 2.4), glass, 0, 0.32, -1.55); // Haube

  // lange, schmale Flügel (15 m) mit leichter V-Form und roten Spitzen
  for (const side of [-1, 1]) {
    const wing = add(new THREE.BoxGeometry(6.9, 0.11, 0.85).translate(side * 3.45, 0, 0), white, side * 0.3, 0.12, 0.05);
    wing.rotation.z = side * 0.045;
    const tip = add(new THREE.BoxGeometry(0.6, 0.11, 0.55).translate(side * 0.3, 0, 0), red, side * 7.25, 0.12 + 0.045 * 6.9, 0.05);
    tip.rotation.z = side * 0.045;
    // Winglet
    add(new THREE.BoxGeometry(0.06, 0.45, 0.4), red, side * 7.55, 0.6, 0.1);
  }
  // T-Leitwerk
  const fin = add(new THREE.BoxGeometry(0.08, 1.45, 0.95), white, 0, 0.8, 6.0);
  fin.rotation.x = -0.18;
  add(new THREE.BoxGeometry(2.7, 0.07, 0.55), white, 0, 1.5, 6.25);
  add(new THREE.BoxGeometry(0.06, 0.3, 0.5), red, 0, 1.15, 6.5);
  // ein Rad unter dem Cockpit, Sporn hinten
  add(new THREE.CylinderGeometry(0.2, 0.2, 0.12, 10).rotateZ(Math.PI / 2), dark, 0, -0.45, -0.3);
  add(new THREE.BoxGeometry(0.06, 0.12, 0.25), dark, 0, -0.18, 5.9);
  return { model };
}
