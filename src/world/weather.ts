import * as THREE from 'three';

export type WeatherKind = 'sunny' | 'cumulus' | 'overcast' | 'rain' | 'snow' | 'fog';

export interface WeatherInfo {
  id: WeatherKind;
  title: string;
  /** Stärke der Thermik bei voller Sonne (0..1) */
  thermals: number;
  /** Quellwolken über den Thermikblasen */
  cumulus: boolean;
  /** Geschlossene Wolkendecke: Unterkante und Dicke (m ü. NN) oder null */
  deck: { base: number; thickness: number } | null;
  /** Grundwind (m/s) und woher er weht (Grad, 270 = aus Westen) */
  wind: number;
  windFrom: number;
  /** Sichtweite: Nebel beginnt/endet (m) */
  fogNear: number;
  fogFar: number;
  /** Wie viel Sonne durchkommt (0..1) */
  sun: number;
  /** Niederschlag */
  precipitation: 'none' | 'rain' | 'snow';
  /** Kurztext fürs Menü */
  hint: string;
}

export const WEATHER: WeatherInfo[] = [
  { id: 'sunny', title: '☀️ Sonnig', thermals: 0.8, cumulus: false, deck: null, wind: 2.5, windFrom: 270, fogNear: 4000, fogFar: 22000, sun: 1, precipitation: 'none', hint: 'Blauthermik: Aufwind ohne Wolken – schwer zu finden.' },
  { id: 'cumulus', title: '⛅ Quellwolken', thermals: 1, cumulus: true, deck: null, wind: 4, windFrom: 300, fogNear: 4500, fogFar: 22000, sun: 1, precipitation: 'none', hint: 'Bestes Segelflugwetter: unter jeder Quellwolke steigt die Luft.' },
  { id: 'overcast', title: '☁️ Bewölkt', thermals: 0.2, cumulus: false, deck: { base: 1700, thickness: 350 }, wind: 6, windFrom: 250, fogNear: 3000, fogFar: 15000, sun: 0.35, precipitation: 'none', hint: 'Kaum Thermik, aber kräftiger Wind: Hangaufwind an den Bergen.' },
  { id: 'rain', title: '🌧 Regen', thermals: 0, cumulus: false, deck: { base: 1350, thickness: 500 }, wind: 7, windFrom: 230, fogNear: 600, fogFar: 7000, sun: 0.25, precipitation: 'rain', hint: 'Tiefe Wolken, schlechte Sicht – die Gipfel stecken in den Wolken.' },
  { id: 'snow', title: '❄️ Schnee', thermals: 0, cumulus: false, deck: { base: 1500, thickness: 400 }, wind: 4, windFrom: 10, fogNear: 500, fogFar: 6000, sun: 0.3, precipitation: 'snow', hint: 'Schneefall aus Norden. Langsam und vorsichtig fliegen!' },
  { id: 'fog', title: '🌫 Nebel', thermals: 0, cumulus: false, deck: null, wind: 1, windFrom: 90, fogNear: 80, fogFar: 1800, sun: 0.5, precipitation: 'none', hint: 'Dichter Nebel im Tal: Instrumentenflug!' },
];

export function weatherInfo(id: string): WeatherInfo {
  return WEATHER.find((w) => w.id === id) ?? WEATHER[1];
}

export const TIMES: { hour: number; title: string }[] = [
  { hour: 7, title: '🌅 Morgen' },
  { hour: 13, title: '☀️ Mittag' },
  { hour: 16, title: '🌤 Nachmittag' },
  { hour: 19.8, title: '🌇 Abend' },
  { hour: 23, title: '🌙 Nacht' },
];

/** Uhrzeit als "14:05" */
export function formatClock(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  const m = Math.floor((h % 1) * 60);
  return `${String(Math.floor(h)).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

const LAT = THREE.MathUtils.degToRad(47.72);
/** Sonnendeklination Anfang Juni */
const DEC = THREE.MathUtils.degToRad(21);

/**
 * Sonnenstand über Schleching (Sommerzeit, Anfang Juni).
 * Gibt Höhe und Richtung (0 = Norden, 90 = Osten) in Grad zurück.
 */
export function sunPosition(hour: number): { elevation: number; azimuth: number } {
  const H = THREE.MathUtils.degToRad((hour - 13.3) * 15); // Sonne steht um ca. 13:20 im Süden
  const sinEl = Math.sin(LAT) * Math.sin(DEC) + Math.cos(LAT) * Math.cos(DEC) * Math.cos(H);
  const el = Math.asin(sinEl);
  const cosAz = (Math.sin(DEC) - Math.sin(el) * Math.sin(LAT)) / (Math.cos(el) * Math.cos(LAT));
  let az = Math.acos(THREE.MathUtils.clamp(cosAz, -1, 1));
  if (H > 0) az = Math.PI * 2 - az;
  return { elevation: THREE.MathUtils.radToDeg(el), azimuth: THREE.MathUtils.radToDeg(az) };
}

/** Richtung (Länge 1) zu einem Punkt am Himmel. x = Osten, z = Süden. */
export function skyDirection(elevationDeg: number, azimuthDeg: number, out = new THREE.Vector3()) {
  const e = THREE.MathUtils.degToRad(elevationDeg);
  const a = THREE.MathUtils.degToRad(azimuthDeg);
  return out.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
}

/** Wie stark die Sonne den Boden heizt (0..1): mittags am stärksten, nachts nichts. */
export function solarHeating(hour: number): number {
  const { elevation } = sunPosition(hour);
  // Thermik setzt erst ein, wenn der Boden warm ist, und hält bis in den Abend
  const warm = THREE.MathUtils.smoothstep(hour, 9, 11.5) * (1 - THREE.MathUtils.smoothstep(hour, 17.5, 19.5));
  return THREE.MathUtils.clamp(Math.sin(THREE.MathUtils.degToRad(Math.max(0, elevation))) * 1.25, 0, 1) * warm;
}
