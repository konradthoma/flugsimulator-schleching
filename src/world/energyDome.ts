import * as THREE from 'three';

const RADIUS = 108;
const SEGMENTS = 36;
const ROWS = 24;

/**
 * Grüne Energiekuppel der Außerirdischen über dem Schloss. Sie wächst vom Boden nach oben zu
 * und zeigt damit schon aus der Ferne, wie viel Zeit noch bleibt.
 */
export class EnergyDome {
  readonly group = new THREE.Group();
  private shell: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private grid: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private rim: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private t = 0;
  private growth = 0;
  private closed = false;

  constructor(center: THREE.Vector3) {
    this.group.position.copy(center);
    const look = { color: '#4dff8a', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false } as const;
    // Dreiecke und Linien von unten nach oben, damit man einfach die ersten Reihen zeichnen kann
    const pos: number[] = [];
    const idx: number[] = [];
    const lines: number[] = [];
    for (let r = 0; r <= ROWS; r++) {
      const a = (r / ROWS) * (Math.PI / 2);
      for (let s = 0; s < SEGMENTS; s++) {
        const b = (s / SEGMENTS) * Math.PI * 2;
        pos.push(Math.cos(a) * Math.cos(b) * RADIUS, Math.sin(a) * RADIUS, Math.cos(a) * Math.sin(b) * RADIUS);
      }
    }
    for (let r = 0; r < ROWS; r++)
      for (let s = 0; s < SEGMENTS; s++) {
        const n = (s + 1) % SEGMENTS;
        const [a, b, c, d] = [r * SEGMENTS + s, r * SEGMENTS + n, (r + 1) * SEGMENTS + s, (r + 1) * SEGMENTS + n];
        idx.push(a, c, b, b, c, d);
        // je Feld gleich viele Linien (die Anzahl je Reihe muss gleich sein): senkrecht, waagerecht
        lines.push(s % 3 === 0 ? a : c, c, r % 4 === 3 ? c : d, d);
      }
    const points = new THREE.Float32BufferAttribute(pos, 3);
    const shellGeo = new THREE.BufferGeometry().setAttribute('position', points).setIndex(idx);
    const gridGeo = new THREE.BufferGeometry().setAttribute('position', points).setIndex(lines);
    this.shell = new THREE.Mesh(shellGeo, new THREE.MeshBasicMaterial({ ...look, opacity: 0.12, side: THREE.DoubleSide }));
    this.grid = new THREE.LineSegments(gridGeo, new THREE.LineBasicMaterial({ ...look, opacity: 0.4 }));
    this.rim = new THREE.Mesh(new THREE.TorusGeometry(RADIUS, 1.4, 6, 48).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ ...look, opacity: 0.8 }));
    this.group.add(this.shell, this.grid, this.rim);
    this.group.visible = false;
  }

  /** 0 = nichts, 1 = geschlossen */
  set(growth: number) {
    this.growth = THREE.MathUtils.clamp(growth, 0, 1);
    this.closed = this.growth >= 1;
    this.group.visible = this.growth > 0;
    const rows = Math.max(1, Math.ceil(this.growth * ROWS));
    this.shell.geometry.setDrawRange(0, rows * SEGMENTS * 6);
    this.grid.geometry.setDrawRange(0, rows * SEGMENTS * 4);
    const a = (rows / ROWS) * (Math.PI / 2);
    this.rim.position.y = Math.sin(a) * RADIUS;
    this.rim.scale.setScalar(Math.max(0.001, Math.cos(a)));
    this.rim.visible = !this.closed;
  }

  update(dt: number) {
    if (!this.group.visible) return;
    this.t += dt;
    const pulse = 0.5 + 0.5 * Math.sin(this.t * (this.closed ? 6 : 2.5));
    this.shell.material.opacity = (this.closed ? 0.24 : 0.09) + pulse * 0.07;
    this.grid.material.opacity = (this.closed ? 0.6 : 0.28) + pulse * 0.2;
    this.rim.material.opacity = 0.55 + pulse * 0.4;
  }
}
