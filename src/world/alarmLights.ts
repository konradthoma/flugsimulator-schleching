import * as THREE from 'three';
import type { Airfield } from './airfield';
import type { Terrain } from './terrain';
import { drapeMaterial } from './mapfeatures';
import { glowTexture } from '../util/textures';

/** Umdrehungen pro Sekunde */
const SPIN = 0.8;
/** Reichweite des Lichtstreifens am Boden bzw. des Strahls in der Luft (m) */
const SWEEP = 42;
const BEAM = 26;
/** Abfall der Helligkeit nach außen: der Bildschirm hellt dunkle Werte auf, linear gäbe es harte Kanten */
const FALLOFF = 2.2;
/** Unterteilung vom Licht bis zum Ende */
const STEPS = [0, 0.15, 0.35, 0.55, 0.78, 1];
const ORANGE = new THREE.Color('#ff7a18');
const RED = new THREE.Color('#ff2416');

interface Lamp {
  pos: THREE.Vector3;
  color: THREE.Color;
  /** Verdrehung, damit nicht alle gleich laufen */
  phase: number;
  /** Lampe steht auf einem Mast am Boden (sonst auf dem Hangardach) */
  ground: boolean;
}

/**
 * Rotierende Warnlichter für den Alarmstart am Flugplatz. Alles sind leuchtende Flächen,
 * keine echten Lichtquellen (die würden am Handy bei jedem Material Rechenzeit kosten).
 */
export class AlarmLights {
  readonly group = new THREE.Group();
  private lamps: Lamp[] = [];
  private beams: THREE.InstancedMesh;
  private sweeps: THREE.InstancedMesh;
  private glows: THREE.Sprite[] = [];
  private t = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private one = new THREE.Vector3(1, 1, 1);
  private p = new THREE.Vector3();

  constructor(terrain: Terrain, airfield: Airfield) {
    this.group.visible = false;
    const add = (along: number, across: number, color: THREE.Color) => {
      const pos = airfield.center.clone().addScaledVector(airfield.dir, along).addScaledVector(airfield.side, across);
      pos.y = terrain.heightAt(pos.x, pos.z) + 2.4;
      this.lamps.push({ pos, color, phase: this.lamps.length * 1.9, ground: true });
    };
    // Entlang der Bahn, versetzt auf beiden Seiten; am Start dichter, dort steht der Jet
    const edge = airfield.width / 2 + 9;
    const start = -airfield.length / 2;
    for (const [along, side] of [[15, -1], [15, 1], [75, -1], [75, 1], [170, 1], [280, -1], [400, 1], [520, -1]]) add(start + along, side * edge, ORANGE);
    for (const pos of airfield.hangarRoof) this.lamps.push({ pos, color: RED, phase: this.lamps.length * 1.9, ground: false });

    const n = this.lamps.length;
    const glow = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, vertexColors: true, fog: false } as const;
    this.beams = new THREE.InstancedMesh(beamGeometry(), new THREE.MeshBasicMaterial({ ...glow, opacity: 0.3 }), n);
    this.sweeps = new THREE.InstancedMesh(sweepGeometry(), drapeMaterial(new THREE.MeshBasicMaterial({ ...glow, opacity: 0.55 }), 0.8, 0.002), n);
    const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.12, 2.2, 6), new THREE.MeshStandardMaterial({ color: '#4b4f54' }), n);
    const caps = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.28, 0.34, 0.5, 10), new THREE.MeshBasicMaterial(), n);
    this.lamps.forEach((l, i) => {
      this.beams.setColorAt(i, l.color);
      this.sweeps.setColorAt(i, l.color);
      caps.setColorAt(i, l.color);
      caps.setMatrixAt(i, this.m.makeTranslation(l.pos));
      posts.setMatrixAt(i, this.m.makeTranslation(l.pos.x, l.pos.y - 1.3, l.pos.z));
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: l.color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      s.position.copy(l.pos);
      this.glows.push(s);
      this.group.add(s);
    });
    // die Kegel drehen sich, ihre Grenzen würden sonst jedes Bild neu berechnet
    this.beams.frustumCulled = this.sweeps.frustumCulled = false;
    this.group.add(this.beams, this.sweeps, posts, caps);
  }

  get active() {
    return this.group.visible;
  }

  set active(on: boolean) {
    this.group.visible = on;
  }

  update(dt: number, camera: THREE.Vector3) {
    if (!this.group.visible) return;
    this.t += dt;
    const up = THREE.Object3D.DEFAULT_UP;
    this.lamps.forEach((l, i) => {
      const a = this.t * SPIN * Math.PI * 2 + l.phase;
      this.q.setFromAxisAngle(up, a);
      this.beams.setMatrixAt(i, this.m.compose(l.pos, this.q, this.one));
      this.p.copy(l.pos);
      if (l.ground) this.p.y -= 2.1;
      this.sweeps.setMatrixAt(i, this.m.compose(this.p, this.q, this.p.set(l.ground ? 1 : 0, l.ground ? 1 : 0, l.ground ? 1 : 0)));
      // Aufblitzen, wenn einer der beiden Strahlen zur Kamera zeigt (Strahlen liegen auf ±x)
      const toCam = Math.atan2(-(camera.z - l.pos.z), camera.x - l.pos.x);
      const flash = Math.abs(Math.cos(toCam - a)) ** 12;
      this.glows[i].material.opacity = 0.35 + 0.65 * flash;
      this.glows[i].scale.setScalar(3 + 9 * flash);
    });
    this.beams.instanceMatrix.needsUpdate = this.sweeps.instanceMatrix.needsUpdate = true;
  }
}

/** Geometrie aus Dreiecken mit Helligkeit je Ecke (additiv: dunkel = durchsichtig) */
function glowGeometry(tris: number[][]) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(tris.flatMap((t) => t.slice(0, 3)), 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(tris.flatMap((t) => [t[3], t[3], t[3]]), 3));
  return geo;
}

/** Zwei gegenüberliegende Lichtkegel entlang ±x */
function beamGeometry() {
  const v: number[][] = [];
  const N = 10;
  const r = BEAM * 0.16;
  for (const s of [-1, 1]) {
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2;
      const b = ((k + 1) / N) * Math.PI * 2;
      const at = (f: number, w: number) => [s * BEAM * f, Math.cos(w) * r * f, Math.sin(w) * r * f, (1 - f) ** FALLOFF];
      v.push([0, 0, 0, 1], at(STEPS[1], a), at(STEPS[1], b));
      for (let j = 1; j < STEPS.length - 1; j++) {
        v.push(at(STEPS[j], a), at(STEPS[j + 1], a), at(STEPS[j + 1], b), at(STEPS[j], a), at(STEPS[j + 1], b), at(STEPS[j], b));
      }
    }
  }
  return glowGeometry(v);
}

/** Lichtstreifen am Boden: zwei Fächer, außen und an den Seiten dunkel */
function sweepGeometry() {
  const v: number[][] = [];
  const N = 8;
  const half = 0.26;
  const at = (s: number, r: number, k: number) => {
    const a = -half + (k / N) * 2 * half;
    const fade = ((1 - r / SWEEP) * Math.max(0, Math.cos((a / half) * (Math.PI / 2)))) ** FALLOFF;
    return [s * Math.cos(a) * r, 0, Math.sin(a) * r, fade];
  };
  const R = STEPS.map((f) => Math.max(1, f * SWEEP));
  for (const s of [-1, 1])
    for (let j = 0; j < R.length - 1; j++)
      for (let k = 0; k < N; k++) {
        const a = at(s, R[j], k);
        const b = at(s, R[j + 1], k);
        const c = at(s, R[j + 1], k + 1);
        const d = at(s, R[j], k + 1);
        v.push(a, b, c, a, c, d);
      }
  return glowGeometry(v);
}
