import * as THREE from 'three';

/**
 * Gegliederte Figur für Springer und Wachen: Becken, Oberkörper, Kopf, Ober- und Unterarme,
 * Ober- und Unterschenkel mit Gelenken. Bezugspunkt ist die Hüfte, die Fußsohlen liegen 1 m tiefer.
 * Vorne ist -z (wie bei allen Modellen im Spiel).
 */
export interface Humanoid {
  /** Ganze Figur (wird zum Ducken abgesenkt) */
  root: THREE.Group;
  pelvis: THREE.Group;
  chest: THREE.Group;
  head: THREE.Group;
  upperArmL: THREE.Group;
  upperArmR: THREE.Group;
  foreArmL: THREE.Group;
  foreArmR: THREE.Group;
  thighL: THREE.Group;
  thighR: THREE.Group;
  shinL: THREE.Group;
  shinR: THREE.Group;
  /** Rechte Hand (für Taschenlampe) */
  handR: THREE.Group;
}

export interface HumanoidLook {
  uniform: string;
  /** Weste/Koppel */
  gear: string;
  skin: string;
  boots: string;
  /** 'helmet' = Springerhelm mit Nachtsichtgerät, 'cap' = Schirmmütze der Wachen */
  headwear: 'helmet' | 'cap';
  headwearColor: string;
  /** Rucksack bzw. Fallschirm-Packsack */
  pack?: string;
}

const cache = new Map<string, THREE.Material>();
function mat(color: string, rough = 0.9) {
  const key = color + rough;
  let m = cache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: rough, flatShading: true });
    cache.set(key, m);
  }
  return m;
}

/** Kasten, dessen Oberkante am Gelenk liegt (hängt nach unten) */
function hanging(w: number, h: number, d: number, material: THREE.Material, taper = 1) {
  const g = new THREE.CylinderGeometry((w / 2) * taper, w / 2, h, 6, 1).translate(0, -h / 2, 0);
  g.scale(1, 1, d / w);
  return new THREE.Mesh(g, material);
}

function joint(parent: THREE.Object3D, x: number, y: number, z = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

export function buildHumanoid(look: HumanoidLook): Humanoid {
  const uniform = mat(look.uniform);
  const gear = mat(look.gear);
  const skin = mat(look.skin, 0.8);
  const boots = mat(look.boots, 0.7);
  const hat = mat(look.headwearColor, 0.8);

  const root = new THREE.Group();
  const pelvis = joint(root, 0, 0);
  // Becken mit Koppel
  const hips = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.22), uniform);
  hips.position.y = 0.02;
  pelvis.add(hips);
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.06, 0.24), gear);
  belt.position.y = 0.1;
  pelvis.add(belt);

  // Oberkörper: beugt sich an der Taille
  const chest = joint(pelvis, 0, 0.1);
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.19, 0.5, 6, 1).scale(1, 1, 0.58), uniform);
  torso.position.y = 0.26;
  torso.rotation.y = Math.PI / 6;
  chest.add(torso);
  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.3, 0.3), gear);
  vest.position.y = 0.24;
  chest.add(vest);
  for (const x of [-0.11, 0.11]) {
    // Magazintaschen vorne an der Weste
    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.11, 0.05), gear);
    pouch.position.set(x, 0.16, -0.17);
    chest.add(pouch);
  }
  if (look.pack) {
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.46, 0.2), mat(look.pack));
    pack.position.set(0, 0.3, 0.24);
    chest.add(pack);
  }
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.1, 6), skin);
  neck.position.y = 0.55;
  chest.add(neck);

  const head = joint(chest, 0, 0.6);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.115, 10, 8).scale(1, 1.12, 1.05), skin);
  skull.position.y = 0.12;
  head.add(skull);
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 0.04), skin);
  nose.position.set(0, 0.1, -0.12);
  head.add(nose);
  if (look.headwear === 'helmet') {
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.145, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), hat);
    helmet.position.y = 0.14;
    head.add(helmet);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.03, 10), hat);
    rim.position.y = 0.14;
    head.add(rim);
    const nvg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.07), mat('#1c1d1f', 0.6));
    nvg.position.set(0, 0.22, -0.15);
    nvg.rotation.x = -0.5;
    head.add(nvg);
  } else {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.125, 0.09, 10), hat);
    cap.position.y = 0.22;
    head.add(cap);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, 0.1), mat('#1c1d1f', 0.6));
    visor.position.set(0, 0.18, -0.13);
    head.add(visor);
  }

  // Arme: Schulter -> Ellbogen -> Hand
  const arm = (side: number) => {
    const upper = joint(chest, side * 0.25, 0.47);
    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 5), uniform);
    upper.add(shoulder);
    upper.add(hanging(0.11, 0.29, 0.11, uniform, 0.9));
    const fore = joint(upper, 0, -0.29);
    fore.add(hanging(0.095, 0.26, 0.095, uniform, 0.85));
    const hand = joint(fore, 0, -0.29);
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 0.08), skin);
    hand.add(palm);
    return { upper, fore, hand };
  };
  const aL = arm(-1);
  const aR = arm(1);

  // Beine: Hüfte -> Knie -> Stiefel
  const leg = (side: number) => {
    const thigh = joint(pelvis, side * 0.095, -0.03);
    thigh.add(hanging(0.155, 0.45, 0.17, uniform, 0.85));
    const shin = joint(thigh, 0, -0.45);
    const knee = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.08, 0.05), gear);
    knee.position.set(0, -0.02, -0.08);
    shin.add(knee);
    shin.add(hanging(0.13, 0.43, 0.14, uniform, 0.85));
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.27), boots);
    boot.position.set(0, -0.47, -0.045);
    shin.add(boot);
    return { thigh, shin };
  };
  const lL = leg(-1);
  const lR = leg(1);

  return {
    root,
    pelvis,
    chest,
    head,
    upperArmL: aL.upper,
    upperArmR: aR.upper,
    foreArmL: aL.fore,
    foreArmR: aR.fore,
    thighL: lL.thigh,
    thighR: lR.thigh,
    shinL: lL.shin,
    shinR: lR.shin,
    handR: aR.hand,
  };
}

export type Gait = 'still' | 'sneak' | 'walk' | 'run';

/** Alle Gelenke in Grundstellung */
export function resetPose(h: Humanoid) {
  for (const g of [h.root, h.pelvis, h.chest, h.head, h.upperArmL, h.upperArmR, h.foreArmL, h.foreArmR, h.thighL, h.thighR, h.shinL, h.shinR]) {
    g.rotation.set(0, 0, 0);
  }
  h.root.position.set(0, 0, 0);
}

/**
 * Gehen, Schleichen (geduckt) und Rennen.
 * phase läuft mit der Strecke weiter, speed (m/s) bestimmt, wie weit die Schritte ausholen.
 */
export function animateGait(h: Humanoid, o: { phase: number; speed: number; gait: Gait; crouch: boolean; holdRight?: boolean; look?: number }) {
  resetPose(h);
  const s = Math.sin(o.phase);
  const c = Math.cos(o.phase);
  const moving = Math.min(1, o.speed / 1.2);
  const run = o.gait === 'run';
  const amp = (run ? 0.75 : o.crouch ? 0.38 : 0.45) * moving;
  // Beine: Oberschenkel pendeln, das Knie knickt beim Vorschwingen ein
  const kneeSwing = (run ? 1.3 : 0.75) * moving;
  h.thighL.rotation.x = amp * s;
  h.thighR.rotation.x = -amp * s;
  h.shinL.rotation.x = -(0.08 * moving + kneeSwing * Math.max(0, c));
  h.shinR.rotation.x = -(0.08 * moving + kneeSwing * Math.max(0, -c));
  // Arme gegengleich, Ellbogen leicht gebeugt
  const armAmp = (run ? 0.9 : 0.5) * moving;
  h.upperArmL.rotation.set(-armAmp * s, 0, -0.08);
  h.upperArmR.rotation.set(armAmp * s, 0, 0.08);
  h.foreArmL.rotation.x = 0.25 + (run ? 1.1 : 0.25 * moving) + Math.max(0, -s) * 0.3 * moving;
  h.foreArmR.rotation.x = 0.25 + (run ? 1.1 : 0.25 * moving) + Math.max(0, s) * 0.3 * moving;
  // Auf und ab bei jedem Schritt, beim Rennen vorgebeugt
  h.root.position.y = -Math.abs(c) * (run ? 0.06 : 0.025) * moving;
  h.chest.rotation.x = run ? -0.28 : -0.04 * moving;
  h.chest.rotation.y = s * 0.08 * moving;
  if (o.crouch) {
    // geduckt: tief in den Knien, Oberkörper weit vor, Arme vor dem Körper
    h.root.position.y -= 0.3;
    h.thighL.rotation.x += 0.95;
    h.thighR.rotation.x += 0.95;
    h.shinL.rotation.x -= 1.15;
    h.shinR.rotation.x -= 1.15;
    h.chest.rotation.x = -0.55;
    h.head.rotation.x = 0.45;
    h.upperArmL.rotation.x += 0.5;
    h.upperArmR.rotation.x += 0.5;
    h.foreArmL.rotation.x += 0.5;
    h.foreArmR.rotation.x += 0.5;
  }
  if (o.holdRight) {
    // Taschenlampe nach vorne halten
    h.upperArmR.rotation.set(1.15, 0.15, 0.12);
    h.foreArmR.rotation.x = 0.35;
  }
  if (o.look) h.head.rotation.y = o.look;
}
