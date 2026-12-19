import * as THREE from 'three';
import { LAND, Terrain } from './terrain';
import { Airfield } from './airfield';
import { seededRandom } from '../util/noise';

/** Runder, weicher Lichtpunkt als Textur */
export function glowTexture(inner = 'rgba(255,255,255,1)', mid = 'rgba(255,255,255,0.35)') {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.25, mid);
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Lichter für die Nacht: Fenster und Straßenlaternen in den Orten,
 * Randbefeuerung der Landebahn und Positionslichter am eigenen Fluggerät.
 */
export class NightLights {
  readonly group = new THREE.Group();
  private townMat: THREE.PointsMaterial;
  private runwayMat: THREE.PointsMaterial;
  private navGroup = new THREE.Group();
  private strobe: THREE.Sprite;
  private navMats: THREE.SpriteMaterial[] = [];
  private t = 0;

  constructor(terrain: Terrain, airfield: Airfield) {
    const tex = glowTexture();
    const rand = seededRandom(77);
    const pos: number[] = [];
    const col: number[] = [];
    const warm = [new THREE.Color('#ffd28a'), new THREE.Color('#ffbf6b'), new THREE.Color('#fff1c9'), new THREE.Color('#ffe2a8')];
    const sizes: Record<string, [number, number]> = { town: [1600, 900], village: [800, 260], hamlet: [300, 40] };
    for (const p of terrain.features.places ?? []) {
      const s = sizes[p.kind];
      if (!s) continue;
      const [radius, count] = s;
      let placed = 0;
      for (let tries = 0; tries < count * 6 && placed < count; tries++) {
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * radius;
        const x = p.x + Math.cos(a) * r;
        const z = p.z + Math.sin(a) * r;
        const land = terrain.landAt(x, z);
        const builtUp = land === LAND.settlement || land === LAND.industrial || (p.kind === 'hamlet' && land !== LAND.water);
        if (!builtUp) continue;
        pos.push(x, terrain.heightAt(x, z) + 4 + rand() * 5, z);
        const c = warm[Math.floor(rand() * warm.length)];
        col.push(c.r, c.g, c.b);
        placed++;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.townMat = new THREE.PointsMaterial({ size: 9, map: tex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    this.group.add(new THREE.Points(geo, this.townMat));

    // Landebahn: weiße Randfeuer, grün am Anfang, rot am Ende
    const rPos: number[] = [];
    const rCol: number[] = [];
    const white = new THREE.Color('#fff8e0');
    const green = new THREE.Color('#3dff6a');
    const red = new THREE.Color('#ff3b2e');
    const push = (along: number, across: number, c: THREE.Color) => {
      const p = airfield.center.clone().addScaledVector(airfield.dir, along).addScaledVector(airfield.side, across);
      rPos.push(p.x, terrain.heightAt(p.x, p.z) + 1, p.z);
      rCol.push(c.r, c.g, c.b);
    };
    const half = airfield.length / 2;
    for (let a = -half; a <= half + 1; a += 50) for (const s of [-1, 1]) push(a, s * (airfield.width / 2 + 2), white);
    for (let w = -airfield.width / 2; w <= airfield.width / 2; w += 5) {
      push(-half - 3, w, green);
      push(half + 3, w, red);
    }
    const rGeo = new THREE.BufferGeometry();
    rGeo.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
    rGeo.setAttribute('color', new THREE.Float32BufferAttribute(rCol, 3));
    this.runwayMat = new THREE.PointsMaterial({ size: 5, map: tex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    this.group.add(new THREE.Points(rGeo, this.runwayMat));

    // Positionslichter: links rot, rechts grün, hinten weißer Blitz
    const sprite = (color: string, scale: number) => {
      const m = new THREE.SpriteMaterial({ map: tex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
      this.navMats.push(m);
      const s = new THREE.Sprite(m);
      s.scale.setScalar(scale);
      this.navGroup.add(s);
      return s;
    };
    sprite('#ff2a1f', 2.2).name = 'left';
    sprite('#2bff5c', 2.2).name = 'right';
    this.strobe = sprite('#ffffff', 3.5);
    this.strobe.name = 'tail';
  }

  /** Positionslichter an ein Fluggerät hängen (Spannweite ungefähr = size). */
  attach(model: THREE.Object3D, size: number) {
    model.add(this.navGroup);
    const half = size * 0.48;
    for (const s of this.navGroup.children) {
      if (s.name === 'left') s.position.set(-half, 0.3, 0);
      else if (s.name === 'right') s.position.set(half, 0.3, 0);
      else s.position.set(0, 1.4, size * 0.42);
    }
  }

  update(dt: number, night: number) {
    this.t += dt;
    const on = THREE.MathUtils.smoothstep(night, 0.05, 0.6);
    this.group.visible = on > 0.01;
    this.townMat.opacity = on;
    this.runwayMat.opacity = on;
    // Positionslichter auch in der Dämmerung und im Nebel sichtbar
    const nav = Math.max(on, 0.35);
    this.navMats.forEach((m) => (m.opacity = nav));
    this.strobe.visible = this.t % 1.2 < 0.08;
  }
}
