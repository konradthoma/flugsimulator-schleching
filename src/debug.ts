import * as THREE from 'three';
import type { Session } from './core/session';

/** Zum Testen in der Browser-Konsole: window.game */
export function exposeForTesting(s: Session) {
  const w = s.world;
  (window as unknown as Record<string, unknown>).game = {
    camera: s.view.camera,
    session: s,
    world: w,
    renderer: s.view.renderer,
    THREE,
    scene: w.scene,
    terrain: w.terrain,
    scenery: w.scenery,
    coins: w.coins,
    race: w.race,
    traffic: w.traffic,
    save: s.save,
    airfield: w.airfield,
    missions: w.missions,
    volcano: w.volcano,
    airmass: w.airmass,
    launch: w.launch,
    fire: w.fire,
    sky: w.sky,
    cockpit: s.cockpit,
    infil: w.infil,
    invasion: w.invasion,
    /** Simulation vorspulen: Sekunden Spielzeit in 1/60-s-Schritten */
    advance: (seconds: number, keys: string[] = []) => s.advance(seconds, keys),
    /** Aktionstaste auslösen */
    action: () => s.action(),
    get hour() {
      return s.hour;
    },
    set hour(h: number) {
      s.setHour(h);
    },
    get vehicle() {
      return s.vehicle;
    },
    get model() {
      return s.model;
    },
    get state() {
      return s.state;
    },
    get stats() {
      return s.stats;
    },
  };
}
