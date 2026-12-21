import * as THREE from 'three';
import { Terrain } from '../world/terrain';
import { drapeMaterial } from '../world/mapfeatures';

const SEGMENTS = 64;
const POOL = 6;
/** So lange (s) ist ein Ring zu sehen */
const LIFE = 0.7;
const QUIET = new THREE.Color('#e8eef5');
const HEARD = new THREE.Color('#ffd23a');

interface Ring {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  age: number;
}

/**
 * Geräuschringe: Bei jedem Schritt erscheint kurz ein dünner Kreis am Boden, so groß wie die
 * Entfernung, aus der die Wachen einen hören. Gelb, wenn gerade eine Wache etwas gehört hat.
 */
export class NoiseRings {
  readonly group = new THREE.Group();
  private rings: Ring[] = [];
  private next = 0;

  constructor(private terrain: Terrain) {
    for (let i = 0; i < POOL; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEGMENTS + 1) * 2 * 3), 3));
      const idx: number[] = [];
      for (let s = 0; s < SEGMENTS; s++) {
        const k = s * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
      geo.setIndex(idx);
      const mat = drapeMaterial(
        new THREE.MeshBasicMaterial({ color: QUIET, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
        0.8,
        0.002,
      ) as THREE.MeshBasicMaterial;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.rings.push({ mesh, age: LIFE });
    }
  }

  /** Neuen Ring um einen Punkt am Boden zeigen (radius = Hörweite in m) */
  spawn(at: THREE.Vector3, radius: number, heard: boolean) {
    const ring = this.rings[this.next];
    this.next = (this.next + 1) % POOL;
    const { mesh } = ring;
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const cy = this.terrain.heightAt(at.x, at.z);
    const width = Math.max(0.25, radius * 0.025);
    for (let s = 0; s <= SEGMENTS; s++) {
      const a = (s / SEGMENTS) * Math.PI * 2;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      const y = this.terrain.heightAt(at.x + c * radius, at.z + sn * radius) - cy + 0.3;
      const o = s * 6;
      arr[o] = c * (radius - width);
      arr[o + 1] = y;
      arr[o + 2] = sn * (radius - width);
      arr[o + 3] = c * radius;
      arr[o + 4] = y;
      arr[o + 5] = sn * radius;
    }
    pos.needsUpdate = true;
    mesh.position.set(at.x, cy, at.z);
    mesh.material.color.copy(heard ? HEARD : QUIET);
    mesh.visible = true;
    ring.age = 0;
  }

  update(dt: number) {
    for (const r of this.rings) {
      if (r.age >= LIFE) continue;
      r.age += dt;
      const f = Math.min(1, r.age / LIFE);
      // wächst kurz auf und verblasst
      const grow = 0.82 + 0.18 * Math.min(1, f * 3);
      r.mesh.scale.set(grow, 1, grow);
      r.mesh.material.opacity = 0.75 * (1 - f * f);
      if (r.age >= LIFE) r.mesh.visible = false;
    }
  }

  clear() {
    for (const r of this.rings) {
      r.age = LIFE;
      r.mesh.visible = false;
    }
  }
}
