/**
 * Lage-Daten der feindlichen Basis (erfunden) für „Operation Nachtfalke“: alles, was wo steht.
 * Geplant in eigenen Koordinaten: u entlang der Startbahn (Richtung Heimat), v quer dazu (m).
 * Hier stehen nur Zahlen; gebaut wird in build.ts, abgefragt in enemybase.ts.
 */

/** Mitte und Richtung der Startbahn (ebener Platz, mit dem Gelände geprüft) */
export const CENTER = { x: -8700, z: -23900 };
export const DIR_DEG = 150;
export const RUNWAY = { length: 1200, width: 40 };

/** Rollwege, Vorfeld, Wartefläche der Alarmrotte, Platz vor den Schutzbauten, Zufahrt zum Tor (u0, u1, v0, v1) */
export const PAVED: [number, number, number, number][] = [
  [-470, -440, 20, 95],
  [170, 200, 20, 95],
  [-320, 230, 95, 160],
  [-600, -500, -25, 20],
  [-280, 40, 160, 186],
  [270, 290, 160, 370],
];

/** Zaun (Rechteck) */
export const FENCE = { u0: -720, u1: 720, v0: -90, v1: 330 };
export const FENCE_HEIGHT = 3;
/** Tor auf der Seite v1 (u-Bereich) */
export const GATE = { side: 'v1' as const, from: 272, to: 288 };
/** Mögliche Löcher im Zaun: jede Mission ist eines davon offen (Seite und Mitte) */
export const HOLES: { side: 'v0' | 'u0'; at: number }[] = [
  { side: 'v0', at: -259 },
  { side: 'v0', at: 255 },
  { side: 'u0', at: 150 },
];
export const HOLE_W = 6;

/** Startbereite MiG-29 (Alarmrotte) und abgestellte Jets (u, v, Drehung) */
export const MIG = { u: -555, v: 0 };
export const PARKED_JETS: [number, number, number][] = [
  [-160, 128, Math.PI / 2],
  [60, 128, Math.PI / 2],
];

/** Gebäude */
export const SHELTERS = { us: [-220, -120, -20], v: 205, halfWidth: 13, halfDepth: 18, height: 7.5 };
export const CONTROL_TOWER = { u: 150, v: 205, size: 9, height: 13 };
export const BARRACKS: [number, number][] = [
  [240, 240],
  [300, 240],
  [240, 285],
  [300, 285],
];
export const WORKSHOP = { u: 380, v: 185, lu: 34, lv: 24, height: 9 };
export const GUARDHOUSE = { u: 300, v: FENCE.v1 - 8, lu: 6, lv: 5, height: 3.2 };
export const FUEL_TANKS = { us: [-395, -365], v: 240, radius: 7, height: 8 };
/** Lastwagen (u, v, Drehung) und Kisten (u, v) als Deckung */
export const TRUCKS: [number, number, number][] = [
  [-90, 150, 0],
  [120, 170, 0.6],
  [-470, 40, 1.2],
  [-300, 260, 0.2],
];
export const CRATES: [number, number][] = [
  [-520, 70],
  [-430, 120],
  [-250, 60],
  [-600, -60],
  [-330, -60],
];

/** Wachtürme mit Suchscheinwerfer (u, v, Startwinkel des Absuchens) */
export const WATCHTOWERS: [number, number, number][] = [
  [-700, -72, 0],
  [-700, 312, 1.5],
  [690, -72, 3],
  [690, 312, 4.5],
  [-60, -72, 2.2],
];
export const WATCHTOWER_HEIGHT = 8;

/**
 * Flutlicht-Masten (u, v, Radius des Lichtkreises).
 * So gestellt, dass von jedem Loch ein dunkler Weg zur MiG bleibt (Prüfung: tools/check-dark-paths.js).
 */
export const FLOODLIGHTS: [number, number, number][] = [
  [-300, 92, 34],
  [-60, 92, 34],
  [200, 92, 34],
  [-120, 250, 30],
  [270, 262, 32],
  [285, 318, 22],
  [-380, 212, 24],
  [-505, 38, 22],
];

/**
 * Wachen: Weg (Punkte in u/v; ein Punkt = Posten), Blickrichtungen eines Postens (als u/v-Richtung)
 * und an welcher Stelle des Wegs sie beginnen. Die Turmwachen kommen aus WATCHTOWERS dazu.
 */
export interface GuardPost {
  name: string;
  route: [number, number][];
  /** Posten: schaut abwechselnd in diese Richtungen (Grundrichtung u/v, dann Abweichungen in rad) */
  look?: { du: number; dv: number; spread: number };
  start?: number;
}
export const GUARD_POSTS: GuardPost[] = [
  { name: 'Torwache', route: [[283, 316]], look: { du: 0, dv: 1, spread: 0.8 } },
  { name: 'Unterkünfte', route: [[265, 305], [335, 305], [335, 222], [212, 222], [212, 305]], start: 2 },
  { name: 'Vorfeld', route: [[-320, 88], [232, 88], [232, 168], [-320, 168]], start: 1 },
  { name: 'Schutzbauten', route: [[-262, 180], [22, 180], [22, 236], [-262, 236]], start: 3 },
  { name: 'Alarmrotte', route: [[-612, 30], [-498, 30], [-498, -30], [-612, -30]], start: 1 },
  { name: 'Zaun Nord', route: [[420, -74], [-650, -74]], start: 0 },
  { name: 'Tanklager', route: [[-382, 214]], look: { du: -1, dv: -1, spread: 1.1 } },
];
