/** Speichert den Spielstand im Browser (bleibt auch nach dem Schließen erhalten). */
import type { WeatherKind } from '../world/weather';
import type { LaunchKind } from './launch';

export type GameMode = 'coins' | 'race' | 'missions' | 'free' | 'volcano';

export interface Settings {
  /** Andere Flugzeuge, denen man ausweichen muss */
  traffic: boolean;
  /** Lichtsäulen über den Münzgruppen */
  beacons: boolean;
  /** Pfeil zur nächsten Münze bzw. zum nächsten Ziel */
  pointer: boolean;
  /** Töne */
  sound: boolean;
  /** Motorgeräusch */
  engine: boolean;
  /** Alte Einstellung "Abendstimmung" (jetzt über die Uhrzeit) */
  evening: boolean;
  /** Böiger Wind */
  wind: boolean;
}

export interface ScoreEntry {
  value: number; // Punkte bzw. Sekunden
  vehicle: string; // Name des Fluggeräts
  date: string; // TT.MM.JJJJ
}

export interface SaveData {
  /** Punkte, mit denen man im Hangar einkaufen kann */
  coins: number;
  /** Zuletzt gewähltes Fluggerät */
  plane: string;
  /** Zuletzt gewählter Spielmodus */
  mode: GameMode;
  /** Zuletzt gewählte Mission */
  mission: string;
  /** Beste Punktzahl in einem einzigen Münzflug */
  bestFlight: number;
  /** Bestzeit im Ringrennen je Fluggerät (Sekunden) */
  bestTimes: Record<string, number>;
  /** Gekaufte Fluggeräte */
  owned: string[];
  /** Gekaufte Extras: true = eingeschaltet */
  upgrades: Record<string, boolean>;
  /** Bestzeit je geschaffter Mission (Sekunden) */
  missions: Record<string, number>;
  /** Bester Flug am Vulkan (Punkte) */
  bestVolcano: number;
  /** Bestenlisten (die besten 5) */
  highscores: { coins: ScoreEntry[]; race: ScoreEntry[]; volcano: ScoreEntry[] };
  settings: Settings;
  /** Zeitraffer (1, 1.5, 2 oder 3) */
  timeScale: number;
  /** Wetter */
  weather: WeatherKind;
  /** Uhrzeit beim Start (Stunden, z. B. 13.5) */
  hour: number;
  /** Läuft die Uhr während des Flugs weiter? */
  clockRuns: boolean;
  /** Startart für das Segelflugzeug */
  launch: LaunchKind;
}

const KEY = 'flugsim-schleching-save';
const DEFAULT_SETTINGS: Settings = { traffic: true, beacons: true, pointer: true, sound: true, engine: true, evening: false, wind: false };

function defaults(): SaveData {
  return {
    coins: 0,
    plane: 'piccolo',
    mode: 'coins',
    mission: 'landung',
    bestFlight: 0,
    bestTimes: {},
    owned: ['piccolo'],
    upgrades: {},
    missions: {},
    bestVolcano: 0,
    highscores: { coins: [], race: [], volcano: [] },
    settings: { ...DEFAULT_SETTINGS },
    timeScale: 1,
    weather: 'cumulus',
    hour: 13,
    clockRuns: false,
    launch: 'winch',
  };
}

export function loadSave(): SaveData {
  const base = defaults();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const data = JSON.parse(raw);
      const save: SaveData = {
        ...base,
        ...data,
        settings: { ...DEFAULT_SETTINGS, ...data.settings },
        bestTimes: { ...data.bestTimes },
        upgrades: { ...data.upgrades },
        missions: { ...data.missions },
        highscores: { coins: data.highscores?.coins ?? [], race: data.highscores?.race ?? [], volcano: data.highscores?.volcano ?? [] },
      };
      // früher gab es nur "Abendstimmung"
      if (data.hour === undefined && data.settings?.evening) save.hour = 19.8;
      // Spielstand von vor dem Hangar: das zuletzt geflogene Flugzeug darf man behalten
      if (!Array.isArray(data.owned)) save.owned = [...new Set(['piccolo', save.plane])];
      if (!save.owned.includes(save.plane)) save.plane = 'piccolo';
      return save;
    }
  } catch {
    // privater Modus o. ä.: dann eben ohne Speichern
  }
  return base;
}

export function writeSave(data: SaveData) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    // ignorieren
  }
}

export function resetSave(): SaveData {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignorieren
  }
  return defaults();
}

/**
 * Trägt ein Ergebnis in eine Bestenliste ein.
 * Gibt den Platz zurück (1 = bester) oder 0, wenn es nicht für die Liste reicht.
 */
export function addHighscore(list: ScoreEntry[], value: number, vehicle: string, lowerIsBetter: boolean): number {
  const d = new Date();
  const date = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
  const entry = { value, vehicle, date };
  list.push(entry);
  list.sort((a, b) => (lowerIsBetter ? a.value - b.value : b.value - a.value));
  list.splice(5);
  return list.indexOf(entry) + 1;
}

/** Zeit als "1:05.3" */
export function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}
