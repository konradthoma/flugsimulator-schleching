import * as THREE from 'three';
import { drapeMaterial } from './mapfeatures';
import type { Terrain } from './terrain';

/** Mitte, Maße und Drehung des Schlosses aus den Kartendaten (OpenStreetMap) */
export const CASTLE = { x: 651, z: -15356, len: 102, wid: 91, ang: 1.7005 };

/** Mauerhöhe ohne Sockel (m) */
const HEIGHT = 18;
/** Breite eines Fensterfelds (m) */
const BAY = 4.6;
/** So weit um das Schloss bleiben Häuser, Bäume und Wege weg (m) */
const CLEAR = 14;
/** Abstand der Prüfpunkte für den Zusammenstoß entlang der Flugbahn (m) */
const HIT_STEP = 4;
/** Ungefähre Größe eines Fluggeräts beim Zusammenstoß (m) */
const HIT_RADIUS = 2.5;

/**
 * Gebäudeteile in Schloss-Koordinaten: x entlang der Gartenfront (+ = Süden), z quer dazu
 * (+ = Westen, Gartenseite). Hauptflügel im Westen, zwei Seitenflügel um den Ehrenhof im Osten.
 */
interface Part {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Mauerhöhe über dem Sockel */
  h: number;
}
const PARTS: Part[] = [
  { x0: -51, x1: 51, z0: 21, z1: 43, h: HEIGHT }, // Hauptflügel (Gartenfront)
  { x0: -51, x1: -31, z0: -45.5, z1: 21, h: HEIGHT }, // Nordflügel
  { x0: 31, x1: 51, z0: -45.5, z1: 21, h: HEIGHT }, // Südflügel
  { x0: -17, x1: 17, z0: 20, z1: 45.5, h: HEIGHT + 2.5 }, // Mittelbau, steht etwas vor
];

/** Neues Schloss Herrenchiemsee auf der Herreninsel */
export class Castle {
  readonly group = new THREE.Group();
  readonly center = new THREE.Vector3(CASTLE.x, 0, CASTLE.z);
  /** Höhe, auf der die Mauern beginnen (m ü. NN) */
  readonly floor: number;
  private cos = Math.cos(CASTLE.ang);
  private sin = Math.sin(CASTLE.ang);
  private wallMat: THREE.MeshStandardMaterial;
  private p = new THREE.Vector3();

  constructor(private terrain: Terrain) {
    let min = Infinity;
    let max = -Infinity;
    for (let x = -CASTLE.len / 2; x <= CASTLE.len / 2 + 0.1; x += CASTLE.len / 8) {
      for (let z = -CASTLE.wid / 2; z <= CASTLE.wid / 2 + 0.1; z += CASTLE.wid / 8) {
        const h = terrain.heightAt(this.worldX(x, z), this.worldZ(x, z));
        min = Math.min(min, h);
        max = Math.max(max, h);
      }
    }
    this.floor = max + 0.4;
    this.center.y = this.floor;
    this.group.position.copy(this.center);
    this.group.rotation.y = -CASTLE.ang;

    const { map, light } = facadeTextures();
    this.wallMat = new THREE.MeshStandardMaterial({ map, emissiveMap: light, emissive: '#ffc873', emissiveIntensity: 0, roughness: 0.9 });
    this.group.add(new THREE.Mesh(wallGeometry(), this.wallMat));
    this.buildSolids(this.floor - min + 1);
    this.buildForecourt();
  }

  private worldX(x: number, z: number) {
    return CASTLE.x + x * this.cos - z * this.sin;
  }

  private worldZ(x: number, z: number) {
    return CASTLE.z + x * this.sin + z * this.cos;
  }

  /** Sockel, Gesimse, Dächer, Säulen und Figuren auf der Brüstung */
  private buildSolids(plinth: number) {
    const boxes: { x: number; y: number; z: number; sx: number; sy: number; sz: number; color: string }[] = [];
    const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: string) =>
      boxes.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, sx: x1 - x0, sy: y1 - y0, sz: z1 - z0, color });
    PARTS.forEach((p, i) => {
      // Der Mittelbau liegt mit Sockel und Dach etwas höher, damit nichts flimmert
      const e = i * 0.04;
      const top = p.h + e;
      box(p.x0 - 0.8, p.x1 + 0.8, -plinth, 0.6 + e, p.z0 - 0.8, p.z1 + 0.8, '#cfc5b0');
      box(p.x0 - 0.7, p.x1 + 0.7, p.h * 0.42 - 0.25 + e, p.h * 0.42 + 0.25 + e, p.z0 - 0.7, p.z1 + 0.7, '#efe6d2');
      box(p.x0 - 1, p.x1 + 1, top - 0.5, top + 0.3, p.z0 - 1, p.z1 + 1, '#efe6d2');
      box(p.x0 + 1.5, p.x1 - 1.5, top + 0.3, top + 1, p.z0 + 1.5, p.z1 - 1.5, '#7f8a8c');
      // Brüstung rundum
      for (const x of [p.x0, p.x1]) box(x - 0.35, x + 0.35, top + 0.3, top + 1.6, p.z0, p.z1, '#e6dcc6');
      for (const z of [p.z0, p.z1]) box(p.x0, p.x1, top + 0.3, top + 1.6, z - 0.35, z + 0.35, '#e6dcc6');
    });
    // Freitreppe zum Garten und zum Ehrenhof
    for (let s = 0; s < 4; s++) {
      box(-12, 12, -plinth, 0.6 - s * 0.35, 46.3, 47.5 + s * 1.2, '#cfc5b2');
      box(-8, 8, -plinth, 0.6 - s * 0.35, 18 - s * 1.2, 19.2, '#cfc5b2');
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const color = new THREE.Color();
    const solids = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.95 }), boxes.length);
    boxes.forEach((b, i) => {
      solids.setMatrixAt(i, m.compose(pos.set(b.x, b.y, b.z), q, scale.set(b.sx, b.sy, b.sz)));
      solids.setColorAt(i, color.set(b.color));
    });
    solids.computeBoundingSphere();
    this.group.add(solids);

    // Säulen vor dem Mittelbau und Figuren auf der Brüstung der Gartenfront
    const round: { x: number; y: number; z: number; r: number; h: number }[] = [];
    const y1 = HEIGHT * 0.42 + 0.3;
    for (let k = -3; k <= 3; k++) round.push({ x: k * BAY, y: y1, z: 46.1, r: 0.55, h: HEIGHT + 2 - y1 });
    for (let k = -3; k <= 3; k++) round.push({ x: k * BAY, y: HEIGHT + 4.1, z: 45.5, r: 0.5, h: 2.4 });
    for (let k = 4; k <= 10; k++) for (const s of [-1, 1]) round.push({ x: s * k * BAY, y: HEIGHT + 1.6, z: 43, r: 0.5, h: 2.4 });
    const cyl = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.75, 1, 1, 8).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: '#f2ead8', roughness: 0.9 }), round.length);
    round.forEach((c, i) => cyl.setMatrixAt(i, m.compose(pos.set(c.x, c.y, c.z), q, scale.set(c.r, c.h, c.r))));
    cyl.computeBoundingSphere();
    this.group.add(cyl);
  }

  /** Kiesfläche um das Schloss und Weg in den Garten, dem Gelände folgend */
  private buildForecourt() {
    const mat = drapeMaterial(new THREE.MeshStandardMaterial({ color: '#c9bd9f', roughness: 1 }), 0.3, 0.0012);
    const plane = (x0: number, x1: number, z0: number, z1: number) => {
      const geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0, Math.ceil((x1 - x0) / 8), Math.ceil((z1 - z0) / 8)).rotateX(-Math.PI / 2);
      geo.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
      const a = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < a.count; i++) a.setY(i, this.terrain.heightAt(this.worldX(a.getX(i), a.getZ(i)), this.worldZ(a.getX(i), a.getZ(i))) - this.floor + 0.3);
      geo.computeVertexNormals();
      this.group.add(new THREE.Mesh(geo, mat));
    };
    plane(-61, 61, -58, 62);
    // Weg zwischen den beiden Becken, bis kurz vor das nächste Wasser
    let end = 62;
    while (end < 260 && ![-9, 0, 9].some((x) => this.terrain.isWater(this.worldX(x, end + 10), this.worldZ(x, end + 10)))) end += 4;
    if (end > 70) plane(-7, 7, 62, end);
  }

  /** Hier keine Häuser, Bäume und Wege bauen */
  blocks(x: number, z: number): boolean {
    const l = this.toLocal(this.p.set(x, 0, z));
    return Math.abs(l.x) < CASTLE.len / 2 + CLEAR && Math.abs(l.z) < CASTLE.wid / 2 + CLEAR;
  }

  /** Weltpunkt in Schloss-Koordinaten (Höhe über dem Sockel); überschreibt p */
  private toLocal(p: THREE.Vector3) {
    const dx = p.x - CASTLE.x;
    const dz = p.z - CASTLE.z;
    return p.set(dx * this.cos + dz * this.sin, p.y - this.floor, -dx * this.sin + dz * this.cos);
  }

  /** Führt der Weg von a nach b in die Mauern? (Der Ehrenhof ist frei) */
  collides(a: THREE.Vector3, b: THREE.Vector3): boolean {
    if (Math.hypot(b.x - CASTLE.x, b.z - CASTLE.z) > 200 || Math.min(a.y, b.y) > this.floor + HEIGHT + 10) return false;
    const n = Math.max(1, Math.ceil(a.distanceTo(b) / HIT_STEP));
    for (let i = 1; i <= n; i++) {
      const l = this.toLocal(this.p.lerpVectors(a, b, i / n));
      for (const p of PARTS) {
        if (l.y < p.h + 1.6 + HIT_RADIUS * 0.4 && l.x > p.x0 - HIT_RADIUS && l.x < p.x1 + HIT_RADIUS && l.z > p.z0 - HIT_RADIUS && l.z < p.z1 + HIT_RADIUS) return true;
      }
    }
    return false;
  }

  /** Ab der Dämmerung leuchten die Fenster, und die Fassade wird angestrahlt */
  setNight(night: number) {
    this.wallMat.emissiveIntensity = THREE.MathUtils.smoothstep(night, 0, 0.12);
  }
}

/** Alle Außenwände als eine Geometrie; ein Fensterfeld der Textur je BAY Meter */
function wallGeometry() {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const quad = (ax: number, az: number, bx: number, bz: number, h: number) => {
    const len = Math.hypot(bx - ax, bz - az);
    const u = Math.max(1, Math.round(len / BAY));
    const nx = -(bz - az) / len;
    const nz = (bx - ax) / len;
    pos.push(ax, 0, az, bx, 0, bz, bx, h, bz, ax, 0, az, bx, h, bz, ax, h, az);
    uv.push(0, 0, u, 0, u, 1, 0, 0, u, 1, 0, 1);
    for (let i = 0; i < 6; i++) nor.push(nx, 0, nz);
  };
  for (const { x0, x1, z0, z1, h } of PARTS) {
    quad(x0, z1, x1, z1, h);
    quad(x1, z1, x1, z0, h);
    quad(x1, z0, x0, z0, h);
    quad(x0, z0, x0, z1, h);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return geo;
}

/** Ein Fensterfeld der Fassade: Farbe und (für die Nacht) leuchtende Scheiben */
function facadeTextures() {
  const W = 64;
  const H = 256;
  const make = (paint: (g: CanvasRenderingContext2D) => void) => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    paint(canvas.getContext('2d')!);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    return tex;
  };
  /** Fenster: x-Mitte, Unterkante, Breite, Höhe (von oben gezählt), mit oder ohne Rundbogen */
  const WINDOWS = [
    { top: 172, w: 26, h: 64, arch: true }, // Erdgeschoss
    { top: 58, w: 28, h: 78, arch: true }, // Prunkgeschoss
    { top: 20, w: 22, h: 16, arch: false }, // Attika
  ];
  const shape = (g: CanvasRenderingContext2D, w: (typeof WINDOWS)[number], grow: number) => {
    const x = W / 2 - w.w / 2 - grow;
    const width = w.w + grow * 2;
    const r = w.arch ? width / 2 : 0;
    g.beginPath();
    g.moveTo(x, w.top + w.h + grow);
    g.lineTo(x, w.top - grow + r);
    if (w.arch) g.arc(W / 2, w.top - grow + r, r, Math.PI, 0);
    else g.lineTo(x + width, w.top - grow);
    g.lineTo(x + width, w.top + w.h + grow);
    g.closePath();
    g.fill();
  };
  const map = make((g) => {
    g.fillStyle = '#e9dfc8';
    g.fillRect(0, 0, W, H);
    // Quaderfugen im Erdgeschoss, Pilaster zwischen den Feldern darüber
    g.fillStyle = '#d3c7ad';
    for (let y = 156; y < H; y += 12) g.fillRect(0, y, W, 2);
    g.fillStyle = '#f5eedd';
    g.fillRect(0, 44, 7, 102);
    g.fillRect(W - 7, 44, 7, 102);
    g.fillStyle = '#cbbfa5';
    g.fillRect(7, 44, 1.5, 102);
    g.fillRect(W - 8.5, 44, 1.5, 102);
    for (const w of WINDOWS) {
      g.fillStyle = '#f7f1e2';
      shape(g, w, 3);
      g.fillStyle = '#3a4856';
      shape(g, w, 0);
      g.fillStyle = '#d9d2c2'; // Sprossen
      g.fillRect(W / 2 - 1, w.top, 2, w.h);
      if (w.arch) for (let y = w.top + 22; y < w.top + w.h; y += 18) g.fillRect(W / 2 - w.w / 2, y, w.w, 1.5);
    }
  });
  const light = make((g) => {
    // Fassadenbeleuchtung von unten: nach oben schwächer
    const wash = g.createLinearGradient(0, H, 0, 0);
    wash.addColorStop(0, '#8c8c8c');
    wash.addColorStop(1, '#4c4c4c');
    g.fillStyle = wash;
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#fff';
    for (const w of WINDOWS) if (w.arch) shape(g, w, 0);
    g.fillStyle = '#555';
    for (const w of WINDOWS) if (w.arch) g.fillRect(W / 2 - 1, w.top, 2, w.h);
  });
  return { map, light };
}
