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

// ---------- Prüfen beim Laden: ein kaputter oder veränderter Spielstand darf nichts kaputt machen ----------

const num = (v: unknown, fallback: number, min = -Infinity, max = Infinity) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const str = (v: unknown, fallback: string, max = 40) => (typeof v === 'string' && v.length <= max ? v : fallback);
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Nur Einträge mit Zahlenwert übernehmen (Bestzeiten, Missionen) */
function numberRecord(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (isObj(v)) for (const [k, x] of Object.entries(v)) if (typeof x === 'number' && Number.isFinite(x) && x >= 0) out[k] = x;
  return out;
}

function scores(v: unknown): ScoreEntry[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((e) => isObj(e) && typeof e.value === 'number' && Number.isFinite(e.value))
    .slice(0, 5)
    .map((e) => ({ value: e.value as number, vehicle: str(e.vehicle, '?'), date: str(e.date, '', 12) }));
}

const MODES: readonly GameMode[] = ['coins', 'race', 'missions', 'free', 'volcano'];
const WEATHERS: readonly WeatherKind[] = ['sunny', 'cumulus', 'overcast', 'rain', 'snow', 'fog'];
const LAUNCHES: readonly LaunchKind[] = ['winch', 'aerotow'];

function sanitize(d: Record<string, unknown>, base: SaveData): SaveData {
  const set = isObj(d.settings) ? d.settings : {};
  const settings = { ...DEFAULT_SETTINGS };
  for (const k of Object.keys(settings) as (keyof Settings)[]) settings[k] = bool(set[k], settings[k]);
  const upgrades: Record<string, boolean> = {};
  if (isObj(d.upgrades)) for (const [k, x] of Object.entries(d.upgrades)) if (typeof x === 'boolean') upgrades[k] = x;
  const hs = isObj(d.highscores) ? d.highscores : {};
  return {
    coins: Math.round(num(d.coins, base.coins, 0, 1e9)),
    plane: str(d.plane, base.plane),
    mode: oneOf(d.mode, MODES, base.mode),
    mission: str(d.mission, base.mission),
    bestFlight: num(d.bestFlight, 0, 0),
    bestTimes: numberRecord(d.bestTimes),
    owned: Array.isArray(d.owned) ? d.owned.filter((x): x is string => typeof x === 'string') : base.owned,
    upgrades,
    missions: numberRecord(d.missions),
    bestVolcano: num(d.bestVolcano, 0, 0),
    highscores: { coins: scores(hs.coins), race: scores(hs.race), volcano: scores(hs.volcano) },
    settings,
    timeScale: [1, 1.5, 2, 3].includes(d.timeScale as number) ? (d.timeScale as number) : 1,
    weather: oneOf(d.weather, WEATHERS, base.weather),
    hour: num(d.hour, base.hour, 0, 23.99),
    clockRuns: bool(d.clockRuns, base.clockRuns),
    launch: oneOf(d.launch, LAUNCHES, base.launch),
  };
}

export function loadSave(): SaveData {
  const base = defaults();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object') return base;
      const save = sanitize(data, base);
      // früher gab es nur "Abendstimmung"
      if (data.hour === undefined && data.settings?.evening) save.hour = 19.8;
      // Spielstand von vor dem Hangar: das zuletzt geflogene Flugzeug darf man behalten
      if (!Array.isArray(data.owned)) save.owned = [...new Set(['piccolo', save.plane])];
      if (!save.owned.includes('piccolo')) save.owned.unshift('piccolo');
      if (!save.owned.includes(save.plane)) save.plane = 'piccolo';
      return save;
    }
  } catch {
    // privater Modus o. ä.: dann eben ohne Speichern
  }
  return base;
}

/** Spielstand, der noch geschrieben werden muss (gebündelt: höchstens einmal pro Sekunde) */
let pending: SaveData | null = null;
let timer = 0;

/** Spielstand speichern – passiert gebündelt spätestens nach 1 s und beim Verlassen der Seite */
export function writeSave(data: SaveData) {
  pending = data;
  if (!timer) timer = window.setTimeout(flushSave, 1000);
}

/** Noch offenen Spielstand sofort schreiben */
export function flushSave() {
  window.clearTimeout(timer);
  timer = 0;
  if (!pending) return;
  const data = pending;
  pending = null;
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    // ignorieren
  }
}
window.addEventListener('pagehide', flushSave);

export function resetSave(): SaveData {
  pending = null;
  window.clearTimeout(timer);
  timer = 0;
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
