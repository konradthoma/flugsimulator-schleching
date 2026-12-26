import type * as THREE from 'three';
import type { World } from '../core/world';
import type { WeatherKind } from '../world/weather';
import type { SaveData } from '../game/save';
import type { Mission } from '../game/missions';
import type { Hud } from '../ui/hud';
import type { Messages } from '../ui/messages';
import type { Sound } from '../game/sound';
import type { TouchControls } from '../ui/touch';
import type { OpsHud } from '../ui/opsHud';
import type { CombatHud } from '../ui/combatHud';
import type { VehicleStats } from '../vehicles';
import type { VehiclePhysics } from '../vehicles/vehicle';

export type FlightState = 'menu' | 'flying' | 'crashed' | 'finished';

/** Was eine Spielart vom laufenden Spiel sehen und anstoßen darf */
export interface ModeCtx {
  readonly world: World;
  readonly save: SaveData;
  readonly hud: Hud;
  readonly msgs: Messages;
  readonly sound: Sound;
  readonly touch: TouchControls;
  readonly ops: OpsHud;
  readonly combat: CombatHud;
  /** Kamera (für Hinweise am Bildrand) */
  readonly camera: THREE.PerspectiveCamera;
  readonly vehicle: VehiclePhysics;
  readonly stats: VehicleStats;
  readonly state: FlightState;
  readonly paused: boolean;
  readonly mission: Mission | null;
  /** tatsächliche Bewegung (mit Wind) */
  readonly velocity: THREE.Vector3;
  /** Position vor diesem Simulationsschritt */
  readonly prevPos: THREE.Vector3;
  /** Startgeschwindigkeit in der Luft für dieses Fluggerät */
  readonly airSpeed: number;
  /** Abwurftaste in diesem Bild gedrückt? (wird dabei verbraucht) */
  takeDrop(): boolean;
  /** Feuertaste wird gehalten (Leertaste, F oder Aktionsknopf am Handy) */
  readonly fireHeld: boolean;
  /** Aktionstaste in diesem Bild gedrückt? (wird dabei verbraucht) */
  takeAction(): boolean;
  /** Großzeile, Unterzeile und Zielpfeil oben in der Mitte */
  top(big: string, small: string, target?: THREE.Vector3): void;
  crash(reason: string): void;
  /** Flug ist vorbei (geschafft oder gescheitert); man kann noch weiterfliegen */
  finish(): void;
  /** „Leertaste: neuer Flug …“ */
  againText(): string;
  /** Mission geschafft: Punkte, Bestzeit und Meldung */
  missionDone(m: Mission, time: number, extra?: string): void;
  missionFail(reason: string): void;
  /** Auf dem Boden abstellen */
  placeOnGround(p: THREE.Vector3, heading: number): void;
  /** Segelflugzeug an Winde oder Schleppflugzeug hängen */
  gliderStart(): void;
  /** Anderes (gestelltes) Fluggerät übernehmen, z. B. nach dem Einsteigen in die MiG */
  swapVehicle(stats: VehicleStats, pos: THREE.Vector3, heading: number): void;
  /** Kulisse nach dem Start neu bauen (z. B. Bäume auf der Lava) */
  rebuildScenery(): void;
}

export type ModeId = 'coins' | 'race' | 'free' | 'volcano' | 'mission' | 'fire' | 'nachtfalke' | 'laserTrial' | 'invasion';

/** Eine Spielart: Münzen, Rennen, Freiflug, Vulkan, Missionen … */
export interface GameMode {
  readonly id: ModeId;
  /** Gestelltes Fluggerät (ohne Extras aus dem Hangar) */
  forcedVehicle?(): VehicleStats;
  /** Feste Uhrzeit; die Uhr steht dann still */
  readonly fixedHour?: number;
  /** Festes Wetter (sonst das aus dem Menü) */
  readonly fixedWeather?: WeatherKind;
  /** Einsatz-Anzeigen statt normaler Steuerungshilfe */
  readonly ops?: boolean;
  /** Laser an Bord: die Leertaste feuert und startet erst nach dem Ende neu */
  readonly fires?: boolean;
  /** Kein übriger Flugverkehr (die Einstellung des Spielers bleibt) */
  readonly noTraffic?: boolean;
  /** Kein Hinweis zum Abheben am Start */
  readonly noStartHint?: boolean;
  /** Fluggerät hinstellen, Ziele vorbereiten (bei jedem Start) */
  begin(ctx: ModeCtx): void;
  /** Eine andere Spielart beginnt: eigene Teile ausblenden und anhalten */
  end?(ctx: ModeCtx): void;
  /** Das Menü geht auf: laufende Teile anhalten */
  leave?(ctx: ModeCtx): void;
  /** Gleich nach der Fahrzeug-Physik, auch nach einem Absturz */
  afterPhysics?(ctx: ModeCtx, dt: number): void;
  /** Spiellogik und obere Anzeige (nur solange nicht abgestürzt) */
  update(ctx: ModeCtx, dt: number, agl: number): void;
  /** Warnung mit Vorrang vor dem Verkehr */
  warning?(): string | null;
  /** Nach einer Landung */
  landed?(ctx: ModeCtx): void;
  /** Jedes Bild, auch in Pause und Menü (Anzeigen, Knöpfe, Sirene) */
  frame?(ctx: ModeCtx): void;
  /** Jedes Bild, nachdem die Kamera steht (Anzeigen, die an Punkten der Welt hängen) */
  overlay?(ctx: ModeCtx): void;
  /** Spielzeit läuft (nicht in der Pause) */
  tick?(dt: number): void;
  /** Mittlere Zeilen der Absturzmeldung (null = keine) – trägt bei Bedarf auch Punkte ein */
  crashLines(ctx: ModeCtx, wasFinished: boolean): string | null;
  /** Punkte in Rekord und Bestenliste eintragen (genau einmal pro Flug) */
  recordFlight?(ctx: ModeCtx): { record: boolean; place: number };
  /** B-Taste (Löschwasser) anbieten */
  canDrop?(stats: VehicleStats): boolean;
  /** Gas gesperrt (z. B. beim Anlassen) */
  throttleLocked?(ctx: ModeCtx): boolean;
  /** Triebwerk läuft gerade erst an (0…1), sonst null */
  spool?(): number | null;
  /** Gebietsgrenze gilt gerade nicht */
  boundaryExempt?(): boolean;
  /** Wassertank fürs Cockpit (0…1) */
  tank?(): number | null;
}
