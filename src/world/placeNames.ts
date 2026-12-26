import * as THREE from 'three';
import type { Terrain } from './terrain';
import type { Airfield } from './airfield';
import { geoToWorld } from './places';
import { CASTLE } from './castle';

// Echte Orte, Inseln und Gipfel aus OpenStreetMap; angezeigt wird der nächstgelegene
const PLACE_RADIUS: Record<string, number> = { town: 1500, village: 1000, hamlet: 350, island: 600, islet: 250, peak: 700 };

/** Name des Ortes, über dem man gerade fliegt */
export class PlaceNames {
  private places: { name: string; pos: THREE.Vector2; radius: number }[];
  private here = new THREE.Vector2();

  constructor(private terrain: Terrain, airfield: Airfield) {
    this.places = [
      { name: 'Flugplatz Unterwössen', pos: new THREE.Vector2(airfield.center.x, airfield.center.z), radius: 500 },
      { name: 'Schloss Herrenchiemsee', pos: new THREE.Vector2(CASTLE.x, CASTLE.z), radius: 250 },
      ...(terrain.features.places ?? []).map((p) => ({
        name: p.kind === 'peak' && p.ele ? `${p.name} (${p.ele} m)` : p.name,
        pos: new THREE.Vector2(p.x, p.z),
        radius: PLACE_RADIUS[p.kind] ?? 500,
      })),
    ];
    if (!terrain.features.places) this.places.push({ name: 'Schleching', pos: geoToWorld(terrain, 47.7225, 12.3936), radius: 1200 });
  }

  at(x: number, z: number): string {
    const here = this.here.set(x, z);
    const home = this.places[0];
    if (home.pos.distanceTo(here) < home.radius) return home.name;
    let best = '';
    let bestScore = 1;
    for (const p of this.places) {
      const score = p.pos.distanceTo(here) / p.radius;
      if (score < bestScore) {
        bestScore = score;
        best = p.name;
      }
    }
    return best || this.terrain.lakeName(x, z);
  }
}
