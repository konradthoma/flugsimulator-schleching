import * as THREE from 'three';
import { adder, mat, VehicleBase, VehicleModel } from './vehicle';

/** Werte eines Flugzeugs. */
export interface PlaneStats extends VehicleBase {
  kind: 'plane';
  /** Beschleunigung bei Vollgas (m/s²) */
  thrust: number;
  /** Unter dieser Geschwindigkeit verliert das Flugzeug Auftrieb (m/s) */
  stallSpeed: number;
  /** Drehgeschwindigkeiten (rad/s) */
  pitchRate: number;
  rollRate: number;
  yawRate: number;
  /** So viel engere Kurven bei voller Schräglage (ohne Angabe wie alle) */
  turnBoost?: number;
  /** Steuereingaben dämpfen (Zeit in s); ohne Angabe wirken sie sofort */
  smoothing?: number;
  /** Verstärkung für den Handy-Joystick (nur mit smoothing) */
  stickGain?: number;
  /** Wie schnell die Flughilfe aufrichtet (Standard 1,2) */
  levelRate?: number;
  /** Mündung der Laserkanone (Modellkoordinaten); feuern kann sie nur in den passenden Missionen */
  laserMuzzle?: [number, number, number];
  /** Amphibium: kann auf Seen landen und dabei Löschwasser aufnehmen */
  amphibian?: boolean;
  /** Nicht zu kaufen: wird durch diese Mission freigeschaltet */
  unlockMission?: string;
  /** Augenhöhe im Cockpit (Modellkoordinaten) */
  cockpit?: [number, number, number];
  /** Baut das 3D-Modell */
  build: () => VehicleModel;
}

/** @deprecated alter Name */

/** Experimenteller Abfangjäger; die Laserkanone funktioniert nur in den Missionen, die ihn stellen. */
export const STURMFALKE: PlaneStats = {
  id: 'sturmfalke',
  kind: 'plane',
  price: 1500,
  agility: 1,
  size: 15,
  name: 'Sturmfalke',
  description: 'Experimenteller Abfangjäger. Schneller und wendiger als alles andere am Himmel.',
  thrust: 45,
  maxSpeed: 320, // ca. 1150 km/h
  stallSpeed: 50,
  pitchRate: 0.95,
  rollRate: 2,
  yawRate: 0.35,
  turnBoost: 3,
  smoothing: 0.15,
  stickGain: 1.25,
  levelRate: 2.8,
  cameraDistance: 28,
  cameraFollow: 8,
  unlockMission: 'invasion',
  cockpit: [0, 1.2, -4.4],
  laserMuzzle: [0, -0.45, -8.2],
  build: buildSturmfalke,
};

/** Alle Flugzeuge, die man auswählen kann. */
export const PLANES: PlaneStats[] = [
  {
    id: 'piccolo',
    kind: 'plane',
    price: 0,
    agility: 0.5,
    size: 10,
    name: 'Piccolo',
    description: 'Kleines Propellerflugzeug. Langsam und gutmütig.',
    thrust: 11,
    maxSpeed: 62, // ca. 220 km/h
    stallSpeed: 24,
    pitchRate: 1.0,
    rollRate: 1.3,
    yawRate: 0.4,
    cameraDistance: 24,
    build: buildPiccolo,
  },
  {
    id: 'falke',
    kind: 'plane',
    price: 150,
    agility: 0.85,
    size: 9,
    name: 'Falke',
    description: 'Sportflugzeug. Schnell und wendig, gut für Kunstflug.',
    thrust: 17,
    maxSpeed: 108, // ca. 390 km/h
    stallSpeed: 32,
    pitchRate: 1.35,
    rollRate: 2.2,
    yawRate: 0.5,
    cameraDistance: 26,
    build: buildFalke,
  },
  {
    id: 'blitz',
    kind: 'plane',
    price: 600,
    agility: 1,
    size: 11,
    name: 'Blitz',
    description: 'Düsenjet. Extrem schnell, aber schwer zu beherrschen.',
    thrust: 32,
    maxSpeed: 210, // ca. 750 km/h
    stallSpeed: 50,
    pitchRate: 1.4,
    rollRate: 2.6,
    yawRate: 0.35,
    cameraDistance: 32,
    build: buildBlitz,
  },
  {
    id: 'pelikan',
    kind: 'plane',
    price: 450,
    agility: 0.35,
    size: 16,
    name: 'Pelikan',
    description: 'Löschflugzeug mit Bootsrumpf. Landet auf Seen und tankt dabei Löschwasser.',
    thrust: 9,
    maxSpeed: 78, // ca. 280 km/h
    stallSpeed: 25,
    pitchRate: 0.75,
    rollRate: 0.9,
    yawRate: 0.35,
    cameraDistance: 32,
    amphibian: true,
    cockpit: [0, 1.35, -4.1],
    build: buildPelikan,
  },
  {
    id: 'mig29',
    kind: 'plane',
    price: 1000,
    agility: 0.95,
    size: 17,
    name: 'MiG-29',
    description: 'Zweistrahliger Kampfjet – erbeutet bei der Operation Nachtfalke. Sehr schnell und wendig.',
    thrust: 24,
    maxSpeed: 230, // ca. 830 km/h
    stallSpeed: 50,
    pitchRate: 1.35,
    rollRate: 2.7,
    yawRate: 0.35,
    cameraDistance: 34,
    unlockMission: 'nachtfalke',
    cockpit: [0, 1.25, -5.3],
    build: buildMig29,
  },
  STURMFALKE,
];

export function getPlane(id: string): PlaneStats {
  return PLANES.find((p) => p.id === id) ?? PLANES[0];
}

// ---------- Modelle (Nase zeigt in Richtung -z) ----------

export function buildPropeller(z: number, dark: THREE.Material, grey: THREE.Material) {
  const propeller = new THREE.Group();
  propeller.position.set(0, 0, z);
  propeller.add(new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.4, 0.08), dark));
  propeller.add(new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.5, 8).rotateX(-Math.PI / 2), grey));
  return propeller;
}

function buildPiccolo(): VehicleModel {
  const red = mat('#d8362f');
  const white = mat('#f5f5f0');
  const dark = mat('#2b3a4a', 0.3);
  const grey = mat('#555', 0.5);
  const model = new THREE.Group();
  const add = adder(model);

  add(new THREE.BoxGeometry(1.3, 1.3, 4.5), red, 0, 0, -0.3); // Rumpf vorne
  add(new THREE.BoxGeometry(0.9, 0.9, 3.2), red, 0, 0.15, 3.4); // Rumpf hinten
  add(new THREE.BoxGeometry(1.0, 1.0, 0.6), grey, 0, 0, -2.8); // Motor
  add(new THREE.BoxGeometry(1.15, 0.6, 1.6), dark, 0, 0.85, -0.6); // Cockpitfenster
  add(new THREE.BoxGeometry(10.5, 0.18, 1.7), white, 0, 1.2, -0.4); // Flügel (oben)
  add(new THREE.BoxGeometry(0.6, 0.18, 1.72), red, -4.9, 1.21, -0.4); // Flügelspitzen
  add(new THREE.BoxGeometry(0.6, 0.18, 1.72), red, 4.9, 1.21, -0.4);
  add(new THREE.BoxGeometry(3.6, 0.12, 1.0), white, 0, 0.3, 4.6); // Höhenleitwerk
  add(new THREE.BoxGeometry(0.12, 1.5, 1.1), white, 0, 1.0, 4.7); // Seitenleitwerk
  add(new THREE.BoxGeometry(0.15, 0.9, 0.15), grey, -1.2, -0.95, -0.8); // Fahrwerk
  add(new THREE.BoxGeometry(0.15, 0.9, 0.15), grey, 1.2, -0.95, -0.8);

  const propeller = buildPropeller(-3.15, dark, grey);
  model.add(propeller);
  return { model, propeller };
}

function buildFalke(): VehicleModel {
  const blue = mat('#1f6fd1', 0.4);
  const white = mat('#f5f5f0', 0.4);
  const yellow = mat('#ffc928', 0.4);
  const dark = mat('#1b2633', 0.2);
  const grey = mat('#666', 0.5);
  const model = new THREE.Group();
  const add = adder(model);

  // schlanker, spitz zulaufender Rumpf
  add(new THREE.CylinderGeometry(0.75, 0.55, 4.2, 8).rotateX(Math.PI / 2), blue, 0, 0, -0.6);
  add(new THREE.CylinderGeometry(0.55, 0.2, 3.6, 8).rotateX(Math.PI / 2), blue, 0, 0.1, 3.2);
  add(new THREE.CylinderGeometry(0.4, 0.75, 0.9, 8).rotateX(Math.PI / 2), grey, 0, 0, -3.1);
  add(new THREE.SphereGeometry(0.7, 8, 6).scale(0.9, 0.7, 1.8), dark, 0, 0.6, -0.6); // Kanzel
  add(new THREE.BoxGeometry(9.0, 0.16, 1.6), white, 0, -0.45, -0.3); // Flügel (unten)
  add(new THREE.BoxGeometry(1.2, 0.17, 1.62), yellow, -3.9, -0.44, -0.3);
  add(new THREE.BoxGeometry(1.2, 0.17, 1.62), yellow, 3.9, -0.44, -0.3);
  add(new THREE.BoxGeometry(3.4, 0.1, 0.9), white, 0, 0.15, 4.6); // Höhenleitwerk
  const fin = add(new THREE.BoxGeometry(0.1, 1.6, 1.2), yellow, 0, 0.9, 4.5); // Seitenleitwerk
  fin.rotation.x = -0.3;

  const propeller = buildPropeller(-3.65, dark, yellow);
  model.add(propeller);
  return { model, propeller };
}

function buildBlitz(): VehicleModel {
  const body = mat('#9aa4ad', 0.35, 0.4);
  const darkGrey = mat('#4b545c', 0.4, 0.3);
  const glass = mat('#1c2a38', 0.15);
  const accent = mat('#e04a2a', 0.4);
  const model = new THREE.Group();
  const add = adder(model);

  add(new THREE.CylinderGeometry(0.85, 0.85, 7, 10).rotateX(Math.PI / 2), body, 0, 0, 0.5); // Rumpf
  add(new THREE.ConeGeometry(0.85, 3.2, 10).rotateX(-Math.PI / 2), body, 0, 0, -4.6); // Nase
  add(new THREE.SphereGeometry(0.6, 10, 6).scale(1, 0.8, 2.6), glass, 0, 0.65, -2.2); // Kanzel

  // Deltaflügel als flaches Dreieck
  const wingShape = new THREE.Shape([new THREE.Vector2(0, -2.5), new THREE.Vector2(5.2, 2.8), new THREE.Vector2(0, 3.4)]);
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.15, bevelEnabled: false }).rotateX(Math.PI / 2);
  add(wingGeo, body, 0, -0.1, 0.6);
  add(wingGeo.clone().scale(-1, 1, 1), body, 0, -0.1, 0.6);
  add(new THREE.BoxGeometry(0.4, 0.17, 0.8), accent, 4.8, -0.16, 3.2); // Flügelspitzen
  add(new THREE.BoxGeometry(0.4, 0.17, 0.8), accent, -4.8, -0.16, 3.2);

  // Seitenleitwerk
  const finShape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(2.4, 0), new THREE.Vector2(2.6, 2.4), new THREE.Vector2(1.6, 2.4)]);
  const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.12, bevelEnabled: false }).rotateY(-Math.PI / 2);
  add(finGeo, accent, 0.06, 0.6, 1.6);

  add(new THREE.CylinderGeometry(0.75, 0.6, 0.8, 10).rotateX(Math.PI / 2), darkGrey, 0, 0, 4.4); // Düse

  const flame = add(
    new THREE.ConeGeometry(0.55, 3, 10).rotateX(Math.PI / 2).translate(0, 0, 1.5),
    new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.85 }),
    0,
    0,
    4.8,
  );
  return { model, flame };
}

/** Zweimotoriges Löschflugzeug mit Bootsrumpf und Schwimmern unter den Flügeln. */
function buildPelikan(): VehicleModel {
  const yellow = mat('#ffcf1f', 0.45);
  const red = mat('#d3271f', 0.45);
  const white = mat('#f2f2ee', 0.45);
  const dark = mat('#1d2732', 0.2);
  const grey = mat('#5c6167', 0.5);
  const model = new THREE.Group();
  const add = adder(model);

  // Bootsrumpf: unten rot (Rumpfboden), oben gelb
  add(new THREE.BoxGeometry(2.1, 1.0, 11), red, 0, -0.75, 0.2);
  add(new THREE.BoxGeometry(2.1, 1.5, 9.5), yellow, 0, 0.5, 0.2);
  add(new THREE.CylinderGeometry(0.95, 1.05, 2.4, 10, 1, false).rotateX(Math.PI / 2).scale(1, 1.2, 1), yellow, 0, 0.1, -5.5); // Nase
  add(new THREE.BoxGeometry(1.9, 0.7, 1.6), dark, 0, 1.15, -4.2); // Cockpitscheiben
  add(new THREE.BoxGeometry(1.2, 1.1, 4.5), yellow, 0, 0.9, 6.8); // Heck
  // Schulterdecker
  add(new THREE.BoxGeometry(19, 0.32, 2.4), yellow, 0, 1.55, -0.8);
  add(new THREE.BoxGeometry(1.4, 0.33, 2.42), red, -8.9, 1.56, -0.8);
  add(new THREE.BoxGeometry(1.4, 0.33, 2.42), red, 8.9, 1.56, -0.8);
  // Leitwerk
  add(new THREE.BoxGeometry(6.4, 0.18, 1.5), yellow, 0, 2.3, 8.4);
  add(new THREE.BoxGeometry(0.22, 3.1, 2.1), red, 0, 2.6, 8.2);
  // Schwimmer unter den Flügelspitzen
  for (const side of [-1, 1]) {
    add(new THREE.BoxGeometry(0.5, 0.5, 2.2), white, side * 7.6, 0.2, -0.6);
    add(new THREE.BoxGeometry(0.12, 1.2, 0.3), grey, side * 7.6, 0.95, -0.6);
  }
  // Wassertank-Klappen am Rumpfboden
  add(new THREE.BoxGeometry(1.4, 0.05, 2.2), grey, 0, -1.27, 0.6);
  // zwei Motorgondeln mit Propellern
  const propellers: THREE.Object3D[] = [];
  for (const side of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.55, 0.62, 3.2, 10).rotateX(Math.PI / 2), yellow, side * 3.4, 1.3, -1.8);
    const p = buildPropeller(-3.55, dark, grey);
    p.position.x = side * 3.4;
    p.position.y = 1.3;
    p.scale.setScalar(1.4);
    model.add(p);
    propellers.push(p);
  }
  return { model, propellers };
}

/** Zweistrahliger Kampfjet mit zwei schräg gestellten Seitenleitwerken (Nase bei z = -9). */
export function buildMig29(): VehicleModel {
  const light = mat('#8f9aa3', 0.45, 0.25);
  const blue = mat('#6c7f8f', 0.45, 0.25);
  const dark = mat('#3b4249', 0.4, 0.3);
  const glass = mat('#203040', 0.15);
  const radome = mat('#c8ccc4', 0.5);
  const model = new THREE.Group();
  const add = adder(model);

  // Rumpf: schlanke Nase, breiter Mittelteil mit Triebwerksschächten darunter
  add(new THREE.CylinderGeometry(0.55, 0.85, 5.2, 10).rotateX(-Math.PI / 2), light, 0, 0.35, -4.6);
  add(new THREE.ConeGeometry(0.55, 2.4, 10).rotateX(-Math.PI / 2), radome, 0, 0.35, -8.4);
  add(new THREE.BoxGeometry(2.6, 0.7, 8.5), light, 0, 0.2, 1.6);
  add(new THREE.SphereGeometry(0.5, 10, 6).scale(1, 0.85, 2.6), glass, 0, 1.0, -4.9); // Kanzel
  add(new THREE.BoxGeometry(0.8, 0.45, 3.2), blue, 0, 0.75, -2.6); // Rücken hinter der Kanzel
  // Triebwerke unter dem Rumpf
  for (const side of [-1, 1]) {
    add(new THREE.BoxGeometry(1.0, 0.95, 3.2), dark, side * 0.95, -0.45, -1.6); // Lufteinlass
    add(new THREE.CylinderGeometry(0.6, 0.62, 7.2, 10).rotateX(Math.PI / 2), blue, side * 0.95, -0.35, 2.2);
    add(new THREE.CylinderGeometry(0.5, 0.58, 0.9, 10).rotateX(Math.PI / 2), dark, side * 0.95, -0.35, 6.2);
  }
  // Flügel mit Vorderkanten-Wurzel (LERX)
  const wingShape = new THREE.Shape([
    new THREE.Vector2(0, -6.2),
    new THREE.Vector2(1.4, -1.5),
    new THREE.Vector2(5.7, 2.6),
    new THREE.Vector2(5.7, 3.6),
    new THREE.Vector2(0, 4.2),
  ]);
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.14, bevelEnabled: false }).rotateX(Math.PI / 2);
  add(wingGeo, light, 0.4, 0.15, 0);
  add(wingGeo.clone().scale(-1, 1, 1), light, -0.4, 0.15, 0);
  // Höhenleitwerk
  const tailShape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(2.8, 1.6), new THREE.Vector2(2.8, 2.4), new THREE.Vector2(0, 2.6)]);
  const tailGeo = new THREE.ExtrudeGeometry(tailShape, { depth: 0.1, bevelEnabled: false }).rotateX(Math.PI / 2);
  add(tailGeo, blue, 1.3, -0.2, 4.6);
  add(tailGeo.clone().scale(-1, 1, 1), blue, -1.3, -0.2, 4.6);
  // zwei Seitenleitwerke, leicht nach außen geneigt
  const finShape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(3.2, 0), new THREE.Vector2(3.4, 2.9), new THREE.Vector2(2.2, 2.9)]);
  const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.1, bevelEnabled: false }).rotateY(-Math.PI / 2);
  for (const side of [-1, 1]) {
    const fin = add(finGeo, blue, side * 1.15, 0.5, 2.6);
    fin.rotation.z = -side * 0.14;
  }
  // Fahrwerk
  for (const [x, z] of [[0, -6], [-1.4, 1.2], [1.4, 1.2]]) {
    add(new THREE.CylinderGeometry(0.06, 0.06, 1.0, 6), dark, x, -0.95, z);
    add(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 10).rotateZ(Math.PI / 2), dark, x, -1.4, z);
  }
  const flameMat = new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.85 });
  const flames = [-1, 1].map((side) => add(new THREE.ConeGeometry(0.45, 2.6, 10).rotateX(Math.PI / 2).translate(0, 0, 1.3), flameMat, side * 0.95, -0.35, 6.6));
  return { model, flames };
}

/** Dunkler Pfeilflügler mit Entenflügeln, blauen Triebwerken und Laser unter der Nase (Nase bei z = -9). */
export function buildSturmfalke(): VehicleModel {
  const hull = mat('#4d5966', 0.4, 0.35);
  const panel = mat('#6d7d8c', 0.4, 0.3);
  const dark = mat('#1d2329', 0.4, 0.3);
  const glass = mat('#c98a2b', 0.12, 0.4);
  const glow = new THREE.MeshBasicMaterial({ color: '#6fe3ff' });
  const model = new THREE.Group();
  const add = adder(model);

  // Rumpf: spitze Nase, flacher Mittelteil
  add(new THREE.ConeGeometry(0.62, 3.6, 8).rotateX(-Math.PI / 2).scale(1, 0.8, 1), panel, 0, 0.25, -7.2);
  add(new THREE.CylinderGeometry(0.62, 1.05, 4.2, 8).rotateX(-Math.PI / 2).scale(1, 0.8, 1), hull, 0, 0.25, -3.3);
  add(new THREE.BoxGeometry(2.5, 0.95, 7), hull, 0, 0.1, 2.2);
  add(new THREE.SphereGeometry(0.52, 10, 6).scale(1, 0.85, 2.7), glass, 0, 0.85, -4.0); // Kanzel
  add(new THREE.BoxGeometry(0.7, 0.4, 4.6), panel, 0, 0.72, -0.4); // Rücken
  // Pfeilflügel und Entenflügel, Vorderkanten leuchten
  const wedge = (pts: [number, number][], depth: number) =>
    new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z))), { depth, bevelEnabled: false }).rotateX(Math.PI / 2);
  const wing = wedge([[0, -3.2], [5.6, 3.6], [5.6, 4.7], [2.6, 4.0], [0, 5.0]], 0.16);
  const canard = wedge([[0, -0.9], [2.1, 0.7], [2.1, 1.2], [0, 0.9]], 0.1);
  const edgeLen = Math.hypot(5.6, 6.8);
  for (const side of [-1, 1]) {
    add(wing.clone().scale(side, 1, 1), hull, side * 0.9, 0.18, 0.4);
    add(canard.clone().scale(side, 1, 1), panel, side * 0.75, 0.42, -4.4);
    const edge = add(new THREE.BoxGeometry(0.14, 0.1, edgeLen), glow, side * 3.7, 0.2, 0.6);
    edge.rotation.y = side * Math.atan2(5.6, 6.8);
    // Lufteinlass, Triebwerk und Düse
    add(new THREE.BoxGeometry(0.95, 0.85, 2.6), dark, side * 1.15, -0.2, -0.9);
    add(new THREE.CylinderGeometry(0.58, 0.6, 5.4, 10).rotateX(Math.PI / 2), panel, side * 0.95, -0.05, 3.6);
    add(new THREE.CylinderGeometry(0.62, 0.5, 0.8, 10).rotateX(Math.PI / 2), dark, side * 0.95, -0.05, 6.5);
    add(new THREE.TorusGeometry(0.5, 0.07, 6, 14), glow, side * 0.95, -0.05, 6.92);
  }
  // zwei nach außen geneigte Seitenleitwerke
  const finShape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(3, 0), new THREE.Vector2(3.6, 2.3), new THREE.Vector2(2.5, 2.3)]);
  const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.1, bevelEnabled: false }).rotateY(-Math.PI / 2);
  for (const side of [-1, 1]) add(finGeo, panel, side * 1.2, 0.5, 2.9).rotation.z = -side * 0.42;
  // Laserkanone unter der Nase
  add(new THREE.CylinderGeometry(0.2, 0.26, 3.4, 8).rotateX(Math.PI / 2), dark, 0, -0.45, -6.2);
  for (const z of [-7.4, -6.7, -6.0]) add(new THREE.TorusGeometry(0.25, 0.05, 6, 12), glow, 0, -0.45, z);
  // Fahrwerk (nur am Boden zu sehen)
  const gear = new THREE.Group();
  model.add(gear);
  const addGear = adder(gear);
  for (const [x, z] of [[0, -4.6], [-1.5, 1.6], [1.5, 1.6]]) {
    addGear(new THREE.CylinderGeometry(0.06, 0.06, 1.0, 6), dark, x, -0.7, z);
    addGear(new THREE.CylinderGeometry(0.3, 0.3, 0.22, 10).rotateZ(Math.PI / 2), dark, x, -1.12, z);
  }
  const flameMat = new THREE.MeshBasicMaterial({ color: '#59b8ff', transparent: true, opacity: 0.85 });
  const flames = [-1, 1].map((side) => add(new THREE.ConeGeometry(0.44, 3.4, 10).rotateX(Math.PI / 2).translate(0, 0, 1.7), flameMat, side * 0.95, -0.05, 6.9));
  return { model, flames, parts: { gear } };
}

/**
 * Viermotoriges Transportflugzeug (Hercules) mit offener Heckrampe und Absprung-Licht.
 * Nase bei z = -15, Rampe hinten unten bei z ≈ +12.
 */
export function buildHercules(): VehicleModel {
  const body = mat('#6d7568', 0.7);
  const dark = mat('#2b2f2c', 0.8);
  const grey = mat('#4a4f4b', 0.6);
  const glass = mat('#1c2630', 0.2);
  const model = new THREE.Group();
  const add = adder(model);
  add(new THREE.BoxGeometry(4.2, 4.2, 20), body, 0, 0, -2); // Rumpf
  add(new THREE.CylinderGeometry(1.6, 2.1, 4.5, 10).rotateX(-Math.PI / 2), body, 0, -0.2, -14.2); // Nase
  add(new THREE.SphereGeometry(1.6, 10, 6).scale(1, 0.8, 1), body, 0, -0.2, -16.3);
  add(new THREE.BoxGeometry(2.8, 0.7, 1.2), glass, 0, 1.1, -14.6); // Cockpitfenster
  // Heck läuft nach oben aus, unten ist die Rampe offen
  add(new THREE.BoxGeometry(4.0, 2.0, 8), body, 0, 1.1, 11.4);
  add(new THREE.BoxGeometry(3.6, 3.3, 0.3), dark, 0, -0.4, 7.9); // dunkles Inneres hinter der Öffnung
  const ramp = add(new THREE.BoxGeometry(3.4, 0.2, 5), grey, 0, -2.25, 10.2);
  ramp.rotation.x = 0.08;
  // Schulterdecker mit vier Propellerturbinen
  add(new THREE.BoxGeometry(40, 0.6, 4.2), body, 0, 2.35, -4);
  const propellers: THREE.Object3D[] = [];
  for (const x of [-11, -5.5, 5.5, 11]) {
    add(new THREE.CylinderGeometry(0.75, 0.85, 5.2, 10).rotateX(Math.PI / 2), body, x, 1.7, -5.6);
    const p = buildPropeller(-8.4, dark, grey);
    p.position.x = x;
    p.position.y = 1.7;
    p.scale.setScalar(1.75);
    model.add(p);
    propellers.push(p);
  }
  // Leitwerk
  add(new THREE.BoxGeometry(16, 0.35, 3.4), body, 0, 2.3, 14.2);
  add(new THREE.BoxGeometry(0.4, 7.5, 5).translate(0, 3.75, 0), body, 0, 1.6, 13.6);
  // Fahrwerksgondeln
  for (const side of [-1, 1]) add(new THREE.BoxGeometry(1.0, 1.6, 6), grey, side * 2.4, -1.6, -2);
  // Absprunglicht an der Rampenöffnung: rot = warten, grün = springen
  const lamp = add(new THREE.SphereGeometry(0.45, 10, 8), new THREE.MeshBasicMaterial({ color: '#ff2a1f' }), 1.4, 1.2, 8.6);
  const glow = new THREE.Mesh(new THREE.SphereGeometry(1.2, 10, 8), new THREE.MeshBasicMaterial({ color: '#ff2a1f', transparent: true, opacity: 0.35, depthWrite: false }));
  lamp.add(glow);
  return { model, propellers, parts: { lamp, glow, ramp } };
}
